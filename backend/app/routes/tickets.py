from flask import Blueprint, request, jsonify, Response, current_app, g
from flask_jwt_extended import jwt_required, get_jwt_identity
from app import db
from app.models import User, Ticket, TicketAssignee, TicketComment, TicketStatusHistory, Notification
from app.email_templates import send_branded_email
import threading
import traceback
from datetime import datetime, date

tickets_bp = Blueprint("tickets", __name__)

DEPARTMENTS = ("PCM", "IT", "IT Sales", "CareDx", "MedTech", "HR", "Pharmacy")
PRIORITIES = ("low", "medium", "high", "urgent")
STATUSES = ("open", "assigned", "in_progress", "waiting_for_user", "resolved", "closed")

MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
MAX_ASSIGNEES = 2


# ─── department matching ────────────────────────────────────────────────────
# The ticket form uses broad ticket departments (e.g. "IT", "Pharmacy"),
# while `users.department` stores finer-grained names
# (e.g. "IT Development", "Everglades (Pharmacy)").
# A ticket raised to a broad department must reach every user whose DB
# department belongs under it.
#
# Add to TICKET_DEPT_ALIASES if a broad ticket department maps to a DB
# department that does NOT share a prefix (e.g. "HR" -> "Human Resources").
#
# STANDALONE_DEPARTMENTS are departments that have their OWN ticket option
# and must NOT be swallowed by a broader one. "IT Sales" starts with "IT",
# so without this an "IT" ticket would also reach IT Sales staff, and an
# "IT Sales" ticket could reach plain "IT" staff.

TICKET_DEPT_ALIASES = {
    "Pharmacy": ["Everglades (Pharmacy)"],
}

STANDALONE_DEPARTMENTS = ["IT Sales"]


def _norm_dept(s):
    return (s or "").strip().lower()


def _is_under(ud, base):
    """ud equals base, or is a sub-department of base ('base x' / 'base(x)')."""
    return ud == base or ud.startswith(base + " ") or ud.startswith(base + "(")


def _ticket_dept_matches_user_dept(ticket_dept, user_dept):
    """
    True if a ticket raised for `ticket_dept` should be visible/notified
    to a user whose DB department is `user_dept`.
    """
    if not ticket_dept or not user_dept:
        return False
    td = _norm_dept(ticket_dept)
    ud = _norm_dept(user_dept)
    standalone = [_norm_dept(x) for x in STANDALONE_DEPARTMENTS]

    # Standalone ticket department (e.g. "IT Sales"): only its own members.
    if td in standalone:
        return _is_under(ud, td)

    # Any other ticket department never reaches members of a standalone one.
    if any(_is_under(ud, sd) for sd in standalone):
        return False

    # 1) exact / prefix match: "it" matches "it development"
    if _is_under(ud, td):
        return True

    # 2) explicit alias map
    aliases = TICKET_DEPT_ALIASES.get(ticket_dept, []) + TICKET_DEPT_ALIASES.get(ticket_dept.title(), [])
    for alias in aliases:
        na = _norm_dept(alias)
        if na and _is_under(ud, na):
            return True

    # 3) reverse prefix (rare): user dept is a subset of ticket dept
    if td.startswith(ud + " ") or td.startswith(ud + "("):
        return True

    return False


# ─── helpers ────────────────────────────────────────────────────────────────
def is_gm_or_manager(user, department=None):
    if not user:
        return False
    if user.role == "manager" or (user.designation and "gm" in user.designation.lower()):
        if department is None:
            return True
        return _ticket_dept_matches_user_dept(department, user.department)
    return False


def is_assignee(user, ticket):
    return any(a.user_id == user.id for a in ticket.assignees)


def can_manage_ticket(user, ticket):
    if not user:
        return False
    if user.role == "admin":
        return True
    if is_assignee(user, ticket):
        return True
    if is_gm_or_manager(user, department=ticket.department):
        return True
    # Unassigned department ticket: any member of that department (except the raiser) can work on it
    if (
        not ticket.assignees
        and ticket.raised_by_id != user.id
        and _ticket_dept_matches_user_dept(ticket.department, user.department)
    ):
        return True
    return False


def can_view_ticket(user, ticket):
    if not user:
        return False
    if user.role == "admin":
        return True
    if ticket.raised_by_id == user.id:
        return True
    if is_assignee(user, ticket):
        return True
    if is_gm_or_manager(user, department=ticket.department):
        return True
    if not ticket.assignees and _ticket_dept_matches_user_dept(ticket.department, user.department):
        return True
    return False


def serialize_ticket(t, include_comments=False):
    assignees = [{"id": a.user_id, "name": a.user.name if a.user else None} for a in t.assignees]
    data = {
        "id": t.id,
        "ticket_number": t.ticket_number,
        "department": t.department,
        "assignee_ids": [a["id"] for a in assignees],
        "assignee_names": [a["name"] for a in assignees if a["name"]],
        "assignee_name": ", ".join(a["name"] for a in assignees if a["name"]) or None,
        "raised_by_id": t.raised_by_id,
        "raised_by_name": t.raised_by.name if t.raised_by else None,
        "raised_by_department": t.raised_by.department if t.raised_by else None,
        "priority": t.priority,
        "description": t.description,
        "due_date": str(t.due_date) if t.due_date else None,
        "attachment_filename": t.attachment_filename,
        "status": t.status,
        "created_at": t.created_at.isoformat() if t.created_at else None,
        "updated_at": t.updated_at.isoformat() if t.updated_at else None,
    }
    if include_comments:
        data["comments"] = [
            {
                "id": c.id,
                "author_id": c.author_id,
                "author_name": c.author.name if c.author else "Unknown",
                "message": c.message,
                "created_at": c.created_at.isoformat() if c.created_at else None,
            }
            for c in t.comments
        ]
    return data


# ─── notifications + background email ───────────────────────────────────────
# Emails are QUEUED during the request and only sent AFTER a successful
# db.session.commit(), in a background thread. This keeps the HTTP response
# fast (no SMTP wait) and guarantees no emails go out if the commit fails.

def _queue_email(recipient, message):
    if not hasattr(g, "pending_emails"):
        g.pending_emails = []
    g.pending_emails.append((recipient, message))


def discard_emails():
    """Call on rollback / error so nothing is sent for a failed request."""
    g.pending_emails = []


def flush_emails():
    """Call AFTER db.session.commit(). Sends queued emails in a background thread."""
    emails = getattr(g, "pending_emails", [])
    g.pending_emails = []
    if not emails:
        return
    app = current_app._get_current_object()

    def _worker():
        with app.app_context():
            for recipient, message in emails:
                try:
                    send_branded_email(
                        recipient=recipient,
                        subject="Ticket Update",
                        heading="Ticket Notification",
                        intro=message,
                        closing="Open the Staff Portal to view details and take action.",
                    )
                except Exception as mail_err:
                    print("Mail error: " + str(mail_err))

    threading.Thread(target=_worker, daemon=True).start()


def notify(user_id, message, related_id=None):
    """Creates the in-app notification and QUEUES the email (sent after commit)."""
    db.session.add(Notification(
        user_id=user_id,
        message=message,
        is_read=False,
        related_type="ticket",
        related_id=related_id,
    ))
    user = User.query.get(user_id)
    if user and user.email:
        _queue_email(user.email, message)


def department_active_users(department, exclude_id=None):
    """
    Return active users whose DB department belongs under the ticket department.
    e.g. ticket_dept="IT" -> users in "IT Development"; "IT Sales" tickets -> only IT Sales users.
    """
    q = User.query.filter(User.is_active == True)  # noqa: E712
    if exclude_id is not None:
        q = q.filter(User.id != exclude_id)
    return [u for u in q.all() if _ticket_dept_matches_user_dept(department, u.department)]


def notify_assignees_or_department(ticket, message_fn, exclude_id=None):
    if ticket.assignees:
        for a in ticket.assignees:
            if exclude_id is not None and a.user_id == exclude_id:
                continue
            notify(a.user_id, message_fn(a.user), related_id=ticket.id)
    else:
        for member in department_active_users(ticket.department, exclude_id=exclude_id):
            notify(member.id, message_fn(member), related_id=ticket.id)


# ─── GET /my ────────────────────────────────────────────────────────────────
@tickets_bp.route("/my", methods=["GET"])
@jwt_required()
def my_tickets():
    try:
        user_id = int(get_jwt_identity())
        tickets = (
            Ticket.query.filter_by(raised_by_id=user_id)
            .order_by(Ticket.created_at.desc())
            .all()
        )
        return jsonify({"tickets": [serialize_ticket(t) for t in tickets]}), 200
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# ─── GET /inbox ─────────────────────────────────────────────────────────────
@tickets_bp.route("/inbox", methods=["GET"])
@jwt_required()
def inbox():
    try:
        user_id = int(get_jwt_identity())
        user = User.query.get(user_id)
        if not user:
            return jsonify({"error": "User not found"}), 404

        if user.role == "admin":
            tickets = Ticket.query.order_by(Ticket.created_at.desc()).all()
        else:
            assigned_ticket_ids = {
                row[0]
                for row in db.session.query(TicketAssignee.ticket_id)
                .filter(TicketAssignee.user_id == user.id)
                .all()
            }
            all_tickets = Ticket.query.order_by(Ticket.created_at.desc()).all()
            tickets = [
                t for t in all_tickets
                if t.id in assigned_ticket_ids
                or (
                    not t.assignees
                    and _ticket_dept_matches_user_dept(t.department, user.department)
                )
            ]

        return jsonify({"tickets": [serialize_ticket(t) for t in tickets]}), 200
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# ─── GET /<id> ──────────────────────────────────────────────────────────────
@tickets_bp.route("/<int:ticket_id>", methods=["GET"])
@jwt_required()
def get_ticket(ticket_id):
    try:
        user_id = int(get_jwt_identity())
        user = User.query.get(user_id)
        ticket = Ticket.query.get(ticket_id)
        if not ticket:
            return jsonify({"error": "Ticket not found"}), 404

        if not can_view_ticket(user, ticket):
            return jsonify({"error": "Unauthorized"}), 403

        return jsonify(serialize_ticket(ticket, include_comments=True)), 200
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# ─── POST /create ───────────────────────────────────────────────────────────
@tickets_bp.route("/create", methods=["POST"])
@jwt_required()
def create_ticket():
    try:
        user_id = int(get_jwt_identity())
        user = User.query.get(user_id)
        if not user:
            return jsonify({"error": "User not found"}), 404

        department = (request.form.get("department") or "").strip()
        assignee_ids_raw = [a.strip() for a in request.form.getlist("assignee_ids") if a.strip()]
        priority = (request.form.get("priority") or "medium").strip()
        description = (request.form.get("description") or "").strip()
        due_date_raw = (request.form.get("due_date") or "").strip()

        if department not in DEPARTMENTS:
            return jsonify({"error": "Please select a valid department."}), 400
        if len(description) < 10:
            return jsonify({"error": "Please describe the issue in at least 10 characters."}), 400
        if priority not in PRIORITIES:
            priority = "medium"
        if not due_date_raw:
            return jsonify({"error": "Please choose a due date."}), 400

        try:
            due_date = datetime.strptime(due_date_raw, "%Y-%m-%d").date()
        except ValueError:
            return jsonify({"error": "Invalid due date format."}), 400
        if due_date < date.today():
            return jsonify({"error": "Due date cannot be in the past."}), 400

        if len(assignee_ids_raw) > MAX_ASSIGNEES:
            return jsonify({"error": f"You can assign a ticket to at most {MAX_ASSIGNEES} employees."}), 400

        assignee_users = []
        seen_ids = set()
        for raw_id in assignee_ids_raw:
            try:
                uid = int(raw_id)
            except ValueError:
                return jsonify({"error": "Invalid assignee selected."}), 400
            if uid in seen_ids:
                continue
            emp = User.query.get(uid)
            if (
                not emp
                or emp.is_active is False
                or not _ticket_dept_matches_user_dept(department, emp.department)
            ):
                return jsonify({"error": "Selected assignee is not an active member of that department."}), 400
            if emp.id == user.id:
                return jsonify({"error": "You cannot assign a ticket to yourself."}), 400
            seen_ids.add(uid)
            assignee_users.append(emp)

        attachment_data = None
        attachment_filename = None
        attachment_mimetype = None
        if "attachment" in request.files:
            file = request.files["attachment"]
            if file and file.filename:
                raw = file.read()
                if len(raw) > MAX_ATTACHMENT_BYTES:
                    return jsonify({"error": "Attachment must be under 10MB."}), 400
                attachment_data = raw
                attachment_filename = file.filename
                attachment_mimetype = file.mimetype

        ticket = Ticket(
            ticket_number="PENDING",
            department=department,
            raised_by_id=user.id,
            priority=priority,
            description=description,
            due_date=due_date,
            attachment_data=attachment_data,
            attachment_filename=attachment_filename,
            attachment_mimetype=attachment_mimetype,
            status="assigned" if assignee_users else "open",
        )
        db.session.add(ticket)
        db.session.flush()

        ticket.ticket_number = f"TKT-{1000 + ticket.id}"

        for emp in assignee_users:
            db.session.add(TicketAssignee(ticket_id=ticket.id, user_id=emp.id))

        db.session.add(TicketStatusHistory(
            ticket_id=ticket.id,
            changed_by=user.id,
            old_status=None,
            new_status=ticket.status,
        ))

        if assignee_users:
            for emp in assignee_users:
                notify(
                    emp.id,
                    f"New ticket {ticket.ticket_number} from {user.name}: {description[:80]}",
                    related_id=ticket.id,
                )
            recipient_summary = ", ".join(e.name for e in assignee_users)
        else:
            for member in department_active_users(department, exclude_id=user.id):
                notify(
                    member.id,
                    f"New {department} department ticket {ticket.ticket_number} from {user.name}: {description[:80]}",
                    related_id=ticket.id,
                )
            recipient_summary = f"the whole {department} department"

        notify(
            user.id,
            f"Your ticket {ticket.ticket_number} was raised and routed to {recipient_summary}.",
            related_id=ticket.id,
        )

        db.session.commit()
        flush_emails()  # send emails in background, only after a successful commit

        return jsonify({
            "message": "Ticket created successfully.",
            "ticket_number": ticket.ticket_number,
            "id": ticket.id,
        }), 201

    except Exception as e:
        db.session.rollback()
        discard_emails()
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# ─── PUT /<id>/status ───────────────────────────────────────────────────────
@tickets_bp.route("/<int:ticket_id>/status", methods=["PUT"])
@jwt_required()
def update_status(ticket_id):
    try:
        user_id = int(get_jwt_identity())
        user = User.query.get(user_id)
        if not user:
            return jsonify({"error": "User not found"}), 404
        ticket = Ticket.query.get(ticket_id)
        if not ticket:
            return jsonify({"error": "Ticket not found"}), 404

        data = request.get_json(silent=True) or {}
        new_status = (data.get("status") or "").strip()
        if new_status not in STATUSES:
            return jsonify({"error": "Invalid status."}), 400

        is_raiser = ticket.raised_by_id == user.id
        manager_ok = can_manage_ticket(user, ticket)

        if manager_ok:
            allowed_transition = True
        elif is_raiser:
            allowed_transition = (
                (ticket.status == "resolved" and new_status in ("closed", "waiting_for_user"))
                or (ticket.status == "closed" and new_status == "open")
            )
        else:
            allowed_transition = False

        if not allowed_transition:
            return jsonify({"error": "You are not allowed to make this status change."}), 403

        old_status = ticket.status
        ticket.status = new_status
        if new_status == "resolved":
            ticket.resolved_at = datetime.utcnow()
        if new_status == "closed":
            ticket.closed_at = datetime.utcnow()

        db.session.add(TicketStatusHistory(
            ticket_id=ticket.id,
            changed_by=user.id,
            old_status=old_status,
            new_status=new_status,
        ))

        if is_raiser and not manager_ok:
            notify_assignees_or_department(
                ticket, lambda u: f"{user.name} changed {ticket.ticket_number} to '{new_status}'."
            )
        else:
            notify(ticket.raised_by_id,
                   f"Your ticket {ticket.ticket_number} status changed to '{new_status}'.",
                   related_id=ticket.id)

        db.session.commit()
        flush_emails()
        return jsonify({"message": "Status updated.", "status": ticket.status}), 200

    except Exception as e:
        db.session.rollback()
        discard_emails()
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# ─── POST /<id>/comment ─────────────────────────────────────────────────────
@tickets_bp.route("/<int:ticket_id>/comment", methods=["POST"])
@jwt_required()
def add_comment(ticket_id):
    try:
        user_id = int(get_jwt_identity())
        user = User.query.get(user_id)
        ticket = Ticket.query.get(ticket_id)
        if not ticket:
            return jsonify({"error": "Ticket not found"}), 404

        if not can_view_ticket(user, ticket):
            return jsonify({"error": "Unauthorized"}), 403

        data = request.get_json(silent=True) or {}
        message = (data.get("message") or "").strip()
        if not message:
            return jsonify({"error": "Comment cannot be empty."}), 400

        comment = TicketComment(ticket_id=ticket.id, author_id=user.id, message=message)
        db.session.add(comment)

        is_raiser = ticket.raised_by_id == user.id
        if is_raiser:
            notify_assignees_or_department(
                ticket, lambda u: f"{user.name} commented on {ticket.ticket_number}.",
                exclude_id=user.id,
            )
        else:
            notify(ticket.raised_by_id,
                   f"{user.name} commented on your ticket {ticket.ticket_number}.",
                   related_id=ticket.id)
            for a in ticket.assignees:
                if a.user_id != user.id:
                    notify(a.user_id,
                           f"{user.name} commented on {ticket.ticket_number}.",
                           related_id=ticket.id)

        db.session.commit()
        flush_emails()
        return jsonify({"message": "Comment added."}), 201

    except Exception as e:
        db.session.rollback()
        discard_emails()
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# ─── GET /download/<id> ─────────────────────────────────────────────────────
@tickets_bp.route("/download/<int:ticket_id>", methods=["GET"])
@jwt_required()
def download_attachment(ticket_id):
    try:
        user_id = int(get_jwt_identity())
        user = User.query.get(user_id)
        ticket = Ticket.query.get(ticket_id)
        if not ticket or not ticket.attachment_data:
            return jsonify({"error": "Attachment not found"}), 404

        if not can_view_ticket(user, ticket):
            return jsonify({"error": "Unauthorized"}), 403

        return Response(
            ticket.attachment_data,
            mimetype=ticket.attachment_mimetype or "application/octet-stream",
            headers={
                "Content-Disposition": f'attachment; filename="{ticket.attachment_filename}"'
            },
        )
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500
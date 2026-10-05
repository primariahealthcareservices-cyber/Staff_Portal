from flask import Blueprint, request, jsonify, Response
from flask_jwt_extended import jwt_required, get_jwt_identity
from flask_mail import Message
from app import db, mail
from app.models import User, Ticket, TicketAssignee, TicketComment, TicketStatusHistory, Notification
import traceback
from datetime import datetime, date

tickets_bp = Blueprint("tickets", __name__)

DEPARTMENTS = ("PCM", "IT", "CareDx", "MedTech", "HR","Pharmacy")
PRIORITIES = ("low", "medium", "high", "urgent")
STATUSES = ("open", "assigned", "in_progress", "waiting_for_user", "resolved", "closed")

MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024  # 10MB, matches the frontend hint
MAX_ASSIGNEES = 2


# ─── helpers ────────────────────────────────────────────────────────────────
def is_gm_or_manager(user, department=None):
    """True if the user is a manager/GM who can see a department's unassigned inbox."""
    if not user:
        return False
    if user.role == "manager":
        if department is None:
            return True
        return (user.department or "") == department
    if user.designation and "gm" in user.designation.lower():
        if department is None:
            return True
        return (user.department or "") == department
    return False


def is_assignee(user, ticket):
    return any(a.user_id == user.id for a in ticket.assignees)


def can_manage_ticket(user, ticket):
    """Who is allowed to change a ticket's status."""
    if not user:
        return False
    if user.role == "admin":
        return True
    if is_assignee(user, ticket):
        return True
    if is_gm_or_manager(user, department=ticket.department):
        return True
    return False


def can_view_ticket(user, ticket):
    """Who can see/comment on a ticket.

    - Admin, the raiser, any assignee, or that department's manager/GM: always.
    - A "whole department" ticket (no specific assignees) is visible to
      every active employee in that department -- that's the point of
      routing it to the department instead of a person.
    - A ticket assigned to specific person(s) stays private to those
      people (+ raiser/manager/admin) -- other employees in the
      department don't see it.
    """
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
    if not ticket.assignees and (user.department or "") == ticket.department:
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


def notify(user_id, message, related_id=None):
    """Creates the in-app notification AND emails the person -- used for
    every ticket event (new ticket, status change, comment)."""
    notif = Notification(
        user_id=user_id,
        message=message,
        is_read=False,
        related_type="ticket",
        related_id=related_id,
    )
    db.session.add(notif)

    user = User.query.get(user_id)
    if user and user.email:
        try:
            msg = Message(subject="Ticket Update", recipients=[user.email])
            msg.body = message
            mail.send(msg)
        except Exception as mail_err:
            print("Mail error: " + str(mail_err))


def department_active_users(department, exclude_id=None):
    """Every active person in a department -- used to broadcast a
    'whole department' ticket to everyone in it, not just the GM."""
    q = User.query.filter(
        User.is_active == True,  # noqa: E712
        User.department == department,
    )
    if exclude_id is not None:
        q = q.filter(User.id != exclude_id)
    return q.all()


def notify_assignees_or_department(ticket, message_fn, exclude_id=None):
    """message_fn(recipient_user) -> str. Notifies every current assignee,
    or every active employee in the department if the ticket has no
    assignee (i.e. it was routed to the whole department)."""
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
    """
    - admin: every ticket in the system.
    - everyone else (employee, manager, GM): tickets specifically assigned
      to them, PLUS any "whole department" ticket (no assignees) raised
      for their own department -- so a department-wide ticket is visible
      to every member of that department, not just the manager/GM.
    """
    try:
        user_id = int(get_jwt_identity())
        user = User.query.get(user_id)
        if not user:
            return jsonify({"error": "User not found"}), 404

        if user.role == "admin":
            tickets = Ticket.query.order_by(Ticket.created_at.desc()).all()
        else:
            assigned_ticket_ids = db.session.query(TicketAssignee.ticket_id).filter(
                TicketAssignee.user_id == user.id
            )
            tickets = (
                Ticket.query.filter(
                    db.or_(
                        Ticket.id.in_(assigned_ticket_ids),
                        db.and_(
                            ~Ticket.assignees.any(),
                            Ticket.department == user.department,
                        ),
                    )
                )
                .order_by(Ticket.created_at.desc())
                .all()
            )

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
            if not emp or emp.department != department or emp.is_active is False:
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
        db.session.flush()  # get ticket.id

        ticket.ticket_number = f"TKT-{1000 + ticket.id}"

        for emp in assignee_users:
            db.session.add(TicketAssignee(ticket_id=ticket.id, user_id=emp.id))

        db.session.add(TicketStatusHistory(
            ticket_id=ticket.id,
            changed_by=user.id,
            old_status=None,
            new_status=ticket.status,
        ))

        # ── Notify the recipient side ────────────────────────────────────
        if assignee_users:
            # Specific employee(s) picked -> only they get notified.
            for emp in assignee_users:
                notify(
                    emp.id,
                    f"New ticket {ticket.ticket_number} from {user.name}: {description[:80]}",
                    related_id=ticket.id,
                )
            recipient_summary = ", ".join(e.name for e in assignee_users)
        else:
            # Whole department picked -> EVERY active person in that
            # department is notified, not just the GM/manager.
            for member in department_active_users(department, exclude_id=user.id):
                notify(
                    member.id,
                    f"New {department} department ticket {ticket.ticket_number} from {user.name}: {description[:80]}",
                    related_id=ticket.id,
                )
            recipient_summary = f"the whole {department} department"

        # ── Notify the raiser too -- confirmation that it went out ───────
        notify(
            user.id,
            f"Your ticket {ticket.ticket_number} was raised and routed to {recipient_summary}.",
            related_id=ticket.id,
        )

        db.session.commit()

        return jsonify({
            "message": "Ticket created successfully.",
            "ticket_number": ticket.ticket_number,
            "id": ticket.id,
        }), 201

    except Exception as e:
        db.session.rollback()
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# ─── PUT /<id>/status ───────────────────────────────────────────────────────
@tickets_bp.route("/<int:ticket_id>/status", methods=["PUT"])
@jwt_required()
def update_status(ticket_id):
    try:
        user_id = int(get_jwt_identity())
        user = User.query.get(user_id)
        ticket = Ticket.query.get(ticket_id)
        if not ticket:
            return jsonify({"error": "Ticket not found"}), 404

        data = request.get_json() or {}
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
        return jsonify({"message": "Status updated.", "status": ticket.status}), 200

    except Exception as e:
        db.session.rollback()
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

        data = request.get_json() or {}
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
        return jsonify({"message": "Comment added."}), 201

    except Exception as e:
        db.session.rollback()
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
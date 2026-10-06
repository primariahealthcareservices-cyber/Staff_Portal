# app/routes/copperbook.py
import os
import json
import traceback
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor
import requests

from flask import Blueprint, request, jsonify, Response, current_app
from flask_jwt_extended import jwt_required, get_jwt_identity

from app import db
from app.models import User, Notification
from app.models_copperbook import (
    CopperBookRequest, CopperBookAssignee, CopperBookAttachment, CopperBookEmployeeEntry,
)
from app.email_templates import send_branded_email

copperbook_bp = Blueprint("copperbook", __name__)

DEPARTMENTS = (
    "PCM", "IT", "CareDx", "MedTech", "HR",
    "Pharmacy", "Office Administration", "General Expenses",
)
PAYROLL_DEPARTMENT = "Office Administration"
GENERAL_EXPENSE_DEPARTMENT = "General Expenses"
MAX_BYTES = 10 * 1024 * 1024

_EMAIL_POOL = ThreadPoolExecutor(max_workers=4, thread_name_prefix="cb-mail")


# ─────────────────────────────────────────────────────────────────────
# Notification helper — in-app row + professional branded email
# ─────────────────────────────────────────────────────────────────────
def _notify(
    user_id,
    message,
    related_id=None,
    *,
    email_subject=None,
    email_heading=None,
    email_intro=None,
    email_details=None,
    email_message=None,
    email_closing=None,
):
    """
    Insert in-app notification and (optionally) fire a professional
    branded email. `message` is the short in-app text; the email_*
    fields are used to compose the email body.
    """
    try:
        db.session.add(Notification(
            user_id=user_id, message=message, is_read=False,
            related_type="copperbook", related_id=related_id,
        ))
    except Exception as e:
        print("[copperbook] notif insert failed:", e)

    u = User.query.get(user_id)
    if not u or not u.email or not email_subject:
        return

    # Fire-and-forget — never block the request
    try:
        app = current_app._get_current_object()
    except Exception:
        return

    def _send(app_ctx):
        try:
            with app_ctx.app_context():
                send_branded_email(
                    recipient=u.email,
                    subject=email_subject,
                    heading=email_heading or "CopperBook Update",
                    intro=email_intro or f"Dear {u.name},",
                    details=email_details or {},
                    message=email_message or message,
                    closing=email_closing or (
                        "Thank you for using the Staff Portal.\n\n"
                        "Best regards,\nPrimaria HealthCare Services"
                    ),
                )
        except Exception as e:
            print(f"[copperbook] email to {u.email} failed: {e}")

    _EMAIL_POOL.submit(_send, app)


# ─────────────────────────────────────────────────────────────────────
# Serialization
# ─────────────────────────────────────────────────────────────────────
def _entry_to_dict(e, include_file=False):
    data = {
        "id": e.id,
        "employee_id": e.employee_id,
        "employee_name": e.employee_name,
        "employee_department": e.employee_department,
        "monthly_salary": float(e.monthly_salary or 0),
        "td_da": float(e.td_da or 0),
        "total_amount": float(e.total_amount or 0),
        "status": e.status,
        "remarks": e.remarks,
        "action_by": e.action_by,
        "action_at": e.action_at.isoformat() if e.action_at else None,
        "attachment_filename": e.attachment_original_name or e.attachment_filename,
        "attachment_mimetype": e.attachment_mimetype,
    }
    return data


def _serialize(r, include_files=False):
    data = {
        "id": r.id,
        "request_number": r.request_number,
        "remote_id": r.remote_id,
        "department": r.department,
        "assignee_mode": r.assignee_mode,
        "assignee_names": [a.user.name for a in r.assignees if a.user],
        "raised_by_id": r.raised_by_id,
        "raised_by_name": r.raised_by.name if r.raised_by else None,
        "purpose": r.purpose,
        "description": r.description,
        "remarks": r.remarks,
        "status": r.status,
        "is_payroll": bool(r.is_payroll),
        "amount": float(r.amount) if r.amount is not None else None,
        "finance_action_by": r.finance_action_by,
        "finance_action_at": r.finance_action_at.isoformat() if r.finance_action_at else None,
        "finance_remarks": r.finance_remarks,
        "ceo_action_by": r.ceo_action_by,
        "ceo_action_at": r.ceo_action_at.isoformat() if r.ceo_action_at else None,
        "ceo_remarks": r.ceo_remarks,
        "created_at": r.created_at.isoformat() if r.created_at else None,
        "employee_entries": [_entry_to_dict(e) for e in r.employee_entries],
    }
    if include_files:
        data["attachments"] = [{"id": f.id, "filename": f.filename} for f in r.attachments]
    return data


def _fmt_money(v):
    try:
        return f"₹ {float(v):,.2f}"
    except Exception:
        return "—"


def _fmt_dt(dt):
    return dt.strftime("%d %b %Y, %I:%M %p") if dt else "—"


# ─────────────────────────────────────────────────────────────────────
# Diagnostics
# ─────────────────────────────────────────────────────────────────────
@copperbook_bp.route("/sync-ping", methods=["GET", "POST", "OPTIONS"])
def sync_ping():
    if request.method == "OPTIONS":
        return ("", 204)
    expected = current_app.config.get("COPPERBOOK_CALLBACK_TOKEN")
    got = request.headers.get("X-Service-Token")
    return jsonify({
        "expected_token_set": bool(expected),
        "match": (expected or "") == (got or ""),
    }), 200


# ─────────────────────────────────────────────────────────────────────
# CREATE — professional email drafts on every path
# ─────────────────────────────────────────────────────────────────────
@copperbook_bp.route("/create", methods=["POST", "OPTIONS"])
@jwt_required()
def create():
    if request.method == "OPTIONS":
        return ("", 204)

    try:
        uid = int(get_jwt_identity())
        user = User.query.get(uid)
        if not user:
            return jsonify({"error": "User not found"}), 404

        dept = (request.form.get("department") or "").strip()
        mode = (request.form.get("assignee_mode") or "department").strip()
        purpose = (request.form.get("purpose") or "").strip()
        description = (request.form.get("description") or "").strip()
        remarks = (request.form.get("remarks") or "").strip() or None
        assignee_ids = [a.strip() for a in request.form.getlist("assignee_ids") if a.strip()]

        is_payroll = dept == PAYROLL_DEPARTMENT
        is_general_expense = dept == GENERAL_EXPENSE_DEPARTMENT

        if dept not in DEPARTMENTS:
            return jsonify({"error": "Invalid department."}), 400
        if not purpose:
            return jsonify({"error": "Purpose is required."}), 400
        if len(description) < 10:
            return jsonify({"error": "Description must be at least 10 characters."}), 400

        amount_value = None
        if is_general_expense:
            raw_amt = (request.form.get("amount") or "").strip()
            if not raw_amt:
                return jsonify({"error": "Amount is required for General Expenses."}), 400
            try:
                amount_value = float(raw_amt)
            except (TypeError, ValueError):
                return jsonify({"error": "Amount must be a valid number."}), 400
            if amount_value <= 0:
                return jsonify({"error": "Amount must be greater than 0."}), 400

        try:
            employee_entries = json.loads(request.form.get("employee_entries") or "[]")
        except Exception:
            employee_entries = []

        if is_payroll:
            if not employee_entries:
                return jsonify({"error": "At least one employee entry is required."}), 400
            emp_ids = [e.get("employee_id") for e in employee_entries if e.get("employee_id")]
            if len(emp_ids) != len(set(emp_ids)):
                return jsonify({"error": "Duplicate employees detected."}), 400
        elif not is_general_expense:
            if mode not in ("department", "employee"):
                return jsonify({"error": "Invalid assignee mode."}), 400
            if mode == "employee" and not assignee_ids:
                return jsonify({"error": "Select at least one employee."}), 400

        req = CopperBookRequest(
            request_number="PENDING",
            department=dept,
            assignee_mode="department" if (is_payroll or is_general_expense) else mode,
            raised_by_id=uid,
            purpose=purpose,
            description=description,
            remarks=remarks,
            status="pending",
            is_payroll=is_payroll,
            amount=amount_value,
        )
        db.session.add(req)
        db.session.flush()
        req.request_number = f"CB-{1000 + req.id}"

        assignee_names = []

        if is_payroll:
            rows = []
            for idx, e in enumerate(employee_entries):
                emp_name = (e.get("employee_name") or "").strip()
                if not emp_name:
                    return jsonify({"error": "Employee name is required for each entry."}), 400
                try:
                    ms = float(e.get("monthly_salary") or 0)
                    td = float(e.get("td_da") or 0)
                except (TypeError, ValueError):
                    return jsonify({"error": "Invalid salary values."}), 400

                entry = CopperBookEmployeeEntry(
                    request_id=req.id,
                    employee_id=e.get("employee_id"),
                    employee_name=emp_name,
                    employee_department=(e.get("employee_department") or "").strip() or None,
                    monthly_salary=ms,
                    td_da=td,
                    total_amount=ms + td,
                    status="pending",
                )

                f = request.files.get(f"employee_file_{idx}")
                if f and f.filename:
                    raw = f.read()
                    if len(raw) > MAX_BYTES:
                        return jsonify({"error": f"File for {emp_name} must be under 10MB."}), 400
                    entry.attachment_data = raw
                    entry.attachment_filename = f.filename
                    entry.attachment_original_name = f.filename
                    entry.attachment_mimetype = f.mimetype or "application/octet-stream"

                rows.append(entry)
            db.session.add_all(rows)
        elif not is_general_expense:
            for aid in assignee_ids:
                emp = User.query.get(int(aid))
                if emp and emp.department == dept:
                    db.session.add(CopperBookAssignee(request_id=req.id, user_id=emp.id))
                    assignee_names.append(emp.name)

        for f in request.files.getlist("attachments"):
            if f and f.filename:
                raw = f.read()
                if len(raw) > MAX_BYTES:
                    return jsonify({"error": "Each attachment must be under 10MB."}), 400
                db.session.add(CopperBookAttachment(
                    request_id=req.id, file_data=raw,
                    filename=f.filename, mimetype=f.mimetype,
                ))

        db.session.commit()

        # ── Push to FinanceHub ─────────────────────────────────────
        financehub_base = (current_app.config.get("FINANCEHUB_BASE_URL") or "").rstrip("/")
        financehub_token = current_app.config.get("FINANCEHUB_SERVICE_TOKEN") or ""

        if financehub_base and financehub_token:
            try:
                files = [
                    ("attachments", (a.filename, a.file_data, a.mimetype))
                    for a in req.attachments
                ]
                for idx, emp in enumerate(req.employee_entries):
                    if emp.attachment_data and emp.attachment_filename:
                        files.append(
                            (f"employee_file_{idx}",
                             (emp.attachment_original_name or emp.attachment_filename,
                              emp.attachment_data,
                              emp.attachment_mimetype or "application/octet-stream"))
                        )

                payload = json.dumps([_entry_to_dict(e) for e in req.employee_entries])
                data_payload = {
                    "remote_id": req.id,
                    "request_number": req.request_number,
                    "department": req.department,
                    "assignee_mode": req.assignee_mode,
                    "assignee_names": ", ".join(assignee_names),
                    "raised_by_name": user.name,
                    "raised_by_email": user.email,
                    "purpose": req.purpose,
                    "description": req.description,
                    "remarks": req.remarks or "",
                    "is_payroll": "1" if req.is_payroll else "0",
                    "employee_entries": payload,
                }
                if is_general_expense and amount_value is not None:
                    data_payload["amount"] = str(amount_value)

                resp = requests.post(
                    f"{financehub_base}/api/copperbook/intake",
                    data=data_payload,
                    files=files,
                    headers={"X-Service-Token": financehub_token},
                    timeout=15,
                )
                print(f"[copperbook] push → financehub {resp.status_code}")
                if resp.ok:
                    req.remote_id = resp.json().get("id")
                    db.session.commit()
            except Exception as e:
                print("[copperbook] push to financehub failed:", e)

        # ── Professional email to raiser ────────────────────────────
        raised_on = _fmt_dt(req.created_at)

        # Raiser confirmation
        _notify(
            uid,
            f"Your CopperBook {req.request_number} was submitted.",
            req.id,
            email_subject=f"CopperBook — Request {req.request_number} Submitted Successfully",
            email_heading="Your CopperBook Request Has Been Submitted",
            email_intro=f"Dear {user.name},\n\nWe have received your request and forwarded it to the Finance team for review.",
            email_details={
                "Request Number": req.request_number,
                "Department": dept,
                "Purpose": purpose,
                "Submitted On": raised_on,
                **({"Total Amount": _fmt_money(amount_value)} if is_general_expense else {}),
            },
            email_message=(
                "No action is required from your side at this time. "
                "You will receive a follow-up email as soon as the Finance team or the CEO records a decision."
            ),
            email_closing=(
                "If you believe this request was submitted in error, please contact the Finance "
                "team directly through the Staff Portal.\n\n"
                "Warm regards,\nPrimaria HealthCare Services"
            ),
        )

        # Recipients
        if not is_payroll and not is_general_expense and mode == "employee":
            for aid in assignee_ids:
                emp = User.query.get(int(aid))
                if not emp:
                    continue
                _notify(
                    emp.id,
                    f"New CopperBook {req.request_number}: {purpose}",
                    req.id,
                    email_subject=f"CopperBook — New Request {req.request_number} Assigned to You",
                    email_heading="A New CopperBook Request Has Been Assigned to You",
                    email_intro=f"Dear {emp.name},\n\n{user.name} has routed a CopperBook request to you for review.",
                    email_details={
                        "Request Number": req.request_number,
                        "From": user.name,
                        "Department": dept,
                        "Purpose": purpose,
                        "Submitted On": raised_on,
                    },
                    email_message=(
                        "Please log in to the Staff Portal at your earliest convenience "
                        "to review the request and record the appropriate action."
                    ),
                    email_closing="Thank you for your prompt attention.\n\nBest regards,\nPrimaria HealthCare Services",
                )
        elif not is_payroll and not is_general_expense:
            for u in User.query.filter_by(department=dept, is_active=True).all():
                if u.id == uid:
                    continue
                _notify(
                    u.id,
                    f"New {dept} CopperBook {req.request_number}: {purpose}",
                    req.id,
                    email_subject=f"CopperBook — New {dept} Department Request {req.request_number}",
                    email_heading=f"New {dept} Department CopperBook Request",
                    email_intro=f"Dear {u.name},\n\nA new department-wide CopperBook request has been raised for the {dept} team.",
                    email_details={
                        "Request Number": req.request_number,
                        "From": user.name,
                        "Department": dept,
                        "Purpose": purpose,
                        "Submitted On": raised_on,
                    },
                    email_message=(
                        "Please log in to the Staff Portal to view the full details. "
                        "Any member of your department may pick up and progress this request."
                    ),
                    email_closing="Thank you.\n\nBest regards,\nPrimaria HealthCare Services",
                )

        db.session.commit()

        return jsonify({
            "message": "Submitted.",
            "id": req.id,
            "request_number": req.request_number,
        }), 201

    except Exception as e:
        db.session.rollback()
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# ─────────────────────────────────────────────────────────────────────
# Listings
# ─────────────────────────────────────────────────────────────────────
@copperbook_bp.route("/my", methods=["GET", "OPTIONS"])
@jwt_required()
def my_requests():
    if request.method == "OPTIONS":
        return ("", 204)
    uid = int(get_jwt_identity())
    rows = (CopperBookRequest.query
            .filter_by(raised_by_id=uid)
            .order_by(CopperBookRequest.created_at.desc()).all())
    return jsonify({"requests": [_serialize(r) for r in rows]}), 200


@copperbook_bp.route("/inbox", methods=["GET", "OPTIONS"])
@jwt_required()
def inbox():
    if request.method == "OPTIONS":
        return ("", 204)
    uid = int(get_jwt_identity())
    user = User.query.get(uid)
    if not user:
        return jsonify({"error": "User not found"}), 404

    if user.role == "admin":
        rows = CopperBookRequest.query.order_by(CopperBookRequest.created_at.desc()).all()
    else:
        ids = db.session.query(CopperBookAssignee.request_id).filter_by(user_id=uid)
        rows = (CopperBookRequest.query.filter(
            db.or_(
                CopperBookRequest.id.in_(ids),
                db.and_(~CopperBookRequest.assignees.any(),
                        CopperBookRequest.department == user.department),
            )
        ).order_by(CopperBookRequest.created_at.desc()).all())
    return jsonify({"requests": [_serialize(r) for r in rows]}), 200


@copperbook_bp.route("/<int:rid>", methods=["GET", "OPTIONS"])
@jwt_required()
def detail(rid):
    if request.method == "OPTIONS":
        return ("", 204)
    r = CopperBookRequest.query.get_or_404(rid)
    return jsonify(_serialize(r, include_files=True)), 200


@copperbook_bp.route("/attachment/<int:aid>", methods=["GET", "OPTIONS"])
@jwt_required()
def download(aid):
    if request.method == "OPTIONS":
        return ("", 204)
    a = CopperBookAttachment.query.get_or_404(aid)
    return Response(a.file_data, mimetype=a.mimetype or "application/octet-stream",
                    headers={"Content-Disposition": f'attachment; filename="{a.filename}"'})


@copperbook_bp.route("/employee-attachment/<int:entry_id>", methods=["GET", "OPTIONS"])
@jwt_required()
def download_employee_attachment(entry_id):
    if request.method == "OPTIONS":
        return ("", 204)
    entry = CopperBookEmployeeEntry.query.get_or_404(entry_id)
    if not entry.attachment_data:
        return jsonify({"error": "No file attached"}), 404
    return Response(
        entry.attachment_data,
        mimetype=entry.attachment_mimetype or "application/octet-stream",
        headers={"Content-Disposition":
                 f'attachment; filename="{entry.attachment_original_name or entry.attachment_filename}"'},
    )


# ─────────────────────────────────────────────────────────────────────
# SYNC — called by FinanceHub whenever a decision is made
# ─────────────────────────────────────────────────────────────────────
@copperbook_bp.route("/sync", methods=["POST", "OPTIONS"])
def sync_from_financehub():
    if request.method == "OPTIONS":
        return ("", 204)

    expected = current_app.config.get("COPPERBOOK_CALLBACK_TOKEN") or ""
    got = request.headers.get("X-Service-Token") or ""

    if not expected or expected != got:
        return jsonify({"error": "Unauthorized"}), 401

    try:
        data = request.get_json(silent=True) or {}
        remote_id = data.get("remote_id")
        if not remote_id:
            return jsonify({"error": "remote_id required"}), 400

        req = CopperBookRequest.query.get(remote_id)
        if not req:
            return jsonify({"error": f"No CopperBookRequest id={remote_id}"}), 404

        old_status = req.status
        if data.get("status"):
            req.status = data["status"]
        if data.get("finance_action_by"):
            req.finance_action_by = data["finance_action_by"]
            req.finance_action_at = datetime.utcnow()
        if data.get("finance_remarks"):
            req.finance_remarks = data["finance_remarks"]
        if data.get("ceo_action_by"):
            req.ceo_action_by = data["ceo_action_by"]
            req.ceo_action_at = datetime.utcnow()
        if data.get("ceo_remarks"):
            req.ceo_remarks = data["ceo_remarks"]

        updated_entries = data.get("employee_entries") or []
        for upd in updated_entries:
            eid = upd.get("id")
            if not eid:
                continue
            entry = CopperBookEmployeeEntry.query.get(eid)
            if not entry or entry.request_id != req.id:
                continue
            entry.status = upd.get("status", entry.status)
            entry.remarks = upd.get("remarks") or entry.remarks
            entry.action_by = upd.get("action_by") or entry.action_by
            if upd.get("action_by"):
                entry.action_at = datetime.utcnow()

        db.session.commit()
        print(f"[copperbook/sync] {req.request_number}: {old_status} → {req.status}")

        # ── Professional email back to raiser ───────────────────────
        raiser = User.query.get(req.raised_by_id)
        if raiser:
            status_label = {
                "approved": "Approved",
                "rejected": "Rejected",
                "forwarded_to_ceo": "Forwarded to CEO",
                "pending": "Pending Review",
            }.get(req.status, req.status.title())

            # Base details for both raiser and payroll employees
            base_details = {
                "Request Number": req.request_number,
                "Department": req.department,
                "Purpose": req.purpose,
                "Current Status": status_label,
            }
            if req.finance_action_by:
                base_details["Reviewed By (Finance)"] = req.finance_action_by
            if req.finance_remarks:
                base_details["Finance Remarks"] = req.finance_remarks
            if req.ceo_action_by:
                base_details["Reviewed By (CEO)"] = req.ceo_action_by
            if req.ceo_remarks:
                base_details["CEO Remarks"] = req.ceo_remarks

            status_sentence = {
                "approved": "Great news — your CopperBook request has been approved.",
                "rejected": "Your CopperBook request has been reviewed and rejected.",
                "forwarded_to_ceo": "Your CopperBook request has been forwarded to the CEO for a final decision.",
            }.get(req.status, f"Your CopperBook request status has been updated to '{status_label}'.")

            _notify(
                raiser.id,
                f"CopperBook {req.request_number} — {status_label}",
                req.id,
                email_subject=f"CopperBook — Request {req.request_number} {status_label}",
                email_heading=f"CopperBook Request {status_label}",
                email_intro=f"Dear {raiser.name},\n\n{status_sentence}",
                email_details=base_details,
                email_message=(
                    "You can view the complete approval trail and any attached files "
                    "directly from the Staff Portal."
                ),
                email_closing="Thank you.\n\nBest regards,\nPrimaria HealthCare Services",
            )

        # ── Professional email to payroll employees ─────────────────
        for upd in updated_entries:
            eid = upd.get("id")
            entry = CopperBookEmployeeEntry.query.get(eid) if eid else None
            if not entry or not entry.employee_id:
                continue
            if entry.employee_id == req.raised_by_id:
                continue
            emp = User.query.get(entry.employee_id)
            if not emp or not emp.email:
                continue

            status_label = "Approved" if entry.status == "approved" else "Rejected"
            heading = f"Payroll Entry {status_label}"
            intro = (
                f"Dear {emp.name},\n\n"
                + ("We are pleased to inform you that your payroll entry has been approved."
                   if entry.status == "approved"
                   else "Your payroll entry has been reviewed and unfortunately could not be approved at this time.")
            )
            details = {
                "Request Number": req.request_number,
                "Employee": entry.employee_name,
                "Monthly Salary": _fmt_money(entry.monthly_salary),
                "TD / DA": _fmt_money(entry.td_da),
                "Total": _fmt_money(entry.total_amount),
                "Status": status_label,
            }
            if entry.action_by:
                details["Approved By"] = entry.action_by
            if entry.remarks:
                details["Remarks"] = entry.remarks

            _notify(
                emp.id,
                f"Your payroll entry in {req.request_number} was {entry.status}.",
                req.id,
                email_subject=f"Payroll — Entry for {entry.employee_name} {status_label}",
                email_heading=heading,
                email_intro=intro,
                email_details=details,
                email_message=(
                    "If you have any questions about this decision, please reach out to your "
                    "department manager or the Finance team."
                ),
                email_closing="Warm regards,\nPrimaria HealthCare Services",
            )

        db.session.commit()
        return jsonify({"message": "Synced.", "status": req.status}), 200

    except Exception as e:
        db.session.rollback()
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500
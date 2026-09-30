# app/routes/copperbook.py
import os
import traceback
from datetime import datetime
import requests

from flask import Blueprint, request, jsonify, Response, current_app
from flask_jwt_extended import jwt_required, get_jwt_identity

from app import db, mail
from app.models import User, Notification
from app.models_copperbook import (
    CopperBookRequest, CopperBookAssignee, CopperBookAttachment,
)
from flask_mail import Message

copperbook_bp = Blueprint("copperbook", __name__)
DEPARTMENTS = ("PCM", "IT", "CareDx", "MedTech", "HR")
MAX_BYTES = 10 * 1024 * 1024


# ───────────────────────────────────────────────────────────────────────
# Helpers
# ───────────────────────────────────────────────────────────────────────
def _notify(user_id, message, related_id=None):
    try:
        db.session.add(Notification(
            user_id=user_id,
            message=message,
            is_read=False,
            related_type="copperbook",
            related_id=related_id,
        ))
    except Exception as e:
        print("[copperbook] notification insert failed:", e)

    u = User.query.get(user_id)
    if u and u.email:
        try:
            msg = Message(subject="CopperBook Update", recipients=[u.email])
            msg.body = message
            mail.send(msg)
        except Exception as e:
            print("[copperbook] mail error:", e)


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
        "finance_action_by": r.finance_action_by,
        "finance_action_at": r.finance_action_at.isoformat() if r.finance_action_at else None,
        "finance_remarks": r.finance_remarks,
        "ceo_action_by": r.ceo_action_by,
        "ceo_action_at": r.ceo_action_at.isoformat() if r.ceo_action_at else None,
        "ceo_remarks": r.ceo_remarks,
        "created_at": r.created_at.isoformat() if r.created_at else None,
    }
    if include_files:
        data["attachments"] = [
            {"id": f.id, "filename": f.filename} for f in r.attachments
        ]
    return data


def _check_service_token():
    expected = current_app.config.get("COPPERBOOK_CALLBACK_TOKEN") or ""
    got = request.headers.get("X-Service-Token") or ""
    return bool(expected) and expected == got


# ───────────────────────────────────────────────────────────────────────
# Diagnostics — hit this from a browser to test the token
# ───────────────────────────────────────────────────────────────────────
@copperbook_bp.route("/sync-ping", methods=["GET", "POST", "OPTIONS"])
def sync_ping():
    if request.method == "OPTIONS":
        return ("", 204)
    expected = current_app.config.get("COPPERBOOK_CALLBACK_TOKEN")
    got = request.headers.get("X-Service-Token")
    return jsonify({
        "expected_token_set": bool(expected),
        "received_token": got,
        "match": (expected or "") == (got or ""),
    }), 200


# ───────────────────────────────────────────────────────────────────────
# CREATE — StaffPortal employee raises a CopperBook request
# ───────────────────────────────────────────────────────────────────────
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

        if dept not in DEPARTMENTS:
            return jsonify({"error": "Invalid department."}), 400
        if mode not in ("department", "employee"):
            return jsonify({"error": "Invalid assignee mode."}), 400
        if not purpose:
            return jsonify({"error": "Purpose is required."}), 400
        if len(description) < 10:
            return jsonify({"error": "Description must be at least 10 characters."}), 400
        if mode == "employee" and not assignee_ids:
            return jsonify({"error": "Select at least one employee."}), 400

        req = CopperBookRequest(
            request_number="PENDING",
            department=dept,
            assignee_mode=mode,
            raised_by_id=uid,
            purpose=purpose,
            description=description,
            remarks=remarks,
            status="pending",
        )
        db.session.add(req)
        db.session.flush()
        req.request_number = f"CB-{1000 + req.id}"

        assignee_names = []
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
                    request_id=req.id,
                    file_data=raw,
                    filename=f.filename,
                    mimetype=f.mimetype,
                ))

        db.session.commit()

        # ── Push to FinanceHub ────────────────────────────────────────
        financehub_base = (current_app.config.get("FINANCEHUB_BASE_URL") or "").rstrip("/")
        financehub_token = current_app.config.get("FINANCEHUB_SERVICE_TOKEN") or ""

        if financehub_base and financehub_token:
            try:
                files = [
                    ("attachments", (a.filename, a.file_data, a.mimetype))
                    for a in req.attachments
                ]
                resp = requests.post(
                    f"{financehub_base}/api/copperbook/intake",
                    data={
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
                    },
                    files=files,
                    headers={"X-Service-Token": financehub_token},
                    timeout=10,
                )
                print(f"[copperbook] push → financehub {resp.status_code}")
                if resp.ok:
                    req.remote_id = resp.json().get("id")
                    db.session.commit()
                else:
                    print(f"[copperbook] push failed: {resp.text}")
            except Exception as e:
                print("[copperbook] push to financehub failed:", e)
        else:
            print("[copperbook] financehub push skipped — base or token missing")

        # ── Notify assignees + raiser ─────────────────────────────────
        if mode == "employee":
            for aid in assignee_ids:
                _notify(int(aid), f"New CopperBook {req.request_number}: {purpose}", req.id)
        else:
            for u in User.query.filter_by(department=dept, is_active=True).all():
                if u.id != uid:
                    _notify(u.id, f"New {dept} CopperBook {req.request_number}: {purpose}", req.id)
        _notify(uid, f"Your CopperBook {req.request_number} was submitted to Finance.", req.id)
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


# ───────────────────────────────────────────────────────────────────────
# LISTINGS
# ───────────────────────────────────────────────────────────────────────
@copperbook_bp.route("/my", methods=["GET", "OPTIONS"])
@jwt_required()
def my_requests():
    if request.method == "OPTIONS":
        return ("", 204)
    uid = int(get_jwt_identity())
    rows = (
        CopperBookRequest.query
        .filter_by(raised_by_id=uid)
        .order_by(CopperBookRequest.created_at.desc())
        .all()
    )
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
        rows = (
            CopperBookRequest.query.filter(
                db.or_(
                    CopperBookRequest.id.in_(ids),
                    db.and_(
                        ~CopperBookRequest.assignees.any(),
                        CopperBookRequest.department == user.department,
                    ),
                )
            )
            .order_by(CopperBookRequest.created_at.desc())
            .all()
        )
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
    return Response(
        a.file_data,
        mimetype=a.mimetype or "application/octet-stream",
        headers={"Content-Disposition": f'attachment; filename="{a.filename}"'},
    )


# ───────────────────────────────────────────────────────────────────────
# SYNC — called by FinanceHub whenever Finance/CEO acts
# ───────────────────────────────────────────────────────────────────────
@copperbook_bp.route("/sync", methods=["POST", "OPTIONS"])
def sync_from_financehub():
    if request.method == "OPTIONS":
        return ("", 204)

    expected = current_app.config.get("COPPERBOOK_CALLBACK_TOKEN") or ""
    got = request.headers.get("X-Service-Token") or ""

    print(f"[copperbook/sync] token match: {expected == got} "
          f"(expected_len={len(expected)}, got_len={len(got)})")

    if not expected or expected != got:
        return jsonify({
            "error": "Unauthorized",
            "expected_set": bool(expected),
            "received_set": bool(got),
        }), 401

    try:
        data = request.get_json(silent=True) or {}
        remote_id = data.get("remote_id")
        if not remote_id:
            return jsonify({"error": "remote_id is required"}), 400

        req = CopperBookRequest.query.get(remote_id)
        if not req:
            return jsonify({"error": f"No CopperBookRequest with id={remote_id}"}), 404

        old_status = req.status
        req.status = data.get("status", req.status)
        req.finance_action_by = data.get("finance_action_by") or req.finance_action_by
        if data.get("finance_action_by"):
            req.finance_action_at = datetime.utcnow()
        req.finance_remarks = data.get("finance_remarks") or req.finance_remarks
        req.ceo_action_by = data.get("ceo_action_by") or req.ceo_action_by
        if data.get("ceo_action_by"):
            req.ceo_action_at = datetime.utcnow()
        req.ceo_remarks = data.get("ceo_remarks") or req.ceo_remarks
        db.session.commit()

        print(f"[copperbook/sync] {req.request_number}: {old_status} → {req.status}")

        # Build a friendly message
        msg = f"CopperBook {req.request_number} status: {req.status}."
        if req.finance_remarks:
            msg += f" Finance: {req.finance_remarks}"
        if req.ceo_remarks:
            msg += f" CEO: {req.ceo_remarks}"

        _notify(req.raised_by_id, msg, req.id)
        if req.assignees:
            for a in req.assignees:
                if a.user_id != req.raised_by_id:
                    _notify(a.user_id, msg, req.id)
        else:
            for u in User.query.filter_by(department=req.department, is_active=True).all():
                if u.id != req.raised_by_id:
                    _notify(u.id, msg, req.id)
        db.session.commit()

        return jsonify({"message": "Synced.", "status": req.status}), 200

    except Exception as e:
        db.session.rollback()
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500
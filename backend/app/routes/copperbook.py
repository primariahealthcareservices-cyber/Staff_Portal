# backend/app/routes/copperbook.py
import os
import json
import traceback
from datetime import datetime
import time 
from concurrent.futures import ThreadPoolExecutor
import requests
from sqlalchemy import func, or_                      # FIX: added or_
from sqlalchemy.orm import selectinload

from flask import Blueprint, request, jsonify, Response, current_app
from flask_jwt_extended import jwt_required, get_jwt_identity

from app import db
from app.models import User, Notification
from app.models_copperbook import (
    CopperBookRequest, CopperBookAssignee, CopperBookAttachment, CopperBookEmployeeEntry,
    CopperBookMonthlyCash, CopperBookPersonalAmount,
)
from app.email_templates import send_branded_email

copperbook_bp = Blueprint("copperbook", __name__)

DEPARTMENTS = (
    "Office Administration", "CareDx", "MedTech", "IT Development",
    "IT Sales", "PCM", "Everglades (Pharmacy)", "Corporate Management", "Dental",
)
DEPARTMENT_ALIASES = {"Everglades": "Everglades (Pharmacy)"}
PAYROLL_DEPARTMENT = "Office Administration"
CORPORATE_DEPARTMENT = "Corporate Management"

PAYROLL_EMPLOYEE_CATEGORY = "Salary & Payrolls"
PAYROLL_GENERAL_CATEGORY = "General Operations"

BASE_CATEGORIES = (
    "Corpus Fund", "Referrals & Deposits", "Products & Innovation",
    "General Operations", "Camps & Events", "Marketing & Promos",
    "Travel & Hospitality", "Miscellaneous",
)
DEPT_EXTRA_CATEGORIES = {CORPORATE_DEPARTMENT: ("Capital Equity",)}

# Monthly rollback starts from the earliest year with recorded activity.
# There is no hardcoded opening balance; monthly balances roll forward from
# the first displayed month.

def allowed_categories(department: str):
    return set(BASE_CATEGORIES) | set(DEPT_EXTRA_CATEGORIES.get(department, ()))

MAX_BYTES = 10 * 1024 * 1024
_EMAIL_POOL = ThreadPoolExecutor(max_workers=4, thread_name_prefix="cb-mail")

def _norm(s):
    return "".join(ch for ch in (s or "").lower() if ch.isalnum())

def _matches_search(req, q_norm, q_raw):
    if not q_raw:
        return True
    if q_raw in (req.request_number or "").lower():
        return True
    if q_norm and q_norm in _norm(req.request_number):
        return True
    for field in (
        req.department, req.category, req.purpose, req.description,
        (req.raised_by.name if req.raised_by else ""),
    ):
        if field and q_raw in str(field).lower():
            return True
    return False

def _parse_ymd(raw):
    raw = (raw or "").strip()
    if not raw:
        return None
    try:
        return datetime.strptime(raw, "%Y-%m-%d").date()
    except ValueError:
        return None

def _apply_list_filters(rows, *, dept, status, from_date, to_date, date_basis="created"):
    if dept and dept != "all":
        rows = [r for r in rows if r.department == dept]
    if status and status != "all":
        rows = [r for r in rows if r.status == status]

    fd = _parse_ymd(from_date)
    td = _parse_ymd(to_date)

    if fd or td:
        def _row_date(r):
            if date_basis == "reference":
                return getattr(r, "reference_date", None)
            created = r.created_at
            return created.date() if created else None

        def _keep(r):
            d = _row_date(r)
            if d is None:
                return False
            if fd and d < fd:
                return False
            if td and d > td:
                return False
            return True

        rows = [r for r in rows if _keep(r)]

    return rows

def _notify(user_id, message, related_id=None, *, email_subject=None,
            email_heading=None, email_intro=None, email_details=None,
            email_message=None, email_closing=None):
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
    try:
        app = current_app._get_current_object()
    except Exception:
        return

    def _send(app_ctx):
        try:
            with app_ctx.app_context():
                send_branded_email(
                    recipient=u.email, subject=email_subject,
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

def _entry_to_dict(e, include_file=False):
    return {
        "id": e.id, "employee_id": e.employee_id, "employee_name": e.employee_name,
        "employee_department": e.employee_department,
        "monthly_salary": float(e.monthly_salary or 0),
        "td_da": float(e.td_da or 0),
        "total_amount": float(e.total_amount or 0),
        "status": e.status, "remarks": e.remarks,
        "action_by": e.action_by,
        "action_at": e.action_at.isoformat() if e.action_at else None,
        "attachment_filename": e.attachment_original_name or e.attachment_filename,
        "attachment_mimetype": e.attachment_mimetype,
    }

def _request_amount(r):
    if r.amount is not None:
        return float(r.amount)
    if r.is_payroll and r.employee_entries:
        return float(sum((e.total_amount or 0) for e in r.employee_entries))
    return None

def _serialize(r, include_files=False):
    data = {
        "id": r.id, "request_number": r.request_number, "remote_id": r.remote_id,
        "department": r.department, "business_unit": r.department,
        "category": r.category, "assignee_mode": r.assignee_mode,
        "assignee_names": [a.user.name for a in r.assignees if a.user],
        "raised_by_id": r.raised_by_id,
        "raised_by_name": r.raised_by.name if r.raised_by else None,
        "purpose": r.purpose, "description": r.description, "remarks": r.remarks,
        "status": r.status, "is_payroll": bool(r.is_payroll),
        "is_capital_equity": _is_capital_equity(r),
        "amount": _request_amount(r),
        "reference_date": r.reference_date.isoformat() if getattr(r, "reference_date", None) else None,
        "finance_action_by": r.finance_action_by,
        "finance_action_at": r.finance_action_at.isoformat() if r.finance_action_at else None,
        "finance_remarks": r.finance_remarks,
        "ceo_action_by": r.ceo_action_by,
        "ceo_action_at": r.ceo_action_at.isoformat() if r.ceo_action_at else None,
        "ceo_remarks": r.ceo_remarks,
        "created_at": r.created_at.isoformat() if r.created_at else None,
        "employee_entries": [_entry_to_dict(e) for e in r.employee_entries],
        "is_deleted": bool(getattr(r, "is_deleted", False)),
        "deleted_at": r.deleted_at.isoformat() if getattr(r, "deleted_at", None) else None,
        "deleted_by": getattr(r, "deleted_by", None),
        "deletion_remarks": getattr(r, "deletion_remarks", None),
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

def _parse_reference_date():
    raw = (request.form.get("reference_date") or "").strip()
    if not raw:
        return None, None
    try:
        return datetime.strptime(raw, "%Y-%m-%d").date(), None
    except ValueError:
        return None, "Invalid reference_date format (expected YYYY-MM-DD)."

def _intake_url():
    base = (current_app.config.get("FINANCEHUB_BASE_URL") or "").rstrip("/")
    return f"{base}/api/copperbook/intake" if base else None

def _push_to_financehub(req, user, assignee_names, payroll_mode=""):
    base = (current_app.config.get("FINANCEHUB_BASE_URL") or "").rstrip("/")
    token = (current_app.config.get("FINANCEHUB_SERVICE_TOKEN") or "").strip()

    if not base or not token:
        missing = []
        if not base: missing.append("FINANCEHUB_BASE_URL")
        if not token: missing.append("FINANCEHUB_SERVICE_TOKEN")
        msg = f"Missing config in Staff Portal: {', '.join(missing)}"
        print(f"[copperbook] push SKIPPED for {req.request_number}: {msg}")
        return False, msg

    url = f"{base}/api/copperbook/intake"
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
            "remote_id": req.id, "request_number": req.request_number,
            "department": req.department, "category": req.category or "",
            "assignee_mode": req.assignee_mode,
            "assignee_names": ", ".join(assignee_names),
            "raised_by_name": user.name if user else "",
            "raised_by_email": user.email if user else "",
            "purpose": req.purpose, "description": req.description,
            "remarks": req.remarks or "",
            "is_payroll": "1" if req.is_payroll else "0",
            "payroll_mode": payroll_mode if req.is_payroll else "",
            "employee_entries": payload,
        }
        ref = getattr(req, "reference_date", None)
        if ref is not None:
            data_payload["reference_date"] = ref.isoformat()
        amt = _request_amount(req)
        if amt is not None:
            data_payload["amount"] = str(amt)

        resp = requests.post(url, data=data_payload, files=files,
                             headers={"X-Service-Token": token}, timeout=20)

        if resp.ok:
            try:
                req.remote_id = resp.json().get("id")
            except ValueError:
                pass
            db.session.commit()
            return True, f"ok (HTTP {resp.status_code})"

        return False, f"Billing Portal returned HTTP {resp.status_code}"
    except Exception as e:
        return False, str(e)

# ============================================================================
# Personal Amount → Billing Portal mirror
#   One Staff-Portal ledger row (CopperBookPersonalAmount) becomes up to TWO
#   Billing-Portal flat transactions:
#     - "{id}-given"  for p.amount  (the new amount / debit)
#     - "{id}-paid"   for p.paid    (the payment / credit)
#   Both are upserted by remote_key, so re-pushing a row is idempotent.
# ============================================================================
def _push_personal_to_financehub(entries, event="upsert"):
    base  = (current_app.config.get("FINANCEHUB_BASE_URL") or "").rstrip("/")
    token = (current_app.config.get("FINANCEHUB_SERVICE_TOKEN") or "").strip()
    if not base or not token:
        print("[personal-sync] FINANCEHUB_BASE_URL / FINANCEHUB_SERVICE_TOKEN not set")
        return False, "Missing FINANCEHUB_BASE_URL / FINANCEHUB_SERVICE_TOKEN"

    txns = []
    for p in entries:
        if event == "delete":
            txns.append({"remote_key": f"{p.id}-given", "event": "delete"})
            txns.append({"remote_key": f"{p.id}-paid",  "event": "delete"})
            continue

        given = float(p.amount or 0)
        paid  = float(p.paid   or 0)
        date_ = p.entry_date.isoformat() if p.entry_date else None
        base_note = (p.remarks or "").strip()

        if given > 0:
            txns.append({
                "remote_key":          f"{p.id}-given",
                "employee_name":       p.employee_name,
                "employee_department": p.department,
                "txn_type":            "given",
                "amount":              given,
                "txn_date":            date_,
                "note":                (base_note or None),
            })

        if paid > 0:
            pay_tag = (p.payment_type or "").strip()
            note = f"{pay_tag} payment" if pay_tag else "Payment"
            if base_note:
                note += f" — {base_note}"
            txns.append({
                "remote_key":          f"{p.id}-paid",
                "employee_name":       p.employee_name,
                "employee_department": p.department,
                "txn_type":            "paid",
                "amount":              paid,
                "txn_date":            date_,
                "note":                note[:500],
            })

    if not txns:
        return True, "nothing to send"

    try:
        resp = requests.post(
            f"{base}/api/copperbook/intake-personal",
            json={"transactions": txns},
            headers={"X-Service-Token": token},
            timeout=10,
        )
        if resp.ok:
            return True, "ok"
        print(f"[personal-sync] HTTP {resp.status_code}: {resp.text[:300]}")
        return False, f"Billing Portal HTTP {resp.status_code}"
    except Exception as e:
        print(f"[personal-sync] error: {e}")
        return False, str(e)

# ============================================================================
# Monthly Rollback Calculation & Sync endpoints
# ============================================================================

# FIX: identical to the Billing Portal check ("corporate management", not just "corporate")
def _is_capital_equity(r):
    cat = (r.category or "").strip().lower()
    dept = (r.department or "").strip().lower()
    return cat == "capital equity" and "corporate management" in dept

# OPTION B (final): DO NOT promote pending -> parent.
#
# Earlier we promoted pending entries to the parent's status (approved /
# rejected) so legacy data — where Billing had approved the parent but never
# synced per-entry decisions back to Staff — would still show up in the
# Approval column. That promotion also promoted STALE pending entries: ones
# Billing had explicitly marked rejected (or approved) but the sync had never
# delivered to Staff. Those entries inflated the Staff Portal Approval total
# vs Billing (Oct 2026 was ₹29.79L on Staff vs ₹18.70L on Billing).
#
# The Approval column must contain ONLY entries that are literally approved.
# Pending entries contribute ₹0 to Approval, regardless of the parent. If a
# request later gets its entries approved, those entries will show up at that
# point, correctly. This makes Staff == Billing by construction: both sides
# now depend only on the entry's own status column.
def _entry_status(r, e):
    return e.status or "pending"

def _amounts_by_status(r):
    out = {"approved": 0.0, "rejected": 0.0, "pending": 0.0}
    if r.is_payroll and r.employee_entries:
        for e in r.employee_entries:
            st = _entry_status(r, e)          # <-- no promotion
            key = st if st in out else "pending"
            out[key] += float(e.total_amount or 0)
        return out
    amt = float(_request_amount(r) or 0)
    if r.status == "approved":
        out["approved"] = amt
    elif r.status == "rejected":
        out["rejected"] = amt
    else:
        out["pending"] = amt
    return out

def _effective_date(r):
    ref = getattr(r, "reference_date", None)
    if ref: return ref
    return r.created_at.date() if r.created_at else None

# FIX: new helper — soft-deleted requests must NOT count in the Monthly Rollback.
# (The Billing Portal physically deletes rows, so they never count there.)
def _active_requests():
    q = CopperBookRequest.query.options(
        selectinload(CopperBookRequest.employee_entries)
    )
    if hasattr(CopperBookRequest, "is_deleted"):
        q = q.filter(or_(CopperBookRequest.is_deleted == False,
                         CopperBookRequest.is_deleted.is_(None)))
    return q.all()

def _monthly_rollback_staff():
    rows = _active_requests()      # FIX: was CopperBookRequest.query.options(...).all()

    per_month = {}
    for r in rows:
        d = _effective_date(r)
        if d is None: continue
        if _is_capital_equity(r):
            if r.status == "rejected": continue
            ce, ap = float(_request_amount(r) or 0), 0.0
        else:
            ce, ap = 0.0, _amounts_by_status(r)["approved"]
        b = per_month.setdefault((d.year, d.month), [0.0, 0.0])
        b[0] += ce
        b[1] += ap

    today = datetime.utcnow().date()
    cash_overrides = {
        c.month: float(c.available_cash)
        for c in CopperBookMonthlyCash.query.all()
    }

    # Include every recorded year (requests and manual cash records), beginning
    # in January of the earliest year so that 2024 is shown alongside 2025/2026.
    recorded_years = [year for year, _month in per_month]
    for month_key in cash_overrides:
        try:
            year_text, month_text = str(month_key).split('-', 1)
            year, month = int(year_text), int(month_text)
            if 1 <= month <= 12:
                recorded_years.append(year)
        except (TypeError, ValueError):
            continue

    first_year = min(recorded_years, default=today.year)
    first = (first_year, 1)
    last = max(max(per_month, default=first), (today.year, today.month))
    if cash_overrides:
        valid_cash_months = []
        for month_key in cash_overrides:
            try:
                year_text, month_text = str(month_key).split('-', 1)
                year, month = int(year_text), int(month_text)
                if 1 <= month <= 12:
                    valid_cash_months.append((year, month))
            except (TypeError, ValueError):
                continue
        if valid_cash_months:
            last = max(last, max(valid_cash_months))

    result = []
    prev_current_balance = 0.0
    running_approved = 0.0

    y, m = first
    while (y, m) <= last:
        # No reset inside the loop: every month after the first rolls from
        # the previous month's Current Balance.
        ce, ap = per_month.get((y, m), (0.0, 0.0))

        roll_over_balance = round(prev_current_balance, 2)
        actual_balance    = round(roll_over_balance + ce, 2)
        current_balance   = round(actual_balance - ap, 2)

        month_str = f"{y:04d}-{m:02d}"
        if month_str in cash_overrides:
            available_cash = cash_overrides[month_str]
            discrepancy = round(current_balance - available_cash, 2)
        else:
            available_cash = current_balance
            discrepancy = 0.0

        running_approved += ap

        result.append({
            "month":               month_str,
            "capital_equity":      round(ce, 2),
            "approved":            round(ap, 2),
            "balance":             current_balance,
            "equity_added":        round(ce, 2),
            "roll_over_balance":   roll_over_balance,
            "actual_balance":      actual_balance,
            "cumulative_approved": round(running_approved, 2),
            "current_balance":     current_balance,
            "available_cash":      available_cash,
            "cash_is_manual":      month_str in cash_overrides,
            "discrepancy":         discrepancy,
        })

        prev_current_balance = current_balance
        m += 1
        if m == 13:
            y, m = y + 1, 1

    return result

@copperbook_bp.route("/monthly-rollback", methods=["GET"])
@jwt_required()
def get_monthly_rollback():
    """Return the Billing Portal's authoritative Monthly Rollback rows.

    Do not fall back to the Staff Portal's local request copy: that database can
    contain stale/duplicate records and has already produced different totals.
    """
    base = (current_app.config.get("FINANCEHUB_BASE_URL") or "").rstrip("/")
    token = (current_app.config.get("FINANCEHUB_SERVICE_TOKEN") or "").strip()
    if not base or not token:
        return jsonify({
            "error": "Billing Portal sync is not configured. Check FINANCEHUB_BASE_URL and FINANCEHUB_SERVICE_TOKEN."
        }), 503

    try:
        resp = requests.get(
            f"{base}/api/copperbook/monthly-rollback-sync",
            headers={"X-Service-Token": token},
            timeout=20,
        )
        if not resp.ok:
            print(f"[monthly-rollback] Billing Portal returned HTTP {resp.status_code}: {(resp.text or '')[:300]}")
            return jsonify({"error": "Could not fetch Monthly Rollback from Billing Portal."}), 502
        rows = resp.json()
        if not isinstance(rows, list):
            print("[monthly-rollback] Billing Portal response was not a list")
            return jsonify({"error": "Invalid Monthly Rollback response from Billing Portal."}), 502

        # Keep Approval mathematically tied to the authoritative ledger values.
        # For every month: Current Balance = Actual Balance - Approval.
        # This prevents a stale/legacy `approved` field from showing a different
        # amount while the balances already match the Billing Portal.
        for row in rows:
            if not isinstance(row, dict):
                continue
            if row.get("actual_balance") is not None and row.get("current_balance") is not None:
                row["approved"] = round(
                    float(row["actual_balance"] or 0) - float(row["current_balance"] or 0),
                    2,
                )
        return jsonify(rows), 200
    except Exception as e:
        print(f"[monthly-rollback] Billing Portal fetch failed: {e}")
        return jsonify({"error": "Could not connect to Billing Portal for Monthly Rollback."}), 502

@copperbook_bp.route("/monthly-cash", methods=["POST", "OPTIONS"])
@jwt_required()
def update_monthly_cash():
    if request.method == "OPTIONS": return ("", 204)
    uid = int(get_jwt_identity())
    user = User.query.get(uid)
    if not user or user.role not in ("SuperAdmin", "admin", "Corporate"):
        return jsonify({"error": "Forbidden"}), 403

    data = request.get_json(silent=True) or {}
    month = data.get("month")
    amount = data.get("available_cash")

    if not month or amount is None:
        return jsonify({"error": "month and available_cash are required"}), 400

    cash = CopperBookMonthlyCash.query.filter_by(month=month).first()
    if not cash:
        cash = CopperBookMonthlyCash(month=month, available_cash=amount)
        db.session.add(cash)
    else:
        cash.available_cash = amount

    db.session.commit()

    # Sync to Billing Portal
    base = (current_app.config.get("FINANCEHUB_BASE_URL") or "").rstrip("/")
    token = (current_app.config.get("FINANCEHUB_SERVICE_TOKEN") or "").strip()
    if base and token:
        try:
            sync_resp = requests.post(
                f"{base}/api/copperbook/intake-cash",
                json={"month": month, "available_cash": float(amount)},
                headers={"X-Service-Token": token},
                timeout=5,
            )
            if not sync_resp.ok:
                return jsonify({
                    "message": "Saved locally, but Billing Portal did not accept the cash update.",
                    "warning": f"HTTP {sync_resp.status_code}",
                }), 200
        except Exception as e:
            print(f"[copperbook] cash sync to billing portal failed: {e}")
            return jsonify({"message": "Saved locally, but failed to sync to Billing Portal.", "warning": str(e)}), 200

    return jsonify({"message": "Cash updated", "month": month, "available_cash": amount}), 200

# ============================================================================
# Personal Amount endpoints (LEDGER logic — same as Billing Portal ledger)
#   Total   = Outstanding (last balance of this person) + New Amount
#   Balance = Total - Paid
#   New Amount and Paid are OPTIONAL (blank = 0) but at least one must be > 0
# ============================================================================
PERSONAL_PAYMENT_TYPES = ("UPI", "Cash", "Card", "Cheque", "NEFT", "Bank", "Others")

def _pa_total(p):
    return float(p.total_amount) if p.total_amount is not None else float(p.amount or 0)

def _pa_paid(p):
    return float(p.paid or 0)

def _pa_balance(p):
    return round(_pa_total(p) - _pa_paid(p), 2)

def _pa_by_person(name):
    return CopperBookPersonalAmount.query.filter(
        func.lower(func.trim(CopperBookPersonalAmount.employee_name)) == (name or "").strip().lower()
    )

def _pa_outstanding(name):
    last = _pa_by_person(name).order_by(CopperBookPersonalAmount.id.desc()).first()
    return _pa_balance(last) if last else 0.0

def _pa_num(raw):
    """Blank / None -> 0.0 ; invalid -> raises ValueError."""
    if raw is None:
        return 0.0
    if isinstance(raw, str):
        raw = raw.strip()
        if raw == "":
            return 0.0
    return float(raw)

def _serialize_personal_amount(p):
    new_amt = float(p.amount or 0)
    paid = _pa_paid(p)
    if new_amt > 0 and paid > 0:
        particulars = "Amount & Payment"
    elif new_amt > 0:
        particulars = "Amount"
    elif paid > 0:
        particulars = "Payment"
    else:
        particulars = "—"
    return {
        "id": p.id,
        "employee_name": p.employee_name,
        "department": p.department,
        "date": p.entry_date.isoformat() if p.entry_date else None,
        "amount": new_amt,              # kept for backward compatibility
        "new_amount": new_amt,
        "total_amount": round(_pa_total(p), 2),
        "paid": paid,
        "balance": _pa_balance(p),
        "debit": new_amt,
        "credit": paid,
        "particulars": particulars,
        "payment_type": p.payment_type,
        "remarks": p.remarks,
        "created_by_id": p.created_by_id,
        "created_at": p.created_at.isoformat() if p.created_at else None,
    }

@copperbook_bp.route("/departments", methods=["GET", "OPTIONS"])
@jwt_required()
def list_departments():
    if request.method == "OPTIONS":
        return ("", 204)
    return jsonify({"departments": list(DEPARTMENTS)}), 200

@copperbook_bp.route("/personal-amount/summary", methods=["GET", "OPTIONS"])
@jwt_required()
def personal_amount_summary():
    """One row per employee: how many entries, total given, total paid, outstanding."""
    if request.method == "OPTIONS":
        return ("", 204)

    rows = (CopperBookPersonalAmount.query
            .order_by(CopperBookPersonalAmount.id.asc())
            .all())

    people = {}
    for p in rows:
        display = (p.employee_name or "").strip()
        if not display:
            continue
        key = display.lower()
        d = people.setdefault(key, {
            "employee_name": display,
            "department": p.department,
            "entries": 0,
            "total_given": 0.0,
            "total_paid": 0.0,
            "outstanding": 0.0,
            "last_date": None,
            "_last_id": 0,
        })
        d["entries"] += 1
        d["total_given"] += float(p.amount or 0)
        d["total_paid"] += _pa_paid(p)
        # rows are ordered by id asc, so the last one seen is the latest
        d["employee_name"] = display
        d["department"] = p.department
        d["outstanding"] = _pa_balance(p)
        d["last_date"] = p.entry_date.isoformat() if p.entry_date else d["last_date"]
        d["_last_id"] = p.id

    out = []
    for d in people.values():
        d["total_given"] = round(d["total_given"], 2)
        d["total_paid"] = round(d["total_paid"], 2)
        out.append(d)

    # most recently active first
    out.sort(key=lambda x: x["_last_id"], reverse=True)
    for d in out:
        d.pop("_last_id", None)

    return jsonify({"employees": out, "count": len(out)}), 200

@copperbook_bp.route("/personal-amount/history", methods=["GET", "OPTIONS"])
@jwt_required()
def personal_amount_history():
    if request.method == "OPTIONS":
        return ("", 204)
    name = (request.args.get("customer") or "").strip()
    if not name:
        return jsonify({"history": [], "outstanding": 0}), 200
    rows = _pa_by_person(name).order_by(CopperBookPersonalAmount.id.asc()).all()
    history = [_serialize_personal_amount(r) for r in rows]
    outstanding = history[-1]["balance"] if history else 0.0
    return jsonify({"history": history, "outstanding": outstanding}), 200

@copperbook_bp.route("/personal-amount", methods=["POST", "OPTIONS"])
@jwt_required()
def create_personal_amount():
    if request.method == "OPTIONS":
        return ("", 204)
    try:
        uid = int(get_jwt_identity())
        if not User.query.get(uid):
            return jsonify({"error": "User not found"}), 404

        data = request.get_json(silent=True) or {}
        name = (data.get("employee_name") or "").strip()
        dept = (data.get("department") or "").strip()
        dept = DEPARTMENT_ALIASES.get(dept, dept)
        payment_type = (data.get("payment_type") or "").strip()
        remarks = (data.get("remarks") or "").strip()
        date_raw = (data.get("date") or "").strip()

        if not name:
            return jsonify({"error": "Employee name is required."}), 400
        if dept not in DEPARTMENTS:
            return jsonify({"error": "Invalid department."}), 400
        try:
            entry_date = datetime.strptime(date_raw, "%Y-%m-%d").date()
        except ValueError:
            return jsonify({"error": "Invalid date (expected YYYY-MM-DD)."}), 400

        # New amount & paid are OPTIONAL: blank -> 0
        try:
            new_amount = _pa_num(data.get("new_amount"))
            paid = _pa_num(data.get("paid"))
        except (TypeError, ValueError):
            return jsonify({"error": "New amount and paid must be valid numbers."}), 400
        if new_amount < 0 or paid < 0:
            return jsonify({"error": "Amounts cannot be negative."}), 400
        if new_amount == 0 and paid == 0:
            return jsonify({"error": "Enter a new amount, a paid amount, or both."}), 400

        # Payment type is only needed when something was paid
        if paid > 0 and not payment_type:
            return jsonify({"error": "Payment type is required when a paid amount is entered."}), 400
        if len(payment_type) > 50:
            return jsonify({"error": "Payment type is too long."}), 400
        if not remarks:
            return jsonify({"error": "Remarks are required."}), 400

        # Server calculates the ledger — never trusts the browser
        outstanding = _pa_outstanding(name)
        total = round(outstanding + new_amount, 2)
        if total <= 0:
            return jsonify({"error": "Total amount must be greater than 0."}), 400
        if paid > total + 0.005:
            return jsonify({"error": f"Paid (₹{paid:,.2f}) cannot be more than Total (₹{total:,.2f})."}), 400

        entry = CopperBookPersonalAmount(
            employee_name=name,
            amount=new_amount,
            total_amount=total,
            paid=paid,
            payment_type=payment_type or None,
            entry_date=entry_date,
            department=dept,
            remarks=remarks,
            created_by_id=uid,
        )
        db.session.add(entry)
        db.session.commit()

        # ── mirror to Billing Portal ──
        ok, msg = _push_personal_to_financehub([entry])
        if not ok:
            print(f"[personal-sync] row {entry.id} not mirrored: {msg}")

        return jsonify({
            "message": "Ledger entry saved.",
            "entry": _serialize_personal_amount(entry),
            "financehub_synced": ok,
            "financehub_message": None if ok else msg,
        }), 201
    except Exception as e:
        db.session.rollback()
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500

@copperbook_bp.route("/personal-amount", methods=["GET", "OPTIONS"])
@jwt_required()
def list_personal_amounts():
    if request.method == "OPTIONS":
        return ("", 204)
    rows = (CopperBookPersonalAmount.query
            .order_by(CopperBookPersonalAmount.id.desc())
            .all())
    return jsonify({"entries": [_serialize_personal_amount(p) for p in rows]}), 200

# ── Backfill: mirror every Personal Amount row to the Billing Portal ──
@copperbook_bp.route("/sync-personal-all", methods=["POST", "OPTIONS"])
@jwt_required()
def sync_personal_all():
    """Admin one-shot: mirror every CopperBookPersonalAmount row to the Billing Portal."""
    if request.method == "OPTIONS":
        return ("", 204)
    user = User.query.get(int(get_jwt_identity()))
    if not user or user.role not in ("admin", "SuperAdmin", "Corporate"):
        return jsonify({"error": "Admin only."}), 403

    rows = (CopperBookPersonalAmount.query
            .order_by(CopperBookPersonalAmount.id.asc())
            .all())
    if not rows:
        return jsonify({"count": 0, "synced": True, "message": "Nothing to sync."}), 200

    ok, msg = _push_personal_to_financehub(rows)
    return jsonify({
        "count":   len(rows),
        "synced":  ok,
        "message": msg,
    }), (200 if ok else 502)
# ============================================================================

@copperbook_bp.route("/config-check", methods=["GET", "OPTIONS"])
@jwt_required()
def config_check():
    if request.method == "OPTIONS":
        return ("", 204)
    user = User.query.get(int(get_jwt_identity()))
    if not user or user.role != "admin":
        return jsonify({"error": "Admin only."}), 403

    base = (current_app.config.get("FINANCEHUB_BASE_URL") or "").rstrip("/")
    token = (current_app.config.get("FINANCEHUB_SERVICE_TOKEN") or "").strip()
    callback = (current_app.config.get("COPPERBOOK_CALLBACK_TOKEN") or "").strip()

    def _preview(s):
        if not s: return None
        return (s[:4] + "…" + s[-4:]) if len(s) >= 10 else "***"

    return jsonify({
        "FINANCEHUB_BASE_URL": base or None,
        "FINANCEHUB_BASE_URL_set": bool(base),
        "FINANCEHUB_SERVICE_TOKEN_set": bool(token),
        "FINANCEHUB_SERVICE_TOKEN_length": len(token),
        "FINANCEHUB_SERVICE_TOKEN_preview": _preview(token),
        "COPPERBOOK_CALLBACK_TOKEN_set": bool(callback),
        "resolved_intake_url": f"{base}/api/copperbook/intake" if base else None,
        "resolved_ping_url": f"{base}/api/copperbook/intake-ping" if base else None,
    }), 200

@copperbook_bp.route("/test-push", methods=["POST", "OPTIONS"])
@jwt_required()
def test_push():
    if request.method == "OPTIONS":
        return ("", 204)
    user = User.query.get(int(get_jwt_identity()))
    if not user or user.role != "admin":
        return jsonify({"error": "Admin only."}), 403

    base = (current_app.config.get("FINANCEHUB_BASE_URL") or "").rstrip("/")
    token = (current_app.config.get("FINANCEHUB_SERVICE_TOKEN") or "").strip()
    url = f"{base}/api/copperbook/intake" if base else None

    diag = {"url": url, "base_url_set": bool(base), "token_set": bool(token),
            "token_length": len(token)}

    if not base or not token:
        diag["ok"] = False
        diag["error"] = "FINANCEHUB_BASE_URL and/or FINANCEHUB_SERVICE_TOKEN not set"
        return jsonify(diag), 200

    try:
        test_payload = {
            "remote_id": "test", "request_number": "TEST-PUSH",
            "department": "Dental", "category": "Miscellaneous",
            "assignee_mode": "department", "assignee_names": "Test User",
            "raised_by_name": user.name, "raised_by_email": user.email,
            "purpose": "STAFF PORTAL TEST PUSH — please ignore",
            "description": "Connectivity test from Staff Portal. Safe to delete on Billing Portal side.",
            "remarks": "", "is_payroll": "0", "payroll_mode": "",
            "employee_entries": json.dumps([]),
            "reference_date": datetime.utcnow().date().isoformat(),
            "amount": "1.00",
        }
        resp = requests.post(url, data=test_payload,
                             headers={"X-Service-Token": token}, timeout=15)
        diag["status_code"] = resp.status_code
        diag["response_text"] = (resp.text or "")[:1000]
        diag["ok"] = resp.ok
        if resp.ok:
            try:
                diag["response_json"] = resp.json()
            except ValueError:
                pass
    except Exception as e:
        diag["ok"] = False
        diag["error"] = str(e)
    return jsonify(diag), 200

@copperbook_bp.route("/unpushed", methods=["GET", "OPTIONS"])
@jwt_required()
def unpushed():
    if request.method == "OPTIONS":
        return ("", 204)
    user = User.query.get(int(get_jwt_identity()))
    if not user or user.role != "admin":
        return jsonify({"error": "Admin only."}), 403

    rows = (CopperBookRequest.query
            .filter(CopperBookRequest.remote_id.is_(None))
            .order_by(CopperBookRequest.created_at.asc()).all())
    return jsonify({
        "count": len(rows),
        "requests": [{
            "id": r.id, "request_number": r.request_number,
            "department": r.department,
            "created_at": r.created_at.isoformat() if r.created_at else None,
            "status": r.status,
        } for r in rows],
    }), 200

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

@copperbook_bp.route("/financehub-check", methods=["GET", "OPTIONS"])
@jwt_required()
def financehub_check():
    if request.method == "OPTIONS":
        return ("", 204)
    user = User.query.get(int(get_jwt_identity()))
    if not user or user.role != "admin":
        return jsonify({"error": "Admin only."}), 403

    base = (current_app.config.get("FINANCEHUB_BASE_URL") or "").rstrip("/")
    token = (current_app.config.get("FINANCEHUB_SERVICE_TOKEN") or "").strip()
    out = {
        "base_url": base or None, "token_set": bool(token),
        "token_length": len(token),
        "intake_url": f"{base}/api/copperbook/intake" if base else None,
        "ping_url": f"{base}/api/copperbook/intake-ping" if base else None,
    }
    if not base or not token:
        out["ok"] = False
        out["problem"] = "FINANCEHUB_BASE_URL or FINANCEHUB_SERVICE_TOKEN missing in Staff Portal config."
        return jsonify(out), 200
    try:
        r = requests.get(out["ping_url"],
                         headers={"X-Service-Token": token}, timeout=8)
        out["status_code"] = r.status_code
        out["response"] = (r.text or "")[:500]
        out["ok"] = r.ok
    except Exception as e:
        out["ok"] = False
        out["problem"] = f"Could not reach FinanceHub: {e}"
    return jsonify(out), 200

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
        dept = DEPARTMENT_ALIASES.get(dept, dept)
        category = (request.form.get("category") or "").strip()
        mode = (request.form.get("assignee_mode") or "department").strip()
        purpose = (request.form.get("purpose") or "").strip()
        description = (request.form.get("description") or "").strip()
        remarks = (request.form.get("remarks") or "").strip() or None
        assignee_ids = [a.strip() for a in request.form.getlist("assignee_ids") if a.strip()]
        payroll_mode = (request.form.get("payroll_mode") or "employees").strip()

        is_payroll = dept == PAYROLL_DEPARTMENT
        per_employee_payroll = is_payroll and payroll_mode == "employees"

        reference_date, ref_err = _parse_reference_date()
        if ref_err:
            return jsonify({"error": ref_err}), 400

        if dept not in DEPARTMENTS:
            return jsonify({"error": "Invalid department."}), 400
        if not purpose:
            return jsonify({"error": "Purpose is required."}), 400
        if len(description) < 10:
            return jsonify({"error": "Description must be at least 10 characters."}), 400

        try:
            employee_entries = json.loads(request.form.get("employee_entries") or "[]")
        except Exception:
            employee_entries = []

        amount_value = None
        raw_amt = (request.form.get("amount") or "").strip()

        if per_employee_payroll:
            if not employee_entries:
                return jsonify({"error": "At least one employee entry is required."}), 400
            emp_ids = [e.get("employee_id") for e in employee_entries if e.get("employee_id")]
            if len(emp_ids) != len(set(emp_ids)):
                return jsonify({"error": "Duplicate employees detected."}), 400
            try:
                amount_value = round(sum(
                    float(e.get("monthly_salary") or 0) + float(e.get("td_da") or 0)
                    for e in employee_entries), 2)
            except (TypeError, ValueError):
                return jsonify({"error": "Invalid salary values."}), 400
            if amount_value <= 0:
                return jsonify({"error": "Payroll total must be greater than 0."}), 400
            category = PAYROLL_EMPLOYEE_CATEGORY
        else:
            if not raw_amt:
                return jsonify({"error": "Amount is required."}), 400
            try:
                amount_value = float(raw_amt)
            except (TypeError, ValueError):
                return jsonify({"error": "Amount must be a valid number."}), 400
            if amount_value <= 0:
                return jsonify({"error": "Amount must be greater than 0."}), 400

            if is_payroll:
                employee_entries = []
                category = PAYROLL_GENERAL_CATEGORY
            else:
                if category not in allowed_categories(dept):
                    return jsonify({
                        "error": f"Category '{category or '(none)'}' is not valid for {dept}."
                    }), 400
                if mode not in ("department", "employee"):
                    return jsonify({"error": "Invalid assignee mode."}), 400
                if mode == "employee" and not assignee_ids:
                    return jsonify({"error": "Select at least one employee."}), 400

        req = CopperBookRequest(
            request_number="PENDING", department=dept, category=category,
            assignee_mode="department" if is_payroll else mode,
            raised_by_id=uid, purpose=purpose, description=description,
            remarks=remarks, status="pending", is_payroll=is_payroll,
            amount=amount_value,
        )
        if hasattr(CopperBookRequest, "reference_date"):
            req.reference_date = reference_date

        db.session.add(req)
        db.session.flush()
        req.request_number = f"CB-{1000 + req.id}"

        assignee_names = []

        if per_employee_payroll:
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
                    request_id=req.id, employee_id=e.get("employee_id"),
                    employee_name=emp_name,
                    employee_department=(e.get("employee_department") or "").strip() or None,
                    monthly_salary=ms, td_da=td, total_amount=ms + td, status="pending",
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
        elif not is_payroll:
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

        sync_ok, sync_msg = _push_to_financehub(
            req, user, assignee_names, payroll_mode if is_payroll else ""
        )

        raised_on = _fmt_dt(req.created_at)
        email_details = {
            "Request Number": req.request_number, "Department": dept,
            "Category": category, "Purpose": purpose, "Submitted On": raised_on,
        }
        if reference_date is not None:
            email_details["Reference Date"] = reference_date.strftime("%d %b %Y")
        if amount_value is not None:
            email_details["Total Amount"] = _fmt_money(amount_value)

        _notify(
            uid, f"Your CopperBook {req.request_number} was submitted.", req.id,
            email_subject=f"CopperBook — Request {req.request_number} Submitted Successfully",
            email_heading="Your CopperBook Request Has Been Submitted",
            email_intro=f"Dear {user.name},\n\nWe have received your request and forwarded it to the Finance team for review.",
            email_details=email_details,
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

        if not is_payroll and mode == "employee":
            for aid in assignee_ids:
                emp = User.query.get(int(aid))
                if not emp:
                    continue
                assignee_details = {
                    "Request Number": req.request_number, "From": user.name,
                    "Department": dept, "Category": category,
                    "Purpose": purpose, "Submitted On": raised_on,
                }
                if reference_date is not None:
                    assignee_details["Reference Date"] = reference_date.strftime("%d %b %Y")
                _notify(
                    emp.id, f"New CopperBook {req.request_number}: {purpose}", req.id,
                    email_subject=f"CopperBook — New Request {req.request_number} Assigned to You",
                    email_heading="A New CopperBook Request Has Been Assigned to You",
                    email_intro=f"Dear {emp.name},\n\n{user.name} has routed a CopperBook request to you for review.",
                    email_details=assignee_details,
                    email_message=(
                        "Please log in to the Staff Portal at your earliest convenience "
                        "to review the request and record the appropriate action."
                    ),
                    email_closing="Thank you for your prompt attention.\n\nBest regards,\nPrimaria HealthCare Services",
                )
        elif not is_payroll:
            for u in User.query.filter_by(department=dept, is_active=True).all():
                if u.id == uid:
                    continue
                dept_details = {
                    "Request Number": req.request_number, "From": user.name,
                    "Department": dept, "Category": category,
                    "Purpose": purpose, "Submitted On": raised_on,
                }
                if reference_date is not None:
                    dept_details["Reference Date"] = reference_date.strftime("%d %b %Y")
                _notify(
                    u.id, f"New {dept} CopperBook {req.request_number}: {purpose}", req.id,
                    email_subject=f"CopperBook — New {dept} Department Request {req.request_number}",
                    email_heading=f"New {dept} Department CopperBook Request",
                    email_intro=f"Dear {u.name},\n\nA new department-wide CopperBook request has been raised for the {dept} team.",
                    email_details=dept_details,
                    email_message=(
                        "Please log in to the Staff Portal to view the full details. "
                        "Any member of your department may pick up and progress this request."
                    ),
                    email_closing="Thank you.\n\nBest regards,\nPrimaria HealthCare Services",
                )

        db.session.commit()

        resp_body = {
            "message": "Submitted.", "id": req.id,
            "request_number": req.request_number,
            "financehub_synced": bool(sync_ok),
            "financehub_intake_url": _intake_url(),
        }
        if not sync_ok:
            resp_body["financehub_message"] = sync_msg
        return jsonify(resp_body), 201

    except Exception as e:
        db.session.rollback()
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


def _resync_one(req):
    user = req.raised_by
    names = [a.user.name for a in req.assignees if a.user]
    mode = "employees" if (req.is_payroll and req.employee_entries) else ("general" if req.is_payroll else "")
    return _push_to_financehub(req, user, names, mode)

@copperbook_bp.route("/resync/<int:rid>", methods=["POST", "OPTIONS"])
@jwt_required()
def resync_one(rid):
    if request.method == "OPTIONS":
        return ("", 204)
    user = User.query.get(int(get_jwt_identity()))
    if not user or user.role != "admin":
        return jsonify({"error": "Admin only."}), 403
    req = CopperBookRequest.query.get_or_404(rid)
    ok, msg = _resync_one(req)
    return jsonify({
        "request_number": req.request_number, "synced": ok,
        "message": msg, "intake_url": _intake_url(),
    }), (200 if ok else 502)

@copperbook_bp.route("/resync-pending", methods=["POST", "OPTIONS"])
@jwt_required()
def resync_pending():
    if request.method == "OPTIONS":
        return ("", 204)
    user = User.query.get(int(get_jwt_identity()))
    if not user or user.role != "admin":
        return jsonify({"error": "Admin only."}), 403

    pending = (CopperBookRequest.query
               .filter(CopperBookRequest.remote_id.is_(None))
               .order_by(CopperBookRequest.id.asc()).all())
    results = []
    for req in pending:
        ok, msg = _resync_one(req)
        results.append({"request_number": req.request_number, "synced": ok,
                        "message": None if ok else msg})
    return jsonify({
        "attempted": len(results),
        "synced": sum(1 for r in results if r["synced"]),
        "failed": sum(1 for r in results if not r["synced"]),
        "intake_url": _intake_url(),
        "results": results,
    }), 200
# ---------------------------------------------------------------------------
# Path A: one-shot backfill of missing rows into the Billing Portal.
#   - Admin-only
#   - Skips rows Billing already has (uses /api/copperbook/by-number/<rn>)
#   - Re-uses _resync_one() -> _push_to_financehub(), i.e. the exact same
#     code path as a normal new request. No raw SQL, no direct DB writes
#     into Billing.
# ---------------------------------------------------------------------------
@copperbook_bp.route("/admin/backfill-billing", methods=["POST", "OPTIONS"])
@jwt_required()
def backfill_billing():
    if request.method == "OPTIONS":
        return ("", 204)

    user = User.query.get(int(get_jwt_identity()))
    if not user or user.role not in ("SuperAdmin", "admin"):
        return jsonify({"error": "Forbidden"}), 403

    base  = (current_app.config.get("FINANCEHUB_BASE_URL") or "").rstrip("/")
    token = (current_app.config.get("FINANCEHUB_SERVICE_TOKEN") or "").strip()
    if not base or not token:
        return jsonify({
            "error": "FINANCEHUB_BASE_URL and/or FINANCEHUB_SERVICE_TOKEN not configured"
        }), 500

    # _active_requests() already excludes soft-deleted rows and eager-loads
    # employee_entries, so _resync_one() has everything it needs.
    rows = _active_requests()

    sent = ok = failed = skipped = 0
    failures = []

    for r in rows:
        # ---- Precheck: does Billing already have this request_number? ----
        try:
            head = requests.get(
                f"{base}/api/copperbook/by-number/{r.request_number}",
                headers={"X-Service-Token": token},
                timeout=5,
            )
            if head.status_code == 200:
                skipped += 1
                continue
        except Exception as e:
            # Network hiccup on the precheck — fall through and POST anyway.
            print(f"[backfill-billing] precheck failed for {r.request_number}: {e}")

        # ---- Same code path as a normal new request ----
        sync_ok, msg = _resync_one(r)
        sent += 1
        if sync_ok:
            ok += 1
        else:
            failed += 1
            failures.append({"request_number": r.request_number, "message": msg})

    return jsonify({
        "total":    len(rows),
        "skipped":  skipped,
        "sent":     sent,
        "ok":       ok,
        "failed":   failed,
        "failures": failures[:50],
    }), 200
# ---------------------------------------------------------------------------
# Reconcile staff-side tickets against the Billing Portal.
# Fixes the "ticket deleted on billing but still visible on staff" drift
# when the live delete sync fails (token mismatch, network blip, etc).
#
# Rules:
#   - Only touches requests that have remote_id set (i.e. we know billing
#     received them at some point). Those are candidates for "deleted on
#     billing side but staff never heard about it".
#   - Requests without remote_id are NOT deleted — they are backfill
#     candidates (they never reached billing) and are reported separately.
#   - Soft-deletes only; nothing is physically removed.
# ---------------------------------------------------------------------------
@copperbook_bp.route("/admin/reconcile-deletes", methods=["POST", "OPTIONS"])
@jwt_required()
def reconcile_deletes():
    if request.method == "OPTIONS":
        return ("", 204)

    user = User.query.get(int(get_jwt_identity()))
    if not user or user.role not in ("SuperAdmin", "admin"):
        return jsonify({"error": "Forbidden"}), 403

    base  = (current_app.config.get("FINANCEHUB_BASE_URL") or "").rstrip("/")
    token = (current_app.config.get("FINANCEHUB_SERVICE_TOKEN") or "").strip()
    if not base or not token:
        return jsonify({
            "error": "FINANCEHUB_BASE_URL and/or FINANCEHUB_SERVICE_TOKEN not configured"
        }), 500

    # ---- Fetch authoritative list from billing ----
    try:
        r = requests.get(
            f"{base}/api/copperbook/existing-numbers",
            headers={"X-Service-Token": token},
            timeout=20,
        )
        if not r.ok:
            return jsonify({
                "error": f"Billing returned HTTP {r.status_code}: {r.text[:300]}",
                "hint": ("If this is 404, deploy the /existing-numbers "
                         "endpoint on billing first."),
            }), 502
        billing_numbers = set(r.json().get("numbers") or [])
    except Exception as e:
        return jsonify({"error": f"Could not reach Billing: {e}"}), 502

    # ---- Walk every active staff request ----
    staff_active = CopperBookRequest.query.filter(
        or_(CopperBookRequest.is_deleted == False,
            CopperBookRequest.is_deleted.is_(None))
    ).all()

    marked_deleted = []
    skipped_no_remote = []      # backfill candidates — no remote_id means
                                # billing never received it; do NOT delete.
    seen_staff_numbers = set()

    for req in staff_active:
        rn = (req.request_number or "").strip()
        if not rn or rn.upper() == "PENDING":
            continue
        seen_staff_numbers.add(rn)

        if rn in billing_numbers:
            continue                            # present on both sides — OK

        # Missing from billing. Decide why.
        if req.remote_id is None:
            # Never made it to billing. This is a backfill candidate,
            # NOT a deletion. Do not touch it here.
            skipped_no_remote.append(rn)
            continue

        # Has remote_id (so billing definitely received it once) but
        # it's gone now → billing deleted it and the sync was lost.
        req.is_deleted = True
        req.deleted_at = datetime.utcnow()
        req.deleted_by = f"Reconciliation ({user.name})"
        req.deletion_remarks = (
            "Auto-marked deleted: no longer present on Billing Portal. "
            f"Reconciled by {user.name} on {datetime.utcnow():%Y-%m-%d %H:%M UTC}."
        )
        marked_deleted.append(rn)

    if marked_deleted:
        db.session.commit()

    # Optional: report billing-only rows (drift in the other direction)
    staff_only_orphans = sorted(billing_numbers - seen_staff_numbers)

    return jsonify({
        "billing_total":           len(billing_numbers),
        "staff_active_total":      len(staff_active),
        "marked_deleted":          len(marked_deleted),
        "deleted_numbers":         marked_deleted[:100],
        "skipped_no_remote_id":    len(skipped_no_remote),
        "skipped_numbers":         skipped_no_remote[:50],
        "note_skipped": (
            "Rows in skipped_* never reached Billing (no remote_id). "
            "Run /admin/backfill-billing to push them — do NOT delete them."
        ),
        "billing_only_orphans":    len(staff_only_orphans),
        "billing_only_numbers":    staff_only_orphans[:50],
    }), 200
@copperbook_bp.route("/my", methods=["GET", "OPTIONS"])
@jwt_required()
def my_requests():
    if request.method == "OPTIONS":
        return ("", 204)
    uid = int(get_jwt_identity())
    q_raw = (request.args.get("search") or "").strip().lower()
    q_norm = _norm(q_raw)

    dept = (request.args.get("department") or "").strip()
    status = (request.args.get("status") or "").strip()
    from_date = (request.args.get("from_date") or "").strip()
    to_date = (request.args.get("to_date") or "").strip()
    date_basis = (request.args.get("date_basis") or "created").strip()

    rows = (CopperBookRequest.query
            .filter_by(raised_by_id=uid)
            .filter(getattr(CopperBookRequest, "is_deleted", False) == False)
            .order_by(CopperBookRequest.created_at.desc()).all())

    if q_raw:
        rows = [r for r in rows if _matches_search(r, q_norm, q_raw)]

    rows = _apply_list_filters(
        rows, dept=dept, status=status,
        from_date=from_date, to_date=to_date, date_basis=date_basis,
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

    q_raw = (request.args.get("search") or "").strip().lower()
    q_norm = _norm(q_raw)
    not_deleted = getattr(CopperBookRequest, "is_deleted", False) == False

    dept = (request.args.get("department") or "").strip()
    status = (request.args.get("status") or "").strip()
    from_date = (request.args.get("from_date") or "").strip()
    to_date = (request.args.get("to_date") or "").strip()
    date_basis = (request.args.get("date_basis") or "created").strip()

    if user.role == "admin":
        rows = (CopperBookRequest.query.filter(not_deleted)
                .order_by(CopperBookRequest.created_at.desc()).all())
    else:
        ids = db.session.query(CopperBookAssignee.request_id).filter_by(user_id=uid)
        rows = (CopperBookRequest.query.filter(
            not_deleted,
            db.or_(
                CopperBookRequest.id.in_(ids),
                db.and_(~CopperBookRequest.assignees.any(),
                        CopperBookRequest.department == user.department),
            )
        ).order_by(CopperBookRequest.created_at.desc()).all())

    if q_raw:
        rows = [r for r in rows if _matches_search(r, q_norm, q_raw)]

    rows = _apply_list_filters(
        rows, dept=dept, status=status,
        from_date=from_date, to_date=to_date, date_basis=date_basis,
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

def _apply_financehub_edit(req, data):
    """Apply an edit made on the Billing Portal to this Staff-Portal request."""

    # ── 1. Simple scalar fields ──────────────────────────────────────────
    dept = (data.get("department") or "").strip()
    if dept:
        dept = DEPARTMENT_ALIASES.get(dept, dept)
        if dept in DEPARTMENTS:
            req.department = dept

    if not req.is_payroll:
        cat = (data.get("category") or "").strip()
        if cat:
            req.category = cat

    purpose = (data.get("purpose") or "").strip()
    if purpose:
        req.purpose = purpose

    description = (data.get("description") or "").strip()
    if description:
        req.description = description

    if "remarks" in data:
        req.remarks = (data.get("remarks") or "").strip() or None

    # Non-payroll requests can have their amount edited directly.
    # Payroll amount is always the sum of employee entries — recalculated below.
    if not req.is_payroll:
        amt = data.get("amount")
        if amt is not None and amt != "":
            try:
                req.amount = float(amt)
            except (TypeError, ValueError):
                pass

    raw_ref = (data.get("reference_date") or "")
    raw_ref = str(raw_ref).strip()[:10]
    if raw_ref and hasattr(CopperBookRequest, "reference_date"):
        try:
            req.reference_date = datetime.strptime(raw_ref, "%Y-%m-%d").date()
        except ValueError:
            return jsonify({"error": "Invalid reference_date (YYYY-MM-DD)."}), 400

    # ── 2. Payroll employee entries ─────────────────────────────────────
    entries_payload = data.get("employee_entries") or []
    if req.is_payroll and isinstance(entries_payload, list) and entries_payload:
        # Match by employee_id first, then by (case-insensitive) employee_name.
        by_emp_id = {
            str(e.employee_id): e
            for e in req.employee_entries if e.employee_id is not None
        }
        by_name = {
            (e.employee_name or "").strip().lower(): e
            for e in req.employee_entries
        }

        for upd in entries_payload:
            if not isinstance(upd, dict):
                continue

            entry = None
            emp_id = upd.get("employee_id")
            if emp_id is not None:
                entry = by_emp_id.get(str(emp_id))
            if entry is None:
                name = (upd.get("employee_name") or "").strip().lower()
                if name:
                    entry = by_name.get(name)
            if entry is None:
                continue

            for src in ("monthly_salary", "td_da", "total_amount", "status", "remarks"):
                if src in upd and upd[src] is not None:
                    try:
                        if src in ("monthly_salary", "td_da", "total_amount"):
                            setattr(entry, src, float(upd[src]))
                        else:
                            setattr(entry, src, upd[src])
                    except (TypeError, ValueError):
                        pass

        # Keep the top-level amount consistent with the (possibly changed) entries.
        req.amount = round(
            sum(float(e.total_amount or 0) for e in req.employee_entries), 2
        )

    db.session.commit()
    return jsonify({"message": "Edit synced.", "request": _serialize(req)}), 200

def _apply_financehub_delete(req, data):
    if getattr(req, "is_deleted", False):
        return jsonify({
            "message": "Already deleted.",
            "request_number": req.request_number,
        }), 200

    req.is_deleted = True
    req.deleted_at = datetime.utcnow()
    req.deleted_by = (data.get("deleted_by") or "Finance Team").strip() or "Finance Team"
    req.deletion_remarks = (data.get("remarks") or data.get("deletion_remarks") or "").strip() or None

    db.session.commit()

    raiser = User.query.get(req.raised_by_id)
    if raiser:
        amt = _request_amount(req)
        details = {
            "Request Number": req.request_number,
            "Department": req.department,
            "Category": req.category or "—",
            "Amount": _fmt_money(amt) if amt is not None else "—",
            "Deleted By": req.deleted_by,
            "Deleted On": _fmt_dt(req.deleted_at),
        }
        if req.deletion_remarks:
            details["Deletion Reason"] = req.deletion_remarks
        if getattr(req, "reference_date", None):
            details["Reference Date"] = req.reference_date.strftime("%d %b %Y")

        notif_msg = f"Your CopperBook {req.request_number} was deleted by {req.deleted_by}."
        if req.deletion_remarks:
            notif_msg += f" Reason: {req.deletion_remarks}"

        _notify(
            raiser.id,
            notif_msg,
            req.id,
            email_subject=f"CopperBook — Request {req.request_number} Deleted",
            email_heading="CopperBook Request Deleted",
            email_intro=(
                f"Dear {raiser.name},\n\n"
                f"Your CopperBook request {req.request_number} has been deleted by "
                f"the Finance team."
            ),
            email_details=details,
            email_message=(
                "If you believe this deletion was made in error, please contact the "
                "Finance team directly through the Staff Portal."
            ),
            email_closing="Warm regards,\nPrimaria HealthCare Services",
        )
        db.session.commit()

    return jsonify({
        "message": "Deleted.",
        "request_number": req.request_number,
    }), 200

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
        request_number = (data.get("request_number") or "").strip()
        if not remote_id and not request_number:
            return jsonify({"error": "remote_id required"}), 400

        req = CopperBookRequest.query.get(remote_id) if remote_id else None
        if req is None and request_number:
            req = CopperBookRequest.query.filter_by(request_number=request_number).first()
        if not req:
            return jsonify({"error": f"No CopperBookRequest id={remote_id}"}), 404

        if data.get("event") == "delete":
            return _apply_financehub_delete(req, data)

        if data.get("event") == "edit":
            return _apply_financehub_edit(req, data)

        old_status = req.status
        if data.get("status"):
            req.status = data["status"]

        if data.get("finance_action_by"):
            if req.finance_action_by != data["finance_action_by"] or not req.finance_action_at:
                req.finance_action_at = datetime.utcnow()
            req.finance_action_by = data["finance_action_by"]
        if data.get("finance_remarks"):
            req.finance_remarks = data["finance_remarks"]
        if data.get("ceo_action_by"):
            if req.ceo_action_by != data["ceo_action_by"] or not req.ceo_action_at:
                req.ceo_action_at = datetime.utcnow()
            req.ceo_action_by = data["ceo_action_by"]
        if data.get("ceo_remarks"):
            req.ceo_remarks = data["ceo_remarks"]

        updated_entries = data.get("employee_entries") or []
        changed_entries = []
        for upd in updated_entries:
            emp_id = upd.get("employee_id")
            entry = None
            if emp_id:
                entry = CopperBookEmployeeEntry.query.filter_by(
                    request_id=req.id, employee_id=emp_id).first()
            if entry is None:
                nm = (upd.get("employee_name") or "").strip().lower()
                if nm:
                    entry = next(
                        (e for e in req.employee_entries
                         if (e.employee_name or "").strip().lower() == nm),
                        None,
                    )
            if not entry:
                continue

            prev_status = entry.status
            entry.status = upd.get("status", entry.status)
            entry.remarks = upd.get("remarks") or entry.remarks
            if upd.get("action_by"):
                if entry.action_by != upd["action_by"] or not entry.action_at:
                    entry.action_at = datetime.utcnow()
                entry.action_by = upd["action_by"]

            if entry.status != prev_status and entry.status in ("approved", "rejected"):
                changed_entries.append(entry)

        # NOTE (Option B): we deliberately do NOT promote pending entries to
        # the parent's status here. Pending is pending — the Approval column
        # must only contain entries that are literally approved. Entries whose
        # decision was lost in a previous sync will be corrected by
        # /admin/reconcile-payroll-from-billing (pulls per-entry statuses
        # straight from Billing).

        db.session.commit()

        raiser = User.query.get(req.raised_by_id)
        if raiser:
            status_label = {
                "approved": "Approved", "rejected": "Rejected",
                "forwarded_to_ceo": "Forwarded to CEO",
                "pending": "Pending Review",
            }.get(req.status, req.status.title())

            base_details = {
                "Request Number": req.request_number,
                "Department": req.department,
                "Category": req.category or "—",
                "Purpose": req.purpose,
                "Current Status": status_label,
            }
            if getattr(req, "reference_date", None):
                base_details["Reference Date"] = req.reference_date.strftime("%d %b %Y")
            if req.amount is not None:
                base_details["Amount"] = _fmt_money(req.amount)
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

        for entry in changed_entries:
            if not entry.employee_id or entry.employee_id == req.raised_by_id:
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


@copperbook_bp.route("/monthly-rollback/debug", methods=["GET"])
@jwt_required()
def monthly_rollback_debug():
    user = User.query.get(int(get_jwt_identity()))
    if not user or user.role not in ("SuperAdmin", "admin", "Corporate"):
        return jsonify({"error": "Forbidden"}), 403
    try:
        y, m = map(int, request.args.get("month", "2026-10").split("-"))
    except ValueError:
        return jsonify({"error": "month must be YYYY-MM"}), 400

    out, total = [], 0.0
    for r in _active_requests():
        d = _effective_date(r)
        if d is None or (d.year, d.month) != (y, m) or _is_capital_equity(r):
            continue
        amts = _amounts_by_status(r)
        total += amts["approved"]
        ents = r.employee_entries or []
        out.append({
            "request_number": r.request_number,
            "department": r.department,
            "parent_status": r.status,
            "is_payroll": bool(r.is_payroll),
            "date_used": d.isoformat(),
            "date_source": "reference_date" if getattr(r, "reference_date", None) else "created_at",
            "request_amount": _request_amount(r),
            "counted_approved": amts["approved"],
            "counted_pending": amts["pending"],
            "counted_rejected": amts["rejected"],
            "entries": [
                {"name": e.employee_name, "employee_id": e.employee_id,
                 "status": e.status, "total": float(e.total_amount or 0)}
                for e in ents
            ],
            "parent_approved_but_entries_not": bool(
                r.is_payroll and ents and r.status == "approved"
                and any(e.status != "approved" for e in ents)),
            "entries_missing_employee_id": sum(1 for e in ents if not e.employee_id),
        })
    return jsonify({
        "month": f"{y}-{m:02d}",
        "total_approved": round(total, 2),
        "requests": sorted(out, key=lambda x: x["request_number"]),
    }), 200


@copperbook_bp.route("/admin/repair-payroll-entries", methods=["POST", "OPTIONS"])
@jwt_required()
def repair_payroll_entries():
    """Legacy: force every pending entry of a fully-approved request to
    'approved'. Under Option B this is NO LONGER the recommended fix —
    /admin/reconcile-payroll-from-billing is safer because it consults
    Billing's per-entry decision first. This endpoint remains for the
    narrow case where the parent was approved and you are certain Billing
    also approved every entry (no split decisions)."""
    if request.method == "OPTIONS":
        return ("", 204)
    user = User.query.get(int(get_jwt_identity()))
    if not user or user.role not in ("SuperAdmin", "admin"):
        return jsonify({"error": "Forbidden"}), 403

    dry = (request.get_json(silent=True) or {}).get("dry_run", True)

    fixed = []
    for r in _active_requests():
        ents = r.employee_entries or []
        # Only fully-pending approved requests. Split decisions (some entries
        # already rejected) MUST go through reconcile-payroll-from-billing.
        if (r.is_payroll and r.status == "approved" and ents
                and all(e.status == "pending" for e in ents)):
            fixed.append({
                "request_number": r.request_number,
                "date": (_effective_date(r).isoformat() if _effective_date(r) else None),
                "amount": round(sum(float(e.total_amount or 0) for e in ents), 2),
            })
            if not dry:
                for e in ents:
                    e.status = "approved"
                    e.action_by = e.action_by or r.ceo_action_by or r.finance_action_by
                    e.action_at = e.action_at or datetime.utcnow()
    if not dry:
        db.session.commit()
    return jsonify({"dry_run": dry, "count": len(fixed), "requests": fixed}), 200


@copperbook_bp.route("/admin/reconcile-payroll-from-billing", methods=["POST", "OPTIONS"])
@jwt_required()
def reconcile_payroll_from_billing():
    """Pull per-entry statuses from Billing and apply them to the Staff DB.

    This is the safe fix for 'Staff has Pending, Billing has Rejected/Approved'
    drift. repair_payroll_entries blindly promotes pending -> parent, which
    would permanently mark Billing-rejected entries as approved; this endpoint
    instead copies Billing's actual per-entry decision."""
    if request.method == "OPTIONS":
        return ("", 204)
    user = User.query.get(int(get_jwt_identity()))
    if not user or user.role not in ("SuperAdmin", "admin"):
        return jsonify({"error": "Forbidden"}), 403

    base  = (current_app.config.get("FINANCEHUB_BASE_URL") or "").rstrip("/")
    token = (current_app.config.get("FINANCEHUB_SERVICE_TOKEN") or "").strip()
    if not base or not token:
        return jsonify({"error": "Billing URL/token not configured"}), 500

    payload = request.get_json(silent=True) or {}
    dry = payload.get("dry_run", True)
    only_month = payload.get("month")  # "YYYY-MM" or None
    if only_month:
        try:
            y, m = map(int, only_month.split("-"))
        except ValueError:
            return jsonify({"error": "month must be YYYY-MM"}), 400
    else:
        y = m = None

    fixed, examined = [], 0
    for r in _active_requests():
        if not r.is_payroll or not r.employee_entries:
            continue
        if y is not None:
            d = _effective_date(r)
            if not d or (d.year, d.month) != (y, m):
                continue

        examined += 1
        try:
            resp = requests.get(
                f"{base}/api/copperbook/by-number/{r.request_number}",
                headers={"X-Service-Token": token},
                timeout=10,
            )
            if resp.status_code != 200:
                continue
            remote = resp.json() or {}
        except Exception as e:
            print(f"[reconcile-payroll] fetch {r.request_number} failed: {e}")
            continue

        billing_entries = remote.get("employee_entries") or []
        remote_by_id = {str(e.get("employee_id")): e for e in billing_entries
                        if e.get("employee_id") is not None}
        remote_by_name = {(e.get("employee_name") or "").strip().lower(): e
                          for e in billing_entries}

        for e in r.employee_entries:
            b = remote_by_id.get(str(e.employee_id)) if e.employee_id is not None else None
            if b is None:
                b = remote_by_name.get((e.employee_name or "").strip().lower())
            if not b:
                continue
            b_status = (b.get("status") or "").strip()
            if b_status and b_status != e.status:
                fixed.append({
                    "request_number": r.request_number,
                    "employee": e.employee_name,
                    "from": e.status,
                    "to": b_status,
                    "amount": float(e.total_amount or 0),
                })
                if not dry:
                    e.status = b_status
                    if b.get("action_by"):
                        e.action_by = b["action_by"]
                    if b.get("action_at") and not e.action_at:
                        e.action_at = datetime.utcnow()
                    e.remarks = b.get("remarks") or e.remarks

    if not dry:
        db.session.commit()
    return jsonify({
        "dry_run": dry,
        "month": only_month,
        "examined_requests": examined,
        "changed_entries": len(fixed),
        "changes": fixed[:200],
    }), 200
import shutil
import sys

path = sys.argv[1] if len(sys.argv) > 1 else "backend/app/routes/copperbook.py"

with open(path, encoding="utf-8") as f:
    src = f.read().replace("\r\n", "\n")

if "repair_payroll_entries" in src:
    sys.exit("Already patched - nothing to do.")

shutil.copyfile(path, path + ".bak")

OLD_MATCH = '''            emp_id = upd.get("employee_id")
            if not emp_id:
                continue
            entry = CopperBookEmployeeEntry.query.filter_by(
                request_id=req.id, employee_id=emp_id).first()
            if not entry:
                continue
'''
NEW_MATCH = '''            emp_id = upd.get("employee_id")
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
'''
if OLD_MATCH not in src:
    sys.exit("Patch 1 anchor not found. Nothing changed.")
src = src.replace(OLD_MATCH, NEW_MATCH, 1)

OLD_COMMIT = '''            if entry.status != prev_status and entry.status in ("approved", "rejected"):
                changed_entries.append(entry)

        db.session.commit()
'''
NEW_COMMIT = '''            if entry.status != prev_status and entry.status in ("approved", "rejected"):
                changed_entries.append(entry)

        if (req.status == "approved" and req.is_payroll
                and req.employee_entries
                and all(e.status == "pending" for e in req.employee_entries)):
            for e in req.employee_entries:
                e.status = "approved"
                e.action_by = e.action_by or req.ceo_action_by or req.finance_action_by
                e.action_at = e.action_at or datetime.utcnow()

        db.session.commit()
'''
if OLD_COMMIT not in src:
    sys.exit("Patch 2 anchor not found. Nothing changed.")
src = src.replace(OLD_COMMIT, NEW_COMMIT, 1)

EXTRA = '''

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
    if request.method == "OPTIONS":
        return ("", 204)
    user = User.query.get(int(get_jwt_identity()))
    if not user or user.role not in ("SuperAdmin", "admin"):
        return jsonify({"error": "Forbidden"}), 403
    dry = (request.get_json(silent=True) or {}).get("dry_run", True)

    fixed = []
    for r in _active_requests():
        ents = r.employee_entries or []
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
'''
src = src.rstrip("\n") + "\n" + EXTRA

with open(path, "w", encoding="utf-8", newline="\n") as f:
    f.write(src)

print("Patched OK. Backup saved as", path + ".bak")
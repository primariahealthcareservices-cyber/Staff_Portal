from flask import Blueprint, request, jsonify, Response
from flask_jwt_extended import jwt_required, get_jwt_identity
from app import db
from app.models import User, Attendance, Notification
from datetime import date, datetime, time as dtime
import traceback
import csv
import io
import requests

attendance_bp = Blueprint("attendance", __name__)

# After this time of day, a check-in is marked as "late" instead of "present"
LATE_CUTOFF = dtime(10, 15)

NOMINATIM_URL = "https://nominatim.openstreetmap.org/reverse"


# ─── helpers ────────────────────────────────────────────────────────────────
def reverse_geocode(lat, lng):
    """Best-effort reverse geocoding via OpenStreetMap Nominatim.
    Never raises — falls back to raw coordinates if the lookup fails."""
    if lat is None or lng is None:
        return None
    try:
        resp = requests.get(
            NOMINATIM_URL,
            params={
                "format": "json",
                "lat": lat,
                "lon": lng,
                "zoom": 16,
                "addressdetails": 1,
            },
            headers={"User-Agent": "staff-portal-attendance/1.0"},
            timeout=5,
        )
        if resp.status_code == 200:
            data = resp.json()
            display_name = data.get("display_name")
            if display_name:
                return display_name
    except Exception:
        traceback.print_exc()
    try:
        return f"{float(lat):.5f}, {float(lng):.5f}"
    except (TypeError, ValueError):
        return None


def compute_hours(start, end):
    if not start or not end:
        return None
    delta = end - start
    return round(delta.total_seconds() / 3600, 2)


def serialize_record(r):
    return {
        "id": r.id,
        "date": str(r.date),
        "status": r.status,
        "login_time": r.login_time.strftime("%H:%M:%S") if r.login_time else None,
        "logout_time": r.logout_time.strftime("%H:%M:%S") if r.logout_time else None,
        "login_latitude": float(r.login_latitude) if r.login_latitude is not None else None,
        "login_longitude": float(r.login_longitude) if r.login_longitude is not None else None,
        "login_address": r.login_address,
        "logout_latitude": float(r.logout_latitude) if r.logout_latitude is not None else None,
        "logout_longitude": float(r.logout_longitude) if r.logout_longitude is not None else None,
        "logout_address": r.logout_address,
        "working_hours": compute_hours(r.login_time, r.logout_time),
        "edited_by_manager": bool(getattr(r, "edited_by_manager", False)),
    }


def _parse_time_on_date(record_date, t):
    """Accepts 'HH:MM' or 'HH:MM:SS' and returns a datetime on record_date, or None."""
    if not t:
        return None
    try:
        parts = t.split(":")
        if len(parts) == 2:
            t = t + ":00"
        parsed = datetime.strptime(t, "%H:%M:%S").time()
        return datetime.combine(record_date, parsed)
    except ValueError:
        return None


# ─── check-in ───────────────────────────────────────────────────────────────
@attendance_bp.route("/mark-login", methods=["POST"])
@jwt_required()
def mark_login():
    try:
        user_id = int(get_jwt_identity())
        today = date.today()
        now = datetime.now()

        payload = request.get_json(silent=True) or {}
        lat = payload.get("latitude")
        lng = payload.get("longitude")

        record = Attendance.query.filter_by(user_id=user_id, date=today).first()
        if record and record.login_time:
            return jsonify({"error": "You have already checked in today"}), 400

        address = reverse_geocode(lat, lng)
        status = "late" if now.time() > LATE_CUTOFF else "present"

        if not record:
            record = Attendance(user_id=user_id, date=today)
            db.session.add(record)

        record.status = status
        record.login_time = now
        record.login_latitude = lat
        record.login_longitude = lng
        record.login_address = address
        record.marked_at = now  # backward compatibility

        db.session.commit()

        return jsonify({
            "message": "Checked in successfully",
            "record": serialize_record(record),
        }), 201

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# ─── check-out ──────────────────────────────────────────────────────────────
@attendance_bp.route("/mark-logout", methods=["POST"])
@jwt_required()
def mark_logout():
    try:
        user_id = int(get_jwt_identity())
        today = date.today()
        now = datetime.now()

        payload = request.get_json(silent=True) or {}
        lat = payload.get("latitude")
        lng = payload.get("longitude")

        record = Attendance.query.filter_by(user_id=user_id, date=today).first()
        if not record or not record.login_time:
            return jsonify({"error": "You must check in before checking out"}), 400
        if record.logout_time:
            return jsonify({"error": "You have already checked out today"}), 400

        address = reverse_geocode(lat, lng)

        record.logout_time = now
        record.logout_latitude = lat
        record.logout_longitude = lng
        record.logout_address = address

        db.session.commit()

        return jsonify({
            "message": "Checked out successfully",
            "record": serialize_record(record),
        }), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# ─── legacy single-tap mark (kept for backward compatibility) ───────────────
@attendance_bp.route("/mark", methods=["POST"])
@jwt_required()
def mark_attendance():
    """Deprecated: use /mark-login and /mark-logout instead."""
    return mark_login()


@attendance_bp.route("/today-status", methods=["GET"])
@jwt_required()
def today_status():
    try:
        user_id = int(get_jwt_identity())
        today = date.today()
        record = Attendance.query.filter_by(user_id=user_id, date=today).first()

        if not record:
            return jsonify({
                "marked": False,
                "checked_in": False,
                "checked_out": False,
                "date": str(today),
                "record": None,
            }), 200

        return jsonify({
            "marked": record.login_time is not None,
            "checked_in": record.login_time is not None,
            "checked_out": record.logout_time is not None,
            "date": str(today),
            "record": serialize_record(record),
        }), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@attendance_bp.route("/my", methods=["GET"])
@jwt_required()
def my_attendance():
    """Optional ?limit=N to cap the number of records returned (most recent first)."""
    try:
        user_id = int(get_jwt_identity())
        limit = request.args.get("limit", type=int)

        query = Attendance.query.filter_by(user_id=user_id).order_by(Attendance.date.desc())
        if limit:
            query = query.limit(limit)
        records = query.all()

        data = [serialize_record(r) for r in records]
        return jsonify({"attendance": data}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@attendance_bp.route("/all", methods=["GET"])
@jwt_required()
def all_attendance():
    """Manager/Admin: view all attendance records"""
    try:
        records = (
            db.session.query(Attendance, User)
            .join(User, Attendance.user_id == User.id)
            .order_by(Attendance.date.desc())
            .all()
        )

        data = []
        for r, u in records:
            item = serialize_record(r)
            item.update({
                "user_id": u.id,
                "user_name": u.name,
                "user_email": u.email,
            })
            data.append(item)

        return jsonify({"attendance": data}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@attendance_bp.route("/employee/<int:employee_id>", methods=["GET"])
@jwt_required()
def employee_attendance(employee_id):
    """Manager: view a specific employee's attendance, optionally filtered by month (YYYY-MM)"""
    try:
        month = request.args.get("month")  # e.g. "2025-06"

        query = Attendance.query.filter_by(user_id=employee_id)

        if month:
            try:
                year, mon = month.split("-")
                query = query.filter(
                    db.func.year(Attendance.date) == int(year),
                    db.func.month(Attendance.date) == int(mon)
                )
            except ValueError:
                return jsonify({"error": "Invalid month format. Use YYYY-MM"}), 400

        records = query.order_by(Attendance.date.asc()).all()
        data = [serialize_record(r) for r in records]
        return jsonify({"attendance": data}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@attendance_bp.route("/manager-update", methods=["POST", "PUT", "OPTIONS"])
@jwt_required()
def manager_update_attendance():
    """Manager/Admin: create a missing record or correct an existing one
    (status, check-in time, check-out time) for any employee/date."""
    if request.method == "OPTIONS":
        return "", 200
    try:
        actor_id = int(get_jwt_identity())
        actor = User.query.get(actor_id)

        if not actor or actor.role not in ("manager", "admin"):
            return jsonify({"error": "Unauthorized. Only managers and admins can edit attendance."}), 403

        data = request.get_json(silent=True) or {}
        employee_id = data.get("employee_id")
        date_str = (data.get("date") or "").strip()
        status = (data.get("status") or "").strip()
        login_time_str = data.get("login_time")
        logout_time_str = data.get("logout_time")

        if not employee_id or not date_str or not status:
            return jsonify({"error": "employee_id, date, and status are required."}), 400

        if status not in ("present", "absent", "late"):
            return jsonify({"error": "Status must be one of: present, absent, late."}), 400

        employee = User.query.get(employee_id)
        if not employee:
            return jsonify({"error": "Employee not found."}), 404

        try:
            record_date = datetime.strptime(date_str, "%Y-%m-%d").date()
        except ValueError:
            return jsonify({"error": "Invalid date format. Use YYYY-MM-DD."}), 400

        if record_date > date.today():
            return jsonify({"error": "Cannot mark attendance for a future date."}), 400

        # basic sanity check: logout must not be before login
        if status in ("present", "late") and login_time_str and logout_time_str:
            lt = _parse_time_on_date(record_date, login_time_str)
            ot = _parse_time_on_date(record_date, logout_time_str)
            if lt and ot and ot < lt:
                return jsonify({"error": "Check-out time cannot be earlier than check-in time."}), 400

        record = Attendance.query.filter_by(user_id=employee_id, date=record_date).first()
        was_new = record is None
        if not record:
            record = Attendance(user_id=employee_id, date=record_date)
            db.session.add(record)

        record.status = status

        if status == "absent":
            record.login_time = None
            record.logout_time = None
            record.login_latitude = None
            record.login_longitude = None
            record.login_address = None
            record.logout_latitude = None
            record.logout_longitude = None
            record.logout_address = None
        else:
            new_login = _parse_time_on_date(record_date, login_time_str)
            new_logout = _parse_time_on_date(record_date, logout_time_str)
            # Only overwrite if a value was actually supplied
            if login_time_str is not None:
                record.login_time = new_login
            if logout_time_str is not None:
                record.logout_time = new_logout

        record.marked_at = datetime.now()
        if hasattr(record, "edited_by_manager"):
            record.edited_by_manager = True

        # notify the employee about the manual correction
        action_word = "added" if was_new else "updated"
        notif = Notification(
            user_id=employee_id,
            message=(
                f"Your attendance for {record_date} was {action_word} by "
                f"{actor.name} and marked as '{status}'."
            ),
            is_read=False
        )
        db.session.add(notif)

        db.session.commit()

        item = serialize_record(record)
        item.update({
            "user_id": employee.id,
            "user_name": employee.name,
            "user_email": employee.email,
        })

        return jsonify({
            "message": f"Attendance for {employee.name} on {record_date} {action_word} successfully.",
            "record": item,
        }), 200

    except Exception as e:
        db.session.rollback()
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@attendance_bp.route("/export", methods=["GET"])
@jwt_required()
def export_attendance():
    """Manager/Admin: export all attendance as CSV"""
    try:
        records = (
            db.session.query(Attendance, User)
            .join(User, Attendance.user_id == User.id)
            .order_by(Attendance.date.desc())
            .all()
        )

        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow([
            "#", "Employee Name", "Email", "Department", "Date", "Status",
            "Check-In", "Check-In Location", "Check-Out", "Check-Out Location",
            "Working Hours",
        ])

        for i, (r, u) in enumerate(records, 1):
            writer.writerow([
                i, u.name, u.email, u.department or "", str(r.date), r.status,
                r.login_time.strftime("%H:%M:%S") if r.login_time else "",
                r.login_address or "",
                r.logout_time.strftime("%H:%M:%S") if r.logout_time else "",
                r.logout_address or "",
                compute_hours(r.login_time, r.logout_time) or "",
            ])

        csv_data = output.getvalue()
        output.close()

        return Response(
            csv_data,
            mimetype="text/csv",
            headers={"Content-Disposition": "attachment; filename=attendance_report.csv"}
        )

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500
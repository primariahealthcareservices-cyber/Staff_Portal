from flask import Blueprint, request, jsonify, send_file
from flask_jwt_extended import jwt_required, get_jwt_identity
from app import db
from app.models import WorkReport, User
import io
import os

work_reports_bp = Blueprint("work_reports", __name__)

MAX_FILE_BYTES = 10 * 1024 * 1024  # 10 MB

# extension -> accepted mimetype(s). Browsers/OSes are inconsistent about the
# exact MIME string for office docs, so each extension accepts a short list.
ALLOWED_TYPES = {
    ".pdf":  {"application/pdf"},
    ".doc":  {"application/msword"},
    ".docx": {"application/vnd.openxmlformats-officedocument.wordprocessingml.document"},
    ".xls":  {"application/vnd.ms-excel"},
    ".xlsx": {"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"},
    ".csv":  {"text/csv", "application/vnd.ms-excel", "text/plain"},
    ".jpg":  {"image/jpeg"},
    ".jpeg": {"image/jpeg"},
    ".png":  {"image/png"},
    ".gif":  {"image/gif"},
    ".webp": {"image/webp"},
}


def current_user():
    uid = get_jwt_identity()
    return User.query.get(uid)


def validate_upload(file_storage):
    """Returns (ok: bool, error_message: str | None, ext: str, mimetype: str)."""
    filename = file_storage.filename or ""
    ext = os.path.splitext(filename)[1].lower()

    if ext not in ALLOWED_TYPES:
        allowed = ", ".join(sorted(ALLOWED_TYPES.keys()))
        return False, f"Unsupported file type. Allowed: {allowed}", ext, None

    declared_mimetype = (file_storage.mimetype or "").lower()
    # Be lenient: some browsers send a generic/blank mimetype for office docs.
    # Trust the extension in that case, but reject an outright mismatch
    # (e.g. a .pdf extension on an image/jpeg upload).
    if declared_mimetype and declared_mimetype not in ALLOWED_TYPES[ext] and declared_mimetype != "application/octet-stream":
        return False, "The file's content doesn't match its extension.", ext, declared_mimetype

    resolved_mimetype = declared_mimetype if declared_mimetype in ALLOWED_TYPES[ext] else next(iter(ALLOWED_TYPES[ext]))
    return True, None, ext, resolved_mimetype


# ── Employee: submit a report (multipart/form-data with a file) ──────────────
@work_reports_bp.route("/submit", methods=["POST"])
@jwt_required()
def submit_report():
    user = current_user()
    if not user:
        return jsonify({"error": "Unauthorized"}), 401

    report_type = request.form.get("report_type", "").strip()   # "weekly" or "monthly"
    title = request.form.get("title", "").strip()
    period_label = request.form.get("period_label", "").strip()

    if report_type not in ("weekly", "monthly"):
        return jsonify({"error": "report_type must be 'weekly' or 'monthly'"}), 400
    if not title or not period_label:
        return jsonify({"error": "title and period_label are required"}), 400
    if "file" not in request.files:
        return jsonify({"error": "No file uploaded"}), 400

    upload = request.files["file"]
    if not upload or not upload.filename:
        return jsonify({"error": "No file uploaded"}), 400

    ok, error, ext, mimetype = validate_upload(upload)
    if not ok:
        return jsonify({"error": error}), 400

    file_bytes = upload.read()
    if len(file_bytes) > MAX_FILE_BYTES:
        return jsonify({"error": "File must be under 10 MB"}), 400
    if len(file_bytes) == 0:
        return jsonify({"error": "The uploaded file is empty"}), 400

    report = WorkReport(
        user_id=user.id,
        report_type=report_type,
        title=title,
        period_label=period_label,
        pdf_data=file_bytes,
        pdf_filename=upload.filename,
        pdf_mimetype=mimetype,
    )
    db.session.add(report)
    db.session.commit()
    return jsonify({"message": "Report submitted successfully", "id": report.id}), 201


# ── Employee: list own reports ────────────────────────────────────────────────
@work_reports_bp.route("/my", methods=["GET"])
@jwt_required()
def my_reports():
    user = current_user()
    reports = WorkReport.query.filter_by(user_id=user.id).order_by(WorkReport.submitted_at.desc()).all()
    return jsonify({"reports": [_serialize(r) for r in reports]}), 200


# ── Admin / Manager: list all reports (optionally filter by type) ─────────────
@work_reports_bp.route("/all", methods=["GET"])
@jwt_required()
def all_reports():
    user = current_user()
    if user.role not in ("admin", "manager"):
        return jsonify({"error": "Access denied"}), 403

    report_type = request.args.get("type")          # "weekly" | "monthly" | None
    query = WorkReport.query.order_by(WorkReport.submitted_at.desc())
    if report_type in ("weekly", "monthly"):
        query = query.filter_by(report_type=report_type)

    reports = query.all()
    return jsonify({"reports": [_serialize(r) for r in reports]}), 200


# ── Fetch metadata for a single report ───────────────────────────────────────
@work_reports_bp.route("/detail/<int:report_id>", methods=["GET"])
@jwt_required()
def report_detail(report_id):
    user = current_user()
    report = WorkReport.query.get_or_404(report_id)

    # Employees can only view their own; admin/manager can view any
    if user.role == "employee" and report.user_id != user.id:
        return jsonify({"error": "Access denied"}), 403

    return jsonify(_serialize(report)), 200


# ── Download a specific file ───────────────────────────────────────────────────
@work_reports_bp.route("/download/<int:report_id>", methods=["GET"])
@jwt_required()
def download_report(report_id):
    user = current_user()
    report = WorkReport.query.get_or_404(report_id)

    # Employees can only download their own; admin/manager can download any
    if user.role == "employee" and report.user_id != user.id:
        return jsonify({"error": "Access denied"}), 403

    return send_file(
        io.BytesIO(report.pdf_data),
        mimetype=report.pdf_mimetype or "application/pdf",
        as_attachment=True,
        download_name=report.pdf_filename,
    )


# ── View a specific file inline (for preview) ────────────────────────────────
@work_reports_bp.route("/view/<int:report_id>", methods=["GET"])
@jwt_required()
def view_report(report_id):
    user = current_user()
    report = WorkReport.query.get_or_404(report_id)

    # Employees can only view their own; admin/manager can view any
    if user.role == "employee" and report.user_id != user.id:
        return jsonify({"error": "Access denied"}), 403

    # as_attachment=False → browser displays inline instead of downloading
    return send_file(
        io.BytesIO(report.pdf_data),
        mimetype=report.pdf_mimetype or "application/octet-stream",
        as_attachment=False,
        download_name=report.pdf_filename,
    )


# ── Helper ────────────────────────────────────────────────────────────────────
def _serialize(r):
    return {
        "id": r.id,
        "user_id": r.user_id,
        "user_name": r.user.name if r.user else "Unknown",
        "user_email": r.user.email if r.user else "",
        "report_type": r.report_type,
        "title": r.title,
        "period_label": r.period_label,
        "pdf_filename": r.pdf_filename,
        "pdf_mimetype": r.pdf_mimetype,
        "submitted_at": r.submitted_at.strftime("%Y-%m-%d %H:%M") if r.submitted_at else "",
    }
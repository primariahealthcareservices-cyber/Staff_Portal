from flask import Blueprint, request, jsonify, send_file
from flask_jwt_extended import jwt_required, get_jwt_identity
from app import db
from app.models import WorkReport, User
import io

work_reports_bp = Blueprint("work_reports", __name__)


def current_user():
    uid = get_jwt_identity()
    return User.query.get(uid)


# ── Employee: submit a report (multipart/form-data with a PDF file) ──────────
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
    if "pdf" not in request.files:
        return jsonify({"error": "No PDF file uploaded"}), 400

    pdf_file = request.files["pdf"]
    if not pdf_file.filename.lower().endswith(".pdf"):
        return jsonify({"error": "Only PDF files are accepted"}), 400

    pdf_bytes = pdf_file.read()
    if len(pdf_bytes) > 10 * 1024 * 1024:          # 10 MB guard
        return jsonify({"error": "PDF must be under 10 MB"}), 400

    report = WorkReport(
        user_id=user.id,
        report_type=report_type,
        title=title,
        period_label=period_label,
        pdf_data=pdf_bytes,
        pdf_filename=pdf_file.filename,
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


# ── Download a specific PDF ───────────────────────────────────────────────────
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
        mimetype="application/pdf",
        as_attachment=True,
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
        "submitted_at": r.submitted_at.strftime("%Y-%m-%d %H:%M") if r.submitted_at else "",
    }
from flask import Blueprint, request, jsonify, send_file, Response
from flask_jwt_extended import jwt_required, get_jwt_identity, get_jwt
from app import db
from app.models import User
import traceback
import io
import base64

profile_bp = Blueprint("profile", __name__)

ALLOWED_DOC_MIMETYPES = {"image/jpeg", "image/png", "image/jpg", "application/pdf"}
MAX_DOC_SIZE = 5 * 1024 * 1024  # 5 MB


def _require_manager_or_admin():
    claims = get_jwt()
    if claims.get("role") not in ("manager", "admin"):
        return False
    return True


@profile_bp.route("/employee/<int:emp_id>", methods=["GET"])
@jwt_required()
def get_employee_profile(emp_id):
    try:
        if not _require_manager_or_admin():
            return jsonify({"error": "Unauthorized"}), 403

        user = User.query.get(emp_id)
        if not user:
            return jsonify({"error": "Employee not found"}), 404

        image_b64 = None
        if user.profile_image:
            image_b64 = base64.b64encode(user.profile_image).decode("utf-8")

        return jsonify({
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "role": user.role,
            "phone": user.phone,
            "location": user.location,
            "is_active": user.is_active,
            "employee_id": f"EMP-{10000 + user.id}",
            "department": user.department or "—",
            "designation": user.designation or "—",
            "joining_date": str(user.created_at.date()) if user.created_at else "—",
            "profile_image": image_b64,
            "blood_group": user.blood_group or "",
            "emergency_number": user.emergency_number or "",
            "account_number": user.account_number or "",      # ✅ NEW
            "employee_id_no": user.employee_id_no or "",       # ✅ NEW
            "aadhar_filename": user.aadhar_filename,
            "aadhar_uploaded": bool(user.aadhar_file),
            "pan_filename": user.pan_filename,
            "pan_uploaded": bool(user.pan_file),
        }), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@profile_bp.route("/employee/<int:emp_id>/view-aadhar", methods=["GET"])
@jwt_required()
def view_employee_aadhar(emp_id):
    try:
        if not _require_manager_or_admin():
            return jsonify({"error": "Unauthorized"}), 403

        user = User.query.get(emp_id)
        if not user or not user.aadhar_file:
            return jsonify({"error": "No Aadhar file found"}), 404

        return Response(
            user.aadhar_file,
            mimetype=user.aadhar_mimetype or "application/octet-stream",
            headers={"Content-Disposition": f'inline; filename="{user.aadhar_filename}"'}
        )
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@profile_bp.route("/employee/<int:emp_id>/view-pan", methods=["GET"])
@jwt_required()
def view_employee_pan(emp_id):
    try:
        if not _require_manager_or_admin():
            return jsonify({"error": "Unauthorized"}), 403

        user = User.query.get(emp_id)
        if not user or not user.pan_file:
            return jsonify({"error": "No PAN file found"}), 404

        return Response(
            user.pan_file,
            mimetype=user.pan_mimetype or "application/octet-stream",
            headers={"Content-Disposition": f'inline; filename="{user.pan_filename}"'}
        )
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@profile_bp.route("/me", methods=["GET"])
@jwt_required()
def get_profile():
    try:
        user_id = int(get_jwt_identity())
        user = User.query.get(user_id)
        if not user:
            return jsonify({"error": "User not found"}), 404

        image_b64 = None
        if user.profile_image:
            image_b64 = base64.b64encode(user.profile_image).decode("utf-8")

        return jsonify({
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "role": user.role,
            "phone": user.phone,
            "location": user.location,
            "is_active": user.is_active,
            "employee_id": f"EMP-{10000 + user.id}",
            "department": user.department or "—",
            "designation": user.designation or "—",
            "joining_date": str(user.created_at.date()) if user.created_at else "—",
            "profile_image": image_b64,
            "blood_group": user.blood_group or "",
            "emergency_number": user.emergency_number or "",
            "account_number": user.account_number or "",      # ✅ NEW
            "employee_id_no": user.employee_id_no or "",       # ✅ NEW
            "aadhar_filename": user.aadhar_filename,
            "aadhar_uploaded": bool(user.aadhar_file),
            "pan_filename": user.pan_filename,
            "pan_uploaded": bool(user.pan_file),
        }), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@profile_bp.route("/update", methods=["PUT"])
@jwt_required()
def update_profile():
    try:
        user_id = int(get_jwt_identity())
        user = User.query.get(user_id)
        if not user:
            return jsonify({"error": "User not found"}), 404

        data = request.get_json()
        user.name = data.get("name", user.name)
        user.phone = data.get("phone", user.phone)
        user.location = data.get("location", user.location)
        user.designation = data.get("designation", user.designation)
        user.department = data.get("department", user.department)
        user.blood_group = data.get("blood_group", user.blood_group)
        user.emergency_number = data.get("emergency_number", user.emergency_number)
        # ✅ NEW
        user.account_number = data.get("account_number", user.account_number)
        user.employee_id_no = data.get("employee_id_no", user.employee_id_no)

        new_password = data.get("password")
        if new_password:
            user.set_password(new_password)

        db.session.commit()
        return jsonify({"message": "Profile updated successfully"}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@profile_bp.route("/upload-image", methods=["POST"])
@jwt_required()
def upload_image():
    try:
        user_id = int(get_jwt_identity())
        user = User.query.get(user_id)
        if not user:
            return jsonify({"error": "User not found"}), 404

        data = request.get_json()
        image_b64 = data.get("image")
        if not image_b64:
            return jsonify({"error": "No image provided"}), 400

        if "," in image_b64:
            image_b64 = image_b64.split(",", 1)[1]

        user.profile_image = base64.b64decode(image_b64)
        db.session.commit()

        return jsonify({"message": "Profile image updated", "image": image_b64}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


def _save_doc(user, field_prefix, data_url):
    if not data_url or "," not in data_url:
        raise ValueError("Invalid file data")

    header, b64data = data_url.split(",", 1)
    mimetype = "application/octet-stream"
    if header.startswith("data:") and ";base64" in header:
        mimetype = header[5:header.index(";base64")]

    if mimetype not in ALLOWED_DOC_MIMETYPES:
        raise ValueError("Only JPG, PNG, or PDF files are allowed")

    raw = base64.b64decode(b64data)
    if len(raw) > MAX_DOC_SIZE:
        raise ValueError("File must be under 5 MB")

    ext = "pdf" if mimetype == "application/pdf" else mimetype.split("/")[-1]
    filename = f"{field_prefix}_{user.id}.{ext}"

    setattr(user, f"{field_prefix}_file", raw)
    setattr(user, f"{field_prefix}_filename", filename)
    setattr(user, f"{field_prefix}_mimetype", mimetype)


@profile_bp.route("/upload-aadhar", methods=["POST"])
@jwt_required()
def upload_aadhar():
    try:
        user_id = int(get_jwt_identity())
        user = User.query.get(user_id)
        if not user:
            return jsonify({"error": "User not found"}), 404

        data = request.get_json()
        try:
            _save_doc(user, "aadhar", data.get("file"))
        except ValueError as ve:
            return jsonify({"error": str(ve)}), 400

        db.session.commit()
        return jsonify({"message": "Aadhar card uploaded successfully", "filename": user.aadhar_filename}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@profile_bp.route("/upload-pan", methods=["POST"])
@jwt_required()
def upload_pan():
    try:
        user_id = int(get_jwt_identity())
        user = User.query.get(user_id)
        if not user:
            return jsonify({"error": "User not found"}), 404

        data = request.get_json()
        try:
            _save_doc(user, "pan", data.get("file"))
        except ValueError as ve:
            return jsonify({"error": str(ve)}), 400

        db.session.commit()
        return jsonify({"message": "PAN card uploaded successfully", "filename": user.pan_filename}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@profile_bp.route("/view-aadhar", methods=["GET"])
@jwt_required()
def view_aadhar():
    try:
        user_id = int(get_jwt_identity())
        user = User.query.get(user_id)
        if not user or not user.aadhar_file:
            return jsonify({"error": "No Aadhar file found"}), 404

        return Response(
            user.aadhar_file,
            mimetype=user.aadhar_mimetype or "application/octet-stream",
            headers={"Content-Disposition": f'inline; filename="{user.aadhar_filename}"'}
        )

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@profile_bp.route("/view-pan", methods=["GET"])
@jwt_required()
def view_pan():
    try:
        user_id = int(get_jwt_identity())
        user = User.query.get(user_id)
        if not user or not user.pan_file:
            return jsonify({"error": "No PAN file found"}), 404

        return Response(
            user.pan_file,
            mimetype=user.pan_mimetype or "application/octet-stream",
            headers={"Content-Disposition": f'inline; filename="{user.pan_filename}"'}
        )

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500
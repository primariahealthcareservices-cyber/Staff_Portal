# backend/routes/auth.py
import random
import traceback
from flask import Blueprint, request, jsonify
from flask_jwt_extended import create_access_token, jwt_required, get_jwt_identity
from app import db
from app.models import User, Notification
from app.email_templates import send_branded_email

auth_bp = Blueprint("auth", __name__)


def _user_payload(user):
    return {
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "role": user.role,
        "department": user.department or "",
        "designation": user.designation or "",
    }


@auth_bp.route("/login", methods=["POST"])
def login():
    try:
        data = request.get_json()
        if not data:
            return jsonify({"error": "No data received"}), 400

        email = (data.get("email") or "").strip().lower()
        password = data.get("password") or ""
        if not email or not password:
            return jsonify({"error": "Email and Password are required"}), 400

        user = User.query.filter_by(email=email).first()
        if user is None:
            return jsonify({"error": "Invalid email. No account found with this email address."}), 401

        if not user.check_password(password):
            return jsonify({"error": "Invalid password. Please try again."}), 401

        if not user.is_active:
            return jsonify({"error": "Your account has been deactivated. Please contact HR Management."}), 403

        if user.role == "admin" and user.two_fa_enabled:
            otp = str(random.randint(100000, 999999))
            user.temp_otp = otp
            db.session.commit()

            send_branded_email(
                recipient=user.email,
                subject="Staff Portal — Login Verification Code",
                heading="Your Login Verification Code",
                intro=f"Hello {user.name}, use the code below to complete your sign-in.",
                details={"Verification Code": f'<span style="font-size:22px;letter-spacing:4px;color:#1e3a8a;">{otp}</span>'},
                closing="This code is valid for 5 minutes. Do not share it with anyone.",
            )

            return jsonify({
                "requires_otp": True,
                "user_id": user.id,
                "message": "OTP sent successfully."
            }), 200

        token = create_access_token(identity=str(user.id), additional_claims={"role": user.role})
        return jsonify({"token": token, "role": user.role, "user": _user_payload(user)}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@auth_bp.route("/verify-otp", methods=["POST"])
def verify_otp():
    try:
        data = request.get_json()
        user = User.query.get(data["user_id"])
        if user is None:
            return jsonify({"error": "User not found"}), 404
        if user.temp_otp != data["otp"]:
            return jsonify({"error": "Invalid OTP"}), 401

        token = create_access_token(identity=str(user.id), additional_claims={"role": user.role})
        user.temp_otp = None
        db.session.commit()
        return jsonify({"token": token, "role": user.role, "user": _user_payload(user)}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@auth_bp.route("/register-employee", methods=["POST"])
@jwt_required()
def register_employee():
    try:
        actor_id = int(get_jwt_identity())
        actor = User.query.get(actor_id)
        if not actor or actor.role not in ("manager", "admin"):
            return jsonify({"error": "Unauthorized."}), 403

        name = request.form.get("name", "").strip()
        email = request.form.get("email", "").strip().lower()
        password = request.form.get("password", "")
        phone = request.form.get("phone", "").strip()
        location = request.form.get("location", "").strip()
        designation = request.form.get("designation", "").strip()
        department = request.form.get("department", "").strip()
        role = request.form.get("role", "employee").strip()

        if not name or not email or not password:
            return jsonify({"error": "Name, email, and password are required."}), 400
        if len(password) < 6:
            return jsonify({"error": "Password must be at least 6 characters."}), 400
        if role not in ("employee", "manager", "admin"):
            return jsonify({"error": "Invalid role."}), 400
        if User.query.filter_by(email=email).first():
            return jsonify({"error": "An account with this email already exists."}), 409

        profile_image_data = None
        if "profile_image" in request.files:
            file = request.files["profile_image"]
            if file and file.filename:
                profile_image_data = file.read()

        new_user = User(
            name=name, email=email, phone=phone or None, location=location or None,
            designation=designation or None, department=department or None, role=role,
            is_active=True, profile_image=profile_image_data,
        )
        new_user.set_password(password)
        db.session.add(new_user)
        db.session.flush()

        managers_admins = User.query.filter(User.role.in_(["admin", "manager"])).all()
        for recipient in managers_admins:
            db.session.add(Notification(
                user_id=recipient.id,
                message=f"New {role} '{name}' ({email}) has been registered by {actor.name}.",
                is_read=False,
            ))
        db.session.commit()

        return jsonify({"message": f"Employee '{name}' registered successfully.", "user_id": new_user.id}), 201

    except Exception as e:
        db.session.rollback()
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@auth_bp.route("/employees", methods=["GET"])
@jwt_required()
def list_employees():
    try:
        actor_id = int(get_jwt_identity())
        actor = User.query.get(actor_id)
        if not actor or actor.role not in ("manager", "admin"):
            return jsonify({"error": "Unauthorized"}), 403

        employees = User.query.order_by(User.name.asc()).all()
        data = [{
            "id": u.id, "name": u.name, "email": u.email,
            "phone": u.phone or "", "location": u.location or "",
            "designation": u.designation or "", "department": u.department or "",
            "role": u.role, "is_active": u.is_active,
            "created_at": str(u.created_at) if u.created_at else "",
        } for u in employees]
        return jsonify({"employees": data}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@auth_bp.route("/directory", methods=["GET"])
@jwt_required()
def directory():
    try:
        actor_id = int(get_jwt_identity())
        actor = User.query.get(actor_id)
        if not actor or not actor.is_active:
            return jsonify({"error": "Unauthorized"}), 403

        employees = User.query.filter_by(is_active=True).order_by(User.name.asc()).all()
        data = [{
            "id": u.id, "name": u.name, "email": u.email,
            "role": u.role, "designation": u.designation or "",
            "department": u.department or "",
        } for u in employees]
        return jsonify({"employees": data}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@auth_bp.route("/users/<int:user_id>/toggle-active", methods=["PUT"])
@jwt_required()
def toggle_active(user_id):
    try:
        actor_id = int(get_jwt_identity())
        actor = User.query.get(actor_id)
        if not actor or actor.role not in ("manager", "admin"):
            return jsonify({"error": "Unauthorized"}), 403

        target = User.query.get(user_id)
        if not target:
            return jsonify({"error": "User not found"}), 404
        if target.id == actor.id:
            return jsonify({"error": "You cannot deactivate your own account."}), 400

        data = request.get_json()
        target.is_active = data.get("is_active", not target.is_active)
        db.session.commit()
        action = "activated" if target.is_active else "deactivated"
        return jsonify({"message": f"User '{target.name}' has been {action}."}), 200

    except Exception as e:
        db.session.rollback()
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@auth_bp.route("/users/<int:user_id>/role", methods=["PUT"])
@jwt_required()
def change_role(user_id):
    try:
        actor_id = int(get_jwt_identity())
        actor = User.query.get(actor_id)
        if not actor or actor.role != "admin":
            return jsonify({"error": "Unauthorized."}), 403

        target = User.query.get(user_id)
        if not target:
            return jsonify({"error": "User not found"}), 404
        if target.id == actor.id:
            return jsonify({"error": "You cannot change your own role."}), 400

        new_role = (request.get_json() or {}).get("role", "").strip()
        if new_role not in ("employee", "manager", "admin"):
            return jsonify({"error": "Invalid role."}), 400
        target.role = new_role
        db.session.commit()
        return jsonify({"message": f"Role updated to '{new_role}'."}), 200

    except Exception as e:
        db.session.rollback()
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@auth_bp.route("/2fa/enable", methods=["POST"])
@jwt_required()
def enable_2fa():
    try:
        user = User.query.get(int(get_jwt_identity()))
        if not user:
            return jsonify({"error": "User not found"}), 404
        user.two_fa_enabled = True
        db.session.commit()
        return jsonify({"message": "2FA enabled."}), 200
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@auth_bp.route("/2fa/disable", methods=["POST"])
@jwt_required()
def disable_2fa():
    try:
        user = User.query.get(int(get_jwt_identity()))
        if not user:
            return jsonify({"error": "User not found"}), 404
        user.two_fa_enabled = False
        db.session.commit()
        return jsonify({"message": "2FA disabled."}), 200
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@auth_bp.route("/forgot-password", methods=["POST"])
def forgot_password():
    try:
        email = ((request.get_json() or {}).get("email") or "").strip().lower()
        if not email:
            return jsonify({"error": "Email is required."}), 400

        user = User.query.filter_by(email=email).first()
        if not user:
            return jsonify({"message": "If that email is registered, an OTP has been sent."}), 200
        if not user.is_active:
            return jsonify({"error": "Account deactivated."}), 403

        otp = str(random.randint(100000, 999999))
        user.temp_otp = otp
        db.session.commit()

        send_branded_email(
            recipient=user.email,
            subject="Staff Portal — Password Reset OTP",
            heading="Your Password Reset Code",
            intro=f"Hello {user.name}, use the code below to reset your password.",
            details={"Reset Code": f'<span style="font-size:22px;letter-spacing:4px;color:#1e3a8a;">{otp}</span>'},
            closing="This code is valid for 10 minutes. If you did not request this, ignore this email.",
        )

        return jsonify({"message": "OTP sent successfully.", "user_id": user.id}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@auth_bp.route("/forgot-verify-otp", methods=["POST"])
def forgot_verify_otp():
    try:
        data = request.get_json()
        user = User.query.get(data.get("user_id"))
        if not user:
            return jsonify({"error": "User not found."}), 404
        if not user.temp_otp or user.temp_otp != data.get("otp"):
            return jsonify({"error": "Invalid or expired OTP."}), 401
        return jsonify({"message": "OTP verified."}), 200
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@auth_bp.route("/reset-password", methods=["POST"])
def reset_password():
    try:
        data = request.get_json()
        user = User.query.get(data.get("user_id"))
        if not user:
            return jsonify({"error": "User not found."}), 404
        if not user.temp_otp or user.temp_otp != data.get("otp"):
            return jsonify({"error": "OTP mismatch."}), 401

        new_password = data.get("new_password", "")
        if not new_password or len(new_password) < 6:
            return jsonify({"error": "Password must be at least 6 characters."}), 400

        user.set_password(new_password)
        user.temp_otp = None
        db.session.commit()
        return jsonify({"message": "Password reset successfully."}), 200

    except Exception as e:
        db.session.rollback()
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500
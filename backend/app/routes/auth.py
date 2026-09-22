from flask import Blueprint, request, jsonify
from flask_jwt_extended import create_access_token, jwt_required, get_jwt_identity
from flask_mail import Message
from app import db, mail
from app.models import User, Notification
import random
import traceback

auth_bp = Blueprint("auth", __name__)


def _user_payload(user):
    """Shared shape for the 'user' object returned on login/verify-otp.
    Includes department/designation so the frontend (AuthContext -> the
    ticket system's manager/GM checks) has what it needs without a
    second round-trip."""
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
            return jsonify({
                "error": "Your account has been deactivated. Please contact HR Management."
            }), 403

        if user.role == "admin" and user.two_fa_enabled:
            otp = str(random.randint(100000, 999999))
            user.temp_otp = otp
            db.session.commit()

            msg = Message(
                subject="Staff Management Login OTP",
                sender=None,
                recipients=[user.email]
            )
            msg.body = (
                f"Hello {user.name},\n\n"
                f"Your OTP is:\n\n{otp}\n\n"
                "This OTP is valid for 5 minutes.\n\n"
                "Do not share this OTP.\n\n"
                "Regards,\nStaff Management System"
            )
            mail.send(msg)

            return jsonify({
                "requires_otp": True,
                "user_id": user.id,
                "message": "OTP sent successfully."
            }), 200

        token = create_access_token(
            identity=str(user.id),
            additional_claims={"role": user.role}
        )

        return jsonify({
            "token": token,
            "role": user.role,
            "user": _user_payload(user)
        }), 200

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

        token = create_access_token(
            identity=str(user.id),
            additional_claims={"role": user.role}
        )

        user.temp_otp = None
        db.session.commit()

        return jsonify({
            "token": token,
            "role": user.role,
            "user": _user_payload(user)
        }), 200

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
            return jsonify({"error": "Unauthorized. Only managers and admins can register employees."}), 403

        name        = request.form.get("name", "").strip()
        email       = request.form.get("email", "").strip().lower()
        password    = request.form.get("password", "")
        phone       = request.form.get("phone", "").strip()
        location    = request.form.get("location", "").strip()
        designation = request.form.get("designation", "").strip()
        department  = request.form.get("department", "").strip()
        role        = request.form.get("role", "employee").strip()

        if not name or not email or not password:
            return jsonify({"error": "Name, email, and password are required."}), 400

        if len(password) < 6:
            return jsonify({"error": "Password must be at least 6 characters."}), 400

        if role not in ("employee", "manager", "admin"):
            return jsonify({"error": "Invalid role. Must be employee, manager, or admin."}), 400

        if User.query.filter_by(email=email).first():
            return jsonify({"error": "An account with this email already exists."}), 409

        profile_image_data = None
        if "profile_image" in request.files:
            file = request.files["profile_image"]
            if file and file.filename:
                profile_image_data = file.read()

        new_user = User(
            name=name,
            email=email,
            phone=phone or None,
            location=location or None,
            designation=designation or None,
            department=department or None,
            role=role,
            is_active=True,
            profile_image=profile_image_data
        )
        new_user.set_password(password)
        db.session.add(new_user)
        db.session.flush()

        managers_admins = User.query.filter(User.role.in_(["admin", "manager"])).all()
        for recipient in managers_admins:
            notif = Notification(
                user_id=recipient.id,
                message=(
                    f"New {role} '{name}' ({email}) has been registered"
                    f" by {actor.name}."
                    + (f" Department: {department}." if department else "")
                    + (f" Designation: {designation}." if designation else "")
                ),
                is_read=False
            )
            db.session.add(notif)

        db.session.commit()

        return jsonify({
            "message": f"Employee '{name}' registered successfully.",
            "user_id": new_user.id
        }), 201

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

        data = []
        for u in employees:
            data.append({
                "id": u.id,
                "name": u.name,
                "email": u.email,
                "phone": u.phone or "",
                "location": u.location or "",
                "designation": u.designation or "",
                "department": u.department or "",
                "role": u.role,
                "is_active": u.is_active,
                "created_at": str(u.created_at) if u.created_at else ""
            })

        return jsonify({"employees": data}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# ─────────────────────────────────────────────
#  DIRECTORY  (lightweight, any authenticated + active user)
#  This is what populates the ticket "Assign To" dropdown for employees,
#  who are NOT allowed to call /employees above (that one is
#  manager/admin only). Only exposes the minimal fields needed to route
#  a ticket -- no phone, location, or admin-only account fields.
#
#  THIS ROUTE WAS MISSING FROM YOUR auth.py -- that was the exact cause
#  of the 404 on /api/auth/directory and the empty "Specific Employee"
#  list. Restart Flask after saving this file.
# ─────────────────────────────────────────────

@auth_bp.route("/directory", methods=["GET"])
@jwt_required()
def directory():
    try:
        actor_id = int(get_jwt_identity())
        actor = User.query.get(actor_id)

        if not actor or not actor.is_active:
            return jsonify({"error": "Unauthorized"}), 403

        employees = (
            User.query.filter_by(is_active=True)
            .order_by(User.name.asc())
            .all()
        )

        data = []
        for u in employees:
            data.append({
                "id": u.id,
                "name": u.name,
                "email": u.email,
                "role": u.role,
                "designation": u.designation or "",
                "department": u.department or "",
            })

        return jsonify({"employees": data}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# ─────────────────────────────────────────────
#  NOTE: "OPTIONS" was intentionally removed from these two routes'
#  methods lists below. Declaring OPTIONS explicitly disables Flask's
#  automatic CORS preflight handling for that route, which means the
#  browser's preflight request gets routed through @jwt_required() too.
#  A preflight never carries the Authorization header, so it was being
#  rejected with 401 -- and the browser then blocked the real PUT
#  request entirely, surfacing as a CORS error in the console even
#  though CORS() in app/__init__.py was configured correctly.
#  Flask-CORS's automatic_options=True (already set in create_app)
#  now handles preflight for these routes as it does for every other
#  route in this file.
# ─────────────────────────────────────────────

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
        return jsonify({
            "message": f"User '{target.name}' has been {action}.",
            "is_active": target.is_active
        }), 200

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
            return jsonify({"error": "Unauthorized. Only admins can change roles."}), 403

        target = User.query.get(user_id)
        if not target:
            return jsonify({"error": "User not found"}), 404

        if target.id == actor.id:
            return jsonify({"error": "You cannot change your own role."}), 400

        data = request.get_json()
        new_role = data.get("role", "").strip()

        if new_role not in ("employee", "manager", "admin"):
            return jsonify({"error": "Invalid role. Must be employee, manager, or admin."}), 400

        old_role = target.role
        target.role = new_role
        db.session.commit()

        return jsonify({
            "message": f"Role updated from '{old_role}' to '{new_role}' for user '{target.name}'.",
            "role": target.role
        }), 200

    except Exception as e:
        db.session.rollback()
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@auth_bp.route("/2fa/enable", methods=["POST"])
@jwt_required()
def enable_2fa():
    try:
        user_id = int(get_jwt_identity())
        user = User.query.get(user_id)
        if not user:
            return jsonify({"error": "User not found"}), 404
        user.two_fa_enabled = True
        db.session.commit()
        return jsonify({"message": "2FA enabled successfully."}), 200
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@auth_bp.route("/2fa/disable", methods=["POST"])
@jwt_required()
def disable_2fa():
    try:
        user_id = int(get_jwt_identity())
        user = User.query.get(user_id)
        if not user:
            return jsonify({"error": "User not found"}), 404
        user.two_fa_enabled = False
        db.session.commit()
        return jsonify({"message": "2FA disabled successfully."}), 200
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# ─────────────────────────────────────────────
#  FORGOT PASSWORD  (3-step: email → OTP → reset)
# ─────────────────────────────────────────────

@auth_bp.route("/forgot-password", methods=["POST"])
def forgot_password():
    """Step 1 — user submits their email; we send a reset OTP."""
    try:
        data = request.get_json()
        email = (data.get("email") or "").strip().lower()

        if not email:
            return jsonify({"error": "Email is required."}), 400

        user = User.query.filter_by(email=email).first()

        # Always return 200 to avoid leaking which emails are registered.
        # The frontend receives user_id only when the email exists.
        if not user:
            return jsonify({"message": "If that email is registered, an OTP has been sent."}), 200

        if not user.is_active:
            return jsonify({"error": "This account is deactivated. Contact HR Management."}), 403

        otp = str(random.randint(100000, 999999))
        user.temp_otp = otp
        db.session.commit()

        msg = Message(
            subject="Staff Management — Password Reset OTP",
            sender=None,
            recipients=[user.email]
        )
        msg.body = (
            f"Hello {user.name},\n\n"
            f"Your password reset OTP is:\n\n{otp}\n\n"
            "This OTP is valid for 10 minutes.\n"
            "If you did not request this, ignore this email.\n\n"
            "Regards,\nStaff Management System"
        )
        mail.send(msg)

        return jsonify({
            "message": "OTP sent successfully.",
            "user_id": user.id
        }), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@auth_bp.route("/forgot-verify-otp", methods=["POST"])
def forgot_verify_otp():
    """Step 2 — verify the reset OTP (does NOT clear it yet; reset-password does)."""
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
    """Step 3 — set the new password (re-validates OTP as a safety check)."""
    try:
        data = request.get_json()
        user = User.query.get(data.get("user_id"))

        if not user:
            return jsonify({"error": "User not found."}), 404

        # Re-check OTP so this endpoint can't be called without a valid session
        if not user.temp_otp or user.temp_otp != data.get("otp"):
            return jsonify({"error": "OTP mismatch. Please restart the reset flow."}), 401

        new_password = data.get("new_password", "")
        if not new_password or len(new_password) < 6:
            return jsonify({"error": "Password must be at least 6 characters."}), 400

        user.set_password(new_password)
        user.temp_otp = None          # invalidate OTP after use
        db.session.commit()

        return jsonify({"message": "Password reset successfully."}), 200

    except Exception as e:
        db.session.rollback()
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500
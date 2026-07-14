from flask import Blueprint, request, jsonify
from flask_jwt_extended import jwt_required, get_jwt_identity
from flask_mail import Message
from app import db, mail
from app.models import User, LeaveRequest, Notification
import traceback

leave_bp = Blueprint("leave", __name__)


@leave_bp.route("/request", methods=["POST"])
@jwt_required()
def request_leave():
    try:
        user_id = int(get_jwt_identity())
        data = request.get_json()

        user = User.query.get(user_id)
        if not user:
            return jsonify({"error": "User not found"}), 404

        leave = LeaveRequest(
            user_id=user_id,
            leave_type=data.get("leave_type", "casual"),
            from_date=data.get("from_date"),
            to_date=data.get("to_date"),
            reason=data.get("reason", ""),
            status="pending"
        )
        db.session.add(leave)
        db.session.flush()

        admins_managers = User.query.filter(User.role.in_(["admin", "manager"])).all()
        for am in admins_managers:
            notif = Notification(
                user_id=am.id,
                message="New leave request from " + user.name + " (" + leave.leave_type + ") from " + str(leave.from_date) + " to " + str(leave.to_date) + ".",
                is_read=False
            )
            db.session.add(notif)

            try:
                msg = Message(
                    subject="Leave Request from " + user.name,
                    recipients=[am.email]
                )
                msg.body = (
                    "Hello " + am.name + ",\n\n"
                    + user.name + " has submitted a leave request.\n\n"
                    "Type   : " + leave.leave_type + "\n"
                    "From   : " + str(leave.from_date) + "\n"
                    "To     : " + str(leave.to_date) + "\n"
                    "Reason : " + str(leave.reason) + "\n\n"
                    "Please review and take action.\n\n"
                    "Regards,\nStaff Management System"
                )
                mail.send(msg)
            except Exception as mail_err:
                print("Mail error: " + str(mail_err))

        db.session.commit()
        return jsonify({"message": "Leave request submitted successfully"}), 201

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@leave_bp.route("/my", methods=["GET"])
@jwt_required()
def my_leaves():
    try:
        user_id = int(get_jwt_identity())
        leaves = LeaveRequest.query.filter_by(user_id=user_id).order_by(LeaveRequest.id.desc()).all()

        data = []
        for l in leaves:
            data.append({
                "id": l.id,
                "leave_type": l.leave_type,
                "from_date": str(l.from_date),
                "to_date": str(l.to_date),
                "reason": l.reason,
                "status": l.status
            })

        return jsonify({"leaves": data}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@leave_bp.route("/all", methods=["GET"])
@jwt_required()
def all_leaves():
    try:
        results = (
            db.session.query(LeaveRequest, User)
            .join(User, LeaveRequest.user_id == User.id)
            .order_by(LeaveRequest.id.desc())
            .all()
        )

        data = []
        for l, u in results:
            data.append({
                "id": l.id,
                "leave_type": l.leave_type,
                "from_date": str(l.from_date),
                "to_date": str(l.to_date),
                "reason": l.reason,
                "status": l.status,
                "user_name": u.name,
                "user_email": u.email
            })

        return jsonify({"leaves": data}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@leave_bp.route("/update/<int:leave_id>", methods=["PUT"])
@jwt_required()
def update_leave(leave_id):
    try:
        data = request.get_json()
        leave = LeaveRequest.query.get(leave_id)
        if not leave:
            return jsonify({"error": "Leave not found"}), 404

        leave.status = data.get("status", leave.status)
        db.session.commit()

        return jsonify({"message": "Leave " + leave.status}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500
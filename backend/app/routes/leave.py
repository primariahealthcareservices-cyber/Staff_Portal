from flask import Blueprint, request, jsonify
from flask_jwt_extended import jwt_required, get_jwt_identity
from app import db
from app.models import User, LeaveRequest, Notification
from app.email_templates import send_branded_email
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
            status="pending",
        )
        db.session.add(leave)
        db.session.flush()

        admins_managers = User.query.filter(User.role.in_(["admin", "manager"])).all()
        for am in admins_managers:
            db.session.add(Notification(
                user_id=am.id,
                message=f"New leave request from {user.name} ({leave.leave_type}) from {leave.from_date} to {leave.to_date}.",
                is_read=False,
            ))

            send_branded_email(
                recipient=am.email,
                subject=f"Leave Request from {user.name}",
                heading="New Leave Request",
                intro=f"{user.name} has submitted a leave request and needs your review.",
                details={
                    "Employee": user.name,
                    "Type": leave.leave_type,
                    "From": str(leave.from_date),
                    "To": str(leave.to_date),
                    "Reason": str(leave.reason),
                },
                closing="Please review and take appropriate action in the portal.",
            )

        db.session.commit()
        return jsonify({"message": "Leave request submitted successfully"}), 201

    except Exception as e:
        db.session.rollback()
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@leave_bp.route("/my", methods=["GET"])
@jwt_required()
def my_leaves():
    try:
        user_id = int(get_jwt_identity())
        leaves = LeaveRequest.query.filter_by(user_id=user_id).order_by(LeaveRequest.id.desc()).all()
        data = [{
            "id": l.id,
            "leave_type": l.leave_type,
            "from_date": str(l.from_date),
            "to_date": str(l.to_date),
            "reason": l.reason,
            "status": l.status,
        } for l in leaves]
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
        data = [{
            "id": l.id,
            "leave_type": l.leave_type,
            "from_date": str(l.from_date),
            "to_date": str(l.to_date),
            "reason": l.reason,
            "status": l.status,
            "user_name": u.name,
            "user_email": u.email,
        } for l, u in results]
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

        # Notify employee
        emp = User.query.get(leave.user_id)
        if emp:
            send_branded_email(
                recipient=emp.email,
                subject=f"Leave Request {leave.status.title()}",
                heading=f"Your Leave Request has been {leave.status.title()}",
                intro=f"Hello {emp.name}, your leave request status has been updated.",
                details={
                    "Type": leave.leave_type,
                    "From": str(leave.from_date),
                    "To": str(leave.to_date),
                    "Status": leave.status.upper(),
                },
            )

        return jsonify({"message": "Leave " + leave.status}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500
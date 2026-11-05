# backend/app/routes/notifications.py
from flask import Blueprint, request, jsonify
from flask_jwt_extended import jwt_required, get_jwt_identity
from app import db
from app.models import Notification
import traceback

notifications_bp = Blueprint("notifications", __name__)


@notifications_bp.route("/my", methods=["GET"])
@jwt_required()
def my_notifications():
    try:
        user_id = int(get_jwt_identity())
        notifs = (
            Notification.query
            .filter_by(user_id=user_id)
            .order_by(Notification.id.desc())
            .all()
        )

        data = [
            {
                "id": n.id,
                "message": n.message,
                "is_read": n.is_read,
                # ✅ NEW — needed so the frontend can wire the "View" button
                "related_type": n.related_type,
                "related_id": n.related_id,
            }
            for n in notifs
        ]

        return jsonify({"notifications": data}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@notifications_bp.route("/read/<int:notif_id>", methods=["PUT"])
@jwt_required()
def mark_read(notif_id):
    try:
        user_id = int(get_jwt_identity())
        notif = Notification.query.filter_by(id=notif_id, user_id=user_id).first()
        if not notif:
            return jsonify({"error": "Notification not found"}), 404

        notif.is_read = True
        db.session.commit()
        return jsonify({"message": "Marked as read"}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@notifications_bp.route("/read-all", methods=["PUT"])
@jwt_required()
def mark_all_read():
    try:
        user_id = int(get_jwt_identity())
        Notification.query.filter_by(user_id=user_id, is_read=False).update({"is_read": True})
        db.session.commit()
        return jsonify({"message": "All notifications marked as read"}), 200

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500
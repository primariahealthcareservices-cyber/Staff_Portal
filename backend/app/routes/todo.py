# staffportal/app/routes/todo.py
from datetime import datetime, date
from flask import Blueprint, request, jsonify, send_file
from flask_jwt_extended import jwt_required, get_jwt_identity
from sqlalchemy import or_
import io, traceback

from app import db
from app.models import User, TodoTask, TodoTaskHistory, Notification
from app.email_templates import send_branded_email

todo_bp = Blueprint("todo", __name__)


def _current_user():
    uid = int(get_jwt_identity())
    return User.query.get(uid)


def _user_can_access(t: TodoTask, me: User) -> bool:
    """Return True if `me` is allowed to see/modify this task."""
    if t is None or me is None:
        return False
    return (
        t.assigned_to_id == me.id
        or (t.assigned_department is not None and t.assigned_department == me.department)
        or (t.assigned_by_id is not None and t.assigned_by_id == me.id)
    )


def _serialize_task(t: TodoTask) -> dict:
    today = date.today()

    assigned_name = None
    if getattr(t, "assigned_to", None):
        assigned_name = getattr(t.assigned_to, "name", None)
    if not assigned_name:
        assigned_name = t.assigned_to_name

    return {
        "id": t.id,
        "task_number": t.task_number,
        "title": t.title,
        "description": t.description,
        "assigned_to_id": t.assigned_to_id,
        "assigned_to_name": assigned_name,
        "assigned_department": t.assigned_department,
        "assigned_by_id": t.assigned_by_id,
        "assigned_by_name": t.assigned_by_name,
        "assigned_by_email": getattr(t, "assigned_by_email", None),
        "assigned_date": t.assigned_date.isoformat() if t.assigned_date else None,
        "due_date": t.due_date.isoformat() if t.due_date else None,
        "priority": t.priority,
        "status": t.status,
        "remarks": t.remarks,
        "has_attachment": bool(t.attachment_data),
        "attachment_filename": t.attachment_filename,
        "attachment_mimetype": t.attachment_mimetype,
        "completed_at": t.completed_at.isoformat() if t.completed_at else None,
        "created_at": t.created_at.isoformat() if t.created_at else None,
        "updated_at": t.updated_at.isoformat() if t.updated_at else None,
        "is_overdue": (
            t.status not in ("completed", "cancelled")
            and t.due_date is not None and t.due_date < today
        ),
    }


def _log(task_id, action, changed_by_id, old_value=None, new_value=None, note=None):
    me = User.query.get(changed_by_id)
    db.session.add(
        TodoTaskHistory(
            task_id=task_id, action=action,
            old_value=old_value, new_value=new_value,
            changed_by_id=changed_by_id,
            changed_by_name=getattr(me, "name", None) if me else None,
            note=note,
        )
    )


# ------------------------------------------------------------------ read
@todo_bp.route("/all", methods=["GET"])
@jwt_required()
def list_all_tasks():
    try:
        q = TodoTask.query
        status_filter = request.args.get("status")
        if status_filter and status_filter != "all":
            q = q.filter(TodoTask.status == status_filter)
        tasks = q.order_by(TodoTask.created_at.desc()).all()
        return jsonify({"tasks": [_serialize_task(t) for t in tasks]}), 200
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@todo_bp.route("/my", methods=["GET"])
@jwt_required()
def list_my_tasks():
    try:
        me = _current_user()
        q = TodoTask.query.filter(
            or_(
                TodoTask.assigned_to_id == me.id,
                TodoTask.assigned_department == me.department,
            )
        )
        status_filter = request.args.get("status")
        if status_filter and status_filter != "all":
            q = q.filter(TodoTask.status == status_filter)
        tasks = q.order_by(TodoTask.created_at.desc()).all()
        return jsonify({"tasks": [_serialize_task(t) for t in tasks]}), 200
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------------ single task (for view modal)
@todo_bp.route("/<int:task_id>", methods=["GET"])
@jwt_required()
def get_task(task_id):
    try:
        me = _current_user()
        t = TodoTask.query.get(task_id)
        if not t:
            return jsonify({"error": "Task not found"}), 404
        if not _user_can_access(t, me):
            return jsonify({"error": "Not allowed to view this task"}), 403
        return jsonify({"task": _serialize_task(t)}), 200
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------------ dashboard stats
@todo_bp.route("/dashboard", methods=["GET"])
@jwt_required()
def dashboard_stats():
    try:
        me = _current_user()
        scope = request.args.get("scope", "all")
        base = TodoTask.query
        if scope == "my":
            base = base.filter(
                or_(
                    TodoTask.assigned_to_id == me.id,
                    TodoTask.assigned_department == me.department,
                )
            )
        tasks = base.all()
        today = date.today()
        return jsonify({
            "total": len(tasks),
            "pending": sum(1 for t in tasks if t.status == "pending"),
            "in_progress": sum(1 for t in tasks if t.status == "in_progress"),
            "completed": sum(1 for t in tasks if t.status == "completed"),
            "overdue": sum(
                1 for t in tasks
                if t.status not in ("completed", "cancelled")
                and t.due_date and t.due_date < today
            ),
        }), 200
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------------ history (enhanced with titles)
@todo_bp.route("/history", methods=["GET"])
@jwt_required()
def history():
    try:
        task_id = request.args.get("task_id")
        q = TodoTaskHistory.query
        if task_id:
            q = q.filter(TodoTaskHistory.task_id == int(task_id))
        rows = q.order_by(TodoTaskHistory.created_at.desc()).limit(500).all()

        ids = {h.task_id for h in rows if h.task_id}
        titles = {}
        if ids:
            for t in TodoTask.query.filter(TodoTask.id.in_(ids)).all():
                titles[t.id] = t.title

        return jsonify({"history": [{
            "id": h.id,
            "task_id": h.task_id,
            "task_title": titles.get(h.task_id),
            "action": h.action,
            "old_value": h.old_value,
            "new_value": h.new_value,
            "changed_by_id": h.changed_by_id,
            "changed_by_name": h.changed_by_name,
            "note": h.note,
            "created_at": h.created_at.isoformat() if h.created_at else None,
        } for h in rows]}), 200
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------------ attachment
@todo_bp.route("/<int:task_id>/attachment", methods=["GET"])
@jwt_required()
def download_attachment(task_id):
    try:
        me = _current_user()
        t = TodoTask.query.get(task_id)
        if not t or not t.attachment_data:
            return jsonify({"error": "No attachment"}), 404
        if not _user_can_access(t, me):
            return jsonify({"error": "Not allowed"}), 403
        return send_file(
            io.BytesIO(t.attachment_data),
            mimetype=t.attachment_mimetype or "application/octet-stream",
            as_attachment=True,
            download_name=t.attachment_filename or f"task_{task_id}",
        )
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------------ status update
@todo_bp.route("/<int:task_id>/status", methods=["PUT"])
@jwt_required()
def update_status(task_id):
    try:
        me = _current_user()
        t = TodoTask.query.get(task_id)
        if not t:
            return jsonify({"error": "Task not found"}), 404

        if not _user_can_access(t, me):
            return jsonify({"error": "You are not allowed to update this task"}), 403

        data = request.get_json() or {}
        new_status = data.get("status")
        if new_status not in ("pending", "in_progress", "completed", "cancelled"):
            return jsonify({"error": "Invalid status"}), 400

        old_status = t.status
        t.status = new_status
        t.completed_at = datetime.utcnow() if new_status == "completed" else None

        _log(
            task_id=t.id,
            action="completed" if new_status == "completed" else "status_changed",
            changed_by_id=me.id,
            old_value=old_status,
            new_value=new_status,
            note=data.get("note"),
        )
        db.session.commit()
        return jsonify({"message": "Status updated", "task": _serialize_task(t)}), 200
    except Exception as e:
        traceback.print_exc()
        db.session.rollback()
        return jsonify({"error": str(e)}), 500
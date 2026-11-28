# app/__init__.py
from flask import Flask, request, jsonify
from flask_sqlalchemy import SQLAlchemy
from flask_jwt_extended import JWTManager
from flask_mail import Mail
from flask_cors import CORS

# ── Extensions (module-level, so models can import `db` from app) ────────
db = SQLAlchemy()
jwt = JWTManager()
mail = Mail()


def create_app():
    app = Flask(__name__)
    app.config.from_object("app.config.Config")

    db.init_app(app)
    jwt.init_app(app)
    mail.init_app(app)

    # ── CORS: allow Vite dev server on 5173 (StaffPortal frontend) ───────
    CORS(
        app,
        resources={r"/api/*": {
            "origins": [
                "http://localhost:5173",
                "http://127.0.0.1:5173",
                "http://192.168.0.9:5173",
            ]
        }},
        supports_credentials=True,
        allow_headers=["Content-Type", "Authorization", "X-Service-Token"],
        expose_headers=["Content-Disposition"],     # for attachment downloads
        methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        automatic_options=True,                     # let flask-cors answer preflight
    )

    # ── JWT error handlers → JSON 401 responses ──────────────────────────
    @jwt.unauthorized_loader
    def _missing_token(reason):
        return jsonify({"error": "Missing or invalid token", "detail": reason}), 401

    @jwt.invalid_token_loader
    def _invalid_token(reason):
        return jsonify({"error": "Invalid token", "detail": reason}), 401

    @jwt.expired_token_loader
    def _expired_token(jwt_header, jwt_payload):
        return jsonify({"error": "Token has expired. Please log in again."}), 401

    @jwt.revoked_token_loader
    def _revoked_token(jwt_header, jwt_payload):
        return jsonify({"error": "Token has been revoked."}), 401

    # ── Import ALL models FIRST so SQLAlchemy knows about them before
    #    db.create_all() runs. This must stay inside create_app() to
    #    avoid circular imports with `from app import db`. ───────────────
    from app.models import (
        User, Attendance, LeaveRequest, Notification, WorkReport,
        Ticket, TicketAssignee, TicketComment, TicketStatusHistory,
    )
    from app.models_copperbook import (
        CopperBookRequest, CopperBookAssignee, CopperBookAttachment,
    )

    # ── Import blueprints ────────────────────────────────────────────────
    from app.routes.auth import auth_bp
    from app.routes.attendance import attendance_bp
    from app.routes.leave import leave_bp
    from app.routes.notifications import notifications_bp
    from app.routes.profile import profile_bp
    from app.routes.work_reports import work_reports_bp
    from app.routes.tickets import tickets_bp
    from app.routes.copperbook import copperbook_bp
    from app.routes.todo import todo_bp

    # ── Register blueprints with their URL prefixes ─────────────────────
    app.register_blueprint(auth_bp,          url_prefix="/api/auth")
    app.register_blueprint(attendance_bp,    url_prefix="/api/attendance")
    app.register_blueprint(leave_bp,         url_prefix="/api/leave")
    app.register_blueprint(notifications_bp, url_prefix="/api/notifications")
    app.register_blueprint(profile_bp,       url_prefix="/api/profile")
    app.register_blueprint(work_reports_bp,  url_prefix="/api/workreports")
    app.register_blueprint(tickets_bp,       url_prefix="/api/tickets")
    app.register_blueprint(copperbook_bp,    url_prefix="/api/copperbook")
    app.register_blueprint(todo_bp, url_prefix="/api/todo")

    # ── Create any missing tables (safe, non-destructive) ───────────────
    with app.app_context():
        db.create_all()

    return app
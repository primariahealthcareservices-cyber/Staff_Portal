from flask import Flask, request, jsonify
from flask_sqlalchemy import SQLAlchemy
from flask_jwt_extended import JWTManager
from flask_mail import Mail
from flask_cors import CORS

db = SQLAlchemy()
jwt = JWTManager()
mail = Mail()


def create_app():
    app = Flask(__name__)
    app.config.from_object("app.config.Config")

    db.init_app(app)
    jwt.init_app(app)
    mail.init_app(app)

    # ── CORS: allow all /api/* from the Vite dev server ──────────────────────
    CORS(
        app,
        resources={r"/api/*": {"origins": "http://localhost:5173"}},
        supports_credentials=True,
        allow_headers=["Content-Type", "Authorization"],
        methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    )

    # ── Global OPTIONS handler ────────────────────────────────────────────────
    # Flask-JWT-Extended rejects OPTIONS preflight requests before CORS headers
    # are attached, so browsers see a non-2xx response and block the real call.
    # This before_request hook short-circuits every OPTIONS request with 200 OK
    # so the preflight always succeeds.
    @app.before_request
    def handle_options():
        if request.method == "OPTIONS":
            return app.make_default_options_response()

    from app.models import User, Attendance, LeaveRequest, Notification, WorkReport

    from app.routes.auth import auth_bp
    from app.routes.attendance import attendance_bp
    from app.routes.leave import leave_bp
    from app.routes.notifications import notifications_bp
    from app.routes.profile import profile_bp
    from app.routes.work_reports import work_reports_bp

    app.register_blueprint(auth_bp, url_prefix="/api/auth")
    app.register_blueprint(attendance_bp, url_prefix="/api/attendance")
    app.register_blueprint(leave_bp, url_prefix="/api/leave")
    app.register_blueprint(notifications_bp, url_prefix="/api/notifications")
    app.register_blueprint(profile_bp, url_prefix="/api/profile")
    app.register_blueprint(work_reports_bp, url_prefix="/api/workreports")

    # Auto-create tables
    with app.app_context():
        db.create_all()

    return app
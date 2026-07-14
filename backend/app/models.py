from app import db
from werkzeug.security import generate_password_hash, check_password_hash
import pyotp


class User(db.Model):
    __tablename__ = "users"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    email = db.Column(db.String(120), unique=True, nullable=False)
    password_hash = db.Column(db.String(255), nullable=False)
    role = db.Column(db.String(20), default="employee")
    phone = db.Column(db.String(20))
    location = db.Column(db.String(100))
    designation = db.Column(db.String(100))
    department = db.Column(db.String(100))
    is_active = db.Column(db.Boolean, default=True)
    two_fa_enabled = db.Column(db.Boolean, default=False)
    two_fa_secret = db.Column(db.String(32))
    temp_otp = db.Column(db.String(10))
    created_at = db.Column(db.DateTime, server_default=db.func.now())
    profile_image = db.Column(db.LargeBinary(length=(2**32) - 1), nullable=True)

    # ── new fields ──────────────────────────────────────────────
    blood_group = db.Column(db.String(10), nullable=True)
    emergency_number = db.Column(db.String(20), nullable=True)

    aadhar_file = db.Column(db.LargeBinary(length=(2**32) - 1), nullable=True)
    aadhar_filename = db.Column(db.String(255), nullable=True)
    aadhar_mimetype = db.Column(db.String(100), nullable=True)

    pan_file = db.Column(db.LargeBinary(length=(2**32) - 1), nullable=True)
    pan_filename = db.Column(db.String(255), nullable=True)
    pan_mimetype = db.Column(db.String(100), nullable=True)
    # ────────────────────────────────────────────────────────────

    def set_password(self, password):
        self.password_hash = generate_password_hash(password)

    def check_password(self, password):
        return check_password_hash(self.password_hash, password)

    def get_totp_uri(self):
        return pyotp.totp.TOTP(self.two_fa_secret).provisioning_uri(
            name=self.email,
            issuer_name="StaffSystem"
        )

class Attendance(db.Model):
    __tablename__ = "attendance"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"))
    date = db.Column(db.Date, nullable=False)
    status = db.Column(db.Enum("present", "absent", "late", name="attendance_status"))
    marked_at = db.Column(db.DateTime)

    login_time = db.Column(db.DateTime, nullable=True)
    login_latitude = db.Column(db.Numeric(10, 7), nullable=True)
    login_longitude = db.Column(db.Numeric(10, 7), nullable=True)
    login_address = db.Column(db.String(255), nullable=True)

    logout_time = db.Column(db.DateTime, nullable=True)
    logout_latitude = db.Column(db.Numeric(10, 7), nullable=True)
    logout_longitude = db.Column(db.Numeric(10, 7), nullable=True)
    logout_address = db.Column(db.String(255), nullable=True)

    user = db.relationship("User", backref="attendance_records")  # optional but consistent with your other models


class LeaveRequest(db.Model):
    __tablename__ = "leave_requests"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    leave_type = db.Column(db.String(50), default="casual")
    from_date = db.Column(db.String(20), nullable=False)
    to_date = db.Column(db.String(20), nullable=False)
    reason = db.Column(db.Text)
    status = db.Column(db.String(20), default="pending")

    user = db.relationship("User", backref="leave_requests")


class Notification(db.Model):
    __tablename__ = "notifications"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    message = db.Column(db.Text, nullable=False)
    is_read = db.Column(db.Boolean, default=False)

    user = db.relationship("User", backref="notifications")


class WorkReport(db.Model):
    __tablename__ = "work_reports"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    report_type = db.Column(db.String(20), nullable=False)
    title = db.Column(db.String(200), nullable=False)
    period_label = db.Column(db.String(100), nullable=False)
    pdf_data = db.Column(db.LargeBinary(length=(2**32) - 1), nullable=False)
    pdf_filename = db.Column(db.String(255), nullable=False)
    submitted_at = db.Column(db.DateTime, server_default=db.func.now())

    user = db.relationship("User", backref="work_reports")
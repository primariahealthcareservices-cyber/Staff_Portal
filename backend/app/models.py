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

    # ✅ NEW
    account_number = db.Column(db.String(50), nullable=True)
    employee_id_no = db.Column(db.String(50), nullable=True)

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

    user = db.relationship("User", backref="attendance_records")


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
    related_type = db.Column(db.String(30), nullable=True)
    related_id = db.Column(db.Integer, nullable=True)
    created_at = db.Column(db.DateTime, server_default=db.func.now())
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
    pdf_mimetype = db.Column(db.String(100), nullable=True)
    submitted_at = db.Column(db.DateTime, server_default=db.func.now())

    user = db.relationship("User", backref="work_reports")


class Ticket(db.Model):
    __tablename__ = "tickets"

    id = db.Column(db.Integer, primary_key=True)
    ticket_number = db.Column(db.String(20), unique=True, nullable=False)

    # NOTE: this list must match DEPARTMENTS in routes/tickets.py AND the
    # actual MySQL ENUM on the `tickets.department` column. db.create_all()
    # does NOT alter existing tables, so run the ALTER TABLE shown in the
    # instructions after changing this list.
    department = db.Column(
        db.Enum(
            "PCM", "IT", "IT Sales", "CareDx", "MedTech", "HR", "Pharmacy",
            name="ticket_department",
        ),
        nullable=False,
    )
    raised_by_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    priority = db.Column(
        db.Enum("low", "medium", "high", "urgent", name="ticket_priority"),
        nullable=False,
        default="medium",
    )
    description = db.Column(db.Text, nullable=False)
    due_date = db.Column(db.Date, nullable=False)

    attachment_data = db.Column(db.LargeBinary(length=(2**32) - 1), nullable=True)
    attachment_filename = db.Column(db.String(255), nullable=True)
    attachment_mimetype = db.Column(db.String(100), nullable=True)

    status = db.Column(
        db.Enum(
            "open", "assigned", "in_progress", "waiting_for_user",
            "resolved", "closed", name="ticket_status"
        ),
        nullable=False,
        default="open",
    )

    created_at = db.Column(db.DateTime, server_default=db.func.now())
    updated_at = db.Column(db.DateTime, server_default=db.func.now(), onupdate=db.func.now())
    resolved_at = db.Column(db.DateTime, nullable=True)
    closed_at = db.Column(db.DateTime, nullable=True)

    raised_by = db.relationship("User", foreign_keys=[raised_by_id])

    assignees = db.relationship(
        "TicketAssignee", backref="ticket", cascade="all, delete-orphan",
        order_by="TicketAssignee.id"
    )

    comments = db.relationship(
        "TicketComment", backref="ticket", cascade="all, delete-orphan",
        order_by="TicketComment.created_at"
    )


class TicketAssignee(db.Model):
    __tablename__ = "ticket_assignees"

    id = db.Column(db.Integer, primary_key=True)
    ticket_id = db.Column(db.Integer, db.ForeignKey("tickets.id", ondelete="CASCADE"), nullable=False)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    assigned_at = db.Column(db.DateTime, server_default=db.func.now())

    user = db.relationship("User")

    __table_args__ = (
        db.UniqueConstraint("ticket_id", "user_id", name="uq_ticket_assignee"),
    )


class TicketComment(db.Model):
    __tablename__ = "ticket_comments"

    id = db.Column(db.Integer, primary_key=True)
    ticket_id = db.Column(db.Integer, db.ForeignKey("tickets.id", ondelete="CASCADE"), nullable=False)
    author_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    message = db.Column(db.Text, nullable=False)
    created_at = db.Column(db.DateTime, server_default=db.func.now())

    author = db.relationship("User")


class TicketStatusHistory(db.Model):
    __tablename__ = "ticket_status_history"

    id = db.Column(db.Integer, primary_key=True)
    ticket_id = db.Column(db.Integer, db.ForeignKey("tickets.id", ondelete="CASCADE"), nullable=False)
    changed_by = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    old_status = db.Column(
        db.Enum(
            "open", "assigned", "in_progress", "waiting_for_user",
            "resolved", "closed", name="ticket_status_hist_old"
        ),
        nullable=True,
    )
    new_status = db.Column(
        db.Enum(
            "open", "assigned", "in_progress", "waiting_for_user",
            "resolved", "closed", name="ticket_status_hist_new"
        ),
        nullable=False,
    )
    changed_at = db.Column(db.DateTime, server_default=db.func.now())


# =========================================================================
# TO-DO LIST MODELS  (shared with BillingPortal — same DB)
# =========================================================================
class TodoTask(db.Model):
    __tablename__ = "todo_tasks"

    id          = db.Column(db.Integer, primary_key=True)
    task_number = db.Column(db.String(30), unique=True, nullable=False)
    title       = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text)

    assigned_to_id      = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="SET NULL"), nullable=True,
    )
    assigned_to_name    = db.Column(db.String(150), nullable=True)
    assigned_department = db.Column(db.String(100), nullable=True)

    assigned_by_id    = db.Column(db.Integer, nullable=True)   # NO FK (CEO lives in billing_portal)
    assigned_by_name  = db.Column(db.String(150), nullable=True)
    assigned_by_email = db.Column(db.String(150), nullable=True)

    assigned_date = db.Column(db.Date, nullable=False)
    due_date      = db.Column(db.Date, nullable=False)

    priority = db.Column(
        db.Enum("low", "medium", "high", "urgent", name="todo_priority"),
        nullable=False, default="medium",
    )
    status = db.Column(
        db.Enum("pending", "in_progress", "completed", "cancelled", name="todo_status"),
        nullable=False, default="pending",
    )

    remarks = db.Column(db.Text)

    attachment_data     = db.Column(db.LargeBinary(length=(2**32) - 1), nullable=True)
    attachment_filename = db.Column(db.String(255), nullable=True)
    attachment_mimetype = db.Column(db.String(100), nullable=True)

    completed_at = db.Column(db.DateTime, nullable=True)
    created_at   = db.Column(db.DateTime, server_default=db.func.now())
    updated_at   = db.Column(db.DateTime, server_default=db.func.now(), onupdate=db.func.now())

    assigned_to = db.relationship("User", foreign_keys=[assigned_to_id])


class TodoTaskHistory(db.Model):
    __tablename__ = "todo_task_history"

    id              = db.Column(db.Integer, primary_key=True)
    task_id         = db.Column(
        db.Integer, db.ForeignKey("todo_tasks.id", ondelete="CASCADE"), nullable=False,
    )
    action          = db.Column(db.String(50), nullable=False)
    old_value       = db.Column(db.Text)
    new_value       = db.Column(db.Text)
    changed_by_id   = db.Column(db.Integer, nullable=True)     # NO FK
    changed_by_name = db.Column(db.String(150), nullable=True)
    note            = db.Column(db.Text)
    created_at      = db.Column(db.DateTime, server_default=db.func.now())

    task = db.relationship(
        "TodoTask", backref=db.backref("history", cascade="all, delete-orphan"),
    )
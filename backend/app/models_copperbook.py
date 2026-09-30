# app/models_copperbook.py
from app import db
from datetime import datetime


class CopperBookRequest(db.Model):
    __tablename__ = "copper_book_requests"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    request_number = db.Column(db.String(30), unique=True, nullable=False)
    remote_id = db.Column(db.Integer, nullable=True)          # id in FinanceHub
    department = db.Column(
        db.Enum("PCM", "IT", "CareDx", "MedTech", "HR", name="cb_department_enum"),
        nullable=False,
    )
    assignee_mode = db.Column(
        db.Enum("department", "employee", name="cb_assignee_mode_enum"),
        nullable=False, default="department",
    )
    raised_by_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    purpose = db.Column(db.String(255), nullable=False)
    description = db.Column(db.Text, nullable=False)
    remarks = db.Column(db.Text, nullable=True)
    status = db.Column(
        db.Enum("pending", "approved", "rejected", "forwarded_to_ceo", name="cb_status_enum"),
        nullable=False, default="pending",
    )
    finance_action_by = db.Column(db.String(150), nullable=True)
    finance_action_at = db.Column(db.DateTime, nullable=True)
    finance_remarks = db.Column(db.Text, nullable=True)
    ceo_action_by = db.Column(db.String(150), nullable=True)
    ceo_action_at = db.Column(db.DateTime, nullable=True)
    ceo_remarks = db.Column(db.Text, nullable=True)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    raised_by = db.relationship("User", foreign_keys=[raised_by_id])
    assignees = db.relationship(
        "CopperBookAssignee", backref="request", cascade="all, delete-orphan"
    )
    attachments = db.relationship(
        "CopperBookAttachment", backref="request", cascade="all, delete-orphan"
    )


class CopperBookAssignee(db.Model):
    __tablename__ = "copper_book_assignees"
    __table_args__ = (db.UniqueConstraint("request_id", "user_id", name="uq_cb_assignee"),)

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    request_id = db.Column(
        db.Integer, db.ForeignKey("copper_book_requests.id", ondelete="CASCADE"), nullable=False
    )
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)

    user = db.relationship("User")


class CopperBookAttachment(db.Model):
    __tablename__ = "copper_book_attachments"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    request_id = db.Column(
        db.Integer, db.ForeignKey("copper_book_requests.id", ondelete="CASCADE"), nullable=False
    )
    file_data = db.Column(db.LargeBinary, nullable=False)
    filename = db.Column(db.String(255))
    mimetype = db.Column(db.String(100))
    uploaded_at = db.Column(db.DateTime, default=datetime.utcnow)
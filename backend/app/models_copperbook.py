# app/models_copperbook.py
from app import db
from datetime import datetime


class CopperBookRequest(db.Model):
    __tablename__ = "copper_book_requests"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    request_number = db.Column(db.String(30), unique=True, nullable=False)
    remote_id = db.Column(db.Integer, nullable=True)
    department = db.Column(db.String(50), nullable=False)
    category = db.Column(db.String(80), nullable=True)
    assignee_mode = db.Column(db.String(20), nullable=False, default="department")
    raised_by_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    purpose = db.Column(db.String(255), nullable=False)
    description = db.Column(db.Text, nullable=False)
    remarks = db.Column(db.Text, nullable=True)
    status = db.Column(db.String(30), nullable=False, default="pending")
    is_payroll = db.Column(db.Boolean, default=False)
    amount = db.Column(db.Numeric(14, 2), nullable=True)
    reference_date = db.Column(db.Date, nullable=True)

    finance_action_by = db.Column(db.String(150), nullable=True)
    finance_action_at = db.Column(db.DateTime, nullable=True)
    finance_remarks = db.Column(db.Text, nullable=True)
    ceo_action_by = db.Column(db.String(150), nullable=True)
    ceo_action_at = db.Column(db.DateTime, nullable=True)
    ceo_remarks = db.Column(db.Text, nullable=True)

    is_deleted = db.Column(db.Boolean, default=False, nullable=False, index=True)
    deleted_at = db.Column(db.DateTime, nullable=True)
    deleted_by = db.Column(db.String(150), nullable=True)
    deletion_remarks = db.Column(db.Text, nullable=True)

    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    raised_by = db.relationship("User", foreign_keys=[raised_by_id])
    assignees = db.relationship("CopperBookAssignee", backref="request", cascade="all, delete-orphan")
    attachments = db.relationship("CopperBookAttachment", backref="request", cascade="all, delete-orphan")
    employee_entries = db.relationship("CopperBookEmployeeEntry", backref="request", cascade="all, delete-orphan")


class CopperBookAssignee(db.Model):
    __tablename__ = "copper_book_assignees"
    __table_args__ = (db.UniqueConstraint("request_id", "user_id", name="uq_cb_assignee"),)
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    request_id = db.Column(db.Integer, db.ForeignKey("copper_book_requests.id", ondelete="CASCADE"), nullable=False)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    user = db.relationship("User")


class CopperBookAttachment(db.Model):
    __tablename__ = "copper_book_attachments"
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    request_id = db.Column(db.Integer, db.ForeignKey("copper_book_requests.id", ondelete="CASCADE"), nullable=False)
    file_data = db.Column(db.LargeBinary, nullable=False)
    filename = db.Column(db.String(255))
    mimetype = db.Column(db.String(100))
    uploaded_at = db.Column(db.DateTime, default=datetime.utcnow)


class CopperBookEmployeeEntry(db.Model):
    __tablename__ = "copper_book_employee_entries"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    request_id = db.Column(db.Integer, db.ForeignKey("copper_book_requests.id", ondelete="CASCADE"), nullable=False)
    employee_id = db.Column(db.Integer, nullable=True)
    employee_name = db.Column(db.String(150), nullable=False)
    employee_department = db.Column(db.String(100), nullable=True)
    monthly_salary = db.Column(db.Numeric(14, 2), nullable=False, default=0)
    td_da = db.Column(db.Numeric(14, 2), nullable=False, default=0)
    total_amount = db.Column(db.Numeric(14, 2), nullable=False, default=0)
    status = db.Column(db.String(20), nullable=False, default="pending")
    remarks = db.Column(db.Text, nullable=True)
    action_by = db.Column(db.String(150), nullable=True)
    action_at = db.Column(db.DateTime, nullable=True)
    attachment_data = db.Column(db.LargeBinary, nullable=True)
    attachment_filename = db.Column(db.String(255), nullable=True)
    attachment_original_name = db.Column(db.String(255), nullable=True)
    attachment_mimetype = db.Column(db.String(100), nullable=True)


# Monthly Available Cash
class CopperBookMonthlyCash(db.Model):
    __tablename__ = "copper_book_monthly_cash"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    month = db.Column(db.String(7), unique=True, nullable=False, index=True)  # 'YYYY-MM'
    available_cash = db.Column(db.Numeric(14, 2), nullable=False, default=0)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


# Personal Amount entries (LEDGER)
class CopperBookPersonalAmount(db.Model):
    __tablename__ = "copper_book_personal_amounts"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    employee_name = db.Column(db.String(150), nullable=False, index=True)
    # "amount" = the NEW amount added in this entry (debit)
    amount = db.Column(db.Numeric(14, 2), nullable=False, default=0)
    # ledger fields
    total_amount = db.Column(db.Numeric(14, 2), nullable=True)   # outstanding + new amount
    paid = db.Column(db.Numeric(14, 2), nullable=False, default=0, server_default="0")
    payment_type = db.Column(db.String(50), nullable=True)
    entry_date = db.Column(db.Date, nullable=False, index=True)
    department = db.Column(db.String(50), nullable=False)
    remarks = db.Column(db.Text, nullable=True)
    created_by_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=True)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
# app/config.py
import os
from dotenv import load_dotenv

BASE_DIR = os.path.abspath(os.path.dirname(__file__))
load_dotenv(os.path.join(BASE_DIR, "..", ".env"))


class Config:
    # ── Flask core ─────────────────────────────────────────────
    SECRET_KEY = os.getenv("SECRET_KEY", "dev-secret-change-me")
    JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY", "dev-jwt-change-me")
    JWT_ACCESS_TOKEN_EXPIRES = False

    # ── Database ───────────────────────────────────────────────
    SQLALCHEMY_DATABASE_URI = os.getenv(
        "DATABASE_URL",
        "mysql+pymysql://root:root@localhost/staff_management",
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False

    # ── Mail ───────────────────────────────────────────────────
    MAIL_SERVER = os.getenv("MAIL_SERVER", "smtp.gmail.com")
    MAIL_PORT = int(os.getenv("MAIL_PORT", "587"))
    MAIL_USE_TLS = True
    MAIL_USERNAME = os.getenv("MAIL_USERNAME")
    MAIL_PASSWORD = os.getenv("MAIL_PASSWORD")
    MAIL_DEFAULT_SENDER = os.getenv("MAIL_USERNAME")

    # ── Cross-portal (CopperBook) ──────────────────────────────
    FINANCEHUB_BASE_URL = os.getenv("FINANCEHUB_BASE_URL", "http://localhost:5001")
    FINANCEHUB_SERVICE_TOKEN = os.getenv("FINANCEHUB_SERVICE_TOKEN", "")
    COPPERBOOK_CALLBACK_TOKEN = os.getenv("COPPERBOOK_CALLBACK_TOKEN", "")
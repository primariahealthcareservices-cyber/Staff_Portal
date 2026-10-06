# app/email_templates.py
"""
Shared HTML email builder for StaffPortal.
Every transactional email goes through this so all messages share
the Primaria HealthCare Services branding.
"""
import os
from datetime import datetime
from flask import current_app

BRAND_NAME = "Primaria HealthCare Services"
BRAND_TAGLINE = "Unified Staff Portal"
LOGO_CID = "primaria_logo"
LOGO_FILENAME = "primaria.png"


def _logo_path() -> str:
    return os.path.join(current_app.root_path, "static", LOGO_FILENAME)


def render_branded_email(
    heading: str,
    intro: str,
    details: dict | None = None,
    message: str | None = None,
    closing: str | None = None,
) -> str:
    rows_html = ""
    if details:
        for k, v in details.items():
            rows_html += (
                f'<tr>'
                f'<td style="padding:9px 14px;border-bottom:1px solid #eef2f7;'
                f'color:#64748b;font-size:13px;width:38%;">{k}</td>'
                f'<td style="padding:9px 14px;border-bottom:1px solid #eef2f7;'
                f'color:#0f172a;font-size:13px;font-weight:600;">{v}</td>'
                f'</tr>'
            )

    details_block = (
        f'<table role="presentation" cellspacing="0" cellpadding="0" '
        f'style="width:100%;border:1px solid #e2e8f0;border-radius:10px;'
        f'overflow:hidden;margin-top:18px;">{rows_html}</table>'
    ) if rows_html else ""

    message_block = (
        f'<p style="margin:18px 0 0;color:#334155;font-size:14px;line-height:1.65;">{message}</p>'
    ) if message else ""

    closing_block = (
        f'<p style="margin:22px 0 0;color:#64748b;font-size:13px;line-height:1.6;">{closing}</p>'
    ) if closing else ""

    return f"""<!DOCTYPE html>
<html>
  <body style="margin:0;padding:0;background:#f5f7fb;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" cellspacing="0" cellpadding="0"
           style="width:100%;background:#f5f7fb;padding:24px 0;">
      <tr><td align="center">
        <table role="presentation" cellspacing="0" cellpadding="0"
               style="max-width:580px;width:100%;background:#ffffff;border-radius:14px;
                      box-shadow:0 4px 18px rgba(15,23,42,0.06);overflow:hidden;">

          <tr>
            <td style="padding:22px 26px;background:linear-gradient(135deg,#0ea5e9 0%,#2563eb 100%);">
              <table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;">
                <tr>
                  <td style="vertical-align:middle;width:60px;">
                    <img src="cid:{LOGO_CID}" alt="Primaria"
                         style="height:42px;width:auto;display:block;background:#fff;
                                padding:4px;border-radius:8px;" />
                  </td>
                  <td style="padding-left:14px;vertical-align:middle;">
                    <div style="color:#ffffff;font-size:17px;font-weight:700;line-height:1.2;">
                      {BRAND_NAME}
                    </div>
                    <div style="color:#dbeafe;font-size:12px;margin-top:2px;">
                      {BRAND_TAGLINE}
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:28px 26px 10px;">
              <h2 style="margin:0;color:#0f172a;font-size:20px;font-weight:700;line-height:1.3;">
                {heading}
              </h2>
              <p style="margin:12px 0 0;color:#475569;font-size:14px;line-height:1.6;">
                {intro}
              </p>
              {details_block}
              {message_block}
              {closing_block}
            </td>
          </tr>

          <tr>
            <td style="padding:22px 26px;border-top:1px solid #e2e8f0;background:#f8fafc;">
              <p style="margin:0;color:#64748b;font-size:12px;line-height:1.55;">
                This is an automated message from {BRAND_NAME}.<br/>
                Please do not reply directly to this email.
              </p>
              <p style="margin:8px 0 0;color:#94a3b8;font-size:11px;">
                &copy; {datetime.now().year} {BRAND_NAME}
              </p>
            </td>
          </tr>

        </table>
      </td></tr>
    </table>
  </body>
</html>"""


def send_branded_email(
    recipient: str,
    subject: str,
    heading: str,
    intro: str,
    details: dict | None = None,
    message: str | None = None,
    closing: str | None = None,
) -> bool:
    """Send a branded HTML email with the logo inlined via CID. Never raises."""
    from app import mail
    from flask_mail import Message

    try:
        html = render_branded_email(
            heading=heading, intro=intro,
            details=details, message=message, closing=closing,
        )

        plain = f"{heading}\n\n{intro}\n\n"
        if details:
            for k, v in details.items():
                plain += f"{k}: {v}\n"
        if message:
            plain += f"\n{message}\n"
        if closing:
            plain += f"\n{closing}\n"
        plain += f"\n— {BRAND_NAME}"

        msg = Message(subject=subject, recipients=[recipient])
        msg.body = plain
        msg.html = html

        try:
            with open(_logo_path(), "rb") as f:
                msg.attach(
                    LOGO_FILENAME, "image/png", f.read(),
                    headers={"Content-ID": f"<{LOGO_CID}>"},
                )
        except Exception as e:
            print(f"[email] logo attach failed: {e}")

        mail.send(msg)
        print(f"[email] Sent branded '{subject}' to {recipient}")
        return True
    except Exception as e:
        print(f"[email] FAILED to {recipient}: {e}")
        return False
import sys, getpass, pymysql
from datetime import datetime

COMMIT = "--commit" in sys.argv
S, B = "staff_management", "billing_portal"

db = pymysql.connect(host="localhost", port=3306, user="root",
                     password=getpass.getpass("MySQL password: "),
                     charset="utf8mb4", autocommit=False,
                     max_allowed_packet=64 * 1024 * 1024,
                     cursorclass=pymysql.cursors.DictCursor)
cur = db.cursor()

def q(sql, args=None):
    cur.execute(sql, args)
    return cur.fetchall()

def insert(table, data):
    cols = {r["Field"] for r in q(f"SHOW COLUMNS FROM {B}.{table}")}
    d = {k: v for k, v in data.items() if k in cols and k != "id"}
    cur.execute(f"INSERT INTO {B}.{table} ({','.join(d)}) "
                f"VALUES ({','.join(['%s'] * len(d))})", list(d.values()))
    return cur.lastrowid

# A preview relies on rollback, which needs InnoDB tables
bad = q("SELECT table_schema, table_name FROM information_schema.tables "
        "WHERE table_schema IN (%s,%s) AND table_name LIKE 'copper%%' "
        "AND engine <> 'InnoDB'", (S, B))
if bad:
    sys.exit(f"Stopped, non-InnoDB tables: {bad}")

try:
    users = {u["id"]: u for u in q(f"SELECT id, name, email FROM {S}.users")}
    added = skipped = 0

    for r in q(f"SELECT * FROM {S}.copper_book_requests ORDER BY id"):
        if r.get("is_deleted"):
            continue
        if q(f"SELECT id FROM {B}.copper_book_requests WHERE request_number=%s",
             (r["request_number"],)):
            skipped += 1
            continue

        u = users.get(r["raised_by_id"], {})
        ceo = r["status"] == "forwarded_to_ceo" or r.get("ceo_action_by")
        new_id = insert("copper_book_requests", {
            **r,
            "remote_id": r["id"],
            "raised_by_name": u.get("name"),
            "raised_by_email": u.get("email"),
            "assigned_to_role": "ceo" if ceo else "finance",
            "updated_at": r["created_at"],
        })

        for table in ("copper_book_employee_entries", "copper_book_attachments"):
            for row in q(f"SELECT * FROM {S}.{table} WHERE request_id=%s ORDER BY id", (r["id"],)):
                insert(table, {"uploaded_at": r["created_at"], **row, "request_id": new_id})

        for a in q(f"SELECT user_id FROM {S}.copper_book_assignees WHERE request_id=%s", (r["id"],)):
            if a["user_id"] in users:
                insert("copper_book_assignees",
                       {"request_id": new_id, "employee_name": users[a["user_id"]]["name"]})

        cur.execute(f"UPDATE {S}.copper_book_requests SET remote_id=%s WHERE id=%s",
                    (new_id, r["id"]))
        added += 1

    now = datetime.utcnow()
    for c in q(f"SELECT * FROM {S}.copper_book_monthly_cash"):
        if not q(f"SELECT id FROM {B}.copper_book_monthly_cash WHERE month=%s", (c["month"],)):
            insert("copper_book_monthly_cash", {**c, "updated_at": now})

    for p in q(f"SELECT * FROM {S}.copper_book_personal_amounts"):
        note = (p.get("remarks") or "").strip()
        tag = (p.get("payment_type") or "").strip()
        paid_note = f"{tag} payment" if tag else "Payment"
        if note:
            paid_note += f" — {note}"
        for kind, amount, text in (("given", p["amount"], note or None),
                                   ("paid", p["paid"], paid_note[:500])):
            key = f"{p['id']}-{kind}"
            if not amount or q(f"SELECT id FROM {B}.copper_book_personal_txns WHERE remote_key=%s", (key,)):
                continue
            insert("copper_book_personal_txns", {
                "remote_key": key, "employee_name": p["employee_name"],
                "employee_department": p["department"], "txn_type": kind,
                "amount": amount, "txn_date": p["entry_date"], "note": text,
                "created_at": p.get("created_at") or now, "updated_at": now})

    print(f"Requests added: {added}, skipped: {skipped}")
    for row in q(f"SELECT status, is_payroll, COUNT(*) n, SUM(amount) total "
                 f"FROM {B}.copper_book_requests GROUP BY status, is_payroll"):
        print(row)
    print("Employee entries:")
    for row in q(f"SELECT status, COUNT(*) n, SUM(total_amount) total "
                 f"FROM {B}.copper_book_employee_entries GROUP BY status"):
        print(row)

    if COMMIT:
        db.commit()
        print("SAVED")
    else:
        db.rollback()
        print("PREVIEW ONLY, nothing saved")
except Exception:
    db.rollback()
    raise
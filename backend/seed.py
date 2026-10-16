"""
backend/seed.py

Seeds the staff_management database with 28 users spanning every role
and department, so the ticket-routing, leave, and attendance features
all have realistic data to exercise.

Run from the backend/ folder (same level as run.py):

    python seed.py

Safe to re-run:
  - New emails are inserted.
  - Existing emails are skipped.
  - Department changes for EXISTING users are applied (e.g. IT → IT Development / IT Sales).
"""

from app import create_app, db
from app.models import User

SHARED_PASSWORD = "Passw0rd!123"   # same password for every seeded user

# (name, email, role, department, designation, phone, location)
USERS = [
    # ── Admins ──────────────────────────────────────────────────────
    ("Ravi Kumar",        "admin1@primaria.com",   "admin",    None,      "System Administrator", "+91 9000000001", "Hyderabad"),
    ("Sunita Rao",         "admin2@primaria.com",   "admin",    None,      "IT Administrator",      "+91 9000000002", "Hyderabad"),

    # ── PCM department ──────────────────────────────────────────────
    ("Ananya Sharma",      "ananya.sharma@primaria.com",  "manager",  "PCM",     "Growth Manager",      "+91 9000000003", "Bengaluru"),
    ("Kiran Patel",        "kiran.patel@primaria.com",    "employee", "PCM",     "PCM Associate",       "+91 9000000004", "Bengaluru"),
    ("Meera Nair",         "meera.nair@primaria.com",     "employee", "PCM",     "PCM Associate",       "+91 9000000005", "Bengaluru"),
    ("Arjun Reddy",        "arjun.reddy@primaria.com",    "employee", "PCM",     "PCM Analyst",         "+91 9000000006", "Vijayawada"),
    ("Divya Menon",        "divya.menon@primaria.com",    "employee", "PCM",     "PCM Analyst",         "+91 9000000007", "Vijayawada"),
    ("Rohit Verma",        "rohit.verma@primaria.com",    "employee", "PCM",     "Senior PCM Associate", "+91 9000000008", "Bengaluru"),

    # ── IT department ───────────────────────────────────────────────
    # Manager (split not specified — kept on IT; move if you prefer one side)
    ("Priya Iyer",         "priya.iyer@primaria.com",     "manager",  "IT",               "Growth Manager",      "+91 9000000009", "Hyderabad"),

    # IT Development
    ("Vikram Singh",       "vikram.singh@primaria.com",   "employee", "IT Development",   "Software Engineer",   "+91 9000000010", "Hyderabad"),
    ("Neha Gupta",         "neha.gupta@primaria.com",     "employee", "IT Development",   "Software Engineer",   "+91 9000000011", "Hyderabad"),
    ("Sandeep Joshi",      "sandeep.joshi@primaria.com",  "employee", "IT Development",   "QA Engineer",         "+91 9000000012", "Pune"),

    # IT Sales
    ("Anjali Desai",       "anjali.desai@primaria.com",   "employee", "IT Sales",         "DevOps Engineer",     "+91 9000000013", "Pune"),
    ("Karthik Subramanian","karthik.s@primaria.com",      "employee", "IT Sales",         "Support Engineer",    "+91 9000000014", "Hyderabad"),

    # ── CareDx department ───────────────────────────────────────────
    ("Lakshmi Pillai",     "lakshmi.pillai@primaria.com", "manager",  "CareDx",  "Growth Manager",      "+91 9000000015", "Chennai"),
    ("Manoj Tiwari",       "manoj.tiwari@primaria.com",   "employee", "CareDx",  "Clinical Coordinator","+91 9000000016", "Chennai"),
    ("Swathi Reddy",       "swathi.reddy@primaria.com",   "employee", "CareDx",  "Clinical Coordinator","+91 9000000017", "Chennai"),
    ("Deepak Bhatt",       "deepak.bhatt@primaria.com",   "employee", "CareDx",  "Care Associate",      "+91 9000000018", "Mumbai"),
    ("Pooja Malhotra",     "pooja.malhotra@primaria.com", "employee", "CareDx",  "Care Associate",      "+91 9000000019", "Mumbai"),
    ("Suresh Pillai",      "suresh.pillai@primaria.com",  "employee", "CareDx",  "Senior Care Associate","+91 9000000020", "Chennai"),

    # ── MedTech department ──────────────────────────────────────────
    ("Nisha Kapoor",       "nisha.kapoor@primaria.com",   "manager",  "MedTech", "Growth Manager",      "+91 9000000021", "Pune"),
    ("Aditya Chowdhury",   "aditya.c@primaria.com",       "employee", "MedTech", "Field Engineer",      "+91 9000000022", "Kolkata"),
    ("Ritu Agarwal",       "ritu.agarwal@primaria.com",   "employee", "MedTech", "Field Engineer",      "+91 9000000023", "Kolkata"),
    ("Harish Kumar",       "harish.kumar@primaria.com",   "employee", "MedTech", "Product Specialist",  "+91 9000000024", "Mumbai"),
    ("Snehal Kulkarni",    "snehal.kulkarni@primaria.com","employee", "MedTech", "Product Specialist",  "+91 9000000025", "Mumbai"),
    ("Farhan Ahmed",       "farhan.ahmed@primaria.com",   "employee", "MedTech", "Senior Field Engineer","+91 9000000026", "Kolkata"),

    # ── Extra floaters (unassigned dept, general staff) ─────────────
    ("Geeta Krishnan",     "geeta.krishnan@primaria.com", "employee", "PCM",     "PCM Intern",          "+91 9000000027", "Bengaluru"),
    # IT Intern — kept on "IT"; move if you prefer one side
    ("Yusuf Khan",         "yusuf.khan@primaria.com",     "employee", "IT",      "IT Intern",           "+91 9000000028", "Hyderabad"),
]

# Map: email → department. Used to re-assign the department on existing
# users so a re-run actually fixes historical rows (instead of skipping them).
EXPECTED_DEPARTMENT = {email: dept for (_, email, _, dept, *_rest) in USERS}


def run():
    app = create_app()
    with app.app_context():
        created, skipped, updated = 0, 0, 0

        for name, email, role, department, designation, phone, location in USERS:
            existing = User.query.filter_by(email=email).first()

            if existing:
                # If the department changed since the last seed, apply the
                # new value so historical rows match the intended split.
                if (existing.department or None) != (department or None):
                    existing.department = department
                    updated += 1
                    print(f"  ↻ {email}: department → {department or '—'}")
                else:
                    skipped += 1
                continue

            user = User(
                name=name,
                email=email,
                role=role,
                department=department,
                designation=designation,
                phone=phone,
                location=location,
                is_active=True,
            )
            user.set_password(SHARED_PASSWORD)
            db.session.add(user)
            created += 1

        db.session.commit()
        print(
            f"Seed complete. Created {created} user(s), "
            f"updated {updated} existing user(s), skipped {skipped} unchanged."
        )
        print(f"Shared password for all seeded users: {SHARED_PASSWORD}")


if __name__ == "__main__":
    run()
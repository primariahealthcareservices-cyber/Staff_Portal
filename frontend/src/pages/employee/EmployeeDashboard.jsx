import { useState, useEffect, useContext, useRef } from "react";
import { AuthContext } from "../../context/AuthContext";
import MyAttendance from "./MyAttendance";
import WorkReport from "./WorkReport";
import TicketManagement from "../shared/TicketManagement";
import "./EmployeeDashboard.css";

const API = "http://localhost:5000/api";
const LOGO_SRC = "/primaria.png";

// ─── helpers ────────────────────────────────────────────────────────────────
function authHeaders() {
  const token = localStorage.getItem("token");
  return { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
}

function authHeadersNoContentType() {
  const token = localStorage.getItem("token");
  return { Authorization: `Bearer ${token}` };
}

function getLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Geolocation is not supported by your browser."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        }),
      (err) => {
        let message = "Unable to fetch your location.";
        if (err.code === err.PERMISSION_DENIED) {
          message = "Location permission denied. Please enable location access to mark attendance.";
        } else if (err.code === err.TIMEOUT) {
          message = "Location request timed out. Please try again.";
        }
        reject(new Error(message));
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  });
}

function formatHoursMinutes(hoursDecimal) {
  if (hoursDecimal === null || hoursDecimal === undefined || isNaN(hoursDecimal)) return "—";
  const totalMinutes = Math.round(hoursDecimal * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}h ${m}m`;
}

function formatTime12(timeStr) {
  if (!timeStr) return "—";
  const [h, m] = timeStr.split(":").map(Number);
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${period}`;
}

function shortAddress(addr) {
  if (!addr) return "—";
  const parts = addr.split(",").map((p) => p.trim());
  return parts.slice(0, 2).join(", ");
}

const STATUS_STYLE = {
  present: { bg: "#e8f5e9", color: "#2e7d32", label: "Present" },
  late: { bg: "#fff3e0", color: "#e67e22", label: "Late" },
  absent: { bg: "#fdecea", color: "#e74c3c", label: "Absent" },
};

// ─── Sidebar ────────────────────────────────────────────────────────────────
function Sidebar({ active, setActive, unreadCount, onLogout, open, onClose }) {
  const links = [
    { key: "dashboard",     label: "Dashboard",      icon: "🏠" },
    { key: "attendance",    label: "My Attendance",  icon: "📅" },
    { key: "leave",         label: "Leave Request",  icon: "📝" },
    { key: "workreports",   label: "Work Reports",   icon: "📊" },
    { key: "tickets",       label: "Tickets",        icon: "🎫" },
    { key: "profile",       label: "Profile",        icon: "👤" },
    {
      key: "notifications",
      label: `Notifications${unreadCount > 0 ? ` (${unreadCount})` : ""}`,
      icon: "🔔",
    },
  ];

  function handleNavClick(key) {
    setActive(key);
    onClose();
  }

  return (
    <div className={`sidebar${open ? " sidebar--open" : ""}`}>
      <div className="sidebar-brand">
        <img src={LOGO_SRC} alt="Primaria logo" className="sidebar-logo" />
        <div className="sidebar-brand-text">
          <span className="sidebar-title">Primaria</span>
          <span className="sidebar-subtitle">Staff Portal</span>
        </div>
        <button className="sidebar-close-btn" onClick={onClose} aria-label="Close menu">✕</button>
      </div>
      <nav>
        {links.map((l) => (
          <div
            key={l.key}
            className={`nav-link${active === l.key ? " nav-link--active" : ""}`}
            onClick={() => handleNavClick(l.key)}
          >
            <span className="nav-icon">{l.icon}</span>
            {l.label}
          </div>
        ))}
      </nav>
      <div className="nav-link nav-link--logout" onClick={onLogout}>
        <span className="nav-icon">🚪</span>Logout
      </div>
    </div>
  );
}

// ─── Dashboard Tab ──────────────────────────────────────────────────────────
function DashboardTab({ user }) {
  const [today, setToday] = useState(null);   // { marked, checked_in, checked_out, record }
  const [recent, setRecent] = useState([]);   // last N attendance records (used for stats + table)
  const [loading, setLoading] = useState(true);
  const [checkinBusy, setCheckinBusy] = useState(false);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [msg, setMsg] = useState({ text: "", ok: true });
  const [clock, setClock] = useState(new Date());

  function loadAll() {
    Promise.all([
      fetch(`${API}/attendance/today-status`, { headers: authHeaders() }).then((r) => r.json()),
      fetch(`${API}/attendance/my?limit=30`, { headers: authHeaders() }).then((r) => r.json()),
    ]).then(([statusData, myData]) => {
      setToday(statusData);
      setRecent(myData.attendance || []);
      setLoading(false);
    });
  }

  useEffect(() => { loadAll(); }, []);

  // live header clock — also drives the "hours so far" counter while checked in
  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  function handleCheckIn() {
    setMsg({ text: "", ok: true });
    setCheckinBusy(true);
    getLocation()
      .then((coords) =>
        fetch(`${API}/attendance/mark-login`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(coords),
        }).then((r) => r.json())
      )
      .then((d) => {
        setCheckinBusy(false);
        if (d.error) {
          setMsg({ text: d.error, ok: false });
        } else {
          setMsg({ text: "Checked in successfully!", ok: true });
          loadAll();
        }
      })
      .catch((err) => {
        setCheckinBusy(false);
        setMsg({ text: err.message, ok: false });
      });
  }

  function handleCheckOut() {
    setMsg({ text: "", ok: true });
    setCheckoutBusy(true);
    getLocation()
      .then((coords) =>
        fetch(`${API}/attendance/mark-logout`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(coords),
        }).then((r) => r.json())
      )
      .then((d) => {
        setCheckoutBusy(false);
        if (d.error) {
          setMsg({ text: d.error, ok: false });
        } else {
          setMsg({ text: "Checked out successfully!", ok: true });
          loadAll();
        }
      })
      .catch((err) => {
        setCheckoutBusy(false);
        setMsg({ text: err.message, ok: false });
      });
  }

  const record = today?.record;
  const checkedIn = !!today?.checked_in;
  const checkedOut = !!today?.checked_out;

  // live elapsed hours while checked in but not yet checked out
  let liveHours = record?.working_hours ?? null;
  if (checkedIn && !checkedOut && record?.login_time) {
    const [h, m, s] = record.login_time.split(":").map(Number);
    const loginDate = new Date();
    loginDate.setHours(h, m, s, 0);
    liveHours = (clock - loginDate) / 1000 / 3600;
    if (liveHours < 0) liveHours = 0;
  }

  // month stats derived from the recent-records list
  const thisMonth = clock.getMonth();
  const thisYear = clock.getFullYear();
  const monthRecords = recent.filter((r) => {
    const d = new Date(r.date);
    return d.getMonth() === thisMonth && d.getFullYear() === thisYear;
  });
  const presentDays = monthRecords.filter((r) => r.status === "present").length;
  const lateDays = monthRecords.filter((r) => r.status === "late").length;
  const totalHoursMonth = monthRecords.reduce((sum, r) => sum + (r.working_hours || 0), 0);

  const last5 = recent.slice(0, 5);

  if (loading) {
    return (
      <div className="attendance-loading">
        <div className="spinner" />
        <p>Loading dashboard…</p>
      </div>
    );
  }

  return (
    <div>
      {/* ── Header ─────────────────────────────────────────────── */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-end",
          flexWrap: "wrap",
          gap: 8,
          marginBottom: 24,
        }}
      >
        <div>
          <h2 className="page-title" style={{ marginBottom: 4 }}>
            {clock.getHours() < 12 ? "Good morning" : clock.getHours() < 17 ? "Good afternoon" : "Good evening"},{" "}
            {user?.name?.split(" ")[0]} 👋
          </h2>
          <p style={{ margin: 0, color: "#667085" }}>
            {clock.toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" })}
          </p>
        </div>
        <div style={{ fontSize: 22, fontWeight: 700, color: "#172033", fontVariantNumeric: "tabular-nums" }}>
          {clock.toLocaleTimeString()}
        </div>
      </div>

      {/* ── Check-in / Check-out card ──────────────────────────── */}
      <div
        className="card"
        style={{ background: "linear-gradient(135deg, #f8faff 0%, #eef2fb 100%)", border: "1px solid #e3e8f5" }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16 }}>
          <div>
            <h3 style={{ margin: 0 }}>Today's Attendance</h3>
            {record?.status && (
              <span
                className="badge"
                style={{
                  background: STATUS_STYLE[record.status]?.bg,
                  color: STATUS_STYLE[record.status]?.color,
                  marginTop: 8,
                  display: "inline-block",
                }}
              >
                {STATUS_STYLE[record.status]?.label}
              </span>
            )}
            {!record && <p style={{ color: "#888", marginTop: 6, marginBottom: 0 }}>You haven't checked in yet today.</p>}
          </div>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button
              className="btn-primary"
              onClick={handleCheckIn}
              disabled={checkinBusy || checkedIn}
              style={checkedIn ? { opacity: 0.5, cursor: "not-allowed" } : {}}
            >
              {checkinBusy ? "Locating…" : checkedIn ? "✓ Checked In" : "📍 Check In"}
            </button>
            <button
              className="btn-secondary"
              onClick={handleCheckOut}
              disabled={checkoutBusy || !checkedIn || checkedOut}
              style={!checkedIn || checkedOut ? { opacity: 0.5, cursor: "not-allowed" } : {}}
            >
              {checkoutBusy ? "Locating…" : checkedOut ? "✓ Checked Out" : "🚪 Check Out"}
            </button>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 16, marginTop: 20 }}>
          <div style={{ padding: 14, background: "#fff", borderRadius: 8, border: "1px solid #eee" }}>
            <div style={{ fontSize: 12, color: "#888", marginBottom: 4 }}>CHECK-IN</div>
            <div style={{ fontWeight: 700, fontSize: 18 }}>{formatTime12(record?.login_time)}</div>
            <div style={{ fontSize: 12, color: "#888", marginTop: 4 }}>📍 {shortAddress(record?.login_address)}</div>
          </div>
          <div style={{ padding: 14, background: "#fff", borderRadius: 8, border: "1px solid #eee" }}>
            <div style={{ fontSize: 12, color: "#888", marginBottom: 4 }}>CHECK-OUT</div>
            <div style={{ fontWeight: 700, fontSize: 18 }}>{formatTime12(record?.logout_time)}</div>
            <div style={{ fontSize: 12, color: "#888", marginTop: 4 }}>📍 {shortAddress(record?.logout_address)}</div>
          </div>
          <div style={{ padding: 14, background: "#fff", borderRadius: 8, border: "1px solid #eee" }}>
            <div style={{ fontSize: 12, color: "#888", marginBottom: 4 }}>
              {checkedIn && !checkedOut ? "HOURS SO FAR (LIVE)" : "WORKING HOURS"}
            </div>
            <div style={{ fontWeight: 700, fontSize: 18, color: "#3454d1" }}>{formatHoursMinutes(liveHours)}</div>
          </div>
        </div>

        {msg.text && <p style={{ marginTop: 14, color: msg.ok ? "#2e7d32" : "#e74c3c" }}>{msg.text}</p>}
      </div>

      {/* ── Month stats ────────────────────────────────────────── */}
      <div className="stat-grid" style={{ marginTop: 4 }}>
        <div className="stat-card">
          <div className="stat-num stat-num--green">{presentDays}</div>
          <div className="stat-label">Present Days</div>
        </div>
        <div className="stat-card">
          <div className="stat-num" style={{ color: "#d97706" }}>{lateDays}</div>
          <div className="stat-label">Late Days</div>
        </div>
        <div className="stat-card">
          <div className="stat-num stat-num--blue">{formatHoursMinutes(totalHoursMonth)}</div>
          <div className="stat-label">Hours This Month</div>
        </div>
        <div className="stat-card">
          <div className="stat-num stat-num--purple" style={{ textTransform: "capitalize" }}>{user?.role}</div>
          <div className="stat-label">Role</div>
        </div>
      </div>

      {/* ── Recent attendance ──────────────────────────────────── */}
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Recent Attendance</h3>
        {last5.length === 0 ? (
          <p style={{ color: "#888" }}>No attendance records yet.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="data-th">Date</th>
                  <th className="data-th">Status</th>
                  <th className="data-th">Check-In</th>
                  <th className="data-th">Check-Out</th>
                  <th className="data-th">Hours</th>
                  <th className="data-th">Location</th>
                </tr>
              </thead>
              <tbody>
                {last5.map((r, i) => (
                  <tr key={r.id} style={{ background: i % 2 === 0 ? "#fafafa" : "#fff" }}>
                    <td className="data-td">
                      {new Date(r.date).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" })}
                    </td>
                    <td className="data-td">
                      <span
                        className="badge"
                        style={{
                          background: STATUS_STYLE[r.status]?.bg || "#f0f0f0",
                          color: STATUS_STYLE[r.status]?.color || "#555",
                        }}
                      >
                        {STATUS_STYLE[r.status]?.label || r.status}
                      </span>
                    </td>
                    <td className="data-td">{formatTime12(r.login_time)}</td>
                    <td className="data-td">{formatTime12(r.logout_time)}</td>
                    <td className="data-td">{formatHoursMinutes(r.working_hours)}</td>
                    <td className="data-td" style={{ maxWidth: 220, fontSize: 12, color: "#666" }}>
                      {shortAddress(r.login_address)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Leave Request Tab ───────────────────────────────────────────────────────
function LeaveTab() {
  const [leaves, setLeaves] = useState([]);
  const [form, setForm] = useState({ leave_type: "casual", from_date: "", to_date: "", reason: "" });
  const [msg, setMsg] = useState({ text: "", ok: true });
  const [loading, setLoading] = useState(false);

  function fetchLeaves() {
    fetch(`${API}/leave/my`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((d) => setLeaves(d.leaves || []));
  }

  useEffect(() => { fetchLeaves(); }, []);

  function handleSubmit() {
    if (!form.from_date || !form.to_date || !form.reason) {
      setMsg({ text: "Please fill all fields.", ok: false });
      return;
    }
    setLoading(true);
    fetch(`${API}/leave/request`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(form),
    })
      .then((r) => r.json())
      .then((d) => {
        setLoading(false);
        if (d.error) setMsg({ text: d.error, ok: false });
        else {
          setMsg({ text: "Leave request submitted! Manager and Admin have been notified.", ok: true });
          setForm({ leave_type: "casual", from_date: "", to_date: "", reason: "" });
          fetchLeaves();
        }
      });
  }

  const statusColor = { pending: "#e67e22", approved: "#2ecc71", rejected: "#e74c3c" };

  return (
    <div>
      <h2 className="page-title">Leave Request</h2>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Apply for Leave</h3>
        <div className="form-grid">
          <div>
            <label className="form-label">Leave Type</label>
            <select
              className="form-input"
              value={form.leave_type}
              onChange={(e) => setForm({ ...form, leave_type: e.target.value })}
            >
              <option value="casual">Casual</option>
              <option value="sick">Sick</option>
              <option value="annual">Annual</option>
            </select>
          </div>
          <div>
            <label className="form-label">From Date</label>
            <input
              type="date"
              className="form-input"
              value={form.from_date}
              onChange={(e) => setForm({ ...form, from_date: e.target.value })}
            />
          </div>
          <div>
            <label className="form-label">To Date</label>
            <input
              type="date"
              className="form-input"
              value={form.to_date}
              onChange={(e) => setForm({ ...form, to_date: e.target.value })}
            />
          </div>
        </div>
        <div style={{ marginTop: 12 }}>
          <label className="form-label">Reason</label>
          <textarea
            className="form-input"
            style={{ height: 80, resize: "vertical" }}
            value={form.reason}
            onChange={(e) => setForm({ ...form, reason: e.target.value })}
            placeholder="Briefly describe your reason..."
          />
        </div>
        {msg.text && (
          <p style={{ color: msg.ok ? "#2e7d32" : "#e74c3c", marginTop: 8 }}>{msg.text}</p>
        )}
        <button className="btn-primary" onClick={handleSubmit} disabled={loading}>
          {loading ? "Submitting..." : "Submit Request"}
        </button>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>My Leave History</h3>
        {leaves.length === 0 ? (
          <p style={{ color: "#888" }}>No leave requests yet.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="data-th">Type</th>
                  <th className="data-th">From</th>
                  <th className="data-th">To</th>
                  <th className="data-th">Reason</th>
                  <th className="data-th">Status</th>
                </tr>
              </thead>
              <tbody>
                {leaves.map((l, i) => (
                  <tr key={l.id} style={{ background: i % 2 === 0 ? "#fafafa" : "#fff" }}>
                    <td className="data-td" style={{ textTransform: "capitalize" }}>{l.leave_type}</td>
                    <td className="data-td">{l.from_date}</td>
                    <td className="data-td">{l.to_date}</td>
                    <td className="data-td">{l.reason}</td>
                    <td className="data-td">
                      <span
                        className="badge"
                        style={{
                          background: statusColor[l.status] + "22",
                          color: statusColor[l.status],
                        }}
                      >
                        {l.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Document Upload Row (Aadhar / PAN) ──────────────────────────────────────
function DocumentUploadRow({ label, filename, uploaded, uploading, onUpload, onView }) {
  const fileInputRef = useRef(null);

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "12px 16px",
        border: "1px solid #eee",
        borderRadius: 6,
        marginBottom: 10,
        flexWrap: "wrap",
        gap: 10,
      }}
    >
      <div>
        <div style={{ fontWeight: 600 }}>{label}</div>
        <div style={{ fontSize: 13, color: "#888", marginTop: 2 }}>
          {uploaded ? `Uploaded: ${filename}` : "Not uploaded yet"}
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {uploaded && (
          <button className="btn-secondary" onClick={onView}>
            👁 View
          </button>
        )}
        <button
          className="btn-secondary"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
        >
          {uploading ? "Uploading..." : uploaded ? "Replace" : "📤 Upload"}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/jpg,application/pdf"
          style={{ display: "none" }}
          onChange={onUpload}
        />
      </div>
    </div>
  );
}

// ─── Profile Tab ─────────────────────────────────────────────────────────────
function ProfileTab() {
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState({});
  const [msg, setMsg] = useState({ text: "", ok: true });
  const [editing, setEditing] = useState(false);
  const [avatarSrc, setAvatarSrc] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [aadharUploading, setAadharUploading] = useState(false);
  const [panUploading, setPanUploading] = useState(false);
  const fileInputRef = useRef(null);

  function fetchProfile() {
    fetch(`${API}/profile/me`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((d) => {
        setProfile(d);
        setForm({
          name: d.name,
          phone: d.phone || "",
          location: d.location || "",
          designation: d.designation || "",
          department: d.department || "",
          blood_group: d.blood_group || "",
          emergency_number: d.emergency_number || "",
        });
        if (d.profile_image) {
          setAvatarSrc(`data:image/jpeg;base64,${d.profile_image}`);
        }
      });
  }

  useEffect(() => { fetchProfile(); }, []);

  function handleSave() {
    fetch(`${API}/profile/update`, {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify(form),
    })
      .then((r) => r.json())
      .then((d) => {
        if (d.error) setMsg({ text: d.error, ok: false });
        else {
          setMsg({ text: "Profile updated successfully!", ok: true });
          setEditing(false);
          setProfile({ ...profile, ...form });
        }
      });
  }

  function handleAvatarChange(e) {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setMsg({ text: "Image must be under 5 MB.", ok: false });
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrl = ev.target.result;
      setUploading(true);
      fetch(`${API}/profile/upload-image`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ image: dataUrl }),
      })
        .then((r) => r.json())
        .then((d) => {
          setUploading(false);
          if (d.error) setMsg({ text: d.error, ok: false });
          else { setAvatarSrc(dataUrl); setMsg({ text: "Profile photo updated!", ok: true }); }
        })
        .catch(() => { setUploading(false); setMsg({ text: "Failed to upload image.", ok: false }); });
    };
    reader.readAsDataURL(file);
  }

  function handleDocUpload(e, endpoint, setBusy, label) {
    const file = e.target.files[0];
    if (!file) return;

    const allowed = ["image/jpeg", "image/png", "image/jpg", "application/pdf"];
    if (!allowed.includes(file.type)) {
      setMsg({ text: "Only JPG, PNG, or PDF files are allowed.", ok: false });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setMsg({ text: "File must be under 5 MB.", ok: false });
      return;
    }

    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrl = ev.target.result;
      setBusy(true);
      fetch(`${API}${endpoint}`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ file: dataUrl }),
      })
        .then((r) => r.json())
        .then((d) => {
          setBusy(false);
          if (d.error) {
            setMsg({ text: d.error, ok: false });
          } else {
            setMsg({ text: `${label} uploaded successfully!`, ok: true });
            fetchProfile();
          }
        })
        .catch(() => {
          setBusy(false);
          setMsg({ text: `Failed to upload ${label}.`, ok: false });
        });
    };
    reader.readAsDataURL(file);
    e.target.value = ""; // allow re-selecting the same file later
  }

  function handleDocView(viewEndpoint) {
    fetch(`${API}${viewEndpoint}`, { headers: authHeadersNoContentType() })
      .then((r) => {
        if (!r.ok) throw new Error("Could not load file");
        return r.blob();
      })
      .then((blob) => {
        const url = window.URL.createObjectURL(blob);
        window.open(url, "_blank");
      })
      .catch(() => setMsg({ text: "Failed to open file.", ok: false }));
  }

  if (!profile) {
    return (
      <div className="attendance-loading">
        <div className="spinner" />
        <p>Loading profile…</p>
      </div>
    );
  }

  const infoCards = [
    { icon: "#",  label: "Employee ID",  value: profile.employee_id || `EMP-${10000 + profile.id}` },
    { icon: "✉",  label: "Email",        value: profile.email },
    { icon: "📞", label: "Phone",        value: profile.phone || "—" },
    { icon: "🏢", label: "Department",   value: profile.department || "—" },
    { icon: "💼", label: "Designation",  value: profile.designation || "—" },
    { icon: "📅", label: "Joining Date", value: profile.joining_date || "—" },
    { icon: "📍", label: "Location",     value: profile.location || "—" },
    { icon: "🩸", label: "Blood Group",  value: profile.blood_group || "—" },
    { icon: "🚨", label: "Emergency Number", value: profile.emergency_number || "—" },
  ];

  const initials = profile.name
    ? profile.name.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2)
    : "U";

  return (
    <div>
      <h2 className="page-title">My Profile</h2>

      <div className="profile-banner-card">
        <div className="profile-banner" />
        <div className="profile-header-row">
          <div className="profile-avatar-wrapper">
            {avatarSrc ? (
              <img src={avatarSrc} alt="avatar" className="profile-avatar-img" />
            ) : (
              <div className="profile-avatar-initials">{initials}</div>
            )}
            <button
              className="profile-camera-btn"
              onClick={() => fileInputRef.current?.click()}
              title="Change photo"
              disabled={uploading}
            >
              {uploading ? "…" : "📷"}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              style={{ display: "none" }}
              onChange={handleAvatarChange}
            />
          </div>

          <div className="profile-name-block">
            <h3 className="profile-name-text">{profile.name}</h3>
            <p className="profile-subtitle-text">
              {profile.designation || profile.role}&nbsp;·&nbsp;
              {profile.department || "—"}
            </p>
          </div>

          {!editing && (
            <button
              className="btn-secondary"
              style={{ marginLeft: "auto", alignSelf: "flex-end", marginBottom: 8 }}
              onClick={() => setEditing(true)}
            >
              ✏ Edit Profile
            </button>
          )}
        </div>
      </div>

      <div className="profile-info-grid">
        {infoCards.map((card) => (
          <div key={card.label} className="profile-info-card">
            <span className="profile-info-icon">{card.icon}</span>
            <div>
              <div className="profile-info-label">{card.label}</div>
              <div className="profile-info-value">{card.value}</div>
            </div>
          </div>
        ))}
      </div>

      {/* ── Document Uploads: Aadhar & PAN ───────────────────────────── */}
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Identity Documents</h3>
        <DocumentUploadRow
          label="Aadhar Card"
          filename={profile.aadhar_filename}
          uploaded={profile.aadhar_uploaded}
          uploading={aadharUploading}
          onUpload={(e) => handleDocUpload(e, "/profile/upload-aadhar", setAadharUploading, "Aadhar card")}
          onView={() => handleDocView("/profile/view-aadhar")}
        />
        <DocumentUploadRow
          label="PAN Card"
          filename={profile.pan_filename}
          uploaded={profile.pan_uploaded}
          uploading={panUploading}
          onUpload={(e) => handleDocUpload(e, "/profile/upload-pan", setPanUploading, "PAN card")}
          onView={() => handleDocView("/profile/view-pan")}
        />
        <p style={{ fontSize: 12, color: "#888", marginTop: 8, marginBottom: 0 }}>
          Accepted formats: JPG, PNG, PDF · Max size 5 MB
        </p>
      </div>

      {editing && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Edit Personal Information</h3>
          <div className="profile-grid">
            <div>
              <label className="form-label">Full Name</label>
              <input
                className="form-input"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div>
              <label className="form-label">Phone</label>
              <input
                className="form-input"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="Enter phone"
              />
            </div>
            <div>
              <label className="form-label">Location</label>
              <input
                className="form-input"
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="Enter location"
              />
            </div>
            <div>
              <label className="form-label">Designation</label>
              <input
                className="form-input"
                value={form.designation}
                onChange={(e) => setForm({ ...form, designation: e.target.value })}
                placeholder="e.g. Software Engineer"
              />
            </div>
            <div>
              <label className="form-label">Department</label>
              <input
                className="form-input"
                value={form.department}
                onChange={(e) => setForm({ ...form, department: e.target.value })}
                placeholder="e.g. Engineering"
              />
            </div>
            <div>
              <label className="form-label">Blood Group</label>
              <select
                className="form-input"
                value={form.blood_group}
                onChange={(e) => setForm({ ...form, blood_group: e.target.value })}
              >
                <option value="">Select blood group</option>
                <option value="A+">A+</option>
                <option value="A-">A-</option>
                <option value="B+">B+</option>
                <option value="B-">B-</option>
                <option value="AB+">AB+</option>
                <option value="AB-">AB-</option>
                <option value="O+">O+</option>
                <option value="O-">O-</option>
              </select>
            </div>
            <div>
              <label className="form-label">Emergency Contact Number</label>
              <input
                className="form-input"
                value={form.emergency_number}
                onChange={(e) => setForm({ ...form, emergency_number: e.target.value })}
                placeholder="Enter emergency contact number"
              />
            </div>
            <div>
              <label className="form-label">New Password (leave blank to keep current)</label>
              <input
                type="password"
                className="form-input"
                placeholder="New password..."
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
            </div>
          </div>

          {msg.text && (
            <p style={{ color: msg.ok ? "#2e7d32" : "#e74c3c", marginTop: 12 }}>{msg.text}</p>
          )}

          <div style={{ marginTop: 16, display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button className="btn-primary" onClick={handleSave}>Save Changes</button>
            <button
              className="btn-secondary"
              onClick={() => { setEditing(false); setMsg({ text: "", ok: true }); }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {!editing && msg.text && (
        <p style={{ color: msg.ok ? "#2e7d32" : "#e74c3c", marginTop: 8 }}>{msg.text}</p>
      )}
    </div>
  );
}

// ─── Notifications Tab ────────────────────────────────────────────────────────
function NotificationsTab({ onRead }) {
  const [notifs, setNotifs] = useState([]);

  function fetchNotifs() {
    fetch(`${API}/notifications/my`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((d) => { setNotifs(d.notifications || []); onRead(); });
  }

  useEffect(() => { fetchNotifs(); }, []);

  function markRead(id) {
    fetch(`${API}/notifications/read/${id}`, { method: "PUT", headers: authHeaders() })
      .then(() => fetchNotifs());
  }

  function markAllRead() {
    fetch(`${API}/notifications/read-all`, { method: "PUT", headers: authHeaders() })
      .then(() => fetchNotifs());
  }

  const unread = notifs.filter((n) => !n.is_read);

  return (
    <div>
      <h2 className="page-title">Notifications</h2>
      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 10 }}>
          <span style={{ color: "#555" }}>
            {unread.length} unread notification{unread.length !== 1 ? "s" : ""}
          </span>
          {unread.length > 0 && (
            <button className="btn-secondary" onClick={markAllRead}>
              Mark all as read
            </button>
          )}
        </div>

        {notifs.length === 0 ? (
          <p style={{ color: "#888" }}>No notifications yet.</p>
        ) : (
          notifs.map((n) => (
            <div
              key={n.id}
              style={{
                padding: "12px 16px",
                marginBottom: 8,
                borderRadius: 6,
                background: n.is_read ? "#f9f9f9" : "#e8f0fe",
                border: `1px solid ${n.is_read ? "#eee" : "#c5d3f5"}`,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 10,
              }}
            >
              <p style={{ margin: 0, color: n.is_read ? "#555" : "#1a1a1a", flex: 1 }}>
                {n.message}
              </p>
              {!n.is_read && (
                <button
                  className="btn-secondary"
                  style={{ marginLeft: 12, fontSize: 12, padding: "4px 10px" }}
                  onClick={() => markRead(n.id)}
                >
                  Mark read
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// ─── Main ─────────────────────────────────────────────────────────────────────
const EmployeeDashboard = () => {
  const { user, logout } = useContext(AuthContext);
  const [active, setActive] = useState("dashboard");
  const [unreadCount, setUnreadCount] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [allEmployees, setAllEmployees] = useState([]);

  function fetchUnread() {
    fetch(`${API}/notifications/my`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((d) =>
        setUnreadCount((d.notifications || []).filter((n) => !n.is_read).length)
      );
  }

  useEffect(() => { fetchUnread(); }, [active]);

  // Directory used by the ticket "assign to" dropdown (department + designation per person).
  // NOTE: this MUST hit /auth/directory (any authenticated + active user), not /auth/employees
  // (manager/admin only) — that mismatch was the bug: a plain employee's call to /auth/employees
  // returned a silent 403, allEmployees stayed empty, and the "Assign To" dropdown only ever
  // showed the "whole department" option.
  useEffect(() => {
    fetch(`${API}/auth/directory`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((d) => setAllEmployees(d.employees || []));
  }, []);

  // Close the mobile drawer automatically if the viewport grows back to desktop
  useEffect(() => {
    function handleResize() {
      if (window.innerWidth > 768) setSidebarOpen(false);
    }
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const activeLabel =
    { dashboard: "Dashboard", attendance: "My Attendance", leave: "Leave Request",
      workreports: "Work Reports", tickets: "Tickets", profile: "Profile", notifications: "Notifications" }[active] || "";

  return (
    <div className="dashboard-layout">
      {/* Mobile-only top bar with logo + hamburger toggle */}
      <div className="mobile-topbar">
        <img src={LOGO_SRC} alt="Primaria logo" className="mobile-topbar-logo" />
        <span className="mobile-topbar-title">{activeLabel}</span>
        <button
          className="mobile-menu-btn"
          onClick={() => setSidebarOpen(true)}
          aria-label="Open menu"
        >
          ☰
        </button>
      </div>

      {/* Backdrop shown behind the drawer on mobile */}
      <div
        className={`sidebar-overlay${sidebarOpen ? " sidebar-overlay--visible" : ""}`}
        onClick={() => setSidebarOpen(false)}
      />

      <Sidebar
        active={active}
        setActive={setActive}
        unreadCount={unreadCount}
        onLogout={logout}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <main className="main-content">
        {active === "dashboard"     && <DashboardTab user={user} />}
        {active === "attendance"    && <MyAttendance />}
        {active === "leave"         && <LeaveTab />}
        {active === "workreports"   && <WorkReport />}
        {active === "tickets"       && <TicketManagement user={user} allEmployees={allEmployees} />}
        {active === "profile"       && <ProfileTab />}
        {active === "notifications" && <NotificationsTab onRead={fetchUnread} />}
      </main>
    </div>
  );
};

export default EmployeeDashboard;
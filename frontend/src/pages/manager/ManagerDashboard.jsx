import { useState, useEffect, useContext, useCallback } from "react";
import { AuthContext } from "../../context/AuthContext";
import TicketManagement from "../shared/TicketManagement";
import "./ManagerDashboard.css";

const API = "http://localhost:5000/api";
const LOGO_SRC = "/primaria.png";

function authHeaders() {
  const token = localStorage.getItem("token");
  return { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
}
function authHeadersNoContentType() {
  const token = localStorage.getItem("token");
  return { Authorization: `Bearer ${token}` };
}
function toHHMM(t) { if (!t) return ""; return t.slice(0, 5); }

// ─── Helpers for CopperBook Modal ─────────────────────────────────────────────
const STATUS_LABEL = {
  pending: "Pending", forwarded_to_ceo: "Forwarded to CEO", approved: "Approved", rejected: "Rejected",
};
const STATUS_COLOR = {
  pending: "#b45309", forwarded_to_ceo: "#7c3aed", approved: "#16a34a", rejected: "#e11d48",
};
function fmtDate(d) {
  if (!d) return "—";
  const dt = new Date(d);
  if (isNaN(dt)) return d;
  return dt.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
}
function fmtDateTime(d) {
  if (!d) return "—";
  const dt = new Date(d);
  if (isNaN(dt)) return d;
  return dt.toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
function fmtMoney(v) {
  const n = Number(v || 0);
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function resolveAmount(r) {
  if (!r) return null;
  if (r.amount != null && r.amount !== "") return Number(r.amount);
  if (r.is_payroll && r.employee_entries?.length) {
    return r.employee_entries.reduce((s, e) => s + Number(e.total_amount || 0), 0);
  }
  return null;
}

// ─── Sidebar ──────────────────────────────────────────────────────────────────
function Sidebar({ active, setActive, unreadCount, onLogout, open, onClose }) {
  const links = [
    { key: "dashboard",      label: "Dashboard",        icon: "🏠" },
    { key: "users",          label: "User Management",  icon: "👥" },
    { key: "leaves",         label: "Leave Requests",   icon: "📋" },
    { key: "attendance",     label: "Team Attendance",  icon: "📅" },
    { key: "workreports",    label: "Work Reports",     icon: "📊" },
    { key: "tickets",        label: "Tickets",          icon: "🎫" },
    { key: "employeedata",   label: "Employee Data",    icon: "🗂️" },
    { key: "notifications",  label: "Notifications",    icon: "🔔", badge: unreadCount },
    { key: "register",       label: "Register Employee",icon: "➕" },
    { key: "profile",        label: "Profile",          icon: "👤" },
  ];

  return (
    <div className={`md-sidebar${open ? " md-sidebar--open" : ""}`}>
      <div className="md-sidebar-brand">
        <img src={LOGO_SRC} alt="Primaria logo" className="md-sidebar-logo" />
        <div className="md-sidebar-brand-text">
          <div className="md-sidebar-brand-title">Primaria</div>
          <div className="md-sidebar-brand-sub">Manager Panel</div>
        </div>
        <button className="md-sidebar-close-btn" onClick={onClose} aria-label="Close menu">✕</button>
      </div>
      <div className="md-sidebar-section">Navigation</div>
      <nav>
        {links.map((l) => (
          <div key={l.key} className={`md-nav-link${active === l.key ? " active" : ""}`} onClick={() => { setActive(l.key); onClose(); }}>
            <span className="nav-icon">{l.icon}</span>
            <span style={{ flex: 1 }}>{l.label}</span>
            {l.badge > 0 && <span className="md-badge-dot">{l.badge}</span>}
          </div>
        ))}
      </nav>
      <div className="md-sidebar-footer">
        <div className="md-logout-btn" onClick={onLogout}>
          <span className="nav-icon">🚪</span> Logout
        </div>
      </div>
    </div>
  );
}

// ─── Dashboard Tab ────────────────────────────────────────────────────────────
function DashboardTab({ user, leaves, allEmployees, allAttendance }) {
  const pending = leaves.filter((l) => l.status === "pending").length;
  const today = new Date().toISOString().split("T")[0];
  const presentToday = allAttendance.filter((a) => a.date === today && a.status === "present").length;
  const totalEmployees = allEmployees.length;
  const absentToday = totalEmployees - presentToday;

  const deptMap = {};
  allEmployees.forEach((e) => {
    const dept = e.department || "Unassigned";
    deptMap[dept] = (deptMap[dept] || 0) + 1;
  });
  const depts = Object.entries(deptMap).sort((a, b) => b[1] - a[1]);
  const maxDept = depts[0]?.[1] || 1;

  return (
    <div>
      <div className="md-page-header">
        <div>
          <h2 className="md-page-title">Dashboard Overview</h2>
          <p className="md-page-subtitle">Welcome back, <strong>{user?.name}</strong> · {new Date().toLocaleDateString("en-IN", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}</p>
        </div>
      </div>

      <div className="md-stats-grid">
        <div className="md-stat-card blue">
          <div className="md-stat-icon blue">👥</div>
          <div className="md-stat-value">{totalEmployees}</div>
          <div className="md-stat-label">Total Employees</div>
        </div>
        <div className="md-stat-card green">
          <div className="md-stat-icon green">✅</div>
          <div className="md-stat-value">{presentToday}</div>
          <div className="md-stat-label">Present Today</div>
        </div>
        <div className="md-stat-card red">
          <div className="md-stat-icon red">❌</div>
          <div className="md-stat-value">{absentToday}</div>
          <div className="md-stat-label">Absent Today</div>
        </div>
        <div className="md-stat-card orange">
          <div className="md-stat-icon orange">⏳</div>
          <div className="md-stat-value">{pending}</div>
          <div className="md-stat-label">Pending Leaves</div>
        </div>
      </div>

      <div className="md-grid-2">
        <div className="md-card">
          <div className="md-card-title">👥 Employees by Department</div>
          {depts.length === 0 ? (
            <div className="md-empty"><div className="md-empty-icon">📂</div>No departments found.</div>
          ) : depts.map(([dept, count]) => (
            <div className="md-dept-bar" key={dept}>
              <span className="md-dept-bar-label">{dept}</span>
              <div className="md-dept-bar-track">
                <div className="md-dept-bar-fill" style={{ width: `${(count / maxDept) * 100}%` }} />
              </div>
              <span className="md-dept-bar-count">{count}</span>
            </div>
          ))}
        </div>

        <div className="md-card">
          <div className="md-card-title">📋 Pending Leave Requests</div>
          {leaves.filter((l) => l.status === "pending").length === 0 ? (
            <div className="md-empty"><div className="md-empty-icon">✅</div>All caught up! No pending requests.</div>
          ) : (
            <div className="md-table-wrap">
              <table className="md-table">
                <thead><tr><th>Employee</th><th>Type</th><th>From</th><th>To</th></tr></thead>
                <tbody>
                  {leaves.filter((l) => l.status === "pending").slice(0, 6).map((l) => (
                    <tr key={l.id}>
                      <td style={{ fontWeight: 500 }}>{l.user_name}</td>
                      <td><span className="md-badge pending">{l.leave_type}</span></td>
                      <td>{l.from_date}</td>
                      <td>{l.to_date}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="md-card">
        <div className="md-card-title">📅 Today's Attendance Summary — {today}</div>
        {allAttendance.filter((a) => a.date === today).length === 0 ? (
          <div className="md-empty"><div className="md-empty-icon">📭</div>No attendance records for today yet.</div>
        ) : (
          <div className="md-table-wrap">
            <table className="md-table">
              <thead><tr><th>Employee</th><th>Email</th><th>Status</th></tr></thead>
              <tbody>
                {allAttendance.filter((a) => a.date === today).map((a) => (
                  <tr key={a.id}>
                    <td style={{ fontWeight: 500 }}>{a.user_name}</td>
                    <td style={{ color: "#64748b", fontSize: 13 }}>{a.user_email}</td>
                    <td><span className={`md-badge ${a.status}`}>{a.status === "present" ? "✓ Present" : "✗ Absent"}</span></td>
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

// ─── User Management Tab ──────────────────────────────────────────────────────
function UserManagementTab({ allUsers, onRefresh }) {
  const [search, setSearch]       = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [msg, setMsg] = useState({ text: "", ok: true });

  const filtered = allUsers.filter((u) => {
    const matchSearch = u.name?.toLowerCase().includes(search.toLowerCase()) || u.email?.toLowerCase().includes(search.toLowerCase()) || u.department?.toLowerCase().includes(search.toLowerCase());
    const matchRole   = roleFilter === "all" || u.role === roleFilter;
    const matchStatus = statusFilter === "all" || (statusFilter === "active" && u.is_active) || (statusFilter === "inactive" && !u.is_active);
    return matchSearch && matchRole && matchStatus;
  });

  async function toggleActive(userId, currentState) {
    try {
      const res = await fetch(`${API}/auth/users/${userId}/toggle-active`, { method: "PUT", headers: authHeaders(), body: JSON.stringify({ is_active: !currentState }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMsg({ text: `User ${!currentState ? "activated" : "deactivated"} successfully.`, ok: true });
      onRefresh();
    } catch (err) { setMsg({ text: err.message, ok: false }); }
  }

  return (
    <div>
      <div className="md-page-header">
        <div>
          <h2 className="md-page-title">User Management</h2>
          <p className="md-page-subtitle">{allUsers.length} total users in the system</p>
        </div>
      </div>

      {msg.text && (<div className={`md-alert ${msg.ok ? "md-alert-success" : "md-alert-error"}`} style={{ marginBottom: 16 }}>{msg.text}</div>)}

      <div className="md-card">
        <div className="md-toolbar">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input className="md-search-input" placeholder="Search name, email, department…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className="md-select" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
              <option value="all">All Roles</option><option value="employee">Employee</option><option value="manager">Manager</option><option value="admin">Admin</option>
            </select>
            <select className="md-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">All Status</option><option value="active">Active</option><option value="inactive">Inactive</option>
            </select>
          </div>
          <div style={{ fontSize: 13, color: "#64748b" }}>{filtered.length} users</div>
        </div>

        {filtered.length === 0 ? (
          <div className="md-empty"><div className="md-empty-icon">👤</div>No users match your filters.</div>
        ) : (
          <div className="md-table-wrap">
            <table className="md-table">
              <thead><tr><th>#</th><th>Name</th><th>Email</th><th>Department</th><th>Designation</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {filtered.map((u, i) => (
                  <tr key={u.id}>
                    <td style={{ color: "#94a3b8", fontSize: 12 }}>{i + 1}</td>
                    <td><div style={{ fontWeight: 500 }}>{u.name}</div><div style={{ fontSize: 11, color: "#94a3b8" }}>ID #{u.id}</div></td>
                    <td style={{ color: "#64748b", fontSize: 13 }}>{u.email}</td>
                    <td>{u.department || <span style={{ color: "#94a3b8" }}>—</span>}</td>
                    <td style={{ fontSize: 13 }}>{u.designation || <span style={{ color: "#94a3b8" }}>—</span>}</td>
                    <td><span className={`md-badge ${u.role}`}>{u.role}</span></td>
                    <td><span className={`md-badge ${u.is_active ? "active" : "inactive"}`}>{u.is_active ? "Active" : "Inactive"}</span></td>
                    <td><button className={`md-btn md-btn-sm ${u.is_active ? "md-btn-danger" : "md-btn-success"}`} onClick={() => toggleActive(u.id, u.is_active)}>{u.is_active ? "Deactivate" : "Activate"}</button></td>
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

// ─── Leave Requests Tab ───────────────────────────────────────────────────────
function LeavesTab({ leaves, onAction }) {
  const [filter, setFilter] = useState("all");
  const filtered = filter === "all" ? leaves : leaves.filter((l) => l.status === filter);

  return (
    <div>
      <div className="md-page-header">
        <div>
          <h2 className="md-page-title">Leave Requests</h2>
          <p className="md-page-subtitle">{leaves.length} total requests</p>
        </div>
      </div>

      <div className="md-card">
        <div className="md-toolbar">
          <div className="md-filter-group">
            {["all", "pending", "approved", "rejected"].map((f) => (
              <button key={f} className={`md-filter-btn${filter === f ? " active" : ""}`} onClick={() => setFilter(f)}>
                {f.charAt(0).toUpperCase() + f.slice(1)} ({(f === "all" ? leaves : leaves.filter(l => l.status === f)).length})
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="md-empty"><div className="md-empty-icon">📋</div>No records found.</div>
        ) : (
          <div className="md-table-wrap">
            <table className="md-table">
              <thead><tr><th>Employee</th><th>Type</th><th>From</th><th>To</th><th>Reason</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {filtered.map((l) => (
                  <tr key={l.id}>
                    <td><div style={{ fontWeight: 500 }}>{l.user_name}</div><div style={{ fontSize: 12, color: "#64748b" }}>{l.user_email}</div></td>
                    <td>{l.leave_type}</td><td>{l.from_date}</td><td>{l.to_date}</td>
                    <td style={{ maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.reason}</td>
                    <td><span className={`md-badge ${l.status}`}>{l.status}</span></td>
                    <td>
                      {l.status === "pending" && (
                        <div style={{ display: "flex", gap: 6 }}>
                          <button className="md-btn md-btn-success md-btn-sm" onClick={() => onAction(l.id, "approved")}>✓ Approve</button>
                          <button className="md-btn md-btn-danger md-btn-sm" onClick={() => onAction(l.id, "rejected")}>✕ Reject</button>
                        </div>
                      )}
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

// ─── Edit / Add Attendance Modal ──────────────────────────────────────────────
function EditAttendanceModal({ employees = [], fixedEmployeeId = null, fixedEmployeeName = "", fixedDate = null, existingRecord = null, onClose, onSaved }) {
  const today = new Date().toISOString().split("T")[0];
  const [employeeId, setEmployeeId] = useState(fixedEmployeeId || "");
  const [dateVal, setDateVal] = useState(fixedDate || today);
  const [status, setStatus] = useState(existingRecord?.status || "present");
  const [loginTime, setLoginTime] = useState(toHHMM(existingRecord?.login_time) || "09:00");
  const [logoutTime, setLogoutTime] = useState(toHHMM(existingRecord?.logout_time) || "18:00");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState({ text: "", ok: true });

  const isFixedEmployee = !!fixedEmployeeId;
  const isFixedDate = !!fixedDate;

  async function handleSubmit(e) {
    e.preventDefault();
    setMsg({ text: "", ok: true });
    if (!employeeId) return setMsg({ text: "Please select an employee.", ok: false });
    if (!dateVal) return setMsg({ text: "Please choose a date.", ok: false });
    if (dateVal > today) return setMsg({ text: "Cannot mark attendance for a future date.", ok: false });
    setSaving(true);
    try {
      const res = await fetch(`${API}/attendance/manager-update`, {
        method: "POST", headers: authHeaders(),
        body: JSON.stringify({ employee_id: employeeId, date: dateVal, status, login_time: status === "absent" ? null : loginTime, logout_time: status === "absent" ? null : logoutTime }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update attendance.");
      onSaved && onSaved(data.record);
    } catch (err) { setMsg({ text: err.message, ok: false }); } finally { setSaving(false); }
  }

  return (
    <div className="md-modal-overlay" onClick={onClose}>
      <div className="md-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
        <div className="md-modal-header">
          <div>
            <h3 style={{ margin: 0, color: "#0f172a" }}>✏️ {existingRecord ? "Edit" : "Mark"} Attendance</h3>
            <p style={{ margin: "4px 0 0", color: "#64748b", fontSize: 13 }}>{isFixedEmployee ? fixedEmployeeName : "Select an employee, date, and status"}</p>
          </div>
          <button className="md-modal-close" onClick={onClose}>×</button>
        </div>
        {msg.text && <div className={`md-alert ${msg.ok ? "md-alert-success" : "md-alert-error"}`}>{msg.text}</div>}
        <form onSubmit={handleSubmit}>
          <div className="md-form-grid">
            {!isFixedEmployee && (
              <div className="md-form-group" style={{ gridColumn: "1 / -1" }}>
                <label className="md-label">Employee *</label>
                <select className="md-input" required value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
                  <option value="">— Select employee —</option>
                  {employees.map((emp) => (<option key={emp.id ?? emp.user_id} value={emp.id ?? emp.user_id}>{emp.name ?? emp.user_name} ({emp.email ?? emp.user_email})</option>))}
                </select>
              </div>
            )}
            <div className="md-form-group">
              <label className="md-label">Date *</label>
              <input type="date" className="md-input" required max={today} value={dateVal} disabled={isFixedDate} onChange={(e) => setDateVal(e.target.value)} />
            </div>
            <div className="md-form-group">
              <label className="md-label">Status *</label>
              <select className="md-input" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="present">Present</option><option value="late">Late</option><option value="absent">Absent</option>
              </select>
            </div>
            {status !== "absent" && (
              <>
                <div className="md-form-group"><label className="md-label">Check-In Time</label><input type="time" className="md-input" value={loginTime} onChange={(e) => setLoginTime(e.target.value)} /></div>
                <div className="md-form-group"><label className="md-label">Check-Out Time</label><input type="time" className="md-input" value={logoutTime} onChange={(e) => setLogoutTime(e.target.value)} /></div>
              </>
            )}
          </div>
          <div style={{ marginTop: 20, display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="submit" className="md-btn md-btn-primary" disabled={saving}>{saving ? "⏳ Saving…" : "💾 Save Attendance"}</button>
            <button type="button" className="md-btn md-btn-secondary" onClick={onClose}>Cancel</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ─── Monthly attendance helpers ──────────────────────────────────────────────
function getDaysInMonthMD(year, month) { return new Date(year, month + 1, 0).getDate(); }
function padMD(n) { return String(n).padStart(2, "0"); }
function dateKeyMD(year, month, day) { return `${year}-${padMD(month + 1)}-${padMD(day)}`; }
function isSameYMDMD(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
function getDayInfoMD(year, month, day, statusMap, today) {
  const dateObj = new Date(year, month, day);
  const key = dateKeyMD(year, month, day);
  const status = statusMap[key];
  const isToday = isSameYMDMD(dateObj, today);
  const isFuture = dateObj > today && !isToday;
  const isSunday = dateObj.getDay() === 0;
  let type;
  if (isFuture) type = "future";
  else if (status === "present") type = "present";
  else if (status === "late") type = "late";
  else if (isSunday) type = "sunday";
  else if (isToday) type = "today";
  else type = "absent";
  return { type };
}
function computeMonthStatsMD(year, month, statusMap, today) {
  const daysInMonth = getDaysInMonthMD(year, month);
  let present = 0, late = 0, absent = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const { type } = getDayInfoMD(year, month, d, statusMap, today);
    if (type === "present") present++;
    else if (type === "late") late++;
    else if (type === "absent") absent++;
  }
  const totalDays = present + late + absent;
  const rate = totalDays > 0 ? Math.round(((present + late) / totalDays) * 100) : 0;
  return { totalDays, present, late, absent, rate };
}

const DAY_STYLE_MD = {
  future:  { background: "#f8fafc", color: "#cbd5e1" },
  present: { background: "#e3f7f4", color: "#0d9488", fontWeight: 700 },
  late:    { background: "#fef3e2", color: "#b45309", fontWeight: 700 },
  sunday:  { background: "#ffffff", color: "#98a2b3", border: "1px solid #eef1f6" },
  today:   { background: "#eaefff", color: "#3454d1", fontWeight: 700, border: "2px solid #3454d1" },
  absent:  { background: "#fde8ec", color: "#e11d48", fontWeight: 600 },
};

function MonthlyAttendanceModal({ employee, onClose, onGlobalRefresh }) {
  const [records, setRecords] = useState([]);
  const [month, setMonth] = useState(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; });
  const [dayEditDate, setDayEditDate] = useState(null);
  const fetchRecords = useCallback(() => {
    fetch(`${API}/attendance/employee/${employee.user_id}?month=${month}`, { headers: authHeaders() }).then((r) => r.json()).then((d) => setRecords(d.attendance || []));
  }, [employee.user_id, month]);

  useEffect(() => { fetchRecords(); }, [fetchRecords]);

  const [year, mon] = month.split("-").map(Number);
  const daysInMonth = new Date(year, mon, 0).getDate();
  const firstDay = new Date(year, mon - 1, 1).getDay();
  const dateMap = {};
  records.forEach((r) => { dateMap[r.date] = r; });
  const statusMap = {};
  records.forEach((r) => { statusMap[r.date] = r.status; });
  const now = new Date();
  const monthStats = computeMonthStatsMD(year, mon - 1, statusMap, now);
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const today = new Date().toISOString().split("T")[0];

  return (
    <div className="md-modal-overlay" onClick={onClose}>
      <div className="md-modal" onClick={(e) => e.stopPropagation()}>
        <div className="md-modal-header">
          <div><h3 style={{ margin: 0, color: "#0f172a" }}>📅 Monthly Attendance</h3><p style={{ margin: "4px 0 0", color: "#64748b", fontSize: 13 }}>{employee.user_name}</p></div>
          <button className="md-modal-close" onClick={onClose}>×</button>
        </div>
        <div style={{ marginBottom: 16, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <input type="month" className="md-select" value={month} onChange={(e) => setMonth(e.target.value)} />
          <span style={{ fontSize: 12, color: "#94a3b8" }}>Click any past/today date to edit it</span>
        </div>
        <div className="md-attendance-summary" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 12 }}>
          <div className="md-att-sum-card total"><div className="value">{monthStats.totalDays}</div><div className="label">Total Days</div></div>
          <div className="md-att-sum-card present"><div className="value">{monthStats.present}</div><div className="label">Present</div></div>
          <div className="md-att-sum-card" style={{ background: "#fef3e2", color: "#b45309" }}><div className="value">{monthStats.late}</div><div className="label">Late</div></div>
          <div className="md-att-sum-card absent"><div className="value">{monthStats.absent}</div><div className="label">Absent</div></div>
          <div className="md-att-sum-card total" style={{ background: "#f5f3ff", color: "#6d28d9" }}><div className="value">{monthStats.rate}%</div><div className="label">Attendance Rate</div></div>
        </div>
        <div className="md-calendar-grid">
          {dayNames.map((d) => <div key={d} className="md-cal-header">{d}</div>)}
          {Array.from({ length: firstDay }, (_, i) => <div key={`e${i}`} className="md-cal-day empty" />)}
          {Array.from({ length: daysInMonth }, (_, i) => {
            const day = i + 1;
            const dateStr = `${month}-${String(day).padStart(2, "0")}`;
            const rec = dateMap[dateStr];
            const status = rec?.status;
            const isPastOrToday = dateStr <= today;
            const { type } = getDayInfoMD(year, mon - 1, day, statusMap, now);
            const tooltip = type === "late" ? `Late${rec?.edited_by_manager ? " (edited)" : ""}` : type === "present" ? `Present${rec?.edited_by_manager ? " (edited)" : ""}` : type === "absent" ? (status ? `Absent${rec?.edited_by_manager ? " (edited)" : ""}` : (isPastOrToday ? "No record — click to add" : "")) : type === "sunday" ? "Sunday" : type === "today" ? "Today · not marked yet" : undefined;
            return (
              <div key={day} className="md-cal-day" style={{ ...DAY_STYLE_MD[type], cursor: isPastOrToday ? "pointer" : "default" }} title={tooltip} onClick={() => { if (isPastOrToday) setDayEditDate(dateStr); }}>
                {day}
                {type === "late" && <span style={{ fontSize: 9, marginLeft: 2 }}>•L</span>}
              </div>
            );
          })}
        </div>
        {dayEditDate && (
          <EditAttendanceModal fixedEmployeeId={employee.user_id} fixedEmployeeName={employee.user_name} fixedDate={dayEditDate} existingRecord={dateMap[dayEditDate] || null} onClose={() => setDayEditDate(null)} onSaved={() => { setDayEditDate(null); fetchRecords(); onGlobalRefresh && onGlobalRefresh(); }} />
        )}
      </div>
    </div>
  );
}

// ─── Attendance Tab ───────────────────────────────────────────────────────────
const ATTENDANCE_PAGE_SIZE = 25;

function AttendanceTab({ allEmployees, onGlobalRefresh }) {
  const [records, setRecords] = useState([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("");
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editModal, setEditModal] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);

  const fetchRecords = useCallback(() => {
    setLoading(true);
    fetch(`${API}/attendance/all`, { headers: authHeaders() }).then((r) => r.json()).then((d) => { setRecords(d.attendance || []); setLoading(false); });
  }, []);

  useEffect(() => { fetchRecords(); }, [fetchRecords]);

  const filtered = records.filter((a) => {
    const matchSearch = a.user_name?.toLowerCase().includes(search.toLowerCase()) || a.user_email?.toLowerCase().includes(search.toLowerCase());
    const matchStatus = statusFilter === "all" || a.status === statusFilter;
    const matchDate = !dateFilter || a.date === dateFilter;
    return matchSearch && matchStatus && matchDate;
  });

  useEffect(() => { setCurrentPage(1); }, [search, statusFilter, dateFilter, records.length]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / ATTENDANCE_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pageStart = (safePage - 1) * ATTENDANCE_PAGE_SIZE;
  const paginated = filtered.slice(pageStart, pageStart + ATTENDANCE_PAGE_SIZE);

  const activeMap = {};
  allEmployees.forEach((e) => { activeMap[e.id] = e.is_active; });

  const uniqueEmployees = [...new Map(records.map((r) => [r.user_id, r])).values()].sort((a, b) => {
    const aActive = activeMap[a.user_id] !== false;
    const bActive = activeMap[b.user_id] !== false;
    if (aActive !== bActive) return aActive ? -1 : 1;
    return 0;
  });

  function handleExport() {
    const token = localStorage.getItem("token");
    fetch(`${API}/attendance/export`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.blob()).then((blob) => { const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = "attendance_report.csv"; a.click(); URL.revokeObjectURL(url); });
  }

  function refreshEverything() { fetchRecords(); onGlobalRefresh && onGlobalRefresh(); }

  return (
    <div>
      <div className="md-page-header">
        <div><h2 className="md-page-title">Team Attendance</h2><p className="md-page-subtitle">{records.length} total records</p></div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="md-btn md-btn-primary" onClick={() => setEditModal({ mode: "add" })}>✏️ Mark / Fix Attendance</button>
          <button className="md-btn md-btn-export" onClick={handleExport}>⬇ Export CSV</button>
        </div>
      </div>

      <div className="md-card" style={{ marginBottom: 20 }}>
        <div className="md-card-title">👥 Employees — Click "View" for Monthly Attendance</div>
        {uniqueEmployees.length === 0 ? (<div className="md-empty"><div className="md-empty-icon">👥</div>No employees found.</div>) : (
          <div className="md-table-wrap">
            <table className="md-table">
              <thead><tr><th>Employee</th><th>Email</th><th>Action</th></tr></thead>
              <tbody>
                {uniqueEmployees.map((emp) => (
                  <tr key={emp.user_id} style={activeMap[emp.user_id] === false ? { opacity: 0.6 } : undefined}>
                    <td style={{ fontWeight: 500 }}>{emp.user_name}{activeMap[emp.user_id] === false && (<span className="md-badge inactive" style={{ marginLeft: 8, fontSize: 10 }}>Inactive</span>)}</td>
                    <td style={{ color: "#64748b", fontSize: 13 }}>{emp.user_email}</td>
                    <td><button className="md-btn md-btn-info md-btn-sm" onClick={() => setSelectedEmployee(emp)}>📅 View Monthly</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="md-card">
        <div className="md-card-title">📋 All Attendance Records</div>
        <div className="md-toolbar">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input className="md-search-input" placeholder="Search employee…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <input type="date" className="md-select" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} />
            <select className="md-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">All Status</option><option value="present">Present</option><option value="late">Late</option><option value="absent">Absent</option>
            </select>
          </div>
          <div style={{ fontSize: 13, color: "#64748b" }}>{filtered.length} records</div>
        </div>

        {loading ? (<div className="md-loading">⏳ Loading attendance data…</div>) : filtered.length === 0 ? (<div className="md-empty"><div className="md-empty-icon">📭</div>No records match your filters.</div>) : (
          <>
            <div className="md-table-wrap">
              <table className="md-table">
                <thead><tr><th>#</th><th>Employee</th><th>Email</th><th>Date</th><th>Check-In</th><th>Check-Out</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {paginated.map((a, i) => (
                    <tr key={a.id}>
                      <td style={{ color: "#94a3b8", fontSize: 12 }}>{pageStart + i + 1}</td>
                      <td style={{ fontWeight: 500 }}>{a.user_name}</td>
                      <td style={{ color: "#64748b", fontSize: 13 }}>{a.user_email}</td>
                      <td>{a.date}</td>
                      <td>{a.login_time || "—"}</td>
                      <td>{a.logout_time || "—"}</td>
                      <td>
                        <span className={`md-badge ${a.status}`}>{a.status === "present" ? "✓ Present" : a.status === "late" ? "⏰ Late" : "✗ Absent"}</span>
                        {a.edited_by_manager && (<span style={{ marginLeft: 6, fontSize: 11, color: "#94a3b8" }}>(edited)</span>)}
                      </td>
                      <td><button className="md-btn md-btn-secondary md-btn-sm" onClick={() => setEditModal({ mode: "edit", employeeId: a.user_id, employeeName: a.user_name, date: a.date, record: a })}>✏️ Edit</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12, marginTop: 16, paddingTop: 16, borderTop: "1px solid #f1f5f9" }}>
              <div style={{ fontSize: 13, color: "#64748b" }}>Showing {pageStart + 1}–{Math.min(pageStart + ATTENDANCE_PAGE_SIZE, filtered.length)} of {filtered.length} records</div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <button type="button" className="md-btn md-btn-secondary md-btn-sm" onClick={() => setCurrentPage((p) => Math.max(1, p - 1))} disabled={safePage === 1}>← Prev</button>
                {Array.from({ length: totalPages }, (_, i) => i + 1)
                  .filter((p) => p === 1 || p === totalPages || Math.abs(p - safePage) <= 1)
                  .reduce((acc, p) => { if (acc.length > 0 && p - acc[acc.length - 1] > 1) acc.push("…"); acc.push(p); return acc; }, [])
                  .map((p, idx) => p === "…" ? (<span key={`ellipsis-${idx}`} style={{ padding: "0 4px", color: "#94a3b8", fontSize: 13 }}>…</span>) : (<button key={p} type="button" className={`md-btn md-btn-sm ${p === safePage ? "md-btn-primary" : "md-btn-secondary"}`} onClick={() => setCurrentPage(p)}>{p}</button>))}
                <button type="button" className="md-btn md-btn-secondary md-btn-sm" onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))} disabled={safePage === totalPages}>Next →</button>
              </div>
            </div>
          </>
        )}
      </div>

      {selectedEmployee && (<MonthlyAttendanceModal employee={selectedEmployee} onClose={() => setSelectedEmployee(null)} onGlobalRefresh={refreshEverything} />)}
      {editModal && (<EditAttendanceModal employees={allEmployees} fixedEmployeeId={editModal.mode === "edit" ? editModal.employeeId : null} fixedEmployeeName={editModal.mode === "edit" ? editModal.employeeName : ""} fixedDate={editModal.mode === "edit" ? editModal.date : null} existingRecord={editModal.mode === "edit" ? editModal.record : null} onClose={() => setEditModal(null)} onSaved={() => { setEditModal(null); refreshEverything(); }} />)}
    </div>
  );
}

// ─── Work Reports Tab ─────────────────────────────────────────────────────────
function WorkReportsTab() {
  const [reports, setReports] = useState([]);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const url = filter === "all" ? `${API}/workreports/all` : `${API}/workreports/all?type=${filter}`;
    fetch(url, { headers: authHeaders() }).then((r) => r.json()).then((d) => setReports(d.reports || [])).finally(() => setLoading(false));
  }, [filter]);

  function handleDownload(id, filename) {
    const token = localStorage.getItem("token");
    fetch(`${API}/workreports/download/${id}`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.blob()).then((blob) => { const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url); });
  }

  function handleView(id) {
    const token = localStorage.getItem("token");
    fetch(`${API}/workreports/download/${id}`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => { if (!r.ok) throw new Error("Could not load file"); return r.blob(); }).then((blob) => { const url = window.URL.createObjectURL(blob); window.open(url, "_blank"); }).catch(() => {});
  }

  const filtered = reports.filter((r) => r.user_name?.toLowerCase().includes(search.toLowerCase()) || r.title?.toLowerCase().includes(search.toLowerCase()));

  return (
    <div>
      <div className="md-page-header">
        <div><h2 className="md-page-title">Work Reports</h2><p className="md-page-subtitle">All submitted employee reports</p></div>
      </div>

      <div className="md-grid-3">
        {[{ label: "Total Reports", value: reports.length, color: "blue" }, { label: "Weekly Reports", value: reports.filter(r => r.report_type === "weekly").length, color: "green" }, { label: "Monthly Reports", value: reports.filter(r => r.report_type === "monthly").length, color: "orange" }].map((s) => (
          <div key={s.label} className={`md-stat-card ${s.color}`}><div className="md-stat-value">{s.value}</div><div className="md-stat-label">{s.label}</div></div>
        ))}
      </div>

      <div className="md-card">
        <div className="md-toolbar">
          <div className="md-filter-group">
            {["all", "weekly", "monthly"].map((f) => (<button key={f} className={`md-filter-btn${filter === f ? " active" : ""}`} onClick={() => setFilter(f)}>{f.charAt(0).toUpperCase() + f.slice(1)}</button>))}
          </div>
          <input className="md-search-input" placeholder="Search by employee or title…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>

        {loading ? <div className="md-loading">⏳ Loading reports…</div> : filtered.length === 0 ? (<div className="md-empty"><div className="md-empty-icon">📄</div>No reports found.</div>) : (
          <div className="md-table-wrap">
            <table className="md-table">
              <thead><tr><th>#</th><th>Employee</th><th>Type</th><th>Period</th><th>Title</th><th>Submitted</th><th>Actions</th></tr></thead>
              <tbody>
                {filtered.map((r, i) => (
                  <tr key={r.id}>
                    <td style={{ color: "#94a3b8", fontSize: 12 }}>{i + 1}</td>
                    <td><div style={{ fontWeight: 500 }}>{r.user_name}</div><div style={{ fontSize: 12, color: "#94a3b8" }}>{r.user_email}</div></td>
                    <td><span className="md-badge" style={{ background: r.report_type === "weekly" ? "#dbeafe" : "#fef9c3", color: r.report_type === "weekly" ? "#1d4ed8" : "#854d0e" }}>{r.report_type === "weekly" ? "Weekly" : "Monthly"}</span></td>
                    <td>{r.period_label}</td>
                    <td>{r.title}</td>
                    <td style={{ fontSize: 12, color: "#64748b" }}>{r.submitted_at}</td>
                    <td><div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}><button className="md-btn md-btn-secondary md-btn-sm" onClick={() => handleView(r.id)}>👁 View</button><button className="md-btn md-btn-info md-btn-sm" onClick={() => handleDownload(r.id, r.pdf_filename)}>⬇ Download</button></div></td>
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

// ─── Employee Detail Modal ─────────────────────────────────────────────────────
function EmployeeDetailModal({ empId, onClose }) {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    setLoading(true);
    fetch(`${API}/profile/employee/${empId}`, { headers: authHeaders() }).then((r) => r.json()).then((d) => { setProfile(d); setLoading(false); }).catch(() => { setMsg("Failed to load employee details."); setLoading(false); });
  }, [empId]);

  function handleDocView(endpoint) {
    fetch(`${API}${endpoint}`, { headers: authHeadersNoContentType() }).then((r) => { if (!r.ok) throw new Error("not found"); return r.blob(); }).then((blob) => { const url = window.URL.createObjectURL(blob); window.open(url, "_blank"); }).catch(() => setMsg("Document not available."));
  }

  const initials = profile?.name ? profile.name.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2) : "U";
  const fields = profile ? [
    { icon: "✉", label: "Email", value: profile.email }, { icon: "📞", label: "Mobile Number", value: profile.phone || "—" },
    { icon: "🚨", label: "Emergency Number", value: profile.emergency_number || "—" }, { icon: "🩸", label: "Blood Group", value: profile.blood_group || "—" },
    { icon: "📍", label: "Location", value: profile.location || "—" }, { icon: "🏢", label: "Department", value: profile.department || "—" },
    { icon: "💼", label: "Designation", value: profile.designation || "—" }, { icon: "📋", label: "Role", value: profile.role },
    { icon: "📅", label: "Joining Date", value: profile.joining_date || "—" }, { icon: "🆔", label: "Employee ID", value: profile.employee_id },
    { icon: "✅", label: "Status", value: profile.is_active ? "Active" : "Deactivated" },
  ] : [];

  return (
    <div className="md-modal-overlay" onClick={onClose}>
      <div className="md-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 640 }}>
        <div className="md-modal-header">
          <div><h3 style={{ margin: 0, color: "#0f172a" }}>🗂️ Employee Profile</h3><p style={{ margin: "4px 0 0", color: "#64748b", fontSize: 13 }}>Full employee details</p></div>
          <button className="md-modal-close" onClick={onClose}>×</button>
        </div>

        {loading ? (<div className="md-loading">⏳ Loading employee details…</div>) : !profile ? (<div className="md-empty"><div className="md-empty-icon">⚠️</div>{msg || "Could not load employee."}</div>) : (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 18, marginBottom: 20, paddingBottom: 18, borderBottom: "1px solid #f1f5f9", flexWrap: "wrap" }}>
              {profile.profile_image ? (<img src={`data:image/jpeg;base64,${profile.profile_image}`} alt="avatar" className="md-profile-avatar" />) : (<div className="md-profile-avatar-placeholder">{initials}</div>)}
              <div><div style={{ fontSize: 19, fontWeight: 700, color: "#0f172a" }}>{profile.name}</div><div style={{ fontSize: 13, color: "#64748b" }}>{profile.email}</div><span className={`md-badge ${profile.role}`} style={{ marginTop: 6 }}>{profile.role}</span></div>
            </div>

            <div className="md-emp-detail-grid">
              {fields.map((f) => (<div key={f.label} className="profile-info-card md-emp-detail-item"><span className="md-emp-detail-icon">{f.icon}</span><div><div className="md-emp-detail-label">{f.label}</div><div className="md-emp-detail-value">{f.value}</div></div></div>))}
            </div>

            <div className="md-card" style={{ marginTop: 16, marginBottom: 0, boxShadow: "none", border: "1px solid #f1f5f9" }}>
              <div className="md-card-title">🪪 Identity Documents</div>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                <div className="md-doc-row">
                  <div><div style={{ fontWeight: 600, fontSize: 14 }}>Aadhar Card</div><div style={{ fontSize: 12, color: "#94a3b8" }}>{profile.aadhar_uploaded ? profile.aadhar_filename : "Not uploaded"}</div></div>
                  <button className="md-btn md-btn-info md-btn-sm" disabled={!profile.aadhar_uploaded} onClick={() => handleDocView(`/profile/employee/${profile.id}/view-aadhar`)}>👁 View</button>
                </div>
                <div className="md-doc-row">
                  <div><div style={{ fontWeight: 600, fontSize: 14 }}>PAN Card</div><div style={{ fontSize: 12, color: "#94a3b8" }}>{profile.pan_uploaded ? profile.pan_filename : "Not uploaded"}</div></div>
                  <button className="md-btn md-btn-info md-btn-sm" disabled={!profile.pan_uploaded} onClick={() => handleDocView(`/profile/employee/${profile.id}/view-pan`)}>👁 View</button>
                </div>
              </div>
              {msg && <p style={{ color: "#991b1b", fontSize: 13, marginTop: 10, marginBottom: 0 }}>{msg}</p>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ─── Employee Data Tab ─────────────────────────────────────────────────────────
function EmployeeDataTab({ allEmployees }) {
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [selectedId, setSelectedId] = useState(null);

  const filtered = allEmployees.filter((e) => {
    const matchSearch = e.name?.toLowerCase().includes(search.toLowerCase()) || e.email?.toLowerCase().includes(search.toLowerCase()) || (e.department || "").toLowerCase().includes(search.toLowerCase());
    const matchRole = roleFilter === "all" || e.role === roleFilter;
    return matchSearch && matchRole;
  });

  return (
    <div>
      <div className="md-page-header">
        <div><h2 className="md-page-title">Employee Data</h2><p className="md-page-subtitle">{allEmployees.length} employees · Click "View Profile" for full details</p></div>
      </div>

      <div className="md-card">
        <div className="md-toolbar">
          <div className="md-filter-group">
            {["all", "employee", "manager", "admin"].map((r) => (<button key={r} className={`md-filter-btn${roleFilter === r ? " active" : ""}`} onClick={() => setRoleFilter(r)}>{r.charAt(0).toUpperCase() + r.slice(1)}</button>))}
          </div>
          <input className="md-search-input" placeholder="Search name, email, department…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>

        {filtered.length === 0 ? (<div className="md-empty"><div className="md-empty-icon">🗂️</div>No employees found.</div>) : (
          <div className="md-table-wrap">
            <table className="md-table">
              <thead><tr><th>Employee</th><th>Email</th><th>Department</th><th>Designation</th><th>Role</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {filtered.map((e) => (
                  <tr key={e.id}>
                    <td style={{ fontWeight: 500 }}>{e.name}</td>
                    <td style={{ color: "#64748b", fontSize: 13 }}>{e.email}</td>
                    <td>{e.department || "—"}</td>
                    <td>{e.designation || "—"}</td>
                    <td><span className={`md-badge ${e.role}`}>{e.role}</span></td>
                    <td><span className={`md-badge ${e.is_active ? "present" : "absent"}`}>{e.is_active ? "Active" : "Inactive"}</span></td>
                    <td><button className="md-btn md-btn-info md-btn-sm" onClick={() => setSelectedId(e.id)}>👁 View Profile</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedId && (<EmployeeDetailModal empId={selectedId} onClose={() => setSelectedId(null)} />)}
    </div>
  );
}

// ─── CopperBook Detail Modal ──────────────────────────────────────────────────
function CopperBookDetailModal({ requestId, onClose }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`${API}/copperbook/${requestId}`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((d) => { setDetail(d); setLoading(false); })
      .catch(() => setLoading(false));
  }, [requestId]);

  function downloadAttachment(a) {
    const token = localStorage.getItem("token");
    fetch(`${API}/copperbook/attachment/${a.id}`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => { if (!r.ok) throw new Error("not found"); return r.blob(); })
      .then((blob) => {
        const url = window.URL.createObjectURL(blob);
        const el = document.createElement("a");
        el.href = url;
        el.download = a.filename || "attachment";
        el.click();
        window.URL.revokeObjectURL(url);
      })
      .catch(() => alert("Could not download attachment."));
  }

  return (
    <div className="md-modal-overlay" onClick={onClose}>
      <div className="md-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 800 }}>
        <div className="md-modal-header">
          <div>
            <h3 style={{ margin: 0, color: "#0f172a" }}>
              {loading ? "Loading…" : (detail?.request_number || "CopperBook Request")}
            </h3>
            {detail && (
              <p style={{ margin: "4px 0 0", color: "#64748b", fontSize: 13 }}>
                {detail.department} department · submitted by {detail.raised_by_name}
              </p>
            )}
          </div>
          <button className="md-modal-close" onClick={onClose}>×</button>
        </div>

        {loading ? (
          <div className="md-loading">⏳ Loading request…</div>
        ) : !detail ? (
          <div className="md-empty"><div className="md-empty-icon">⚠️</div>Could not load this request.</div>
        ) : (
          <>
            {detail.is_deleted && (
              <div style={{ margin: "0 0 20px", padding: "16px", borderRadius: 10, background: "#fef2f2", border: "1px solid #fecaca", color: "#991b1b" }}>
                <div style={{ fontWeight: 700, marginBottom: 12, fontSize: 16, display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ fontSize: 20 }}>⚠️</span> This request has been deleted
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, fontSize: 13, marginBottom: 16 }}>
                  <div><b>Deleted By:</b> {detail.deleted_by || "—"}</div>
                  <div><b>Deleted On:</b> {detail.deleted_at ? fmtDateTime(detail.deleted_at) : "—"}</div>
                </div>
                <div style={{ padding: "12px 14px", background: "#fee2e2", borderRadius: 8, marginBottom: 16, fontSize: 14 }}>
                  <div style={{ fontWeight: 600, marginBottom: 4, fontSize: 12, textTransform: "uppercase", letterSpacing: 0.5, opacity: 0.8 }}>Reason for deletion</div>
                  <div>{detail.deletion_remarks || "No specific reason provided by Finance."}</div>
                </div>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8, borderBottom: "1px solid #fca5a5", paddingBottom: 6, textTransform: "uppercase", letterSpacing: 0.5 }}>
                  Deleted Request Data Summary
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, fontSize: 13 }}>
                  <div><b>Amount:</b> {resolveAmount(detail) != null ? fmtMoney(resolveAmount(detail)) : "—"}</div>
                  <div><b>Category:</b> {detail.category || "—"}</div>
                  <div style={{ gridColumn: "1 / -1" }}><b>Purpose:</b> {detail.purpose || "—"}</div>
                </div>
              </div>
            )}

            <div className="md-form-grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
              <div>
                <div style={{ fontSize: 12, color: "#64748b", marginBottom: 4 }}>Status</div>
                <span className="md-badge" style={{ background: `${STATUS_COLOR[detail.status] || "#64748b"}20`, color: STATUS_COLOR[detail.status] || "#64748b", fontWeight: 600, padding: "4px 12px", borderRadius: 12 }}>
                  {STATUS_LABEL[detail.status] || detail.status}
                </span>
              </div>
              <div>
                <div style={{ fontSize: 12, color: "#64748b", marginBottom: 4 }}>Amount</div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{resolveAmount(detail) != null ? fmtMoney(resolveAmount(detail)) : "—"}</div>
              </div>
              <div>
                <div style={{ fontSize: 12, color: "#64748b", marginBottom: 4 }}>Reference Date</div>
                <div style={{ fontSize: 14 }}>{detail.reference_date ? fmtDate(detail.reference_date) : "—"}</div>
              </div>
              <div>
                <div style={{ fontSize: 12, color: "#64748b", marginBottom: 4 }}>Created</div>
                <div style={{ fontSize: 14 }}>{fmtDate(detail.created_at)}</div>
              </div>
            </div>

            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 12, color: "#64748b", marginBottom: 4 }}>Purpose</div>
              <div style={{ fontSize: 14 }}>{detail.purpose}</div>
            </div>

            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 12, color: "#64748b", marginBottom: 4 }}>Description</div>
              <div style={{ background: "#f8fafc", padding: 12, borderRadius: 8, fontSize: 14 }}>{detail.description}</div>
            </div>

            {detail.attachments && detail.attachments.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 12, color: "#64748b", marginBottom: 4 }}>Attachments</div>
                <ul style={{ marginTop: 6, paddingLeft: 18 }}>
                  {detail.attachments.map((a) => (
                    <li key={a.id}>
                      <button style={{ background: "none", border: "none", cursor: "pointer", color: "#2563eb", fontSize: 14 }} onClick={() => downloadAttachment(a)}>
                        📎 {a.filename}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ─── Notifications Tab ────────────────────────────────────────────────────────
function NotificationsTab({ onRead }) {
  const [notifs, setNotifs] = useState([]);
  const [loading, setLoading] = useState(true);
  
  // ✅ State to hold the selected CopperBook ID for the popup
  const [selectedRequestId, setSelectedRequestId] = useState(null);

  function fetchNotifs() {
    setLoading(true);
    fetch(`${API}/notifications/my`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((d) => { setNotifs(d.notifications || []); onRead(); setLoading(false); });
  }

  useEffect(() => { fetchNotifs(); }, []);

  function markRead(id) {
    fetch(`${API}/notifications/read/${id}`, { method: "PUT", headers: authHeaders() })
      .then(() => setNotifs((prev) => prev.map((n) => n.id === id ? { ...n, is_read: true } : n)));
  }

  function markAllRead() {
    fetch(`${API}/notifications/read-all`, { method: "PUT", headers: authHeaders() })
      .then(() => { setNotifs((prev) => prev.map((n) => ({ ...n, is_read: true }))); onRead(); });
  }

  // ✅ Open the modal directly on this page
  function handleView(n) {
    if (!n.is_read) markRead(n.id);
    setSelectedRequestId(n.related_id);
  }

  const unread = notifs.filter((n) => !n.is_read).length;

  return (
    <div>
      <div className="md-page-header">
        <div>
                         <h2 className="md-page-title">Notifications</h2>
              <p className="md-page-subtitle">{unread} unread</p>
            </div>
            {unread > 0 && (
              <button className="md-btn md-btn-secondary" onClick={markAllRead}>✓ Mark All as Read</button>
            )}
          </div>

          <div className="md-card">
            {loading ? (
              <div className="md-loading">⏳ Loading notifications…</div>
            ) : notifs.length === 0 ? (
              <div className="md-empty"><div className="md-empty-icon">🔔</div>No notifications.</div>
            ) : notifs.map((n) => {
              const isCopperBook = n.related_type === "copperbook" && n.related_id;
              const isDeleted = n.message.toLowerCase().includes("deleted");

              return (
                <div key={n.id} className={`md-notif-item ${n.is_read ? "read" : "unread"}`} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flex: 1 }}>
                    {!n.is_read && <div className="md-notif-dot" />}
                    <p style={{ margin: 0, color: n.is_read ? "#555" : "#1a1a1a", fontSize: 14 }}>{n.message}</p>
                  </div>
                  
                  <div style={{ display: "flex", gap: 8 }}>
                    {isCopperBook && (
                      <button 
                        className="md-btn md-btn-info md-btn-sm" 
                        onClick={() => handleView(n)}
                        style={{
                          background: isDeleted ? "#fef2f2" : "#eff6ff",
                          color: isDeleted ? "#991b1b" : "#2563eb",
                          border: isDeleted ? "1px solid #fecaca" : "1px solid #bfdbfe",
                        }}
                      >
                        {isDeleted ? "View Deleted Data" : "View Request"}
                      </button>
                    )}
                    {!n.is_read && (
                      <button className="md-btn md-btn-secondary md-btn-sm" onClick={() => markRead(n.id)}>Mark Read</button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* ✅ THIS IS THE MODAL THAT OPENS RIGHT HERE ON THE NOTIFICATION PAGE */}
          {selectedRequestId && (
            <CopperBookDetailModal requestId={selectedRequestId} onClose={() => setSelectedRequestId(null)} />
          )}
        </div>
      );
    }

    // ─── Profile Tab ─────────────────────────────────────────────────────────────
    function ProfileTab() {
      const [profile, setProfile] = useState(null);
      const [form, setForm] = useState({});
      const [editing, setEditing] = useState(false);
      const [msg, setMsg] = useState({ text: "", ok: true });

      useEffect(() => {
        fetch(`${API}/profile/me`, { headers: authHeaders() }).then((r) => r.json())
          .then((d) => { setProfile(d); setForm({ name: d.name, phone: d.phone || "", location: d.location || "" }); });
      }, []);

      function handleSave() {
        fetch(`${API}/profile/update`, { method: "PUT", headers: authHeaders(), body: JSON.stringify(form) })
          .then((r) => r.json()).then((d) => {
            if (d.error) setMsg({ text: d.error, ok: false });
            else { setMsg({ text: "Profile updated!", ok: true }); setEditing(false); setProfile({ ...profile, ...form }); }
          });
      }

      if (!profile) return <div className="md-loading">⏳ Loading profile…</div>;

      const initials = profile.name?.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2);

      return (
        <div>
          <div className="md-page-header">
            <div>
              <h2 className="md-page-title">My Profile</h2>
              <p className="md-page-subtitle">Manage your personal information</p>
            </div>
          </div>

          <div className="md-card" style={{ maxWidth: 700 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 20, marginBottom: 28, paddingBottom: 20, borderBottom: "1px solid #f1f5f9", flexWrap: "wrap" }}>
              <div className="md-profile-avatar-placeholder">{initials}</div>
              <div>
                <div style={{ fontSize: 20, fontWeight: 700, color: "#0f172a" }}>{profile.name}</div>
                <div style={{ fontSize: 13, color: "#64748b" }}>{profile.email}</div>
                <span className={`md-badge ${profile.role}`} style={{ marginTop: 6 }}>{profile.role}</span>
              </div>
              {!editing && (
                <button className="md-btn md-btn-secondary" style={{ marginLeft: "auto" }} onClick={() => setEditing(true)}>✏️ Edit</button>
              )}
            </div>

            {msg.text && <div className={`md-alert ${msg.ok ? "md-alert-success" : "md-alert-error"}`}>{msg.text}</div>}

            <div className="md-form-grid">
              {["name", "phone", "location"].map((field) => (
                <div key={field} className="md-form-group">
                  <label className="md-label">{field.charAt(0).toUpperCase() + field.slice(1)}</label>
                  {editing ? (
                    <input className="md-input" value={form[field]} onChange={(e) => setForm({ ...form, [field]: e.target.value })} />
                  ) : (
                    <div style={{ padding: "8px 0", fontSize: 15, color: "#1e293b", fontWeight: 500, borderBottom: "1px solid #f1f5f9" }}>{profile[field] || "—"}</div>
                  )}
                </div>
              ))}
              <div className="md-form-group">
                <label className="md-label">Email</label>
                <div style={{ padding: "8px 0", fontSize: 15, color: "#64748b", borderBottom: "1px solid #f1f5f9" }}>{profile.email}</div>
              </div>
            </div>

            {editing && (
              <div style={{ marginTop: 20, display: "flex", gap: 10 }}>
                <button className="md-btn md-btn-primary" onClick={handleSave}>Save Changes</button>
                <button className="md-btn md-btn-secondary" onClick={() => setEditing(false)}>Cancel</button>
              </div>
            )}
          </div>
        </div>
      );
    }

    // ─── Main ─────────────────────────────────────────────────────────────────────
    const ManagerDashboard = () => {
      const { user, logout } = useContext(AuthContext);
      const [active, setActive] = useState("dashboard");
      const [leaves, setLeaves] = useState([]);
      const [allEmployees, setAllEmployees] = useState([]);
      const [allAttendance, setAllAttendance] = useState([]);
      const [unreadCount, setUnreadCount] = useState(0);
      const [sidebarOpen, setSidebarOpen] = useState(false);

      const fetchAll = useCallback(() => {
        fetch(`${API}/leave/all`, { headers: authHeaders() })
          .then((r) => r.json()).then((d) => setLeaves(d.leaves || []));
        fetch(`${API}/notifications/my`, { headers: authHeaders() })
          .then((r) => r.json()).then((d) =>
            setUnreadCount((d.notifications || []).filter((n) => !n.is_read).length)
          );
        fetch(`${API}/attendance/all`, { headers: authHeaders() })
          .then((r) => r.json()).then((d) => setAllAttendance(d.attendance || []));
        fetch(`${API}/auth/employees`, { headers: authHeaders() })
          .then((r) => r.json()).then((d) => setAllEmployees(d.employees || []));
      }, []);

      useEffect(() => { fetchAll(); }, [active]);

      useEffect(() => {
        function handleResize() {
          if (window.innerWidth > 768) setSidebarOpen(false);
        }
        window.addEventListener("resize", handleResize);
        return () => window.removeEventListener("resize", handleResize);
      }, []);

      function handleLeaveAction(id, status) {
        fetch(`${API}/leave/update/${id}`, { method: "PUT", headers: authHeaders(), body: JSON.stringify({ status }) })
          .then(() => fetchAll());
      }

      const activeLabel =
        {
          dashboard: "Dashboard", users: "User Management", leaves: "Leave Requests", attendance: "Team Attendance",
          workreports: "Work Reports", tickets: "Tickets", employeedata: "Employee Data", notifications: "Notifications",
          register: "Register Employee", profile: "Profile",
        }[active] || "";

      return (
        <div className="md-layout">
          <div className="md-mobile-topbar">
            <img src={LOGO_SRC} alt="Primaria logo" className="md-mobile-topbar-logo" />
            <span className="md-mobile-topbar-title">{activeLabel}</span>
            <button
              className="md-mobile-menu-btn"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
            >
              ☰
            </button>
          </div>

          <div
            className={`md-sidebar-overlay${sidebarOpen ? " md-sidebar-overlay--visible" : ""}`}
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

          <main className="md-main">
            {active === "dashboard"    && <DashboardTab user={user} leaves={leaves} allEmployees={allEmployees} allAttendance={allAttendance} />}
            {active === "users"        && <UserManagementTab allUsers={allEmployees} onRefresh={fetchAll} />}
            {active === "leaves"       && <LeavesTab leaves={leaves} onAction={handleLeaveAction} />}
            {active === "attendance"   && <AttendanceTab allEmployees={allEmployees} onGlobalRefresh={fetchAll} />}
            {active === "workreports"  && <WorkReportsTab />}
            {active === "tickets"      && <TicketManagement user={user} allEmployees={allEmployees} />}
            {active === "employeedata" && <EmployeeDataTab allEmployees={allEmployees} />}
            {active === "notifications" && <NotificationsTab onRead={fetchAll} />}
            {active === "register"     && <RegisterEmployeeTab />}
            {active === "profile"      && <ProfileTab />}
          </main>
        </div>
      );
    };

    export default ManagerDashboard;
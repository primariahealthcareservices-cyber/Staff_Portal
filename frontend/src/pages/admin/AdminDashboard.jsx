import { useState, useEffect, useContext, useCallback } from "react";
import { AuthContext } from "../../context/AuthContext";
import TicketManagement from "../shared/TicketManagement";
import "./AdminDashboard.css";

const API = "http://localhost:5000/api";
const LOGO_SRC = "/primaria.png";

// Departments hidden from the "Employees by Department" chart
const EXCLUDED_DEPARTMENTS = ["IT Development", "IT Team"];

function authHeaders() {
  const token = localStorage.getItem("token");
  return { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
}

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
    { key: "dashboard",    label: "Dashboard",         icon: "🏠" },
    { key: "users",        label: "User Management",   icon: "👥" },
    { key: "leaves",       label: "Leave Requests",    icon: "📋" },
    { key: "attendance",   label: "All Attendance",    icon: "📅" },
    { key: "workreports",  label: "Work Reports",      icon: "📊" },
    { key: "tickets",      label: "Tickets",           icon: "🎫" },
    { key: "register",     label: "Register Employee", icon: "➕" },
    { key: "notifications",label: "Notifications",     icon: "🔔", badge: unreadCount },
    { key: "profile",      label: "Profile",           icon: "👤" },
  ];

  return (
    <div className={`ad-sidebar${open ? " ad-sidebar--open" : ""}`}>
      <div className="ad-sidebar-brand">
        <img src={LOGO_SRC} alt="Primaria logo" className="ad-sidebar-logo" />
        <div className="ad-sidebar-brand-text">
          <div className="ad-sidebar-brand-title">Primaria</div>
          <div className="ad-sidebar-brand-sub">Admin Panel</div>
        </div>
        <button className="ad-sidebar-close-btn" onClick={onClose} aria-label="Close menu">✕</button>
      </div>

      <div className="ad-sidebar-section">Navigation</div>
      <nav>
        {links.map((l) => (
          <div key={l.key} className={`ad-nav-link${active === l.key ? " active" : ""}`} onClick={() => { setActive(l.key); onClose(); }}>
            <span className="nav-icon">{l.icon}</span>
            <span style={{ flex: 1 }}>{l.label}</span>
            {l.badge > 0 && <span className="ad-badge-dot">{l.badge}</span>}
          </div>
        ))}
      </nav>

      <div className="ad-sidebar-footer">
        <div className="ad-logout-btn" onClick={onLogout}>
          <span className="nav-icon">🚪</span> Logout
        </div>
      </div>
    </div>
  );
}

// ─── Dashboard Tab ────────────────────────────────────────────────────────────
function DashboardTab({ user, leaves, attendance, allUsers }) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const pending      = leaves.filter((l) => l.status === "pending").length;
  const todayPresent = attendance.filter((a) => a.date === todayStr && a.status === "present").length;
  const totalUsers   = allUsers.length;
  const totalEmployees = allUsers.filter((u) => u.role === "employee").length;
  const totalManagers  = allUsers.filter((u) => u.role === "manager").length;
  const todayAbsent    = totalEmployees - todayPresent;

  const deptMap = {};
  allUsers.forEach((u) => {
    const dept = u.department || "Unassigned";
    if (EXCLUDED_DEPARTMENTS.includes(dept)) return; // skip excluded departments
    deptMap[dept] = (deptMap[dept] || 0) + 1;
  });
  const depts = Object.entries(deptMap).sort((a, b) => b[1] - a[1]);
  const maxDept = depts[0]?.[1] || 1;

  const thisMonth = todayStr.slice(0, 7);
  const monthRecords = attendance.filter((a) => a.date.startsWith(thisMonth));
  const monthPresent = monthRecords.filter((a) => a.status === "present").length;
  const attendanceRate = monthRecords.length > 0 ? Math.round((monthPresent / monthRecords.length) * 100) : 0;

  return (
    <div>
      <div className="ad-page-header">
        <div>
          <h2 className="ad-page-title">Admin Dashboard</h2>
          <p className="ad-page-subtitle">
            Welcome back, <strong>{user?.name}</strong> ·{" "}
            {new Date().toLocaleDateString("en-IN", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}
          </p>
        </div>
      </div>

      <div className="ad-stats-grid">
        <div className="ad-stat-card blue">
          <div className="ad-stat-icon blue">👥</div>
          <div className="ad-stat-value">{totalUsers}</div>
          <div className="ad-stat-label">Total Users</div>
        </div>
        <div className="ad-stat-card green">
          <div className="ad-stat-icon green">✅</div>
          <div className="ad-stat-value">{todayPresent}</div>
          <div className="ad-stat-label">Present Today</div>
        </div>
        <div className="ad-stat-card red">
          <div className="ad-stat-icon red">❌</div>
          <div className="ad-stat-value">{todayAbsent}</div>
          <div className="ad-stat-label">Absent Today</div>
        </div>
        <div className="ad-stat-card orange">
          <div className="ad-stat-icon orange">⏳</div>
          <div className="ad-stat-value">{pending}</div>
          <div className="ad-stat-label">Pending Leaves</div>
        </div>
      </div>

      <div className="ad-stats-grid-6">
        <div className="ad-stat-card purple">
          <div className="ad-stat-icon purple">🧑‍💼</div>
          <div className="ad-stat-value">{totalEmployees}</div>
          <div className="ad-stat-label">Employees</div>
        </div>
        <div className="ad-stat-card teal">
          <div className="ad-stat-icon teal">🛡️</div>
          <div className="ad-stat-value">{totalManagers}</div>
          <div className="ad-stat-label">Managers</div>
        </div>
        <div className="ad-stat-card green">
          <div className="ad-stat-icon green">📈</div>
          <div className="ad-stat-value">{attendanceRate}%</div>
          <div className="ad-stat-label">Attendance Rate (This Month)</div>
        </div>
      </div>

      <div className="ad-grid-2">
        <div className="ad-card">
          <div className="ad-card-title">🏢 Employees by Department</div>
          {depts.length === 0 ? (
            <div className="ad-empty"><div className="ad-empty-icon">📂</div>No departments found.</div>
          ) : depts.map(([dept, count]) => (
            <div className="ad-dept-bar" key={dept}>
              <span className="ad-dept-bar-label">{dept}</span>
              <div className="ad-dept-bar-track">
                <div className="ad-dept-bar-fill" style={{ width: `${(count / maxDept) * 100}%` }} />
              </div>
              <span className="ad-dept-bar-count">{count}</span>
            </div>
          ))}
        </div>

        <div className="ad-card">
          <div className="ad-card-title">📋 Pending Leave Requests</div>
          {leaves.filter((l) => l.status === "pending").length === 0 ? (
            <div className="ad-empty"><div className="ad-empty-icon">✅</div>No pending requests.</div>
          ) : (
            <div className="ad-table-wrap">
              <table className="ad-table">
                <thead><tr><th>Employee</th><th>Type</th><th>From</th><th>To</th></tr></thead>
                <tbody>
                  {leaves.filter((l) => l.status === "pending").slice(0, 6).map((l) => (
                    <tr key={l.id}>
                      <td style={{ fontWeight: 500 }}>{l.user_name}</td>
                      <td><span className="ad-badge pending">{l.leave_type}</span></td>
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

      <div className="ad-card">
        <div className="ad-card-title">📅 Today's Attendance — {todayStr}</div>
        {attendance.filter((a) => a.date === todayStr).length === 0 ? (
          <div className="ad-empty"><div className="ad-empty-icon">📭</div>No records for today yet.</div>
        ) : (
          <div className="ad-table-wrap">
            <table className="ad-table">
              <thead><tr><th>Employee</th><th>Email</th><th>Status</th></tr></thead>
              <tbody>
                {attendance.filter((a) => a.date === todayStr).map((a) => (
                  <tr key={a.id}>
                    <td style={{ fontWeight: 500 }}>{a.user_name}</td>
                    <td style={{ color: "#64748b", fontSize: 13 }}>{a.user_email}</td>
                    <td><span className={`ad-badge ${a.status}`}>{a.status === "present" ? "✓ Present" : "✗ Absent"}</span></td>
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

  async function changeRole(userId, newRole) {
    try {
      const res = await fetch(`${API}/auth/users/${userId}/role`, { method: "PUT", headers: authHeaders(), body: JSON.stringify({ role: newRole }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMsg({ text: "Role updated successfully.", ok: true });
      onRefresh();
    } catch (err) { setMsg({ text: err.message, ok: false }); }
  }

  return (
    <div>
      <div className="ad-page-header">
        <div>
          <h2 className="ad-page-title">User Management</h2>
          <p className="ad-page-subtitle">{allUsers.length} total users in the system</p>
        </div>
      </div>

      {msg.text && (<div className={`ad-alert ${msg.ok ? "ad-alert-success" : "ad-alert-error"}`} style={{ marginBottom: 16 }}>{msg.text}</div>)}

      <div className="ad-card">
        <div className="ad-toolbar">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input className="ad-search-input" placeholder="Search name, email, department…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className="ad-select" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
              <option value="all">All Roles</option><option value="employee">Employee</option><option value="manager">Manager</option><option value="admin">Admin</option>
            </select>
            <select className="ad-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">All Status</option><option value="active">Active</option><option value="inactive">Inactive</option>
            </select>
          </div>
          <div style={{ fontSize: 13, color: "#64748b" }}>{filtered.length} users</div>
        </div>

        {filtered.length === 0 ? (
          <div className="ad-empty"><div className="ad-empty-icon">👤</div>No users match your filters.</div>
        ) : (
          <div className="ad-table-wrap">
            <table className="ad-table">
              <thead><tr><th>#</th><th>Name</th><th>Email</th><th>Department</th><th>Designation</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {filtered.map((u, i) => (
                  <tr key={u.id}>
                    <td style={{ color: "#94a3b8", fontSize: 12 }}>{i + 1}</td>
                    <td><div style={{ fontWeight: 500 }}>{u.name}</div><div style={{ fontSize: 11, color: "#94a3b8" }}>ID #{u.id}</div></td>
                    <td style={{ color: "#64748b", fontSize: 13 }}>{u.email}</td>
                    <td>{u.department || <span style={{ color: "#94a3b8" }}>—</span>}</td>
                    <td style={{ fontSize: 13 }}>{u.designation || <span style={{ color: "#94a3b8" }}>—</span>}</td>
                    <td>
                      <select className="ad-select" style={{ fontSize: 12, padding: "4px 8px" }} value={u.role} onChange={(e) => changeRole(u.id, e.target.value)}>
                        <option value="employee">Employee</option><option value="manager">Manager</option><option value="admin">Admin</option>
                      </select>
                    </td>
                    <td><span className={`ad-badge ${u.is_active ? "active" : "inactive"}`}>{u.is_active ? "Active" : "Inactive"}</span></td>
                    <td><button className={`ad-btn ad-btn-sm ${u.is_active ? "ad-btn-danger" : "ad-btn-success"}`} onClick={() => toggleActive(u.id, u.is_active)}>{u.is_active ? "Deactivate" : "Activate"}</button></td>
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
      <div className="ad-page-header">
        <div><h2 className="ad-page-title">Leave Requests</h2><p className="ad-page-subtitle">{leaves.length} total requests</p></div>
      </div>

      <div className="ad-card">
        <div className="ad-toolbar">
          <div className="ad-filter-group">
            {["all", "pending", "approved", "rejected"].map((f) => (
              <button key={f} className={`ad-filter-btn${filter === f ? " active" : ""}`} onClick={() => setFilter(f)}>
                {f.charAt(0).toUpperCase() + f.slice(1)} ({(f === "all" ? leaves : leaves.filter((l) => l.status === f)).length})
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="ad-empty"><div className="ad-empty-icon">📋</div>No records found.</div>
        ) : (
          <div className="ad-table-wrap">
            <table className="ad-table">
              <thead><tr><th>Employee</th><th>Type</th><th>From</th><th>To</th><th>Reason</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {filtered.map((l) => (
                  <tr key={l.id}>
                    <td><div style={{ fontWeight: 500 }}>{l.user_name}</div><div style={{ fontSize: 12, color: "#64748b" }}>{l.user_email}</div></td>
                    <td>{l.leave_type}</td><td>{l.from_date}</td><td>{l.to_date}</td>
                    <td style={{ maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.reason}</td>
                    <td><span className={`ad-badge ${l.status}`}>{l.status}</span></td>
                    <td>
                      {l.status === "pending" && (
                        <div style={{ display: "flex", gap: 6 }}>
                          <button className="ad-btn ad-btn-success ad-btn-sm" onClick={() => onAction(l.id, "approved")}>✓ Approve</button>
                          <button className="ad-btn ad-btn-danger ad-btn-sm" onClick={() => onAction(l.id, "rejected")}>✕ Reject</button>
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

function MonthlyAttendanceModal({ employee, onClose }) {
  const [records, setRecords] = useState([]);
  const [month, setMonth] = useState(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; });

  useEffect(() => {
    fetch(`${API}/attendance/employee/${employee.user_id}?month=${month}`, { headers: authHeaders() }).then((r) => r.json()).then((d) => setRecords(d.attendance || []));
  }, [employee.user_id, month]);

  const [year, mon] = month.split("-").map(Number);
  const daysInMonth = new Date(year, mon, 0).getDate();
  const firstDay    = new Date(year, mon - 1, 1).getDay();
  const today       = new Date().toISOString().split("T")[0];

  const dateMap = {};
  records.forEach((r) => { dateMap[r.date] = r.status; });
  const statusMap = {};
  records.forEach((r) => { statusMap[r.date] = r.status; });

  const now = new Date();
  const monthStats = computeMonthStatsMD(year, mon - 1, statusMap, now);
  const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  return (
    <div className="ad-modal-overlay" onClick={onClose}>
      <div className="ad-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ad-modal-header">
          <div><h3 style={{ margin: 0, color: "#0f172a" }}>📅 Monthly Attendance</h3><p style={{ margin: "4px 0 0", color: "#64748b", fontSize: 13 }}>{employee.user_name}</p></div>
          <button className="ad-modal-close" onClick={onClose}>×</button>
        </div>
        <div style={{ marginBottom: 16 }}><input type="month" className="ad-select" value={month} onChange={(e) => setMonth(e.target.value)} /></div>

        <div className="ad-attendance-summary" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 12 }}>
          <div className="ad-att-sum-card total"><div className="value">{monthStats.totalDays}</div><div className="label">Total Days</div></div>
          <div className="ad-att-sum-card present"><div className="value">{monthStats.present}</div><div className="label">Present</div></div>
          <div className="ad-att-sum-card" style={{ background: "#fef3e2", color: "#b45309" }}><div className="value">{monthStats.late}</div><div className="label">Late</div></div>
          <div className="ad-att-sum-card absent"><div className="value">{monthStats.absent}</div><div className="label">Absent</div></div>
          <div className="ad-att-sum-card rate"><div className="value">{monthStats.rate}%</div><div className="label">Attendance Rate</div></div>
        </div>

        <div className="ad-calendar-grid">
          {DAY_NAMES.map((d) => <div key={d} className="ad-cal-header">{d}</div>)}
          {Array.from({ length: firstDay }, (_, i) => <div key={`e${i}`} className="ad-cal-day empty" />)}
          {Array.from({ length: daysInMonth }, (_, i) => {
            const day = i + 1;
            const dateStr = `${month}-${String(day).padStart(2, "0")}`;
            const status = dateMap[dateStr];
            const { type } = getDayInfoMD(year, mon - 1, day, statusMap, now);
            const tooltip = type === "late" ? "Late" : type === "present" ? "Present" : type === "absent" ? (status ? "Absent" : "") : type === "sunday" ? "Sunday" : type === "today" ? "Today · not marked yet" : undefined;
            return (
              <div key={day} className="ad-cal-day" style={DAY_STYLE_MD[type]} title={tooltip}>
                {day}
                {type === "late" && <span style={{ fontSize: 9, marginLeft: 2 }}>•L</span>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ─── Attendance Tab ───────────────────────────────────────────────────────────
const ATTENDANCE_PAGE_SIZE = 25;

function AttendanceTab({ attendance, allUsers }) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("");
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);

  const filtered = attendance.filter((a) => {
    const matchSearch = a.user_name?.toLowerCase().includes(search.toLowerCase()) || a.user_email?.toLowerCase().includes(search.toLowerCase());
    const matchStatus = statusFilter === "all" || a.status === statusFilter;
    const matchDate   = !dateFilter || a.date === dateFilter;
    return matchSearch && matchStatus && matchDate;
  });

  useEffect(() => { setCurrentPage(1); }, [search, statusFilter, dateFilter, attendance.length]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / ATTENDANCE_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pageStart = (safePage - 1) * ATTENDANCE_PAGE_SIZE;
  const paginated = filtered.slice(pageStart, pageStart + ATTENDANCE_PAGE_SIZE);

  const activeMap = {};
  (allUsers || []).forEach((u) => { activeMap[u.id] = u.is_active; });

  const uniqueEmployees = [...new Map(attendance.map((r) => [r.user_id, r])).values()].sort((a, b) => {
    const aActive = activeMap[a.user_id] !== false;
    const bActive = activeMap[b.user_id] !== false;
    if (aActive !== bActive) return aActive ? -1 : 1;
    return 0;
  });

  function handleExport() {
    const token = localStorage.getItem("token");
    fetch(`${API}/attendance/export`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.blob()).then((blob) => {
      const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = "attendance_report.csv"; a.click(); URL.revokeObjectURL(url);
    });
  }

  return (
    <div>
      <div className="ad-page-header">
        <div><h2 className="ad-page-title">All Attendance</h2><p className="ad-page-subtitle">{attendance.length} total records</p></div>
        <button className="ad-btn ad-btn-export" onClick={handleExport}>⬇ Export CSV</button>
      </div>

      <div className="ad-card" style={{ marginBottom: 20 }}>
        <div className="ad-card-title">👥 Employees — Click "View" for Monthly Attendance</div>
        {uniqueEmployees.length === 0 ? (<div className="ad-empty"><div className="ad-empty-icon">👥</div>No employees found.</div>) : (
          <div className="ad-table-wrap">
            <table className="ad-table">
              <thead><tr><th>Employee</th><th>Email</th><th>Action</th></tr></thead>
              <tbody>
                {uniqueEmployees.map((emp) => (
                  <tr key={emp.user_id} style={activeMap[emp.user_id] === false ? { opacity: 0.6 } : undefined}>
                    <td style={{ fontWeight: 500 }}>{emp.user_name}{activeMap[emp.user_id] === false && (<span className="ad-badge inactive" style={{ marginLeft: 8, fontSize: 10 }}>Inactive</span>)}</td>
                    <td style={{ color: "#64748b", fontSize: 13 }}>{emp.user_email}</td>
                    <td><button className="ad-btn ad-btn-info ad-btn-sm" onClick={() => setSelectedEmployee(emp)}>📅 View Monthly</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="ad-card">
        <div className="ad-card-title">📋 All Attendance Records</div>
        <div className="ad-toolbar">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input className="ad-search-input" placeholder="Search employee…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <input type="date" className="ad-select" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} />
            <select className="ad-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">All Status</option><option value="present">Present</option><option value="late">Late</option><option value="absent">Absent</option>
            </select>
          </div>
          <div style={{ fontSize: 13, color: "#64748b" }}>{filtered.length} records</div>
        </div>

        {filtered.length === 0 ? (<div className="ad-empty"><div className="ad-empty-icon">📭</div>No records match your filters.</div>) : (
          <>
            <div className="ad-table-wrap">
              <table className="ad-table">
                <thead><tr><th>#</th><th>Employee</th><th>Email</th><th>Date</th><th>Status</th></tr></thead>
                <tbody>
                  {paginated.map((a, i) => (
                    <tr key={a.id}>
                      <td style={{ color: "#94a3b8", fontSize: 12 }}>{pageStart + i + 1}</td>
                      <td style={{ fontWeight: 500 }}>{a.user_name}</td>
                      <td style={{ color: "#64748b", fontSize: 13 }}>{a.user_email}</td>
                      <td>{a.date}</td>
                      <td><span className={`ad-badge ${a.status}`}>{a.status === "present" ? "✓ Present" : a.status === "late" ? "⏰ Late" : "✗ Absent"}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12, marginTop: 16, paddingTop: 16, borderTop: "1px solid #f1f5f9" }}>
              <div style={{ fontSize: 13, color: "#64748b" }}>Showing {pageStart + 1}–{Math.min(pageStart + ATTENDANCE_PAGE_SIZE, filtered.length)} of {filtered.length} records</div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <button type="button" className="ad-btn ad-btn-secondary ad-btn-sm" onClick={() => setCurrentPage((p) => Math.max(1, p - 1))} disabled={safePage === 1}>← Prev</button>
                {Array.from({ length: totalPages }, (_, i) => i + 1)
                  .filter((p) => p === 1 || p === totalPages || Math.abs(p - safePage) <= 1)
                  .reduce((acc, p) => { if (acc.length > 0 && p - acc[acc.length - 1] > 1) acc.push("…"); acc.push(p); return acc; }, [])
                  .map((p, idx) => p === "…" ? (<span key={`ellipsis-${idx}`} style={{ padding: "0 4px", color: "#94a3b8", fontSize: 13 }}>…</span>) : (<button key={p} type="button" className={`ad-btn ad-btn-sm ${p === safePage ? "ad-btn-primary" : "ad-btn-secondary"}`} onClick={() => setCurrentPage(p)}>{p}</button>))}
                <button type="button" className="ad-btn ad-btn-secondary ad-btn-sm" onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))} disabled={safePage === totalPages}>Next →</button>
              </div>
            </div>
          </>
        )}
      </div>

      {selectedEmployee && (<MonthlyAttendanceModal employee={selectedEmployee} onClose={() => setSelectedEmployee(null)} />)}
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
    fetch(`${API}/workreports/download/${id}`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.blob()).then((blob) => {
      const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
    });
  }

  function handleView(id) {
    const token = localStorage.getItem("token");
    fetch(`${API}/workreports/download/${id}`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => { if (!r.ok) throw new Error("Could not load file"); return r.blob(); }).then((blob) => {
      const url = window.URL.createObjectURL(blob); window.open(url, "_blank");
    }).catch(() => {});
  }

  const filtered = reports.filter((r) => r.user_name?.toLowerCase().includes(search.toLowerCase()) || r.title?.toLowerCase().includes(search.toLowerCase()));

  return (
    <div>
      <div className="ad-page-header">
        <div><h2 className="ad-page-title">Work Reports</h2><p className="ad-page-subtitle">All submitted employee reports</p></div>
      </div>

      <div className="ad-grid-3">
        {[
          { label: "Total Reports", value: reports.length, color: "blue" },
          { label: "Weekly Reports", value: reports.filter(r => r.report_type === "weekly").length, color: "purple" },
          { label: "Monthly Reports", value: reports.filter(r => r.report_type === "monthly").length, color: "orange" },
        ].map((s) => (<div key={s.label} className={`ad-stat-card ${s.color}`}><div className="ad-stat-value">{s.value}</div><div className="ad-stat-label">{s.label}</div></div>))}
      </div>

      <div className="ad-card">
        <div className="ad-toolbar">
          <div className="ad-filter-group">
            {["all", "weekly", "monthly"].map((f) => (<button key={f} className={`ad-filter-btn${filter === f ? " active" : ""}`} onClick={() => setFilter(f)}>{f.charAt(0).toUpperCase() + f.slice(1)}</button>))}
          </div>
          <input className="ad-search-input" placeholder="Search by employee or title…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>

        {loading ? (<div className="ad-loading">⏳ Loading reports…</div>) : filtered.length === 0 ? (<div className="ad-empty"><div className="ad-empty-icon">📄</div>No reports found.</div>) : (
          <div className="ad-table-wrap">
            <table className="ad-table">
              <thead><tr><th>#</th><th>Employee</th><th>Type</th><th>Period</th><th>Title</th><th>Submitted</th><th>Actions</th></tr></thead>
              <tbody>
                {filtered.map((r, i) => (
                  <tr key={r.id}>
                    <td style={{ color: "#94a3b8", fontSize: 12 }}>{i + 1}</td>
                    <td><div style={{ fontWeight: 500 }}>{r.user_name}</div><div style={{ fontSize: 12, color: "#94a3b8" }}>{r.user_email}</div></td>
                    <td><span className="ad-badge" style={{ background: r.report_type === "weekly" ? "#dbeafe" : "#fef9c3", color: r.report_type === "weekly" ? "#1d4ed8" : "#854d0e" }}>{r.report_type === "weekly" ? "Weekly" : "Monthly"}</span></td>
                    <td>{r.period_label}</td><td>{r.title}</td><td style={{ fontSize: 12, color: "#64748b" }}>{r.submitted_at}</td>
                    <td><div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}><button className="ad-btn ad-btn-secondary ad-btn-sm" onClick={() => handleView(r.id)}>👁 View</button><button className="ad-btn ad-btn-info ad-btn-sm" onClick={() => handleDownload(r.id, r.pdf_filename)}>⬇ Download</button></div></td>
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

// ─── Register Employee Tab ────────────────────────────────────────────────────
function RegisterEmployeeTab() {
  const [form, setForm] = useState({ name: "", email: "", password: "", phone: "", location: "", designation: "", department: "", role: "employee" });
  const [profileImage, setProfileImage] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const [msg, setMsg]     = useState({ text: "", ok: true });
  const [loading, setLoading] = useState(false);

  function handleImageChange(e) {
    const file = e.target.files[0];
    if (file) {
      setProfileImage(file);
      const reader = new FileReader();
      reader.onloadend = () => setImagePreview(reader.result);
      reader.readAsDataURL(file);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setMsg({ text: "", ok: true });
    const formData = new FormData();
    Object.entries(form).forEach(([k, v]) => formData.append(k, v));
    if (profileImage) formData.append("profile_image", profileImage);
    const token = localStorage.getItem("token");
    try {
      const res  = await fetch(`${API}/auth/register-employee`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to register");
      setMsg({ text: "✓ Employee registered successfully!", ok: true });
      setForm({ name: "", email: "", password: "", phone: "", location: "", designation: "", department: "", role: "employee" });
      setProfileImage(null); setImagePreview(null);
    } catch (err) {
      setMsg({ text: err.message, ok: false });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <div className="ad-page-header">
        <div><h2 className="ad-page-title">Register Employee</h2><p className="ad-page-subtitle">Add a new user to the system</p></div>
      </div>

      <div className="ad-card" style={{ maxWidth: 760 }}>
        {msg.text && <div className={`ad-alert ${msg.ok ? "ad-alert-success" : "ad-alert-error"}`}>{msg.text}</div>}
        <form onSubmit={handleSubmit}>
          <div style={{ display: "flex", alignItems: "center", gap: 20, marginBottom: 24, flexWrap: "wrap" }}>
            {imagePreview ? (<img src={imagePreview} alt="Preview" style={{ width: 80, height: 80, borderRadius: "50%", objectFit: "cover", border: "3px solid #e2e8f0" }} />) : (<div className="ad-profile-avatar-placeholder">📷</div>)}
            <div><label className="ad-label" style={{ marginBottom: 6, display: "block" }}>Profile Photo</label><input type="file" accept="image/*" onChange={handleImageChange} style={{ fontSize: 13, color: "#64748b" }} /><div style={{ fontSize: 12, color: "#94a3b8", marginTop: 4 }}>JPG, PNG · Max 5MB</div></div>
          </div>
          <div className="ad-form-grid">
            <div className="ad-form-group"><label className="ad-label">Full Name *</label><input className="ad-input" required placeholder="e.g. Rahul Sharma" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div className="ad-form-group"><label className="ad-label">Email Address *</label><input className="ad-input" type="email" required placeholder="rahul@company.com" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
            <div className="ad-form-group"><label className="ad-label">Password *</label><input className="ad-input" type="password" required placeholder="Min. 6 characters" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></div>
            <div className="ad-form-group"><label className="ad-label">Phone Number</label><input className="ad-input" placeholder="+91 9876543210" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
            <div className="ad-form-group"><label className="ad-label">Location</label><input className="ad-input" placeholder="e.g. Hyderabad" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} /></div>
            <div className="ad-form-group"><label className="ad-label">Role</label><select className="ad-input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}><option value="employee">Employee</option><option value="manager">Manager</option><option value="admin">Admin</option></select></div>
            <div className="ad-form-group"><label className="ad-label">Designation</label><input className="ad-input" placeholder="e.g. Software Engineer" value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} /></div>
            <div className="ad-form-group"><label className="ad-label">Department</label><input className="ad-input" placeholder="e.g. Engineering" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} /></div>
          </div>
          <div style={{ marginTop: 24, display: "flex", gap: 12, flexWrap: "wrap" }}>
            <button type="submit" className="ad-btn ad-btn-primary" disabled={loading}>{loading ? "⏳ Registering…" : "➕ Register User"}</button>
            <button type="button" className="ad-btn ad-btn-secondary" onClick={() => { setForm({ name: "", email: "", password: "", phone: "", location: "", designation: "", department: "", role: "employee" }); setImagePreview(null); setProfileImage(null); setMsg({ text: "", ok: true }); }}>Clear</button>
          </div>
        </form>
      </div>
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
    <div className="ad-modal-overlay" onClick={onClose}>
      <div className="ad-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 800 }}>
        <div className="ad-modal-header">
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
          <button className="ad-modal-close" onClick={onClose}>×</button>
        </div>

        {loading ? (
          <div className="ad-loading">⏳ Loading request…</div>
        ) : !detail ? (
          <div className="ad-empty"><div className="ad-empty-icon">⚠️</div>Could not load this request.</div>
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

            <div className="ad-form-grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
              <div>
                <div style={{ fontSize: 12, color: "#64748b", marginBottom: 4 }}>Status</div>
                <span className="ad-badge" style={{ background: `${STATUS_COLOR[detail.status] || "#64748b"}20`, color: STATUS_COLOR[detail.status] || "#64748b", fontWeight: 600, padding: "4px 12px", borderRadius: 12 }}>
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
      <div className="ad-page-header">
        <div>
          <h2 className="ad-page-title">Notifications</h2>
          <p className="ad-page-subtitle">{unread} unread</p>
        </div>
        {unread > 0 && (
          <button className="ad-btn ad-btn-secondary" onClick={markAllRead}>✓ Mark All as Read</button>
        )}
      </div>

      <div className="ad-card">
        {loading ? (
          <div className="ad-loading">⏳ Loading notifications…</div>
        ) : notifs.length === 0 ? (
          <div className="ad-empty"><div className="ad-empty-icon">🔔</div>No notifications.</div>
        ) : notifs.map((n) => {
          const isCopperBook = n.related_type === "copperbook" && n.related_id;
          const isDeleted = n.message.toLowerCase().includes("deleted");

          return (
            <div key={n.id} className={`ad-notif-item ${n.is_read ? "read" : "unread"}`} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flex: 1 }}>
                {!n.is_read && <div className="ad-notif-dot" />}
                <p style={{ margin: 0, color: n.is_read ? "#555" : "#1a1a1a", fontSize: 14 }}>{n.message}</p>
              </div>

              <div style={{ display: "flex", gap: 8 }}>
                {isCopperBook && (
                  <button
                    className="ad-btn ad-btn-info ad-btn-sm"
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
                  <button className="ad-btn ad-btn-secondary ad-btn-sm" onClick={() => markRead(n.id)}>Mark Read</button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* ✅ Render the Modal right here */}
      {selectedRequestId && (
        <CopperBookDetailModal requestId={selectedRequestId} onClose={() => setSelectedRequestId(null)} />
      )}
    </div>
  );
}

// ─── Profile Tab ─────────────────────────────────────────────────────────────
function ProfileTab() {
  const [profile, setProfile]   = useState(null);
  const [form, setForm]         = useState({});
  const [editing, setEditing]   = useState(false);
  const [msg, setMsg]           = useState({ text: "", ok: true });
  const [toggling2FA, set2FAToggling] = useState(false);

  useEffect(() => {
    fetch(`${API}/profile/me`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((d) => {
        setProfile(d);
        setForm({ name: d.name, phone: d.phone || "", location: d.location || "" });
      });
  }, []);

  function handleSave() {
    fetch(`${API}/profile/update`, { method: "PUT", headers: authHeaders(), body: JSON.stringify(form) })
      .then((r) => r.json())
      .then((d) => {
        if (d.error) setMsg({ text: d.error, ok: false });
        else { setMsg({ text: "Profile updated!", ok: true }); setEditing(false); setProfile({ ...profile, ...form }); }
      });
  }

  async function toggle2FA() {
    set2FAToggling(true);
    try {
      const endpoint = profile.two_fa_enabled ? `${API}/auth/2fa/disable` : `${API}/auth/2fa/enable`;
      const res  = await fetch(endpoint, { method: "POST", headers: authHeaders() });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setProfile((p) => ({ ...p, two_fa_enabled: !p.two_fa_enabled }));
      setMsg({ text: profile.two_fa_enabled ? "2FA disabled." : "2FA enabled. Use the OTP sent to your email on next login.", ok: true });
    } catch (err) { setMsg({ text: err.message, ok: false }); } finally { set2FAToggling(false); }
  }

  if (!profile) return <div className="ad-loading">⏳ Loading profile…</div>;
  const initials = profile.name?.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2);

  return (
    <div>
      <div className="ad-page-header">
        <div>
          <h2 className="ad-page-title">My Profile</h2>
          <p className="ad-page-subtitle">Manage your personal information and security</p>
        </div>
      </div>

      <div className="ad-card" style={{ maxWidth: 700 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 20, marginBottom: 28, paddingBottom: 20, borderBottom: "1px solid #f1f5f9", flexWrap: "wrap" }}>
          <div className="ad-profile-avatar-placeholder">{initials}</div>
          <div>
            <div style={{ fontSize: 20, fontWeight: 700, color: "#0f172a" }}>{profile.name}</div>
            <div style={{ fontSize: 13, color: "#64748b" }}>{profile.email}</div>
            <span className={`ad-badge ${profile.role}`} style={{ marginTop: 6 }}>{profile.role}</span>
          </div>
          {!editing && (<button className="ad-btn ad-btn-secondary" style={{ marginLeft: "auto" }} onClick={() => setEditing(true)}>✏️ Edit</button>)}
        </div>

        {msg.text && <div className={`ad-alert ${msg.ok ? "ad-alert-success" : "ad-alert-error"}`}>{msg.text}</div>}

        <div className="ad-form-grid" style={{ marginBottom: 24 }}>
          {["name", "phone", "location"].map((field) => (
            <div key={field} className="ad-form-group">
              <label className="ad-label">{field.charAt(0).toUpperCase() + field.slice(1)}</label>
              {editing ? (<input className="ad-input" value={form[field]} onChange={(e) => setForm({ ...form, [field]: e.target.value })} />) : (
                <div style={{ padding: "8px 0", fontSize: 15, color: "#1e293b", fontWeight: 500, borderBottom: "1px solid #f1f5f9" }}>{profile[field] || "—"}</div>
              )}
            </div>
          ))}
          <div className="ad-form-group">
            <label className="ad-label">Email</label>
            <div style={{ padding: "8px 0", fontSize: 15, color: "#64748b", borderBottom: "1px solid #f1f5f9" }}>{profile.email}</div>
          </div>
        </div>

        {editing && (
          <div style={{ marginBottom: 24, display: "flex", gap: 10 }}>
            <button className="ad-btn ad-btn-primary" onClick={handleSave}>Save Changes</button>
            <button className="ad-btn ad-btn-secondary" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        )}

        <div style={{ borderTop: "1px solid #f1f5f9", paddingTop: 20 }}>
          <div style={{ fontWeight: 600, fontSize: 15, color: "#1e293b", marginBottom: 4 }}>🔐 Two-Factor Authentication</div>
          <p style={{ fontSize: 13, color: "#64748b", margin: "0 0 14px" }}>When enabled, a one-time OTP will be sent to your email on every login.</p>
          <div className="ad-toggle-wrap">
            <label className="ad-toggle">
              <input type="checkbox" checked={!!profile.two_fa_enabled} onChange={toggle2FA} disabled={toggling2FA} />
              <span className="ad-toggle-slider" />
            </label>
            <span style={{ fontSize: 14, color: profile.two_fa_enabled ? "#065f46" : "#64748b", fontWeight: 500 }}>
              {toggling2FA ? "Updating…" : profile.two_fa_enabled ? "2FA is ON" : "2FA is OFF"}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Main ─────────────────────────────────────────────────────────────────────
const AdminDashboard = () => {
  const { user, logout } = useContext(AuthContext);
  const [active, setActive]       = useState("dashboard");
  const [leaves, setLeaves]       = useState([]);
  const [attendance, setAttendance] = useState([]);
  const [allUsers, setAllUsers]   = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const fetchAll = useCallback(() => {
    fetch(`${API}/leave/all`, { headers: authHeaders() }).then((r) => r.json()).then((d) => setLeaves(d.leaves || []));
    fetch(`${API}/attendance/all`, { headers: authHeaders() }).then((r) => r.json()).then((d) => setAttendance(d.attendance || []));
    fetch(`${API}/notifications/my`, { headers: authHeaders() }).then((r) => r.json()).then((d) => setUnreadCount((d.notifications || []).filter((n) => !n.is_read).length));
    fetch(`${API}/auth/employees`, { headers: authHeaders() }).then((r) => r.json()).then((d) => setAllUsers(d.employees || []));
  }, []);

  useEffect(() => { fetchAll(); }, [active]);

  useEffect(() => {
    function handleResize() { if (window.innerWidth > 768) setSidebarOpen(false); }
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  function handleLeaveAction(id, status) {
    fetch(`${API}/leave/update/${id}`, { method: "PUT", headers: authHeaders(), body: JSON.stringify({ status }) }).then(() => fetchAll());
  }

  const activeLabel = { dashboard: "Dashboard", users: "User Management", leaves: "Leave Requests", attendance: "All Attendance", workreports: "Work Reports", tickets: "Tickets", register: "Register Employee", notifications: "Notifications", profile: "Profile" }[active] || "";

  return (
    <div className="ad-layout">
      <div className="ad-mobile-topbar">
        <img src={LOGO_SRC} alt="Primaria logo" className="ad-mobile-topbar-logo" />
        <span className="ad-mobile-topbar-title">{activeLabel}</span>
        <button className="ad-mobile-menu-btn" onClick={() => setSidebarOpen(true)} aria-label="Open menu">☰</button>
      </div>
      <div className={`ad-sidebar-overlay${sidebarOpen ? " ad-sidebar-overlay--visible" : ""}`} onClick={() => setSidebarOpen(false)} />

      <Sidebar active={active} setActive={setActive} unreadCount={unreadCount} onLogout={logout} open={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <main className="ad-main">
        {active === "dashboard"     && <DashboardTab user={user} leaves={leaves} attendance={attendance} allUsers={allUsers} />}
        {active === "users"         && <UserManagementTab allUsers={allUsers} onRefresh={fetchAll} />}
        {active === "leaves"        && <LeavesTab leaves={leaves} onAction={handleLeaveAction} />}
        {active === "attendance"    && <AttendanceTab attendance={attendance} allUsers={allUsers} />}
        {active === "workreports"   && <WorkReportsTab />}
        {active === "tickets"       && <TicketManagement user={user} allEmployees={allUsers} />}
        {active === "register"      && <RegisterEmployeeTab />}
        {active === "notifications" && <NotificationsTab onRead={fetchAll} />}
        {active === "profile"       && <ProfileTab />}
      </main>
    </div>
  );
};

export default AdminDashboard;
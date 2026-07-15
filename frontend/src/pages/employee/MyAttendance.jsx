import { useState, useEffect } from "react";
import "./EmployeeDashboard.css";

const API = "http://localhost:5000/api";

function authHeaders() {
  const token = localStorage.getItem("token");
  return { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
}

// ─── helpers ────────────────────────────────────────────────────────────────
function getDaysInMonth(year, month) {
  return new Date(year, month + 1, 0).getDate();
}

function getFirstDayOfWeek(year, month) {
  return new Date(year, month, 1).getDay(); // 0 = Sunday
}

function pad(n) {
  return String(n).padStart(2, "0");
}

function dateKey(year, month, day) {
  return `${year}-${pad(month + 1)}-${pad(day)}`;
}

function isSameYMD(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];
const RECORDS_PER_PAGE = 10;

// Visual treatment per day "type", derived from the design tokens in
// EmployeeDashboard.css. Kept as inline styles (merged onto the existing
// cal-day class) so colors stay correct even if variants shift later.
const DAY_STYLE = {
  future:  { background: "#f8fafc", color: "#cbd5e1" },
  present: { background: "#e3f7f4", color: "#0d9488", fontWeight: 700 },
  late:    { background: "#fef3e2", color: "#b45309", fontWeight: 700 },
  sunday:  { background: "#ffffff", color: "#98a2b3", border: "1px solid #eef1f6" },
  today:   { background: "#eaefff", color: "#3454d1", fontWeight: 700, border: "2px solid #3454d1" },
  absent:  { background: "#fde8ec", color: "#e11d48", fontWeight: 600 },
};

const BADGE_STYLE = {
  present: { background: "#e3f7f4", color: "#0d9488" },
  late:    { background: "#fef3e2", color: "#b45309" },
  absent:  { background: "#fde8ec", color: "#e11d48" },
};

/**
 * Determines how a single calendar day should be classified & colored.
 * Priority: future > present/late (actual record) > Sunday-default > today(pending) > absent
 */
function getDayInfo(year, month, day, statusMap, today) {
  const dateObj = new Date(year, month, day);
  const key = dateKey(year, month, day);
  const status = statusMap[key]; // "present" | "late" | undefined
  const isToday = isSameYMD(dateObj, today);
  const isFuture = dateObj > today && !isToday;
  const isSunday = dateObj.getDay() === 0;

  let type;
  if (isFuture) type = "future";
  else if (status === "present") type = "present";
  else if (status === "late") type = "late";
  else if (isSunday) type = "sunday";
  else if (isToday) type = "today";
  else type = "absent";

  return { type, status, isToday, isSunday, isFuture };
}

/**
 * Tallies present / late / absent working days for a given month, up to
 * "today" (or the whole month if it's fully in the past). Sundays and
 * future days are excluded from the totals.
 */
function computeMonthStats(year, month, statusMap, today) {
  const daysInMonth = getDaysInMonth(year, month);
  let present = 0, late = 0, absent = 0;

  for (let d = 1; d <= daysInMonth; d++) {
    const { type } = getDayInfo(year, month, d, statusMap, today);
    if (type === "present") present++;
    else if (type === "late") late++;
    else if (type === "absent") absent++;
    // "future", "sunday" (unmarked), and "today" (still pending) aren't counted
  }

  const totalDays = present + late + absent;
  const rate = totalDays > 0 ? Math.round(((present + late) / totalDays) * 100) : 0;

  return { totalDays, present, late, absent, rate };
}

// ─── Attendance Calendar ─────────────────────────────────────────────────────
function AttendanceCalendar({ records, calYear, calMonth, setCalYear, setCalMonth, monthStats }) {
  const today = new Date();

  // Build a quick lookup: "YYYY-MM-DD" → status
  const statusMap = {};
  records.forEach((r) => { statusMap[r.date] = r.status; });

  const daysInMonth = getDaysInMonth(calYear, calMonth);
  const firstDow = getFirstDayOfWeek(calYear, calMonth);

  function prevMonth() {
    if (calMonth === 0) { setCalYear(calYear - 1); setCalMonth(11); }
    else setCalMonth(calMonth - 1);
  }

  function nextMonth() {
    const now = new Date();
    if (calYear > now.getFullYear() || (calYear === now.getFullYear() && calMonth >= now.getMonth())) return;
    if (calMonth === 11) { setCalYear(calYear + 1); setCalMonth(0); }
    else setCalMonth(calMonth + 1);
  }

  const isCurrentMonth = calYear === today.getFullYear() && calMonth === today.getMonth();

  // Build cells array: nulls for leading blanks, then day numbers
  const cells = [];
  for (let i = 0; i < firstDow; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  return (
    <div className="cal-card">
      {/* Header */}
      <div className="cal-header">
        <span className="cal-title">Attendance Calendar</span>
        <div className="cal-nav">
          <button className="cal-nav-btn" onClick={prevMonth} aria-label="Previous month">&#8249;</button>
          <span className="cal-month-label">{MONTH_NAMES[calMonth]} {calYear}</span>
          <button
            className="cal-nav-btn"
            onClick={nextMonth}
            disabled={isCurrentMonth}
            style={{ opacity: isCurrentMonth ? 0.3 : 1 }}
            aria-label="Next month"
          >
            &#8250;
          </button>
        </div>
      </div>

      {/* Weekday labels */}
      <div className="cal-grid">
        {WEEKDAYS.map((w, i) => (
          <div key={i} className="cal-weekday">{w}</div>
        ))}

        {/* Day cells */}
        {cells.map((day, i) => {
          if (!day) return <div key={i} className="cal-day cal-day--empty" />;
          const info = getDayInfo(calYear, calMonth, day, statusMap, today);
          return (
            <div
              key={i}
              className="cal-day"
              style={DAY_STYLE[info.type]}
              title={
                info.type === "late" ? "Late"
                  : info.type === "present" ? "Present"
                  : info.type === "absent" ? "Absent"
                  : info.type === "sunday" ? "Sunday"
                  : info.type === "today" ? "Today · not marked yet"
                  : undefined
              }
            >
              {day}
              {info.type === "late" && <span style={{ fontSize: 9, marginLeft: 2 }}>•L</span>}
            </div>
          );
        })}
      </div>

      {/* Legend */}
      <div className="cal-legend">
        <span className="legend-item"><span className="legend-dot" style={{ background: "#0d9488" }} /> Present</span>
        <span className="legend-item"><span className="legend-dot" style={{ background: "#b45309" }} /> Late</span>
        <span className="legend-item"><span className="legend-dot" style={{ background: "#e11d48" }} /> Absent</span>
        <span className="legend-item"><span className="legend-dot" style={{ background: "#ffffff", border: "1px solid #cbd5e1" }} /> Sunday</span>
        <span className="legend-item"><span className="legend-dot" style={{ background: "#3454d1" }} /> Today</span>
      </div>

      {/* Month summary */}
      <div className="cal-summary">
        <div className="cal-summary-item">
          <span className="cal-summary-num" style={{ color: "#0d9488" }}>{monthStats.present}</span>
          <span className="cal-summary-label">Present</span>
        </div>
        <div className="cal-summary-divider" />
        <div className="cal-summary-item">
          <span className="cal-summary-num" style={{ color: "#b45309" }}>{monthStats.late}</span>
          <span className="cal-summary-label">Late</span>
        </div>
        <div className="cal-summary-divider" />
        <div className="cal-summary-item">
          <span className="cal-summary-num" style={{ color: "#e11d48" }}>{monthStats.absent}</span>
          <span className="cal-summary-label">Absent</span>
        </div>
        <div className="cal-summary-divider" />
        <div className="cal-summary-item">
          <span className="cal-summary-num" style={{ color: "#667085" }}>{monthStats.totalDays}</span>
          <span className="cal-summary-label">Working Days</span>
        </div>
      </div>
    </div>
  );
}

// ─── Attendance History ───────────────────────────────────────────────────────
function AttendanceHistory({ records }) {
  const [filterMonth, setFilterMonth] = useState("all");
  const [page, setPage] = useState(1);

  // Build month options from records
  const monthSet = new Set();
  records.forEach((r) => {
    const ym = r.date.slice(0, 7); // "YYYY-MM"
    monthSet.add(ym);
  });
  const monthOptions = Array.from(monthSet).sort().reverse();

  function monthLabel(ym) {
    const [y, m] = ym.split("-");
    return `${MONTH_NAMES[parseInt(m, 10) - 1]} ${y}`;
  }

  // Filter
  const filtered =
    filterMonth === "all"
      ? records
      : records.filter((r) => r.date.startsWith(filterMonth));

  // Pagination
  const totalPages = Math.max(1, Math.ceil(filtered.length / RECORDS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const slice = filtered.slice((safePage - 1) * RECORDS_PER_PAGE, safePage * RECORDS_PER_PAGE);

  function handleFilterChange(val) {
    setFilterMonth(val);
    setPage(1);
  }

  function statusLabel(status) {
    if (status === "present") return "✓ Present";
    if (status === "late") return "⏰ Late";
    return "✗ Absent";
  }

  return (
    <div className="hist-card">
      {/* Header row */}
      <div className="hist-header">
        <h3 className="hist-title">Attendance History</h3>
        <div className="hist-filter-wrap">
          <label className="hist-filter-label">Filter by Month</label>
          <select
            className="hist-filter-select"
            value={filterMonth}
            onChange={(e) => handleFilterChange(e.target.value)}
          >
            <option value="all">All Months</option>
            {monthOptions.map((ym) => (
              <option key={ym} value={ym}>{monthLabel(ym)}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <p className="hist-empty">No records found for this period.</p>
      ) : (
        <>
          <div className="table-scroll">
            <table className="hist-table">
              <thead>
                <tr>
                  <th className="hist-th">#</th>
                  <th className="hist-th">Date</th>
                  <th className="hist-th">Day</th>
                  <th className="hist-th">Status</th>
                </tr>
              </thead>
              <tbody>
                {slice.map((r, i) => {
                  const rowNum = (safePage - 1) * RECORDS_PER_PAGE + i + 1;
                  const dayName = new Date(r.date).toLocaleDateString("en-US", { weekday: "long" });
                  return (
                    <tr key={r.id} className={i % 2 === 0 ? "hist-row hist-row--even" : "hist-row"}>
                      <td className="hist-td">{rowNum}</td>
                      <td className="hist-td">{r.date}</td>
                      <td className="hist-td">{dayName}</td>
                      <td className="hist-td">
                        <span
                          className={`status-badge status-badge--${r.status}`}
                          style={BADGE_STYLE[r.status]}
                        >
                          {statusLabel(r.status)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="pagination">
            <span className="pagination-info">
              Showing {(safePage - 1) * RECORDS_PER_PAGE + 1}–{Math.min(safePage * RECORDS_PER_PAGE, filtered.length)} of {filtered.length} records
            </span>
            <div className="pagination-controls">
              <button
                className="page-btn"
                onClick={() => setPage(1)}
                disabled={safePage === 1}
              >«</button>
              <button
                className="page-btn"
                onClick={() => setPage(safePage - 1)}
                disabled={safePage === 1}
              >‹</button>

              {Array.from({ length: totalPages }, (_, idx) => idx + 1)
                .filter((p) => p === 1 || p === totalPages || Math.abs(p - safePage) <= 1)
                .reduce((acc, p, idx, arr) => {
                  if (idx > 0 && p - arr[idx - 1] > 1) acc.push("...");
                  acc.push(p);
                  return acc;
                }, [])
                .map((item, idx) =>
                  item === "..." ? (
                    <span key={`ellipsis-${idx}`} className="page-ellipsis">…</span>
                  ) : (
                    <button
                      key={item}
                      className={`page-btn${safePage === item ? " page-btn--active" : ""}`}
                      onClick={() => setPage(item)}
                    >
                      {item}
                    </button>
                  )
                )}

              <button
                className="page-btn"
                onClick={() => setPage(safePage + 1)}
                disabled={safePage === totalPages}
              >›</button>
              <button
                className="page-btn"
                onClick={() => setPage(totalPages)}
                disabled={safePage === totalPages}
              >»</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ─── MyAttendance (main export) ───────────────────────────────────────────────
export default function MyAttendance() {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);

  // Month shown by the calendar — also drives the top summary cards, so
  // navigating the calendar keeps everything in sync.
  const today = new Date();
  const [calYear, setCalYear] = useState(today.getFullYear());
  const [calMonth, setCalMonth] = useState(today.getMonth());

  useEffect(() => {
    fetch(`${API}/attendance/my`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((d) => {
        setRecords(d.attendance || []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="attendance-loading">
        <div className="spinner" />
        <p>Loading attendance data…</p>
      </div>
    );
  }

  const statusMap = {};
  records.forEach((r) => { statusMap[r.date] = r.status; });

  const monthStats = computeMonthStats(calYear, calMonth, statusMap, today);
  const monthLabel = `${MONTH_NAMES[calMonth]} ${calYear}`;

  return (
    <div className="attendance-page">
      <h2 className="page-title">My Attendance</h2>
      <p className="page-subtitle">
        Showing stats for <strong>{monthLabel}</strong>
      </p>

      {/* Summary stat cards — per selected month */}
      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-num stat-num--blue">{monthStats.totalDays}</div>
          <div className="stat-label">Total Days</div>
        </div>
        <div className="stat-card">
          <div className="stat-num stat-num--green">{monthStats.present}</div>
          <div className="stat-label">Present</div>
        </div>
        <div className="stat-card">
          <div className="stat-num" style={{ color: "#b45309" }}>{monthStats.late}</div>
          <div className="stat-label">Late</div>
        </div>
        <div className="stat-card">
          <div className="stat-num stat-num--red">{monthStats.absent}</div>
          <div className="stat-label">Absent</div>
        </div>
        <div className="stat-card">
          <div className="stat-num stat-num--purple">{monthStats.rate}%</div>
          <div className="stat-label">Attendance Rate</div>
        </div>
      </div>

      {/* Calendar */}
      <AttendanceCalendar
        records={records}
        calYear={calYear}
        calMonth={calMonth}
        setCalYear={setCalYear}
        setCalMonth={setCalMonth}
        monthStats={monthStats}
      />

      {/* History table */}
      <AttendanceHistory records={records} />
    </div>
  );
}
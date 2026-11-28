// frontend/src/pages/employee/TodoList.jsx
import React, { useEffect, useState, useMemo } from "react";

const API = import.meta.env.VITE_API_URL || "/api";

function authHeaders() {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${localStorage.getItem("token")}`,
  };
}

/* ─────────────────────────────── design tokens ────────────────────────────── */
const STATUS_META = {
  pending:     { bg: "#fef3c7", color: "#92400e", dot: "#f59e0b", label: "Pending" },
  in_progress: { bg: "#dbeafe", color: "#1e40af", dot: "#3b82f6", label: "In Progress" },
  completed:   { bg: "#dcfce7", color: "#166534", dot: "#22c55e", label: "Completed" },
  cancelled:   { bg: "#f3f4f6", color: "#374151", dot: "#6b7280", label: "Cancelled" },
};
const PRIORITY_META = {
  low:    { bg: "#ecfdf5", color: "#065f46", label: "Low" },
  medium: { bg: "#fefce8", color: "#854d0e", label: "Medium" },
  high:   { bg: "#ffedd5", color: "#9a3412", label: "High" },
  urgent: { bg: "#fee2e2", color: "#991b1b", label: "Urgent" },
};

/* ─────────────────────────────── icons ────────────────────────────────────── */
const Icon = ({ path, size = 16, ...p }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...p}>
    {path}
  </svg>
);
const IconEye    = (p) => <Icon {...p} path={<><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></>} />;
const IconClose  = (p) => <Icon {...p} path={<><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></>} />;
const IconClip   = (p) => <Icon {...p} path={<path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>} />;
const IconClock  = (p) => <Icon {...p} path={<><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></>} />;
const IconUser   = (p) => <Icon {...p} path={<><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></>} />;
const IconList   = (p) => <Icon {...p} path={<><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></>} />;

/* ─────────────────────────────── helpers ──────────────────────────────────── */
function fmt(d) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
}

const Badge = ({ meta }) => (
  <span style={{
    display: "inline-flex", alignItems: "center", gap: 6,
    padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 600,
    background: meta?.bg || "#f3f4f6", color: meta?.color || "#374151",
    letterSpacing: "0.02em", whiteSpace: "nowrap",
  }}>
    {meta?.dot && <span style={{ width: 6, height: 6, borderRadius: "50%", background: meta.dot }} />}
    {meta?.label || "—"}
  </span>
);

const IconButton = ({ title, onClick, tone = "default", disabled, children }) => {
  const tones = {
    default: { bg: "#f8fafc", color: "#334155", border: "#e2e8f0", hover: "#f1f5f9" },
    primary: { bg: "#eff6ff", color: "#1d4ed8", border: "#bfdbfe", hover: "#dbeafe" },
  };
  const t = tones[tone];
  return (
    <button title={title} onClick={onClick} disabled={disabled}
      style={{
        display: "inline-flex", alignItems: "center", justifyContent: "center",
        width: 32, height: 32, borderRadius: 8,
        background: t.bg, color: t.color, border: `1px solid ${t.border}`,
        cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.5 : 1,
        transition: "all .15s ease",
      }}
      onMouseEnter={(e) => !disabled && (e.currentTarget.style.background = t.hover)}
      onMouseLeave={(e) => (e.currentTarget.style.background = t.bg)}>
      {children}
    </button>
  );
};

/* ─────────────────────────────── main component ───────────────────────────── */
export default function TodoList() {
  const [tasks, setTasks]           = useState([]);
  const [stats, setStats]           = useState(null);
  const [loading, setLoading]       = useState(true);
  const [statusFilter, setStatusFilter] = useState("all");
  const [scope, setScope]           = useState("my");
  const [history, setHistory]       = useState([]);
  const [showHistory, setShowHistory] = useState(false);
  const [viewTask, setViewTask]     = useState(null);
  const [updatingId, setUpdatingId] = useState(null);

  async function loadAll() {
    setLoading(true);
    try {
      const [tasksRes, statsRes] = await Promise.all([
        fetch(`${API}/todo/${scope}`, { headers: authHeaders() }).then((r) => r.json()),
        fetch(`${API}/todo/dashboard?scope=${scope}`, { headers: authHeaders() }).then((r) => r.json()),
      ]);
      setTasks(tasksRes.tasks || []);
      setStats(statsRes);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }

  async function loadHistory() {
    try {
      const r = await fetch(`${API}/todo/history`, { headers: authHeaders() }).then((r) => r.json());
      setHistory(r.history || []);
    } catch (e) {
      console.error(e);
    }
  }

  useEffect(() => { loadAll(); }, [scope]);

  const filtered = useMemo(() => {
    if (statusFilter === "all") return tasks;
    return tasks.filter((t) => t.status === statusFilter);
  }, [tasks, statusFilter]);

  async function changeStatus(task, newStatus) {
    setUpdatingId(task.id);
    try {
      const res = await fetch(`${API}/todo/${task.id}/status`, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({ status: newStatus }),
      });
      const data = await res.json();
      if (data.error) {
        alert(data.error);
      } else {
        // update local copies
        setTasks((prev) => prev.map((t) => (t.id === task.id ? data.task : t)));
        if (viewTask?.id === task.id) setViewTask(data.task);
        // refresh stats
        fetch(`${API}/todo/dashboard?scope=${scope}`, { headers: authHeaders() })
          .then((r) => r.json()).then(setStats).catch(() => {});
      }
    } finally {
      setUpdatingId(null);
    }
  }

  async function downloadAttachment(taskId, filename) {
    const res = await fetch(`${API}/todo/${taskId}/attachment`, { headers: authHeaders() });
    if (!res.ok) return alert("Attachment not available");
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename || `task_${taskId}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  /* ── render ───────────────────────────────────────────────────────────────── */
  return (
    <div style={{ fontFamily: "'Inter', system-ui, sans-serif" }}>
      <style>{`
        @keyframes fadeIn  { from { opacity: 0 } to { opacity: 1 } }
        @keyframes slideUp { from { opacity: 0; transform: translateY(12px) } to { opacity: 1; transform: translateY(0) } }
      `}</style>

      <h2 className="page-title" style={{ marginBottom: 20 }}>To-Do List</h2>

      {/* ── KPI cards ─────────────────────────────────────────────────────── */}
      {stats && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 12, marginBottom: 18 }}>
          {[
            { label: "Total Tasks",  value: stats.total,       color: "#0f172a" },
            { label: "Pending",      value: stats.pending,     color: "#d97706" },
            { label: "In Progress",  value: stats.in_progress, color: "#2563eb" },
            { label: "Completed",    value: stats.completed,   color: "#16a34a" },
            { label: "Overdue",      value: stats.overdue,     color: "#dc2626" },
          ].map((s) => (
            <div key={s.label} className="card"
              style={{ padding: "16px 18px", borderRadius: 12, border: "1px solid #e2e8f0", background: "#fff" }}>
              <div style={{ fontSize: 26, fontWeight: 700, color: s.color, lineHeight: 1.1 }}>{s.value}</div>
              <div style={{ fontSize: 12, color: "#64748b", marginTop: 4, textTransform: "uppercase", fontWeight: 600, letterSpacing: "0.03em" }}>
                {s.label}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── Toolbar ──────────────────────────────────────────────────────── */}
      <div className="card" style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end", borderRadius: 12, border: "1px solid #e2e8f0" }}>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label" style={{ fontSize: 12, fontWeight: 600, color: "#475569" }}>Scope</label>
          <select className="form-control" value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="my">Assigned to Me</option>
            <option value="all">All Tasks</option>
          </select>
        </div>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label" style={{ fontSize: 12, fontWeight: 600, color: "#475569" }}>Status</label>
          <select className="form-control" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">All</option>
            <option value="pending">Pending</option>
            <option value="in_progress">In Progress</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
        <div style={{ flex: 1 }} />
        <button type="button" className="btn-secondary"
          style={{ borderRadius: 8 }}
          onClick={() => {
            const next = !showHistory;
            setShowHistory(next);
            if (next && history.length === 0) loadHistory();
          }}>
          {showHistory ? "Hide History" : "Show History"}
        </button>
      </div>

      {/* ── Task list ────────────────────────────────────────────────────── */}
      {loading ? (
        <div className="card empty-state" style={{ borderRadius: 12 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, color: "#64748b" }}>
            <span style={{ width: 16, height: 16, border: "2px solid #cbd5e1", borderTopColor: "#2563eb", borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
            Loading tasks…
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="card empty-state" style={{ borderRadius: 12, textAlign: "center", padding: "40px 20px" }}>
          <IconList size={40} style={{ color: "#cbd5e1", marginBottom: 10 }} />
          <div style={{ color: "#64748b", fontSize: 14 }}>No tasks found for the selected filter.</div>
        </div>
      ) : (
        <div className="card" style={{ padding: 0, borderRadius: 12, border: "1px solid #e2e8f0", overflow: "hidden" }}>
          <div style={{ overflowX: "auto" }}>
            <table className="data-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  {["Task", "Assigned To", "Priority", "Due Date", "Status", "Update", "Files", ""].map((h, i) => (
                    <th key={i} style={{ textAlign: "left", padding: "12px 16px", fontSize: 11, fontWeight: 700, color: "#475569", textTransform: "uppercase", letterSpacing: "0.05em" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map((t) => {
                  const isDone = t.status === "completed";
                  return (
                    <tr key={t.id}
                      style={{
                        background: t.is_overdue ? "#fff5f5" : undefined,
                        borderBottom: "1px solid #f1f5f9",
                      }}>
                      <td style={{ padding: "12px 16px" }}>
                        <div style={{
                          fontWeight: 600,
                          textDecoration: isDone ? "line-through" : "none",
                          color: isDone ? "#94a3b8" : "#0f172a",
                        }}>{t.title}</div>
                        <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2, fontFamily: "monospace" }}>{t.task_number}</div>
                      </td>
                      <td style={{ padding: "12px 16px", color: "#334155" }}>
                        {t.assigned_to_name || t.assigned_department || "—"}
                      </td>
                      <td style={{ padding: "12px 16px" }}>
                        <Badge meta={PRIORITY_META[t.priority]} />
                      </td>
                      <td style={{ padding: "12px 16px", color: t.is_overdue ? "#dc2626" : "#334155", fontWeight: t.is_overdue ? 600 : 400 }}>
                        {fmt(t.due_date)}
                      </td>
                      <td style={{ padding: "12px 16px" }}><Badge meta={STATUS_META[t.status]} /></td>
                      <td style={{ padding: "12px 16px" }}>
                        <select className="form-control" value={t.status}
                          disabled={updatingId === t.id}
                          onChange={(e) => changeStatus(t, e.target.value)}
                          style={{ padding: "5px 8px", fontSize: 12, borderRadius: 6, minWidth: 110 }}>
                          <option value="pending">Pending</option>
                          <option value="in_progress">In Progress</option>
                          <option value="completed">Completed</option>
                          <option value="cancelled">Cancelled</option>
                        </select>
                      </td>
                      <td style={{ padding: "12px 16px" }}>
                        {t.has_attachment
                          ? <IconButton title="Download attachment" onClick={() => downloadAttachment(t.id, t.attachment_filename)}><IconClip size={15} /></IconButton>
                          : <span style={{ color: "#cbd5e1" }}>—</span>}
                      </td>
                      <td style={{ padding: "12px 16px" }}>
                        <IconButton title="View details" tone="primary" onClick={() => setViewTask(t)}><IconEye size={15} /></IconButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── History ──────────────────────────────────────────────────────── */}
      {showHistory && (
        <div className="card" style={{ marginTop: 16, borderRadius: 12, border: "1px solid #e2e8f0" }}>
          <h3 style={{ marginTop: 0, fontSize: 16, color: "#0f172a" }}>Task History</h3>
          {history.length === 0 ? (
            <p style={{ color: "#94a3b8", fontSize: 14 }}>No history yet.</p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className="data-table" style={{ width: "100%", fontSize: 13 }}>
                <thead>
                  <tr style={{ background: "#f8fafc" }}>
                    {["When", "Task", "Action", "By", "Details"].map((h) => (
                      <th key={h} style={{ textAlign: "left", padding: "10px 14px", fontSize: 11, fontWeight: 700, color: "#475569", textTransform: "uppercase" }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {history.map((h) => (
                    <tr key={h.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={{ padding: "10px 14px", color: "#475569" }}>{fmt(h.created_at)}</td>
                      <td style={{ padding: "10px 14px", fontWeight: 500 }}>{h.task_title || `#${h.task_id}`}</td>
                      <td style={{ padding: "10px 14px" }}>{h.action}</td>
                      <td style={{ padding: "10px 14px" }}>{h.changed_by_name || "—"}</td>
                      <td style={{ padding: "10px 14px", fontSize: 12, color: "#475569" }}>
                        {h.old_value && h.new_value && h.action === "status_changed"
                          ? `${h.old_value} → ${h.new_value}`
                          : (h.new_value || h.note || "—")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── View modal ───────────────────────────────────────────────────── */}
      {viewTask && (
        <div style={modalBackdrop} onClick={() => setViewTask(null)}>
          <div style={{ ...modalCard, maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 16 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 11, color: "#64748b", fontFamily: "monospace", letterSpacing: "0.05em" }}>
                  {viewTask.task_number}
                </div>
                <h3 style={{ margin: "4px 0 8px", fontSize: 20, color: "#0f172a", lineHeight: 1.3 }}>
                  {viewTask.title}
                </h3>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <Badge meta={STATUS_META[viewTask.status]} />
                  <Badge meta={PRIORITY_META[viewTask.priority]} />
                  {viewTask.is_overdue && (
                    <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: "#fee2e2", color: "#991b1b" }}>
                      ⚠ Overdue
                    </span>
                  )}
                </div>
              </div>
              <button onClick={() => setViewTask(null)} style={closeBtn} title="Close"><IconClose size={18} /></button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 16 }}>
              <DetailRow icon={<IconUser size={14} />} label="Assigned To"
                value={viewTask.assigned_to_name || viewTask.assigned_department || "—"} />
              <DetailRow icon={<IconUser size={14} />} label="Assigned By" value={viewTask.assigned_by_name || "—"} />
              <DetailRow icon={<IconClock size={14} />} label="Assigned Date" value={fmt(viewTask.assigned_date)} />
              <DetailRow icon={<IconClock size={14} />} label="Due Date" value={fmt(viewTask.due_date)} danger={viewTask.is_overdue} />
              <DetailRow icon={<IconClock size={14} />} label="Created" value={fmt(viewTask.created_at)} />
              <DetailRow icon={<IconClock size={14} />} label="Completed" value={fmt(viewTask.completed_at)} />
            </div>

            {viewTask.description && (
              <div style={{ marginBottom: 14 }}>
                <div style={fieldLabel}>Description</div>
                <div style={fieldValue}>{viewTask.description}</div>
              </div>
            )}
            {viewTask.remarks && (
              <div style={{ marginBottom: 14 }}>
                <div style={fieldLabel}>Remarks / Instructions</div>
                <div style={{ ...fieldValue, background: "#fefce8", borderLeft: "3px solid #eab308", paddingLeft: 10 }}>
                  {viewTask.remarks}
                </div>
              </div>
            )}
            {viewTask.has_attachment && (
              <div style={{ marginBottom: 14 }}>
                <div style={fieldLabel}>Attachment</div>
                <button className="btn-secondary"
                  onClick={() => downloadAttachment(viewTask.id, viewTask.attachment_filename)}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, borderRadius: 8 }}>
                  <IconClip size={14} /> {viewTask.attachment_filename || "Download file"}
                </button>
              </div>
            )}

            {/* Status update inside modal */}
            <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid #f1f5f9" }}>
              <div style={fieldLabel}>Update Status</div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
                {["pending", "in_progress", "completed", "cancelled"].map((s) => {
                  const active = viewTask.status === s;
                  const meta = STATUS_META[s];
                  return (
                    <button key={s}
                      disabled={updatingId === viewTask.id || active}
                      onClick={() => changeStatus(viewTask, s)}
                      style={{
                        padding: "8px 14px", borderRadius: 8, fontSize: 12, fontWeight: 600,
                        cursor: active ? "default" : "pointer",
                        border: `1px solid ${active ? meta.color : "#e2e8f0"}`,
                        background: active ? meta.bg : "#fff",
                        color: active ? meta.color : "#475569",
                        opacity: updatingId === viewTask.id && !active ? 0.5 : 1,
                      }}>
                      {meta.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 16 }}>
              <button className="btn-secondary" onClick={() => setViewTask(null)} style={{ borderRadius: 8 }}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────── shared styles ────────────────────────────────── */
const modalBackdrop = {
  position: "fixed", inset: 0, background: "rgba(15,23,42,0.55)",
  backdropFilter: "blur(4px)", display: "flex", alignItems: "center",
  justifyContent: "center", zIndex: 1000, padding: 16,
  animation: "fadeIn .2s ease",
};
const modalCard = {
  width: "100%", maxHeight: "90vh", overflowY: "auto",
  background: "#fff", borderRadius: 16, padding: 24,
  boxShadow: "0 25px 50px -12px rgba(0,0,0,.25)",
  animation: "slideUp .25s ease",
};
const closeBtn = {
  width: 32, height: 32, borderRadius: 8, border: "1px solid #e2e8f0",
  background: "#f8fafc", color: "#475569", cursor: "pointer",
  display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
};
const fieldLabel = {
  fontSize: 11, fontWeight: 700, color: "#64748b", textTransform: "uppercase",
  letterSpacing: "0.05em", marginBottom: 4,
};
const fieldValue = { fontSize: 13, color: "#334155", lineHeight: 1.6, whiteSpace: "pre-wrap" };

function DetailRow({ icon, label, value, danger }) {
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11, fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 3 }}>
        {icon}{label}
      </div>
      <div style={{ fontSize: 13, color: danger ? "#dc2626" : "#0f172a", fontWeight: danger ? 600 : 500 }}>
        {value}
      </div>
    </div>
  );
}
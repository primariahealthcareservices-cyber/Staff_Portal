// frontend/src/pages/shared/TicketManagement.jsx
import { useState, useEffect, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import "./TicketManagement.css";
import CopperBookForm from "./CopperBookForm";
import CopperBookTable from "./CopperBookTable";

const API = "/api";

function authHeaders() {
  const token = localStorage.getItem("token");
  return { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
}
function authHeadersNoContentType() {
  const token = localStorage.getItem("token");
  return { Authorization: `Bearer ${token}` };
}

/**
 * Safely read a response body. Never throws on an empty / non-JSON body
 * (e.g. a proxy 502/504 with no content). Returns {} in that case.
 */
async function parseResponse(res) {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

/** Throws a readable Error when the response is not OK. */
function assertOk(res, data, fallback) {
  if (!res.ok) {
    throw new Error(
      data.error || `${fallback} (server error ${res.status}). Please try again.`
    );
  }
}

const DEPARTMENTS = ["PCM", "IT", "IT Sales", "CareDx", "MedTech", "HR", "Pharmacy"];

// ─── department matching (mirrors backend _ticket_dept_matches_user_dept) ──
const TICKET_DEPT_ALIASES = {
  Pharmacy: ["Everglades (Pharmacy)"],
};

// Departments with their OWN ticket option. They are not merged into a
// broader one ("IT" tickets do not reach IT Sales, and vice-versa).
const STANDALONE_DEPARTMENTS = ["IT Sales"];

function isUnder(ud, base) {
  return ud === base || ud.startsWith(base + " ") || ud.startsWith(base + "(");
}

function deptMatches(ticketDept, userDept) {
  if (!ticketDept || !userDept) return false;
  const td = String(ticketDept).trim().toLowerCase();
  const ud = String(userDept).trim().toLowerCase();
  const standalone = STANDALONE_DEPARTMENTS.map((x) => x.toLowerCase());

  // Standalone ticket department: only its own members
  if (standalone.includes(td)) return isUnder(ud, td);

  // Any other ticket department never reaches members of a standalone one
  if (standalone.some((sd) => isUnder(ud, sd))) return false;

  if (isUnder(ud, td)) return true;

  const aliases =
    TICKET_DEPT_ALIASES[ticketDept] ||
    TICKET_DEPT_ALIASES[String(ticketDept).trim()] ||
    [];
  for (const alias of aliases) {
    const na = String(alias).trim().toLowerCase();
    if (na && isUnder(ud, na)) return true;
  }

  if (td.startsWith(ud + " ") || td.startsWith(ud + "(")) return true;
  return false;
}

const STATUSES = ["open", "assigned", "in_progress", "waiting_for_user", "resolved", "closed"];

const STATUS_META = {
  open:             { label: "Open" },
  assigned:         { label: "Assigned" },
  in_progress:      { label: "In Progress" },
  waiting_for_user: { label: "Waiting for User" },
  resolved:         { label: "Resolved" },
  closed:           { label: "Closed" },
};

const PRIORITIES = ["low", "medium", "high", "urgent"];
const PRIORITY_LABEL = { low: "Low", medium: "Medium", high: "High", urgent: "Critical" };

const ASSIGN_MODES = { DEPARTMENT: "department", EMPLOYEE: "employee" };
const MAX_ASSIGNEES = 2;

const COPPERBOOK_ACCESS_EMAILS = [
  "kishorem@primariacare.com",
];

function canAccessCopperBook(user) {
  if (!user) return false;
  if (user.role === "admin") return true;
  const email = (user.email || "").toLowerCase();
  return COPPERBOOK_ACCESS_EMAILS.includes(email);
}

function formatDate(d) {
  if (!d) return "—";
  const date = new Date(d);
  if (isNaN(date)) return d;
  return date.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
}
function formatDateTime(d) {
  if (!d) return "—";
  const date = new Date(d);
  if (isNaN(date)) return d;
  return date.toLocaleString(undefined, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}
function isOverdue(ticket) {
  if (!ticket.due_date) return false;
  if (ticket.status === "resolved" || ticket.status === "closed") return false;
  return new Date(ticket.due_date) < new Date(new Date().toDateString());
}
function ticketAssigneeNames(ticket) {
  if (Array.isArray(ticket.assignee_names) && ticket.assignee_names.length) return ticket.assignee_names;
  if (ticket.assignee_name) return [ticket.assignee_name];
  return [];
}
function ticketAssigneeIds(ticket) {
  if (Array.isArray(ticket.assignee_ids)) return ticket.assignee_ids;
  return [];
}

/* ─── Success Popup ─────────────────────────────────────────────── */
function SuccessPopup({ ticketNumber, onClose, onView }) {
  return (
    <div className="tk-modal-overlay" onClick={onClose}>
      <div className="tk-success-modal" onClick={(e) => e.stopPropagation()}>
        <div className="tk-success-icon">✓</div>
        <h3 className="tk-success-title">Ticket Successfully Submitted!</h3>
        <p className="tk-success-text">Your ticket has been successfully submitted.</p>
        <p className="tk-success-id">Ticket ID: <strong>{ticketNumber}</strong></p>
        <p className="tk-success-hint">
          You can track the ticket status from the Staff Management dashboard.
        </p>
        <div className="tk-success-actions">
          <button className="tk-btn tk-btn-secondary" onClick={onClose}>Close</button>
          <button className="tk-btn tk-btn-primary" onClick={onView}>View Ticket</button>
        </div>
      </div>
    </div>
  );
}

/* ─── Toast ─────────────────────────────────────────────────────── */
function Toast({ text, onDone }) {
  useEffect(() => {
    const t = setTimeout(onDone, 3200);
    return () => clearTimeout(t);
  }, [onDone]);
  return <div className="tk-toast">✓ {text}</div>;
}

/* ─── Raise Ticket form ─────────────────────────────────────────── */
function RaiseTicketForm({ user, allEmployees, onCreated, onSuccess }) {
  const [department, setDepartment] = useState("");
  const [assignMode, setAssignMode] = useState(ASSIGN_MODES.DEPARTMENT);
  const [assigneeIds, setAssigneeIds] = useState([]);
  const [priority, setPriority] = useState("medium");
  const [description, setDescription] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [file, setFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState({ text: "", ok: true });

  const today = new Date().toISOString().split("T")[0];

  // Uses deptMatches so "IT" matches "IT Development" and "IT Sales" only matches IT Sales staff
  const employeesInDept = department
    ? allEmployees.filter(
        (e) =>
          deptMatches(department, e.department) &&
          e.id !== user?.id &&
          e.is_active !== false
      )
    : [];

  function pickDepartment(d) {
    setDepartment(d);
    setAssignMode(ASSIGN_MODES.DEPARTMENT);
    setAssigneeIds([]);
  }
  function pickAssignMode(mode) {
    setAssignMode(mode);
    if (mode === ASSIGN_MODES.DEPARTMENT) setAssigneeIds([]);
  }
  function toggleAssignee(empId) {
    setAssigneeIds((prev) => {
      if (prev.includes(empId)) return prev.filter((id) => id !== empId);
      if (prev.length >= MAX_ASSIGNEES) return prev;
      return [...prev, empId];
    });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return; // guard against double-submit
    setMsg({ text: "", ok: true });

    if (!department) { setMsg({ text: "Please select a department.", ok: false }); return; }
    if (assignMode === ASSIGN_MODES.EMPLOYEE && assigneeIds.length === 0) {
      setMsg({ text: "Please select one or two employees, or switch to Whole Department.", ok: false });
      return;
    }
    if (!description.trim() || description.trim().length < 10) {
      setMsg({ text: "Please describe the issue in at least 10 characters.", ok: false });
      return;
    }
    if (!dueDate) { setMsg({ text: "Please choose a due date.", ok: false }); return; }
    if (dueDate < today) { setMsg({ text: "Due date cannot be in the past.", ok: false }); return; }

    const effectiveAssigneeIds = assignMode === ASSIGN_MODES.EMPLOYEE ? assigneeIds : [];

    const formData = new FormData();
    formData.append("department", department);
    effectiveAssigneeIds.forEach((id) => formData.append("assignee_ids", id));
    formData.append("priority", priority);
    formData.append("description", description.trim());
    formData.append("due_date", dueDate);
    if (file) formData.append("attachment", file);

    setSubmitting(true);
    try {
      const res = await fetch(`${API}/tickets/create`, {
        method: "POST",
        headers: authHeadersNoContentType(),
        body: formData,
      });
      const data = await parseResponse(res);
      assertOk(res, data, "Failed to raise the ticket");

      setDepartment(""); setAssignMode(ASSIGN_MODES.DEPARTMENT); setAssigneeIds([]);
      setPriority("medium"); setDescription(""); setDueDate(""); setFile(null);

      onCreated && onCreated();
      onSuccess && onSuccess({
        ticketNumber: data.ticket_number || `TKT-${data.id}`,
        ticketId: data.id,
      });
    } catch (err) {
      setMsg({ text: err.message, ok: false });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="tk-card">
      <div className="tk-card-title">🎫 Raise a New Ticket</div>
      {msg.text && <div className={`tk-alert ${msg.ok ? "tk-alert-success" : "tk-alert-error"}`}>{msg.text}</div>}

      <form onSubmit={handleSubmit}>
        <div className="tk-form-group full" style={{ marginBottom: 16 }}>
          <label className="tk-label">Department *</label>
          <div className="tk-dept-grid">
            {DEPARTMENTS.map((d) => (
              <button
                type="button"
                key={d}
                className={`tk-dept-btn${department === d ? " active" : ""}`}
                onClick={() => pickDepartment(d)}
              >
                {d}
              </button>
            ))}
          </div>
        </div>

        {department && (
          <div className="tk-form-group full" style={{ marginBottom: 16 }}>
            <label className="tk-label">Assign To *</label>
            <div className="tk-dept-grid" style={{ marginBottom: 10 }}>
              <button
                type="button"
                className={`tk-dept-btn${assignMode === ASSIGN_MODES.DEPARTMENT ? " active" : ""}`}
                onClick={() => pickAssignMode(ASSIGN_MODES.DEPARTMENT)}
              >
                🏢 Whole Department
              </button>
              <button
                type="button"
                className={`tk-dept-btn${assignMode === ASSIGN_MODES.EMPLOYEE ? " active" : ""}`}
                onClick={() => pickAssignMode(ASSIGN_MODES.EMPLOYEE)}
                disabled={employeesInDept.length === 0}
                title={employeesInDept.length === 0 ? `No other active employees found in ${department}` : ""}
              >
                👤 Specific Employee{employeesInDept.length ? ` (${employeesInDept.length})` : ""}
              </button>
            </div>

            {assignMode === ASSIGN_MODES.DEPARTMENT ? (
              <p style={{ fontSize: 13, color: "#667085", margin: 0 }}>
                Routes to the {department} Growth Manager / department inbox — any manager or GM in {department} can pick it up.
              </p>
            ) : employeesInDept.length === 0 ? (
              <p style={{ fontSize: 13, color: "#e67e22", margin: 0 }}>
                No other active employees found in {department} yet.
              </p>
            ) : (
              <>
                <p style={{ fontSize: 12.5, color: "#667085", margin: "0 0 8px" }}>
                  Pick up to {MAX_ASSIGNEES} people in {department}. Each one gets an email and a notification in their dashboard.
                </p>
                <div className="tk-employee-checklist">
                  {employeesInDept.map((emp) => {
                    const checked = assigneeIds.includes(emp.id);
                    const disabled = !checked && assigneeIds.length >= MAX_ASSIGNEES;
                    return (
                      <label
                        key={emp.id}
                        className={`tk-employee-check${checked ? " checked" : ""}${disabled ? " disabled" : ""}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          onChange={() => toggleAssignee(emp.id)}
                        />
                        <span>{emp.name} — {emp.designation || emp.role}</span>
                      </label>
                    );
                  })}
                </div>
                {assigneeIds.length >= MAX_ASSIGNEES && (
                  <p style={{ fontSize: 12, color: "#98a2b3", margin: "6px 0 0" }}>
                    Maximum of {MAX_ASSIGNEES} employees reached. Uncheck one to pick someone else.
                  </p>
                )}
              </>
            )}
          </div>
        )}

        <div className="tk-form-grid">
          <div className="tk-form-group">
            <label className="tk-label">Priority *</label>
            <select className="tk-select" value={priority} onChange={(e) => setPriority(e.target.value)}>
              {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
            </select>
          </div>
          <div className="tk-form-group">
            <label className="tk-label">Due Date *</label>
            <input type="date" className="tk-input" min={today} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </div>

          <div className="tk-form-group full">
            <label className="tk-label">Description *</label>
            <textarea
              className="tk-textarea"
              placeholder="Describe the issue or request in detail…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="tk-form-group full">
            <label className="tk-label">Attachment (optional)</label>
            <div className="tk-dropzone">
              <input
                id="ticket-file-input"
                type="file"
                style={{ display: "none" }}
                onChange={(e) => setFile(e.target.files[0] || null)}
              />
              <button type="button" className="tk-btn tk-btn-secondary" onClick={() => document.getElementById("ticket-file-input").click()}>
                📎 Choose File
              </button>
              {file ? <span className="tk-file-name">{file.name}</span> : <span className="tk-file-placeholder">No file chosen · Max 10MB</span>}
            </div>
          </div>
        </div>

        <div style={{ marginTop: 20 }}>
          <button type="submit" className="tk-btn tk-btn-primary" disabled={submitting}>
            {submitting ? "⏳ Submitting…" : "🎫 Submit Ticket"}
          </button>
        </div>
      </form>
    </div>
  );
}

/* ─── Ticket list ─────────────────────────────────────────────── */
function TicketTable({ tickets, loading, onOpen, showRaisedBy, showAssignee, emptyIcon, emptyText }) {
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");

  const filtered = tickets.filter((t) => {
    const matchStatus = statusFilter === "all" || t.status === statusFilter;
    const q = search.toLowerCase();
    const assigneeNames = ticketAssigneeNames(t).join(" ").toLowerCase();
    const matchSearch =
      !q ||
      t.ticket_number?.toLowerCase().includes(q) ||
      t.description?.toLowerCase().includes(q) ||
      t.department?.toLowerCase().includes(q) ||
      assigneeNames.includes(q) ||
      t.raised_by_name?.toLowerCase().includes(q);
    return matchStatus && matchSearch;
  });

  return (
    <div className="tk-card">
      <div className="tk-toolbar">
        <div className="tk-filter-group">
          <button className={`tk-filter-btn${statusFilter === "all" ? " active" : ""}`} onClick={() => setStatusFilter("all")}>
            All ({tickets.length})
          </button>
          {STATUSES.map((s) => {
            const count = tickets.filter((t) => t.status === s).length;
            if (count === 0) return null;
            return (
              <button key={s} className={`tk-filter-btn${statusFilter === s ? " active" : ""}`} onClick={() => setStatusFilter(s)}>
                {STATUS_META[s].label} ({count})
              </button>
            );
          })}
        </div>
        <input
          className="tk-search-input"
          placeholder="Search ticket #, department, description…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {loading ? (
        <div className="tk-loading">⏳ Loading tickets…</div>
      ) : filtered.length === 0 ? (
        <div className="tk-empty"><div className="tk-empty-icon">{emptyIcon}</div>{emptyText}</div>
      ) : (
        <div className="tk-table-wrap">
          <table className="tk-table">
            <thead>
              <tr>
                <th>Ticket</th>
                <th>Department</th>
                {showAssignee && <th>Assignee(s)</th>}
                {showRaisedBy && <th>Raised By</th>}
                <th>Priority</th>
                <th>Due Date</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((t) => {
                const names = ticketAssigneeNames(t);
                return (
                  <tr key={t.id} onClick={() => onOpen(t)}>
                    <td>
                      <div className="tk-id">{t.ticket_number || `#${t.id}`}</div>
                      <div style={{ fontSize: 12.5, color: "#475569", maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {t.description}
                      </div>
                    </td>
                    <td>{t.department}</td>
                    {showAssignee && (
                      <td>{names.length ? names.join(" & ") : <span style={{ color: "#98a2b3" }}>Dept. GM</span>}</td>
                    )}
                    {showRaisedBy && <td>{t.raised_by_name}</td>}
                    <td><span className={`tk-badge priority-${t.priority}`}>{PRIORITY_LABEL[t.priority] || t.priority}</span></td>
                    <td style={{ color: isOverdue(t) ? "#e11d48" : undefined, fontWeight: isOverdue(t) ? 700 : 400 }}>
                      {formatDate(t.due_date)}{isOverdue(t) ? " ⚠" : ""}
                    </td>
                    <td><span className={`tk-badge status-${t.status}`}>{STATUS_META[t.status]?.label || t.status}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ─── Ticket detail modal ───────────────────────────────────────── */
function TicketDetailModal({ ticketId, currentUser, onClose, onUpdated }) {
  const [ticket, setTicket] = useState(null);
  const [loading, setLoading] = useState(true);
  const [newStatus, setNewStatus] = useState("");
  const [savingStatus, setSavingStatus] = useState(false);
  const [comment, setComment] = useState("");
  const [postingComment, setPostingComment] = useState(false);
  const [msg, setMsg] = useState({ text: "", ok: true });

  const fetchDetail = useCallback(() => {
    setLoading(true);
    fetch(`${API}/tickets/${ticketId}`, { headers: authHeaders() })
      .then(async (r) => {
        const d = await parseResponse(r);
        if (!r.ok || !d.id) {
          setTicket(null);
        } else {
          setTicket(d);
          setNewStatus(d.status);
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [ticketId]);

  useEffect(() => { fetchDetail(); }, [fetchDetail]);

  // Uses deptMatches so an "IT Development" GM can manage an "IT" ticket.
  // For unassigned department tickets, any member of that department
  // (except the raiser) can work on it.
  const canManage =
    !!ticket &&
    !!currentUser &&
    (currentUser.role === "admin" ||
      ticketAssigneeIds(ticket).includes(currentUser.id) ||
      (deptMatches(ticket.department, currentUser.department) &&
        (currentUser.role === "manager" ||
          (currentUser.designation || "").toLowerCase().includes("gm") ||
          (ticketAssigneeIds(ticket).length === 0 &&
            ticket.raised_by_id !== currentUser.id))));

  const isRaiser = !!ticket && currentUser?.id === ticket.raised_by_id;

  // Accepts an explicit status so buttons don't rely on async state updates.
  async function handleStatusUpdate(statusOverride) {
    const target = typeof statusOverride === "string" ? statusOverride : newStatus;
    if (!target || target === ticket.status) return;
    setSavingStatus(true);
    setMsg({ text: "", ok: true });
    try {
      const res = await fetch(`${API}/tickets/${ticketId}/status`, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({ status: target }),
      });
      const data = await parseResponse(res);
      assertOk(res, data, "Failed to update status");
      setMsg({ text: "Status updated. The raiser has been notified.", ok: true });
      fetchDetail();
      onUpdated && onUpdated();
    } catch (err) {
      setMsg({ text: err.message, ok: false });
    } finally {
      setSavingStatus(false);
    }
  }

  async function handleAddComment() {
    if (!comment.trim()) return;
    setPostingComment(true);
    try {
      const res = await fetch(`${API}/tickets/${ticketId}/comment`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ message: comment.trim() }),
      });
      const data = await parseResponse(res);
      assertOk(res, data, "Failed to post comment");
      setComment("");
      fetchDetail();
    } catch (err) {
      setMsg({ text: err.message, ok: false });
    } finally {
      setPostingComment(false);
    }
  }

  function handleDownload() {
    fetch(`${API}/tickets/download/${ticketId}`, { headers: authHeadersNoContentType() })
      .then((r) => { if (!r.ok) throw new Error("not found"); return r.blob(); })
      .then((blob) => {
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = ticket.attachment_filename || "attachment";
        a.click();
        window.URL.revokeObjectURL(url);
      })
      .catch(() => setMsg({ text: "Attachment could not be downloaded.", ok: false }));
  }

  return (
    <div className="tk-modal-overlay" onClick={onClose}>
      <div className="tk-modal" onClick={(e) => e.stopPropagation()}>
        <div className="tk-modal-header">
          <div>
            <h3 style={{ margin: 0, color: "#172033" }}>
              {loading ? "Ticket" : (ticket?.ticket_number || `Ticket #${ticketId}`)}
            </h3>
            {!loading && ticket && <p style={{ margin: "4px 0 0", color: "#667085", fontSize: 13 }}>{ticket.department} department</p>}
          </div>
          <button className="tk-modal-close" onClick={onClose}>×</button>
        </div>

        {loading ? (
          <div className="tk-loading">⏳ Loading ticket…</div>
        ) : !ticket ? (
          <div className="tk-empty"><div className="tk-empty-icon">⚠️</div>Could not load this ticket.</div>
        ) : (
          <>
            {msg.text && <div className={`tk-alert ${msg.ok ? "tk-alert-success" : "tk-alert-error"}`}>{msg.text}</div>}

            <div className="tk-detail-grid">
              <div className="tk-detail-item">
                <div className="tk-detail-label">Raised By</div>
                <div className="tk-detail-value">{ticket.raised_by_name} ({ticket.raised_by_department})</div>
              </div>
              <div className="tk-detail-item">
                <div className="tk-detail-label">Assigned To</div>
                <div className="tk-detail-value">
                  {ticketAssigneeNames(ticket).length
                    ? ticketAssigneeNames(ticket).join(" & ")
                    : `${ticket.department} Growth Manager`}
                </div>
              </div>
              <div className="tk-detail-item">
                <div className="tk-detail-label">Priority</div>
                <div className="tk-detail-value"><span className={`tk-badge priority-${ticket.priority}`}>{PRIORITY_LABEL[ticket.priority] || ticket.priority}</span></div>
              </div>
              <div className="tk-detail-item">
                <div className="tk-detail-label">Due Date</div>
                <div className="tk-detail-value" style={{ color: isOverdue(ticket) ? "#e11d48" : undefined }}>
                  {formatDate(ticket.due_date)}{isOverdue(ticket) ? " (overdue)" : ""}
                </div>
              </div>
              <div className="tk-detail-item">
                <div className="tk-detail-label">Created</div>
                <div className="tk-detail-value">{formatDateTime(ticket.created_at)}</div>
              </div>
              <div className="tk-detail-item">
                <div className="tk-detail-label">Current Status</div>
                <div className="tk-detail-value"><span className={`tk-badge status-${ticket.status}`}>{STATUS_META[ticket.status]?.label || ticket.status}</span></div>
              </div>
            </div>

            <div className="tk-desc-box">{ticket.description}</div>

            {ticket.attachment_filename && (
              <button className="tk-attachment-link" onClick={handleDownload} style={{ background: "none", border: "none", cursor: "pointer" }}>
                📎 {ticket.attachment_filename} — download
              </button>
            )}

            {canManage && ticket.status !== "closed" && (
              <div className="tk-status-row">
                <label className="tk-label" style={{ marginBottom: 0 }}>Update status:</label>
                <select className="tk-select" style={{ maxWidth: 220 }} value={newStatus} onChange={(e) => setNewStatus(e.target.value)}>
                  {STATUSES.map((s) => <option key={s} value={s}>{STATUS_META[s].label}</option>)}
                </select>
                <button
                  className="tk-btn tk-btn-primary tk-btn-sm"
                  onClick={() => handleStatusUpdate()}
                  disabled={savingStatus || newStatus === ticket.status}
                >
                  {savingStatus ? "Saving…" : "Update"}
                </button>
              </div>
            )}

            {isRaiser && ticket.status === "resolved" && (
              <div className="tk-status-row">
                <span style={{ fontSize: 13.5 }}>Happy with the resolution?</span>
                <button
                  className="tk-btn tk-btn-primary tk-btn-sm"
                  disabled={savingStatus}
                  onClick={() => handleStatusUpdate("closed")}
                >
                  ✓ Close Ticket
                </button>
                <button
                  className="tk-btn tk-btn-secondary tk-btn-sm"
                  disabled={savingStatus}
                  onClick={() => handleStatusUpdate("waiting_for_user")}
                >
                  Reopen — Still an Issue
                </button>
              </div>
            )}
            {isRaiser && ticket.status === "closed" && (
              <div className="tk-status-row">
                <span style={{ fontSize: 13.5 }}>Need to reopen this ticket?</span>
                <button
                  className="tk-btn tk-btn-secondary tk-btn-sm"
                  disabled={savingStatus}
                  onClick={() => handleStatusUpdate("open")}
                >
                  Reopen Ticket
                </button>
              </div>
            )}

            <div className="tk-card-title" style={{ marginTop: 20 }}>💬 Activity & Comments</div>
            <div className="tk-comments">
              {(!ticket.comments || ticket.comments.length === 0) ? (
                <p style={{ fontSize: 13, color: "#98a2b3" }}>No comments yet.</p>
              ) : ticket.comments.map((c) => (
                <div key={c.id} className="tk-comment">
                  <div className="tk-comment-meta">{c.author_name} · {formatDateTime(c.created_at)}</div>
                  <div className="tk-comment-text">{c.message}</div>
                </div>
              ))}
            </div>
            <div className="tk-comment-form">
              <textarea
                className="tk-textarea"
                placeholder="Add a comment or update…"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
              <button className="tk-btn tk-btn-primary" onClick={handleAddComment} disabled={postingComment || !comment.trim()}>
                {postingComment ? "Posting…" : "Post"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ─── Stat Card ─────────────────────────────────────────────────── */
function StatCard({ value, label, color, icon, accent }) {
  return (
    <div className={`tk-stat-card${accent ? " tk-stat-card-accent" : ""}`} style={accent ? { borderColor: color } : undefined}>
      <div className="tk-stat-num" style={{ color }}>{icon ? `${icon} ` : ""}{value}</div>
      <div className="tk-stat-label">{label}</div>
    </div>
  );
}

/* ─── CopperBook Panel (wrapper for the three sub-tabs) ────────── */
function CopperBookPanel({ user, allEmployees, initialOpenId }) {
  const [subTab, setSubTab] = useState(initialOpenId ? "mine" : "create");
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <>
      <div className="tk-tabs" style={{ marginBottom: 12 }}>
        <button className={`tk-tab${subTab === "create" ? " active" : ""}`} onClick={() => setSubTab("create")}>
          📘 New Request
        </button>
        <button className={`tk-tab${subTab === "mine" ? " active" : ""}`} onClick={() => setSubTab("mine")}>
          📤 My Requests
        </button>
        <button className={`tk-tab${subTab === "inbox" ? " active" : ""}`} onClick={() => setSubTab("inbox")}>
          📥 Department Inbox
        </button>
      </div>

      {subTab === "create" && (
        <CopperBookForm
          user={user}
          allEmployees={allEmployees}
          onCreated={() => {
            setRefreshKey((k) => k + 1);
            setSubTab("mine");
          }}
        />
      )}

      {subTab === "mine" && (
        <CopperBookTable key={`mine-${refreshKey}`} user={user} mode="mine" initialOpenId={initialOpenId} />
      )}

      {subTab === "inbox" && (
        <CopperBookTable key={`inbox-${refreshKey}`} user={user} mode="inbox" initialOpenId={initialOpenId} />
      )}
    </>
  );
}

/* ─── Main export ────────────────────────────────────────────────── */
export default function TicketManagement({ user, allEmployees = [] }) {
  const [tab, setTab] = useState("raise");
  const [myTickets, setMyTickets] = useState([]);
  const [inboxTickets, setInboxTickets] = useState([]);
  const [loadingMine, setLoadingMine] = useState(true);
  const [loadingInbox, setLoadingInbox] = useState(true);
  const [openTicketId, setOpenTicketId] = useState(null);
  const [successInfo, setSuccessInfo] = useState(null);
  const [toast, setToast] = useState("");

  const [searchParams] = useSearchParams();
  const openIdFromUrl = searchParams.get("open");

  useEffect(() => {
    if (openIdFromUrl) {
      setTab("copperbook");
    }
  }, [openIdFromUrl]);

  const canViewCopperBook = canAccessCopperBook(user);

  const fetchMine = useCallback(() => {
    setLoadingMine(true);
    fetch(`${API}/tickets/my`, { headers: authHeaders() })
      .then(parseResponse)
      .then((d) => { setMyTickets(d.tickets || []); setLoadingMine(false); })
      .catch(() => setLoadingMine(false));
  }, []);

  const fetchInbox = useCallback(() => {
    setLoadingInbox(true);
    fetch(`${API}/tickets/inbox`, { headers: authHeaders() })
      .then(parseResponse)
      .then((d) => { setInboxTickets(d.tickets || []); setLoadingInbox(false); })
      .catch(() => setLoadingInbox(false));
  }, []);

  useEffect(() => { fetchMine(); fetchInbox(); }, [fetchMine, fetchInbox]);

  function refreshAll() { fetchMine(); fetchInbox(); }

  function handleCreated({ ticketNumber, ticketId }) {
    setSuccessInfo({ ticketNumber, ticketId });
    setToast("Ticket successfully submitted.");
    setTab("mine");
  }

  const inboxLabel =
    user?.role === "admin" ? "All Tickets" :
    (user?.role === "manager" || (user?.designation || "").toLowerCase().includes("gm")) ? "Department Inbox" :
    "Assigned to Me";

  const totalCount = inboxTickets.length;
  const newCount = inboxTickets.filter((t) => t.status === "open").length;
  const assignedCount = inboxTickets.filter((t) => t.status === "assigned").length;
  const inProgressCount = inboxTickets.filter((t) => t.status === "in_progress").length;
  const pendingCount = inboxTickets.filter((t) => t.status === "waiting_for_user").length;
  const resolvedCount = inboxTickets.filter((t) => t.status === "resolved" || t.status === "closed").length;

  return (
    <div className="tk-root">
      <div className="tk-header">
        <div>
          <h2 className="tk-title">Ticket Management</h2>
          <p className="tk-subtitle">Raise cross-department requests and track them through to resolution.</p>
        </div>
        <button className="tk-btn tk-btn-primary" onClick={() => setTab("raise")}>
          + Raise Ticket
        </button>
      </div>

      <div className="tk-tabs">
        <button className={`tk-tab${tab === "raise" ? " active" : ""}`} onClick={() => setTab("raise")}>
          🎫 Raise Ticket
        </button>
        <button className={`tk-tab${tab === "mine" ? " active" : ""}`} onClick={() => setTab("mine")}>
          📤 My Tickets ({myTickets.length})
        </button>
        <button className={`tk-tab${tab === "inbox" ? " active" : ""}`} onClick={() => setTab("inbox")}>
          📥 {inboxLabel} ({inboxTickets.length})
        </button>

        {canViewCopperBook && (
          <button className={`tk-tab${tab === "copperbook" ? " active" : ""}`} onClick={() => setTab("copperbook")}>
            📘 CopperBook
          </button>
        )}
      </div>

      {tab === "raise" && (
        <RaiseTicketForm
          user={user}
          allEmployees={allEmployees}
          onCreated={refreshAll}
          onSuccess={handleCreated}
        />
      )}

      {tab === "mine" && (
        <TicketTable
          tickets={myTickets}
          loading={loadingMine}
          onOpen={(t) => setOpenTicketId(t.id)}
          showAssignee
          emptyIcon="📤"
          emptyText="You haven't raised any tickets yet."
        />
      )}

      {tab === "inbox" && (
        <>
          <div className="tk-stats tk-stats-six">
            <StatCard value={totalCount}      label="Total Tickets"       color="#2563eb" icon="🎫" />
            <StatCard value={newCount}        label="New / Submitted"     color="#0ea5e9" icon="🆕" />
            <StatCard value={assignedCount}   label="Department Assigned" color="#7c3aed" icon="🏢" />
            <StatCard value={inProgressCount} label="In Progress"         color="#b45309" icon="⏳" />
            <StatCard value={pendingCount}    label="Pending"             color="#92700e" icon="⏸" />
            <StatCard value={resolvedCount}   label="Resolved"            color="#16a34a" icon="✓" accent />
          </div>

          <TicketTable
            tickets={inboxTickets}
            loading={loadingInbox}
            onOpen={(t) => setOpenTicketId(t.id)}
            showRaisedBy
            emptyIcon="📥"
            emptyText="Nothing here right now — you're all caught up."
          />
        </>
      )}

      {canViewCopperBook && tab === "copperbook" && (
        <CopperBookPanel user={user} allEmployees={allEmployees} initialOpenId={openIdFromUrl} />
      )}

      {openTicketId && (
        <TicketDetailModal
          ticketId={openTicketId}
          currentUser={user}
          onClose={() => setOpenTicketId(null)}
          onUpdated={refreshAll}
        />
      )}

      {successInfo && (
        <SuccessPopup
          ticketNumber={successInfo.ticketNumber}
          onClose={() => setSuccessInfo(null)}
          onView={() => {
            const id = successInfo.ticketId;
            setSuccessInfo(null);
            setOpenTicketId(id);
          }}
        />
      )}

      {toast && <Toast text={toast} onDone={() => setToast("")} />}
    </div>
  );
}
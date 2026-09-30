// frontend/src/pages/shared/CopperBookForm.jsx
import { useState } from "react";

const API = "http://localhost:5000/api";
const DEPARTMENTS = ["PCM", "IT", "CareDx", "MedTech", "HR"];
const MAX_FILES = 5;
const MAX_FILE_MB = 10;

export default function CopperBookForm({ user, allEmployees = [], onCreated }) {
  const [department, setDepartment] = useState("");
  const [assignMode, setAssignMode] = useState("department");
  const [assigneeIds, setAssigneeIds] = useState([]);
  const [purpose, setPurpose] = useState("");
  const [description, setDescription] = useState("");
  const [remarks, setRemarks] = useState("");
  const [files, setFiles] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState({ text: "", ok: true });

  const employeesInDept = department
    ? allEmployees.filter(
        (e) => e.department === department && e.id !== user?.id && e.is_active !== false
      )
    : [];

  function pickDepartment(d) {
    setDepartment(d);
    setAssignMode("department");
    setAssigneeIds([]);
  }

  function pickAssignMode(mode) {
    setAssignMode(mode);
    if (mode === "department") setAssigneeIds([]);
  }

  function toggleAssignee(id) {
    setAssigneeIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function handleFiles(e) {
    const list = Array.from(e.target.files || []);
    const oversized = list.filter((f) => f.size > MAX_FILE_MB * 1024 * 1024);
    if (oversized.length) {
      setMsg({ text: `Each file must be under ${MAX_FILE_MB}MB.`, ok: false });
      return;
    }
    setFiles(list.slice(0, MAX_FILES));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setMsg({ text: "", ok: true });

    if (!department) return setMsg({ text: "Please select a department.", ok: false });
    if (assignMode === "employee" && assigneeIds.length === 0)
      return setMsg({ text: "Select at least one employee, or switch to Whole Department.", ok: false });
    if (!purpose.trim()) return setMsg({ text: "Purpose (subject) is required.", ok: false });
    if (description.trim().length < 10)
      return setMsg({ text: "Description must be at least 10 characters.", ok: false });

    const fd = new FormData();
    fd.append("department", department);
    fd.append("assignee_mode", assignMode);
    if (assignMode === "employee") assigneeIds.forEach((id) => fd.append("assignee_ids", id));
    fd.append("purpose", purpose.trim());
    fd.append("description", description.trim());
    fd.append("remarks", remarks.trim());
    files.forEach((f) => fd.append("attachments", f));

    setSubmitting(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/copperbook/create`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to submit CopperBook request.");

      setMsg({ text: `✓ Submitted ${data.request_number} to Finance.`, ok: true });
      setDepartment("");
      setAssignMode("department");
      setAssigneeIds([]);
      setPurpose("");
      setDescription("");
      setRemarks("");
      setFiles([]);
      onCreated && onCreated(data);
    } catch (err) {
      setMsg({ text: err.message, ok: false });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="tk-card">
      <div className="tk-card-title">📘 New CopperBook Request</div>
      <p style={{ fontSize: 13, color: "#667085", marginTop: -4, marginBottom: 12 }}>
        Sends a formal request to the Finance team. Finance can approve, reject, or forward it to the CEO.
      </p>

      {msg.text && (
        <div className={`tk-alert ${msg.ok ? "tk-alert-success" : "tk-alert-error"}`}>
          {msg.text}
        </div>
      )}

      <form onSubmit={handleSubmit}>
        {/* Department */}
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

        {/* Assignee mode */}
        {department && (
          <div className="tk-form-group full" style={{ marginBottom: 16 }}>
            <label className="tk-label">Route To *</label>
            <div className="tk-dept-grid" style={{ marginBottom: 10 }}>
              <button
                type="button"
                className={`tk-dept-btn${assignMode === "department" ? " active" : ""}`}
                onClick={() => pickAssignMode("department")}
              >
                🏢 Whole Department
              </button>
              <button
                type="button"
                className={`tk-dept-btn${assignMode === "employee" ? " active" : ""}`}
                onClick={() => pickAssignMode("employee")}
                disabled={employeesInDept.length === 0}
              >
                👤 Specific Employee{employeesInDept.length ? ` (${employeesInDept.length})` : ""}
              </button>
            </div>

            {assignMode === "department" ? (
              <p style={{ fontSize: 13, color: "#667085", margin: 0 }}>
                Finance will see this as a {department} department-level request.
              </p>
            ) : employeesInDept.length === 0 ? (
              <p style={{ fontSize: 13, color: "#e67e22", margin: 0 }}>
                No other active employees found in {department}.
              </p>
            ) : (
              <div className="tk-employee-checklist">
                {employeesInDept.map((emp) => {
                  const checked = assigneeIds.includes(emp.id);
                  return (
                    <label
                      key={emp.id}
                      className={`tk-employee-check${checked ? " checked" : ""}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAssignee(emp.id)}
                      />
                      <span>{emp.name} — {emp.designation || emp.role}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Purpose */}
        <div className="tk-form-group full" style={{ marginBottom: 16 }}>
          <label className="tk-label">Purpose (Subject) *</label>
          <input
            className="tk-input"
            placeholder="e.g. Approval for Q1 lab equipment purchase"
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            maxLength={255}
          />
        </div>

        {/* Description */}
        <div className="tk-form-group full" style={{ marginBottom: 16 }}>
          <label className="tk-label">Description *</label>
          <textarea
            className="tk-textarea"
            rows={6}
            placeholder="Describe the request in detail — what, why, expected outcome…"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        {/* Remarks */}
        <div className="tk-form-group full" style={{ marginBottom: 16 }}>
          <label className="tk-label">Remarks</label>
          <textarea
            className="tk-textarea"
            rows={2}
            placeholder="Optional additional notes"
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
          />
        </div>

        {/* Attachments */}
        <div className="tk-form-group full" style={{ marginBottom: 16 }}>
          <label className="tk-label">Attachments (optional)</label>
          <div className="tk-dropzone">
            <input
              id="cb-file-input"
              type="file"
              multiple
              style={{ display: "none" }}
              onChange={handleFiles}
            />
            <button
              type="button"
              className="tk-btn tk-btn-secondary"
              onClick={() => document.getElementById("cb-file-input").click()}
            >
              📎 Choose Files
            </button>
            {files.length ? (
              <span className="tk-file-name">
                {files.length} file{files.length > 1 ? "s" : ""} ·{" "}
                {files.map((f) => f.name).join(", ")}
              </span>
            ) : (
              <span className="tk-file-placeholder">
                Up to {MAX_FILES} files · Max {MAX_FILE_MB}MB each
              </span>
            )}
          </div>
        </div>

        <div style={{ marginTop: 8 }}>
          <button
            type="submit"
            className="tk-btn tk-btn-primary"
            disabled={submitting}
          >
            {submitting ? "⏳ Submitting…" : "📘 Submit to Finance"}
          </button>
        </div>
      </form>
    </div>
  );
}
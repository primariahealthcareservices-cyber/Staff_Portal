// frontend/src/pages/shared/CopperBookForm.jsx
import { useState, useMemo, useEffect, useCallback } from "react";
import toast from "react-hot-toast";

const API = import.meta.env.VITE_API_URL || "/api";
const DEPARTMENTS = [
  "PCM", "IT", "CareDx", "MedTech", "HR",
  "Pharmacy", "Office Administration", "General Expenses",
];
const PAYROLL_DEPARTMENT = "Office Administration";
const GENERAL_EXPENSE_DEPARTMENT = "General Expenses";
const MAX_FILES = 5;
const MAX_FILE_MB = 10;
const SEARCH_LIMIT = 20;

export default function CopperBookForm({ user, allEmployees = [], onCreated }) {
  const [department, setDepartment] = useState("");
  const [assignMode, setAssignMode] = useState("department");
  const [assigneeIds, setAssigneeIds] = useState([]);
  const [purpose, setPurpose] = useState("");
  const [description, setDescription] = useState("");
  const [remarks, setRemarks] = useState("");
  const [amount, setAmount] = useState("");
  const [files, setFiles] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState({ text: "", ok: true });

  const [employeeEntries, setEmployeeEntries] = useState([]);
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [employeeFiles, setEmployeeFiles] = useState({});   // ✅ NEW: { employee_id: File }

  const isPayroll = department === PAYROLL_DEPARTMENT;
  const isGeneralExpense = department === GENERAL_EXPENSE_DEPARTMENT;

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(employeeSearch), 250);
    return () => clearTimeout(t);
  }, [employeeSearch]);

  const employeesInDept = useMemo(() => {
    if (!department || isPayroll || isGeneralExpense) return [];
    return allEmployees.filter(
      (e) => e.department === department && e.id !== user?.id && e.is_active !== false
    );
  }, [department, isPayroll, isGeneralExpense, allEmployees, user]);

  const payrollCandidates = useMemo(() => {
    if (!isPayroll) return [];
    const picked = new Set(employeeEntries.map((e) => String(e.employee_id)));
    const q = debouncedSearch.trim().toLowerCase();

    const filtered = allEmployees.filter((e) => {
      if (e.is_active === false) return false;
      if (picked.has(String(e.id))) return false;
      if (!q) return true;
      return (
        e.name?.toLowerCase().includes(q) ||
        e.department?.toLowerCase().includes(q) ||
        e.email?.toLowerCase().includes(q)
      );
    });
    return filtered.slice(0, SEARCH_LIMIT);
  }, [isPayroll, allEmployees, employeeEntries, debouncedSearch]);

  // ── Actions ────────────────────────────────────────────────────
  function pickDepartment(d) {
    setDepartment(d);
    setAssignMode("department");
    setAssigneeIds([]);
    setEmployeeEntries([]);
    setEmployeeFiles({});
    setEmployeeSearch("");
    setDebouncedSearch("");
    setAmount("");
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

  function addEmployeeEntry(emp) {
    if (employeeEntries.some((e) => String(e.employee_id) === String(emp.id))) return;
    setEmployeeEntries((prev) => [
      ...prev,
      {
        employee_id: emp.id,
        employee_name: emp.name,
        employee_department: emp.department || "",
        monthly_salary: "",
        td_da: "",
      },
    ]);
    setEmployeeSearch("");
    setDebouncedSearch("");
  }

  const updateEmployeeEntry = useCallback((employeeId, field, value) => {
    setEmployeeEntries((prev) =>
      prev.map((e) => (e.employee_id === employeeId ? { ...e, [field]: value } : e))
    );
  }, []);

  const removeEmployeeEntry = useCallback((employeeId) => {
    setEmployeeEntries((prev) => prev.filter((e) => e.employee_id !== employeeId));
    setEmployeeFiles((prev) => {
      const next = { ...prev };
      delete next[employeeId];
      return next;
    });
  }, []);

  function setEmployeeFile(employeeId, file) {
    setEmployeeFiles((prev) => {
      const next = { ...prev };
      if (file) next[employeeId] = file;
      else delete next[employeeId];
      return next;
    });
  }

  function entryTotal(e) {
    return (parseFloat(e.monthly_salary) || 0) + (parseFloat(e.td_da) || 0);
  }

  function payrollGrandTotal() {
    return employeeEntries.reduce((sum, e) => sum + entryTotal(e), 0);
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
    if (!purpose.trim()) return setMsg({ text: "Purpose (subject) is required.", ok: false });
    if (description.trim().length < 10)
      return setMsg({ text: "Description must be at least 10 characters.", ok: false });

    if (isGeneralExpense) {
      const amt = parseFloat(amount);
      if (!Number.isFinite(amt) || amt <= 0)
        return setMsg({ text: "Please enter a valid amount greater than 0.", ok: false });
    }

    if (isPayroll) {
      if (employeeEntries.length === 0)
        return setMsg({ text: "Add at least one employee entry.", ok: false });
      for (const ent of employeeEntries) {
        const ms = parseFloat(ent.monthly_salary);
        const td = parseFloat(ent.td_da);
        if (!Number.isFinite(ms) && !Number.isFinite(td))
          return setMsg({ text: `Enter salary or TD/DA for ${ent.employee_name}.`, ok: false });
      }
    } else if (!isGeneralExpense && assignMode === "employee" && assigneeIds.length === 0) {
      return setMsg({ text: "Select at least one employee, or switch to Whole Department.", ok: false });
    }

    const fd = new FormData();
    fd.append("department", department);
    fd.append("assignee_mode", isPayroll || isGeneralExpense ? "department" : assignMode);
    if (!isPayroll && !isGeneralExpense && assignMode === "employee") {
      assigneeIds.forEach((id) => fd.append("assignee_ids", id));
    }
    fd.append("purpose", purpose.trim());
    fd.append("description", description.trim());
    fd.append("remarks", remarks.trim());

    if (isGeneralExpense) {
      fd.append("amount", String(parseFloat(amount)));
    }

    if (isPayroll) {
      const payload = employeeEntries.map((e) => ({
        employee_id: e.employee_id,
        employee_name: e.employee_name,
        employee_department: e.employee_department,
        monthly_salary: parseFloat(e.monthly_salary) || 0,
        td_da: parseFloat(e.td_da) || 0,
      }));
      fd.append("employee_entries", JSON.stringify(payload));

      // ✅ Per-employee files, indexed to match the payload array
      employeeEntries.forEach((e, idx) => {
        const f = employeeFiles[e.employee_id];
        if (f) fd.append(`employee_file_${idx}`, f);
      });
    }

    files.forEach((f) => fd.append("attachments", f));

    setSubmitting(true);
    toast.loading("Submitting…", { id: "cb-submit" });

    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/copperbook/create`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to submit.");

      toast.success(`Submitted ${data.request_number}`, { id: "cb-submit" });
      setMsg({ text: `✓ Submitted ${data.request_number}`, ok: true });
      setDepartment("");
      setAssignMode("department");
      setAssigneeIds([]);
      setEmployeeEntries([]);
      setEmployeeFiles({});      // ✅ reset
      setEmployeeSearch("");
      setDebouncedSearch("");
      setPurpose("");
      setDescription("");
      setRemarks("");
      setAmount("");
      setFiles([]);
      onCreated && onCreated(data);
    } catch (err) {
      toast.error(err.message || "Failed.", { id: "cb-submit" });
      setMsg({ text: err.message, ok: false });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="tk-card">
      <div className="tk-card-title">📘 New CopperBook Request</div>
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

        {/* Non-payroll, non-general: assignee mode */}
        {department && !isPayroll && !isGeneralExpense && (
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
            {assignMode === "employee" && employeesInDept.length > 0 && (
              <div className="tk-employee-checklist">
                {employeesInDept.map((emp) => {
                  const checked = assigneeIds.includes(emp.id);
                  return (
                    <label key={emp.id} className={`tk-employee-check${checked ? " checked" : ""}`}>
                      <input type="checkbox" checked={checked} onChange={() => toggleAssignee(emp.id)} />
                      <span>{emp.name} — {emp.designation || emp.role}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* General Expenses: Amount */}
        {isGeneralExpense && (
          <div className="tk-form-group full" style={{ marginBottom: 16 }}>
            <label className="tk-label">Amount (₹) *</label>
            <input
              className="tk-input"
              type="number"
              step="0.01"
              min="0"
              placeholder="e.g. 15000.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <p style={{ fontSize: 12, color: "#667085", margin: "6px 0 0" }}>
              Enter the total amount being requested. This will appear on the Finance and CEO approval screens.
            </p>
          </div>
        )}

        {/* Payroll mode: employee search + entries table */}
        {isPayroll && (
          <div className="tk-form-group full" style={{ marginBottom: 16 }}>
            <label className="tk-label">Search & Add Employees *</label>

            <input
              className="tk-input"
              placeholder="Type employee name or department to search…"
              value={employeeSearch}
              onChange={(e) => setEmployeeSearch(e.target.value)}
              autoComplete="off"
            />

            {employeeSearch.trim() && payrollCandidates.length > 0 && (
              <div
                style={{
                  border: "1px solid #e2e8f0", borderRadius: 8,
                  maxHeight: 260, overflowY: "auto", marginTop: 6,
                }}
              >
                {payrollCandidates.map((emp) => (
                  <div
                    key={emp.id}
                    onClick={() => addEmployeeEntry(emp)}
                    style={{
                      padding: "8px 12px", cursor: "pointer",
                      borderBottom: "1px solid #f1f5f9",
                      display: "flex", justifyContent: "space-between",
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = "#eff6ff")}
                    onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                  >
                    <span><b>{emp.name}</b></span>
                    <span style={{ color: "#64748b", fontSize: 13 }}>{emp.department}</span>
                  </div>
                ))}
              </div>
            )}

            {employeeSearch.trim() && payrollCandidates.length === 0 && (
              <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 6 }}>
                No matching employees (or already added).
              </div>
            )}

            {employeeEntries.length > 0 && (
              <div className="tk-table-wrap" style={{ marginTop: 16 }}>
                <table className="tk-table">
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th>Department</th>
                      <th style={{ width: 140 }}>Monthly Salary</th>
                      <th style={{ width: 110 }}>TD/DA</th>
                      <th style={{ width: 120 }}>Total</th>
                      <th style={{ width: 190 }}>Upload (optional)</th>
                      <th style={{ width: 50 }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {employeeEntries.map((e) => (
                      <tr key={e.employee_id}>
                        <td><b>{e.employee_name}</b></td>
                        <td>{e.employee_department}</td>
                        <td>
                          <input
                            className="tk-input" type="number" step="0.01" min="0"
                            value={e.monthly_salary}
                            onChange={(ev) => updateEmployeeEntry(e.employee_id, "monthly_salary", ev.target.value)}
                          />
                        </td>
                        <td>
                          <input
                            className="tk-input" type="number" step="0.01" min="0"
                            value={e.td_da}
                            onChange={(ev) => updateEmployeeEntry(e.employee_id, "td_da", ev.target.value)}
                          />
                        </td>
                        <td style={{ fontWeight: 700 }}>
                          ₹ {entryTotal(e).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </td>
                        <td>
                          <input
                            type="file"
                            accept=".pdf,.jpg,.jpeg,.png,.gif,.webp,.doc,.docx,.xls,.xlsx,.csv"
                            onChange={(ev) =>
                              setEmployeeFile(e.employee_id, ev.target.files?.[0] || null)
                            }
                            style={{ fontSize: 12, maxWidth: 180 }}
                          />
                          {employeeFiles[e.employee_id] && (
                            <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>
                              {employeeFiles[e.employee_id].name}
                            </div>
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            onClick={() => removeEmployeeEntry(e.employee_id)}
                            style={{
                              background: "none", border: "none",
                              cursor: "pointer", color: "#dc2626", fontSize: 18,
                            }}
                            title="Remove"
                          >
                            ×
                          </button>
                        </td>
                      </tr>
                    ))}
                    <tr style={{ background: "#f8fafc" }}>
                      <td colSpan={4} style={{ textAlign: "right", fontWeight: 600 }}>
                        Grand Total:
                      </td>
                      <td style={{ fontWeight: 700 }}>
                        ₹ {payrollGrandTotal().toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </td>
                      <td colSpan={2}></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Purpose */}
        <div className="tk-form-group full" style={{ marginBottom: 16 }}>
          <label className="tk-label">Purpose (Subject) *</label>
          <input
            className="tk-input"
            placeholder={
              isGeneralExpense
                ? "e.g. Office supplies reimbursement"
                : "e.g. Monthly payroll for October 2026"
            }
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
            rows={5}
            placeholder="Explain the request…"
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
            placeholder="Optional notes"
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
          />
        </div>

        {/* Attachments */}
        <div className="tk-form-group full" style={{ marginBottom: 16 }}>
          <label className="tk-label">Attachments (optional)</label>
          <div className="tk-dropzone">
            <input id="cb-file-input" type="file" multiple style={{ display: "none" }} onChange={handleFiles} />
            <button
              type="button"
              className="tk-btn tk-btn-secondary"
              onClick={() => document.getElementById("cb-file-input").click()}
            >
              📎 Choose Files
            </button>
            {files.length ? (
              <span className="tk-file-name">
                {files.length} file{files.length > 1 ? "s" : ""}
              </span>
            ) : (
              <span className="tk-file-placeholder">
                Up to {MAX_FILES} files · Max {MAX_FILE_MB}MB each
              </span>
            )}
          </div>
        </div>

        <button type="submit" className="tk-btn tk-btn-primary" disabled={submitting}>
          {submitting ? "⏳ Submitting…" : "📘 Submit to Finance"}
        </button>
      </form>
    </div>
  );
}
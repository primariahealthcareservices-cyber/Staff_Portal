// frontend/src/pages/shared/CopperBookTable.jsx
import { useEffect, useState, useCallback, useMemo, useRef } from "react";

const API = import.meta.env.VITE_API_URL || "/api";

const STATUS_LABEL = {
  pending: "Pending",
  forwarded_to_ceo: "Forwarded to CEO",
  approved: "Approved",
  rejected: "Rejected",
};

const STATUS_COLOR = {
  pending: "#b45309",
  forwarded_to_ceo: "#7c3aed",
  approved: "#16a34a",
  rejected: "#e11d48",
};

const ENTRY_STATUS_COLOR = {
  pending:  { bg: "#fef3c7", fg: "#92400e" },
  approved: { bg: "#dcfce7", fg: "#166534" },
  rejected: { bg: "#fee2e2", fg: "#991b1b" },
};

// Full list of CopperBook departments. Used for the Personal Amount form AND
// for the Department filter, so a department (e.g. "IT Sales") is always
// selectable even before any request has been raised for it.
const FALLBACK_DEPARTMENTS = [
  "Office Administration", "CareDx", "MedTech", "IT Development",
  "IT Sales", "PCM", "Everglades (Pharmacy)", "Corporate Management", "Dental",
];

function authHeaders() {
  const token = localStorage.getItem("token");
  return { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
}
function authHeadersNoContentType() {
  const token = localStorage.getItem("token");
  return { Authorization: `Bearer ${token}` };
}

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
  return dt.toLocaleString(undefined, {
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

function fmtMoney(v) {
  const n = Number(v || 0);
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtMonthLabel(m) {
  if (!m) return "—";
  const match = /^(\d{4})-(\d{2})$/.exec(String(m));
  if (!match) return m;
  const dt = new Date(Number(match[1]), Number(match[2]) - 1, 1);
  if (isNaN(dt)) return m;
  return dt.toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

function resolveAmount(r) {
  if (r.amount != null && r.amount !== "") return Number(r.amount);
  if (r.is_payroll && r.employee_entries?.length) {
    return r.employee_entries.reduce((s, e) => s + Number(e.total_amount || 0), 0);
  }
  return null;
}
function approvedAmount(r) {
  if (r.is_capital_equity) return 0;
  if (r.is_payroll && r.employee_entries?.length) {
    return r.employee_entries.reduce((s, e) => {
      const st = e.status === "pending" && (r.status === "approved" || r.status === "rejected")
        ? r.status : e.status;
      return st === "approved" ? s + Number(e.total_amount || 0) : s;
    }, 0);
  }
  return r.status === "approved" ? Number(resolveAmount(r) || 0) : 0;
}
function normalize(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}
function digitsOnly(s) {
  return String(s || "").replace(/\D/g, "");
}

function toYMD(d) {
  if (!d) return "";
  const dt = new Date(d);
  if (isNaN(dt)) return "";
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const day = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function todayYMD() { return toYMD(new Date()); }
function daysAgoYMD(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return toYMD(d);
}
function startOfMonthYMD() {
  const d = new Date();
  d.setDate(1);
  return toYMD(d);
}
function startOfYearYMD() {
  const d = new Date();
  d.setMonth(0, 1);
  return toYMD(d);
}

function buildPageNumbers(current, total) {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const out = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (current > 3) out.push("…");
  for (let i = start; i <= end; i++) out.push(i);
  if (current < total - 2) out.push("…");
  out.push(total);
  return out;
}

/* ─────────────────────── Available Cash Cell ─────────────────────── */
function CashCell({ row, canEdit, saving, onSave }) {
  const current = Number(row.current_balance || 0);
  const isManual = Boolean(row.cash_is_manual);
  const shown = Number(row.available_cash ?? current);

  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState("");

  const startEdit = () => {
    setVal(String(shown));
    setEditing(true);
  };
  const cancel = () => setEditing(false);

  const save = async () => {
    const trimmed = String(val).trim();
    const n = Number(trimmed);
    if (trimmed === "" || !Number.isFinite(n)) {
      alert("Please enter a valid amount.");
      return;
    }
    const ok = await onSave(row.month, n);
    if (ok) setEditing(false);
  };

  const smallBtn = {
    padding: "3px 8px", fontSize: 11, borderRadius: 4, cursor: "pointer",
    border: "1px solid #cbd5e1", background: "#fff", color: "#334155",
  };

  if (!canEdit) {
    return <span style={{ color: shown < 0 ? "#e11d48" : "#065f46" }}>{fmtMoney(shown)}</span>;
  }

  if (editing) {
    return (
      <div style={{ display: "inline-flex", gap: 4, alignItems: "center", justifyContent: "flex-end" }}>
        <input
          type="number"
          step="0.01"
          autoFocus
          value={val}
          disabled={saving}
          onChange={(e) => setVal(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") cancel();
          }}
          style={{ width: 120, padding: "4px 8px", textAlign: "right", border: "1px solid #2563eb", borderRadius: 4, fontSize: 12 }}
        />
        <button
          type="button"
          onClick={save}
          disabled={saving}
          style={{ ...smallBtn, background: "#16a34a", borderColor: "#16a34a", color: "#fff", fontWeight: 600 }}
        >
          {saving ? "Saving…" : "💾 Save"}
        </button>
        <button type="button" onClick={cancel} disabled={saving} style={smallBtn}>
          Cancel
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: "inline-flex", gap: 6, alignItems: "center", justifyContent: "flex-end" }}>
      <span style={{ color: shown < 0 ? "#e11d48" : isManual ? "#065f46" : "#94a3b8" }}>
        {fmtMoney(shown)}
      </span>
      {isManual ? (
        <span title="Saved manually" style={{ fontSize: 10, color: "#16a34a", fontWeight: 700 }}>✓ saved</span>
      ) : (
        <span title="Not entered yet — showing Current Balance" style={{ fontSize: 10, color: "#94a3b8" }}>auto</span>
      )}
      <button type="button" onClick={startEdit} style={smallBtn}>
        {isManual ? "✏️ Edit" : "Set"}
      </button>
    </div>
  );
}

/* ─────────────────────── Searchable Select ─────────────────────── */
function SearchableSelect({ options, value, onChange, placeholder = "Search…", inputStyle }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const wrapRef = useRef(null);

  useEffect(() => {
    const onDoc = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
        setQ("");
      }
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? options.filter((o) => o.toLowerCase().includes(s)) : options;
  }, [options, q]);

  const pick = (o) => {
    if (o === undefined) return;
    onChange(o);
    setOpen(false);
    setQ("");
  };

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setHi((h) => Math.min(h + 1, Math.max(filtered.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHi((h) => Math.max(h - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault(); // don't submit the form
      if (open) pick(filtered[hi]);
      else setOpen(true);
    } else if (e.key === "Escape") {
      setOpen(false);
      setQ("");
    }
  };

  return (
    <div ref={wrapRef} style={{ position: "relative" }}>
      <input
        type="text"
        style={inputStyle}
        placeholder={placeholder}
        value={open ? q : value}
        onFocus={() => { setOpen(true); setHi(0); }}
        onChange={(e) => { setQ(e.target.value); setHi(0); setOpen(true); }}
        onKeyDown={onKeyDown}
        autoComplete="off"
      />
      <span style={{ position: "absolute", right: 10, top: 9, fontSize: 11, color: "#94a3b8", pointerEvents: "none" }}>▼</span>
      {open && (
        <div style={{
          position: "absolute", top: "100%", left: 0, right: 0, zIndex: 20, marginTop: 2,
          background: "#fff", border: "1px solid #cbd5e1", borderRadius: 6,
          maxHeight: 200, overflowY: "auto", boxShadow: "0 8px 20px rgba(0,0,0,0.12)",
        }}>
          {filtered.length === 0 ? (
            <div style={{ padding: "8px 10px", fontSize: 13, color: "#94a3b8" }}>No match</div>
          ) : filtered.map((o, i) => (
            <div
              key={o}
              onMouseDown={(e) => { e.preventDefault(); pick(o); }}
              onMouseEnter={() => setHi(i)}
              style={{
                padding: "8px 10px", fontSize: 13, cursor: "pointer",
                background: i === hi ? "#eff6ff" : o === value ? "#f5f3ff" : "#fff",
                fontWeight: o === value ? 600 : 400,
              }}
            >
              {o}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ─────────────────────── Personal Amount Modal ───────────────────────
   Step 1 (list) : every employee who has taken an amount + search
   Step 2 (form) : ledger form (click a name, or "New Employee Entry")
   Ledger logic  : Total = Outstanding + New Amount     Balance = Total − Paid
   New Amount and Paid are OPTIONAL (blank = 0).
   Exported so CopperBookForm.jsx can reuse it.                              */
const PERSONAL_PAYMENT_TYPES = ["UPI", "Cash", "Card", "Cheque", "NEFT", "Bank", "Others"];

const lgInput = {
  width: "100%", padding: "8px 10px", fontSize: 14, boxSizing: "border-box",
  border: "1px solid #cbd5e1", borderRadius: 6, outline: "none", background: "#fff",
};
const lgReadonly = { ...lgInput, background: "#f3f4f6", color: "#334155" };
const lgLabel = { display: "block", fontSize: 12.5, fontWeight: 600, color: "#475569", marginBottom: 4 };
const lgTh = {
  textAlign: "left", padding: "6px 8px", fontSize: 12, color: "#475569",
  fontWeight: 700, background: "#f1f5f9", borderBottom: "1px solid #cbd5e1", whiteSpace: "nowrap",
};
const Req = () => <span style={{ color: "red" }}> *</span>;
const Opt = () => <span style={{ color: "#94a3b8", fontWeight: 400 }}> (optional)</span>;
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export function PersonalAmountModal({ open, onClose, onSaved }) {
  const [view, setView] = useState("list"); // "list" | "form"

  // ── list state ──
  const [summary, setSummary] = useState([]);
  const [loadingList, setLoadingList] = useState(false);
  const [listErr, setListErr] = useState("");
  const [listSearch, setListSearch] = useState("");

  // ── form state ──
  const [departments, setDepartments] = useState(FALLBACK_DEPARTMENTS);
  const [employeeName, setEmployeeName] = useState("");
  const [department, setDepartment] = useState("");
  const [entryDate, setEntryDate] = useState(todayYMD());
  const [newAmount, setNewAmount] = useState("");
  const [paid, setPaid] = useState("");
  const [paymentType, setPaymentType] = useState("");
  const [customPaymentType, setCustomPaymentType] = useState("");
  const [remarks, setRemarks] = useState("");

  const [history, setHistory] = useState([]);
  const [outstanding, setOutstanding] = useState(0);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");

  const resetForm = () => {
    setEmployeeName(""); setDepartment(""); setEntryDate(todayYMD());
    setNewAmount(""); setPaid(""); setPaymentType(""); setCustomPaymentType("");
    setRemarks(""); setHistory([]); setOutstanding(0); setErr(""); setOk("");
  };

  // when modal opens → show the list, load departments
  useEffect(() => {
    if (!open) return;
    setView("list");
    setListSearch("");
    resetForm();

    fetch(`${API}/copperbook/departments`, { headers: authHeaders(), cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.departments) && d.departments.length) setDepartments(d.departments);
      })
      .catch(() => {});
  }, [open]);

  // load the employee summary (on open and after every save)
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadingList(true);
    setListErr("");
    fetch(`${API}/copperbook/personal-amount/summary`, { headers: authHeaders(), cache: "no-store" })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
        return d;
      })
      .then((d) => { if (!cancelled) setSummary(d.employees || []); })
      .catch((e) => { if (!cancelled) setListErr(e.message || "Could not load employees."); })
      .finally(() => { if (!cancelled) setLoadingList(false); });
    return () => { cancelled = true; };
  }, [open, refreshKey]);

  // ledger history for the selected employee (debounced)
  useEffect(() => {
    if (!open || view !== "form") return;
    const name = employeeName.trim();
    if (!name) { setHistory([]); setOutstanding(0); return; }

    let cancelled = false;
    const t = setTimeout(async () => {
      setLoadingHistory(true);
      try {
        const res = await fetch(
          `${API}/copperbook/personal-amount/history?customer=${encodeURIComponent(name)}`,
          { headers: authHeaders(), cache: "no-store" }
        );
        const d = await res.json();
        if (!cancelled && res.ok) {
          setHistory(d.history || []);
          setOutstanding(Number(d.outstanding || 0));
        }
      } catch { /* ignore */ }
      finally { if (!cancelled) setLoadingHistory(false); }
    }, 300);

    return () => { cancelled = true; clearTimeout(t); };
  }, [open, view, employeeName, refreshKey]);

  const filteredSummary = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    if (!q) return summary;
    return summary.filter((s) =>
      (s.employee_name || "").toLowerCase().includes(q) ||
      (s.department || "").toLowerCase().includes(q)
    );
  }, [summary, listSearch]);

  const totals = useMemo(() => ({
    given: summary.reduce((a, s) => a + Number(s.total_given || 0), 0),
    paid: summary.reduce((a, s) => a + Number(s.total_paid || 0), 0),
    outstanding: summary.reduce((a, s) => a + Number(s.outstanding || 0), 0),
  }), [summary]);

  if (!open) return null;

  const openForm = (emp) => {
    resetForm();
    if (emp) {
      setEmployeeName(emp.employee_name || "");
      setDepartment(emp.department || "");
    }
    setView("form");
  };

  const backToList = () => {
    resetForm();
    setView("list");
  };

  // ── ledger maths (same as Billing Portal) ──
  const newAmt = parseFloat(newAmount) || 0;
  const paidAmt = parseFloat(paid) || 0;
  const totalAmount = round2(outstanding + newAmt);
  const balance = round2(totalAmount - paidAmt);
  const paymentRequired = paidAmt > 0;

  const submit = async (e) => {
    e.preventDefault();
    setErr(""); setOk("");

    if (!employeeName.trim()) return setErr("Employee name is required.");
    if (!department) return setErr("Select a department.");
    if (!entryDate) return setErr("Date is required.");
    if (newAmt < 0 || paidAmt < 0) return setErr("Amounts cannot be negative.");
    if (newAmt === 0 && paidAmt === 0)
      return setErr("Enter a New Amount, a Paid amount, or both.");
    if (totalAmount <= 0) return setErr("Total amount must be greater than 0.");
    if (paidAmt > totalAmount) return setErr("Paid cannot be more than the Total amount.");
    if (paymentRequired && !paymentType) return setErr("Select a payment type for the paid amount.");
    if (paymentType === "Others" && !customPaymentType.trim())
      return setErr("Please enter the custom payment type.");
    if (!remarks.trim()) return setErr("Remarks are required.");

    setSaving(true);
    try {
      const res = await fetch(`${API}/copperbook/personal-amount`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          employee_name: employeeName.trim(),
          department,
          date: entryDate,
          new_amount: newAmt,
          paid: paidAmt,
          payment_type: !paymentType
            ? ""
            : paymentType === "Others" ? customPaymentType.trim() : paymentType,
          remarks: remarks.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Save failed (HTTP ${res.status})`);

      setOk("Ledger entry saved.");
      setNewAmount(""); setPaid(""); setPaymentType(""); setCustomPaymentType(""); setRemarks("");
      setRefreshKey((k) => k + 1);   // reload history + outstanding + list
      onSaved?.(data.entry);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setSaving(false);
    }
  };

  const purpleBtn = {
    background: "#7c3aed", color: "#fff", border: "none", borderRadius: 8,
    padding: "8px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap",
  };

  return (
    <div
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{
        position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)",
        display: "flex", alignItems: "center", justifyContent: "center",
        zIndex: 1000, padding: 20,
      }}
    >
      <div style={{
        background: "#fff", borderRadius: 12, padding: 24,
        maxWidth: 820, width: "100%", maxHeight: "92vh", overflowY: "auto",
        boxShadow: "0 20px 60px rgba(0,0,0,0.25)",
      }}>
        {/* ───────────── Header ───────────── */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16, gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {view === "form" && (
              <button
                type="button" onClick={backToList}
                style={{ background: "#f1f5f9", border: "1px solid #cbd5e1", borderRadius: 6, padding: "4px 10px", fontSize: 13, cursor: "pointer", color: "#334155" }}
              >
                ← Back
              </button>
            )}
            <h3 style={{ margin: 0, color: "#172033", fontSize: 18 }}>
              {view === "list" ? "📒 Personal Amount — Employees" : "📒 Personal Amount — Ledger"}
            </h3>
          </div>
          <button
            type="button" onClick={onClose} aria-label="Close"
            style={{ background: "none", border: "none", fontSize: 24, cursor: "pointer", color: "#64748b", lineHeight: 1 }}
          >×</button>
        </div>

        {/* ───────────── LIST VIEW ───────────── */}
        {view === "list" && (
          <div>
            <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 12, flexWrap: "wrap" }}>
              <input
                type="text" style={{ ...lgInput, flex: 1, minWidth: 220 }}
                placeholder="🔍 Search employee name or department…"
                value={listSearch}
                onChange={(e) => setListSearch(e.target.value)}
                autoFocus
              />
              <button type="button" style={purpleBtn} onClick={() => openForm(null)}>
                ＋ New Employee Entry
              </button>
            </div>

            {summary.length > 0 && (
              <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 12.5, color: "#475569", marginBottom: 10 }}>
                <span><b>{summary.length}</b> employee{summary.length > 1 ? "s" : ""}</span>
                <span>Total given: <b>{fmtMoney(totals.given)}</b></span>
                <span>Total paid: <b>{fmtMoney(totals.paid)}</b></span>
                <span>Outstanding: <b style={{ color: "#b45309" }}>{fmtMoney(totals.outstanding)}</b></span>
              </div>
            )}

            {loadingList ? (
              <p style={{ fontSize: 13, color: "#94a3b8" }}>Loading employees…</p>
            ) : listErr ? (
              <div style={{ padding: "8px 12px", background: "#fef2f2", color: "#991b1b", border: "1px solid #fecaca", borderRadius: 6, fontSize: 13 }}>
                {listErr}
              </div>
            ) : summary.length === 0 ? (
              <div style={{ padding: 24, textAlign: "center", color: "#94a3b8", fontSize: 14 }}>
                No one has taken a personal amount yet.<br />
                Click <b>＋ New Employee Entry</b> to add the first one.
              </div>
            ) : filteredSummary.length === 0 ? (
              <div style={{ padding: 24, textAlign: "center", color: "#94a3b8", fontSize: 14 }}>
                No employees match “{listSearch}”.
              </div>
            ) : (
              <div style={{ maxHeight: "55vh", overflow: "auto", border: "1px solid #e5e7eb", borderRadius: 6 }}>
                <table style={{ width: "100%", minWidth: 680, borderCollapse: "collapse", fontSize: 13 }}>
                  <thead style={{ position: "sticky", top: 0 }}>
                    <tr>
                      <th style={lgTh}>#</th>
                      <th style={lgTh}>Employee</th>
                      <th style={lgTh}>Department</th>
                      <th style={{ ...lgTh, textAlign: "center" }}>Entries</th>
                      <th style={{ ...lgTh, textAlign: "right" }}>Total Given (₹)</th>
                      <th style={{ ...lgTh, textAlign: "right" }}>Total Paid (₹)</th>
                      <th style={{ ...lgTh, textAlign: "right" }}>Outstanding (₹)</th>
                      <th style={lgTh}>Last Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSummary.map((s, i) => (
                      <tr
                        key={s.employee_name}
                        onClick={() => openForm(s)}
                        style={{ borderTop: "1px solid #f3f4f6", cursor: "pointer" }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = "#f5f3ff")}
                        onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                        title="Click to open the ledger form"
                      >
                        <td style={{ padding: "8px", color: "#94a3b8" }}>{i + 1}</td>
                        <td style={{ padding: "8px", fontWeight: 600, color: "#6d28d9" }}>{s.employee_name}</td>
                        <td style={{ padding: "8px", color: "#475569" }}>{s.department || "—"}</td>
                        <td style={{ padding: "8px", textAlign: "center" }}>{s.entries}</td>
                        <td style={{ padding: "8px", textAlign: "right" }}>{fmtMoney(s.total_given)}</td>
                        <td style={{ padding: "8px", textAlign: "right" }}>{fmtMoney(s.total_paid)}</td>
                        <td style={{ padding: "8px", textAlign: "right", fontWeight: 700, color: s.outstanding > 0 ? "#b45309" : "#065f46" }}>
                          {fmtMoney(s.outstanding)}
                        </td>
                        <td style={{ padding: "8px", color: "#64748b" }}>{fmtDate(s.last_date)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 14 }}>
              <button type="button" className="tk-btn tk-btn-secondary" onClick={onClose}>Close</button>
            </div>
          </div>
        )}

        {/* ───────────── FORM VIEW ───────────── */}
        {view === "form" && (
          <form onSubmit={submit}>
            {/* Employee + Department */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
              <div>
                <label style={lgLabel}>Employee Name<Req /></label>
                <input
                  type="text" list="cb-pa-names" style={lgInput}
                  placeholder="Enter / search employee name"
                  value={employeeName}
                  onChange={(e) => setEmployeeName(e.target.value)}
                  autoComplete="off"
                />
                <datalist id="cb-pa-names">
                  {summary.map((s) => <option key={s.employee_name} value={s.employee_name} />)}
                </datalist>
              </div>
              <div>
                <label style={lgLabel}>Department<Req /></label>
                <select style={lgInput} value={department} onChange={(e) => setDepartment(e.target.value)}>
                  <option value="">Select department</option>
                  {departments.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
            </div>

            {/* Outstanding + history */}
            {employeeName.trim() && (
              <div style={{ marginBottom: 12 }}>
                <p style={{ fontSize: 13.5, color: "#6b7280", margin: "0 0 6px" }}>
                  Outstanding Balance: <strong style={{ color: outstanding > 0 ? "#b45309" : "#334155" }}>{fmtMoney(outstanding)}</strong>
                </p>
                {loadingHistory ? (
                  <p style={{ fontSize: 12.5, color: "#94a3b8", margin: 0 }}>Loading history…</p>
                ) : history.length > 0 ? (
                  <div style={{ maxHeight: 200, overflow: "auto", border: "1px solid #e5e7eb", borderRadius: 6 }}>
                    <table style={{ width: "100%", minWidth: 560, borderCollapse: "collapse", fontSize: 12.5 }}>
                      <thead style={{ position: "sticky", top: 0 }}>
                        <tr>
                          <th style={lgTh}>Date</th>
                          <th style={lgTh}>Particulars</th>
                          <th style={lgTh}>Payment</th>
                          <th style={{ ...lgTh, textAlign: "right" }}>Debit (₹)</th>
                          <th style={{ ...lgTh, textAlign: "right" }}>Credit (₹)</th>
                          <th style={{ ...lgTh, textAlign: "right" }}>Balance (₹)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {history.map((h) => (
                          <tr key={h.id} style={{ borderTop: "1px solid #f3f4f6" }}>
                            <td style={{ padding: "5px 8px", color: "#64748b" }}>{fmtDate(h.date)}</td>
                            <td style={{ padding: "5px 8px" }}>{h.particulars}</td>
                            <td style={{ padding: "5px 8px", color: "#64748b" }}>{h.payment_type || "—"}</td>
                            <td style={{ padding: "5px 8px", textAlign: "right" }}>{h.debit > 0 ? fmtMoney(h.debit) : "—"}</td>
                            <td style={{ padding: "5px 8px", textAlign: "right" }}>{h.credit > 0 ? fmtMoney(h.credit) : "—"}</td>
                            <td style={{ padding: "5px 8px", textAlign: "right", fontWeight: 600 }}>{fmtMoney(h.balance)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p style={{ fontSize: 12.5, color: "#9ca3af", margin: 0 }}>No previous transactions.</p>
                )}
              </div>
            )}

            {/* New amount / Paid / Payment type (searchable) */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginBottom: 12 }}>
              <div>
                <label style={lgLabel}>New Amount to Add (₹)<Opt /></label>
                <input
                  type="number" step="0.01" min="0" style={{ ...lgInput, textAlign: "right" }}
                  placeholder="0.00" value={newAmount}
                  onChange={(e) => setNewAmount(e.target.value)}
                />
              </div>
              <div>
                <label style={lgLabel}>Paid (₹)<Opt /></label>
                <input
                  type="number" step="0.01" min="0" style={{ ...lgInput, textAlign: "right" }}
                  placeholder="0.00" value={paid}
                  onChange={(e) => setPaid(e.target.value)}
                />
              </div>
              <div>
                <label style={lgLabel}>
                  Payment Type{paymentRequired ? <Req /> : <Opt />}
                </label>
                <SearchableSelect
                  options={PERSONAL_PAYMENT_TYPES}
                  value={paymentType}
                  onChange={setPaymentType}
                  placeholder="Search payment type…"
                  inputStyle={lgInput}
                />
                {paymentType === "Others" && (
                  <input
                    type="text" style={{ ...lgInput, marginTop: 6 }}
                    placeholder="Enter custom payment type"
                    value={customPaymentType}
                    onChange={(e) => setCustomPaymentType(e.target.value)}
                  />
                )}
              </div>
            </div>

            {/* Auto-calculated */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
              <div>
                <label style={lgLabel}>Total Amount (auto-calculated)</label>
                <input type="text" disabled style={lgReadonly} value={fmtMoney(totalAmount)} />
              </div>
              <div>
                <label style={lgLabel}>Balance (auto-calculated)</label>
                <input
                  type="text" disabled
                  style={{ ...lgReadonly, color: balance > 0 ? "#b45309" : "#065f46", fontWeight: 700 }}
                  value={fmtMoney(balance)}
                />
              </div>
            </div>

            {/* Date + Remarks */}
            <div style={{ marginBottom: 12 }}>
              <label style={lgLabel}>Date<Req /></label>
              <input type="date" style={lgInput} value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
            </div>
            <div style={{ marginBottom: 12 }}>
              <label style={lgLabel}>Remarks<Req /></label>
              <textarea
                rows={2} style={{ ...lgInput, resize: "vertical", fontFamily: "inherit" }}
                placeholder="Remarks (required)" value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
              />
            </div>

            <div style={{ background: "#f0f9ff", padding: 8, borderRadius: 4, marginBottom: 12 }}>
              <p style={{ fontSize: 12.5, margin: 0 }}>
                <strong>Note:</strong> “New Amount” and “Paid” are optional — fill one or both.
                To add an amount only, leave “Paid” empty. To record only a payment, leave “New Amount” empty
                and enter the paid amount (payment type is then required).
              </p>
            </div>

            {err && (
              <div style={{ marginBottom: 12, padding: "8px 12px", background: "#fef2f2", color: "#991b1b", border: "1px solid #fecaca", borderRadius: 6, fontSize: 13 }}>
                {err}
              </div>
            )}
            {ok && (
              <div style={{ marginBottom: 12, padding: "8px 12px", background: "#f0fdf4", color: "#166534", border: "1px solid #bbf7d0", borderRadius: 6, fontSize: 13 }}>
                ✓ {ok}
              </div>
            )}

            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="tk-btn tk-btn-secondary" onClick={backToList} disabled={saving}>
                ← Back to list
              </button>
              <button type="submit" className="tk-btn tk-btn-primary" disabled={saving}>
                {saving ? "Saving…" : "💾 Save Entry"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/* ─────────────────────── Main Component ─────────────────────── */
export default function CopperBookTable({ user, mode = "mine", initialOpenId = null }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);

  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [dateBasis, setDateBasis] = useState("created");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [datePreset, setDatePreset] = useState("");

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const cardRef = useRef(null);

  const [openId, setOpenId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [rollbackData, setRollbackData] = useState([]);
  const [rollYear, setRollYear] = useState("all");
  const [rollHideEmpty, setRollHideEmpty] = useState(true);
  const [rollNewestFirst, setRollNewestFirst] = useState(true);
  const [savingMonth, setSavingMonth] = useState(null);

  // Personal Amount modal state
  const [showPersonalForm, setShowPersonalForm] = useState(false);

  // Sequence guards: protect against overlapping refreshes
  const loadSeq = useRef(0);
  const rollbackSeq = useRef(0);

  const endpoint = mode === "inbox" ? "inbox" : "my";

  const currentUser = useMemo(() => {
    try { return JSON.parse(localStorage.getItem("user") || "{}"); }
    catch { return {}; }
  }, []);
  const isAdmin = ["SuperAdmin", "admin", "Corporate"].includes(currentUser?.role);

  const load = useCallback(() => {
    const mySeq = ++loadSeq.current;
    setLoading(true);
    fetch(`${API}/copperbook/${endpoint}`, { headers: authHeaders(), cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (mySeq !== loadSeq.current) return;   // a newer load won
        setRows(d.requests || []);
        setLoading(false);
      })
      .catch(() => {
        if (mySeq === loadSeq.current) setLoading(false);
      });
  }, [endpoint]);

  const loadRollback = useCallback(async () => {
    const mySeq = ++rollbackSeq.current;
    try {
      const r = await fetch(`${API}/copperbook/monthly-rollback`, {
        headers: authHeaders(),
        cache: "no-store",
      });
      const d = await r.json();
      if (mySeq === rollbackSeq.current && r.ok && Array.isArray(d)) {
        setRollbackData(d);
        return d;
      }
    } catch { /* keep previous */ }
    return null;
  }, []);

  useEffect(() => {
    load();
    loadRollback();
  }, [load, loadRollback]);

  // Auto-refresh when the user returns to the tab — this is what makes edits
  // made in the Billing portal show up without a manual click.
  useEffect(() => {
    const onFocus = () => { load(); loadRollback(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [load, loadRollback]);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const fromUrl = Number(params.get("open"));
      if (fromUrl) setOpenId(fromUrl);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (initialOpenId) setOpenId(initialOpenId);
  }, [initialOpenId]);

  useEffect(() => {
    if (!openId) { setDetail(null); return; }
    setDetailLoading(true);
    fetch(`${API}/copperbook/${openId}`, { headers: authHeaders(), cache: "no-store" })
      .then((r) => r.json())
      .then((d) => { setDetail(d); setDetailLoading(false); })
      .catch(() => setDetailLoading(false));
  }, [openId]);

  function reloadDetail() {
    if (!openId) return;
    setDetailLoading(true);
    fetch(`${API}/copperbook/${openId}`, { headers: authHeaders(), cache: "no-store" })
      .then((r) => r.json())
      .then((d) => { setDetail(d); setDetailLoading(false); })
      .catch(() => setDetailLoading(false));
  }

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, departmentFilter, dateFrom, dateTo, dateBasis, pageSize]);

  function closeModal() {
    setOpenId(null);

    // Pull latest rows + rollback — any edit committed on the server (whether
    // from this portal or from Billing) is reflected the moment we exit.
    load();
    loadRollback();

    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("open")) {
        params.delete("open");
        const qs = params.toString();
        window.history.replaceState({}, "", window.location.pathname + (qs ? `?${qs}` : ""));
      }
    } catch { /* ignore */ }
  }

  function downloadAttachment(a) {
    fetch(`${API}/copperbook/attachment/${a.id}`, { headers: authHeadersNoContentType() })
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

  const handleCashSave = async (month, amount) => {
    setSavingMonth(month);
    try {
      const res = await fetch(`${API}/copperbook/monthly-cash`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ month, available_cash: Number(amount) }),
      });

      let data = {};
      try { data = await res.json(); } catch { /* */ }

      if (!res.ok) {
        throw new Error(data.error || data.msg || `Save failed (HTTP ${res.status}).`);
      }

      const fresh = await loadRollback();
      if (fresh) {
        const saved = fresh.find((r) => r.month === month);
        if (!saved || Math.abs(Number(saved.available_cash) - Number(amount)) > 0.009) {
          alert(
            "The amount was sent but the server did not keep it. " +
            "Please try again, and tell the developer if this keeps happening."
          );
          return false;
        }
      }

      if (data.warning) alert(`Saved in Staff Portal, but: ${data.warning}`);
      return true;
    } catch (err) {
      alert(err.message || "Could not save Available Cash.");
      return false;
    } finally {
      setSavingMonth(null);
    }
  };

  // Department filter options: the FULL department list (so "IT Sales" is always
  // available, even before any request exists for it) plus any extra department
  // names that appear in the loaded requests.
  const departments = useMemo(() => {
    const s = new Set(FALLBACK_DEPARTMENTS);
    rows.forEach((r) => { if (r.department) s.add(r.department); });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const preFiltered = useMemo(() => {
    return rows.filter((r) => {
      if (departmentFilter !== "all" && r.department !== departmentFilter) return false;
      let rowDate = "";
      if (dateBasis === "reference") {
        rowDate = r.reference_date ? String(r.reference_date).slice(0, 10) : "";
      } else {
        rowDate = r.created_at ? toYMD(r.created_at) : "";
      }
      if (dateFrom && (!rowDate || rowDate < dateFrom)) return false;
      if (dateTo && (!rowDate || rowDate > dateTo)) return false;
      return true;
    });
  }, [rows, departmentFilter, dateBasis, dateFrom, dateTo]);

  const counts = useMemo(() => ({
    all: preFiltered.length,
    pending: preFiltered.filter((r) => r.status === "pending").length,
    forwarded_to_ceo: preFiltered.filter((r) => r.status === "forwarded_to_ceo").length,
    approved: preFiltered.filter((r) => r.status === "approved").length,
    rejected: preFiltered.filter((r) => r.status === "rejected").length,
  }), [preFiltered]);

  const filtered = useMemo(() => {
    return preFiltered.filter((r) => {
      const matchStatus = statusFilter === "all" || r.status === statusFilter;
      const q = search.trim().toLowerCase();
      const qNorm = normalize(q);
      const qDigits = digitsOnly(q);

      const matchSearch =
        !q ||
        r.request_number?.toLowerCase().includes(q) ||
        (qNorm && normalize(r.request_number).includes(qNorm)) ||
        (qDigits && digitsOnly(r.request_number).includes(qDigits)) ||
        r.department?.toLowerCase().includes(q) ||
        r.purpose?.toLowerCase().includes(q) ||
        r.description?.toLowerCase().includes(q) ||
        (r.assignee_names || []).join(" ").toLowerCase().includes(q) ||
        r.raised_by_name?.toLowerCase().includes(q);

      return matchStatus && matchSearch;
    });
  }, [preFiltered, statusFilter, search]);

  // Total Expenses = sum of the Monthly Rollback "Approval" column for every
  // month touched by the currently filtered rows. The rollback is computed
  // server-side using the same _amounts_by_status / _entry_status rule, so
  // this makes the footer match the "Approval" column exactly — including
  // when payroll entries are stuck "pending" under an approved/rejected parent.
  const totalExpenses = useMemo(() => {
    if (!filtered.length || !rollbackData.length) return 0;

    // Which months does the current filtered set cover?
    const monthsTouched = new Set();
    filtered.forEach((r) => {
      const raw = dateBasis === "reference" ? r.reference_date : r.created_at;
      if (!raw) return;
      const ymd = toYMD(raw);
      if (ymd) monthsTouched.add(ymd.slice(0, 7)); // YYYY-MM
    });

    // Sum the rollback's "approved" for those months only.
    return rollbackData.reduce(
      (s, m) => (monthsTouched.has(m.month) ? s + Number(m.approved || 0) : s),
      0
    );
  }, [filtered, rollbackData, dateBasis]);

  // Same filter applied to "Approval"-relevant rows only, so we can also
  // report which months fed the footer (visible in the footer label).
  const monthsInViewLabel = useMemo(() => {
    if (!filtered.length) return "";
    const months = new Set();
    filtered.forEach((r) => {
      const raw = dateBasis === "reference" ? r.reference_date : r.created_at;
      if (!raw) return;
      const ymd = toYMD(raw);
      if (ymd) months.add(ymd.slice(0, 7));
    });
    return [...months].sort().map(fmtMonthLabel).join(", ");
  }, [filtered, dateBasis]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const endIdx = Math.min(startIdx + pageSize, filtered.length);
  const pagedRows = filtered.slice(startIdx, endIdx);
  const pageNumbers = buildPageNumbers(safePage, totalPages);

  function goToPage(p) {
    const target = Math.min(Math.max(1, p), totalPages);
    setPage(target);
    requestAnimationFrame(() => {
      cardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function applyDatePreset(v) {
    setDatePreset(v);
    const today = todayYMD();
    switch (v) {
      case "today": setDateFrom(today); setDateTo(today); break;
      case "7d":    setDateFrom(daysAgoYMD(6)); setDateTo(today); break;
      case "30d":   setDateFrom(daysAgoYMD(29)); setDateTo(today); break;
      case "month": setDateFrom(startOfMonthYMD()); setDateTo(today); break;
      case "year":  setDateFrom(startOfYearYMD()); setDateTo(today); break;
      case "":      setDateFrom(""); setDateTo(""); break;
      default: break;
    }
  }

  const hasActiveFilters =
    departmentFilter !== "all" ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    Boolean(search.trim()) ||
    statusFilter !== "all";

  function clearFilters() {
    setStatusFilter("all");
    setDepartmentFilter("all");
    setSearch("");
    setDateBasis("created");
    setDateFrom("");
    setDateTo("");
    setDatePreset("");
  }

  const rollYears = [...new Set(rollbackData.map((r) => String(r.month).slice(0, 4)))].sort().reverse();
  const rollRows = rollbackData
    .filter((r) => rollYear === "all" || String(r.month).startsWith(rollYear))
    .filter((r) =>
      !rollHideEmpty ||
      Number(r.equity_added || 0) !== 0 ||
      Number(r.approved || 0) !== 0 ||
      Number(r.discrepancy || 0) !== 0 ||
      Boolean(r.cash_is_manual)
    );
  if (rollNewestFirst) rollRows.reverse();

  /* ────────── DETAIL VIEW ────────── */
  if (openId) {
    return (
      <div className="tk-card" style={{ maxWidth: 1000, margin: "0 auto", padding: "24px" }}>
        <div style={{ display: "flex", alignItems: "flex-start", marginBottom: 24, gap: 16 }}>
          <button className="tk-btn tk-btn-secondary" onClick={closeModal} style={{ padding: "8px 16px" }}>
            ← Back to List
          </button>
          <div style={{ flex: 1 }}>
            <h2 style={{ margin: 0, color: "#172033", fontSize: 24 }}>
              {detailLoading ? "Loading…" : (detail?.request_number || "CopperBook Request")}
            </h2>
            {detail && (
              <p style={{ margin: "4px 0 0", color: "#667085", fontSize: 14 }}>
                {detail.department} department · submitted by {detail.raised_by_name}
              </p>
            )}
          </div>
          <button
            className="tk-btn tk-btn-secondary"
            onClick={reloadDetail}
            disabled={detailLoading}
            style={{ padding: "8px 16px", whiteSpace: "nowrap" }}
            title="Re-fetch this request from the server"
          >
            {detailLoading ? "↻ Refreshing…" : "↻ Refresh"}
          </button>
        </div>

        {detailLoading ? (
          <div className="tk-loading" style={{ padding: 40, textAlign: "center" }}>⏳ Loading request…</div>
        ) : !detail ? (
          <div className="tk-empty" style={{ padding: 40, textAlign: "center" }}>
            <div className="tk-empty-icon">⚠️</div>
            Could not load this request.
          </div>
        ) : (
          <div style={{ background: "#fff", borderRadius: 12, border: "1px solid #e2e8f0", padding: "24px" }}>
            {detail.is_deleted && (
              <div style={{
                margin: "0 0 24px", padding: "20px", borderRadius: 10,
                background: "#fef2f2", border: "1px solid #fecaca", color: "#991b1b",
              }}>
                <div style={{ fontWeight: 700, marginBottom: 16, fontSize: 18, display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 24 }}>⚠️</span> This request has been deleted
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, fontSize: 14, marginBottom: 20 }}>
                  <div><b>Deleted By:</b> {detail.deleted_by || "—"}</div>
                  <div><b>Deleted On:</b> {detail.deleted_at ? fmtDateTime(detail.deleted_at) : "—"}</div>
                </div>
                <div style={{ padding: "16px", background: "#fee2e2", borderRadius: 8, marginBottom: 20, fontSize: 15 }}>
                  <div style={{ fontWeight: 600, marginBottom: 6, fontSize: 13, textTransform: "uppercase", letterSpacing: 0.5, opacity: 0.8 }}>Reason for deletion</div>
                  <div>{detail.deletion_remarks || "No specific reason provided by Finance."}</div>
                </div>
                <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 12, borderBottom: "1px solid #fca5a5", paddingBottom: 8, textTransform: "uppercase", letterSpacing: 0.5 }}>
                  Deleted Request Data Summary
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, fontSize: 14 }}>
                  <div><b>Amount:</b> {resolveAmount(detail) != null ? fmtMoney(resolveAmount(detail)) : "—"}</div>
                  <div><b>Category:</b> {detail.category || "—"}</div>
                  <div style={{ gridColumn: "1 / -1" }}><b>Purpose:</b> {detail.purpose || "—"}</div>
                </div>
              </div>
            )}

            <div className="tk-detail-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 24 }}>
              <div className="tk-detail-item">
                <div className="tk-detail-label" style={{ fontSize: 13, color: "#64748b", marginBottom: 4 }}>Status</div>
                <div className="tk-detail-value">
                  <span className="tk-badge" style={{ background: `${STATUS_COLOR[detail.status] || "#64748b"}20`, color: STATUS_COLOR[detail.status] || "#64748b", fontWeight: 600, padding: "4px 12px", borderRadius: 12 }}>
                    {STATUS_LABEL[detail.status] || detail.status}
                  </span>
                </div>
              </div>
              <div className="tk-detail-item">
                <div className="tk-detail-label" style={{ fontSize: 13, color: "#64748b", marginBottom: 4 }}>Amount</div>
                <div className="tk-detail-value" style={{ fontWeight: 700, fontSize: 16 }}>
                  {resolveAmount(detail) != null ? fmtMoney(resolveAmount(detail)) : "—"}
                </div>
              </div>
              <div className="tk-detail-item">
                <div className="tk-detail-label" style={{ fontSize: 13, color: "#64748b", marginBottom: 4 }}>Route</div>
                <div className="tk-detail-value" style={{ fontSize: 15 }}>
                  {detail.is_payroll
                    ? (detail.employee_entries?.length ? "Payroll (per-employee)" : "Payroll (general expense)")
                    : (detail.assignee_names && detail.assignee_names.length ? detail.assignee_names.join(", ") : "Whole Department")}
                </div>
              </div>
              <div className="tk-detail-item">
                <div className="tk-detail-label" style={{ fontSize: 13, color: "#64748b", marginBottom: 4 }}>Reference Date</div>
                <div className="tk-detail-value" style={{ fontSize: 15 }}>
                  {detail.reference_date ? fmtDate(detail.reference_date) : "—"}
                </div>
              </div>
              <div className="tk-detail-item">
                <div className="tk-detail-label" style={{ fontSize: 13, color: "#64748b", marginBottom: 4 }}>Created</div>
                <div className="tk-detail-value" style={{ fontSize: 15 }}>{fmtDate(detail.created_at)}</div>
              </div>
              <div className="tk-detail-item">
                <div className="tk-detail-label" style={{ fontSize: 13, color: "#64748b", marginBottom: 4 }}>Purpose</div>
                <div className="tk-detail-value" style={{ fontSize: 15 }}>{detail.purpose}</div>
              </div>
            </div>

            <div style={{ marginTop: 20 }}>
              <div className="tk-detail-label" style={{ fontSize: 13, color: "#64748b", marginBottom: 8 }}>Description</div>
              <div className="tk-desc-box" style={{ background: "#f8fafc", padding: 16, borderRadius: 8, fontSize: 14, lineHeight: 1.6 }}>
                {detail.description}
              </div>
            </div>

            {detail.remarks && (
              <div style={{ marginTop: 20 }}>
                <div className="tk-detail-label" style={{ fontSize: 13, color: "#64748b", marginBottom: 8 }}>Remarks</div>
                <div className="tk-desc-box" style={{ background: "#f8fafc", padding: 16, borderRadius: 8, fontSize: 14, lineHeight: 1.6 }}>
                  {detail.remarks}
                </div>
              </div>
            )}

            {detail.is_payroll && detail.employee_entries?.length > 0 && (
              <div style={{ marginTop: 24 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: "#475569", marginBottom: 12 }}>Employee Payroll Entries</div>
                <div style={{ overflowX: "auto" }}>
                  <table className="tk-table" style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                        <th style={{ padding: 12, textAlign: "left" }}>Employee</th>
                        <th style={{ padding: 12, textAlign: "left" }}>Department</th>
                        <th style={{ padding: 12, textAlign: "left" }}>Monthly Salary</th>
                        <th style={{ padding: 12, textAlign: "left" }}>TD/DA</th>
                        <th style={{ padding: 12, textAlign: "left" }}>Total</th>
                        <th style={{ padding: 12, textAlign: "left" }}>Status</th>
                        <th style={{ padding: 12, textAlign: "left" }}>Remarks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.employee_entries.map((e) => {
                        const c = ENTRY_STATUS_COLOR[e.status] || ENTRY_STATUS_COLOR.pending;
                        return (
                          <tr key={e.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                            <td style={{ padding: 12 }}><b>{e.employee_name}</b></td>
                            <td style={{ padding: 12 }}>{e.employee_department || "—"}</td>
                            <td style={{ padding: 12 }}>{fmtMoney(e.monthly_salary)}</td>
                            <td style={{ padding: 12 }}>{fmtMoney(e.td_da)}</td>
                            <td style={{ padding: 12 }}><b>{fmtMoney(e.total_amount)}</b></td>
                            <td style={{ padding: 12 }}>
                              <span style={{ background: c.bg, color: c.fg, padding: "4px 10px", borderRadius: 12, fontSize: 12, fontWeight: 600, textTransform: "capitalize" }}>
                                {e.status}
                              </span>
                            </td>
                            <td style={{ padding: 12, fontSize: 13, color: "#64748b" }}>{e.remarks || "—"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {detail.attachments && detail.attachments.length > 0 && (
              <div style={{ marginTop: 24 }}>
                <div className="tk-detail-label" style={{ fontSize: 13, color: "#64748b", marginBottom: 8 }}>Attachments</div>
                <ul style={{ marginTop: 6, paddingLeft: 18 }}>
                  {detail.attachments.map((a) => (
                    <li key={a.id} style={{ marginBottom: 8 }}>
                      <button
                        className="tk-attachment-link"
                        style={{ background: "none", border: "none", cursor: "pointer", color: "#2563eb", fontSize: 14, textDecoration: "underline" }}
                        onClick={() => downloadAttachment(a)}
                      >
                        📎 {a.filename}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div style={{ marginTop: 24, paddingTop: 20, borderTop: "1px solid #e2e8f0" }}>
              <div className="tk-detail-label" style={{ fontSize: 13, color: "#64748b", marginBottom: 12 }}>Approval Trail</div>
              <div style={{ fontSize: 14, color: "#334155", lineHeight: 1.8 }}>
                <div>• Submitted by <b>{detail.raised_by_name}</b> on {fmtDate(detail.created_at)}</div>
                {detail.finance_action_at && (
                  <div>
                    • Finance (<b>{detail.finance_action_by}</b>) — <b>{STATUS_LABEL[detail.status]}</b>
                    {" on "}{fmtDate(detail.finance_action_at)}
                    {detail.finance_remarks ? `: "${detail.finance_remarks}"` : ""}
                  </div>
                )}
                {detail.ceo_action_at && (
                  <div>
                    • CEO (<b>{detail.ceo_action_by}</b>) — <b>{detail.status}</b>
                    {" on "}{fmtDate(detail.ceo_action_at)}
                    {detail.ceo_remarks ? `: "${detail.ceo_remarks}"` : ""}
                  </div>
                )}
                {detail.is_deleted && detail.deleted_at && (
                  <div style={{ color: "#991b1b", marginTop: 8 }}>
                    • Deleted by <b>{detail.deleted_by || "Finance Team"}</b>
                    {" on "}{fmtDateTime(detail.deleted_at)}
                    {detail.deletion_remarks ? `: "${detail.deletion_remarks}"` : ""}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  /* ────────── MAIN LIST VIEW ────────── */
  return (
    <div className="tk-card" ref={cardRef}>
      {/* ── Monthly Rollback ── */}
      <div style={{ marginBottom: 24, border: "1px solid #a7f3d0", borderRadius: 10, overflow: "hidden" }}>
        <div style={{ background: "#ecfdf5", padding: "12px 16px", borderBottom: "1px solid #a7f3d0", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 700, color: "#047857" }}>
              <span style={{ fontSize: 18 }}>♻️</span> MONTHLY ROLLBACK
            </div>
            <div style={{ fontSize: 12, color: "#6b7280", marginTop: 2 }}>
              Balance at end of each month
              {isAdmin && " · Click “Set” / “Edit” on Available Cash, enter the amount and press Save."}
            </div>
          </div>

          {/* Personal Amount button — always visible */}
          <button
            type="button"
            onClick={() => setShowPersonalForm(true)}
            style={{
              background: "#7c3aed", color: "#fff", border: "none",
              borderRadius: 8, padding: "8px 14px", fontSize: 12.5,
              fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap",
              boxShadow: "0 1px 3px rgba(124,58,237,0.3)",
            }}
            title="Personal amount — employee list & ledger"
          >
            ＋ Personal Amount
          </button>
        </div>

        <div style={{ padding: 16 }}>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", marginBottom: 12, fontSize: 12 }}>
            <select
              className="tk-input"
              value={rollYear}
              onChange={(e) => setRollYear(e.target.value)}
              style={{ width: 110, padding: "4px 8px", fontSize: 12, height: "auto" }}
            >
              <option value="all">All years</option>
              {rollYears.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
              <input type="checkbox" checked={rollHideEmpty} onChange={(e) => setRollHideEmpty(e.target.checked)} />
              Hide months with no activity
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
              <input type="checkbox" checked={rollNewestFirst} onChange={(e) => setRollNewestFirst(e.target.checked)} />
              Newest first
            </label>
          </div>

          {rollRows.length === 0 ? (
            <div style={{ fontSize: 12, color: "#9ca3af", padding: "8px 0" }}>No monthly data available.</div>
          ) : (
            <div style={{ maxHeight: 340, overflowY: "auto", overflowX: "auto", border: "1px solid #eef2f7", borderRadius: 6 }}>
              <table style={{ width: "100%", minWidth: 1080, borderCollapse: "collapse", fontSize: 12 }}>
                <thead>
                  <tr style={{ position: "sticky", top: 0, background: "#f8fafc", zIndex: 1 }}>
                    <th style={{ textAlign: "left", padding: "6px 10px", color: "#64748b", fontWeight: 600 }}>Month</th>
                    <th style={{ textAlign: "right", padding: "6px 10px", color: "#4338ca", fontWeight: 600 }}>Equity added</th>
                    <th style={{ textAlign: "right", padding: "6px 10px", color: "#0ea5e9", fontWeight: 600 }}>Roll Over Balance</th>
                    <th style={{ textAlign: "right", padding: "6px 10px", color: "#0284c7", fontWeight: 600 }}>Actual Balance</th>
                    <th style={{ textAlign: "right", padding: "6px 10px", color: "#16a34a", fontWeight: 600 }}>Approval</th>
                    <th style={{ textAlign: "right", padding: "6px 10px", color: "#b45309", fontWeight: 600 }}>Current Balance</th>
                    <th style={{ textAlign: "right", padding: "6px 10px", color: "#7c3aed", fontWeight: 600 }}>Available Cash</th>
                    <th style={{ textAlign: "right", padding: "6px 10px", color: "#e11d48", fontWeight: 600 }}>Discrepancy</th>
                  </tr>
                </thead>
                <tbody>
                  {rollRows.map((row) => {
                    const eqAdded = Number(row.equity_added || 0);
                    const rollOver = Number(row.roll_over_balance || 0);
                    const actual = Number(row.actual_balance || 0);
                    // Approval must reconcile with the same balances shown in this row.
                    // Billing Portal rule: Actual Balance - Current Balance = Approval.
                    const approval = Math.round(
                      (Number(row.actual_balance || 0) - Number(row.current_balance || 0)) * 100
                    ) / 100;
                    const current = Number(row.current_balance || 0);
                    const disc = Number(row.discrepancy || 0);

                    return (
                      <tr key={row.month} style={{ borderTop: "1px solid #eef2f7" }}>
                        <td style={{ padding: "6px 10px", color: "#334155", fontWeight: 500 }}>{fmtMonthLabel(row.month)}</td>
                        <td style={{ padding: "6px 10px", textAlign: "right", color: eqAdded ? "#0f172a" : "#cbd5e1" }}>{fmtMoney(eqAdded)}</td>
                        <td style={{ padding: "6px 10px", textAlign: "right", color: "#475569" }}>
                          {fmtMoney(rollOver)}
                        </td>
                        <td style={{ padding: "6px 10px", textAlign: "right", fontWeight: 600, color: actual < 0 ? "#e11d48" : "#0f172a" }}>{fmtMoney(actual)}</td>
                        <td style={{ padding: "6px 10px", textAlign: "right", color: approval ? "#0f172a" : "#cbd5e1" }}>{fmtMoney(approval)}</td>
                        <td style={{ padding: "6px 10px", textAlign: "right", fontWeight: 700, color: current < 0 ? "#e11d48" : "#065f46" }}>{fmtMoney(current)}</td>
                        <td style={{ padding: "4px 10px", textAlign: "right" }}>
                          <CashCell row={row} canEdit={isAdmin} saving={savingMonth === row.month} onSave={handleCashSave} />
                        </td>
                        <td style={{ padding: "6px 10px", textAlign: "right", fontWeight: 600, color: disc !== 0 ? "#e11d48" : "#94a3b8" }}>{fmtMoney(disc)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* ── Toolbar row 1: status tabs + search + Refresh + Personal Amount ── */}
      <div className="tk-toolbar" style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", marginBottom: 10 }}>
        <div className="tk-filter-group" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {["all", "pending", "forwarded_to_ceo", "approved", "rejected"].map((s) => {
            if (s !== "all" && counts[s] === 0 && statusFilter !== s) return null;
            const label = s === "all" ? "All" : STATUS_LABEL[s];
            return (
              <button
                key={s}
                className={`tk-filter-btn${statusFilter === s ? " active" : ""}`}
                onClick={() => setStatusFilter(s)}
              >
                {label} ({counts[s]})
              </button>
            );
          })}
        </div>

        <input
          className="tk-search-input"
          style={{ flex: 1, minWidth: 260 }}
          placeholder="Search CB-1050, cb1050, 1050, purpose, department, assignee…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        {/* Manual refresh */}
        <button
          type="button"
          onClick={() => { load(); loadRollback(); }}
          disabled={loading}
          className="tk-btn tk-btn-secondary"
          style={{ padding: "8px 12px", fontSize: 13, whiteSpace: "nowrap" }}
          title="Pull latest data from server"
        >
          {loading ? "↻ Refreshing…" : "↻ Refresh"}
        </button>

        {/* Personal Amount button */}
        <button
          type="button"
          onClick={() => setShowPersonalForm(true)}
          style={{
            background: "#7c3aed", color: "#fff", border: "none",
            borderRadius: 8, padding: "8px 14px", fontSize: 13,
            fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap",
            boxShadow: "0 1px 3px rgba(124,58,237,0.3)",
          }}
          title="Personal amount — employee list & ledger"
        >
          ＋ Personal Amount
        </button>
      </div>

      {/* ── Filters row ── */}
      <div
        style={{
          display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center",
          padding: "12px 14px", background: "#f8fafc",
          border: "1px solid #e2e8f0", borderRadius: 10, marginBottom: 14,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: 12.5, color: "#475569", fontWeight: 600 }}>Department</span>
          <select
            className="tk-input"
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            style={{ minWidth: 180, padding: "6px 10px", fontSize: 13 }}
          >
            <option value="all">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: 12.5, color: "#475569", fontWeight: 600 }}>Date basis</span>
          <select
            className="tk-input"
            value={dateBasis}
            onChange={(e) => setDateBasis(e.target.value)}
            style={{ padding: "6px 10px", fontSize: 13 }}
          >
            <option value="created">Submitted On</option>
            <option value="reference">Reference Date</option>
          </select>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: 12.5, color: "#475569", fontWeight: 600 }}>From</span>
          <input
            type="date"
            className="tk-input"
            value={dateFrom}
            onChange={(e) => { setDateFrom(e.target.value); setDatePreset(""); }}
            style={{ padding: "6px 10px", fontSize: 13, width: 140 }}
          />
          <span style={{ fontSize: 12.5, color: "#475569", fontWeight: 600 }}>To</span>
          <input
            type="date"
            className="tk-input"
            value={dateTo}
            onChange={(e) => { setDateTo(e.target.value); setDatePreset(""); }}
            style={{ padding: "6px 10px", fontSize: 13, width: 140 }}
          />
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: 12.5, color: "#475569", fontWeight: 600 }}>Quick</span>
          <select
            className="tk-input"
            value={datePreset}
            onChange={(e) => applyDatePreset(e.target.value)}
            style={{ padding: "6px 10px", fontSize: 13 }}
          >
            <option value="">Custom</option>
            <option value="today">Today</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
            <option value="month">This month</option>
            <option value="year">This year</option>
          </select>
        </div>

        {hasActiveFilters && (
          <button
            type="button"
            className="tk-btn tk-btn-secondary"
            onClick={clearFilters}
            style={{ marginLeft: "auto", padding: "6px 12px", fontSize: 13 }}
            title="Clear all filters"
          >
            ✕ Clear filters
          </button>
        )}
      </div>

      {!loading && rows.length > 0 && (
        <div style={{ fontSize: 12.5, color: "#667085", marginBottom: 8 }}>
          {filtered.length === 0 ? (
            <>No matches</>
          ) : (
            <>Showing <b>{startIdx + 1}</b>–<b>{endIdx}</b> of <b>{filtered.length}</b>
              {filtered.length !== rows.length && <> (filtered from {rows.length})</>}
            </>
          )}
          {departmentFilter !== "all" && <> · Dept: <b>{departmentFilter}</b></>}
          {(dateFrom || dateTo) && (
            <>
              {" "}· {dateFrom && `from ${fmtDate(dateFrom)}`}
              {dateFrom && dateTo ? " " : ""}
              {dateTo && `to ${fmtDate(dateTo)}`}
            </>
          )}
          {dateBasis === "reference" && (dateFrom || dateTo) && (
            <span style={{ color: "#94a3b8" }}> (reference date)</span>
          )}
        </div>
      )}

      {loading ? (
        <div className="tk-loading">⏳ Loading CopperBook requests…</div>
      ) : filtered.length === 0 ? (
        <div className="tk-empty">
          <div className="tk-empty-icon">📘</div>
          {rows.length === 0
            ? (mode === "inbox"
                ? "No CopperBook requests to review."
                : "You haven't submitted any CopperBook requests yet.")
            : "No requests match the current filters. Try widening the date range or clearing the search."}
        </div>
      ) : (
        <>
          <div className="tk-table-wrap">
            <table className="tk-table">
              <thead>
                <tr>
                  <th>Request</th>
                  <th>Department</th>
                  <th>Assignee(s)</th>
                  {mode === "inbox" && <th>Raised By</th>}
                  <th>Amount</th>
                  <th>Reference Date</th>
                  <th>Status</th>
                  <th>Last Action</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {pagedRows.map((r) => {
                  const lastAction =
                    r.ceo_action_at ? `CEO · ${r.ceo_action_by || ""}` :
                    r.finance_action_at ? `Finance · ${r.finance_action_by || ""}` :
                    "—";
                  const amt = resolveAmount(r);
                  const hasEntries =
                    (Number(r.pending_count) || 0) +
                    (Number(r.approved_count) || 0) +
                    (Number(r.rejected_count) || 0) > 0;
                  return (
                    <tr key={r.id} onClick={() => setOpenId(r.id)} style={{ cursor: "pointer" }}>
                      <td>
                        <div className="tk-id">{r.request_number}</div>
                        <div style={{ fontSize: 12.5, color: "#475569", maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {r.purpose}
                        </div>
                      </td>
                      <td>{r.department}</td>
                      <td>
                        {r.assignee_names && r.assignee_names.length
                          ? r.assignee_names.join(", ")
                          : <span style={{ color: "#98a2b3" }}>
                              {r.is_payroll
                                ? (hasEntries ? "Payroll (per-employee)" : "Payroll (General)")
                                : "Whole Department"}
                            </span>}
                      </td>
                      {mode === "inbox" && <td>{r.raised_by_name}</td>}
                      <td style={{ fontWeight: 600 }}>{amt != null ? fmtMoney(amt) : "—"}</td>
                      <td style={{ fontSize: 12.5, color: "#475569" }}>
                        {r.reference_date ? fmtDate(r.reference_date) : "—"}
                      </td>
                      <td>
                        <span
                          className="tk-badge"
                          style={{
                            background: `${STATUS_COLOR[r.status] || "#64748b"}20`,
                            color: STATUS_COLOR[r.status] || "#64748b",
                            fontWeight: 600,
                          }}
                        >
                          {STATUS_LABEL[r.status] || r.status}
                        </span>
                      </td>
                      <td style={{ fontSize: 12.5, color: "#475569" }}>{lastAction}</td>
                      <td style={{ fontSize: 12.5, color: "#475569" }}>{fmtDate(r.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
              {/* Total Expenses — reads the Monthly Rollback "Approval" column
                  for every month touched by the current filter. That column is
                  computed server-side with the same _amounts_by_status /
                  _entry_status rule, so footer == Approval for the month(s)
                  in view — including October 2026. */}
              <tfoot>
                <tr style={{ background: "#f8fafc", borderTop: "2px solid #e2e8f0" }}>
                  <td colSpan={mode === "inbox" ? 4 : 3} style={{ fontWeight: 700 }}>
                    Total Expenses — Monthly Rollback “Approval”
                    {monthsInViewLabel && (
                      <span style={{ color: "#64748b", fontWeight: 500 }}> ({monthsInViewLabel})</span>
                    )}
                    <span style={{ color: "#94a3b8", fontWeight: 400 }}> · excl. Capital Equity</span>
                  </td>
                  <td style={{ fontWeight: 800, color: "#065f46" }}>{fmtMoney(totalExpenses)}</td>
                  <td colSpan={mode === "inbox" ? 5 : 4}></td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* ── Pagination ── */}
          <div
            style={{
              display: "flex", justifyContent: "space-between", alignItems: "center",
              flexWrap: "wrap", gap: 12, marginTop: 16, paddingTop: 14,
              borderTop: "1px solid #e2e8f0",
            }}
          >
            <div style={{ fontSize: 13, color: "#475569" }}>
              Page <b>{safePage}</b> of <b>{totalPages}</b>
              <span style={{ color: "#94a3b8" }}> · </span>
              Showing <b>{startIdx + 1}</b>–<b>{endIdx}</b> of <b>{filtered.length}</b>
            </div>

            <div style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>
              <button
                type="button" className="tk-btn tk-btn-secondary"
                onClick={() => goToPage(1)} disabled={safePage === 1}
                style={{ padding: "6px 10px", fontSize: 13 }} title="First page"
              >« First</button>
              <button
                type="button" className="tk-btn tk-btn-secondary"
                onClick={() => goToPage(safePage - 1)} disabled={safePage === 1}
                style={{ padding: "6px 10px", fontSize: 13 }}
              >‹ Prev</button>

              {pageNumbers.map((p, i) =>
                p === "…" ? (
                  <span key={`e${i}`} style={{ padding: "0 4px", color: "#94a3b8" }}>…</span>
                ) : (
                  <button
                    key={p} type="button" onClick={() => goToPage(p)}
                    className={`tk-btn${p === safePage ? " tk-btn-primary" : " tk-btn-secondary"}`}
                    style={{ padding: "6px 10px", fontSize: 13, minWidth: 34 }}
                  >{p}</button>
                )
              )}

              <button
                type="button" className="tk-btn tk-btn-secondary"
                onClick={() => goToPage(safePage + 1)} disabled={safePage === totalPages}
                style={{ padding: "6px 10px", fontSize: 13 }}
              >Next ›</button>
              <button
                type="button" className="tk-btn tk-btn-secondary"
                onClick={() => goToPage(totalPages)} disabled={safePage === totalPages}
                style={{ padding: "6px 10px", fontSize: 13 }} title="Last page"
              >Last »</button>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "#475569" }}>
              <span>Rows per page:</span>
              <select
                className="tk-input" value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                style={{ padding: "6px 8px", fontSize: 13 }}
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>
          </div>
        </>
      )}

      {/* Personal Amount modal (employee list → ledger form) */}
      <PersonalAmountModal
        open={showPersonalForm}
        onClose={() => setShowPersonalForm(false)}
        onSaved={() => { loadRollback(); }}
      />
    </div>
  );
}
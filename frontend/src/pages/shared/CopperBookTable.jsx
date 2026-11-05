// frontend/src/pages/shared/CopperBookTable.jsx
import { useEffect, useState, useCallback } from "react";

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

function resolveAmount(r) {
  if (r.amount != null && r.amount !== "") return Number(r.amount);
  if (r.is_payroll && r.employee_entries?.length) {
    return r.employee_entries.reduce((s, e) => s + Number(e.total_amount || 0), 0);
  }
  return null;
}

// ✅ Fuzzy: strips -, spaces, / so 'cb 1050' / 'cb-1050' / 'cb1050' all match CB-1050
function normalize(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}
// ✅ Digits only: 'cd 1050', 'xyz 1050', '1050' all match CB-1050
function digitsOnly(s) {
  return String(s || "").replace(/\D/g, "");
}

export default function CopperBookTable({ user, mode = "mine", initialOpenId = null }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const endpoint = mode === "inbox" ? "inbox" : "my";

  const load = useCallback(() => {
    setLoading(true);
    fetch(`${API}/copperbook/${endpoint}`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((d) => { setRows(d.requests || []); setLoading(false); })
      .catch(() => setLoading(false));
  }, [endpoint]);

  useEffect(() => { load(); }, [load]);

  // ✅ Read ?open=<id> from URL (notification deep-link)
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const fromUrl = Number(params.get("open"));
      if (fromUrl) setOpenId(fromUrl);
    } catch { /* ignore */ }
  }, []);

  // ✅ Prop-based open (if parent passes it)
  useEffect(() => {
    if (initialOpenId) setOpenId(initialOpenId);
  }, [initialOpenId]);

  // Fetch the request detail — works for deleted requests too
  useEffect(() => {
    if (!openId) { setDetail(null); return; }
    setDetailLoading(true);
    fetch(`${API}/copperbook/${openId}`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((d) => { setDetail(d); setDetailLoading(false); })
      .catch(() => setDetailLoading(false));
  }, [openId]);

  function closeModal() {
    setOpenId(null);
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("open")) {
        params.delete("open");
        const qs = params.toString();
        window.history.replaceState(
          {}, "",
          window.location.pathname + (qs ? `?${qs}` : "")
        );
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

  const filtered = rows.filter((r) => {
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

  const counts = {
    all: rows.length,
    pending: rows.filter((r) => r.status === "pending").length,
    forwarded_to_ceo: rows.filter((r) => r.status === "forwarded_to_ceo").length,
    approved: rows.filter((r) => r.status === "approved").length,
    rejected: rows.filter((r) => r.status === "rejected").length,
  };

  return (
    <div className="tk-card">
      <div className="tk-toolbar">
        <div className="tk-filter-group">
          {["all", "pending", "forwarded_to_ceo", "approved", "rejected"].map((s) => {
            if (s !== "all" && counts[s] === 0) return null;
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
          placeholder="Search CB-1050, cb 1050, cb1050, 1050, purpose, department…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {loading ? (
        <div className="tk-loading">⏳ Loading CopperBook requests…</div>
      ) : filtered.length === 0 ? (
        <div className="tk-empty">
          <div className="tk-empty-icon">📘</div>
          {mode === "inbox"
            ? "No CopperBook requests to review."
            : "You haven't submitted any CopperBook requests yet."}
        </div>
      ) : (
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
              {filtered.map((r) => {
                const lastAction =
                  r.ceo_action_at ? `CEO · ${r.ceo_action_by || ""}` :
                  r.finance_action_at ? `Finance · ${r.finance_action_by || ""}` :
                  "—";
                const amt = resolveAmount(r);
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
                              ? (r.employee_entries?.length ? "Payroll" : "Payroll (General)")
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
          </table>
        </div>
      )}

      {/* Detail modal — also opens for deleted requests via ?open=<id> */}
      {openId && (
        <div className="tk-modal-overlay" onClick={closeModal}>
          <div className="tk-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 900 }}>
            <div className="tk-modal-header">
              <div>
                <h3 style={{ margin: 0, color: "#172033" }}>
                  {detailLoading ? "Loading…" : (detail?.request_number || "CopperBook Request")}
                </h3>
                {detail && (
                  <p style={{ margin: "4px 0 0", color: "#667085", fontSize: 13 }}>
                    {detail.department} department · submitted by {detail.raised_by_name}
                  </p>
                )}
              </div>
              <button className="tk-modal-close" onClick={closeModal}>×</button>
            </div>

            {detailLoading ? (
              <div className="tk-loading">⏳ Loading request…</div>
            ) : !detail ? (
              <div className="tk-empty">
                <div className="tk-empty-icon">⚠️</div>
                Could not load this request.
              </div>
            ) : (
              <>
                {/* ✅ Deleted banner */}
                {detail.is_deleted && (
                  <div
                    style={{
                      margin: "0 0 16px", padding: "14px 16px", borderRadius: 10,
                      background: "#fef2f2", border: "1px solid #fecaca", color: "#991b1b",
                    }}
                  >
                    <div style={{ fontWeight: 700, marginBottom: 8, fontSize: 14 }}>
                      ⚠️ This request has been deleted
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, fontSize: 13 }}>
                      <div><b>Deleted By:</b> {detail.deleted_by || "—"}</div>
                      <div><b>Deleted On:</b> {detail.deleted_at ? fmtDateTime(detail.deleted_at) : "—"}</div>
                      <div style={{ gridColumn: "1 / -1" }}>
                        <b>Amount:</b>{" "}
                        {resolveAmount(detail) != null ? fmtMoney(resolveAmount(detail)) : "—"}
                      </div>
                      {detail.deletion_remarks && (
                        <div style={{ gridColumn: "1 / -1" }}>
                          <b>Deletion Remarks:</b> {detail.deletion_remarks}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="tk-detail-grid">
                  <div className="tk-detail-item">
                    <div className="tk-detail-label">Status</div>
                    <div className="tk-detail-value">
                      <span
                        className="tk-badge"
                        style={{
                          background: `${STATUS_COLOR[detail.status] || "#64748b"}20`,
                          color: STATUS_COLOR[detail.status] || "#64748b",
                          fontWeight: 600,
                        }}
                      >
                        {STATUS_LABEL[detail.status] || detail.status}
                      </span>
                    </div>
                  </div>
                  <div className="tk-detail-item">
                    <div className="tk-detail-label">Amount</div>
                    <div className="tk-detail-value" style={{ fontWeight: 700 }}>
                      {resolveAmount(detail) != null ? fmtMoney(resolveAmount(detail)) : "—"}
                    </div>
                  </div>
                  <div className="tk-detail-item">
                    <div className="tk-detail-label">Route</div>
                    <div className="tk-detail-value">
                      {detail.is_payroll
                        ? (detail.employee_entries?.length
                            ? "Payroll (per-employee)"
                            : "Payroll (general expense)")
                        : (detail.assignee_names && detail.assignee_names.length
                            ? detail.assignee_names.join(", ")
                            : "Whole Department")}
                    </div>
                  </div>
                  <div className="tk-detail-item">
                    <div className="tk-detail-label">Reference Date</div>
                    <div className="tk-detail-value">
                      {detail.reference_date ? fmtDate(detail.reference_date) : "—"}
                    </div>
                  </div>
                  <div className="tk-detail-item">
                    <div className="tk-detail-label">Created</div>
                    <div className="tk-detail-value">{fmtDate(detail.created_at)}</div>
                  </div>
                  <div className="tk-detail-item">
                    <div className="tk-detail-label">Purpose</div>
                    <div className="tk-detail-value">{detail.purpose}</div>
                  </div>
                </div>

                <div style={{ marginTop: 12 }}>
                  <div className="tk-detail-label">Description</div>
                  <div className="tk-desc-box">{detail.description}</div>
                </div>

                {detail.remarks && (
                  <div style={{ marginTop: 12 }}>
                    <div className="tk-detail-label">Remarks</div>
                    <div className="tk-desc-box">{detail.remarks}</div>
                  </div>
                )}

                {detail.is_payroll && detail.employee_entries?.length > 0 && (
                  <div style={{ marginTop: 16 }}>
                    <div style={{ fontSize: 12, color: "#6b7280", marginBottom: 6 }}>
                      Employee Payroll Entries
                    </div>
                    <table className="tk-table">
                      <thead>
                        <tr>
                          <th>Employee</th>
                          <th>Department</th>
                          <th>Monthly Salary</th>
                          <th>TD/DA</th>
                          <th>Total</th>
                          <th>Status</th>
                          <th>Remarks</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.employee_entries.map((e) => {
                          const c = ENTRY_STATUS_COLOR[e.status] || ENTRY_STATUS_COLOR.pending;
                          return (
                            <tr key={e.id}>
                              <td><b>{e.employee_name}</b></td>
                              <td>{e.employee_department || "—"}</td>
                              <td>{fmtMoney(e.monthly_salary)}</td>
                              <td>{fmtMoney(e.td_da)}</td>
                              <td><b>{fmtMoney(e.total_amount)}</b></td>
                              <td>
                                <span style={{
                                  background: c.bg, color: c.fg, padding: "2px 8px",
                                  borderRadius: 10, fontSize: 12, fontWeight: 600,
                                  textTransform: "capitalize",
                                }}>
                                  {e.status}
                                </span>
                              </td>
                              <td style={{ fontSize: 12, color: "#64748b" }}>
                                {e.remarks || "—"}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {detail.attachments && detail.attachments.length > 0 && (
                  <div style={{ marginTop: 12 }}>
                    <div className="tk-detail-label">Attachments</div>
                    <ul style={{ marginTop: 6, paddingLeft: 18 }}>
                      {detail.attachments.map((a) => (
                        <li key={a.id}>
                          <button
                            className="tk-attachment-link"
                            style={{ background: "none", border: "none", cursor: "pointer", color: "#2563eb" }}
                            onClick={() => downloadAttachment(a)}
                          >
                            📎 {a.filename}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div style={{ marginTop: 16 }}>
                  <div className="tk-detail-label">Approval Trail</div>
                  <div style={{ fontSize: 13, color: "#334155", lineHeight: 1.7 }}>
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
                      <div style={{ color: "#991b1b" }}>
                        • Deleted by <b>{detail.deleted_by || "Finance Team"}</b>
                        {" on "}{fmtDateTime(detail.deleted_at)}
                        {detail.deletion_remarks ? `: "${detail.deletion_remarks}"` : ""}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
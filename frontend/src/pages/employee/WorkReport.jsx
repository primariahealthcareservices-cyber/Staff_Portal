import { useState, useEffect } from "react";
import "./EmployeeDashboard.css";

// ✅ env-based API base — works in dev + prod
const API = import.meta.env.VITE_API_URL || "/api";

function authHeaders() {
  const token = localStorage.getItem("token");
  return { Authorization: `Bearer ${token}` };
}

const ALLOWED_EXTENSIONS = [".pdf", ".doc", ".docx", ".xls", ".xlsx", ".csv", ".jpg", ".jpeg", ".png", ".gif", ".webp"];
const ACCEPT_ATTR = ALLOWED_EXTENSIONS.join(",");
const MAX_FILE_BYTES = 10 * 1024 * 1024;

function fileIcon(filename) {
  const ext = (filename || "").toLowerCase().split(".").pop();
  if (["jpg", "jpeg", "png", "gif", "webp"].includes(ext)) return "🖼️";
  if (["xls", "xlsx", "csv"].includes(ext)) return "📊";
  if (["doc", "docx"].includes(ext)) return "📃";
  if (ext === "pdf") return "📄";
  return "📎";
}

// ── File kind detection ──────────────────────────────────────────────────────
function detectKind(report) {
  const mime = (report.pdf_mimetype || "").toLowerCase();
  const ext = (report.pdf_filename || "").toLowerCase().split(".").pop();

  if (mime === "application/pdf" || ext === "pdf") return "pdf";
  if (mime.startsWith("image/") || ["jpg", "jpeg", "png", "gif", "webp"].includes(ext)) return "image";
  if (ext === "docx" || mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return "docx";
  if (ext === "xlsx" || mime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") return "xlsx";
  if (mime.startsWith("text/") || mime === "application/csv" || ["csv", "txt"].includes(ext)) return "text";
  // Legacy .doc / .xls can't be parsed client-side
  return "unsupported";
}

// ── Submit Form ───────────────────────────────────────────────────────────────
function SubmitReportForm({ onSubmitted }) {
  const [form, setForm] = useState({
    report_type: "weekly",
    title: "",
    period_label: "",
  });
  const [file, setFile] = useState(null);
  const [msg, setMsg] = useState({ text: "", ok: true });
  const [loading, setLoading] = useState(false);

  function handleFileChange(e) {
    const f = e.target.files[0] || null;
    if (f) {
      const ext = "." + f.name.toLowerCase().split(".").pop();
      if (!ALLOWED_EXTENSIONS.includes(ext)) {
        setMsg({ text: `Unsupported file type. Allowed: ${ALLOWED_EXTENSIONS.join(", ")}`, ok: false });
        setFile(null);
        e.target.value = "";
        return;
      }
      if (f.size > MAX_FILE_BYTES) {
        setMsg({ text: "File must be under 10 MB.", ok: false });
        setFile(null);
        e.target.value = "";
        return;
      }
      setMsg({ text: "", ok: true });
    }
    setFile(f);
  }

  function handleSubmit() {
    if (!form.title.trim() || !form.period_label.trim()) {
      setMsg({ text: "Title and Period are required.", ok: false });
      return;
    }
    if (!file) {
      setMsg({ text: "Please select a file (PDF, Word, Excel, CSV, or image).", ok: false });
      return;
    }
    const ext = "." + file.name.toLowerCase().split(".").pop();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      setMsg({ text: `Unsupported file type. Allowed: ${ALLOWED_EXTENSIONS.join(", ")}`, ok: false });
      return;
    }

    const fd = new FormData();
    fd.append("report_type", form.report_type);
    fd.append("title", form.title);
    fd.append("period_label", form.period_label);
    fd.append("file", file);

    setLoading(true);
    fetch(`${API}/workreports/submit`, {
      method: "POST",
      headers: authHeaders(),
      body: fd,
    })
      .then((r) => r.json())
      .then((d) => {
        if (d.error) {
          setMsg({ text: d.error, ok: false });
        } else {
          setMsg({ text: "Report submitted successfully!", ok: true });
          setForm({ report_type: "weekly", title: "", period_label: "" });
          setFile(null);
          document.getElementById("report-file-input").value = "";
          onSubmitted();
        }
      })
      .catch(() => setMsg({ text: "Network error. Please try again.", ok: false }))
      .finally(() => setLoading(false));
  }

  return (
    <div className="card">
      <h3 style={{ marginTop: 0, marginBottom: 20 }}>Submit New Report</h3>

      <div className="wr-form-grid">
        <div>
          <label className="form-label">Report Type</label>
          <select
            className="form-input"
            value={form.report_type}
            onChange={(e) => setForm({ ...form, report_type: e.target.value })}
          >
            <option value="weekly">Weekly Report</option>
            <option value="monthly">Monthly Report</option>
          </select>
        </div>

        <div>
          <label className="form-label">
            Period{" "}
            <span style={{ color: "#98a2b3", fontWeight: 400 }}>
              {form.report_type === "weekly" ? "(e.g. Week 24, 2025)" : "(e.g. June 2025)"}
            </span>
          </label>
          <input
            className="form-input"
            placeholder={form.report_type === "weekly" ? "Week 24, 2025" : "June 2025"}
            value={form.period_label}
            onChange={(e) => setForm({ ...form, period_label: e.target.value })}
          />
        </div>

        <div style={{ gridColumn: "1 / -1" }}>
          <label className="form-label">Report Title</label>
          <input
            className="form-input"
            placeholder="Brief title describing the report content"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
        </div>

        <div style={{ gridColumn: "1 / -1" }}>
          <label className="form-label">Upload File (PDF, Word, Excel, CSV, or image · max 10 MB)</label>
          <div className="wr-drop-zone">
            <input
              id="report-file-input"
              type="file"
              accept={ACCEPT_ATTR}
              style={{ display: "none" }}
              onChange={handleFileChange}
            />
            <button
              className="btn-secondary"
              onClick={() => document.getElementById("report-file-input").click()}
            >
              📎 Choose File
            </button>
            <span style={{ color: file ? "#172033" : "#98a2b3", fontSize: 13.5, wordBreak: "break-all" }}>
              {file ? `${fileIcon(file.name)} ${file.name}` : "No file chosen"}
            </span>
          </div>
        </div>
      </div>

      {msg.text && (
        <p style={{ color: msg.ok ? "#0d9488" : "#e11d48", marginTop: 12, fontSize: 13.5 }}>
          {msg.text}
        </p>
      )}

      <div style={{ marginTop: 20 }}>
        <button className="btn-primary" style={{ marginTop: 0, padding: "10px 24px" }} onClick={handleSubmit} disabled={loading}>
          {loading ? "Submitting…" : "Submit Report"}
        </button>
      </div>
    </div>
  );
}

// ── Preview Modal (supports PDF, image, CSV, DOCX, XLSX) ─────────────────────
function FileViewerModal({ report, onClose }) {
  const [blobUrl, setBlobUrl] = useState(null);
  const [textContent, setTextContent] = useState(null);
  const [docxHtml, setDocxHtml] = useState(null);
  const [xlsxSheets, setXlsxSheets] = useState(null);       // [{name, rows: [[...]]}]
  const [activeSheet, setActiveSheet] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const kind = detectKind(report);

  useEffect(() => {
    let objectUrl = null;
    let cancelled = false;

    async function load() {
      try {
        const token = localStorage.getItem("token");
        const res = await fetch(`${API}/workreports/view/${report.id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error("Could not load file.");

        if (kind === "text") {
          const text = await res.text();
          if (!cancelled) setTextContent(text);
        } else if (kind === "pdf" || kind === "image") {
          const blob = await res.blob();
          objectUrl = URL.createObjectURL(blob);
          if (!cancelled) setBlobUrl(objectUrl);
        } else if (kind === "docx") {
          const arrayBuffer = await res.arrayBuffer();
          const result = await mammoth.convertToHtml({ arrayBuffer });
          if (!cancelled) setDocxHtml(result.value || "<p><em>(empty document)</em></p>");
        } else if (kind === "xlsx") {
          const arrayBuffer = await res.arrayBuffer();
          const wb = XLSX.read(arrayBuffer, { type: "array" });
          const sheets = wb.SheetNames.map((name) => {
            const ws = wb.Sheets[name];
            const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
            return { name, rows };
          });
          if (!cancelled) setXlsxSheets(sheets);
        } else {
          if (!cancelled) setError("This file type can't be previewed in the browser. Use Download instead.");
        }
      } catch (e) {
        if (!cancelled) setError(e.message || "Could not load file.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();

    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      document.removeEventListener("keydown", onKey);
    };
  }, [report.id, kind, onClose]);

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed", inset: 0, zIndex: 1000,
        background: "rgba(15,23,42,0.55)",
        display: "flex", alignItems: "center", justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#fff", borderRadius: 10,
          width: "min(1000px, 95vw)", height: "min(85vh, 800px)",
          display: "flex", flexDirection: "column",
          boxShadow: "0 20px 40px rgba(15,23,42,0.25)",
          overflow: "hidden",
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: "12px 16px", borderBottom: "1px solid #e2e8f0",
            display: "flex", alignItems: "center", justifyContent: "space-between",
            flexShrink: 0,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, color: "#172033", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {fileIcon(report.pdf_filename)} {report.pdf_filename}
            </div>
            <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>
              {report.title} · {report.period_label} · {report.submitted_at}
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              background: "none", border: "1px solid #e2e8f0", cursor: "pointer",
              fontSize: 20, lineHeight: 1, padding: "4px 10px", borderRadius: 6,
              color: "#334155", flexShrink: 0, marginLeft: 12,
            }}
            title="Close (Esc)"
          >
            ×
          </button>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflow: "auto", background: "#f8fafc" }}>
          {loading ? (
            <div style={{ padding: 40, textAlign: "center", color: "#64748b" }}>
              ⏳ Loading preview…
            </div>
          ) : error ? (
            <div style={{ padding: 40, textAlign: "center", color: "#991b1b" }}>
              <div style={{ fontSize: 40, marginBottom: 12 }}>⚠️</div>
              <div>{error}</div>
            </div>
          ) : kind === "pdf" && blobUrl ? (
            <iframe
              src={blobUrl}
              title="PDF Preview"
              style={{ width: "100%", height: "100%", border: "none", background: "#fff" }}
            />
          ) : kind === "image" && blobUrl ? (
            <div style={{ padding: 16, textAlign: "center" }}>
              <img
                src={blobUrl}
                alt={report.pdf_filename}
                style={{ maxWidth: "100%", maxHeight: "calc(85vh - 100px)", borderRadius: 8, boxShadow: "0 4px 12px rgba(0,0,0,0.1)" }}
              />
            </div>
          ) : kind === "text" && textContent !== null ? (
            <pre
              style={{
                margin: 0, padding: 16, fontFamily: "ui-monospace, Menlo, monospace",
                fontSize: 13, lineHeight: 1.5, whiteSpace: "pre-wrap", wordBreak: "break-word",
                color: "#0f172a",
              }}
            >
              {textContent}
            </pre>
          ) : kind === "docx" && docxHtml !== null ? (
            <div
              style={{
                padding: 24, background: "#fff", minHeight: "100%",
                color: "#0f172a", fontSize: 14, lineHeight: 1.6,
              }}
              // Mammoth outputs safe HTML (no scripts). Renders headings, tables, lists, bold/italic.
              dangerouslySetInnerHTML={{ __html: docxHtml }}
            />
          ) : kind === "xlsx" && xlsxSheets ? (
            <div style={{ padding: 16 }}>
              {xlsxSheets.length > 1 && (
                <div style={{ display: "flex", gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
                  {xlsxSheets.map((s, i) => (
                    <button
                      key={s.name}
                      onClick={() => setActiveSheet(i)}
                      style={{
                        padding: "6px 14px",
                        borderRadius: 8,
                        border: "1px solid #cbd5e1",
                        background: activeSheet === i ? "#3454d1" : "#fff",
                        color: activeSheet === i ? "#fff" : "#334155",
                        cursor: "pointer",
                        fontSize: 13,
                        fontWeight: 600,
                      }}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              )}
              <div style={{ overflow: "auto", background: "#fff", borderRadius: 8, border: "1px solid #e2e8f0" }}>
                <table style={{ borderCollapse: "collapse", fontSize: 13, minWidth: "100%" }}>
                  <tbody>
                    {xlsxSheets[activeSheet]?.rows.map((row, ri) => (
                      <tr key={ri} style={{ background: ri === 0 ? "#f1f5f9" : (ri % 2 ? "#fafafa" : "#fff") }}>
                        {row.map((cell, ci) => (
                          <td
                            key={ci}
                            style={{
                              border: "1px solid #e2e8f0",
                              padding: "6px 10px",
                              whiteSpace: "nowrap",
                              fontWeight: ri === 0 ? 700 : 400,
                              color: "#0f172a",
                              minWidth: 80,
                            }}
                          >
                            {String(cell ?? "")}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div style={{ padding: 40, textAlign: "center", color: "#64748b" }}>
              No preview available.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── My Reports List ───────────────────────────────────────────────────────────
function MyReports({ reports, onDownload }) {
  const [filter, setFilter] = useState("all");
  const filtered =
    filter === "all" ? reports : reports.filter((r) => r.report_type === filter);

  return (
    <div className="card">
      <div className="wr-toolbar">
        <h3 style={{ margin: 0 }}>My Submitted Reports</h3>
        <div className="wr-filters">
          {["all", "weekly", "monthly"].map((f) => (
            <button
              key={f}
              className="btn-secondary"
              style={filter === f ? { background: "#3454d1", color: "#fff", border: "1px solid #3454d1" } : {}}
              onClick={() => setFilter(f)}
            >
              {f.charAt(0).toUpperCase() + f.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <p style={{ color: "#98a2b3" }}>No reports found.</p>
      ) : (
        <div className="table-scroll">
          <table className="data-table" style={{ minWidth: 720 }}>
            <thead>
              <tr>
                <th className="data-th">Type</th>
                <th className="data-th">Period</th>
                <th className="data-th">Title</th>
                <th className="data-th">File</th>
                <th className="data-th">Submitted</th>
                <th className="data-th">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r, i) => (
                <tr key={r.id} style={{ background: i % 2 === 0 ? "#fafafa" : "#fff" }}>
                  <td className="data-td">
                    <span
                      className="badge"
                      style={{
                        background: r.report_type === "weekly" ? "#eaefff" : "#fef3e2",
                        color: r.report_type === "weekly" ? "#3454d1" : "#b45309",
                      }}
                    >
                      {r.report_type === "weekly" ? "Weekly" : "Monthly"}
                    </span>
                  </td>
                  <td className="data-td">{r.period_label}</td>
                  <td className="data-td">{r.title}</td>
                  <td className="data-td" style={{ color: "#475569", fontSize: 12.5 }}>
                    {fileIcon(r.pdf_filename)} {r.pdf_filename}
                  </td>
                  <td className="data-td">{r.submitted_at}</td>
                  <td className="data-td">
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button
  className="btn-small"
  style={{ background: "#e0f2fe", color: "#0369a1" }}
  onClick={() => window.open(`/viewer/${r.id}`, "_blank", "noopener,noreferrer")}
  title="Preview in new tab"
>
  👁 View
</button>
                      <button
                        className="btn-small"
                        style={{ background: "#dcfce7", color: "#166534" }}
                        onClick={() => onDownload(r.id, r.pdf_filename)}
                        title="Download"
                      >
                        ⬇ Download
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────
export default function WorkReport() {
  const [reports, setReports] = useState([]);

  function fetchReports() {
    fetch(`${API}/workreports/my`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((d) => setReports(d.reports || []));
  }

  useEffect(() => {
    fetchReports();
  }, []);

  function handleDownload(id, filename) {
    const token = localStorage.getItem("token");
    fetch(`${API}/workreports/download/${id}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.blob())
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
      });
  }

  return (
    <div>
      <h2 className="page-title">Work Reports</h2>
      <SubmitReportForm onSubmitted={fetchReports} />
<MyReports
  reports={reports}
  onDownload={handleDownload}
/>
    </div>
  );
}
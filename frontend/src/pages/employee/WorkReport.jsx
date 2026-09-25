import { useState, useEffect } from "react";
import "./EmployeeDashboard.css";

const API = "http://localhost:5000/api";

function authHeaders() {
  const token = localStorage.getItem("token");
  return { Authorization: `Bearer ${token}` };
}

// Extensions accepted client-side — keep in sync with ALLOWED_TYPES in the backend route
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
      headers: authHeaders(),   // NOTE: no Content-Type — browser sets multipart boundary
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
        {/* Report Type */}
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

        {/* Period Label */}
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

        {/* Title */}
        <div style={{ gridColumn: "1 / -1" }}>
          <label className="form-label">Report Title</label>
          <input
            className="form-input"
            placeholder="Brief title describing the report content"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
        </div>

        {/* File Upload */}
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
          <table className="data-table" style={{ minWidth: 620 }}>
            <thead>
              <tr>
                <th className="data-th">Type</th>
                <th className="data-th">Period</th>
                <th className="data-th">Title</th>
                <th className="data-th">File</th>
                <th className="data-th">Submitted</th>
                <th className="data-th">Action</th>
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
                    <button
                      className="btn-small"
                      style={{ background: "#e0f2fe", color: "#0369a1" }}
                      onClick={() => onDownload(r.id, r.pdf_filename)}
                    >
                      ⬇ Download
                    </button>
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
      <MyReports reports={reports} onDownload={handleDownload} />
    </div>
  );
}
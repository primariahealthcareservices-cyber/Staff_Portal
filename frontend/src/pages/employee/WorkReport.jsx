import { useState, useEffect } from "react";

const API = "http://localhost:5000/api";

function authHeaders() {
  const token = localStorage.getItem("token");
  return { Authorization: `Bearer ${token}` };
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

  function handleSubmit() {
    if (!form.title.trim() || !form.period_label.trim()) {
      setMsg({ text: "Title and Period are required.", ok: false });
      return;
    }
    if (!file) {
      setMsg({ text: "Please select a PDF file.", ok: false });
      return;
    }
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setMsg({ text: "Only PDF files are accepted.", ok: false });
      return;
    }

    const fd = new FormData();
    fd.append("report_type", form.report_type);
    fd.append("title", form.title);
    fd.append("period_label", form.period_label);
    fd.append("pdf", file);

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
          document.getElementById("pdf-input").value = "";
          onSubmitted();
        }
      })
      .catch(() => setMsg({ text: "Network error. Please try again.", ok: false }))
      .finally(() => setLoading(false));
  }

  return (
    <div style={styles.card}>
      <h3 style={{ marginTop: 0, marginBottom: 20, color: "#1e293b" }}>Submit New Report</h3>

      <div style={styles.formGrid}>
        {/* Report Type */}
        <div>
          <label style={styles.label}>Report Type</label>
          <select
            style={styles.select}
            value={form.report_type}
            onChange={(e) => setForm({ ...form, report_type: e.target.value })}
          >
            <option value="weekly">Weekly Report</option>
            <option value="monthly">Monthly Report</option>
          </select>
        </div>

        {/* Period Label */}
        <div>
          <label style={styles.label}>
            Period{" "}
            <span style={{ color: "#94a3b8", fontWeight: 400 }}>
              {form.report_type === "weekly" ? "(e.g. Week 24, 2025)" : "(e.g. June 2025)"}
            </span>
          </label>
          <input
            style={styles.input}
            placeholder={form.report_type === "weekly" ? "Week 24, 2025" : "June 2025"}
            value={form.period_label}
            onChange={(e) => setForm({ ...form, period_label: e.target.value })}
          />
        </div>

        {/* Title */}
        <div style={{ gridColumn: "1 / -1" }}>
          <label style={styles.label}>Report Title</label>
          <input
            style={styles.input}
            placeholder="Brief title describing the report content"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
        </div>

        {/* PDF Upload */}
        <div style={{ gridColumn: "1 / -1" }}>
          <label style={styles.label}>Upload PDF (max 10 MB)</label>
          <div style={styles.fileDropZone}>
            <input
              id="pdf-input"
              type="file"
              accept=".pdf"
              style={{ display: "none" }}
              onChange={(e) => setFile(e.target.files[0] || null)}
            />
            <button
              style={styles.btnSecondary}
              onClick={() => document.getElementById("pdf-input").click()}
            >
              📎 Choose PDF
            </button>
            <span style={{ marginLeft: 12, color: file ? "#1e293b" : "#94a3b8", fontSize: 14 }}>
              {file ? file.name : "No file chosen"}
            </span>
          </div>
        </div>
      </div>

      {msg.text && (
        <p style={{ color: msg.ok ? "#2e7d32" : "#c62828", marginTop: 12, fontSize: 14 }}>
          {msg.text}
        </p>
      )}

      <div style={{ marginTop: 20 }}>
        <button style={styles.btnPrimary} onClick={handleSubmit} disabled={loading}>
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
    <div style={styles.card}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <h3 style={{ margin: 0, color: "#1e293b" }}>My Submitted Reports</h3>
        <div style={{ display: "flex", gap: 8 }}>
          {["all", "weekly", "monthly"].map((f) => (
            <button
              key={f}
              style={{
                ...styles.btnSecondary,
                ...(filter === f ? { background: "#3b82f6", color: "#fff", border: "none" } : {}),
              }}
              onClick={() => setFilter(f)}
            >
              {f.charAt(0).toUpperCase() + f.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <p style={{ color: "#94a3b8" }}>No reports found.</p>
      ) : (
        <table style={styles.table}>
          <thead>
            <tr>
              <th style={styles.th}>Type</th>
              <th style={styles.th}>Period</th>
              <th style={styles.th}>Title</th>
              <th style={styles.th}>File</th>
              <th style={styles.th}>Submitted</th>
              <th style={styles.th}>Action</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((r, i) => (
              <tr key={r.id} style={{ background: i % 2 === 0 ? "#fafafa" : "#fff" }}>
                <td style={styles.td}>
                  <span
                    style={{
                      ...styles.badge,
                      background: r.report_type === "weekly" ? "#dbeafe" : "#fef9c3",
                      color: r.report_type === "weekly" ? "#1d4ed8" : "#854d0e",
                    }}
                  >
                    {r.report_type === "weekly" ? "Weekly" : "Monthly"}
                  </span>
                </td>
                <td style={styles.td}>{r.period_label}</td>
                <td style={styles.td}>{r.title}</td>
                <td style={styles.td} style={{ color: "#475569", fontSize: 13 }}>{r.pdf_filename}</td>
                <td style={styles.td}>{r.submitted_at}</td>
                <td style={styles.td}>
                  <button
                    style={{ ...styles.btnSmall, background: "#e0f2fe", color: "#0369a1" }}
                    onClick={() => onDownload(r.id, r.pdf_filename)}
                  >
                    ⬇ Download
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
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
      <h2 style={styles.pageTitle}>Work Reports</h2>
      <SubmitReportForm onSubmitted={fetchReports} />
      <MyReports reports={reports} onDownload={handleDownload} />
    </div>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────
const styles = {
  pageTitle: { margin: "0 0 20px 0", fontSize: 22, color: "#1e293b" },
  card: {
    background: "#fff",
    borderRadius: 8,
    padding: 20,
    marginBottom: 16,
    boxShadow: "0 1px 4px rgba(0,0,0,0.08)",
  },
  formGrid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 },
  label: { fontSize: 13, color: "#475569", fontWeight: 500, display: "block", marginBottom: 4 },
  input: {
    width: "100%",
    padding: "8px 12px",
    border: "1px solid #cbd5e1",
    borderRadius: 6,
    fontSize: 14,
    boxSizing: "border-box",
  },
  select: {
    width: "100%",
    padding: "8px 12px",
    border: "1px solid #cbd5e1",
    borderRadius: 6,
    fontSize: 14,
    boxSizing: "border-box",
    background: "#fff",
  },
  fileDropZone: {
    display: "flex",
    alignItems: "center",
    padding: "12px",
    border: "2px dashed #cbd5e1",
    borderRadius: 6,
    marginTop: 4,
  },
  badge: {
    display: "inline-block",
    padding: "3px 10px",
    borderRadius: 20,
    fontSize: 12,
    fontWeight: 600,
  },
  table: { width: "100%", borderCollapse: "collapse", fontSize: 14 },
  th: {
    textAlign: "left",
    padding: "10px 12px",
    background: "#f8fafc",
    color: "#475569",
    borderBottom: "1px solid #e2e8f0",
    fontWeight: 600,
  },
  td: { padding: "10px 12px", borderBottom: "1px solid #f1f5f9", color: "#1e293b" },
  btnPrimary: {
    background: "#3b82f6",
    color: "#fff",
    border: "none",
    padding: "10px 24px",
    borderRadius: 6,
    cursor: "pointer",
    fontSize: 14,
    fontWeight: 500,
  },
  btnSecondary: {
    background: "#f1f5f9",
    color: "#334155",
    border: "1px solid #cbd5e1",
    padding: "6px 14px",
    borderRadius: 6,
    cursor: "pointer",
    fontSize: 13,
  },
  btnSmall: {
    border: "none",
    padding: "4px 10px",
    borderRadius: 4,
    cursor: "pointer",
    fontSize: 12,
    fontWeight: 500,
  },
};
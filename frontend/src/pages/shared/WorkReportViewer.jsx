// frontend/src/pages/shared/WorkReportViewer.jsx
import { useState, useEffect, useCallback } from "react";
import { useParams } from "react-router-dom";
import mammoth from "mammoth";
import * as XLSX from "xlsx";

const API = import.meta.env.VITE_API_URL || "/api";

function authHeaders() {
  const token = localStorage.getItem("token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function fileIcon(filename) {
  const ext = (filename || "").toLowerCase().split(".").pop();
  if (["jpg", "jpeg", "png", "gif", "webp"].includes(ext)) return "🖼️";
  if (["xls", "xlsx", "csv"].includes(ext)) return "📊";
  if (["doc", "docx"].includes(ext)) return "📃";
  if (ext === "pdf") return "📄";
  return "📎";
}

function detectKind(report) {
  const mime = (report.pdf_mimetype || "").toLowerCase();
  const ext = (report.pdf_filename || "").toLowerCase().split(".").pop();

  if (mime === "application/pdf" || ext === "pdf") return "pdf";
  if (mime.startsWith("image/") || ["jpg", "jpeg", "png", "gif", "webp"].includes(ext)) return "image";
  if (ext === "docx" || mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return "docx";
  if (ext === "xlsx" || mime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") return "xlsx";
  if (mime.startsWith("text/") || mime === "application/csv" || ["csv", "txt"].includes(ext)) return "text";
  return "unsupported";
}

export default function WorkReportViewer() {
  const { id } = useParams();

  const [report, setReport] = useState(null);
  const [kind, setKind] = useState(null);
  const [blobUrl, setBlobUrl] = useState(null);
  const [textContent, setTextContent] = useState(null);
  const [docxHtml, setDocxHtml] = useState(null);
  const [xlsxSheets, setXlsxSheets] = useState(null);
  const [activeSheet, setActiveSheet] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const closeTab = useCallback(() => {
    // Browsers only allow window.close() for tabs opened by JS.
    window.close();
    // Fallback if close is blocked (user navigated here directly)
    setTimeout(() => { window.location.href = "/employee/dashboard"; }, 50);
  }, []);

  // ── Load metadata + content ─────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    let objectUrl = null;

    async function load() {
      try {
        const token = localStorage.getItem("token");
        if (!token) {
          setError("You're not signed in. Please log in and try again.");
          setLoading(false);
          return;
        }

        // 1. Metadata
        const metaRes = await fetch(`${API}/workreports/detail/${id}`, {
          headers: authHeaders(),
        });
        if (metaRes.status === 401) throw new Error("Session expired. Please log in again.");
        if (metaRes.status === 403) throw new Error("You don't have access to this report.");
        if (!metaRes.ok) throw new Error("Report not found.");
        const meta = await metaRes.json();
        if (cancelled) return;
        setReport(meta);

        const k = detectKind(meta);
        setKind(k);

        // 2. Content
        const fileRes = await fetch(`${API}/workreports/view/${id}`, {
          headers: authHeaders(),
        });
        if (!fileRes.ok) throw new Error("Could not load the file.");

        if (k === "text") {
          const text = await fileRes.text();
          if (!cancelled) setTextContent(text);
        } else if (k === "pdf" || k === "image") {
          const blob = await fileRes.blob();
          objectUrl = URL.createObjectURL(blob);
          if (!cancelled) setBlobUrl(objectUrl);
        } else if (k === "docx") {
          const buf = await fileRes.arrayBuffer();
          const result = await mammoth.convertToHtml({ arrayBuffer: buf });
          if (!cancelled) setDocxHtml(result.value || "<p><em>(empty document)</em></p>");
        } else if (k === "xlsx") {
          const buf = await fileRes.arrayBuffer();
          const wb = XLSX.read(buf, { type: "array" });
          const sheets = wb.SheetNames.map((name) => ({
            name,
            rows: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: "" }),
          }));
          if (!cancelled) setXlsxSheets(sheets);
        } else {
          if (!cancelled) setError("This file type can't be previewed in the browser. Use Download instead.");
        }
      } catch (e) {
        if (!cancelled) setError(e.message || "Could not load the file.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();

    const onKey = (e) => { if (e.key === "Escape") closeTab(); };
    document.addEventListener("keydown", onKey);

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      document.removeEventListener("keydown", onKey);
    };
  }, [id, closeTab]);

  // ── Download handler ────────────────────────────────────────────────
  const handleDownload = useCallback(async () => {
    if (!report) return;
    try {
      const res = await fetch(`${API}/workreports/download/${report.id}`, {
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error("Download failed.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = report.pdf_filename || "report";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      alert("Could not download the file.");
    }
  }, [report]);

  // ── Render ──────────────────────────────────────────────────────────
  return (
    <div style={{ minHeight: "100vh", background: "#f8fafc", display: "flex", flexDirection: "column" }}>
      {/* Top bar */}
      <header
        style={{
          display: "flex", alignItems: "center", justifyContent: "space-between",
          padding: "12px 20px",
          background: "#fff", borderBottom: "1px solid #e2e8f0",
          position: "sticky", top: 0, zIndex: 10,
          boxShadow: "0 2px 8px rgba(15,23,42,0.04)",
        }}
      >
        <div style={{ minWidth: 0 }}>
          {report ? (
            <>
              <div style={{ fontWeight: 700, color: "#172033", fontSize: 15 }}>
                {fileIcon(report.pdf_filename)} {report.pdf_filename}
              </div>
              <div style={{ fontSize: 12.5, color: "#64748b", marginTop: 2 }}>
                {report.title} · {report.period_label} · {report.submitted_at}
              </div>
            </>
          ) : (
            <div style={{ fontWeight: 700, color: "#172033" }}>Work Report Viewer</div>
          )}
        </div>

        <div style={{ display: "flex", gap: 8, flexShrink: 0, marginLeft: 16 }}>
          <button
            onClick={handleDownload}
            disabled={!report}
            style={{
              padding: "8px 16px", borderRadius: 8,
              border: "1px solid #cbd5e1", background: "#fff", color: "#334155",
              cursor: report ? "pointer" : "not-allowed", fontSize: 13, fontWeight: 600,
              opacity: report ? 1 : 0.5,
            }}
          >
            ⬇ Download
          </button>
          <button
            onClick={closeTab}
            style={{
              padding: "8px 16px", borderRadius: 8,
              border: "1px solid #fecaca", background: "#fee2e2", color: "#b91c1c",
              cursor: "pointer", fontSize: 13, fontWeight: 600,
            }}
            title="Close (Esc)"
          >
            ✕ Close
          </button>
        </div>
      </header>

      {/* Body */}
      <main style={{ flex: 1, display: "flex", flexDirection: "column" }}>
        {loading ? (
          <div style={{ padding: 60, textAlign: "center", color: "#64748b" }}>
            ⏳ Loading preview…
          </div>
        ) : error ? (
          <div style={{ padding: 60, textAlign: "center", color: "#991b1b" }}>
            <div style={{ fontSize: 48, marginBottom: 16 }}>⚠️</div>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 8 }}>{error}</div>
            <button
              onClick={handleDownload}
              disabled={!report}
              style={{
                marginTop: 12, padding: "10px 22px", borderRadius: 8,
                border: "1px solid #cbd5e1", background: "#fff", color: "#334155",
                cursor: report ? "pointer" : "not-allowed", fontSize: 14, fontWeight: 600,
              }}
            >
              ⬇ Download anyway
            </button>
          </div>
        ) : kind === "pdf" && blobUrl ? (
          <iframe
            src={blobUrl}
            title="PDF Preview"
            style={{ flex: 1, width: "100%", border: "none", background: "#fff" }}
          />
        ) : kind === "image" && blobUrl ? (
          <div style={{ padding: 24, textAlign: "center" }}>
            <img
              src={blobUrl}
              alt={report.pdf_filename}
              style={{
                maxWidth: "100%", maxHeight: "calc(100vh - 140px)",
                borderRadius: 8, boxShadow: "0 8px 24px rgba(0,0,0,0.08)",
                background: "#fff",
              }}
            />
          </div>
        ) : kind === "text" && textContent !== null ? (
          <pre
            style={{
              margin: 24, padding: 20, background: "#fff", borderRadius: 8,
              border: "1px solid #e2e8f0",
              fontFamily: "ui-monospace, Menlo, monospace",
              fontSize: 13, lineHeight: 1.55, whiteSpace: "pre-wrap", wordBreak: "break-word",
              color: "#0f172a", overflowX: "auto",
            }}
          >
            {textContent}
          </pre>
        ) : kind === "docx" && docxHtml !== null ? (
          <div
            style={{
              margin: 24, padding: 40, background: "#fff", borderRadius: 8,
              border: "1px solid #e2e8f0",
              color: "#0f172a", fontSize: 14.5, lineHeight: 1.65,
              maxWidth: 900, alignSelf: "center", width: "100%",
              boxShadow: "0 8px 24px rgba(0,0,0,0.05)",
            }}
            dangerouslySetInnerHTML={{ __html: docxHtml }}
          />
        ) : kind === "xlsx" && xlsxSheets ? (
          <div style={{ padding: 24 }}>
            {xlsxSheets.length > 1 && (
              <div style={{ display: "flex", gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
                {xlsxSheets.map((s, i) => (
                  <button
                    key={s.name}
                    onClick={() => setActiveSheet(i)}
                    style={{
                      padding: "7px 16px", borderRadius: 8,
                      border: "1px solid #cbd5e1",
                      background: activeSheet === i ? "#3454d1" : "#fff",
                      color: activeSheet === i ? "#fff" : "#334155",
                      cursor: "pointer", fontSize: 13, fontWeight: 600,
                    }}
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            )}
            <div
              style={{
                overflow: "auto", background: "#fff", borderRadius: 8,
                border: "1px solid #e2e8f0", maxHeight: "calc(100vh - 200px)",
              }}
            >
              <table style={{ borderCollapse: "collapse", fontSize: 13 }}>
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
          <div style={{ padding: 60, textAlign: "center", color: "#64748b" }}>
            No preview available.
          </div>
        )}
      </main>
    </div>
  );
}
// ─────────────────────────────────────────────────────────────────────────────
// SupplierScreeningPanel.jsx
// FOR-C Risk Intelligence, Supplier List Screening
//
// Upload a customer's actual supplier list (CSV: supplier_name,
// country_code, commodity_category) and screen every row against UFLPA,
// State Department Travel Advisory, and AI-scored corridor risk in one
// batch. This is the bridge between FOR-C's generic country-level tools
// and a customer's specific named Tier N supply base.
// ─────────────────────────────────────────────────────────────────────────────
import React, { useState, useCallback, useRef, useEffect } from "react";
import { getApiBase } from "../../../config/apiBase";
import { riskColor100 as riskColor, riskLabel100 as riskLabel } from "./riskScoreEngine";
import { COMMODITY_REGISTRY } from "./commodityRegistry";

const API_BASE = getApiBase();
// "2026-06-28" -> "Jun 28, 2026": the date of the UFLPA list a result was checked against (Dec 25, 2026).
const listDay = (iso) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");

// riskColor/riskLabel now imported from riskScoreEngine.js, see
// CorridorRiskPanel.jsx for why this was consolidated.

// Tracker keys (semiconductors_mlcc) shown by their names (Semiconductors & MLCCs).
const COMMODITY_LABEL = Object.fromEntries(COMMODITY_REGISTRY.map((c) => [c.key, c.label]));

const SAMPLE_CSV = `supplier_name,country_code,commodity_category
Example Supplier 1,CHN,semiconductor
Example Supplier 2,DEU,automotive
Example Supplier 3,MEX,automotive`;

export default function SupplierScreeningPanel() {
  const [file,      setFile]      = useState(null);
  const [results,   setResults]   = useState(null);
  const [summary,   setSummary]   = useState(null);
  const [loading,   setLoading]   = useState(false);
  const [error,     setError]     = useState(null);
  const [expanded,  setExpanded]  = useState(null);
  const fileInputRef = useRef(null);
  // Screening runs in the background and keeps its last result (Dec 26, 2026): show it on arrival, poll while running.
  const [job, setJob] = useState(null);           // {done, total} while a run is going
  const [last, setLast] = useState(null);         // {at, source} of the result shown
  const pollRef = useRef(null);
  const authHeaders = () => {
    const token = localStorage.getItem("access_token") || localStorage.getItem("token") || sessionStorage.getItem("access_token") || sessionStorage.getItem("token") || "";
    return token ? { Authorization: `Bearer ${token}` } : {};
  };
  const loadLast = useCallback(async (quiet = false) => {
    try {
      const res = await fetch(`${API_BASE}/api/supplier-screening/last`, { headers: authHeaders() });
      const data = await res.json().catch(() => ({}));
      if (data.status === "running") {
        setLoading(true); setJob({ done: data.done || 0, total: data.total || 0 });
        pollRef.current = setTimeout(() => loadLast(true), 3000);
      } else if (data.status === "done") {
        setLoading(false); setJob(null); setError(null);
        setResults(data.results || []); setSummary(data.summary || null); setSkipped(data.skipped || []);
        setLast({ at: data.finished_at, source: data.source });
      } else if (data.status === "error" || data.status === "interrupted") {
        setLoading(false); setJob(null); setError(data.error || "Screening failed.");
      } else if (!quiet) {
        setLoading(false); setJob(null);
      }
    } catch {
      if (quiet) pollRef.current = setTimeout(() => loadLast(true), 5000);
    }
  }, []);
  useEffect(() => { loadLast(); return () => clearTimeout(pollRef.current); }, [loadLast]);
  const started = (data, res) => {
    if (res.status === 202 && data.status === "running") {
      setJob({ done: 0, total: data.total || 0 });
      clearTimeout(pollRef.current);
      pollRef.current = setTimeout(() => loadLast(true), 3000);
      return true;
    }
    return false;
  };

  const handleFileChange = (e) => {
    const f = e.target.files?.[0];
    if (f) {
      setFile(f);
      setError(null);
    }
  };

  const downloadSample = () => {
    const blob = new Blob([SAMPLE_CSV], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "forc_supplier_list_template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const runScreening = useCallback(async () => {
    if (!file) return;
    setLoading(true);
    setError(null);
    setResults(null);
    setSummary(null);

    try {
      const token =
        localStorage.getItem("access_token") ||
        localStorage.getItem("token") ||
        sessionStorage.getItem("access_token") ||
        sessionStorage.getItem("token") ||
        "";

      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch(`${API_BASE}/api/supplier-screening/bulk`, {
        method: "POST",
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: formData,
      });

      const data = await res.json().catch(() => ({}));
      if (started(data, res)) return;                  // the poll ends the loading state
      setError(data.error || "Screening failed.");
      setLoading(false);
    } catch (e) {
      setError("Could not reach the screening service.");
      setLoading(false);
    }
  }, [file, loadLast]);

  // Screen the suppliers already in the loaded network, no CSV needed (Dec 20, 2026 UI pass, item 46).
  const [skipped, setSkipped] = useState([]);
  const screenNetwork = useCallback(async () => {
    setLoading(true); setError(null); setResults(null); setSummary(null); setSkipped([]);
    try {
      const token = localStorage.getItem("access_token") || localStorage.getItem("token") || "";
      const res = await fetch(`${API_BASE}/api/supplier-screening/network`, {
        method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: "{}",
      });
      const data = await res.json().catch(() => ({}));
      if (started(data, res)) return;
      setError(data.error || (res.status === 402 ? "Supplier screening needs an Enterprise plan." : "Screening failed."));
      setLoading(false);
    } catch {
      setError("Could not reach the screening service.");
      setLoading(false);
    }
  }, [loadLast]);

  const S = {
    wrap: { background: "rgba(2,6,23,0.5)", border: "0.5px solid rgba(148,163,184,0.15)", borderRadius: 12, overflow: "hidden" },
    header: { padding: "20px 24px", borderBottom: "0.5px solid rgba(148,163,184,0.15)" },
    body: { padding: "20px 24px" },
  };

  return (
    <div style={S.wrap}>
      <div style={S.header}>
        <div style={{ fontSize: 15, color: "#94A3B8", lineHeight: 1.6 }}>
          Screen your suppliers against the DHS UFLPA Entity List and State Department
          travel advisories, with an AI-scored corridor risk for each country. Not checked:
          the BIS Entity List and OFAC sanctions lists. Results are sorted highest risk first;
          UFLPA matches always sort to the top.
        </div>
      </div>

      <div style={S.body}>
        {!results && !loading && (
          <div style={{
            border: "1.5px dashed rgba(148,163,184,0.25)",
            borderRadius: 10,
            padding: "32px 24px",
            textAlign: "center",
          }}>
            <div style={{ fontSize: 28, marginBottom: 10, opacity: 0.4 }}>📄</div>
            <div style={{ fontSize: 15, color: "#94A3B8", marginBottom: 16 }}>
              Screen the suppliers already in your network, or upload a list as a CSV with columns{" "}
              <code>supplier_name</code>, <code>country_code</code> and optionally <code>commodity_category</code>.
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".csv"
              onChange={handleFileChange}
              style={{ display: "none" }}
            />

            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap", marginBottom: 12 }}>
              <button onClick={screenNetwork} data-testid="screen-network"
                style={{ background: "#9FD63A", color: "#0B1220", border: 0, borderRadius: 8, padding: "10px 18px", fontSize: 14, fontWeight: 700, cursor: "pointer" }}>
                Screen my network's suppliers
              </button>
            </div>
            <div style={{ fontSize: 12, color: "#64748B", marginBottom: 12 }}>Or upload another list:</div>
            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
              <button
                onClick={() => fileInputRef.current?.click()}
                style={{
                  background: "rgba(159,214,58,0.12)", color: "#9FD63A", border: "0.5px solid #9FD63A",
                  borderRadius: 8, padding: "10px 18px", fontSize: 14, fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {file ? `📎 ${file.name}` : "Choose CSV File"}
              </button>

              <button
                onClick={downloadSample}
                style={{
                  background: "none", color: "#94A3B8", border: "0.5px solid rgba(148,163,184,0.3)",
                  borderRadius: 8, padding: "10px 18px", fontSize: 14, fontWeight: 500,
                  cursor: "pointer",
                }}
              >
                Download Template
              </button>
            </div>

            {file && (
              <button
                onClick={runScreening}
                style={{
                  marginTop: 16,
                  background: "linear-gradient(90deg, #9FD63A, #22c55e)",
                  color: "#111B21", border: "none", borderRadius: 8,
                  padding: "12px 28px", fontSize: 15, fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Screen Suppliers →
              </button>
            )}
          </div>
        )}

        {loading && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, padding: "40px 0" }}>
            <div style={{
              width: 32, height: 32, borderRadius: "50%",
              border: "2px solid rgba(148,163,184,0.15)", borderTop: "2px solid #2EC4A6",
              animation: "forc-ssp-spin 0.9s linear infinite",
            }} />
            <style>{`@keyframes forc-ssp-spin { to { transform: rotate(360deg); } }`}</style>
            <div style={{ fontSize: 14, color: "#94A3B8" }}>
              Screening suppliers against UFLPA, State Dept, and corridor risk{job && job.total ? `: ${job.done} of ${job.total} done` : ""}. A new country takes about 15 seconds; one screened in the last 7 days is quick. You can leave this page; the result is kept.
            </div>
          </div>
        )}

        {error && !loading && (
          <div style={{ padding: "12px 16px", background: "rgba(239,68,68,0.1)", border: "0.5px solid rgba(239,68,68,0.3)", borderRadius: 8, color: "#f87171", fontSize: 14, marginBottom: 16 }}>
            ⚠ {error}
          </div>
        )}

        {results && !loading && (
          <>
            {skipped.length > 0 && (
              <div style={{ fontSize: 13, color: "#FCD34D", marginBottom: 10 }}>
                Not screened, no country in your locations file: {skipped.join(", ")}.
              </div>
            )}
            <div style={{ display: "flex", gap: 10, marginBottom: 16, flexWrap: "wrap" }}>
              <div style={{ fontSize: 14, padding: "6px 12px", borderRadius: 20, background: "rgba(148,163,184,0.1)", color: "#94A3B8", fontWeight: 500 }}>
                {summary.total_screened} screened{last && last.at ? ` · ${last.source === "upload" ? "uploaded list" : "your network"}, ${new Date(last.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""}
              </div>
              {summary.uflpa_flagged > 0 && (
                <div style={{ fontSize: 14, padding: "6px 12px", borderRadius: 20, background: "rgba(239,68,68,0.15)", color: "#f87171", fontWeight: 600 }}>
                  🚫 {summary.uflpa_flagged} UFLPA flagged
                </div>
              )}
              {summary.high_or_critical_risk > 0 && (
                <div style={{ fontSize: 14, padding: "6px 12px", borderRadius: 20, background: "rgba(249,115,22,0.12)", color: "#fb923c", fontWeight: 600 }}>
                  ⚠ {summary.high_or_critical_risk} high/critical risk
                </div>
              )}
              {results && results[0] && results[0].uflpa && results[0].uflpa.as_of && (
                <div style={{ fontSize: 13, padding: "6px 0", color: "#94A3B8", flexBasis: "100%" }} data-testid="uflpa-list-date">
                  Checked against the DHS UFLPA Entity List as of {listDay(results[0].uflpa.as_of)} ({results[0].uflpa.entries} entries{results[0].uflpa.checked ? `; list last checked against the DHS page ${listDay(results[0].uflpa.checked)}` : ""}). Entities DHS added after that are not caught.
                </div>
              )}
              <button
                onClick={() => { setResults(null); setSummary(null); setFile(null); }}
                style={{
                  marginLeft: "auto",
                  fontSize: 13, color: "#94A3B8", background: "none",
                  border: "0.5px solid rgba(148,163,184,0.3)", borderRadius: 20,
                  padding: "6px 14px", cursor: "pointer",
                }}
              >
                Screen another list
              </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {results.map((r) => {
                const color = riskColor(r.corridor_score);
                const isExpanded = expanded === r.row;

                return (
                  <div
                    key={r.row}
                    style={{
                      background: "rgba(2,6,23,0.4)",
                      borderTop: "0.5px solid rgba(148,163,184,0.12)",
                      borderRight: "0.5px solid rgba(148,163,184,0.12)",
                      borderBottom: "0.5px solid rgba(148,163,184,0.12)",
                      borderLeft: `3px solid ${color}`,
                      borderRadius: 8,
                      overflow: "hidden",
                    }}
                  >
                    <div
                      onClick={() => setExpanded(isExpanded ? null : r.row)}
                      style={{
                        display: "flex", alignItems: "center", gap: 14,
                        padding: "12px 16px", cursor: "pointer", flexWrap: "wrap",
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 160 }}>
                        <div style={{ fontSize: 15, fontWeight: 500, color: "#E2E8F0" }}>
                          {r.supplier_name}
                        </div>
                        <div style={{ fontSize: 12, color: "#94A3B8" }}>
                          {r.country_code}{r.commodity_category ? ` · ${COMMODITY_LABEL[r.commodity_category] || r.commodity_category}` : ""}
                        </div>
                      </div>

                      {r.uflpa?.flagged && (
                        <span style={{
                          fontSize: 11, fontWeight: 700, padding: "3px 8px", borderRadius: 20,
                          background: r.uflpa.matched_entity && r.uflpa.match !== "possible" ? "rgba(239,68,68,0.15)" : "rgba(234,179,8,0.15)",
                          color: r.uflpa.matched_entity && r.uflpa.match !== "possible" ? "#f87171" : "#facc15",
                        }} title={r.uflpa.matched_entity ? `${r.uflpa.match === "possible" ? "Possible match, check before acting" : "Matches"}: ${r.uflpa.matched_entity}${r.uflpa.matched_on && r.uflpa.matched_on !== r.uflpa.matched_entity ? ` (listed as ${r.uflpa.matched_on})` : ""}` : undefined}>
                          {r.uflpa.match === "possible" ? "UFLPA POSSIBLE MATCH" : r.uflpa.matched_entity ? "UFLPA MATCH" : "UFLPA ADVISORY"}
                        </span>
                      )}
                      {r.uflpa && !r.uflpa.flagged && (
                        <span title={r.uflpa.as_of ? `Not on the DHS UFLPA Entity List as of ${listDay(r.uflpa.as_of)}` : "Not on the DHS UFLPA Entity List"}
                              style={{ fontSize: 11, padding: "3px 8px", borderRadius: 20, color: "#94A3B8", border: "0.5px solid rgba(148,163,184,0.35)" }}>
                          UFLPA: not listed
                        </span>
                      )}

                      {r.state_dept_advisory && (
                        <span style={{
                          fontSize: 11, fontWeight: 700, padding: "3px 8px", borderRadius: 20,
                          background: `${r.state_dept_advisory.color}1A`,
                          color: r.state_dept_advisory.color,
                          border: `0.5px solid ${r.state_dept_advisory.color}50`,
                        }}>
                          STATE DEPT L{r.state_dept_advisory.level}
                        </span>
                      )}

                      <div style={{ textAlign: "center", minWidth: 70 }}>
                        <div style={{ fontSize: 20, fontWeight: 600, color, lineHeight: 1 }}>
                          {r.corridor_score ?? "-"}
                        </div>
                        <div style={{ fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", color }}>
                          {riskLabel(r.corridor_score)}
                        </div>
                      </div>

                      <div style={{ fontSize: 14, color: "rgba(148,163,184,0.3)", transform: isExpanded ? "rotate(90deg)" : "none", transition: "transform 0.15s" }}>
                        ▸
                      </div>
                    </div>

                    {isExpanded && (
                      <div style={{ padding: "0 16px 16px 16px", borderTop: "0.5px solid rgba(148,163,184,0.12)" }}>
                        {r.error && (
                          <div style={{ fontSize: 13, color: "#f87171", padding: "10px 0 4px" }}>
                            ⚠ {r.error}
                          </div>
                        )}
                        {r.executive_summary && (
                          <div style={{ fontSize: 13.5, color: "#CBD5E1", lineHeight: 1.7, padding: "12px 0 4px" }}>
                            {r.executive_summary}
                          </div>
                        )}
                        {r.state_dept_advisory?.summary && (
                          <div style={{ fontSize: 12.5, color: "#94A3B8", lineHeight: 1.6, padding: "8px 0 4px" }}>
                            <strong>State Dept:</strong> {r.state_dept_advisory.summary}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

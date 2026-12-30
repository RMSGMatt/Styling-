/**
 * Act, track, confirm on the Today page (Dec 23, 2026).
 *
 * ActPanel: inside an opened decision row. One tab per action the row allows (broker request for quote, expedite,
 * reserve capacity, order now), each drafted by /api/today from the shortfall. The buyer copies it, opens it in a mail
 * app or downloads the lines; nothing is sent from FOR-C. "I sent it" records the action and the row moves to In
 * progress. InProgress and Closed list what was acted on; an action closes itself when the data shows the parts no
 * longer short (the engine does that on each load).
 */
import React, { useEffect, useState } from "react";
import { getApiBase } from "../../../config/apiBase";

const LIME = "#9FD63A";
const TEXT = "#E2E8F0";
const MUTED = "#94A3B8";
const DIM = "#7F8FA4";   // was #64748B (3.4:1); 4.9:1 or better on every Today background (Dec 23, 2026)
const RED = "#F59E8B";
const AMBER = "#F5C451";
const TEAL = "#2EC4A6";
const CARD = { background: "#111B21", border: "1px solid #1f3a2e", borderRadius: 14 };
const token = () => localStorage.getItem("token") || localStorage.getItem("access_token") || "";

const day = (iso) => {
  if (!iso) return "";
  // A timestamp (sent, submitted, closed) is shown as the viewer's own date, not the UTC one (Dec 24, 2026).
  if (String(iso).length > 10) { const t = new Date(iso); if (!Number.isNaN(t.getTime())) return t.toLocaleDateString("en-US", { month: "short", day: "numeric" }); }
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
};
const btn = (primary) => ({
  padding: "8px 13px", borderRadius: 9, fontWeight: 700, fontSize: 13, cursor: "pointer", whiteSpace: "nowrap",
  border: `1px solid ${primary ? LIME : "#2B3D45"}`, background: primary ? LIME : "transparent", color: primary ? "#0B1418" : TEXT,
});
const field = { font: "inherit", fontSize: 13.5, color: "#FFFFFF", background: "#0D181D", border: "1px solid #2B3D45", borderRadius: 9, padding: "8px 10px" };

async function call(method, body) {
  const r = await fetch(`${getApiBase()}/api/today/action`, {
    method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token()}` }, body: JSON.stringify(body),
  });
  const b = await r.json().catch(() => ({}));
  if (!r.ok || b.status !== "ok") throw new Error(b.error || "Could not save.");
  return b;
}

function Lines({ cols, rows }) {
  if (!rows?.length) return null;
  const th = { textAlign: "left", fontSize: 11, fontWeight: 600, letterSpacing: ".04em", textTransform: "uppercase", color: DIM, padding: "6px 8px", borderBottom: "1px solid #22323A" };
  const td = { padding: "7px 8px", borderBottom: "1px solid #18262C", fontSize: 13, color: TEXT };
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead><tr>{cols.map((c) => <th key={c} scope="col" style={th}>{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} style={td}>{v}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export function ActPanel({ g, onDone, onCancel }) {
  const drafts = g.drafts || {};
  // The best fix first, then the usual order (the API returns them in any order).
  const ORDER = ["spot", "expedite", "reserve", "order"];
  const keys = Object.keys(drafts).sort((a, b) => (a === g.best_fix?.key ? -1 : b === g.best_fix?.key ? 1 : ORDER.indexOf(a) - ORDER.indexOf(b)));
  const [key, setKey] = useState(keys[0]);
  const [bodies, setBodies] = useState({});
  const [owner, setOwner] = useState(g.assigned_to || "");   // a manager's assignment fills it in (Dec 24, 2026)
  const [expected, setExpected] = useState((g.runs_short || "").slice(0, 10));
  const [po, setPo] = useState("");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  if (!keys.length) return <div style={{ fontSize: 13, color: MUTED }}>No drafted action for this decision.</div>;
  const d = drafts[key] || {};
  const body = bodies[key] ?? d.body ?? "";
  const email = `${d.subject}\n\n${body}`;

  const copy = async () => {
    try { await navigator.clipboard.writeText(email); setMsg("Copied. Paste it into your email."); } catch { setMsg("Copy failed: select the text and copy it."); }
  };
  const mailto = `mailto:?subject=${encodeURIComponent(d.subject || "")}&body=${encodeURIComponent(body.slice(0, 1800))}`;
  const download = () => {
    const url = URL.createObjectURL(new Blob([d.csv || ""], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = `${g.id}-${key}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const sent = async () => {
    setBusy(true); setMsg("");
    try {
      await call("POST", { id: g.id, kind: g.kind, title: g.name ? `${g.name} shortage` : g.title, parts: g.parts, sig: g.sig,
                           option: key, owner, expected, po, note, target: d.target || null });
      onDone?.();
    } catch (e) { setMsg(e.message); }
    setBusy(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, marginBottom: 18, paddingBottom: 18, borderBottom: "1px solid #22323A" }}>
      <div role="tablist" aria-label="Action" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {keys.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={k === key} onClick={() => setKey(k)}
                  style={{ ...btn(false), fontWeight: k === key ? 700 : 500, borderColor: k === key ? LIME : "#2B3D45",
                           background: k === key ? "rgba(159,214,58,.12)" : "transparent", color: k === key ? "#C4EC7E" : MUTED }}>
            {drafts[k].title}{k === g.best_fix?.key ? " · best fix" : ""}
          </button>
        ))}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 18, alignItems: "flex-start" }}>
        <div role="tabpanel" style={{ flex: "3 1 420px", minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ fontSize: 13 }}><span style={{ color: MUTED }}>To:</span> {d.to}</div>
          {d.body ? <div style={{ fontSize: 13 }}><span style={{ color: MUTED }}>Subject:</span> <b style={{ color: "#FFFFFF" }}>{d.subject}</b></div> : null}
          {d.note ? (
            <div role="note" style={{ fontSize: 13, color: "#0B1418", background: AMBER, borderRadius: 9, padding: "8px 12px", fontWeight: 600 }}>{d.note}</div>
          ) : null}
          <Lines cols={d.columns} rows={d.lines} />
          {d.body ? (
            <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: MUTED }}>
              Email (edit before you send)
              <textarea value={body} onChange={(e) => setBodies({ ...bodies, [key]: e.target.value })} rows={9}
                        style={{ ...field, fontSize: 13, lineHeight: 1.5, resize: "vertical", whiteSpace: "pre-wrap" }} />
            </label>
          ) : null}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {d.body && !d.empty ? <button type="button" onClick={copy} style={btn(true)}>Copy email</button> : null}
            {d.body && !d.empty ? <a href={mailto} style={{ ...btn(false), textDecoration: "none" }}>Open in my mail app</a> : null}
            {d.lines?.length ? <button type="button" onClick={download} style={btn(!d.body)}>Download CSV</button> : null}
          </div>
          {msg ? <div style={{ fontSize: 12.5, color: msg.startsWith("Copied") ? LIME : RED }}>{msg}</div> : null}
          <div style={{ fontSize: 12, color: DIM }}>Nothing is sent from FOR-C. You send it from your own email or ERP.</div>
        </div>
        <div style={{ flex: "2 1 260px", minWidth: 0, display: "flex", flexDirection: "column", gap: 10, background: "#0D181D", border: "1px solid #1F2E35", borderRadius: 12, padding: 14 }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: "#FFFFFF" }}>Then track it</div>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: MUTED }}>Owner
            <input value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Who follows up" style={field} />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: MUTED }}>Expected arrival
            <input type="date" value={expected} onChange={(e) => setExpected(e.target.value)} style={field} />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: MUTED }}>PO number (optional)
            <input value={po} onChange={(e) => setPo(e.target.value)} placeholder="Once you have one" style={field} />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: MUTED }}>Note (optional)
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="e.g. quotes asked from two brokers" style={field} />
          </label>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button type="button" disabled={busy} onClick={sent} style={btn(true)}>I sent it · move to In progress</button>
            {onCancel ? <button type="button" onClick={onCancel} style={btn(false)}>Cancel</button> : null}
          </div>
          <div style={{ fontSize: 12, color: DIM }}>It closes by itself when your next upload shows these parts no longer short.</div>
        </div>
      </div>
    </div>
  );
}

const STATE = {
  waiting: ["Waiting", AMBER],
  overdue: ["Overdue", RED],
  po_seen: ["New PO seen, still short", TEAL],
  in_approval: ["In approval in your system", MUTED],
};

export function InProgress({ rows, onChanged, showOwner = false, onOpen = null, compact = false }) {
  // compact (Dec 30, 2026): with the side panel open the table drops Action taken and Owner so nothing is cut off.
  const owner = showOwner && !compact;
  const [moreFor, setMoreFor] = useState(null);   // the row whose other actions are open (Dec 28, 2026)
  const [poFor, setPoFor] = useState(null);
  const [poVal, setPoVal] = useState("");
  const [refFor, setRefFor] = useState(null);   // submitted for approval in the client's own system (Dec 24, 2026)
  const [refVal, setRefVal] = useState("");
  // A save shows until the list refreshes (about 10 seconds while Today rebuilds; Dec 24, 2026).
  const [saving, setSaving] = useState(null);
  useEffect(() => { setSaving(null); }, [rows]);
  const [msg, setMsg] = useState("");
  if (!rows?.length) return null;
  const act = async (body) => { setMsg(""); setSaving(body.id); try { await call("PUT", body); setPoFor(null); setRefFor(null); onChanged?.(); } catch (e) { setMsg(e.message); setSaving(null); } };
  const th = { textAlign: "left", fontSize: 11.5, fontWeight: 600, letterSpacing: ".04em", textTransform: "uppercase", color: MUTED, padding: "10px 12px", borderBottom: "1px solid #22323A", background: "#0F1C22" };
  const td = { padding: "12px", borderBottom: "1px solid #1B2A31", verticalAlign: "top", fontSize: 13.5, color: TEXT };
  const sub = { fontSize: 12, color: MUTED, marginTop: 3 };
  return (
    <section id="today-inprogress" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <h3 style={{ margin: 0, fontSize: 16, color: "#FFFFFF" }}>In progress</h3>
      <div style={{ ...CARD, overflowX: "auto" }}>
        <table style={{ width: "100%", minWidth: compact ? 0 : 700, borderCollapse: "separate", borderSpacing: 0 }}>
          <thead><tr>
            <th scope="col" style={{ ...th, width: showOwner ? "24%" : "27%" }}>Decision</th>
            {compact ? null : <th scope="col" style={{ ...th, width: owner ? "26%" : "29%" }}>Action taken</th>}
            {owner ? <th scope="col" style={{ ...th, width: "13%" }}>Owner</th> : null}
            <th scope="col" style={{ ...th, width: "12%" }} title="When the parts run short at today's stock and open POs: the fix has to land by then">Runs short</th>
            <th scope="col" style={{ ...th, width: showOwner ? "25%" : "32%" }}>Status and next step</th>
          </tr></thead>
          <tbody>
            {rows.map((a) => {
              const [label, color] = STATE[a.state] || STATE.waiting;
              return (
                <tr key={a.id}>
                  <th scope="row" style={{ ...td, textAlign: "left", fontWeight: 400 }}>
                    {/* Reopen the evidence after acting (Dec 30, 2026): the row carries the decision as it stands today. */}
                    {onOpen && a.decision ? (
                      <button type="button" onClick={() => onOpen(a.decision.id)} title="See how sure, options and who this protects"
                              style={{ background: "none", border: 0, padding: 0, font: "inherit", fontWeight: 700, color: "#FFFFFF", textAlign: "left", cursor: "pointer", textDecoration: "underline", textDecorationColor: "#3B5247", textUnderlineOffset: 3 }}>
                        {a.title}
                      </button>
                    ) : <div style={{ fontWeight: 700, color: "#FFFFFF" }}>{a.title}</div>}
                    <div style={sub}>Still short: {(a.still_short || []).join(", ")}</div>
                  </th>
                  {compact ? null : <td style={td}>
                    {a.option_title}<div style={sub}>Sent {day(a.sent_at)}{a.po ? ` · PO ${a.po}` : ""}{a.note ? ` · "${a.note}"` : ""}</div>
                  </td>}
                  {owner ? <td style={td}>{a.owner || <span style={{ color: DIM }}>not set</span>}</td> : null}
                  <td style={{ ...td, color: a.state === "overdue" ? RED : TEXT, fontWeight: a.state === "overdue" ? 600 : 400 }}>{(a.runs_short || a.expected) ? day(a.runs_short || a.expected) : <span style={{ color: DIM }}>not set</span>}</td>
                  <td style={td}>
                    <span style={{ display: "inline-block", fontSize: 12, fontWeight: 700, color: "#0B1418", background: color, borderRadius: 6, padding: "2px 8px" }}>{label}</span>
                    {saving === a.id ? <div style={{ ...sub, color: LIME }} role="status">Saving...</div> : null}
                    {a.approval ? (
                      <div style={sub}>Submitted {day(a.approval.at)}{a.approval.ref ? ` · ref ${a.approval.ref}` : ""}. Closes when the PO shows in your data.</div>
                    ) : null}
                    {a.worse ? <div style={{ ...sub, color: RED }}>Worse since you acted: more parts or a higher stage</div> : null}
                    {refFor === a.id ? (
                      <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                        <input value={refVal} onChange={(e) => setRefVal(e.target.value)} maxLength={80} placeholder="Request or PR number (optional)" aria-label="Reference in your system" style={{ ...field, width: 210 }} />
                        <button type="button" onClick={() => act({ id: a.id, status: "submitted", ref: refVal })} style={btn(true)}>Save</button>
                        <button type="button" onClick={() => setRefFor(null)} style={btn(false)}>Cancel</button>
                      </div>
                    ) : poFor === a.id ? (
                      <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                        <input value={poVal} onChange={(e) => setPoVal(e.target.value)} placeholder="PO number" aria-label="PO number" style={{ ...field, width: 130 }} />
                        <button type="button" onClick={() => act({ id: a.id, po: poVal })} style={btn(true)}>Save</button>
                        <button type="button" onClick={() => setPoFor(null)} style={btn(false)}>Cancel</button>
                      </div>
                    ) : (
                      <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
                        {/* One next step per row (Dec 28, 2026): log the PO when the quote comes back; once a PO is logged, mark it done.
                            The other actions sit under More. */}
                        {a.po ? (
                          <button type="button" onClick={() => act({ id: a.id, status: "closed" })} style={btn(true)} title="The order is placed; close it">Done</button>
                        ) : (
                          <button type="button" onClick={() => { setPoFor(a.id); setPoVal(""); }} style={btn(true)} title="When the supplier confirms, enter the PO number">Log PO</button>
                        )}
                        <button type="button" onClick={() => setMoreFor(moreFor === a.id ? null : a.id)} aria-expanded={moreFor === a.id}
                                style={{ all: "unset", cursor: "pointer", fontSize: 12.5, color: LIME, padding: "6px 4px" }}>{moreFor === a.id ? "Less" : "More"}</button>
                      </div>
                    )}
                    {refFor !== a.id && poFor !== a.id && moreFor === a.id ? (
                      <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                        {a.po ? <button type="button" onClick={() => { setPoFor(a.id); setPoVal(a.po || ""); }} style={btn(false)}>Edit PO</button> : null}
                        {a.approval ? (
                          <button type="button" onClick={() => act({ id: a.id, status: "unsubmitted" })} style={btn(false)} title="It is no longer waiting for approval">Not in approval</button>
                        ) : (
                          <button type="button" onClick={() => { setRefFor(a.id); setRefVal(""); }} style={btn(false)} title="Sent for approval in your own purchasing system. It will not show as overdue while it waits there.">Submitted for approval</button>
                        )}
                        {!a.po ? <button type="button" onClick={() => act({ id: a.id, status: "closed" })} style={btn(false)} title="Close it yourself">Done</button> : null}
                        <button type="button" onClick={() => act({ id: a.id, status: "cancelled" })} style={btn(false)} title="Back to Decide now to pick another option">Try another option</button>
                      </div>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {msg ? <div style={{ fontSize: 12.5, color: RED }}>{msg}</div> : null}
    </section>
  );
}

export function Closed({ rows }) {
  if (!rows?.length) return null;
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <h3 style={{ margin: 0, fontSize: 16, color: "#FFFFFF" }}>Closed this week</h3>
      <div style={{ ...CARD, padding: "4px 16px" }}>
        {rows.map((a) => (
          <div key={a.id} style={{ padding: "10px 0", borderBottom: "1px solid #1B2A31" }}>
            <b style={{ color: "#FFFFFF" }}>{a.title}</b>
            <span style={{ marginLeft: 8, fontSize: 11.5, fontWeight: 700, color: "#0B1418", background: a.closed_by === "data" ? LIME : MUTED, borderRadius: 6, padding: "2px 7px" }}>
              {a.closed_by === "data" ? "Confirmed by your data" : "Done"}
            </span>
            <div style={{ fontSize: 12.5, color: MUTED, marginTop: 3 }}>
              {a.option_title} · sent {day(a.sent_at)} · closed {day(a.closed_at)}{a.closed_reason ? ` · ${a.closed_reason}` : ""}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * Team lens on Today (Dec 24, 2026): the manager's view of one account. Customers and products at risk, what needs
 * attention first, and actions by owner, all from GET /api/today/team (built from the Today result already computed).
 * Behind its own per-account switch; with it off, Today shows no Decisions/Team toggle and nothing here renders.
 *
 * FOR-C accounts have no team model: the team is the people sharing an account, and an owner is the name given when an
 * action was sent. Where FOR-C opens is a per-browser choice, since one sign-in can serve several people.
 */
import React, { useEffect, useState } from "react";
import { getApiBase } from "../../../config/apiBase";
import { printWeekly } from "./weeklyPrint";

const LIME = "#9FD63A";
const TEXT = "#E2E8F0";
const MUTED = "#94A3B8";
const DIM = "#7F8FA4";
const RED = "#F59E8B";
const AMBER = "#F5C451";
const CARD = { background: "#111B21", border: "1px solid #1f3a2e", borderRadius: 14 };
const th = { textAlign: "left", fontSize: 11.5, fontWeight: 600, letterSpacing: ".04em", textTransform: "uppercase", color: MUTED, padding: "10px 12px", borderBottom: "1px solid #22323A", background: "#0F1C22" };
const td = { padding: "11px 12px", borderBottom: "1px solid #1B2A31", verticalAlign: "top", fontSize: 13.5, color: TEXT };
const token = () => localStorage.getItem("token") || localStorage.getItem("access_token") || "";
const money = (v) => (v == null ? "n/a" : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${Math.round(v / 1e3)}K` : `$${Math.round(v)}`);
const day = (iso) => {
  if (!iso) return "";
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
};

export const LANDING_KEY = "forc_landing";
export function readLanding() {
  try { return localStorage.getItem(LANDING_KEY) || ""; } catch { return ""; }
}
const LANDINGS = [["today", "Today: decisions"], ["team", "Today: team"], ["risk", "Risk Intelligence"], ["dashboard", "Network health"]];

function Tile({ label, value, sub, color = "#FFFFFF", border = "#1f3a2e" }) {
  return (
    <div style={{ ...CARD, border: `1px solid ${border}`, padding: "14px 16px", minWidth: 0 }}>
      <div style={{ fontSize: 12.5, color: MUTED }}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 700, color }}>{value}</div>
      {sub ? <div style={{ fontSize: 12.5, color: DIM }}>{sub}</div> : null}
    </div>
  );
}

function AssignCell({ x, onSaved, names = [] }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(x.owner || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async (to) => {
    setBusy(true); setErr("");
    try {
      const r = await fetch(`${getApiBase()}/api/today/assign`, { method: "PUT", headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
                                                                 body: JSON.stringify({ id: x.id, to }) });
      const b = await r.json();
      if (b.status !== "ok") { setErr(b.error || "Could not save."); return; }
      setEditing(false);
      onSaved?.();
    } catch { setErr("Could not save. Try again."); } finally { setBusy(false); }
  };
  if (!editing) {
    return (
      <span>
        {x.owner ? <span style={{ color: TEXT }}>{x.owner}</span> : <span style={{ color: DIM }}>Not assigned</span>}{" "}
        <button type="button" onClick={() => { setName(x.owner || ""); setEditing(true); }}
                style={{ all: "unset", cursor: "pointer", color: LIME, fontWeight: 700, textDecoration: "underline", marginLeft: 6 }}>
          {x.owner ? "Change" : "Assign"}
        </button>
      </span>
    );
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) save(name.trim()); else setErr("Enter a name first"); }}
          style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
      {/* Names already used on this account, so one person is not split into "Dana" and "Dana R." (Dec 24, 2026). */}
      <datalist id={`assign-names-${x.id}`}>{names.map((n) => <option key={n} value={n} />)}</datalist>
      <input autoFocus value={name} onChange={(e) => { setName(e.target.value); setErr(""); }} placeholder="Name" aria-label={`Assign ${x.title} to`}
             list={`assign-names-${x.id}`}
             aria-describedby={`assign-err-${x.id}`} maxLength={80}
             style={{ background: "#0B1418", color: TEXT, border: "1px solid #2B3D45", borderRadius: 8, padding: "5px 8px", fontSize: 13, width: 130 }} />
      <button type="submit" disabled={busy} style={{ padding: "5px 10px", borderRadius: 8, background: LIME, color: "#0B1418", fontWeight: 700, border: "none", cursor: "pointer", fontSize: 12.5 }}>Save</button>
      {x.owner ? <button type="button" disabled={busy} onClick={() => save("")} style={{ all: "unset", cursor: "pointer", color: MUTED, fontSize: 12.5 }}>Remove</button> : null}
      <button type="button" onClick={() => setEditing(false)} style={{ all: "unset", cursor: "pointer", color: MUTED, fontSize: 12.5 }}>Cancel</button>
      <span id={`assign-err-${x.id}`} aria-live="polite" style={{ fontSize: 12, color: RED, width: "100%" }}>{err}</span>
    </form>
  );
}

export default function TeamView({ onOpenDecision, onShowInProgress, tick, onChanged }) {
  const [own, setOwn] = useState(0);              // refetch after an assignment
  const [res, setRes] = useState(null);
  const [err, setErr] = useState("");
  const [landing, setLanding] = useState(readLanding() || "today");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true, again = null;
    fetch(`${getApiBase()}/api/today/team`, { headers: { Authorization: `Bearer ${token()}` } }).then((r) => r.json())
      .then((b) => { if (live) { setRes(b); setErr(""); } })
      .catch(() => {
        if (!live) return;
        setErr("Could not load the team view. The server may be restarting.");
        // One automatic retry a few seconds later (Dec 25, 2026): a deploy restarts the server for about a minute.
        if (retry === 0) again = setTimeout(() => setRetry(1), 5000);
      });
    return () => { live = false; if (again) clearTimeout(again); };
  }, [tick, own, retry]);
  const saveLanding = (v) => { setLanding(v); try { localStorage.setItem(LANDING_KEY, v); } catch { /* storage unavailable */ } };

  if (err) return (
    <div style={{ ...CARD, padding: 16, color: RED, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
      {err}
      <button type="button" onClick={() => { setErr(""); setRes(null); setRetry((n) => n + 1); }}
              style={{ padding: "5px 12px", borderRadius: 8, background: "transparent", color: LIME, border: `1px solid ${LIME}`, cursor: "pointer", fontWeight: 700, fontSize: 12.5 }}>
        Retry
      </button>
    </div>
  );
  if (!res) return <div style={{ ...CARD, padding: 16, color: MUTED }}>Building the team view…</div>;
  if (res.status !== "ok") return <div style={{ ...CARD, padding: 16, color: MUTED }}>{res.message || "The team view is not available yet."}</div>;
  const t = res.tiles || {};
  const first = [...(res.customers || [])].sort((a, b) => String(a.first_due).localeCompare(String(b.first_due)))[0];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* The week on one page, for the manager to send on (Dec 25, 2026): it was only in the Activity tab. */}
      <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ fontSize: 12.5, color: DIM }}>Actions, what got worse, and what comes up next week, on one page.</span>
        <button type="button" title="Opens print; choose Save as PDF to send it on."
                onClick={() => printWeekly(() => fetch(`${getApiBase()}/api/today/weekly`, { headers: { Authorization: `Bearer ${token()}` } }).then((r) => r.json()))}
                style={{ padding: "7px 14px", borderRadius: 8, background: "transparent", color: LIME, border: `1px solid ${LIME}`, cursor: "pointer", fontSize: 13, fontWeight: 700 }}>
          Weekly status
        </button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12 }}>
        <Tile label="Orders already placed, at risk" value={money(t.open_orders_at_risk)} sub={`${t.customers || 0} customers · ${t.products || 0} products · due after run-out`} />
        {/* The page header already shows the likely revenue at risk; here, when the first customer is hit (Dec 24, 2026). */}
        <Tile label="First customer hit" value={first ? day(first.first_due) : "None"} color={first ? RED : "#FFFFFF"}
              sub={first ? `${first.customer} · ${first.products.join(", ")}` : `no open orders in the next ${res.window_days || 120} days`} />
        <Tile label="Overdue actions" value={t.overdue || 0} color={t.overdue ? RED : "#FFFFFF"} border={t.overdue ? "#5A2E2A" : "#1f3a2e"} sub="past their expected date" />
        <Tile label="Decisions not started" value={t.not_started || 0} color={t.not_started ? AMBER : "#FFFFFF"} sub={`${t.in_progress || 0} in progress · ${t.closed_week || 0} closed this week`} />
      </div>

      <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 17, color: "#FFFFFF" }}>Customers and products at risk</h2>
        <div style={{ ...CARD, overflowX: "auto" }}>
          {!res.customers.length ? (
            <div style={{ padding: 14, fontSize: 13.5, color: MUTED }}>No open customer orders fall due after a short part runs out in the next {res.window_days || 120} days.</div>
          ) : (
            <table style={{ width: "100%", minWidth: 560, borderCollapse: "separate", borderSpacing: 0 }}>
              <thead><tr><th scope="col" style={th}>Customer</th><th scope="col" style={th}>Products · plants</th><th scope="col" style={th}>First order due</th><th scope="col" style={th}>Open value</th><th scope="col" style={th}>Caused by</th></tr></thead>
              <tbody>
                {res.customers.map((c) => (
                  <tr key={c.customer}>
                    <th scope="row" style={{ ...td, textAlign: "left", color: "#fff" }}>{c.customer}</th>
                    <td style={td}>{c.products.join(", ")}<div style={{ fontSize: 12, color: DIM }}>{c.plants.join(", ")}</div></td>
                    <td style={{ ...td, color: RED, whiteSpace: "nowrap" }}>{day(c.first_due)}</td>
                    <td style={td}>{money(c.value)}<div style={{ fontSize: 12, color: DIM }}>{c.orders} order{c.orders === 1 ? "" : "s"}</div></td>
                    <td style={td}>{c.parts.slice(0, 3).join(", ")}{c.parts.length > 3 ? <span style={{ color: DIM }}> and {c.parts.length - 3} more</span> : null}
                      <div style={{ fontSize: 12, color: DIM }}>earliest to run out first</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div style={{ fontSize: 12.5, color: DIM }}>Open orders due after the parts they need run out, each order counted once at its own price.</div>
      </section>

      <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 17, color: "#FFFFFF" }}>Needs attention first</h2>
        <div style={{ ...CARD, overflowX: "auto" }}>
          {!res.first.length ? <div style={{ padding: 14, fontSize: 13.5, color: MUTED }}>Nothing overdue and nothing waiting to be started.</div> : (
            <table style={{ width: "100%", minWidth: 560, borderCollapse: "separate", borderSpacing: 0 }}>
              <thead><tr><th scope="col" style={th}>Decision</th><th scope="col" style={th}>State</th><th scope="col" style={th}>Owner</th><th scope="col" style={th}>At risk</th><th scope="col" style={th}><span className="sr-only">Open</span></th></tr></thead>
              <tbody>
                {res.first.map((x) => (
                  <tr key={`${x.kind}-${x.id}`}>
                    <th scope="row" style={{ ...td, textAlign: "left", color: "#fff" }}>{x.title}<div style={{ fontSize: 12, color: DIM, fontWeight: 400 }}>{(x.parts || []).join(", ")}</div></th>
                    <td style={{ ...td, color: x.kind === "overdue" ? RED : AMBER }}>
                      {x.kind === "overdue" ? `${x.option || "Action"} overdue since ${day(x.expected)}` : `Not started${x.passed ? ", order-by passed" : x.order_by ? `, order by ${day(x.order_by)}` : ""}`}
                    </td>
                    <td style={td}>{x.kind === "not_started"
                      ? <AssignCell x={x} names={(res.owners || []).map((o) => o.owner).filter((n) => n && n !== "No owner given")}
                                    onSaved={() => { setOwn((n) => n + 1); onChanged?.(); }} />
                      : x.owner || <span style={{ color: AMBER }}>No owner given</span>}</td>
                    <td style={td}>{x.likely != null ? `${money(x.likely)} likely` : x.revenue_at_risk != null ? money(x.revenue_at_risk) : <span style={{ color: DIM }}>not estimated</span>}</td>
                    <td style={td}>
                      <button type="button" onClick={() => (x.kind === "overdue" ? onShowInProgress?.() : onOpenDecision?.(x.id))}
                              style={{ all: "unset", cursor: "pointer", color: LIME, fontWeight: 700, textDecoration: "underline" }}>
                        {x.kind === "overdue" ? "See it" : "Open"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 17, color: "#FFFFFF" }}>By owner</h2>
        <div style={{ ...CARD, overflowX: "auto" }}>
          {!res.owners.length ? <div style={{ padding: 14, fontSize: 13.5, color: MUTED }}>Nobody has a decision yet. Assign one above, or owners appear once an action is sent with a name.</div> : (
            <table style={{ width: "100%", minWidth: 560, borderCollapse: "separate", borderSpacing: 0 }}>
              <thead><tr><th scope="col" style={th}>Owner</th><th scope="col" style={th}>Assigned</th><th scope="col" style={th}>In progress</th><th scope="col" style={th}>Overdue</th><th scope="col" style={th}>Decisions and actions</th></tr></thead>
              <tbody>
                {res.owners.map((o) => (
                  <tr key={o.owner}>
                    <th scope="row" style={{ ...td, textAlign: "left", color: "#fff" }}>{o.owner}</th>
                    <td style={td}>{o.assigned || 0}</td>
                    <td style={td}>{o.open}</td>
                    <td style={{ ...td, color: o.overdue ? RED : TEXT }}>{o.overdue}</td>
                    <td style={td}>{o.actions.map((a) => (a.state === "assigned" ? `${a.title} (assigned, not started)` : `${a.title} (${a.option || "action"}${a.state === "overdue" ? ", overdue" : ""})`)).join(" · ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div style={{ fontSize: 12.5, color: DIM }}>Owners are the names assigned here or given when each action was sent.</div>
      </section>

      <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13, color: MUTED }}>
        <label htmlFor="forc-landing">Open FOR-C on</label>
        <select id="forc-landing" value={landing} onChange={(e) => saveLanding(e.target.value)}
                style={{ background: "#0B1418", color: TEXT, border: "1px solid #2B3D45", borderRadius: 8, padding: "6px 8px", fontSize: 13 }}>
          {LANDINGS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
        <span style={{ color: DIM }}>in this browser</span>
      </div>
    </div>
  );
}

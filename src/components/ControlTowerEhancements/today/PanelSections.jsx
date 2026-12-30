/**
 * Sections of the Today side panel (Dec 24, 2026), each fed by an engine that already exists:
 *   WhoItHits      GET /api/today/hits (open customer orders due after the parts run out, through the bill of materials)
 *   LiveQuotes     GET /api/network-parts/quotes (distributor quotes against cover; shown only when lookups are on)
 *   NearSuppliers  the live incidents already on the Today page, kept to the ones near this decision's sites
 * Read-only. Shown only in the side panel, which is behind the account's panel switch.
 */
import React, { useEffect, useState } from "react";
import { getApiBase } from "../../../config/apiBase";

const LIME = "#9FD63A";
const TEXT = "#E2E8F0";
const MUTED = "#94A3B8";
const DIM = "#7F8FA4";
const RED = "#F59E8B";
const BOX = { background: "#111B21", border: "1px solid #22323A", borderRadius: 12, padding: "12px 14px", minWidth: 0, overflowWrap: "anywhere" };
const LAB = { fontSize: 11.5, letterSpacing: ".04em", textTransform: "uppercase", color: MUTED, fontWeight: 600, marginBottom: 8 };
const th = { textAlign: "left", fontSize: 11, letterSpacing: ".04em", textTransform: "uppercase", color: MUTED, fontWeight: 600, padding: "6px 8px", borderBottom: "1px solid #22323A" };
const td = { padding: "8px", borderBottom: "1px solid #1B2A31", fontSize: 13, color: TEXT, verticalAlign: "top" };
const token = () => localStorage.getItem("token") || localStorage.getItem("access_token") || "";
const money = (v) => (v == null ? "n/a" : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${Math.round(v / 1e3)}K` : `$${Math.round(v)}`);
const day = (iso) => {
  if (!iso) return "";
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
};

function useGet(url) {
  const [res, setRes] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!url) return undefined;
    let live = true;
    setRes(null); setErr("");
    fetch(url, { headers: { Authorization: `Bearer ${token()}` } }).then((r) => r.json())
      .then((b) => { if (live) setRes(b); })
      .catch(() => { if (live) setErr("Could not load this section. Try again in a minute."); });
    return () => { live = false; };
  }, [url]);
  return [res, err];
}

export function WhoItHits({ g }) {
  const parts = (g.parts || []).join(",");
  const [res, err] = useGet(parts ? `${getApiBase()}/api/today/hits?parts=${encodeURIComponent(parts)}` : null);
  return (
    <section style={BOX} aria-label="Who this protects">
      <div style={LAB}>Who this protects</div>
      {err ? <div style={{ fontSize: 13, color: RED }}>{err}</div>
        : !res ? <div style={{ fontSize: 13, color: MUTED }}>Checking your open customer orders…</div>
        : res.status !== "ok" ? <div style={{ fontSize: 13, color: MUTED }}>Load customer orders to see who this protects.</div>
        : !res.customers.length ? (
          <div style={{ fontSize: 13, color: MUTED }}>
            No open customer orders fall due after these parts run out (next {res.window_days} days). The revenue at risk on the row comes from usage, not from orders already placed.
          </div>
        ) : (
          <>
            <div style={{ fontSize: 13.5, color: TEXT, marginBottom: 8 }}>
              <b style={{ color: "#fff" }}>{money(res.value)}</b> of open orders for {res.customers.length} customer{res.customers.length === 1 ? "" : "s"}
              {" "}({res.customers.slice(0, 4).map((c) => c.customer).join(", ")}{res.customers.length > 4 ? ` and ${res.customers.length - 4} more` : ""}) fall due after the parts run out
              {res.products.length ? <>, on {res.products.join(", ")}</> : null}.
            </div>
            {/* 4. Why this differs from the row's figure (Dec 24, 2026). */}
            {(g.likely?.revenue_at_risk ?? g.revenue_at_risk) != null ? (
              <div style={{ fontSize: 12.5, color: DIM, marginBottom: 8 }}>
                These are orders already placed. Counting demand customers have not ordered yet, from usage over the shortage, the likely revenue at risk is {money(g.likely?.revenue_at_risk ?? g.revenue_at_risk)}.
              </div>
            ) : null}
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th scope="col" style={th}>Customer</th><th scope="col" style={th}>Products · plants</th><th scope="col" style={th}>First order due</th><th scope="col" style={th}>Open value</th></tr></thead>
                <tbody>
                  {res.customers.map((c) => (
                    <tr key={c.customer}>
                      <th scope="row" style={{ ...td, fontWeight: 700, color: "#fff", textAlign: "left" }}>{c.customer}</th>
                      <td style={td}>{c.products.join(", ")}<div style={{ fontSize: 12, color: DIM }}>{c.plants.join(", ")}</div></td>
                      <td style={{ ...td, color: RED, whiteSpace: "nowrap" }}>{day(c.first_due)}</td>
                      <td style={td}>{money(c.value)}<div style={{ fontSize: 12, color: DIM }}>{c.orders} order{c.orders === 1 ? "" : "s"}</div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ fontSize: 12, color: DIM, marginTop: 6 }}>Open orders only, each counted once, at their own prices: an upper bound on what this decision protects.</div>
          </>
        )}
    </section>
  );
}

const VERDICT = { gap: ["Runs out before a re-order lands", RED], covered: ["Cover outlasts a re-order", LIME], unmapped: ["No part number", MUTED] };

// Two questions, both shown with dates (Dec 30, 2026). The decision row asks what breaks during the lead-time stretch;
// the quotes ask whether a fresh order placed today, at the full quoted lead time, lands before cover runs out. A part
// can pass the first and fail the second: it is then named as "also order now", never left as a bare red word.
export function LiveQuotes({ g, brokerDays = 14 }) {
  // Two routes (Dec 30, 2026): a factory order waits the full quoted lead time; stock that exists ships in days.
  const parts = (g.parts || []).join(",");
  const [res] = useGet(parts ? `${getApiBase()}/api/network-parts/quotes?skus=${encodeURIComponent(parts)}` : null);
  // Shown only when distributor lookups are on and answered: no empty box when they are not.
  if (!res || res.status !== "ok" || !(res.parts || []).length) return null;
  const shortInRow = new Set((((g.drill || {}).plants) || []).filter((p) => p.runs_short || p.short_days > 0 || p.days_down > 0).map((p) => String(p.sku).toUpperCase()));
  const alsoOrder = res.parts.filter((p) => p.status === "gap" && !shortInRow.has(String(p.sku).toUpperCase()));
  return (
    <section style={BOX} aria-label="Live distributor quotes">
      <div style={LAB}>Today's distributor quotes</div>
      {alsoOrder.length ? (
        <div style={{ margin: "4px 0 10px", padding: "10px 12px", borderRadius: 10, border: "1px solid #3B5247", background: "rgba(159,214,58,0.06)", fontSize: 13, color: TEXT, lineHeight: 1.5 }}>
          <b style={{ color: LIME }}>Also order now:</b>{" "}
          {alsoOrder.map((p, i) => (
            <span key={p.sku}>
              {i ? " " : ""}<b style={{ color: "#fff" }}>{p.sku}</b> is not short in this decision's stretch, but a factory order placed today at {p.lead_weeks} weeks lands {day(p.reorder_arrives)}, after cover runs out
              {p.cover_runs_out && p.reorder_arrives ? `, a ${Math.max(0, Math.round((new Date(p.reorder_arrives) - new Date(p.cover_runs_out)) / 864e5))}-day gap` : ""}.
              {p.spot_covers_gap ? ` Distributors hold ${Math.round(p.stock).toLocaleString()}: buy ${Math.round(p.gap_units || p.spot_qty || 0).toLocaleString()} now${p.spot_cost ? `, about ${money(p.spot_cost)} at list` : " at list price"}.` : " Place the order today."}
            </span>
          ))}
        </div>
      ) : null}
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr><th scope="col" style={th}>Part</th><th scope="col" style={th}>Quoted lead time</th><th scope="col" style={{ ...th, whiteSpace: "nowrap" }} title="Units in stock at the connected distributors today">In stock</th><th scope="col" style={th}>If you order today</th></tr></thead>
          <tbody>
            {res.parts.map((p) => {
              const [word, col] = VERDICT[p.status] || ["Not checked", MUTED];
              const inRow = shortInRow.has(String(p.sku).toUpperCase());
              return (
                <tr key={p.sku}>
                  <th scope="row" style={{ ...td, textAlign: "left", fontWeight: 700, color: "#fff", whiteSpace: "nowrap" }}>{p.sku}<div style={{ fontSize: 12, color: DIM, fontWeight: 400, overflowWrap: "anywhere", whiteSpace: "normal", maxWidth: 120 }}>{p.mpn || ""}</div></th>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>{p.lead_weeks != null ? `${p.lead_weeks} wks` : "n/a"}</td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>{p.stock != null ? Math.round(p.stock).toLocaleString() : "n/a"}</td>
                  <td style={{ ...td, color: col }}>
                    {p.status === "gap" ? (inRow ? "Factory order lands too late: short in this decision too" : "Factory order lands too late: order now") : p.status === "covered" ? "Factory order lands in time" : word}
                    {(p.status === "gap" || p.status === "covered") && p.reorder_arrives ? (
                      <div style={{ color: DIM, fontSize: 12.5, marginTop: 3 }}>
                        {p.timed ? "Stock and open POs last to" : "Stock lasts to"} {day(p.cover_runs_out)} · factory lead time {p.lead_weeks} weeks: lands {day(p.reorder_arrives)}{p.status === "gap" ? `, a ${Math.max(0, Math.round((new Date(p.reorder_arrives) - new Date(p.cover_runs_out)) / 864e5))}-day gap` : ""}{p.open_qty ? ` · ${Math.round(p.open_qty).toLocaleString()} on open POs${p.timed ? ", counted on their promised dates" : ""}` : ""}
                      </div>
                    ) : null}
                    {p.status === "gap" ? (
                      <div style={{ color: "#E2E8F0", fontSize: 12.5, marginTop: 3 }}>
                        Stock buy: about {brokerDays} days, {p.stock > 0 ? (p.spot_covers_gap ? `distributors hold ${Math.round(p.stock).toLocaleString()}` : `distributors hold ${Math.round(p.stock).toLocaleString()}, the rest from independent brokers`) : "from independent brokers (distributors show 0)"}.
                      </div>
                    ) : null}
                    {p.status === "gap" && p.spot_covers_gap ? (
                      <div style={{ color: LIME, fontSize: 12.5, marginTop: 3 }}>
                        Distributor stock covers it: buy {Math.round(p.gap_units || p.spot_qty || 0).toLocaleString()} now{p.spot_cost ? `, about ${money(p.spot_cost)} at list` : " at list price"}.
                      </div>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function NearSuppliers({ g, incidents }) {
  const sites = new Set([...(g.suppliers || []), ...(((g.drill || {}).plants) || []).map((p) => p.facility)]);
  const items = [...((incidents || {}).touches_you || []), ...((incidents || {}).near_suppliers || [])]
    .filter((x) => x.near && sites.has(x.near));
  if (!items.length) return null;
  return (
    <section style={BOX} aria-label="Live events near this decision's sites">
      <div style={LAB}>Live events near these sites</div>
      <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6 }}>
        {items.slice(0, 6).map((x, i) => (
          <li key={i} style={{ fontSize: 13, color: TEXT }}>
            <b style={{ color: "#fff" }}>{x.name}</b> <span style={{ color: DIM }}>near {x.near}{x.start ? ` · ${day(x.start)}` : ""}{x.source ? ` · ${x.source}` : ""}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}


// What the row's numbers rest on (Dec 24, 2026), from te.confidence on the server.
const SURE = { high: ["High confidence", LIME, "Measured lead times, confirmed by several signal types."],
               medium: ["Medium confidence", "#F5C451", "Partly measured, or confirmed by one signal type: check the quote before a large buy."],
               low: ["Low confidence", RED, "The dates rest on an assumed lead time. Get a quote to firm them up."] };
export function HowSure({ g, onChanged }) {
  const c = g.confidence;
  const [mpn, setMpn] = useState({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  if (!c || !SURE[c.level]) return null;
  const [word, col, generic] = SURE[c.level];
  const what = c.why || generic;   // the server's own reason when it differs from the generic text (Dec 30, 2026)
  // Parts with no manufacturer part number get no live quote (Dec 24, 2026): set one here, same as in Signals.
  const save = async () => {
    const mapping = Object.fromEntries(Object.entries(mpn).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
    if (!Object.keys(mapping).length) return;
    setBusy(true); setMsg("");
    try {
      const r = await fetch(`${getApiBase()}/api/network-parts/mpn`, { method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token()}` }, body: JSON.stringify({ mapping }) });
      const j = await r.json();
      if (!r.ok || j.status !== "ok") throw new Error((j.errors || [])[0] || "Not saved");
      setMpn({}); onChanged?.();
    } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };
  return (
    <section style={BOX} aria-label="How sure these numbers are">
      <div style={LAB}>How sure</div>
      <div style={{ fontSize: 13.5, color: TEXT }}><b style={{ color: col }}>{word}.</b> {what}</div>
      <div style={{ fontSize: 12.5, color: DIM, marginTop: 4 }}>
        Rests on: {[...(c.reasons || []), c.stock_date ? `stock as of ${day(c.stock_date)}` : null].filter(Boolean).join(" · ")}
      </div>
      {(c.unmapped || []).length ? (
        <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid #22323A" }}>
          <div style={{ fontSize: 13, color: TEXT }}>
            No part number mapped for <b>{c.unmapped.join(", ")}</b>, so there is no live quote{c.quotes_on ? "." : " (live quotes are not switched on for this account)."}
            {c.quotes_on ? " Set the manufacturer part number to firm up the dates." : ""}
          </div>
          {c.quotes_on ? (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8, alignItems: "center" }}>
              {c.unmapped.slice(0, 4).map((sku) => (
                <input key={sku} value={mpn[sku] || ""} onChange={(e) => setMpn({ ...mpn, [sku]: e.target.value })} maxLength={60}
                       placeholder={`Part number for ${sku}`} aria-label={`Manufacturer part number for ${sku}`}
                       style={{ background: "#0B1418", border: "1px solid #2B3D45", borderRadius: 8, color: TEXT, padding: "6px 9px", fontSize: 12.5, width: 200 }} />
              ))}
              <button type="button" disabled={busy} onClick={save}
                      style={{ fontSize: 12.5, fontWeight: 700, padding: "6px 12px", borderRadius: 8, cursor: "pointer", background: "#9FD63A", color: "#0B1418", border: "none" }}>
                Set part number
              </button>
              {msg ? <span style={{ fontSize: 12, color: "#F59E8B" }}>{msg}</span> : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

// Act now or wait (Dec 24, 2026): a quick estimate from the row's own numbers; the full replay is in Simulate.
export function ActOrWait({ g, onCheck }) {
  const w = g.wait;
  if (!w) return null;
  return (
    <section style={BOX} aria-label="Act now or wait">
      <div style={LAB}>Act now or wait</div>
      <div style={{ fontSize: 13.5, color: TEXT }}>
        {w.mode === "switch"
          ? <>Waiting a week loses {(w.best_title || "the best fix").toLowerCase()}, but {(w.alt_title || "another option").toLowerCase()} still closes the gap until <b>{day(w.alt_last_date)}</b>, for about <b style={{ color: "#F59E8B" }}>{money(w.per_week)}</b> more.</>
          : w.free_until
          ? <>You can wait until <b>{day(w.free_until)}</b> at no extra cost. After that, each week adds about <b style={{ color: "#F59E8B" }}>{money(w.per_week)}</b>.</>
          : <>Each week you wait adds about <b style={{ color: "#F59E8B" }}>{money(w.per_week)}</b> at risk.</>}
      </div>
      <div style={{ fontSize: 12.5, color: DIM, marginTop: 4 }}>
        {w.mode === "switch"
          ? "From the options below: the cheapest option that still works a week from now, less the best fix."
          : `Estimate: a week later keeps ${w.sites} plant${w.sites === 1 ? "" : "s"} down about a week longer, at the ${w.basis === "likely" ? "likely" : "upper-bound"} money at risk per plant-day.`}
        {onCheck ? (
          <> <button type="button" onClick={onCheck} style={{ all: "unset", cursor: "pointer", color: "#9FD63A", fontWeight: 700, textDecoration: "underline" }}>Check precisely</button> runs the cost-of-waiting replay in Simulate.</>
        ) : null}
      </div>
    </section>
  );
}


// A part that keeps running short (Dec 24, 2026): a one-off buy will not fix it.
export function KeepsComingBack({ g }) {
  const r = g.recurring;
  if (!r) return null;
  return (
    <section style={{ ...BOX, borderColor: "#5A4A1E" }} aria-label="Keeps coming back">
      <div style={LAB}>Keeps coming back</div>
      <div style={{ fontSize: 13.5, color: TEXT }}>
        <b style={{ color: "#F5C451" }}>{r.parts.join(", ")}</b> has run short in {r.episodes} separate episodes since {day(r.since)}.
        A one-off buy will not fix it: consider a second source or a larger buffer.
      </div>
    </section>
  );
}

import React, { useEffect, useMemo, useRef, useState } from "react";
import BriefCostSettings from "./ControlTowerEhancements/briefs/BriefCostSettings";

// Cost of waiting: replays the current run with a one-time stock buy placed on
// different dates (real simulator, server side) and charts what each week of delay costs.

const RUN_ID_RE = /(\d{8}_\d{6}_[0-9a-f]{6,})/;

export function findRunId(outputUrls, simulationHistory) {
  const urls = Object.values(outputUrls || {});
  for (const u of urls) {
    const m = typeof u === "string" ? u.match(RUN_ID_RE) : null;
    if (m) return m[1];
  }
  const h = simulationHistory?.[0];
  const id = h?.run_id || h?.id || "";
  return RUN_ID_RE.test(id) ? id : null;
}

function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
function fmtDateLong(iso) {
  if (!iso) return "";
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
const fmtInt = (n) => Math.round(Number(n) || 0).toLocaleString("en-US");

const METRICS = {
  days_short: { label: "Days short", unit: "days" },
  peak_backlog: { label: "Peak backlog", unit: "units" },
  worst_week_service_pct: { label: "Worst week service", unit: "%" },
};

function Chart({ points, metric, lastOk }) {
  const W = 720, H = 250, L = 52, R = 16, T = 16, B = 38;
  const vals = points.map((p) => Number(p[metric]) || 0);
  const isPct = metric === "worst_week_service_pct";
  const ymin = isPct ? Math.max(0, Math.floor((Math.min(...vals) - 5) / 10) * 10) : 0;
  const ymax = isPct ? 100 : Math.max(1, Math.ceil(Math.max(...vals) * 1.1));
  const X = (i) => L + (points.length <= 1 ? 0 : (i / (points.length - 1)) * (W - L - R));
  const Y = (v) => T + (1 - (v - ymin) / (ymax - ymin || 1)) * (H - T - B);
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${X(i).toFixed(1)},${Y(Number(p[metric]) || 0).toFixed(1)}`).join(" ");
  const ticks = 4;
  const okIdx = points.findIndex((p) => p.decision_date === lastOk);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`${METRICS[metric].label} by decision date`}>
      {Array.from({ length: ticks + 1 }).map((_, k) => {
        const v = ymin + ((ymax - ymin) * k) / ticks;
        return (
          <g key={k}>
            <line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke="#1e293b" strokeWidth="1" />
            <text x={L - 8} y={Y(v) + 4} textAnchor="end" fontSize="11" fill="#94a3b8">{isPct ? `${Math.round(v)}%` : fmtInt(v)}</text>
          </g>
        );
      })}
      {points.map((p, i) => (
        (i % Math.ceil(points.length / 7) === 0 || i === points.length - 1) ? (
          <text key={p.decision_date} x={X(i)} y={H - 14} textAnchor="middle" fontSize="11" fill="#94a3b8">{fmtDate(p.decision_date)}</text>
        ) : null
      ))}
      <text x={(L + W - R) / 2} y={H - 1} textAnchor="middle" fontSize="10" fill="#64748b">Date the buy is decided</text>
      {okIdx >= 0 && (
        <g>
          <line x1={X(okIdx)} x2={X(okIdx)} y1={T} y2={H - B} stroke="#fbbf24" strokeWidth="1.5" strokeDasharray="4 4" />
          <text x={X(okIdx) + 6} y={T + 12} fontSize="11" fill="#fbbf24">Last safe date</text>
        </g>
      )}
      <path d={path} fill="none" stroke="#34d399" strokeWidth="2.5" strokeLinejoin="round" />
      {points.map((p, i) => (
        <circle key={p.decision_date} cx={X(i)} cy={Y(Number(p[metric]) || 0)} r="3.5" fill={p.decision_date === lastOk ? "#fbbf24" : "#34d399"}>
          <title>{`${fmtDateLong(p.decision_date)}: ${METRICS[metric].label} ${isPct ? p[metric] + "%" : fmtInt(p[metric])}`}</title>
        </circle>
      ))}
    </svg>
  );
}

const LEVERS = [
  { id: "expedite", label: "Expedite existing supplier", lt: 7, hint: "Priority build and air freight" },
  { id: "broker", label: "Broker or spot buy", lt: 14, hint: "Authenticity and price risk" },
  { id: "second", label: "Qualify a second source", lt: 60, hint: "Qualification plus first deliveries" },
];
const IDLE = { status: "idle", progress: [0, 0], result: null, message: "" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function slopeOf(r) {
  if (r?.quick) return r.week_slip ? { days: r.week_slip.days_short, units: r.week_slip.peak_backlog } : null;
  const pts = (r?.points || []).filter((p) => p.plot);
  if (!r?.ok || pts.length < 2) return null;
  const i = pts.findIndex((p) => p.decision_date === r.last_responsible_date);
  const after = i >= 0 ? pts.slice(i) : [];
  if (after.length < 2) return null;
  const weeks = after.length - 1;
  return {
    days: (after[after.length - 1].days_short - after[0].days_short) / weeks,
    units: (after[after.length - 1].peak_backlog - after[0].peak_backlog) / weeks,
  };
}

// A decide-by date before today has already passed.
const isPast = (d) => { if (!d) return false; const t = new Date(); const today = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; return String(d).slice(0, 10) < today; };

export default function CostOfWaiting({ apiBase, outputUrls, simulationHistory, hasRun, sharedLevers, setSharedLevers }) {
  const runId = useMemo(() => findRunId(outputUrls, simulationHistory), [outputUrls, simulationHistory]);
  const [levers, setLevers] = useState(LEVERS.map((l) => ({ ...l, premium: "" })));
  const [unitValue, setUnitValue] = useState("");
  const [uvFromSettings, setUvFromSettings] = useState(false);
  const [metric, setMetric] = useState("days_short");
  const [runs, setRuns] = useState({});
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  const gen = useRef(0);

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  // The run on screen changed while an analysis ran (a new run finished loading): that analysis keeps going on the
  // server for the earlier run, and the server takes one at a time, so say so instead of going quiet (item 57).
  const busyRef = useRef(false);
  const [leftRunning, setLeftRunning] = useState(false);
  useEffect(() => { busyRef.current = busy; }, [busy]);
  useEffect(() => {
    gen.current += 1;
    if (busyRef.current) setLeftRunning(true);
    setRuns({}); setBusy(false);
  }, [runId]);

  const token = () => localStorage.getItem("token") || localStorage.getItem("access_token") || "";
  const setRun = (id, v) => alive.current && setRuns((s) => ({ ...s, [id]: { ...(s[id] || IDLE), ...v } }));

  const runLever = async (lever, myGen, quick) => {
    const ok = () => alive.current && gen.current === myGen;
    setRun(lever.id, { status: "running", progress: [0, 0], result: null, message: "" });
    const finish = (body) => setRun(lever.id, { status: body.result?.ok ? "done" : "empty", progress: [1, 1], result: body.result, message: body.result?.reason || "" });
    try {
      const res = await fetch(`${apiBase}/api/cost-of-waiting`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token()}` },
        body: JSON.stringify({ run_id: runId, lead_time_days: Number(lever.lt) || 14, quick: !!quick }),
      });
      let body = await res.json().catch(() => ({}));
      if (!ok()) return false;
      if (res.status === 402) { setRun(lever.id, { status: "error", message: "Cost of waiting is available on Pro and Enterprise plans." }); return false; }
      while (body.status === "running") {
        setRun(lever.id, { status: "running", progress: body.progress || [0, 0] });
        await sleep(2500);
        if (!ok()) return false;
        const pr = await fetch(`${apiBase}/api/cost-of-waiting/${encodeURIComponent(body.job_id || "")}`, { headers: { Authorization: `Bearer ${token()}` } });
        const pb = await pr.json().catch(() => ({}));
        body = { ...pb, job_id: body.job_id };
      }
      if (!ok()) return false;
      if (body.status === "done") { finish(body); return true; }
      setRun(lever.id, { status: "error", message: body.message || "The analysis failed." });
    } catch {
      if (ok()) setRun(lever.id, { status: "error", message: "Could not reach the server." });
    }
    return false;
  };

  const runAll = async () => {
    if (!runId) { setRun(selected, { status: "error", message: "Open a completed run first." }); return; }
    const myGen = gen.current;
    setLeftRunning(false);
    setBusy(true);
    // The reference option gets the full weekly sweep; the others are estimated by shifting its dates and confirmed by replay.
    const ref = levers.find((l) => l.id === "broker") || levers[0];
    const list = [ref, ...levers.filter((l) => l.id !== ref.id)];
    for (const l of list) {
      const good = await runLever(l, myGen, l.id !== ref.id);
      if (!alive.current || gen.current !== myGen) return;
      if (!good) break;
    }
    if (alive.current && gen.current === myGen) setBusy(false);
  };

  // Price the options with the account's Cost settings, like decision briefs do: once the replay names the part that
  // runs short, fill the premiums and the part's unit cost (from the inventory file) wherever the user left them blank.
  const [costs, setCosts] = useState(null);
  const [editCosts, setEditCosts] = useState(false);
  const [costsGen, setCostsGen] = useState(0);
  const target = useMemo(() => {
    const x = levers.map((l) => runs[l.id]?.result).find((rr) => rr?.target?.sku);
    return x ? x.target : null;
  }, [levers, runs]);
  useEffect(() => {
    if (!target?.sku || (costs?.sku === String(target.sku).toUpperCase() && costs?.gen === costsGen)) return;
    let on = true;
    fetch(`${apiBase}/api/option-costs?sku=${encodeURIComponent(target.sku)}&facility=${encodeURIComponent(target.facility || "")}`, { headers: { Authorization: `Bearer ${token()}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => {
        if (!on || !c || c.status !== "ok") return;
        setCosts({ ...c, gen: costsGen });
        setLevers((ls) => ls.map((l) => (l.premium !== "" && !l.fromSettings ? l : { ...l, premium: String(l.id === "second" ? c.alt_price_premium_pct : l.id === "broker" ? (c.spot_premium_pct ?? c.expedite_premium_pct) : c.expedite_premium_pct), fromSettings: true })));
        if (c.unit_cost) setUnitValue((v) => (v === "" || uvFromSettings ? String(c.unit_cost) : v));
        if (c.unit_cost) setUvFromSettings(true);
      })
      .catch(() => {});
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.sku, target?.facility, apiBase, costsGen]);

  const updateLever = (id, patch) => {
    setLevers((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
    setRuns((s) => { const n = { ...s }; if (patch.lt !== undefined) delete n[id]; return n; });
    // One set of days to arrive: the Verdict's decision clock uses the same numbers (item 35).
    if (patch.lt !== undefined && setSharedLevers && sharedLevers) setSharedLevers(sharedLevers.map((x) => (x.id === id ? { ...x, days: patch.lt } : x)));
  };
  // Days changed on the decision clock: take them here too.
  useEffect(() => {
    if (!Array.isArray(sharedLevers)) return;
    setLevers((ls) => ls.map((l) => {
      const sh = sharedLevers.find((x) => x.id === l.id);
      return sh && String(sh.days) !== String(l.lt) ? { ...l, lt: sh.days } : l;
    }));
  }, [sharedLevers]);

  const uv = Number(unitValue) > 0 ? Number(unitValue) : null;
  const doneIds = levers.filter((l) => runs[l.id]?.status === "done");
  const selLever = levers.find((l) => l.id === selected) || null;
  const cur = (selLever && runs[selLever.id]) || IDLE;
  const r = cur.result;
  const plotPts = useMemo(() => (r?.points || []).filter((p) => p.plot), [r]);
  const slope = useMemo(() => slopeOf(r), [r]);
  const safePt = useMemo(() => (r?.points || []).find((p) => p.decision_date === r?.last_responsible_date) || null, [r]);
  const slowest = useMemo(() => {
    const done = levers.filter((l) => runs[l.id]?.status === "done").map((l) => ({ l, r: runs[l.id].result }));
    if (!done.length) return null;
    const x = done.reduce((a, b) => (Number(b.l.lt) > Number(a.l.lt) ? b : a));
    if (!x.r.first_shortage_date || !x.r.last_responsible_date) return null;
    const days = Math.round((new Date(x.r.first_shortage_date) - new Date(x.r.last_responsible_date)) / 86400000);
    return days >= 7 ? { label: x.l.label, date: x.r.last_responsible_date, first: x.r.first_shortage_date, weeks: Math.round(days / 7) } : null;
  }, [levers, runs]);
  const anyError = levers.map((l) => runs[l.id]).find((x) => x && (x.status === "error" || x.status === "empty"));

  if (!hasRun) return null;

  const inputCls = "block mt-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-slate-100";

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/45 p-4 mt-4" data-testid="cost-of-waiting">
      <p className="text-[11px] uppercase tracking-[0.18em] text-slate-400 mb-1">Cost of waiting</p>
      <p className="text-sm text-slate-300 mb-3">
        When does the window to act close? This replays the scenario with a one-time buy of the first product to run short, placed on different dates, and compares response options by how fast stock can arrive.
      </p>

      <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))" }}>
        {levers.map((l) => (
          <div key={l.id} className="rounded-lg border border-slate-800 bg-slate-900/60 p-3">
            <p className="text-sm font-semibold text-slate-100">{l.label}</p>
            <p className="text-[11px] text-slate-500">{l.hint}</p>
            <div className="flex gap-2 mt-2">
              <label className="text-[11px] text-slate-400">Days to arrive
                <input type="number" min="1" max="180" value={l.lt} onChange={(e) => updateLever(l.id, { lt: e.target.value })} className={`${inputCls} w-20`} />
              </label>
              <label className="text-[11px] text-slate-400">Price premium %
                <input type="number" min="0" step="any" value={l.premium} placeholder={costs ? "optional" : "after run"} onChange={(e) => updateLever(l.id, { premium: e.target.value, fromSettings: false })} className={`${inputCls} w-24`} />
              </label>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-3 mt-3">
        <label className="text-[11px] text-slate-400">
          Value per unit, optional ($)
          <input type="number" min="0" step="any" value={unitValue} onChange={(e) => { setUnitValue(e.target.value); setUvFromSettings(false); }} placeholder="e.g. 850" className={`${inputCls} w-32`} />
        </label>
        <button type="button" onClick={() => runAll()} disabled={busy}
          className="rounded-md bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50">
          {busy ? "Running replays" : doneIds.length ? "Re-run comparison" : "Compare response options"}
        </button>
        {/* The expected time, before it starts (Dec 20, 2026 UI pass, item 38): the first option runs the full weekly
            sweep, about 3 minutes; each other option is confirmed by a replay, about a minute. */}
        {!busy && leftRunning && (
          <span className="text-[11px] text-amber-300 self-center basis-full" data-testid="cow-left-running">
            A different run opened while the comparison was running. That comparison keeps going on the server for the earlier run, and only one runs at a time, so this one can start in a few minutes.
          </span>
        )}
        {!busy && (
          <span className="text-[11px] text-slate-400 self-center" data-testid="cow-estimate">
            {doneIds.length ? "Saved results for this run are shown below. Re-running takes" : "Takes"} about {3 + Math.max(0, levers.length - 1)} minutes for {levers.length} option{levers.length === 1 ? "" : "s"}. Keep this page open while it runs.
          </span>
        )}
      </div>
      {(() => {
        const using = costs?.defaults?.length ? costs.defaults : null;
        const btn = <button type="button" onClick={() => setEditCosts(true)} className="ml-2 rounded-md border border-amber-400/60 px-2.5 py-1 text-[12px] font-semibold text-amber-200 hover:bg-amber-400/10">Open Cost settings</button>;
        if (!costs) return (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-[12.5px] text-amber-100">
            <span><b>Prices come from your Cost settings.</b> They fill in here once the comparison finds the part that runs short. Check your premiums and qualification cost first, or the comparison shows timing only.</span>{btn}
          </div>
        );
        if (using) return (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-[12.5px] text-amber-100">
            <span><b>Using default figures</b> for {using.map((d) => ({ expedite_premium_pct: "air freight premium", spot_premium_pct: "spot premium", alt_price_premium_pct: "second-source premium", qualification_cost: "qualification cost", qualification_weeks: "qualification time" }[d] || String(d).replace(/_/g, " "))).join(", ")}. Set your own so the costs below reflect your suppliers.</span>{btn}
          </div>
        );
        return null;
      })()}
      {editCosts && <BriefCostSettings onClose={() => { setEditCosts(false); setCostsGen((g) => g + 1); }} />}
      {costs && (
        <p className="mt-2 text-[11px] text-slate-500">
          Premiums{costs.unit_cost ? " and value per unit" : ""} for {String(costs.sku)} come from your Cost settings ({costs.class_label}{costs.defaults?.length ? ", defaults where you have not set a figure" : ""}){costs.unit_cost ? `; value per unit is the ${costs.value_basis || "unit cost from your inventory file"}` : ""}; a second source adds ${fmtInt(costs.qualification_cost)} to qualify. Edit any field to override.
        </p>
      )}

      {busy && (
        <div className="mt-3" role="status" aria-live="polite">
          {levers.map((l) => {
            const x = runs[l.id];
            if (!x || x.status !== "running") return null;
            return (
              <div key={l.id}>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div className="h-2 rounded-full bg-emerald-400 transition-all" style={{ width: `${x.progress[1] ? Math.round((x.progress[0] / x.progress[1]) * 100) : 5}%` }} />
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  {l.label}: {x.progress[1] ? `replay ${x.progress[0]} of ${x.progress[1]}` : "preparing the baseline"}. The first option takes a few minutes; the others take about a minute each. Results are saved for this scenario.
                </p>
              </div>
            );
          })}
        </div>
      )}

      {anyError && <p className="mt-3 text-sm text-amber-300" role="alert">{anyError.message}</p>}

      {doneIds.length > 0 && (
        <div className="mt-4 overflow-x-auto rounded-lg border border-slate-800">
          <table className="w-full min-w-[620px] text-left text-xs text-slate-300">
            <thead className="bg-slate-900 text-slate-400">
              <tr>
                <th className="px-3 py-2">Option</th><th className="px-3 py-2">Arrives in</th><th className="px-3 py-2">Decide by</th>
                <th className="px-3 py-2">Each week later</th><th className="px-3 py-2">Cost to act</th>
              </tr>
            </thead>
            <tbody>
              {doneIds.map((l) => {
                const rr = runs[l.id].result; const sl = slopeOf(rr);
                const premium = uv && Number(l.premium) > 0 ? rr.qty * uv * (Number(l.premium) / 100) : null;
                // A second source also carries its qualification cost (Cost settings), as in decision briefs.
                const qual = l.id === "second" && costs?.qualification_cost ? Number(costs.qualification_cost) : 0;
                const cost = premium != null ? premium + qual : null;
                return (
                  <tr key={l.id} onClick={() => setSelected(selected === l.id ? null : l.id)} className={`cursor-pointer border-t border-slate-800 ${selLever && l.id === selLever.id ? "bg-amber-950/30 text-amber-100" : "hover:bg-slate-900"}`}>
                    <td className="px-3 py-1.5 font-semibold">{l.label}</td>
                    <td className="px-3 py-1.5">{l.lt} days</td>
                    <td className="px-3 py-1.5">{isPast(rr.last_responsible_date)
                      ? <><span className="line-through text-slate-500">{fmtDateLong(rr.last_responsible_date)}</span> <span className="text-red-400 font-semibold">Already passed</span></>
                      : <>{fmtDateLong(rr.last_responsible_date)}{rr.quick ? (rr.verified ? " (replay checked)" : " (estimate)") : ""}</>}</td>
                    <td className="px-3 py-1.5">{sl ? `${Math.round(sl.days)} days short, ${fmtInt(sl.units)} units` : "n/a"}</td>
                    <td className="px-3 py-1.5">{cost ? `$${fmtInt(cost)}${qual ? ` (premium plus $${fmtInt(qual)} qualification)` : " premium"}` : "enter price premium and value per unit"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {slowest && (
        <p className="mt-3 text-sm leading-6 text-slate-200">
          <span className="font-semibold text-amber-200">{slowest.label}:</span> {isPast(slowest.date)
            ? <>the window closed on {fmtDateLong(slowest.date)}, about {slowest.weeks} weeks before the first shortage on {fmtDateLong(slowest.first)}. It is too late for this response unless it can arrive faster.</>
            : <>decide by {fmtDateLong(slowest.date)}, about {slowest.weeks} weeks before the first shortage appears on {fmtDateLong(slowest.first)}.</>} Slower options need an earlier call, which is why qualifying alternates before a disruption matters.
        </p>
      )}
      {doneIds.length > 0 && <p className="mt-1 text-[10px] text-slate-500">Decide by is the last date that still avoids nearly all of the shortage (90% of the avoidable short days), checked by replaying the scenario; the Decision clock on Verdict uses lead-time arithmetic to avoid every short day, so it reads about a week earlier. Select a row for its detail. The full weekly sweep is run for the broker option; the others are estimated by shifting its dates and confirmed by replaying the scenario.</p>}

      {selLever && cur.status === "done" && r?.ok && (
        <div className="mt-4">
          <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 p-4">
            <p className="text-[11px] uppercase tracking-[0.18em] text-amber-300/90">Decision window closes: {selLever.label.toLowerCase()}</p>
            <p className="text-3xl font-bold text-slate-50 mt-1">{fmtDateLong(r.last_responsible_date)}</p>
            <p className="text-[11px] text-slate-400 mt-1">Assumes a one-time buy of {fmtInt(r.qty)} units that arrives {r.lead_time_days} days after the decision. Change the options above to test other assumptions.</p>
            <p className="text-sm leading-6 text-slate-200 mt-2">
              Under these assumptions, deciding by this date cuts the shortage of <span className="font-semibold">{r.target.sku}</span> at {r.target.facility} from {r.baseline.days_short} days to {safePt ? safePt.days_short : r.best_days_short}.
              Without action it runs short from {fmtDateLong(r.first_shortage_date)} for {r.baseline.days_short} days, with a peak backlog of {fmtInt(r.baseline.peak_backlog)} units.
            </p>
            {slope && (
              <p className="text-sm leading-6 text-slate-200 mt-2">
                <span className="font-semibold text-amber-200">Each week the decision slips after that:</span> about {Math.round(slope.days)} more days short and {fmtInt(slope.units)} more units of peak backlog
                {uv ? `, roughly ${"$" + fmtInt(slope.units * uv)} of product not delivered` : ""}.
              </p>
            )}
          </div>

          {r.quick && (
            <p className="mt-2 text-[11px] text-slate-400">
              Estimated from the {r.estimated_from_lead_time_days}-day sweep by shifting the date, then confirmed by replaying the scenario at the dates below ({r.replays} replays).
              {r.verified ? " The replays agree." : " The replays did not fully agree, so treat the date as approximate."}
            </p>
          )}
          {!r.quick && <div className="flex flex-wrap gap-2 mt-4" role="group" aria-label="Chart metric">
            {Object.entries(METRICS).map(([k, m]) => (
              <button key={k} type="button" onClick={() => setMetric(k)} aria-pressed={metric === k}
                className={`rounded-full border px-3 py-1 text-xs ${metric === k ? "border-emerald-400 bg-emerald-400 text-slate-950 font-semibold" : "border-slate-700 text-slate-300 hover:border-slate-500"}`}>
                {m.label}
              </button>
            ))}
          </div>}
          {!r.quick && <div className="mt-2"><Chart points={plotPts} metric={metric} lastOk={r.last_responsible_date} /></div>}

          <div className="mt-3 overflow-x-auto rounded-lg border border-slate-800">
            <table className="w-full min-w-[520px] text-left text-xs text-slate-300">
              <thead className="bg-slate-900 text-slate-400">
                <tr><th className="px-3 py-2">Decide on</th><th className="px-3 py-2">Stock arrives</th><th className="px-3 py-2">Days short</th><th className="px-3 py-2">Peak backlog</th><th className="px-3 py-2">Worst week service</th></tr>
              </thead>
              <tbody>
                {plotPts.map((p) => (
                  <tr key={p.decision_date} className={p.decision_date === r.last_responsible_date ? "bg-amber-950/30 text-amber-100" : "border-t border-slate-800"}>
                    <td className="px-3 py-1.5">{fmtDateLong(p.decision_date)}</td>
                    <td className="px-3 py-1.5">{fmtDateLong(p.arrival_date)}</td>
                    <td className="px-3 py-1.5">{p.days_short}</td>
                    <td className="px-3 py-1.5">{fmtInt(p.peak_backlog)}</td>
                    <td className="px-3 py-1.5">{p.worst_week_service_pct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[10px] text-slate-500">
            Real simulation, one lever: a one-time purchase sized to cover the peak shortfall.{r.window_open_date ? ` Buys placed before ${fmtDateLong(r.window_open_date)} are partly absorbed by normal replenishment in the model and are not shown.` : ""} This is a planning signal, not a forecast; supplier terms, availability and quantities change the answer.
          </p>
        </div>
      )}
    </div>
  );
}

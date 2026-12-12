/**
 * Optimization consultant for one finished run: recommended actions per plant (transfer, emergency buy, expedite),
 * estimated from the run, then confirmed by one run of the whole plan. The finished run is never changed.
 * From /api/optimize-run (POST starts or returns the saved result, GET /<run_id> polls).
 */
import React, { useEffect, useRef, useState } from "react";
import { findRunId } from "./CostOfWaiting";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso) => { if (!iso) return ""; const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number); return `${MONTHS[m - 1]} ${d}, ${y}`; };
const money = (v) => (v == null ? "cost unknown" : `$${Math.round(v).toLocaleString("en-US")}`);
const compact = (v) => (v == null ? "n/a" : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `$${Math.round(v / 1e3)}k` : `$${Math.round(v)}`);
const n = (v) => Math.round(v || 0).toLocaleString("en-US");
const token = () => localStorage.getItem("token") || localStorage.getItem("access_token") || "";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STAGES = { starting: "Starting", estimating: "Sizing actions from the run", "confirming (1 of 2)": "Running the plan (first check)", "confirming (2 of 2)": "Running the plan again with top-ups" };

function Step({ s }) {
  let what;
  if (s.kind === "transfer") what = <>Transfer <b>{n(s.qty)}</b> {s.sku} from {s.from}, ship by <b>{day(s.act_by)}</b> (lands {day(s.arrive)})</>;
  else if (s.kind === "expedite") what = <>Expedite {s.sku} from {s.from} by air ({s.lead_time_days} to {s.new_lead_time_days} days), start <b>{day(s.act_by)}</b></>;
  else what = <>Buy <b>{n(s.qty)}</b> {s.sku} on the spot market, order by <b>{day(s.act_by)}</b>{s.days_of_use ? ` (${n(s.days_of_use)} days of use)` : ""}</>;
  const deep = s.kind === "emergency_buy" && s.days_of_use > 30;
  return (
    <li className="py-1 border-t border-slate-800">
      <div className="flex flex-wrap gap-x-3">
        <span className="text-slate-200">{what}</span>
        <span className="ml-auto text-slate-300">{money(s.cost)}</span>
      </div>
      <div className="text-[10px] text-slate-500">
        {s.cost_basis}
        {s.added_after_check || s.topped_up ? " · added after the first check showed this part still short" : ""}
        {deep ? " · broker stock this deep is unlikely; treat it as the target to source" : ""}
      </div>
    </li>
  );
}

function PlanCard({ p, confirmed }) {
  const c = confirmed?.per_plant?.find((x) => x.facility === p.facility);
  return (
    <div className="rounded-xl border border-slate-700 bg-slate-900/60 p-3">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="font-semibold text-slate-50">{p.facility}</span>
        <span className="text-rose-300">line stops {day(p.first_stockout)}</span>
        <span className="ml-auto text-emerald-300">
          {c ? `protects ${compact(c.confirmed)}` : `protects up to ${compact(p.est_value)}`}{p.est_cost != null ? ` for ${compact(p.est_cost)}` : ""}
        </span>
      </div>
      {c?.underdelivered && <p className="text-[11px] text-amber-300 mt-1">Estimated {compact(c.estimated)}; the plan run delivered less here.</p>}
      {!p.recommended && <p className="text-[11px] text-slate-400 mt-1">Not recommended: the estimated value does not cover the cost.</p>}
      <ul className="mt-2 text-[11px]">{p.steps.map((s, i) => <Step key={i} s={s} />)}</ul>
    </div>
  );
}

export default function OptimizeRun({ apiBase, outputUrls, simulationHistory, hasRun }) {
  const runId = findRunId(outputUrls, simulationHistory);
  const [st, setSt] = useState({ status: "idle" });
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const call = async (extra) => {
    const r = await fetch(`${apiBase}/api/optimize-run`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token()}` },
      body: JSON.stringify({ run_id: runId, ...extra }),
    });
    return r.json();
  };
  const poll = async () => {
    for (let i = 0; i < 240 && alive.current; i++) {
      await sleep(5000);
      const b = await fetch(`${apiBase}/api/optimize-run/${runId}`, { headers: { Authorization: `Bearer ${token()}` } }).then((r) => r.json()).catch(() => null);
      if (!b || !alive.current) continue;
      if (b.status === "done") { setSt({ status: "done", result: b.result }); return; }
      if (b.status === "error") { setSt({ status: "error", message: b.message || "The optimization failed." }); return; }
      setSt({ status: "running", stage: b.stage });
    }
  };
  const handle = (b) => {
    if (b.status === "done") setSt({ status: "done", result: b.result });
    else if (b.status === "running") { setSt({ status: "running", stage: b.stage }); poll(); }
    else if (b.status === "none") setSt({ status: "idle" });
    else setSt({ status: "error", message: b.message || "Could not start the optimization." });
  };

  useEffect(() => {
    if (!hasRun || !runId) return;
    setSt({ status: "checking" });
    call({ check_only: true }).then(handle).catch(() => setSt({ status: "idle" }));
  }, [runId, hasRun]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = (refresh = false) => {
    setSt({ status: "running", stage: "starting" });
    call(refresh ? { refresh: true } : {}).then(handle).catch(() => setSt({ status: "error", message: "Could not reach the server." }));
  };

  if (!hasRun) return null;
  if (!runId) return <p className="text-xs text-slate-400">Optimizing needs a saved run. Run the scenario again to save it.</p>;
  const res = st.result;
  const cf = res?.confirmed;
  return (
    <div className="rounded-xl border border-lime-800/60 bg-slate-950/50 p-4 mb-4 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-semibold text-slate-50">Optimize this run</h3>
        <span className="text-xs text-slate-400">Recommends transfers, spot buys and expedites, then runs the plan to confirm it. This run stays as it is.</span>
        {(st.status === "idle" || st.status === "error") && (
          <button type="button" onClick={() => start(false)} className="ml-auto rounded-md px-3 py-1.5 text-xs font-semibold" style={{ background: "#9FD63A", color: "#0B1220" }}>
            Optimize
          </button>
        )}
        {st.status === "done" && (
          <button type="button" onClick={() => start(true)} className="ml-auto text-[11px] text-lime-300 hover:underline">Run again</button>
        )}
      </div>
      {st.status === "running" && <p className="mt-2 text-xs text-slate-300">{STAGES[st.stage] || st.stage}... This takes a few minutes; you can leave the page and come back.</p>}
      {st.status === "error" && <p className="mt-2 text-xs text-rose-300">{st.message}</p>}
      {st.status === "done" && res && (
        <div className="mt-3 space-y-3">
          {!res.ok && <p className="text-xs text-rose-300">{res.reason}</p>}
          {res.ok && !res.plans?.length && <p className="text-xs text-slate-300">{res.note || "Nothing to fix in this run."}</p>}
          {cf?.ran && (
            <div className="rounded-lg border border-emerald-700/60 bg-emerald-950/30 p-3">
              <p className="text-slate-50">
                The plan protects <b className="text-emerald-300">{compact(cf.revenue_protected)}</b> of revenue at risk
                {cf.plan_cost ? <> for <b>{compact(cf.plan_cost)}</b>{cf.cost_complete ? "" : " (some part costs unknown)"}</> : ""}.
              </p>
              <p className="text-xs text-slate-300 mt-1">
                Confirmed by running the plan through {day(cf.through)}: peak backlog value {compact(cf.before.peak_backlog_value)} to {compact(cf.after.peak_backlog_value)},
                fill rate {cf.before.fill_pct}% to {cf.after.fill_pct}%.
              </p>
              {cf.note && <p className="text-xs text-amber-300 mt-1">{cf.note}</p>}
            </div>
          )}
          {cf && !cf.ran && cf.note && <p className="text-xs text-slate-300">{cf.note}</p>}
          {(res.plans || []).map((p) => <PlanCard key={p.facility} p={p} confirmed={cf} />)}
          {res.assumptions && (
            <p className="text-[10px] text-slate-500">
              Defaults: spot buys land {res.assumptions.spot_lead_days} days after the order and assume the market has the parts; air freight takes {Math.round(res.assumptions.air_share_of_lead_time * 100)}% of
              the normal lead time; transfers take {res.assumptions.transfer_days[0]} days in-country or {res.assumptions.transfer_days[1]} across a border and cost {res.assumptions.transfer_cost_pct}% of part
              cost; a site gives at most {Math.round(res.assumptions.donor_share * 100)}% of the lowest stock it holds in the run. Premiums come from your cost settings. Decisions dated from {day(res.decision_date)}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

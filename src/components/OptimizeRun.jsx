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

const KIND = { transfer: "Transfer", emergency_buy: "Spot buy", expedite: "Expedite", prebuild: "Pre-build", resource: "Sister site", second_source: "Second source" };

function StepRow({ s }) {
  let how, by;
  if (s.kind === "transfer") { how = `from ${s.from}, ${s.transit_days || 3} days by truck`; by = `ship by ${day(s.act_by)}`; }
  else if (s.kind === "expedite") { how = `air from ${s.from}, ${s.lead_time_days} to ${s.new_lead_time_days} days`; by = `start ${day(s.act_by)}`; }
  else if (s.kind === "prebuild") {
    how = `extra from ${s.from} at the normal price, ships ${day(s.ship_date)} before its outage (${day(s.outage_start)}), lands ${day(s.arrive)}${s.capacity_note ? `; ${s.capacity_note}` : ""}`;
    by = `order by ${day(s.act_by)}`;
  }
  else if (s.kind === "resource") { how = `${s.from} already makes it: move tooling and requalify (about ${s.lead_days} days), first parts land ${day(s.arrive)}`; by = `start by ${day(s.act_by)}`; }
  else if (s.kind === "second_source") { how = `qualify a new supplier (about ${s.qualify_days} days), supplies from ${day(s.arrive)}; qualification cost not included`; by = `start by ${day(s.act_by)}`; }
  else { how = s.days_of_use ? `${n(s.days_of_use)} days of use` : "spot or broker market"; by = `order by ${day(s.act_by)}`; }
  const deep = s.kind === "emergency_buy" && s.days_of_use > 30;
  const late = s.added_after_check || s.topped_up;
  return (
    <tr className="border-t border-slate-800 align-top">
      <td className="py-1 pr-3 text-slate-100 whitespace-nowrap">{KIND[s.kind]}{late ? " *" : ""}</td>
      <td className="py-1 pr-3 text-slate-100">{s.sku}</td>
      <td className="py-1 pr-3 text-right">{s.kind === "expedite" ? "" : n(s.qty)}</td>
      <td className="py-1 pr-3 whitespace-nowrap">{by}</td>
      <td className="py-1 pr-3 text-slate-400">{how}{deep ? <span className="text-amber-300"> · deep for a broker</span> : null}</td>
      <td className="py-1 text-right whitespace-nowrap">{money(s.cost)}</td>
    </tr>
  );
}

function GapRow({ g, onCatalog }) {
  return (
    <div className="mt-2 rounded-md border border-amber-700/50 bg-amber-950/20 px-2 py-1.5 text-[11px] text-amber-200">
      <b>Gap:</b> {g.note}
      {onCatalog && (
        <button type="button" onClick={() => onCatalog(g.sku)} className="ml-2 text-lime-300 hover:underline">
          {g.sku} is a catalog part (distributors stock it)
        </button>
      )}
    </div>
  );
}

function PlanCard({ p, confirmed, onCatalog }) {
  const [all, setAll] = useState(false);
  const c = confirmed?.per_plant?.find((x) => x.facility === p.facility);
  const steps = [...p.steps].sort((a, b) => String(a.act_by).localeCompare(String(b.act_by)));
  const shown = all ? steps : steps.slice(0, 5);
  return (
    <div className="rounded-xl border border-slate-700 bg-slate-900/60 p-3">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="font-semibold text-slate-50">{p.facility}</span>
        <span className="text-rose-300">line stops {day(p.first_stockout)}</span>
        <span className="text-slate-400 text-xs">first action due {day(steps[0]?.act_by)}</span>
        <span className="ml-auto text-emerald-300">
          {c ? `protects ${compact(c.confirmed)}` : `protects up to ${compact(p.est_value)}`}{p.est_cost != null ? ` for ${compact(p.est_cost)}` : ""}
        </span>
      </div>
      {c?.underdelivered && <p className="text-[11px] text-amber-300 mt-1">Estimated {compact(c.estimated)}; the plan run delivered less here.</p>}
      {!p.recommended && <p className="text-[11px] text-slate-400 mt-1">Not recommended: the estimated value does not cover the cost.</p>}
      <table className="w-full mt-2 text-[11px] text-slate-300">
        <thead><tr className="text-slate-500 text-left"><th className="font-normal pr-3">Action</th><th className="font-normal pr-3">Part</th>
          <th className="font-normal pr-3 text-right">Units</th><th className="font-normal pr-3">When</th><th className="font-normal pr-3">How</th>
          <th className="font-normal text-right">Cost</th></tr></thead>
        <tbody>{shown.map((s, i) => <StepRow key={i} s={s} />)}</tbody>
      </table>
      {(p.gaps || []).map((g, i) => <GapRow key={i} g={g} onCatalog={onCatalog} />)}
      {steps.length > 5 && (
        <button type="button" onClick={() => setAll((x) => !x)} className="mt-2 text-[11px] text-lime-300 hover:underline">
          {all ? "Show fewer" : `Show all ${steps.length} actions`}
        </button>
      )}
    </div>
  );
}

// Save the recommended plan as a run of its own (the finished run plus the plan's receipts and lane changes).
function SavePlan({ apiBase, runId }) {
  const [sv, setSv] = useState({ status: "idle" });
  const [name, setName] = useState("");
  const auth = { Authorization: `Bearer ${token()}` };
  const url = `${apiBase}/api/optimize-run/${runId}/save-plan`;
  const poll = async () => {
    for (let i = 0; i < 120; i++) {
      await sleep(4000);
      const b = await fetch(url, { headers: auth }).then((r) => r.json()).catch(() => null);
      if (b && b.status !== "running") { setSv(b); return; }
    }
    setSv({ status: "error", message: "Still running. Check your run history in a few minutes." });
  };
  useEffect(() => { fetch(url, { headers: auth }).then((r) => r.json()).then((b) => { if (b.status === "running") { setSv(b); poll(); } else if (b.status === "done") setSv(b); }).catch(() => {}); }, [runId]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    setSv({ status: "running" });
    const b = await fetch(url, { method: "POST", headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify(name.trim() ? { name: name.trim() } : {}) }).then((r) => r.json()).catch(() => ({ status: "error", message: "Could not reach the server." }));
    if (b.status === "running") poll(); else setSv(b);
  };
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {sv.status !== "running" && sv.status !== "done" && (<>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name for the plan run (optional)"
               className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100 w-64" />
        <button type="button" onClick={save} className="rounded-md px-3 py-1.5 font-semibold" style={{ background: "#9FD63A", color: "#0B1220" }}>Save the plan as a run</button>
        <span className="text-slate-400">Runs this run again with the plan in it and keeps it in your run history, to open and compare like any run.</span>
      </>)}
      {sv.status === "running" && <span className="text-slate-300">Running the plan over the whole horizon... about a minute.</span>}
      {sv.status === "done" && <span className="text-emerald-300">Saved to your run history{sv.run_id ? ` (run ${String(sv.run_id).slice(0, 15)})` : ""}. Open it from Simulations to compare it with this run.</span>}
      {sv.status === "error" && <span className="text-rose-300">{sv.message || "Could not save the plan."}</span>}
    </div>
  );
}

export default function OptimizeRun({ apiBase, outputUrls, simulationHistory, hasRun, onResult }) {
  const runId = findRunId(outputUrls, simulationHistory);
  const [st, setSt] = useState({ status: "idle" });
  const alive = useRef(true);
  useEffect(() => {
    if (!onResult) return;
    const r = st.status === "done" ? st.result : null;
    onResult(!!(r && r.ok && (r.plans || []).length && r.confirmed?.ran));
  }, [st]); // eslint-disable-line react-hooks/exhaustive-deps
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

  // A part flagged built-to-print that the user knows distributors stock: save that and re-run so it can be bought spot.
  const markCatalog = async (sku) => {
    setSt({ status: "running", stage: "starting" });
    await fetch(`${apiBase}/api/optimize-run/sourcing`, { method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token()}` },
      body: JSON.stringify({ sourcing: { [sku]: "catalog" } }) }).catch(() => null);
    start(true);
  };

  if (!hasRun) return null;
  if (!runId) return <p className="text-xs text-slate-400">Optimizing needs a saved run. Run the scenario again to save it.</p>;
  const res = st.result;
  const cf = res?.confirmed;
  return (
    <div className="rounded-xl border border-lime-800/60 bg-slate-950/50 p-4 mb-4 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-semibold text-slate-50">Optimize this run</h3>
        <span className="text-xs text-slate-400">Recommends transfers, pre-builds, spot buys (catalog parts only), sister sites, second sources and expedites, then runs the plan to confirm it. This run stays as it is.</span>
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
                Confirmed by running the plan over the same dates as this run (to {day(cf.through)}):
                {cf.before.on_time_pct != null ? <> on-time delivery <b>{Number(cf.before.on_time_pct).toFixed(1)}%</b> to <b>{Number(cf.after.on_time_pct).toFixed(1)}%</b> (the same measure as the run's scorecard),</> : null}
                {" "}peak backlog value {compact(cf.before.peak_backlog_value)} to {compact(cf.after.peak_backlog_value)}.
              </p>
              {cf.note && <p className="text-xs text-amber-300 mt-1">{cf.note}</p>}
              <div className="mt-2"><SavePlan apiBase={apiBase} runId={runId} /></div>
            </div>
          )}
          {cf && !cf.ran && cf.note && <p className="text-xs text-slate-300">{cf.note}</p>}
          {(res.plans || []).map((p) => <PlanCard key={p.facility} p={p} confirmed={cf} onCatalog={markCatalog} />)}
          {res.assumptions && (
            <p className="text-[10px] text-slate-500">
              Costs are the premium over normal buying, not the parts themselves: spot and air premiums come from your cost settings, transfers
              carry {res.assumptions.transfer_cost_pct}% of part cost for freight and handling{res.assumptions.holding_pct_year ? <>; pre-builds are bought at the normal price from the same supplier before its outage, within its spare capacity (shared across plants), cover at most {res.assumptions.prebuild_max_days || 90} days of use, and carry {res.assumptions.holding_pct_year}% of part cost a year while held</> : null}. * Added after the first plan run showed the part still short. Defaults: spot buys land {res.assumptions.spot_lead_days} days after the order and assume the market has the parts; air freight takes {Math.round(res.assumptions.air_share_of_lead_time * 100)}% of
              the normal lead time; transfers take {res.assumptions.transfer_days[0]} days in-country or {res.assumptions.transfer_days[1]} across a border; a site gives at most {Math.round(res.assumptions.donor_share * 100)}% of the lowest stock it holds in the run. Premiums come from your cost settings. Built-to-print parts (assemblies, harnesses, housings, stamped or molded parts) are never bought spot: a sister site that already makes the part takes about {res.assumptions.resource_days || 28} days to start, and a new source about {res.assumptions.qualify_days || 120} days to qualify. Decisions dated from {day(res.decision_date)}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

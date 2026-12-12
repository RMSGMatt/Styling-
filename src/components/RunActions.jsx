/**
 * Actions from one simulation run: for each plant whose line stops, the parts to get there, how many, what they cost,
 * the date they must arrive by and the latest order date on the normal lead time. From /api/run-actions/<run_id>.
 */
import React, { useEffect, useState } from "react";
import { findRunId } from "./CostOfWaiting";

const money = (v) => (v == null ? "cost unknown" : `$${Math.round(v).toLocaleString("en-US")}`);
const compact = (v) => (v == null ? "" : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${Math.round(v / 1e3)}k` : `$${Math.round(v)}`);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso) => { if (!iso) return ""; const [y, m, d] = iso.split("-").map(Number); return `${MONTHS[m - 1]} ${d}, ${y}`; };

function PartRow({ p }) {
  let note = "";
  if (p.supplier_down && p.first_stockout > p.supplier_down.until)
    note = `Source elsewhere or expedite: ${p.supplier} restarts ${day(p.supplier_down.until)}, but its first shipments land after this runs out`;
  else if (p.supplier_down) note = `Source elsewhere: ${p.supplier} is down until ${day(p.supplier_down.until)}`;
  else if (p.too_late_for_normal_order) note = `Expedite: normal lead time is ${p.lead_time_days} days`;
  else if (p.order_by) note = `Order from ${p.supplier || "your supplier"} by ${day(p.order_by)}`;
  return (
    <tr className="border-t border-slate-800">
      <td className="py-1 pr-3 text-slate-100">{p.sku}</td>
      <td className="py-1 pr-3 text-right">{p.units.toLocaleString("en-US")}</td>
      <td className="py-1 pr-3 text-right">{p.cost == null ? "unknown" : money(p.cost)}</td>
      <td className="py-1 pr-3">{day(p.first_stockout)}</td>
      <td className="py-1 text-slate-400">{note}</td>
    </tr>
  );
}

function ActionCard({ a }) {
  const [more, setMore] = useState(false);
  const first = a.parts.filter((p) => p.phase === "first");
  const later = a.parts.filter((p) => p.phase !== "first");
  return (
    <div className="rounded-xl border border-slate-700 bg-slate-900/60 p-3">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="font-semibold text-slate-50">{a.facility}</span>
        <span className="text-rose-300">line stops {day(a.first_stockout)}</span>
        {a.revenue_protected != null && <span className="ml-auto text-emerald-300">protects up to {compact(a.revenue_protected)}</span>}
      </div>
      <p className="mt-1 text-slate-200">
        Get {first.length === 1 ? "this part" : `these ${first.length} parts`} to {a.facility} by <span className="font-semibold">{day(a.need_by)}</span>
        {a.cost_first != null ? ` (about ${money(a.cost_first)} at cost)` : ""}.
        {a.needs_other_source?.length ? ` ${a.needs_other_source.join(", ")} is down, so this means another source or stock on hand elsewhere.` : ""}
      </p>
      <table className="w-full mt-2 text-[11px] text-slate-300">
        <thead><tr className="text-slate-500 text-left"><th className="font-normal pr-3">Part</th><th className="font-normal pr-3 text-right">Units</th>
          <th className="font-normal pr-3 text-right">Cost</th><th className="font-normal pr-3">Runs out</th><th className="font-normal">How</th></tr></thead>
        <tbody>{first.map((p) => <PartRow key={p.sku} p={p} />)}{more && later.map((p) => <PartRow key={p.sku} p={p} />)}</tbody>
      </table>
      {later.length > 0 && (
        <button type="button" onClick={() => setMore((m) => !m)} className="mt-2 text-[11px] text-lime-300 hover:underline">
          {more ? "Hide" : `${later.length} more part${later.length > 1 ? "s run" : " runs"} short during the catch-up from ${day(later[0].first_stockout)}`}
        </button>
      )}
    </div>
  );
}

export default function RunActions({ apiBase, outputUrls, simulationHistory, unitCosts, hasRun, onCount, planReady }) {
  const [state, setState] = useState({ status: "idle" });
  const [all, setAll] = useState(false);
  const runId = findRunId(outputUrls, simulationHistory);

  useEffect(() => {
    if (!hasRun || !runId) { setState({ status: "idle" }); onCount && onCount(null); return; }
    let cancelled = false;
    setState({ status: "loading" });
    const token = localStorage.getItem("token") || localStorage.getItem("access_token") || "";
    fetch(`${apiBase}/api/run-actions/${runId}`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ unit_costs: unitCosts || {} }),
    })
      .then((r) => r.json())
      .then((b) => {
        if (cancelled) return;
        if (b.status !== "ok") { setState({ status: "error", message: b.message || "Could not work out actions for this run." }); onCount && onCount(null); return; }
        setState({ status: "ok", data: b });
        onCount && onCount(b.total);
      })
      .catch(() => { if (!cancelled) setState({ status: "error", message: "Could not reach the server." }); });
    return () => { cancelled = true; };
  }, [apiBase, runId, hasRun]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!hasRun) return <p className="text-slate-300">Run a scenario to see actions.</p>;
  if (!runId) return <p className="text-slate-400">Actions need a saved run. Run the scenario again to save it.</p>;
  if (state.status === "loading") return <p className="text-slate-400">Working out actions from this run...</p>;
  if (state.status === "error") return <p className="text-rose-300">{state.message}</p>;
  if (state.status !== "ok") return null;
  const acts = state.data.actions || [];
  if (!acts.length) return <p className="text-slate-300">No plant runs out of parts in this run, so no action is needed.</p>;
  if (planReady) {
    // The consultant's plan (Optimize this run, above) is the action list; here, only why each line stops.
    return (
      <div className="space-y-1.5">
        {acts.map((a) => {
          const first = a.parts.filter((p) => p.phase === "first");
          const down = first.find((p) => p.supplier_down);
          return (
            <p key={a.facility} className="text-slate-300">
              <span className="font-semibold text-slate-50">{a.facility}</span>: line stops <span className="text-rose-300">{day(a.first_stockout)}</span> on{" "}
              {first.map((p) => p.sku).join(", ")}
              {down ? `; ${down.supplier} is down until ${day(down.supplier_down.until)}` : ""}.
            </p>
          );
        })}
        <p className="text-[11px] text-lime-300">The plan to fix this, with dates and costs, is in Optimize this run above.</p>
      </div>
    );
  }
  const shown = all ? acts : acts.slice(0, 3);
  return (
    <div className="space-y-3">
      {shown.map((a) => <ActionCard key={a.facility} a={a} />)}
      {acts.length > 3 && (
        <button type="button" onClick={() => setAll((x) => !x)} className="text-[11px] text-lime-300 hover:underline">
          {all ? "Show fewer" : `Show all ${state.data.total} plants`}
        </button>
      )}
      <p className="text-[10px] text-slate-500">{state.data.basis}</p>
    </div>
  );
}

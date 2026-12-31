import React from "react";

// Instant "order by" dates: first shortage date minus the time it takes a fix to arrive.
// Simple lead-time arithmetic, no replays. The detailed analysis in Options refines it.

export const DEFAULT_LEVERS = [
  { id: "expedite", label: "Expedite existing supplier", days: 7 },
  { id: "broker", label: "Broker or spot buy", days: 14 },
  { id: "second", label: "Qualify a second source", days: 60 },
];

// The broker row uses the account's broker days, the figure Today uses (Dec 31, 2026).
export function startingLevers() {
  let bd = null;
  try { bd = (JSON.parse(sessionStorage.getItem("forc_today_glance") || "null") || {}).broker_days; } catch { bd = null; }
  return DEFAULT_LEVERS.map((l) => (l.id === "broker" && Number(bd) > 0 ? { ...l, days: Number(bd) } : l));
}

const MS = 86400000;
const parse = (iso) => new Date(`${iso}T00:00:00`);
export const fmtLong = (iso) =>
  iso ? parse(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
const toIso = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

// The date a fix has to arrive by: the day a plant first runs out of a component, when that comes before customers run
// short (parts must reach the plant, not the customer). Falls back to the customer shortage date (item 34).
export function clockDate(firstShortageDate, plantNeedBy, disruptionStart) {
  const p = plantNeedBy?.date;
  if (p && firstShortageDate && p < firstShortageDate && (!disruptionStart || p >= disruptionStart)) return p;
  return firstShortageDate;
}

export function computeClock(levers, firstShortageDate, disruptionStart) {
  if (!firstShortageDate) return [];
  const first = parse(firstShortageDate);
  const d0 = disruptionStart ? parse(disruptionStart) : null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  // A scenario whose shortage date is already behind us is a replay: judge each response from the day
  // the disruption starts (the earliest anyone could know), not from today's date.
  const replay = first <= today;
  const ref = replay ? (d0 || first) : today;
  return levers.map((l) => {
    const days = Math.max(0, Number(l.days) || 0);
    const order = new Date(first.getTime() - days * MS);
    // Ordered today, when does it land, and how many days after the run-out (Dec 31, 2026): a late response still
    // shortens the downtime, as Today says, rather than being "too late".
    const lands = new Date(today.getTime() + days * MS);
    return {
      ...l,
      days,
      orderBy: toIso(order),
      lands: toIso(lands),
      daysDown: Math.max(0, Math.round((lands - first) / MS)),
      isPast: !replay && order < ref,
      replay,
      daysAfterDisruption: d0 && order >= d0 ? Math.round((order - d0) / MS) : null,
      beforeDisruption: d0 ? order < d0 : false,
      leadDaysBeforeDisruption: d0 ? Math.round((d0 - order) / MS) : null,
    };
  });
}

// broker: a distributor run that already buys this part from the broker ({ first, units }), so the broker row is not a
// deadline the planner still has to meet. vsCopy: compared with the network without the scenario.
export default function DecisionClock({ firstShortageDate, disruptionStart, sku, facility, levers, setLevers, broker, vsCopy, plantNeedBy }) {
  if (!firstShortageDate) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-950/45 p-4" data-testid="decision-clock">
        <p className="text-[11px] uppercase tracking-[0.18em] text-slate-400">Decision clock</p>
        <p className="text-sm text-emerald-300 mt-2">{vsCopy
          ? "This scenario adds no customer shortage to what your network already has, so there is no decision deadline for it."
          : "No customer shortage in this scenario, so there is no decision deadline."}</p>
      </div>
    );
  }
  const due = clockDate(firstShortageDate, plantNeedBy, disruptionStart);
  const byPlant = due !== firstShortageDate;
  const rows = computeClock(levers, due, disruptionStart);
  const replay = rows[0]?.replay;
  const update = (id, days) => setLevers(levers.map((l) => (l.id === id ? { ...l, days } : l)));
  return (
    <div id="decision-clock" className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4" data-testid="decision-clock">
      <p className="text-[11px] uppercase tracking-[0.18em] text-amber-300/90">Decision clock</p>
      <p className="text-sm text-slate-200 mt-2 leading-6">
        Customers first run short on <span className="font-semibold text-slate-50">{fmtLong(firstShortageDate)}</span>
        {sku ? <> ({String(sku)}{facility ? ` at ${String(facility)}` : ""})</> : null}.{" "}
        {byPlant ? (
          <>Before that, <span className="font-semibold text-slate-50">{String(plantNeedBy.facility)}</span> runs out of {String(plantNeedBy.sku)} on{" "}
            <span className="font-semibold text-slate-50">{fmtLong(due)}</span>, so parts have to reach the plant by then. The order-by dates count back from that day.</>
        ) : (
          <>A fix has to arrive before then, so the order has to be placed earlier by however long that fix takes.</>
        )}
      </p>
      {broker && (
        <p className="text-xs text-amber-200/90 mt-2 leading-5">
          The simulation already buys {String(sku)} from the broker market from {fmtLong(broker.first)} ({Number(broker.units).toLocaleString("en-US")} units) and customers still run short. The broker row below is for buying more, or sooner, than that.
        </p>
      )}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[480px] text-left text-sm">
          <thead>
            <tr className="text-[11px] uppercase tracking-[0.12em] text-slate-500">
              <th className="py-1.5 pr-3 font-medium">Response</th>
              <th className="py-1.5 pr-3 font-medium">Days to arrive</th>
              <th className="py-1.5 font-medium">Order by</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-amber-500/20 align-top">
                <td className="py-2 pr-3 text-slate-100">{r.label}</td>
                <td className="py-2 pr-3">
                  <input
                    type="number" min="0" max="365" value={levers.find((l) => l.id === r.id)?.days ?? ""}
                    onChange={(e) => update(r.id, e.target.value)}
                    aria-label={`Days to arrive for ${r.label}`}
                    className="w-20 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-sm text-slate-100"
                  />
                </td>
                <td className="py-2 font-semibold text-slate-50 whitespace-nowrap">
                  {r.isPast ? (
                    <>
                      <span className="text-slate-400 line-through">{fmtLong(r.orderBy)}</span>
                      <span className="block text-[11px] font-normal text-amber-300">
                        Order today: lands {fmtLong(r.lands)}, {r.daysDown} day{r.daysDown === 1 ? "" : "s"} after {byPlant ? "the plant runs out" : "customers run short"}.
                      </span>
                    </>
                  ) : fmtLong(r.orderBy)}
                  {r.replay && r.daysAfterDisruption != null && (
                    <span className="block text-[11px] font-normal text-emerald-300">
                      {r.daysAfterDisruption} days after the disruption starts to decide
                    </span>
                  )}
                  {!r.isPast && r.beforeDisruption && (
                    <span className="block text-[11px] font-normal text-amber-300">
                      {r.leadDaysBeforeDisruption} days before the disruption starts, so it would have to be in place beforehand
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[10px] text-slate-500">
        {replay ? "This scenario's dates are in the past, so each order-by date is counted from the disruption start, the first day anyone could act. " : ""}Lead-time arithmetic on the simulated first-shortage date. The detailed analysis under Options replays the scenario for an exact window.
      </p>
    </div>
  );
}

import React, { useEffect, useRef, useState } from "react";
import Papa from "papaparse";
import { SCENARIO_CONFIG } from "./ControlTowerEhancements/RiskIntelligence/scenarioConfig";
import { buildLayer, layerFromReplay } from "./scenarioLayers";

// War Room: layered disruptions. Tick two or more, choose when each starts, and FOR-C runs each alone and all of them
// together, then shows what the overlap adds.
const PRICE_ONLY = new Set(["freight_rate_shock", "lithium_price_spike"]);
const STARTS = [[0, "At the start"], [14, "In 2 weeks"], [30, "In 1 month"], [60, "In 2 months"], [90, "In 3 months"]];
const MAX = 4;
const token = () => { try { return localStorage.getItem("token") || localStorage.getItem("access_token") || ""; } catch { return ""; } };
const readText = (f) => new Promise((res) => { if (!f) return res(""); const r = new FileReader(); r.onload = (e) => res(e.target.result || ""); r.onerror = () => res(""); r.readAsText(f); });
const parse = (t) => (Papa.parse(t || "", { header: true, skipEmptyLines: true, transformHeader: (h) => h.replace(/^\uFEFF/, "").trim() }).data || []);
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const money = (v) => (v == null ? "n/a" : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `$${Math.round(v / 1e3)}k` : `$${Math.round(v)}`);
const units = (v) => (v == null ? "n/a" : `${Math.round(v).toLocaleString()} units`);
const nice = (s) => String(s || "");   // names as in the data

// "2027-07-14" -> "Jul 14, 2027"
const dayLabel = (d) => { const t = new Date(`${String(d).slice(0, 10)}T00:00:00`); return isNaN(t) ? String(d) : t.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); };

// The default size of a row, and what a custom size starts from.
function baseSize(it) {
  if (it.kind === "replay") {
    const v = (it.variants || []).find((x) => x.key === "reported") || (it.variants || [])[0] || {};
    return { mode: "reported", pct: v.production ?? 50, weeks: Math.max(1, Math.round((v.days ?? 28) / 7)) };
  }
  const p = it.params || {};
  return { mode: "default", pct: p.supply_reduction_pct != null ? Math.round(p.supply_reduction_pct * 100) : 50, weeks: p.duration_weeks ?? 4 };
}
const canCustom = (it) => it.kind === "replay" || (it.kind === "trigger" && it.params?.supply_reduction_pct != null);
// Added to the layer's label when the size is not the default, so results and the Safety Stock proposal say which case ran.
function sizeSuffix(it, sz) {
  if (!sz || sz.mode === "reported" || sz.mode === "default") return "";
  if (sz.mode === "custom") return `, ${sz.pct}% for ${sz.weeks} week${Number(sz.weeks) === 1 ? "" : "s"}`;
  const v = (it.variants || []).find((x) => x.key === sz.mode);
  return v ? `, ${String(v.label).toLowerCase()}` : "";
}

export default function ScenarioLayers({ files, apiBase, onRunCombined, onLoadNetwork }) {
  const [items, setItems] = useState([]);
  const [listLoading, setListLoading] = useState(true);   // the real-event list can take ~20 seconds (item 56)
  const [picked, setPicked] = useState({});
  const [start, setStart] = useState({});
  // How big each disruption is (2026-12-01): a real event's reported or severe case, an early warning as set, or a
  // custom % of supply lost for a number of weeks. { id: { mode, pct, weeks } }
  const [size, setSize] = useState({});
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [skipped, setSkipped] = useState([]);
  // The last result survives leaving the tab: restored from storage until a new run replaces it.
  const [result, setResult] = useState(() => { try { return JSON.parse(localStorage.getItem("forc_layer_last") || "null")?.result || null; } catch { return null; } });
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  // No network on this page yet: bring in the one loaded in the Control Tower, without running it.
  const [netState, setNetState] = useState("");
  const triedLoad = useRef(false);
  useEffect(() => {
    if (files?.demand || triedLoad.current || !onLoadNetwork) return;
    triedLoad.current = true;
    setNetState("loading");
    Promise.resolve(onLoadNetwork()).then((r) => { if (live.current) setNetState(r === "ok" ? "" : r || "blocked"); })
      .catch(() => { if (live.current) setNetState("blocked"); });
  }, [files?.demand, onLoadNetwork]);

  // The list: the network's own disruption file, real events that reach this network, then Early Warning scenarios.
  useEffect(() => {
    let on = true;
    (async () => {
      const list = [];
      const fileRows = parse(await readText(files?.disruptions)).filter((r) => String(r.facility || r.Facility || "").trim());
      if (fileRows.length) {
        const sites = [...new Set(fileRows.map((r) => nice(r.facility || r.Facility)))];
        const s0 = fileRows.map((r) => r.start_date).filter(Boolean).sort()[0];
        const s1 = fileRows.map((r) => r.end_date).filter(Boolean).sort().slice(-1)[0];
        list.push({ id: "file", kind: "file", label: "Disruption in your network file", sub: `${sites.slice(0, 2).join(", ")}${sites.length > 2 ? "..." : ""}${s0 ? `, ${s0} to ${s1}` : ""}`, tag: "Your file", rows: fileRows });
      }
      try {
        const r = await fetch(`${apiBase}/api/scenarios/replays`, { headers: { Authorization: `Bearer ${token()}` } });
        const b = r.ok ? await r.json() : null;
        (b?.status === "ok" ? b.replays || [] : []).filter((x) => x.applies).forEach((x) =>
          list.push({ id: `replay:${x.key}`, kind: "replay", key: x.key, label: x.title, sub: x.hits.length === 1 ? "Hits one of your sites" : `Hits ${x.hits.length} of your sites`, tag: "Real event",
                      variants: x.variants || [] }));
      } catch { /* replays need a loaded network; the list works without them */ }
      Object.entries(SCENARIO_CONFIG).filter(([k]) => !PRICE_ONLY.has(k)).forEach(([k, c]) => {
        const p = c.defaultParams || {};
        list.push({ id: `trigger:${k}`, kind: "trigger", key: k, label: c.label, tag: "Early warning", params: p,
          sub: p.supply_reduction_pct != null ? `${Math.round(p.supply_reduction_pct * 100)}% of supply lost for ${p.duration_weeks} weeks` : "" });
      });
      if (on) { setItems(list); setListLoading(false); }
    })();
    return () => { on = false; };
  }, [files?.disruptions, apiBase]);

  // Opened from Early Warning with triggers to run together: tick them once the list has loaded.
  useEffect(() => {
    if (!items.length) return;
    let pre = null;
    try { pre = JSON.parse(localStorage.getItem("forc_layer_preselect") || "null"); localStorage.removeItem("forc_layer_preselect"); } catch { pre = null; }
    if (!Array.isArray(pre) || !pre.length) {
      // No preselect: tick what the last run used, so the restored result matches the list.
      try {
        const last = JSON.parse(localStorage.getItem("forc_layer_last") || "null");
        if (last?.picked) { setPicked(Object.fromEntries(Object.entries(last.picked).filter(([id, on]) => on && items.some((i) => i.id === id)))); setStart(last.start || {}); setSize(last.size || {}); }
      } catch { /* storage unavailable */ }
      return;
    }
    try { localStorage.removeItem("forc_layer_last"); } catch { /* storage unavailable */ }
    setResult(null);
    const ids = pre.filter((id) => items.some((i) => i.id === id)).slice(0, MAX);
    setPicked(Object.fromEntries(ids.map((id) => [id, true])));
    setStart(Object.fromEntries(ids.map((id, n) => [id, n === 0 ? 0 : 30])));
  }, [items]);

  const chosen = items.filter((i) => picked[i.id]);
  // Each disruption ticked after the first starts a month later by default: same-day stacks mostly hit lines that are
  // already short, which hides how disruptions compound. The user can change it.
  const toggle = (id) => {
    setError("");
    const on = !picked[id];
    if (on && start[id] == null && items.find((i) => i.id === id)?.kind !== "file" && chosen.length > 0) setStart((s) => ({ ...s, [id]: 30 }));
    setPicked((p) => ({ ...p, [id]: on }));
  };

  async function run() {
    if (chosen.length < 2) { setError("Pick at least two disruptions."); return; }
    if (chosen.length > MAX) { setError(`Pick up to ${MAX}.`); return; }
    const badSize = chosen.find((it) => size[it.id]?.mode === "custom" &&
      !(Number(size[it.id].pct) >= 1 && Number(size[it.id].pct) <= 100 && Number(size[it.id].weeks) >= 1 && Number(size[it.id].weeks) <= 52));
    if (badSize) { setError(`${badSize.label}: supply lost must be 1 to 100% and the length 1 to 52 weeks.`); return; }
    setBusy(true); setError(""); setSkipped([]); setResult(null); setProgress("Placing the disruptions on your network");
    const dem = parse(await readText(files?.demand));
    const base = dem.map((r) => String(r.Date || r.date || "").slice(0, 10)).filter(Boolean).sort()[0] || new Date().toISOString().slice(0, 10);
    const layers = []; const miss = [];
    for (const it of chosen) {
      const when = addDays(base, Number(start[it.id] || 0));
      if (it.kind === "file") {
        layers.push({ key: "file", label: it.label, rows: it.rows, lanes: [], window: {} });
      } else if (it.kind === "trigger") {
        const sz = size[it.id];
        const params = sz?.mode === "custom" ? { ...(it.params || {}), supply_reduction_pct: Number(sz.pct) / 100, duration_weeks: Number(sz.weeks) } : undefined;
        const r = await buildLayer({ key: it.key, params, startDate: when, files, apiBase });
        if (r.ok) layers.push({ ...r.layer, label: `${r.layer.label}${sizeSuffix(it, sz)}` }); else miss.push(`${it.label}: ${r.message}`);
      } else {
        try {
          const sz = size[it.id];
          const body = sz?.mode === "custom"
            ? { variant: "custom", custom: { production: Number(sz.pct), days: Number(sz.weeks) * 7 }, start_date: when }
            : { variant: sz?.mode || "reported", start_date: when };
          const resp = await fetch(`${apiBase}/api/scenarios/replays/${it.key}`, { method: "POST", headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
          const b = await resp.json();
          if (resp.ok && b.status === "ok" && b.disruptions?.length) layers.push(layerFromReplay({ ...b, key: it.key, title: `${it.label}${sizeSuffix(it, sz)}` }));
          else miss.push(`${it.label}: ${b?.note || (b?.errors || [])[0] || "does not reach your network"}`);
        } catch { miss.push(`${it.label}: could not reach the replay service`); }
      }
    }
    setSkipped(miss);
    if (layers.length < 2) { setBusy(false); setProgress(""); setError("Fewer than two of these reach your network, so there is nothing to layer."); return; }

    const fd = new FormData();
    [["demand", files?.demand], ["locations", files?.locations], ["processes", files?.processes], ["bom", files?.bom],
     ["location_materials", files?.locationMaterials], ["lanes", files?.lanes], ["unit_prices", files?.unitPrices]]
      .forEach(([k, f]) => { if (f) fd.append(k, f, `${k}.csv`); });
    fd.append("layers", JSON.stringify(layers.map((l) => ({ label: l.label, rows: l.rows, lanes: l.lanes, window: l.window }))));
    let job;
    try {
      const r = await fetch(`${apiBase}/api/scenario/stack`, { method: "POST", headers: { Authorization: `Bearer ${token()}` }, body: fd });
      const b = await r.json();
      if (!r.ok) { setBusy(false); setProgress(""); setError(b.message || "Could not start the runs."); return; }
      job = b.job;
    } catch { setBusy(false); setProgress(""); setError("Could not reach the server."); return; }

    setProgress(job.progress);
    for (;;) {
      await new Promise((res) => setTimeout(res, 3000));
      if (!live.current) return;
      let j;
      try { j = (await (await fetch(`${apiBase}/api/scenario/stack/${job.id}`, { headers: { Authorization: `Bearer ${token()}` } })).json()).job; } catch { continue; }
      if (!j) continue;
      if (j.status === "running") { setProgress(j.progress); continue; }
      setBusy(false); setProgress("");
      if (j.status !== "done") { setError(j.message || "The runs failed. Try again."); return; }
      setResult(j);
      try { localStorage.setItem("forc_layer_last", JSON.stringify({ result: j, picked, start, size, at: Date.now() })); } catch { /* storage unavailable or full */ }
      const name = `Layered disruptions: ${layers.map((l) => l.label).join(" + ")}`;
      onRunCombined?.({
        name, demandAdjustments: [], inventoryPolicies: [],
        disruptionScenarios: layers.flatMap((l) => l.rows.map((r) => ({ ...r, _layer: undefined }))),
        laneAdjustments: layers.flatMap((l) => l.lanes || []),
        stack: { labels: layers.map((l) => l.label), solos: j.solos, together: j.together, verdict: j.verdict, response: j.response },
      });
      return;
    }
  }

  const visible = showAll ? items : items.filter((i, n) => n < 6 || picked[i.id]);
  const v = result?.verdict;
  const fmt = v?.metric === "revenue" ? money : units;
  const tag = (t) => ({ "Real event": "rgba(139,92,246,0.18)", "Early warning": "rgba(245,158,11,0.18)", "Your file": "rgba(46,196,166,0.18)" }[t]);

  return (
    <div className="bg-slate-800/40 border border-slate-700 rounded-lg p-4 mb-6">
      <p className="text-sm font-semibold text-white">Layered disruptions</p>
      <p className="text-xs text-slate-400 mt-1 mb-3">Tick two or more, choose how big each is and when it starts. FOR-C runs each one alone and all of them together, then shows what the overlap costs.</p>
      {!files?.demand && (
        <p className="text-xs text-amber-300 mb-3">
          {netState === "loading" ? "Loading your network from the Control Tower..."
            : netState === "none" ? "No network is loaded in the Control Tower yet. Load one there, or upload files under Simulation Inputs."
            : "Could not load your network. Upload files under Simulation Inputs, or check the network in the Control Tower."}
        </p>
      )}
      <div className="border border-slate-700 rounded-md divide-y divide-slate-700">
        {listLoading && !items.length && (
          <p className="px-3 py-3 text-xs text-slate-400 animate-pulse" data-testid="layers-loading">Loading disruptions: your network file, real events that reach your sites, and Early Warning scenarios...</p>
        )}
        {visible.map((it) => (
          <label key={it.id} className="flex items-center gap-3 px-3 py-2 text-xs cursor-pointer hover:bg-slate-800/60">
            <input type="checkbox" checked={!!picked[it.id]} onChange={() => toggle(it.id)} disabled={busy} />
            <span className="flex-1 min-w-0">
              <span className={picked[it.id] ? "text-slate-100 font-semibold" : "text-slate-200"}>{String(it.label).replace(/\s+\u2014\s+/g, ": ")}</span>
              <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] text-slate-200" style={{ background: tag(it.tag) }}>{it.tag}</span>
              {it.sub && <span className="block text-slate-400 text-[11px]">{it.sub}</span>}
              {picked[it.id] && size[it.id]?.mode === "custom" && (
                <span className="flex items-center gap-1.5 mt-1 text-[11px] text-slate-300" onClick={(e) => e.stopPropagation()}>
                  <input type="number" min="1" max="100" value={size[it.id].pct} disabled={busy}
                    onChange={(e) => setSize((s) => ({ ...s, [it.id]: { ...s[it.id], pct: e.target.value } }))}
                    className="w-14 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-100" />
                  % of supply lost for
                  <input type="number" min="1" max="52" value={size[it.id].weeks} disabled={busy}
                    onChange={(e) => setSize((s) => ({ ...s, [it.id]: { ...s[it.id], weeks: e.target.value } }))}
                    className="w-12 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-100" />
                  weeks
                </span>
              )}
            </span>
            {it.kind !== "file" && (
              <select value={size[it.id]?.mode || baseSize(it).mode} disabled={busy} onClick={(e) => e.stopPropagation()}
                onChange={(e) => { const mode = e.target.value; setSize((s) => ({ ...s, [it.id]: { ...(s[it.id] || baseSize(it)), mode } })); if (!picked[it.id]) toggle(it.id); }}
                title="How big this disruption is" className="w-40 px-2 py-1 rounded-md bg-slate-900 border border-slate-700 text-slate-200 text-[11px]">
                {it.kind === "replay"
                  ? (it.variants || []).map((v) => <option key={v.key} value={v.key}>{v.label}</option>)
                  : <option value="default">As set</option>}
                {canCustom(it) && <option value="custom">Custom...</option>}
              </select>
            )}
            {it.kind === "file" ? <span className="text-[11px] text-slate-500 w-32 text-right">Dates from file</span> : (
              <select value={start[it.id] || 0} onChange={(e) => setStart((s) => ({ ...s, [it.id]: Number(e.target.value) }))} disabled={busy}
                onClick={(e) => e.stopPropagation()} className="w-32 px-2 py-1 rounded-md bg-slate-900 border border-slate-700 text-slate-200 text-[11px]">
                {STARTS.map(([d, l]) => <option key={d} value={d}>{l}</option>)}
              </select>
            )}
          </label>
        ))}
        {items.length > 6 && (
          <button type="button" onClick={() => setShowAll((s) => !s)} className="w-full text-left px-3 py-2 text-[11px] text-slate-400 hover:text-slate-200">
            {showAll ? "Show fewer" : `Show ${items.length - visible.length} more`}
          </button>
        )}
      </div>
      <div className="flex items-center justify-end gap-3 mt-3">
        {error && <span className="text-xs text-red-300">{error}</span>}
        {busy && <span className="text-xs text-slate-300">{progress}...</span>}
        <button type="button" onClick={run} disabled={busy} className="px-3 py-1.5 rounded-md font-semibold bg-lime-400 hover:bg-lime-300 text-slate-900 text-xs disabled:opacity-50">
          {busy ? "Running..." : `Run separately and together${chosen.length >= 2 ? ` (up to ${chosen.length + 4} runs)` : ""}`}
        </button>
      </div>
      {skipped.length > 0 && <ul className="mt-2 text-[11px] text-amber-300 list-disc pl-5">{skipped.map((s) => <li key={s}>Left out: {s}</li>)}</ul>}
      {v && (
        <div className="mt-4 border border-slate-700 rounded-md p-3">
          <p className="text-[11px] text-slate-400 mb-2">{v.metric === "revenue" ? "Revenue at risk" : "Demand not met"}</p>
          <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
            {result.solos.map((s) => (
              <div key={s.label} className="bg-slate-900/60 rounded-md p-2">
                <p className="text-[11px] text-slate-400 truncate" title={s.label}>{s.label} alone</p>
                <p className="text-base font-semibold text-slate-100">{fmt(s[v.metric])}</p>
              </div>
            ))}
            <div className="bg-slate-900/60 rounded-md p-2">
              <p className="text-[11px] text-slate-400">All together</p>
              <p className="text-base font-semibold text-slate-100">{fmt(v.together)}</p>
            </div>
            {(() => {
              const worst = Math.max(...result.solos.map((x) => x[v.metric] || 0));
              const added = Math.max(0, (v.together || 0) - worst);
              return (
                <div className="rounded-md p-2" style={{ background: added > 0 ? "rgba(239,68,68,0.15)" : "rgba(46,196,166,0.12)" }}>
                  <p className="text-[11px]" style={{ color: added > 0 ? "#fca5a5" : "#5eead4" }}>Added by layering</p>
                  <p className="text-base font-semibold" style={{ color: added > 0 ? "#fca5a5" : "#5eead4" }}>+{fmt(added)}</p>
                  <p className="text-[10px] text-slate-400">over the worst one alone{v.effect > 0 ? `, and ${fmt(v.effect)} more than the sum` : ""}</p>
                </div>
              );
            })()}
          </div>
          <p className="text-xs text-slate-200 mt-2">{v.text}</p>
          {result.response && (
            <div className="mt-3 rounded-md p-3" style={{ background: "rgba(159,214,58,0.07)", border: "1px solid rgba(159,214,58,0.3)" }}>
              <p className="text-[11px] uppercase tracking-wide mb-1" style={{ color: "#9FD63A" }}>Best way through</p>
              <p className="text-xs text-slate-100">{result.response.text}</p>
              {result.response.options?.length > 0 && (
                <table className="w-full mt-2 text-[11px] text-slate-300">
                  <thead><tr className="text-slate-500 text-left"><th className="font-normal">Extra stock</th><th className="font-normal">{v.metric === "revenue" ? "Revenue at risk" : "Demand not met"}</th><th className="font-normal">Loss avoided</th>
                    {result.response.priced && <><th className="font-normal">Carrying cost</th><th className="font-normal">Net gain</th></>}<th className="font-normal">On-time</th></tr></thead>
                  <tbody>
                    <tr><td>None</td><td>{fmt(v.together)}</td><td>-</td>{result.response.priced && <><td>-</td><td>-</td></>}<td>{result.together.service?.toFixed(1)}%</td></tr>
                    {result.response.options.map((o) => (
                      <tr key={o.days} className={result.response.best?.days === o.days ? "text-lime-300 font-semibold" : ""}>
                        <td>{o.days} days{result.response.best?.days === o.days ? " (recommended)" : ""}</td><td>{fmt(o.left)}</td><td>{Math.round(o.pct)}%</td>
                        {result.response.priced && <><td>{money(o.cost)}</td><td>{money(o.net)}</td></>}<td>{o.service?.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {result.response.best?.stock?.length > 0 && (
                <p className="text-[11px] text-slate-400 mt-2">Extra stock: {result.response.best.stock.slice(0, 6).map((x) => `${x.units.toLocaleString()} ${nice(x.part)} at ${nice(x.plant)}`).join("; ")}{result.response.best.stock.length > 6 ? "..." : ""}.
                  {result.response.priced ? " Carrying cost = extra units x unit cost x your carrying rate (Cost settings on Decision briefs) x the days the stock is held." : ""}</p>
              )}
              {result.response.proposal_id && (
                <p className="text-[11px] mt-1" style={{ color: "#9FD63A" }}>Sent to Safety Stock as a proposed target{result.response.until ? (result.response.first_end && result.response.first_end !== result.response.until
                    ? `; each part steps down when its own disruption ends (${dayLabel(result.response.first_end)} to ${dayLabel(result.response.until)})`
                    : `, held until ${dayLabel(result.response.until)} when the disruptions end`) : ""}. Accept it there to raise the floors for these parts.
                  <button type="button" onClick={() => { try { localStorage.setItem("forc_ct_view", "safetystock"); } catch { /* storage unavailable */ } if (window.__FORC_SWITCHVIEW) window.__FORC_SWITCHVIEW("control"); }}
                    className="ml-2 rounded-md px-3 py-1 text-[12px] font-semibold" style={{ background: "#9FD63A", color: "#020617" }}>Review in Safety Stock</button></p>
              )}
            </div>
          )}
          <p className="text-[11px] text-slate-500 mt-1">The combined run also loads into Verdict and Details. On-time delivery: {result.solos.map((s) => `${s.label} ${s.service?.toFixed(1)}%`).join(", ")}; together {result.together.service?.toFixed(1)}%.</p>
        </div>
      )}
    </div>
  );
}

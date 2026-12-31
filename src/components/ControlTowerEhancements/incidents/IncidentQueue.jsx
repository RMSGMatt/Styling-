/**
 * Admin: headlines and Federal Register notices offered for the Live Incidents map. Nothing shows on the map until it is
 * approved here. Approving can adjust the title, place, dates and type; the entry then shows from its start to its end.
 * A supplier-site event (plant fire, outage, flood) can also be listed on Early Warning, matched to each user's network.
 */
import React, { useEffect, useState } from "react";
import { getApiBase } from "../../../config/apiBase";

const headers = () => ({ Authorization: `Bearer ${localStorage.getItem("token") || ""}`, "Content-Type": "application/json" });
const KINDS = ["other", "strike", "tariff", "export_control", "sanction", "port_closure", "contract_expiry"];
// Early Warning component categories and event types (match incidents.py CATEGORY_LABEL and EW_TYPES)
const EW_CATS = [["mem", "Memory"], ["mcu", "MCUs"], ["pwr", "Power semis"], ["pas", "Passives"], ["pcb", "PCBs"],
  ["con", "Connectors"], ["har", "Harnesses"], ["sol", "Solenoids, relays"], ["mot", "Motors"], ["hou", "Housings"]];
const EW_TYPES = ["fire", "explosion", "outage", "flood", "storm", "quake", "cyberattack", "other"];
const FILTERS = [
  { id: "pending", label: "Waiting" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
  { id: "expired", label: "Expired" },
  { id: "all", label: "All" },
];

async function load(status) {
  const r = await fetch(`${getApiBase()}/api/admin/incident-candidates?status=${status}`, { headers: headers() });
  if (!r.ok) throw new Error(r.status === 403 ? "Admins only." : `HTTP ${r.status}`);
  return r.json();
}

async function review(id, action, entry, note) {
  const r = await fetch(`${getApiBase()}/api/admin/incident-candidates/${id}/review`, {
    method: "POST", headers: headers(), body: JSON.stringify({ action, entry, note }),
  });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b.error || `HTTP ${r.status}`);
  return b.candidate;
}

async function rejectDuplicates() {
  const r = await fetch(`${getApiBase()}/api/admin/incident-candidates/reject-duplicates`, { method: "POST", headers: headers() });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b.error || `HTTP ${r.status}`);
  return b.rejected || 0;
}

async function lookupPlace(q) {
  const r = await fetch(`${getApiBase()}/api/admin/places?q=${encodeURIComponent(q || "")}`, { headers: headers() });
  if (!r.ok) return { match: null, suggestions: [] };
  return r.json();
}

const hasPin = (e) => e.lat !== undefined && e.lat !== null && e.lat !== "" && e.lon !== undefined && e.lon !== null && e.lon !== "";

function shortDate(s) {
  if (!s) return "";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? String(s).slice(0, 16) : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export default function IncidentQueue() {
  const [filter, setFilter] = useState("pending");
  const [rows, setRows] = useState([]);
  const [sources, setSources] = useState({});
  const [edits, setEdits] = useState({});
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(null);
  const [pins, setPins] = useState({});        // candidate id -> {label, how} or {missing: true}
  const [adjust, setAdjust] = useState({});    // candidate id -> show the latitude and longitude fields
  const [sugg, setSugg] = useState([]);

  const refresh = (f = filter) =>
    load(f).then((b) => { setRows(b.candidates || []); setSources(b.sources || {}); setErr(""); }).catch((e) => setErr(e.message));
  useEffect(() => { refresh(filter); }, [filter]);

  const entryOf = (c) => ({ ...(c.final || c.proposed || {}), ...(edits[c.id] || {}) });
  const setField = (id, k, v) => setEdits((e) => ({ ...e, [id]: { ...(e[id] || {}), [k]: v } }));
  const setEW = (c, k, v) => {
    const cur = entryOf(c).early_warning || { on: false, categories: [], type: "fire", radius_km: 3 };
    setField(c.id, "early_warning", { ...cur, [k]: v });
  };

  // Typing a place fills the pin from FOR-C's place, airport and country lists; no coordinates to type.
  async function placeTyped(c, value) {
    setField(c.id, "place", value);
    if ((value || "").trim().length >= 2) lookupPlace(value).then((b) => setSugg(b.suggestions || [])).catch(() => {});
  }
  async function placeDone(c) {
    const e = entryOf(c);
    const b = await lookupPlace(e.place).catch(() => ({ match: null }));
    const m = b.match;
    if (m) {
      setEdits((x) => ({ ...x, [c.id]: { ...(x[c.id] || {}), lat: m.lat, lon: m.lon, ...(e.country ? {} : { country: m.country }) } }));
      setPins((x) => ({ ...x, [c.id]: { label: m.label, how: m.how } }));
    } else {
      setPins((x) => ({ ...x, [c.id]: { missing: true } }));
    }
  }

  async function act(c, action) {
    setBusy(c.id);
    try {
      const got = await review(c.id, action, action === "approve" ? entryOf(c) : undefined, (edits[c.id] || {}).note || "");
      setRows((xs) => (filter === "all" ? xs.map((x) => (x.id === c.id ? got : x)) : xs.filter((x) => x.id !== c.id)));
      setErr("");
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(null);
    }
  }

  const dupCount = rows.filter((x) => x.duplicate_of && x.status === "pending").length;
  async function clearDuplicates() {
    try {
      await rejectDuplicates();
      setRows((xs) => (filter === "all" ? xs : xs.filter((x) => !(x.duplicate_of && x.status === "pending"))));
      setErr("");
    } catch (x) {
      setErr(x.message);
    }
  }

  const failing = Object.entries(sources).filter(([, v]) => v && v.ok === false);
  // Only feeds that have kept nothing for a week or more (Dec 31, 2026); quiet-today feeds are in source health
  const silent = Object.entries(sources).filter(([, v]) => v && v.ok && v.silent && v.long_silent);
  const [showHealth, setShowHealth] = useState(false);
  const num = (v) => (v === undefined || v === null ? "" : v);

  return (
    <div className="bg-white border border-[#E5ECE7] rounded-3xl shadow-sm overflow-hidden">
      <div className="p-6 border-b border-[#E5ECE7]">
        <div className="text-xs uppercase tracking-widest text-gray-400">Live incidents</div>
        <div className="text-lg sm:text-xl font-bold text-[#1D625B] mt-2">Candidates for the map</div>
        <p className="text-sm text-gray-600 mt-1">
          Headlines with an action (attack, strike, fire, takes effect) and a place or asset, and Federal Register notices with
          an effective date. Approved entries show on the Live Incidents map from their start to their end date.
        </p>
        {failing.length > 0 && (
          <div className="text-sm text-amber-700 mt-2">
            Feeds not responding: {failing.map(([k, v]) => `${k} (${v.error || "error"})`).join("; ")}
          </div>
        )}
        {silent.length > 0 && (
          <div className="text-sm text-amber-700 mt-1">
            Feeds working but keeping nothing for a week or more: {silent.map(([k, v]) => `${k} (${v.silent_reason || "nothing kept"})`).join("; ")}
          </div>
        )}
        <button type="button" onClick={() => setShowHealth((x) => !x)} className="mt-2 text-xs text-[#1D625B] underline">
          {showHealth ? "Hide source health" : "Show source health"}
        </button>
        {showHealth && (
          <div className="mt-2 overflow-x-auto">
            <table className="text-xs text-gray-700 w-full">
              <thead>
                <tr className="text-left text-gray-400">
                  <th className="pr-3 py-1">Source</th><th className="pr-3">Last success</th><th className="pr-3">Raw</th>
                  <th className="pr-3">In window</th><th className="pr-3">Kept</th><th className="pr-3">Newest item</th><th>Status</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(sources).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => (
                  <tr key={k} className="border-t border-[#E5ECE7] align-top">
                    <td className="pr-3 py-1 font-medium">{k}</td>
                    <td className="pr-3">{v.last_success ? new Date(v.last_success).toLocaleString() : "never"}</td>
                    <td className="pr-3">{num(v.raw)}</td>
                    <td className="pr-3">{num(v.in_window)}</td>
                    <td className="pr-3">{num(v.kept ?? v.items)}</td>
                    <td className="pr-3">{v.newest_item ? shortDate(v.newest_item) : ""}</td>
                    <td>
                      {v.ok === false ? <span className="text-red-600">{v.error || "error"}</span>
                        : v.ok === null ? <span className="text-gray-400">{v.error || "off"}</span>
                        : v.silent ? <span className="text-amber-700">{v.silent_reason}</span> : (v.note || "ok")}
                      {(v.dropped_samples || []).length > 0 && (
                        <div className="text-gray-400 mt-0.5">Dropped as not relevant: {v.dropped_samples.join(" | ")}</div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="text-xs text-gray-400 mt-1">Counts are from the last fetch and reset when the server restarts.</div>
          </div>
        )}
        {err && <div className="mt-2 text-sm text-red-600">{err}</div>}
      </div>
      <div className="px-6 pt-4 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" onClick={() => setFilter(f.id)}
            className={"text-sm rounded-xl px-3 py-1.5 border " + (filter === f.id ? "bg-[#1D625B] text-white border-[#1D625B]" : "bg-white text-gray-700 border-[#E5ECE7] hover:bg-[#F9FAF9]")}>
            {f.label}
          </button>
        ))}
        {dupCount > 0 && (
          <button type="button" onClick={clearDuplicates}
                  className="ml-auto text-sm rounded-xl px-3 py-1.5 border bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100">
            Reject marked duplicates ({dupCount})
          </button>
        )}
        <button type="button" onClick={() => refresh()} className={(dupCount > 0 ? "" : "ml-auto ") + "text-sm rounded-xl px-3 py-1.5 border bg-white text-gray-700 border-[#E5ECE7] hover:bg-[#F9FAF9]"}>Refresh</button>
      </div>
      <div className="p-6 space-y-3">
        {!rows.length && <div className="text-sm text-gray-500">Nothing here.</div>}
        {rows.map((c) => {
          const e = entryOf(c);
          const m = c.matched || {};
          const locked = c.status !== "pending";
          const inp = "text-sm border border-[#E5ECE7] rounded-xl px-2 py-1";
          return (
            <div key={c.id} className="border border-[#E5ECE7] rounded-2xl p-4">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-xs font-semibold border rounded-lg px-2 py-0.5 bg-gray-50 text-gray-600 border-gray-200">
                  {c.kind === "notice" ? "Notice" : c.kind === "official" ? "Official" : "Headline"}
                </span>
                {c.link ? <a href={c.link} target="_blank" rel="noopener noreferrer" className="font-semibold text-gray-900 hover:underline">{c.title}</a>
                  : <span className="font-semibold text-gray-900">{c.title}</span>}
                {c.duplicate_of && !locked && (
                  <span className="text-xs font-semibold border rounded-lg px-2 py-0.5 bg-amber-50 text-amber-800 border-amber-200">Likely duplicate of #{c.duplicate_of}</span>
                )}
                {!locked && !hasPin(e) && (
                  <span className="text-xs font-semibold border rounded-lg px-2 py-0.5 bg-amber-50 text-amber-700 border-amber-200">Needs a place</span>
                )}
                <span className="ml-auto text-xs text-gray-500">{c.source} · {shortDate(c.pub_date || c.created_at)}</span>
              </div>
              <div className="text-xs text-gray-500 mt-1">
                {m.effective_on ? `Effective ${m.effective_on}` : `Matched: ${(m.actions || []).join(", ")} + ${(m.places || []).join(", ")}`}
              </div>
              {m.description ? <div className="text-sm text-gray-600 mt-1 line-clamp-2">{m.description}</div> : null}
              {(m.also || []).length > 0 && (
                <div className="text-xs text-gray-600 mt-1">
                  Also reported by {m.also.length} more:{" "}
                  {m.also.map((a, i) => (
                    <span key={i}>
                      {i ? ", " : ""}
                      {a.link ? <a href={a.link} target="_blank" rel="noopener noreferrer" className="underline">{a.source || "source"}</a> : (a.source || "source")}
                    </span>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-2 md:grid-cols-6 gap-2 mt-3">
                <input disabled={locked} className={inp + " md:col-span-2"} value={e.title || ""} onChange={(x) => setField(c.id, "title", x.target.value)} placeholder="Map title" />
                <div className="md:col-span-2">
                  <input disabled={locked} className={inp + " w-full"} value={e.place || ""} list={`places-${c.id}`}
                    onChange={(x) => placeTyped(c, x.target.value)} onBlur={() => placeDone(c)}
                    placeholder="Place: port, city, airport code or country" />
                  <datalist id={`places-${c.id}`}>{sugg.map((g) => <option key={g.label} value={g.label} />)}</datalist>
                  <div className="text-xs mt-0.5">
                    {pins[c.id]?.missing ? <span className="text-amber-700">Place not found. Try a port, city, airport code or country.</span>
                      : pins[c.id] ? <span className="text-gray-500">Pinned: {pins[c.id].label}{pins[c.id].how === "country" ? " (rough position)" : ""}</span>
                      : hasPin(e) ? <span className="text-gray-500">Pinned</span>
                      : !locked ? <span className="text-amber-700">Needs a place</span> : null}
                    {!locked && (
                      <button type="button" className="ml-2 text-[#1D625B] underline" onClick={() => setAdjust((x) => ({ ...x, [c.id]: !x[c.id] }))}>
                        {adjust[c.id] ? "Hide pin" : "Adjust pin"}
                      </button>
                    )}
                  </div>
                </div>
                {adjust[c.id] && (
                  <>
                    <input disabled={locked} className={inp} value={e.lat ?? ""} onChange={(x) => setField(c.id, "lat", x.target.value)} placeholder="Latitude" />
                    <input disabled={locked} className={inp} value={e.lon ?? ""} onChange={(x) => setField(c.id, "lon", x.target.value)} placeholder="Longitude" />
                  </>
                )}
                <select disabled={locked} className={inp} value={e.kind || "other"} onChange={(x) => setField(c.id, "kind", x.target.value)}>
                  {KINDS.map((k) => <option key={k} value={k}>{k.replace("_", " ")}</option>)}
                </select>
                <label className="text-xs text-gray-500">Start
                  <input disabled={locked} type="date" className={inp + " w-full"} value={(e.start || "").slice(0, 10)} onChange={(x) => setField(c.id, "start", x.target.value)} />
                </label>
                <label className="text-xs text-gray-500">End (empty: 7 days; tariffs 14)
                  <input disabled={locked} type="date" className={inp + " w-full"} value={(e.end || "").slice(0, 10)} onChange={(x) => setField(c.id, "end", x.target.value)} />
                </label>
                <select disabled={locked} className={inp} value={e.alertlevel || "Orange"} onChange={(x) => setField(c.id, "alertlevel", x.target.value)}>
                  {["Orange", "Yellow", "Red"].map((k) => <option key={k} value={k}>{k}</option>)}
                </select>
                <input disabled={locked} className={inp + " md:col-span-3"} value={e.alert || ""} onChange={(x) => setField(c.id, "alert", x.target.value)} placeholder="One line for the map (optional)" />
              </div>
              {(() => {
                const ew = e.early_warning || {};
                if (locked && !ew.on) return null;
                return (
                  <div className="mt-3 border-t border-[#E5ECE7] pt-3">
                    <label className="text-sm text-gray-700 flex items-center gap-2">
                      <input type="checkbox" disabled={locked} checked={!!ew.on} onChange={(x) => setEW(c, "on", x.target.checked)} />
                      Also add to Early Warning
                      <span className="text-xs text-gray-500">(a fire, outage or flood at a supplier site; matched to each user's sites and parts)</span>
                    </label>
                    {ew.suggested && !locked ? (
                      <div className="text-xs mt-1" style={{ color: "#92400E" }}>
                        Filled in from the headline: check the company, type and parts before approving, or untick if this is not a supplier site.
                      </div>
                    ) : null}
                    {ew.on && (
                      <div className="grid grid-cols-2 md:grid-cols-6 gap-2 mt-2">
                        <input disabled={locked} className={inp + " md:col-span-2"} value={ew.company || ""} onChange={(x) => setEW(c, "company", x.target.value)} placeholder="Company or site" />
                        <select disabled={locked} className={inp} value={ew.type || "fire"} onChange={(x) => setEW(c, "type", x.target.value)}>
                          {EW_TYPES.map((k) => <option key={k} value={k}>{k}</option>)}
                        </select>
                        <label className="text-xs text-gray-500">Radius, km
                          <input disabled={locked} type="number" min="1" className={inp + " w-full"} value={ew.radius_km ?? 3} onChange={(x) => setEW(c, "radius_km", x.target.value)} />
                        </label>
                        <input disabled={locked} className={inp + " md:col-span-2"} value={ew.status || ""} onChange={(x) => setEW(c, "status", x.target.value)} placeholder="Status, e.g. Line 2 stopped; restart date not given" />
                        <div className="md:col-span-6 flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-700">
                          <span className="text-gray-500">Parts affected:</span>
                          {EW_CATS.map(([k, label]) => (
                            <label key={k} className="flex items-center gap-1">
                              <input type="checkbox" disabled={locked} checked={(ew.categories || []).includes(k)}
                                onChange={(x) => setEW(c, "categories", x.target.checked ? [...(ew.categories || []), k] : (ew.categories || []).filter((y) => y !== k))} />
                              {label}
                            </label>
                          ))}
                        </div>
                        <textarea disabled={locked} rows={2} className={inp + " md:col-span-6"} value={ew.summary || ""} onChange={(x) => setEW(c, "summary", x.target.value)}
                          placeholder="Summary for Early Warning: what happened and what it supplies (optional; the map line is used if empty)" />
                      </div>
                    )}
                  </div>
                );
              })()}
              <div className="flex flex-wrap items-center gap-2 mt-3">
                {c.review ? (
                  <span className="text-xs text-gray-500">
                    {c.review.action === "expire" ? "Expired automatically" : `${c.review.action === "approve" ? "Approved" : "Rejected"} by ${c.review.by}`} {shortDate(c.review.at)}{c.review.note ? `: ${c.review.note}` : ""}
                  </span>
                ) : null}
                <input disabled={locked} value={(edits[c.id] || {}).note || ""} onChange={(x) => setField(c.id, "note", x.target.value)}
                  placeholder="Note (optional)" className="ml-auto text-sm border border-[#E5ECE7] rounded-xl px-3 py-1.5 w-56" />
                <button type="button" disabled={busy === c.id || locked} onClick={() => act(c, "approve")}
                  className="text-sm rounded-xl px-3 py-1.5 bg-[#1D625B] text-white disabled:opacity-40">Approve</button>
                <button type="button" disabled={busy === c.id || locked} onClick={() => act(c, "reject")}
                  className="text-sm rounded-xl px-3 py-1.5 border border-[#E5ECE7] text-gray-700 disabled:opacity-40">Reject</button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Control Tower: "Your network" at a glance. Suppliers, plants and customers in columns, with the lanes between them
 * coloured by how they are doing in the loaded data. Built from the network snapshot (lanes, site health) and the
 * locations file (tier, country). Meant to open a demo: what the network is, before what is wrong with it.
 */
import React, { useEffect, useMemo, useState } from "react";

const COLORS = { bad: "#F87171", watch: "#F4A742", good: "#2EC4A6", none: "#64748B" };
const MUTED = "#94A3B8";
const nice = (s) => String(s || "");   // names as in the data, the same as every other screen
const token = () => { try { return localStorage.getItem("token") || localStorage.getItem("access_token") || ""; } catch { return ""; } };
const WORST = { bad: 3, watch: 2, good: 1 };
const worse = (a, b) => ((WORST[b] || 0) > (WORST[a] || 0) ? b : a);

function columnOf(type) {
  const t = String(type || "").toLowerCase();
  if (/dist/.test(t)) return "dist";
  if (/tier\s*1\b|tier1|plant|factory/.test(t)) return "plant";
  if (/oem|customer/.test(t)) return "cust";
  if (/tier|supplier|fab|pkg/.test(t)) return "sup";
  return null;
}

const COLS = [
  { key: "sup", title: "Suppliers" },
  { key: "dist", title: "Distributors" },
  { key: "plant", title: "Your plants" },
  { key: "cust", title: "Customers" },
];

export default function NetworkFlow({ snapshot, sites, apiBase }) {
  const [focus, setFocus] = useState(null);       // a node name
  const [hoverLane, setHoverLane] = useState(null);
  const [buffers, setBuffers] = useState({});    // plant -> [{sku, days}]
  const [open, setOpen] = useState(false);       // the view opens in a pop-up from a one-line bar

  useEffect(() => {
    if (!open) return undefined;
    const k = (e) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);

  useEffect(() => {
    let live = true;
    fetch(`${apiBase}/api/stock-targets`, { headers: { Authorization: `Bearer ${token()}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => {
        if (!live || !b) return;
        const out = {};
        Object.entries(b.accepted || {}).forEach(([k, v]) => {
          if (v.active === false) return;
          const [site, sku] = k.split("|");
          (out[site] = out[site] || []).push({ sku, days: v.buffer_days });
        });
        setBuffers(out);
      }).catch(() => {});
    return () => { live = false; };
  }, [apiBase, snapshot]);

  const g = useMemo(() => {
    const lanes = (snapshot?.lanes || []).filter((l) => l.from && l.to);
    if (!lanes.length) return null;
    const info = {};
    (sites || []).forEach((s) => { info[s.name] = s; });
    const health = { ...(snapshot?.sites?.facilities || {}), ...(snapshot?.sites?.suppliers || {}) };
    const nodes = {};
    const node = (name, roleCol) => {
      if (!nodes[name]) {
        const s = info[name] || {};
        const h = health[name] || {};
        nodes[name] = { name, col: columnOf(s.type) || roleCol, country: s.country || "", status: h.status || null, reason: h.reason || "", parts: new Set() };
      }
      return nodes[name];
    };
    lanes.forEach((l) => {
      const a = node(l.from, l.kind === "ship" ? "plant" : "sup");
      const b = node(l.to, l.kind === "ship" ? "cust" : "plant");
      (l.skus || []).forEach((k) => { a.parts.add(k); b.parts.add(k); });
      // Customers have no health of their own here: take the worst lane into them.
      if (b.col === "cust") { b.status = worse(b.status, l.status); if (l.status !== "good") b.reason = l.detail; }
    });
    // A distributor's own sites are DCs and its suppliers are vendors.
    const dist = snapshot?.network_type === "distributor";
    const cols = COLS.filter((c) => Object.values(nodes).some((n) => n.col === c.key))
      .map((c) => (dist && c.key === "plant" ? { ...c, title: "Your DCs" } : dist && c.key === "sup" ? { ...c, title: "Vendors" } : c));
    const rank = (n) => -(WORST[n.status] || 0);
    const byCol = Object.fromEntries(cols.map((c) => [c.key, Object.values(nodes).filter((n) => n.col === c.key).sort((x, y) => rank(x) - rank(y) || x.name.localeCompare(y.name))]));
    const W = 1100, NW = 200, NH = 50, GAP = 18, TOP = 34;
    const rows = Math.max(...cols.map((c) => byCol[c.key].length));
    const H = TOP + rows * (NH + GAP) + 6;
    const xs = cols.map((_, i) => (cols.length === 1 ? (W - NW) / 2 : i * ((W - NW) / (cols.length - 1))));
    cols.forEach((c, i) => {
      const list = byCol[c.key];
      const off = TOP + ((rows - list.length) * (NH + GAP)) / 2;
      list.forEach((n, j) => { n.x = xs[i]; n.y = off + j * (NH + GAP); });
    });
    const countries = new Set(byCol.sup?.map((n) => n.country).filter(Boolean) || []);
    const parts = new Set(); lanes.forEach((l) => (l.skus || []).forEach((k) => parts.add(k)));
    return { nodes, lanes, cols, xs, W, H, NW, NH, byCol, countries, parts };
  }, [snapshot, sites]);

  if (!g) return null;
  const { nodes, lanes, cols, xs, W, H, NW, NH, byCol, countries, parts } = g;
  const touches = (l) => !focus || l.from === focus || l.to === focus;
  const f = focus ? nodes[focus] : null;
  const fLanes = f ? lanes.filter((l) => l.from === f.name || l.to === f.name) : [];
  const n = (k) => (byCol[k] || []).length;
  const hl = hoverLane != null ? lanes[hoverLane] : null;

  const summary = (
    <>
      {n("sup")} supplier{n("sup") === 1 ? "" : "s"}{countries.size ? ` in ${countries.size} countr${countries.size === 1 ? "y" : "ies"}` : ""}
      {n("dist") ? ` → ${n("dist")} distributor${n("dist") === 1 ? "" : "s"}` : ""}
      {` → ${n("plant")} plant${n("plant") === 1 ? "" : "s"} → ${n("cust")} customer${n("cust") === 1 ? "" : "s"}`}
      {parts.size ? ` · ${parts.size} parts and products` : ""}
    </>
  );
  const bar = (
    <button type="button" id="tour-network" onClick={() => setOpen(true)} data-testid="network-flow-bar" className="mb-5 w-full rounded-xl text-left"
      style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", background: "#0B1419", border: "1px solid #1f3a2e", padding: "10px 14px", cursor: "pointer" }}>
      <span style={{ fontSize: 14, fontWeight: 700, color: "#9FD63A" }}>Your network</span>
      <span style={{ fontSize: 13, color: "#CBD5E1" }}>{summary}</span>
      <span style={{ marginLeft: "auto", fontSize: 12.5, fontWeight: 700, color: "#0B0F13", background: "#9FD63A", borderRadius: 8, padding: "5px 12px" }}>View network</span>
    </button>
  );
  if (!open) return bar;

  return (
    <>
    {bar}
    <div onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 70, background: "rgba(2,6,23,0.8)", display: "flex", justifyContent: "center", alignItems: "flex-start", padding: "40px 16px", overflowY: "auto" }}>
    <section onClick={(e) => e.stopPropagation()} className="rounded-xl" style={{ width: "min(1240px, 100%)", background: "#0B1419", border: "1px solid #1f3a2e", padding: 16 }} data-testid="network-flow">
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
        <h3 style={{ fontSize: 17, fontWeight: 700, color: "#9FD63A", margin: 0 }}>Your network</h3>
        <span style={{ fontSize: 13, color: "#E2E8F0" }}>{summary}</span>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close" style={{ order: 9, background: "transparent", border: 0, color: MUTED, fontSize: 20, cursor: "pointer", lineHeight: 1 }}>×</button>
        <span style={{ marginLeft: "auto", fontSize: 11.5, color: MUTED }}>
          <span style={{ color: COLORS.bad }}>●</span> problem <span style={{ color: COLORS.watch, marginLeft: 8 }}>●</span> watch <span style={{ color: COLORS.good, marginLeft: 8 }}>●</span> healthy · click a site to trace it
        </span>
      </div>

      <div style={{ overflowX: "auto", marginTop: 8 }}>
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", minWidth: 760, height: "auto", display: "block" }} onClick={() => setFocus(null)}>
          {cols.map((c, i) => (
            <text key={c.key} x={xs[i] + NW / 2} y={16} textAnchor="middle" fill={MUTED} fontSize="12" letterSpacing="1.5">{c.title.toUpperCase()}</text>
          ))}
          {lanes.map((l, i) => {
            const a = nodes[l.from], b = nodes[l.to];
            if (!a || !b || a.x == null || b.x == null) return null;
            const x1 = a.x + NW, y1 = a.y + NH / 2, x2 = b.x, y2 = b.y + NH / 2, mx = (x1 + x2) / 2;
            const on = touches(l);
            const c = COLORS[l.status] || COLORS.none;
            return (
              <path key={i} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} fill="none" stroke={c}
                strokeWidth={(hoverLane === i ? 2 : 1) * (1.2 + Math.min(3, (l.weight || 1) / 10))}
                strokeOpacity={on ? (l.status === "good" ? 0.45 : 0.9) : 0.07}
                style={{ cursor: "pointer" }}
                onMouseEnter={() => setHoverLane(i)} onMouseLeave={() => setHoverLane(null)} />
            );
          })}
          {Object.values(nodes).filter((x) => x.x != null).map((x) => {
            const c = COLORS[x.status] || COLORS.none;
            const dim = focus && focus !== x.name && !lanes.some((l) => (l.from === focus && l.to === x.name) || (l.to === focus && l.from === x.name));
            const buf = buffers[x.name];
            // Plants and suppliers say what is wrong (plants: or the buffer they hold); otherwise where they are.
            const short = x.status && x.status !== "good" && x.reason ? x.reason.split(";")[0].replace("lowest part has", "lowest cover").replace(" days of cover", " days").replace("PO(s)", "POs") : "";
            const why = x.col === "plant" ? short : x.col === "sup" && short ? `${x.country ? `${x.country} · ` : ""}${short}` : "";
            const sub = buf && x.col !== "sup" ? `+${Math.max(...buf.map((b) => b.days || 0))}d buffer on ${buf.length} part${buf.length === 1 ? "" : "s"}` : (why || x.country);
            return (
              <g key={x.name} transform={`translate(${x.x},${x.y})`} style={{ cursor: "pointer", opacity: dim ? 0.3 : 1 }}
                onClick={(e) => { e.stopPropagation(); setFocus(focus === x.name ? null : x.name); }}>
                <rect width={NW} height={NH} rx="9" fill="#0F1D22" stroke={c} strokeWidth={focus === x.name ? 2.5 : 1.4} />
                <circle cx={NW - 12} cy={12} r="4.5" fill={c} />
                <text x="12" y="21" fill="#E8F2EC" fontSize="13" fontWeight="700">{nice(x.name)}</text>
                <text x="12" y="38" fill={buf && x.col !== "sup" ? "#2EC4A6" : why ? c : MUTED} fontSize="11">{sub.length > 32 ? `${sub.slice(0, 31)}…` : sub}</text>
              </g>
            );
          })}
        </svg>
      </div>

      <div style={{ minHeight: 40, marginTop: 6, fontSize: 12.5, color: "#CBD5E1", lineHeight: 1.6 }}>
        {hl ? (
          <span><b style={{ color: "#E8F2EC" }}>{nice(hl.from)} → {nice(hl.to)}</b>{hl.skus?.length ? `: ${hl.skus.map(nice).join(", ")}` : ""} · <span style={{ color: COLORS[hl.status] }}>{hl.detail}</span></span>
        ) : f ? (
          <span>
            <b style={{ color: "#E8F2EC" }}>{nice(f.name)}</b>{f.country ? ` · ${f.country}` : ""}{f.reason ? <> · <span style={{ color: COLORS[f.status] || MUTED }}>{f.reason}</span></> : null}
            {f.col === "sup" && <> · supplies {[...new Set(fLanes.map((l) => nice(l.to)))].join(", ")} with {[...f.parts].map(nice).join(", ")}</>}
            {f.col === "plant" && <> · buys from {[...new Set(fLanes.filter((l) => l.to === f.name).map((l) => nice(l.from)))].join(", ")}; ships to {[...new Set(fLanes.filter((l) => l.from === f.name).map((l) => nice(l.to)))].join(", ")}</>}
            {f.col === "cust" && <> · supplied by {[...new Set(fLanes.map((l) => nice(l.from)))].join(", ")}</>}
            {buffers[f.name] && <> · <span style={{ color: "#2EC4A6" }}>buffers on {buffers[f.name].map((b) => nice(b.sku)).join(", ")}</span></>}
          </span>
        ) : (
          <span style={{ color: MUTED }}>Lanes are coloured by overdue supplier orders and past-due customer lines in the loaded data; thicker lanes carry more orders. Hover a lane for its parts.</span>
        )}
      </div>
    </section>
    </div>
    </>
  );
}

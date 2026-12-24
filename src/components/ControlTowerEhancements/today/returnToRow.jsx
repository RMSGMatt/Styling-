/**
 * Return to the same Today row (Dec 24, 2026). When the side panel sends the buyer to Early Warning, the Dashboard or
 * Simulate, it remembers the row here; those pages show a "Back to Today" bar, and Today reopens that row's panel.
 * Kept in sessionStorage for this tab only, for two hours. Written only in side panel mode, so with the panel switch off
 * nothing is stored and no bar appears.
 */
import React, { useEffect, useState } from "react";

const KEY = "forc_today_return";
const KEEP_MS = 2 * 60 * 60 * 1000;
const LIME = "#9FD63A";

export function setReturn(id, title) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ id, title, at: Date.now() })); } catch { /* storage unavailable */ }
  try { window.dispatchEvent(new Event("forc-today-return")); } catch { /* old browsers */ }
}

export function getReturn() {
  try {
    const r = JSON.parse(sessionStorage.getItem(KEY) || "null");
    if (!r || !r.id || Date.now() - (r.at || 0) > KEEP_MS) return null;
    return r;
  } catch { return null; }
}

export function clearReturn() {
  try { sessionStorage.removeItem(KEY); } catch { /* storage unavailable */ }
  try { window.dispatchEvent(new Event("forc-today-return")); } catch { /* old browsers */ }
}

// The bar on the page the buyer was sent to. onBack opens Today, which reopens the row.
export function BackToToday({ onBack }) {
  const [r, setR] = useState(getReturn);
  useEffect(() => {
    const on = () => setR(getReturn());
    window.addEventListener("forc-today-return", on);
    return () => window.removeEventListener("forc-today-return", on);
  }, []);
  if (!r) return null;
  return (
    <div role="region" aria-label="Back to Today"
         style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16, padding: "8px 12px", borderRadius: 10,
                  background: "rgba(159,214,58,0.10)", border: "1px solid rgba(159,214,58,0.45)", fontSize: 13.5, color: "#E2E8F0" }}>
      <button type="button" onClick={onBack}
              style={{ all: "unset", cursor: "pointer", color: LIME, fontWeight: 700 }}>
        ← Back to Today: {r.title || "your decision"}
      </button>
      <span style={{ flex: 1 }} />
      <button type="button" onClick={clearReturn} aria-label="Dismiss"
              style={{ all: "unset", cursor: "pointer", color: "#94A3B8", padding: "0 4px" }}>✕</button>
    </div>
  );
}

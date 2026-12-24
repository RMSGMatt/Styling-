/**
 * Side panel for a Today decision (Dec 24, 2026): the opened row's detail in a panel on the right, so the table stays in
 * view and the buyer decides without leaving Today. Behind its own per-account switch (GET /api/today returns
 * panel: true); with the switch off, rows open inline exactly as before.
 *
 * The panel holds the same pieces the inline row shows (action bar, Act panel, drill). Escape or the close button closes
 * it and returns focus to where it was opened from.
 */
import React, { useEffect, useRef, useState } from "react";

const LIME = "#9FD63A";
const MUTED = "#94A3B8";

export default function SidePanel({ open, title, subtitle, onClose, children }) {
  const head = useRef(null);
  const back = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;                    // the latest handler, without re-running the focus effect each render
  // Start below the app's top bar (title, sign out) rather than covering it (Dec 24, 2026): the content area's top edge.
  const [top, setTop] = useState(0);
  useEffect(() => {
    if (!open) return undefined;
    const measure = () => {
      const el = document.getElementById("ct-scroll");
      setTop(el ? Math.max(0, Math.round(el.getBoundingClientRect().top)) : 0);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    back.current = document.activeElement;
    head.current?.focus();
    const onKey = (e) => { if (e.key === "Escape") closeRef.current?.(); };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      try { back.current?.focus?.(); } catch { /* the opener may be gone after a reload */ }
    };
  }, [open]);
  if (!open) return null;
  return (
    <aside role="dialog" aria-modal="false" aria-labelledby="forc-panel-title" className="forc-side-panel"
           style={{ position: "fixed", top, right: 0, bottom: 0, width: "min(620px, 100vw, max(45vw, 420px))", zIndex: 60, background: "#0D181D",
                    borderLeft: "1px solid #22323A", boxShadow: "-12px 0 32px rgba(0,0,0,.35)", overflowY: "auto",
                    padding: "20px 22px 32px", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 14 }}>
      <style>{`.forc-side-panel :focus-visible{outline:2px solid #9FD63A !important;outline-offset:2px;border-radius:4px}
.forc-side-panel #forc-panel-title:focus, .forc-side-panel #forc-panel-title:focus-visible{outline:none !important}`}</style>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
        <div>
          <h2 id="forc-panel-title" ref={head} tabIndex={-1} style={{ margin: 0, fontSize: 20, fontWeight: 700, color: "#FFFFFF", outline: "none" }}>{title}</h2>
          {subtitle ? <div style={{ fontSize: 13, color: MUTED, marginTop: 4 }}>{subtitle}</div> : null}
        </div>
        <button type="button" onClick={onClose} aria-label="Close panel"
                style={{ flexShrink: 0, padding: "6px 10px", borderRadius: 8, background: "transparent", color: LIME, border: `1px solid ${LIME}`, cursor: "pointer", fontSize: 13, fontWeight: 700 }}>
          Close ✕
        </button>
      </div>
      {children}
    </aside>
  );
}

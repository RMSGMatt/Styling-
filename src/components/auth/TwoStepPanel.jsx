/** Account settings: turn two-step sign-in on or off, and replace recovery codes. */
import React, { useCallback, useEffect, useState } from "react";
import TwoStepSetup from "./TwoStepSetup";

export default function TwoStepPanel({ apiBase }) {
  const token = localStorage.getItem("token") || "";
  const [st, setSt] = useState(null);
  const [mode, setMode] = useState(null);   // null | "setup" | "off" | "codes"
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  const [codes, setCodes] = useState(null);

  const load = useCallback(() => {
    fetch(`${apiBase}/auth/mfa`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null)).then(setSt).catch(() => setSt(null));
  }, [apiBase, token]);
  useEffect(() => { load(); }, [load]);

  const post = async (path) => {
    setMsg("");
    const r = await fetch(`${apiBase}${path}`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                                                 body: JSON.stringify({ code: code.trim() }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { setMsg(d.message || "That didn't work."); return null; }
    return d;
  };

  const box = { background: "rgba(2,6,23,0.45)", border: "1px solid rgba(148,163,184,0.25)", borderRadius: 12, padding: 16, color: "#E8F2EC" };
  const btn = { background: "#9FD63A", color: "#111B21", border: 0, borderRadius: 6, padding: "7px 12px", fontWeight: 700, cursor: "pointer", fontSize: 13 };
  const ghost = { background: "transparent", color: "#CBD5E1", border: "1px solid rgba(148,163,184,0.4)", borderRadius: 6, padding: "7px 12px", cursor: "pointer", fontSize: 13 };
  const input = { border: "1px solid rgba(148,163,184,0.4)", borderRadius: 6, padding: 7, background: "rgba(2,6,23,0.6)", color: "#E8F2EC", width: 160, letterSpacing: 2 };

  if (!st) return null;
  return (
    <section style={box}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
        <div style={{ fontWeight: 700, fontSize: 16 }}>Two-step sign-in</div>
        <span style={{ fontSize: 11, fontWeight: 700, borderRadius: 4, padding: "1px 6px", background: st.enabled ? "#2EC4A6" : "#64748B", color: "#111B21" }}>
          {st.enabled ? "ON" : "OFF"}
        </span>
        {st.required && <span style={{ fontSize: 12, color: "#94A3B8" }}>Required by your organization</span>}
      </div>
      <div style={{ fontSize: 13, color: "#94A3B8", marginBottom: 12 }}>
        {st.enabled
          ? `Sign-in asks for a code from your authenticator app. ${st.recovery_left} recovery code${st.recovery_left === 1 ? "" : "s"} left.`
          : "Add a code from an authenticator app to every sign-in, so a stolen password alone can't open your account."}
      </div>

      {mode === "setup" ? (
        <TwoStepSetup dark apiBase={apiBase} token={token} onCancel={() => setMode(null)} onDone={() => { setMode(null); load(); }} />
      ) : codes ? (
        <div style={{ display: "grid", gap: 8 }}>
          <div style={{ fontSize: 13, color: "#94A3B8" }}>New recovery codes. The old ones no longer work. Save these now.</div>
          <div style={{ fontFamily: "monospace", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>{codes.map((c) => <span key={c}>{c}</span>)}</div>
          <button type="button" style={btn} onClick={() => { setCodes(null); load(); }}>Done</button>
        </div>
      ) : mode ? (
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <input style={input} placeholder={mode === "off" ? "Code or recovery code" : "Current code"} value={code} onChange={(e) => setCode(e.target.value)} />
          <button type="button" style={btn} onClick={async () => {
            const d = await post(mode === "off" ? "/auth/mfa/disable" : "/auth/mfa/recovery-codes");
            if (!d) return;
            setCode(""); setMode(null);
            if (d.recovery_codes) setCodes(d.recovery_codes); else load();
          }}>{mode === "off" ? "Turn off" : "Get new codes"}</button>
          <button type="button" style={ghost} onClick={() => { setMode(null); setMsg(""); setCode(""); }}>Cancel</button>
        </div>
      ) : st.enabled ? (
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" style={ghost} onClick={() => setMode("codes")}>New recovery codes</button>
          {!st.required && <button type="button" style={ghost} onClick={() => setMode("off")}>Turn off</button>}
        </div>
      ) : (
        <button type="button" style={btn} onClick={() => setMode("setup")}>Turn on</button>
      )}
      {msg && <div style={{ color: "#F87171", fontSize: 13, marginTop: 8 }}>{msg}</div>}
    </section>
  );
}

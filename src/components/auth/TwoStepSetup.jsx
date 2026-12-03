/**
 * Two-step sign-in setup: scan a QR code with an authenticator app, confirm a first code, save the recovery codes.
 * Used from the sign-in page (with a setup ticket, when the organization requires it) and from account settings
 * (with the signed-in session). onDone receives the server's final response (it includes a session token when
 * setup started from sign-in).
 */
import React, { useEffect, useState } from "react";

const LIGHT = { ink: "#111B21", muted: "#475569", box: "#F8FAFC", line: "#CBD5E1", btn: "#1D625B", btnInk: "#FFFFFF", err: "#B91C1C" };
const DARK = { ink: "#E8F2EC", muted: "#94A3B8", box: "rgba(2,6,23,0.45)", line: "rgba(148,163,184,0.3)", btn: "#9FD63A", btnInk: "#111B21", err: "#F87171" };

export default function TwoStepSetup({ apiBase, token, ticket, onDone, onCancel, dark = false }) {
  const c = dark ? DARK : LIGHT;
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [saved, setSaved] = useState(false);

  const call = async (path, body) => {
    const res = await fetch(`${apiBase}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ ...(ticket ? { mfa_token: ticket } : {}), ...(body || {}) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.message || `Request failed (${res.status})`);
    return data;
  };

  useEffect(() => {
    let live = true;
    call("/auth/mfa/setup").then((d) => live && setSetup(d)).catch((e) => live && setErr(e.message));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const confirm = async () => {
    setErr("");
    setBusy(true);
    try {
      setDone(await call("/auth/mfa/enable", { code }));
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const download = () => {
    const text = `FOR-C recovery codes\nEach code works once. Keep them somewhere safe, away from your phone.\n\n${done.recovery_codes.join("\n")}\n`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = "FOR-C-recovery-codes.txt";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const btn = { background: c.btn, color: c.btnInk, border: 0, borderRadius: 6, padding: "8px 14px", fontWeight: 700, cursor: "pointer" };
  const link = { background: "none", border: 0, color: c.muted, textDecoration: "underline", cursor: "pointer", fontSize: 13 };

  if (done) {
    return (
      <div style={{ color: c.ink, display: "grid", gap: 10 }}>
        <div style={{ fontWeight: 700 }}>Two-step sign-in is on.</div>
        <div style={{ fontSize: 13, color: c.muted }}>
          Save these recovery codes. Each one works once if you lose your phone. They will not be shown again.
        </div>
        <div style={{ fontFamily: "monospace", fontSize: 14, background: c.box, border: `1px solid ${c.line}`, borderRadius: 6, padding: 10,
                      display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
          {done.recovery_codes.map((r) => <span key={r}>{r}</span>)}
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" style={{ ...btn, background: "transparent", color: c.ink, border: `1px solid ${c.line}` }} onClick={download}>Download</button>
          <label style={{ fontSize: 13, color: c.muted, display: "flex", gap: 6, alignItems: "center" }}>
            <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I have saved these codes
          </label>
        </div>
        <button type="button" style={{ ...btn, opacity: saved ? 1 : 0.5 }} disabled={!saved} onClick={() => onDone?.(done)}>Continue</button>
      </div>
    );
  }

  return (
    <div style={{ color: c.ink, display: "grid", gap: 10 }}>
      <div style={{ fontSize: 13, color: c.muted }}>
        1. Open an authenticator app (Microsoft Authenticator, Google Authenticator or 1Password) and scan this code.
      </div>
      {setup ? (
        <img alt="QR code for your authenticator app" style={{ width: 180, height: 180, justifySelf: "center", background: "#fff", borderRadius: 6 }}
             src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(setup.qr_svg)}`} />
      ) : !err && <div style={{ fontSize: 13, color: c.muted }}>Preparing…</div>}
      {setup && (
        <div style={{ fontSize: 12, color: c.muted }}>
          Can't scan? Enter this key instead: <span style={{ fontFamily: "monospace", color: c.ink, wordBreak: "break-all" }}>{setup.secret.replace(/(.{4})/g, "$1 ").trim()}</span>
        </div>
      )}
      <div style={{ fontSize: 13, color: c.muted }}>2. Enter the 6-digit code the app shows.</div>
      <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} placeholder="123456"
             onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
             onKeyDown={(e) => { if (e.key === "Enter" && code.length === 6) confirm(); }}
             style={{ border: `1px solid ${c.line}`, borderRadius: 6, padding: 8, fontSize: 18, letterSpacing: 4, textAlign: "center", background: c.box, color: c.ink }} />
      {err && <div style={{ color: c.err, fontSize: 13 }}>{err}</div>}
      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <button type="button" style={{ ...btn, opacity: code.length === 6 && !busy ? 1 : 0.5 }} disabled={code.length !== 6 || busy} onClick={confirm}>
          {busy ? "Checking…" : "Turn on"}
        </button>
        {onCancel && <button type="button" style={link} onClick={onCancel}>Cancel</button>}
      </div>
    </div>
  );
}

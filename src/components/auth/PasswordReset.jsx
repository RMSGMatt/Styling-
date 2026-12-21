// Password reset (Dec 21, 2026, item 52): ask for a link by email, then set a new password from the link.
// Accounts with two-step sign-in also enter their authenticator or recovery code.
import React, { useEffect, useState } from "react";
import axios from "axios";

const INPUT = "border border-slate-600 bg-slate-900 text-slate-100 placeholder-slate-500 w-full p-2 mb-3 rounded";
const BUTTON = "w-full bg-[#9CF700] text-[#020617] font-semibold py-2 rounded hover:brightness-110 disabled:opacity-50";

async function post(url, body) {
  try {
    return (await axios.post(url, body, { headers: { "Content-Type": "application/json" } })).data || {};
  } catch (err) {
    throw new Error(err?.response?.data?.message || "Could not reach FOR-C. Try again in a minute.");
  }
}

export function ForgotPassword({ apiBase, initialEmail, onBack }) {
  const [email, setEmail] = useState(initialEmail || "");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState("");
  const [error, setError] = useState("");

  const send = async () => {
    if (!email.trim()) { setError("Enter the email you sign in with."); return; }
    setBusy(true); setError("");
    try {
      const r = await post(`${apiBase}/auth/forgot`, { email: email.trim() });
      setSent(r.message || "If that email has a FOR-C account, we sent a link to reset the password.");
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  return (
    <div>
      <h2 className="text-2xl font-bold text-center mb-4">Reset your password</h2>
      {sent ? (
        <div className="text-sm text-slate-300 mb-4" data-testid="reset-sent">
          {sent} Check your spam folder if it has not arrived in a few minutes.
        </div>
      ) : (
        <>
          <div className="text-sm text-slate-400 mb-3">Enter the email you sign in with and we will send you a link to set a new password.</div>
          <input type="email" autoFocus placeholder="Email Address" value={email} className={INPUT}
                 onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") send(); }} />
          {error && <div className="text-red-400 text-sm mb-2">{error}</div>}
          <button onClick={send} disabled={busy} className={BUTTON}>{busy ? "Sending..." : "Send reset link"}</button>
        </>
      )}
      <div className="mt-4 text-xs text-center text-slate-400">
        Lost your authenticator app too? <a className="text-lime-300 hover:underline" href="mailto:support@for-c.com?subject=FOR-C%20password%20reset">Email support</a>.
      </div>
      <div className="mt-3 text-sm text-center">
        <button className="text-lime-300 hover:underline" onClick={onBack}>Back to sign in</button>
      </div>
    </div>
  );
}

export function SetNewPassword({ apiBase, token, onDone, onBack, onNewLink }) {
  const [check, setCheck] = useState(null);      // null while checking, then { ok, needs_code, message }
  const [code, setCode] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    post(`${apiBase}/auth/reset/check`, { token })
      .then((r) => { if (live) setCheck(r); })
      .catch((e) => { if (live) setCheck({ ok: false, message: e.message }); });
    return () => { live = false; };
  }, [apiBase, token]);

  const save = async () => {
    if (pw.length < 8) { setError("Use at least 8 characters."); return; }
    if (pw !== pw2) { setError("The two passwords do not match."); return; }
    if (check?.needs_code && !code.trim()) { setError("Enter the code from your authenticator app."); return; }
    setBusy(true); setError("");
    try {
      const r = await post(`${apiBase}/auth/reset`, { token, password: pw, code: code.trim() });
      onDone(r.message || "Password updated. Sign in with your new password.");
    } catch (e) { setError(e.message); setBusy(false); }
  };

  return (
    <div>
      <h2 className="text-2xl font-bold text-center mb-4">Set a new password</h2>
      {check === null && <div className="text-sm text-slate-400 mb-3">Checking your link...</div>}
      {check && !check.ok && <div className="text-sm text-red-400 mb-3">{check.message}</div>}
      {check?.ok && (
        <>
          {check.needs_code && (
            <>
              <div className="text-sm text-slate-400 mb-2">Your account uses two-step sign-in. Enter the 6-digit code from your authenticator app, or a recovery code.</div>
              <input autoFocus autoComplete="one-time-code" placeholder="123456" value={code} onChange={(e) => setCode(e.target.value)}
                     className={`${INPUT} text-center tracking-widest text-lg`} />
            </>
          )}
          <input type="password" autoComplete="new-password" placeholder="New password (8 or more characters)" value={pw}
                 onChange={(e) => setPw(e.target.value)} className={INPUT} autoFocus={!check.needs_code} />
          <input type="password" autoComplete="new-password" placeholder="New password again" value={pw2}
                 onChange={(e) => setPw2(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(); }} className={INPUT} />
          {error && <div className="text-red-400 text-sm mb-2">{error}</div>}
          <button onClick={save} disabled={busy} className={BUTTON}>{busy ? "Saving..." : "Set new password"}</button>
        </>
      )}
      <div className="mt-4 text-sm text-center">
        <button className="text-lime-300 hover:underline" onClick={check && !check.ok ? onNewLink : onBack}>
          {check && !check.ok ? "Ask for a new link" : "Back to sign in"}
        </button>
      </div>
    </div>
  );
}

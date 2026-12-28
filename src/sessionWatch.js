// An expired or broken sign-in, noticed on any server answer (Dec 27, 2026). Pages kept retrying with the dead token,
// so the Control Tower sat on "Connecting to your network data" for good; now the app signs out and the sign-in page
// says why. Only answers to requests that carried a token count, so a page without one never signs anyone out.

export const SESSION_EXPIRED_EVENT = "forc:session-expired";
export const SESSION_EXPIRED_FLAG = "forc_session_expired";

/** True for the server's answer to a request with a token that the token is expired or unreadable. */
export function isDeadSession(status, body) {
  const msg = String((body && (body.msg || body.message || body.error)) || "").toLowerCase();
  if (status === 401) return /expired|revoked/.test(msg);
  if (status === 422) return /signature|segments|decod|invalid token|not enough/.test(msg);
  return false;
}

let fired = false;
export function reportDeadSession() {
  if (fired) return;
  fired = true;
  try { sessionStorage.setItem(SESSION_EXPIRED_FLAG, "1"); } catch { /* storage unavailable */ }
  try { window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT)); } catch { /* old browsers */ }
}
/** After a fresh sign-in, so a later expiry is reported again. */
export function resetSessionWatch() { fired = false; }

function hadToken(input, init) {
  try {
    const h = (init && init.headers) || (input && input.headers);
    if (!h) return false;
    const v = typeof h.get === "function" ? h.get("Authorization") : (h.Authorization || h.authorization);
    return /^Bearer\s+\S+/.test(String(v || ""));
  } catch { return false; }
}

export function installSessionWatch() {
  if (typeof window === "undefined" || !window.fetch || window.fetch.__forcWatched) return;
  const orig = window.fetch.bind(window);
  const watched = async (input, init) => {
    const res = await orig(input, init);
    if ((res.status === 401 || res.status === 422) && hadToken(input, init)) {
      res.clone().json().then((b) => { if (isDeadSession(res.status, b)) reportDeadSession(); }).catch(() => {});
    }
    return res;
  };
  watched.__forcWatched = true;
  window.fetch = watched;
}

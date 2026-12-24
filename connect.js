"use strict";
/* connect.html: links the "Trade on Chart" extension of this browser to the signed-in TradingMath account.
   The extension opens this page with a one-time number in the address and runs a small script here. That script says hello with the same number;
   only then can a key be made, and only when the person presses Connect. */
(function () {
  const el = id => document.getElementById(id), state = (location.hash.match(/^#([a-f0-9]{32})$/) || [])[1] || "";
  let hello = null, email = "", googleId = "", googleUp = false;
  const show = id => ["wait", "none", "in", "ok", "done"].forEach(x => { el("s_" + x).hidden = x !== id; });
  const say = (t, bad) => { el("msg").textContent = t || ""; el("msg").className = "bk-msg" + (bad ? " bad" : ""); };
  async function api(path, body) {
    try {
      const r = await fetch("api/" + path, { method: body === undefined ? "GET" : "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-TM": "1" }, body: body === undefined ? undefined : JSON.stringify(body) });
      return await r.json();
    } catch (e) { return { ok: false, error: "Could not reach the server. Check your connection." }; }
  }
  const tell = m => window.postMessage(Object.assign({ tm: "toc-connect", state }, m), location.origin);

  async function account() {
    const r = await api("me.php");
    if (!r.ok) { show("in"); say(r.error || "Accounts are not available right now.", true); return; }
    googleId = r.googleClientId || googleId;
    if (!r.signedIn) { show("in"); google(); return; }
    email = r.email; el("who").textContent = el("who2").textContent = email;
    el("cnt").textContent = hello.trades === 1 ? "1 closed trade from this browser will be added." : hello.trades ? hello.trades + " closed trades from this browser will be added." : "This browser has no closed trades yet.";
    show("ok");
  }
  function google() {
    if (!googleId || googleUp) return;
    const s = document.createElement("script"); s.src = "https://accounts.google.com/gsi/client"; s.async = true;
    s.onload = () => {
      if (!window.google || !google_ok()) return;
      window.google.accounts.id.initialize({ client_id: googleId, ux_mode: "popup", auto_select: false, callback: async resp => {
        say("Signing you in…"); const r = await api("google_login.php", { credential: resp.credential }); say(r.ok ? "" : r.error || "Google sign-in failed.", !r.ok); if (r.ok) account(); } });
      window.google.accounts.id.renderButton(el("g"), { type: "standard", theme: "outline", size: "large", text: "continue_with", width: 300 });
      el("g").hidden = el("or").hidden = false; googleUp = true;
    };
    document.head.appendChild(s);
  }
  const google_ok = () => !!(window.google.accounts && window.google.accounts.id);

  el("send").onclick = async () => {
    const m = el("em").value.trim(); if (!m) { say("Enter your email address.", true); return; }
    el("send").disabled = true; say("Sending…"); const r = await api("request_otp.php", { email: m }); el("send").disabled = false;
    if (!r.ok) { say(r.error + (r.retryAfter ? " (try again in " + r.retryAfter + " seconds)" : ""), true); return; }
    el("cw").hidden = false; el("send").textContent = "Send a new code"; el("send").className = "btn btn-ghost"; say("We emailed a 6-digit code to " + m + ". Check spam if you do not see it."); el("code").focus();
  };
  el("ver").onclick = async () => { const r = await api("verify_otp.php", { email: el("em").value.trim(), code: el("code").value }); if (!r.ok) { say(r.error, true); return; } say(""); el("code").value = ""; account(); };
  el("em").onkeydown = e => { if (e.key === "Enter") el("send").click(); }; el("code").onkeydown = e => { if (e.key === "Enter") el("ver").click(); };
  el("other").onclick = async () => { await api("logout.php", {}); say(""); account(); };
  el("go").onclick = async () => {
    el("go").disabled = true; say("Connecting…"); const r = await api("ext_connect.php", {}); el("go").disabled = false;
    if (!r.ok) { say(r.error || "Could not connect. Try again.", true); return; }
    tell({ do: "key", key: r.key, email: r.email });
  };
  window.addEventListener("message", e => {
    const d = e.data || {}; if (e.source !== window || e.origin !== location.origin || d.toc !== "toc-connect" || !state || d.state !== state) return;
    if (d.do === "hello" && !hello) { hello = { trades: Math.max(0, d.trades | 0) }; account(); }
    if (d.do === "saved") { say(""); show("done"); }
    if (d.do === "no") say("The extension did not accept this. Press Connect in the panel again.", true);
  });
  if (state) tell({ do: "ready" });
  setTimeout(() => { if (!hello) show("none"); }, 2500);
})();

/* Trade on Chart - licence dashboard. Uses the same sign-in as the rest of TradingMath (api/request_otp.php, api/verify_otp.php),
   then api/license_admin.php, which refuses every call unless the signed-in email is on the server's admin list. */
"use strict";
const el = id => document.getElementById(id);
const api = async (url, body) => {
  const r = await fetch(url, { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json", "X-TM": "1" }, body: JSON.stringify(body || {}) });
  let j = null; try { j = await r.json(); } catch (_) { /* not json */ }
  if (!j) throw new Error("The server did not answer.");
  if (!j.ok) throw new Error(j.error || ("HTTP " + r.status));
  return j;
};
const msg = (id, text, bad) => { const e = el(id); e.textContent = text || ""; e.className = "msg " + (bad ? "bad" : "good"); };

/* ---------- sign-in (email + 6-digit code, same flow as the main site) ---------- */
let myEmail = "";
el("bSend").onclick = async () => {
  const email = el("em").value.trim(); if (!email) return;
  el("bSend").disabled = true;
  try { await api("api/request_otp.php", { email }); myEmail = email; el("s2").hidden = false; msg("signMsg", "Code sent. Check " + email + "."); el("co").focus(); }
  catch (e) { msg("signMsg", e.message, true); }
  finally { el("bSend").disabled = false; }
};
el("bVerify").onclick = async () => {
  const code = el("co").value.trim(); if (!code) return;
  el("bVerify").disabled = true;
  try { await api("api/verify_otp.php", { email: myEmail, code }); await boot(); }
  catch (e) { msg("signMsg", e.message, true); }
  finally { el("bVerify").disabled = false; }
};
el("bOut").onclick = async e => { e.preventDefault(); await api("api/logout.php").catch(() => {}); location.reload(); };

/* ---------- the dashboard itself ---------- */
function fmtDate(ms) { return ms ? new Date(ms).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "Never"; }
function fmtWhen(ms) { if (!ms) return "Never"; const d = Math.round((Date.now() - ms) / 86400000); return d <= 0 ? "Today" : d === 1 ? "Yesterday" : d + " days ago"; }

async function refresh() {
  const { licenses } = await api("api/license_admin.php", { action: "list" });
  el("empty").hidden = licenses.length > 0;
  el("list").innerHTML = licenses.map(row => {
    const devRows = row.devices.map(d => `<div class="dev">PC seen ${fmtWhen(d.lastSeen)}${d.note ? " - " + d.note.replace(/[<>&]/g, "") : ""} - <a href="#" data-rm-dev="${d.id}" data-lic="${row.id}">remove</a></div>`).join("") || `<div class="dev">No PC yet</div>`;
    return `<tr data-id="${row.id}">
      <td><input type="text" value="${(row.label || "").replace(/"/g, "&quot;")}" data-edit="label" style="min-width:140px"></td>
      <td>${row.hasCode
        ? `<button class="ghost" data-act="reveal" style="padding:4px 8px;font-size:12px">Copy code</button>`
        : `<span class="dev">Not saved - delete and recreate</span>`}</td>
      <td><span class="pill ${row.active ? "on" : "off"}">${row.active ? "On" : "Off"}</span><br><button class="ghost" data-act="toggle" style="margin-top:6px;padding:4px 8px;font-size:12px">${row.active ? "Turn off" : "Turn on"}</button></td>
      <td><input type="number" min="1" max="20" value="${row.maxDevices}" data-edit="maxDevices" style="width:60px"></td>
      <td><input type="date" value="${row.expiresAt ? new Date(row.expiresAt).toISOString().slice(0, 10) : ""}" data-edit="expiresAt" style="width:140px"></td>
      <td>${devRows}</td>
      <td><button class="bad ghost" data-act="delete" style="padding:4px 8px;font-size:12px">Delete</button></td>
    </tr>`;
  }).join("");
}

el("bCreate").onclick = async () => {
  el("bCreate").disabled = true;
  try {
    const expInput = el("nExp").value, expiresAt = expInput ? new Date(expInput + "T23:59:59").getTime() : 0;
    const r = await api("api/license_admin.php", { action: "create", label: el("nLabel").value.trim(), maxDevices: +el("nMax").value || 1, expiresAt });
    el("genCode").textContent = r.code; el("newCode").hidden = false;
    el("nLabel").value = ""; el("nExp").value = "";
    await refresh();
  } catch (e) { alert(e.message); }
  finally { el("bCreate").disabled = false; }
};
el("bCopy").onclick = async () => { try { await navigator.clipboard.writeText(el("genCode").textContent); el("bCopy").textContent = "Copied"; setTimeout(() => el("bCopy").textContent = "Copy", 1200); } catch (_) { /* select it by hand */ } };

el("list").addEventListener("click", async e => {
  const rmDev = e.target.closest("[data-rm-dev]");
  if (rmDev) { e.preventDefault(); if (!confirm("Remove this PC? It will need the code checked again (and a free seat) to work there.")) return; await api("api/license_admin.php", { action: "removeDevice", id: +rmDev.dataset.lic, deviceId: +rmDev.dataset.rmDev }); return refresh(); }
  const btn = e.target.closest("button[data-act]"); if (!btn) return;
  const id = +btn.closest("tr").dataset.id;
  if (btn.dataset.act === "toggle") { const on = btn.textContent.trim() === "Turn on"; await api("api/license_admin.php", { action: "toggle", id, active: on }); return refresh(); }
  if (btn.dataset.act === "delete") { if (!confirm("Delete this code for good? Nobody will be able to use it again.")) return; await api("api/license_admin.php", { action: "delete", id }); return refresh(); }
  if (btn.dataset.act === "reveal") {
    btn.disabled = true;
    try {
      const r = await api("api/license_admin.php", { action: "reveal", id });
      try { await navigator.clipboard.writeText(r.code); btn.textContent = "Copied"; } catch (_) { btn.textContent = r.code; }     // clipboard blocked: show it instead, so it can be selected by hand
    } catch (e) { alert(e.message); }
    finally { setTimeout(() => { btn.textContent = "Copy code"; btn.disabled = false; }, 2000); }
  }
});
el("list").addEventListener("change", async e => {
  const inp = e.target.closest("[data-edit]"); if (!inp) return;
  const id = +inp.closest("tr").dataset.id, field = inp.dataset.edit;
  if (field === "label") await api("api/license_admin.php", { action: "setLabel", id, label: inp.value.trim() });
  if (field === "maxDevices") await api("api/license_admin.php", { action: "setLimit", id, maxDevices: +inp.value || 1 });
  if (field === "expiresAt") await api("api/license_admin.php", { action: "setExpiry", id, expiresAt: inp.value ? new Date(inp.value + "T23:59:59").getTime() : 0 });
});

async function boot() {
  try {
    await refresh();
    el("sign").hidden = true; el("app").hidden = false; el("who").textContent = myEmail || "(signed in)";
  } catch (e) {
    el("sign").hidden = false; el("app").hidden = true;
    msg("signMsg", /not allowed/i.test(e.message) ? "This account cannot manage licences." : e.message, true);
  }
}
boot();

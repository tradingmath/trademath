"use strict";
/* ══════════════ SETTINGS ══════════════
   The Settings page is STAGED: its controls only edit a draft. Nothing is saved or applied until the user
   presses "Save changes" and confirms. getAppSettings() always returns what is actually saved. */

const ACCENT_NAMES = ["navy", "amber", "blue", "purple", "monochrome", "vermilion", "emerald", "tangerine", "teal", "indigo", "rose", "bronze"];   // the colours that are offered
const BASE_THEMES  = ["midnight", "oled"];
function getAppSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem("tm_settings") || "{}"); } catch(e) {}
  if (!s || typeof s !== "object" || Array.isArray(s)) s = {};
  // A colour or theme saved by an older version that is no longer offered falls back to the default.
  if (s.accentColor && !ACCENT_NAMES.includes(s.accentColor)) s.accentColor = "navy";   // "gold" was the old default, so it becomes the new one; gold itself is now "amber"
  if (s.baseTheme && !BASE_THEMES.includes(s.baseTheme)) s.baseTheme = "midnight";
  return s;
}
// For state that is NOT on the Settings page (lot size, level, options toggle). Page settings go through commitSettings().
function saveSetting(key, value) {
  const s = getAppSettings(); s[key] = value;
  tmSet("tm_settings", s);
}
/* Two starter rules, shown only until the list is first saved. Once someone edits it (even down to nothing) their list is kept as it is. */
const DEFAULT_CHECKLIST = ["Stop-loss and target are decided before I enter", "Risk on this trade is within my per-trade limit"];
function getChecklistItems() {
  try {
    const raw = localStorage.getItem("tm_checklist");
    if (raw === null) return DEFAULT_CHECKLIST.slice();
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v : [];
  } catch(e) { return DEFAULT_CHECKLIST.slice(); }
}
function saveChecklistItems(items) {
  tmSet("tm_checklist", items);
}
const esc = t => String(t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ── draft state for controls that are not plain inputs ── */
let draftBase = "midnight", draftAccent = "navy", draftChecklist = [], draftStrategies = [], draftRR = [2, 3, 5];
const RR_PRESETS = [1, 1.5, 2, 3, 5], RR_MAX = 5;
const rrParse = v => { const a = [...new Set(String(v == null ? "" : v).split(",").map(Number).filter(n => n >= 0.1 && n <= 50))].sort((x, y) => x - y).slice(0, RR_MAX); return a.length ? a : [2, 3, 5]; };
const BASE_NAMES  = { midnight: "Midnight", oled: "OLED Black" };
const paletteName = c => { const el = document.querySelector('.palette-card[data-color="' + c + '"] .palette-name'); return el ? el.textContent : c; };
const onOff       = v => v ? "On" : "Off";
const positive    = (id, fb) => { const v = parseFloat($(id).value); return v > 0 ? v : fb; };
const nonNeg      = (id, fb) => { const v = parseFloat($(id).value); return isNaN(v) || v < 0 ? fb : v; };
const rupees      = v => "₹" + Number(v).toLocaleString("en-IN");

/* One row per setting on the page: how to read the draft, how to fill the control, the default, and how to show it. */
const SETTINGS_FIELDS = [
  { scope: "settings", key: "darkMode",    label: "Dark mode",           fb: true,       get: () => $("tog_dark").checked,                 set: v => { $("tog_dark").checked = v; }, fmt: onOff },
  { scope: "settings", key: "baseTheme",   label: "Dark terminal theme", fb: "midnight", get: () => draftBase,                              set: v => { draftBase = v; },            fmt: v => BASE_NAMES[v] || v },
  { scope: "settings", key: "accentColor", label: "Accent colour",       fb: "navy",     get: () => draftAccent,                            set: v => { draftAccent = v; },          fmt: paletteName },
  { scope: "settings", key: "quickLog",    label: "One-click quick log", fb: true,       get: () => $("tog_quick_log").checked,            set: v => { $("tog_quick_log").checked = v; }, fmt: onOff },
  { scope: "settings", key: "strategies", label: "My strategies", fb: "",             get: () => draftStrategies.join("|"),            set: v => { draftStrategies = v ? String(v).split("|").filter(Boolean) : []; renderStrategySettings(); }, fmt: v => (v ? v.split("|").length : 0) + " strateg" + ((v ? v.split("|").length : 0) === 1 ? "y" : "ies") },
  { scope: "settings", key: "rrRows",     label: "Risk-reward rows",    fb: "2,3,5",    get: () => draftRR.join(","),                     set: v => { draftRR = rrParse(v); renderRRSettings(); }, fmt: v => String(v).split(",").map(x => "1:" + x).join(", ") },
  { scope: "settings", key: "showFees",    label: "Include estimated fees", fb: false,     get: () => $("tog_show_fees").checked,            set: v => { $("tog_show_fees").checked = v; }, fmt: onOff },
  { scope: "settings", key: "country",     label: "Country",             fb: (window.TM_REGION ? TM_REGION.key : "IN"), get: () => $("s_country").value, set: v => { $("s_country").value = v; }, fmt: v => (TM_REGION.list[v] ? TM_REGION.list[v].name : v) },
  { scope: "settings", key: "currency",    label: "Currency",            fb: (window.TM_REGION ? TM_REGION.cur : "INR"), get: () => $("s_currency").value, set: v => { $("s_currency").value = v; }, fmt: v => (TM_REGION.curName[v] || v) + " (" + v + ")" },
  { scope: "settings", key: "tradeStocks", label: "Trade stocks",        fb: true,       get: () => $("tog_stocks").checked,               set: v => { $("tog_stocks").checked = v; },   fmt: onOff },
  { scope: "settings", key: "tradeFno",    label: "Trade F&O",           fb: true,       get: () => $("tog_fno").checked,                  set: v => { $("tog_fno").checked = v; },      fmt: onOff },
  { scope: "settings", key: "tradeCrypto", label: "Trade crypto",        fb: true,       get: () => $("tog_crypto").checked,               set: v => { $("tog_crypto").checked = v; },   fmt: onOff },
  { scope: "settings", key: "brokerage",   label: "Brokerage per order", fb: 20,         get: () => Math.min(nonNeg("s_brokerage", 20), 10000),             set: v => { $("s_brokerage").value = v; },   fmt: v => "₹" + v },
  { scope: "settings", key: "gstPct",      label: "GST",                 fb: 18,         get: () => Math.min(nonNeg("s_gst_pct", 18), 100),               set: v => { $("s_gst_pct").value = v; },     fmt: v => v + "%" },
  { scope: "settings", key: "cryptoTaker",   label: "Crypto taker fee",      fb: 0.05, get: () => nonNeg("s_cry_taker", 0.05),  set: v => { $("s_cry_taker").value = v; }, fmt: v => v + "%" },
  { scope: "settings", key: "cryptoGst",     label: "GST on crypto fees",    fb: 18,   get: () => nonNeg("s_cry_gst", 18),      set: v => { $("s_cry_gst").value = v; },   fmt: v => v + "%" },
  { scope: "settings", key: "cryptoFunding", label: "Funding per 8 hours",   fb: 0.01, get: () => nonNeg("s_cry_fund", 0.01),   set: v => { $("s_cry_fund").value = v; },  fmt: v => v + "%" },
  { scope: "settings", key: "cryptoMmr",     label: "Maintenance margin",    fb: 0.5,  get: () => nonNeg("s_cry_mmr", 0.5),     set: v => { $("s_cry_mmr").value = v; },   fmt: v => v + "%" },
  { scope: "alert",    key: "anchor", label: "Beep aligned to",    get: () => +$("alert_anchor").value,          set: v => { $("alert_anchor").value = String(v); }, fmt: v => +v === 0 ? "Clock (:00)" : +v === -1 ? "Crypto (UTC)" : "NSE candles (9:15)" },
  { scope: "alert",    key: "lead",   label: "Beep before close",  get: () => +$("alert_lead").value,            set: v => { $("alert_lead").value = String(v); },   fmt: v => +v ? v + " sec early" : "At the close" },
  { scope: "alert",    key: "sound",  label: "Beep sound",         get: () => $("alert_sound").value,            set: v => { $("alert_sound").value = v; },         fmt: v => (tmAlert.SOUNDS[v] || {}).label || v },
  { scope: "alert",    key: "vol",    label: "Beep volume",        get: () => +$("alert_vol").value,             set: v => { $("alert_vol").value = v; },           fmt: v => v + "%" },
  { scope: "alert",    key: "hours",  label: "Beep only in market hours", get: () => $("alert_hours").checked,   set: v => { $("alert_hours").checked = v; },    fmt: onOff },
  { scope: "checklist", key: "checklist", label: "Pre-trade checklist", get: () => JSON.stringify(draftChecklist), set: () => {}, fmt: v => JSON.parse(v).length + " item(s)" },
];

function savedOf(f) {
  if (f.scope === "alert")     return tmAlert.getConfig()[f.key];
  if (f.scope === "checklist") return JSON.stringify(getChecklistItems());
  const v = getAppSettings()[f.key];
  return v != null ? v : f.fb;
}
function changes() {
  return SETTINGS_FIELDS.map(f => ({ f, from: savedOf(f), to: f.get() })).filter(c => String(c.from) !== String(c.to));
}

/* Highlight the choices in the draft (this never applies a theme; only a confirmed save does). */
function paintChoices() {
  document.querySelectorAll(".palette-card").forEach(c => c.classList.toggle("active", c.dataset.color === draftAccent));
  document.querySelectorAll(".theme-preset-btn").forEach(b => b.classList.toggle("active", (b.dataset.base || "midnight") === draftBase));
}
function renderChecklistSettings() {
  const el = $("settings_checklist");
  if (!el) return;
  if (!draftChecklist.length) {
    el.innerHTML = `<div style="font-size:12px;color:var(--fg3);padding:8px 0">No items yet. Add your pre-trade rules below.</div>`;
    return;
  }
  el.innerHTML = draftChecklist.map((item, i) => `
    <div class="chk-item">
      <div class="chk-box checked" style="cursor:default">✓</div>
      <span class="chk-label">${esc(item)}</span>
      <button class="chk-del" onclick="deleteChecklistItem(${i})" title="Remove">✕</button>
    </div>`).join("");
}
function renderRRSettings() {
  const el = $("rr_chips"); if (!el) return;
  const customs = draftRR.filter(v => !RR_PRESETS.includes(v));
  el.innerHTML = RR_PRESETS.map(v => `<button type="button" class="chip${draftRR.includes(v) ? " on" : ""}" data-rr="${v}" aria-pressed="${draftRR.includes(v)}">1 : ${v}</button>`).join("") +
    customs.map(v => `<button type="button" class="chip on" data-rr="${v}" aria-pressed="true" title="Remove this row">1 : ${v} ✕</button>`).join("");
  $("rr_count").textContent = draftRR.length + " of " + RR_MAX + " rows";
}
function rrToggle(v) {
  const has = draftRR.includes(v);
  if (has && draftRR.length === 1) { showToast("Keep at least one row."); return; }
  if (!has && draftRR.length >= RR_MAX) { showToast("Up to " + RR_MAX + " rows. Turn one off first."); return; }
  draftRR = (has ? draftRR.filter(x => x !== v) : draftRR.concat(v)).sort((a, b) => a - b);
  renderRRSettings(); refreshDirty();
}
function renderStrategySettings() {
  const el = $("settings_strategies");
  if (!el) return;
  el.innerHTML = draftStrategies.length
    ? draftStrategies.map((t, i) => `<span class="tag-chip active" style="cursor:default">${esc(t)} <button type="button" class="chk-del" aria-label="Remove ${esc(t)}" onclick="deleteStrategy(${i})" style="margin-left:4px">✕</button></span>`).join("")
    : `<div style="font-size:12px;color:var(--fg3);padding:4px 0">No strategies yet. Add the ones you trade below.</div>`;
}
function deleteStrategy(i) { draftStrategies.splice(i, 1); renderStrategySettings(); refreshDirty(); }
function deleteChecklistItem(i) {
  draftChecklist.splice(i, 1);
  renderChecklistSettings();
  refreshDirty();
}

function refreshDirty() {
  const n = changes().length;
  $("set_status").textContent = n ? `● ${n} unsaved change${n === 1 ? "" : "s"}` : "All changes saved";
  $("set_status").classList.toggle("dirty", n > 0);
  $("set_save").disabled = $("set_discard").disabled = !n;
  document.querySelector('.tab-btn[data-tab="settings"]').classList.toggle("dirty", n > 0);
}

/* The fee warning and the "past trades" tools appear only while the fee switch is on. */
function syncFeeUI() {
  const on = $("tog_show_fees").checked;
  $("fee_warn").hidden = !on; $("fee_tools").hidden = !on;
  $("fees_settings").classList.toggle("fees-off", !on);                              // dim the rate fields while fees are off
  document.querySelectorAll("#fees_settings .fee-group input").forEach(i => { i.disabled = !on; });
}
/* Fill every control from what is saved (page load, and Discard). */
function populateForm() {
  SETTINGS_FIELDS.forEach(f => {
    if (f.scope === "checklist") draftChecklist = getChecklistItems().slice();
    else f.set(savedOf(f));
  });
  paintChoices(); renderChecklistSettings(); refreshDirty(); syncFeeUI();
}
(function fillCountries() {                                           // the Country list in Settings
  const el = document.getElementById("s_country"); if (!el || !window.TM_REGION) return;
  el.innerHTML = Object.keys(TM_REGION.list).map(k => `<option value="${k}">${TM_REGION.list[k].name}</option>`).join("");
  const cu = document.getElementById("s_currency");
  if (cu) cu.innerHTML = Object.keys(TM_REGION.currencies).map(k => `<option value="${k}">${TM_REGION.curName[k]} (${k})</option>`).join("");
  el.addEventListener("change", () => { if (cu && TM_REGION.list[el.value]) { cu.value = TM_REGION.list[el.value].code; cu.dispatchEvent(new Event("change", { bubbles: true })); } });   // picking a country also picks its usual currency
})();

/* Apply what is saved to the running app (page load). */
function loadSettings() {
  const s = getAppSettings();
  if ($("i_lot")) $("i_lot").value = rememberedLot();
  if ($("i_fx"))  $("i_fx").value  = rememberedFx();
  if ($("i_lev")) $("i_lev").value = s.cryptoLev > 0 ? s.cryptoLev : DEFAULT_CRYPTO_LEV;
  if ($("i_clot") && s.cryptoLot > 0) $("i_clot").value = s.cryptoLot;
  if ($("i_cap") && s.defaultCap)  $("i_cap").value = s.defaultCap;
  if ($("i_rsk") && s.defaultRisk) $("i_rsk").value = s.defaultRisk;
  if ($("i_rr")  && s.defaultRR)   $("i_rr").value  = s.defaultRR;
  if (s.defaultLev) setLeverage(s.defaultLev);
  applyDarkToggle(s.darkMode !== false);               // also applies the saved base theme and accent
  populateForm();
}

/* ── confirm, then save ── */
function openSettingsConfirm() {
  const ch = changes(); if (!ch.length) return;
  if (!$("tog_stocks").checked && !$("tog_fno").checked && !$("tog_crypto").checked) { showToast("Keep at least one of stocks, F&O or crypto turned on."); return; }
  const show = (f, v) => esc(f.fmt ? f.fmt(v) : String(v));
  $("set_changes").innerHTML = ch.map(c => `<li><b>${esc(c.f.label)}</b><span><s>${show(c.f, c.from)}</s> → ${show(c.f, c.to)}</span></li>`).join("") +
    (ch.some(c => c.f.key === "showFees" && c.to === true) ? '<li class="set-warn">⚠ Fees are rough estimates only. Your real charges can differ.</li>' : "");
  $("setConfirm").hidden = false;
  $("set_confirm_yes").focus();
}
function commitSettings() {
  const ch = changes();
  if (!ch.length) { $("setConfirm").hidden = true; return; }
  const changed = new Set(ch.map(c => c.f.key));
  const s = getAppSettings();
  const beep = {};
  ch.forEach(c => {
    if (c.f.scope === "settings") s[c.f.key] = c.to;
    else if (c.f.scope === "alert") beep[c.f.key] = c.to;
  });
  if (changed.has("country") || changed.has("currency")) {
    const cur = s.currency || (TM_REGION.list[s.country] || {}).code || "INR", cr = TM_REGION.currencies[cur];
    if (cr) s.usdInr = cr.fx;                                                      // the USD rate follows the currency until you change it
    if (TM_REGION.list[s.country] && !TM_REGION.list[s.country].india) s.defaultLev = "1"; else delete s.defaultLev;   // India goes back to its usual 5x intraday start
    if (cur === "INR") { if (s.defaultCap === 10000) s.defaultCap = 100000; } else if (!s.defaultCap || s.defaultCap === 100000) s.defaultCap = 10000;
    try { localStorage.removeItem("tm_proj"); localStorage.removeItem("tm_calc"); } catch (e) {}   // the Planner and the last typed numbers were in the old currency
  }
  tmSet("tm_settings", s);
  if (changed.has("country") || changed.has("currency")) {            // currency and markets are applied at load, so reload once
    $("setConfirm").hidden = true; showToast("✓ Applying your country and currency…"); setTimeout(() => location.reload(), 700); return;
  }
  if (Object.keys(beep).length) tmAlert.setConfig(beep);
  if (changed.has("checklist")) saveChecklistItems(draftChecklist);

  // ── apply only what changed, so unrelated calculator inputs are left alone ──
  if (changed.has("darkMode") || changed.has("baseTheme") || changed.has("accentColor")) applyDarkToggle(s.darkMode !== false);
  if (["defaultCap", "defaultRisk", "defaultRR", "defaultLev"].some(k => changed.has(k))) {
    $("i_cap").value = s.defaultCap || 100000;
    $("i_rsk").value = s.defaultRisk || 1;
    $("i_rr").value  = s.defaultRR || 2;
    setLeverage(s.defaultLev || "5");
  }
  if (changed.has("maxDailyLoss") || changed.has("maxDailyTrades")) renderDailyBanner();
  if (["tradeStocks", "tradeFno", "tradeCrypto"].some(k => changed.has(k))) applyMarkets();
  if (changed.has("showFees")) { refreshJournal(); renderTodayTrades(); }
  calc();
  renderFeeBreakdown();

  $("setConfirm").hidden = true;
  populateForm();
  showToast("✓ Settings saved");
}
function discardSettings() { populateForm(); applyDarkToggle(getAppSettings().darkMode !== false); showToast("Changes discarded"); }   // the look goes back to what is saved

/* Live preview: pick a colour, dark or light, or a dark background and you see it at once. Nothing is saved until you press
   Save changes, so a reload (or Discard) brings back the saved look. */
function previewLook() {
  applyDarkToggle($("tog_dark").checked);               // applies the saved base and colour first...
  applyBaseTheme(draftBase);                            // ...then the choices you have just made
  applyAccent(draftAccent);
}

/* ── wiring: every control only updates the draft ── */
["tog_dark", "tog_quick_log", "s_country", "s_currency",
 "tog_show_fees", "tog_stocks", "tog_fno", "tog_crypto", "s_brokerage", "s_gst_pct", "s_cry_taker", "s_cry_gst", "s_cry_fund", "s_cry_mmr",
 "alert_anchor", "alert_lead", "alert_hours", "alert_vol"].forEach(id => {
  const el = $(id); if (!el) return;
  ["input", "change"].forEach(ev => el.addEventListener(ev, refreshDirty));
});
$("tog_show_fees").addEventListener("change", syncFeeUI);
document.querySelectorAll(".palette-card").forEach(card => card.addEventListener("click", () => { draftAccent = card.dataset.color; paintChoices(); refreshDirty(); previewLook(); }));
document.querySelectorAll(".theme-preset-btn").forEach(btn => btn.addEventListener("click", () => { draftBase = btn.dataset.base || "midnight"; paintChoices(); refreshDirty(); previewLook(); }));
$("tog_dark").addEventListener("change", previewLook);
const stagedBeep = () => ({ sound: $("alert_sound").value, vol: +$("alert_vol").value });
$("alert_sound").addEventListener("change", () => { refreshDirty(); tmAlert.preview(stagedBeep()); });     // hear it before saving
document.querySelectorAll("#beep_settings .alert-test").forEach(b => b.addEventListener("click", () => tmAlert.preview(stagedBeep())));

$("add_checklist_btn").addEventListener("click", () => {
  const input = $("new_checklist_item");
  const text  = input.value.trim();
  if (!text) return;
  draftChecklist.push(text);
  input.value = "";
  renderChecklistSettings();
  refreshDirty();
});
$("rr_chips").addEventListener("click", e => { const b = e.target.closest("[data-rr]"); if (b) rrToggle(Number(b.dataset.rr)); });
$("rr_add_btn").addEventListener("click", () => {
  const inp = $("rr_custom"), v = Math.round(parseFloat(inp.value) * 100) / 100;
  if (!(v >= 0.1 && v <= 50)) { showToast("Enter a number from 0.1 to 50, for example 4."); return; }
  if (draftRR.includes(v)) { showToast("1 : " + v + " is already in the list."); return; }
  if (draftRR.length >= RR_MAX) { showToast("Up to " + RR_MAX + " rows. Turn one off first."); return; }
  inp.value = ""; rrToggle(v);
});
$("rr_custom").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); $("rr_add_btn").click(); } });
$("add_strategy_btn").addEventListener("click", () => {
  const input = $("new_strategy"), text = input.value.replace(/\|/g, " ").trim();
  if (!text) return;
  if (!draftStrategies.some(t => t.toLowerCase() === text.toLowerCase()) && draftStrategies.length < 30) draftStrategies.push(text);
  input.value = ""; renderStrategySettings(); refreshDirty();
});
$("new_strategy").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); $("add_strategy_btn").click(); } });
$("new_checklist_item").addEventListener("keydown", e => { if (e.key === "Enter") $("add_checklist_btn").click(); });

$("set_save").addEventListener("click", openSettingsConfirm);
$("set_discard").addEventListener("click", discardSettings);
$("set_confirm_yes").addEventListener("click", commitSettings);
$("set_confirm_no").addEventListener("click", () => { $("setConfirm").hidden = true; $("set_save").focus(); });
$("setConfirm").addEventListener("click", e => { if (e.target === $("setConfirm")) $("setConfirm").hidden = true; });
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("setConfirm").hidden) $("setConfirm").hidden = true; });
window.addEventListener("beforeunload", e => { if (changes().length) { e.preventDefault(); e.returnValue = ""; } });

/* ══════════════ TABS ══════════════ */
/* Every page has its own address. On the website: /tradingmath/ (home), /tradingmath/journal, /tradingmath/planner, /tradingmath/settings, /tradingmath/profile.
   When index.html is opened from disk (or on localhost outside that folder) the same pages use #calc, #journal, #journal/planner, #settings.
   Old hash links (#journal, #journal/projection ...) still work on the website: they are rewritten to the clean address on arrival. */
const PAGES = ["calc", "journal", "settings", "profile"];
const PAGE_TITLES = { calc: document.title, journal: "TradingMath · Journal", settings: "TradingMath · Settings", profile: "TradingMath · Profile" };
const PATH_MODE = /^https?:$/.test(location.protocol) && /^\/tradingmath(?:\/(?:index\.html|journal|planner|settings|profile))?\/?$/.test(location.pathname);
const PATH_BASE = "/tradingmath/";
let currentRoute = null;

function addressFor(tab, sub) {            // the address that belongs to a page
  if (PATH_MODE) return PATH_BASE + (tab === "calc" ? "" : (tab === "journal" && sub === "planner") ? "planner" : tab) + location.search;
  return location.pathname + location.search + (tab === "calc" ? "" : "#" + tab + (sub ? "/" + sub : ""));
}
function parseRoute() {
  if (PATH_MODE) {
    const seg = location.pathname.slice(PATH_BASE.length - 1).replace(/^\/+|\/+$/g, "").replace(/^index\.html$/, "");
    if (seg === "planner") return { tab: "journal", sub: "planner" };
    return { tab: PAGES.includes(seg) ? seg : "calc", sub: "" };
  }
  const [tab, sub0] = location.hash.replace(/^#\/?/, "").split("/");
  const sub = sub0 === "projection" ? "planner" : (sub0 || "");           // old links keep working
  return { tab: PAGES.includes(tab) ? tab : "calc", sub };
}
function showRoute(tab, sub) {
  currentRoute = tab + "/" + sub;
  PAGES.forEach(t => {
    $("tab-"+t).hidden = t !== tab;
    const tb = document.querySelector('.tab-btn[data-tab="'+t+'"]'); if (tb) tb.classList.toggle("active", t === tab);   // Profile has no tab button
  });
  document.title = sub === "planner" && tab === "journal" ? "TradingMath · Planner" : PAGE_TITLES[tab];
  if (tab === "calc")    { renderTodayTrades(); renderDailyBanner(); }
  if (tab === "profile" && window.tmProfileShow) window.tmProfileShow();
  if (tab === "journal") {
    const proj = sub === "planner";
    showJournalView(proj ? "projection" : "main");
    if (!proj) refreshJournal();
  }
  setRobots(tab);
}
function setRobots(tab) {                  // only the home page is for search engines; the journal, settings and profile screens are personal
  let m = document.querySelector('meta[name="robots"]');
  if (!m) { if (tab === "calc") return; m = document.createElement("meta"); m.name = "robots"; document.head.appendChild(m); m.dataset.orig = ""; }
  if (m.dataset.orig === undefined) m.dataset.orig = m.content;
  m.content = tab === "calc" ? m.dataset.orig : "noindex";
}
function switchTab(tab, sub) {
  sub = sub || "";
  document.documentElement.classList.add("tm-nav");   // from the first page change on, pages ease in (never on first load)
  showRoute(tab, sub);                       // synchronous, so callers can act on the new page straight away
  const addr = addressFor(tab, sub);
  if (PATH_MODE) { if (location.pathname + location.search !== addr) history.pushState(null, "", addr); }
  else if (tab === "calc") { if (location.hash) history.pushState(null, "", location.pathname + location.search); }
  else { const h = "#" + tab + (sub ? "/" + sub : ""); if (location.hash !== h) location.hash = h; }  // hashchange then fires, but showRoute is skipped (already on this route)
}
function tidyAddress() {                  // old links: show the clean address
  if (PATH_MODE) {
    const h = location.hash.replace(/^#\/?/, "");
    if (!h) return;
    const [t, s0] = h.split("/"); const s = s0 === "projection" ? "planner" : s0;
    if (PAGES.includes(t)) history.replaceState(null, "", addressFor(t, s || ""));
    else history.replaceState(null, "", location.pathname + location.search);
  } else {
    if (location.hash === "#calc") history.replaceState(null, "", location.pathname + location.search);
    if (location.hash === "#journal/projection") history.replaceState(null, "", location.pathname + location.search + "#journal/planner");
  }
}
tidyAddress();
const onRouteChange = () => {              // back/forward buttons, typed or bookmarked links
  const { tab, sub } = parseRoute();
  if (tab + "/" + sub !== currentRoute) showRoute(tab, sub);
};
window.addEventListener(PATH_MODE ? "popstate" : "hashchange", onRouteChange);
if (PATH_MODE) window.addEventListener("hashchange", () => { tidyAddress(); onRouteChange(); });   // an old #link clicked inside an open page
document.querySelectorAll(".tab-btn").forEach(b => {
  b.addEventListener("click", () => switchTab(b.dataset.tab));
});

/* ══════════════ INTERFACE LEVEL: Quick ⊂ Trader ⊂ Pro ══════════════
   Visibility is pure CSS (data-level attributes, see styles.css). This code only remembers the choice and
   resets state owned by features that just became hidden, so a control you can't see never changes results.
   Safety features (the daily-loss banner and your risk rules) stay visible at every level. */
const LEVELS = {
  quick:  { icon: "⚡", name: "Quick" },
  trader: { icon: "📈", name: "Trader" },
  pro:    { icon: "🛠", name: "Pro" },
};
const LEVEL_ORDER = ["quick", "trader", "pro"];

function getLevel() {
  const l = document.documentElement.dataset.ui;
  return LEVEL_ORDER.includes(l) ? l : "trader";
}

function setLevel(level, init) {
  if (!LEVEL_ORDER.includes(level)) level = "trader";
  document.documentElement.dataset.ui = level;
  const s = getAppSettings(); s.uiLevel = level;
  tmSet("tm_settings", s);

  $("lvl_icon").textContent  = LEVELS[level].icon;
  $("lvl_label").textContent = LEVELS[level].name;
  document.querySelectorAll(".lvl-item").forEach(b => b.setAttribute("aria-checked", String(b.dataset.ui === level)));

  const rank = LEVEL_ORDER.indexOf(level);
  if (rank < 2) {                                   // Pro features are now hidden
    if (instrType === "futures") {                  // futures are Pro only; options and crypto have their own toggles at every level
      setInstrType(baseInstr()); rememberInstr();
      const sym = getSelectedSymbol(); if (sym && sym.indexOnly) { $("sym_input").value = ""; updateLotLabel(); }
    }
    if (currentRoute === "journal/planner") switchTab("journal");
  }
  if (rank < 1) {                                   // Trader features are now hidden: back to the plain defaults
    const d = getAppSettings();
    if (!$("flatRiskToggle").checked) { $("flatRiskToggle").checked = true; $("flatRiskToggle").dispatchEvent(new Event("change")); }
    if (!parseFloat($("i_flat").value)) $("i_flat").value = Math.round((d.defaultCap || 100000) * (d.defaultRisk || 1) / 100);
    if (typeof cmSave === "function") cmSave();
    setLeverage(d.defaultLev || "5");
    if ($("sym_input").value) { $("sym_input").value = ""; updateLotLabel(); }
    ["flt_market", "flt_dir", "flt_result", "flt_range", "flt_from", "flt_to"].forEach(id => { $(id).value = ""; });
    $("flt_clear").hidden = true;
    if (typeof renderReports === "function") renderReports();
  }
  calc();
}

(function initLevelMenu() {
  const btn = $("lvl_btn"), pop = $("lvl_pop");
  const setOpen = o => { pop.hidden = !o; btn.setAttribute("aria-expanded", String(o)); };
  btn.addEventListener("click", () => setOpen(pop.hidden));
  document.addEventListener("click", e => { if (!pop.hidden && !$("lvl_wrap").contains(e.target)) setOpen(false); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !pop.hidden) { setOpen(false); btn.focus(); } });
  document.querySelectorAll(".lvl-item").forEach(b => b.addEventListener("click", () => { setLevel(b.dataset.ui); setOpen(false); btn.focus(); }));
})();

const lessMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ══════════════ THEME & PALETTES ══════════════ */
const ACCENT_COLORS = {
  navy:       { dark:"#8fb8e8", light:"#1f5a99", dim:"rgba(96,152,214,.15)", solid:"#2f6cae", solidLight:"#173f6d" },
  amber:      { dark:"#ffb400", light:"#965f00", dim:"rgba(255,180,0,.14)", solid:"#ffb400", skin:"amber", oled:true },   // the original TradingMath look; OLED black works with it, as before
  blue:       { dark:"#3b82f6", light:"#2563eb", dim:"rgba(59,130,246,.15)", solid:"#2563eb" },
  purple:     { dark:"#a78bfa", light:"#7c3aed", dim:"rgba(139,92,246,.15)", solid:"#7c3aed" },
  monochrome: { dark:"#94a3b8", light:"#475569", dim:"rgba(148,163,184,.15)" },
  /* Colour themes: they also set the surfaces (see styles.css, data-skin). Named by colour only. */
  vermilion:  { dark:"#ff5a2c", light:"#d4410f", dim:"rgba(255,90,44,.15)",  solid:"#ff5a2c", skin:"vermilion" },
  emerald:    { dark:"#00d09c", light:"#00875f", dim:"rgba(0,208,156,.15)",  solid:"#00b386", skin:"emerald" },
  tangerine:  { dark:"#ff7a1a", light:"#c2570a", dim:"rgba(255,122,26,.15)", solid:"#ff6b00", skin:"tangerine" },
  teal:       { dark:"#2dd4bf", light:"#0f766e", dim:"rgba(45,212,191,.14)",  solid:"#0f766e" },
  indigo:     { dark:"#a5b4fc", light:"#4338ca", dim:"rgba(129,140,248,.16)", solid:"#4f46e5" },
  rose:       { dark:"#f9a8d4", light:"#be185d", dim:"rgba(244,114,182,.14)", solid:"#be185d" },
  bronze:     { dark:"#d6a77a", light:"#8a5524", dim:"rgba(214,167,122,.15)", solid:"#935a29", skin:"bronze" }
};

// Black or white text, whichever has the higher contrast on the given hex fill.
function bestOn(hex) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16 & 255, n >> 8 & 255, n & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (L + 0.05) >= (L + 0.05) / 0.05 ? "#ffffff" : "#000000";
}

function applyAccent(name) {
  const c = ACCENT_COLORS[name] || ACCENT_COLORS.navy;
  const isDark = document.documentElement.dataset.theme !== "light";
  const val = isDark ? c.dark : c.light;
  const solid = (!isDark && c.solidLight) || c.solid || val;
  const html = document.documentElement;
  if (c.skin) html.dataset.skin = c.skin; else delete html.dataset.skin;
  const bw = document.getElementById("base_theme_wrap"); if (bw) bw.dataset.skin = c.skin && !c.oled ? "1" : "";
  const root = html.style;
  root.setProperty("--accent",       val);
  root.setProperty("--accent-dim",   c.dim);
  root.setProperty("--accent-solid", solid);
  root.setProperty("--on-accent",    bestOn(solid));
}

function applyBaseTheme(base) {
  const r = document.documentElement;
  if (!base || base === "midnight" || !BASE_THEMES.includes(base)) {
    delete r.dataset.baseTheme;
  } else {
    r.dataset.baseTheme = base;
  }
}

const ICON_SUN = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600 7 7M17 17l1.400 1.400M18.400 5.600 17 7M7 17l-1.400 1.400"/></svg>', ICON_MOON = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20 14.500A8 8 0 0 1 9.500 4a8 8 0 1 0 10.500 10.500z"/></svg>';
function applyDarkToggle(dark) {
  const r = document.documentElement;
  const baseWrap = $("base_theme_wrap");
  if (dark) {
    r.dataset.theme = "dark";
    $("themeBtn").innerHTML = ICON_SUN; $("themeBtn").title = "Switch to light mode";
    if (baseWrap) baseWrap.style.display = "";
  } else {
    r.dataset.theme = "light";
    $("themeBtn").innerHTML = ICON_MOON; $("themeBtn").title = "Switch to dark mode";
    if (baseWrap) baseWrap.style.display = "none";
  }
  const s = getAppSettings();
  applyBaseTheme(s.baseTheme || "midnight");
  applyAccent(s.accentColor || "navy");
  const tc = document.querySelector('meta[name="theme-color"]');   // the phone's status bar matches the header
  if (tc) tc.content = getComputedStyle(r).getPropertyValue("--surface").trim() || tc.content;
}

// Header theme button (quick toggle)
$("themeBtn").addEventListener("click", () => {
  const isLight = document.documentElement.dataset.theme === "light";
  const goDark  = isLight;
  if (document.startViewTransition && !lessMotion()) document.startViewTransition(() => applyDarkToggle(goDark));   // a soft cross-fade
  else applyDarkToggle(goDark);
  const s = getAppSettings(); s.darkMode = goDark;
  tmSet("tm_settings", s);
  const togEl = $("tog_dark");
  if (togEl) togEl.checked = goDark;
  refreshDirty();
});

/* ══════════════ POP OUT ══════════════ */
$("popBtn").addEventListener("click", () => {
  const w = 380, h = 500;
  const left = Math.max(0, screen.width - w - 20);
  const top  = Math.max(0, Math.round((screen.height - h) / 2));
  const win  = window.open(location.origin + location.pathname + "?popout=1#calc", "tradingmath_popout",
    `width=${w},height=${h},left=${left},top=${top},resizable=yes,scrollbars=yes,toolbar=no,menubar=no,location=no,status=no`);
  if (!win) tmAsk({ title: "Pop-up blocked", body: "Please allow pop-ups for this site in your browser.", ok: "OK", cancel: false });
});

if (new URLSearchParams(location.search).get("popout") === "1") {
  const style = document.createElement("style");
  style.textContent = `
    #popBtn,#themeBtn,.support-btn{display:none!important}
    .tabs,#tab-journal,#tab-settings,#rep_body,.today-panel,.note,#daily_banner,#r_empty,.fee-section,.cry-note,.lot-hint,.kbd-hint,.p-title,#tab-calc hr,.proj-hint,.tile-sub,#lev_info_badge,#tgt_empty{display:none!important}
    /* a really compact calculator: small type, tight gaps, results and inputs close together */
    body{--gut:8px;padding:0 8px 8px;font-size:12px}
    .header{padding:6px 0;gap:4px;margin-bottom:6px}
    .logo{font-size:14px}.logo em{display:none}.logo img{width:18px;height:18px;margin-right:5px!important}
    .hdr-right{gap:4px}.hdr-right .theme-btn{padding:4px 7px;font-size:12px}
    .calc-layout{display:flex;flex-direction:column;gap:6px;padding-top:0}.calc-left,.calc-right{display:contents}
    .tiles .tile.hi{grid-column:auto;display:block}.tiles .tile.hi .tile-val{font-size:15px}
    .sym-wrap{margin-bottom:6px}
    .sym-input-wrap input{padding:6px 10px;font-size:12px}
    .tiles{grid-template-columns:1fr 1fr;gap:5px;margin:0 0 6px}
    .tile{padding:6px 8px;border-radius:8px}
    .tile-lbl{font-size:8px;margin-bottom:1px}
    .tile-val{font-size:14px}
    .tile-target{margin-top:2px;padding:1px 6px 2px}.tile-target i{display:none}.tile-target b{font-size:11px}
    .brk{font-size:.62em}
    .warn-box{padding:5px 8px;font-size:10.5px;margin-bottom:6px;line-height:1.35}
    .panel{padding:8px;border-radius:8px;margin-top:6px!important}
    .field{gap:2px;margin-bottom:6px}
    .field label{font-size:10.5px;gap:4px}
    .field input,.field select{padding:3px 8px;font-size:12.5px;border-radius:6px;height:28px;min-height:0}
    #sl_dist_badge{display:none}
    #logTradeBtn{height:auto}
    .field-row,.field-row3{gap:6px;margin-bottom:6px}
    .opt-field{padding:4px 6px}.opt-title{font-size:10.5px}
    .lev-pills{gap:4px}.lev-pill{padding:4px 6px;font-size:10px}
    .cry-panel{padding:6px;margin-top:4px}.cry-panel-title{font-size:9px}
    .cry-grid{gap:4px}.cry-panel .cry-lbl{min-width:60px}
    .cry-panel .cry-lbl input{height:26px;padding:3px 6px;font-size:11.5px}
    .cry-t{font-size:9.5px}
    .cry-panel-head .chip{padding:2px 7px;font-size:9.5px}
    #tgt_wrap .tgt-head{display:none}
    #logTradeBtn{padding:7px 10px!important;font-size:12.5px!important}
  `;
  document.documentElement.classList.add("is-popout");
  document.head.appendChild(style);
}

/* The Settings save bar sticks just under the header, so it needs the header's real height. */
{ const hdr = document.querySelector(".header"), setH = () => document.documentElement.style.setProperty("--hdr-h", hdr.offsetHeight + "px"); setH(); window.addEventListener("resize", setH); }

/* ══════════════ INIT ══════════════ */
loadTrades();
loadSettings();
calc();
renderTodayTrades();
setLevel(getLevel(), true);                              // apply the saved level (and reset anything it hides)
restoreCalcInputs();                                  // the last numbers you typed come back after a reload
{ const st = getAppSettings(); if (st.cryptoOn) setInstrType("crypto"); else if (st.optionsOn) setInstrType("options"); else if (st.futuresOn && getLevel() === "pro") setInstrType("futures"); }   // reopen in the mode you left
applyMarkets();                                      // hide markets the user turned off
{ const r = parseRoute(); showRoute(r.tab, r.sub); }   // open the page named in the link
document.documentElement.classList.remove("tm-boot");   // everything is set up: show the page

/* When an answer changes, it fades in gently so the eye catches it. Runs on the browser's own animation engine: no library, no layout work. */
if (!lessMotion() && Element.prototype.animate) {
  ["t0val", "t1val", "t2val", "t_profit_val"].forEach(id => {
    const el = $(id); let last = el.textContent;
    new MutationObserver(() => {
      if (el.textContent === last) return;
      last = el.textContent;
      el.animate([{ opacity: .35 }, { opacity: 1 }], { duration: 220, easing: "ease-out" });
    }).observe(el, { childList: true, characterData: true, subtree: true });
  });
}

/* ══════════════ KEYBOARD ══════════════
   Ctrl+Enter (Cmd+Enter on a Mac) logs the trade from any calculator box. Plain Enter is left alone so a stray Enter
   never logs half-typed numbers. On a computer the Entry box is focused when the page opens; on a phone it is not,
   because that would pop the keyboard up before you have looked at anything. */
window.addEventListener("keydown", e => {
  if ((e.key !== "Enter" && e.code !== "NumpadEnter") || !(e.ctrlKey || e.metaKey) || e.isComposing) return;
  if ($("tab-calc").hidden || document.querySelector(".modal-overlay:not([hidden])")) return;
  const t = e.target;
  if (t && t.closest && (t.closest("#tab-journal, #tab-settings, #tab-profile") || t.tagName === "TEXTAREA")) return;   // only from the calculator page (a focused box, a button, or nothing)
  e.preventDefault();
  $("logTradeBtn").click();          // shows "Enter valid Entry & Stop Loss first" if there is nothing to log yet
}, true);
if (window.matchMedia("(pointer: fine)").matches && !$("tab-calc").hidden && !document.querySelector(".modal-overlay:not([hidden])")) {
  try { $("i_entry").focus({ preventScroll: true }); } catch (e) {}
}

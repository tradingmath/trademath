"use strict";
/* ══════════════ JOURNAL ══════════════ */

let trades   = [];
let editId   = null;

/* Paper trades logged here live in their own list with the same shape, so nothing that reads `trades` (reports, calendar, limits, planner, export) can count them.
   The dialogs (close, add, details, delete) work on either list: tradeById / inBook / saveBook find the right one by the trade's id. */
let paperTrades = [];
let logPaper = (tmGet("tm_logmode", {}) || {}).paper === true;            // the Live / Paper switch above the Log button; remembered on this device only
const isPaper   = id => paperTrades.some(t => t.id === id);
const tradeById = id => trades.find(t => t.id === id) || paperTrades.find(t => t.id === id);
const inBook    = (id, fn) => { if (isPaper(id)) paperTrades = fn(paperTrades); else trades = fn(trades); };
function savePaper() { tmSet("tm_paper_trades", paperTrades); renderTodayTrades(); renderBackupInfo(); if (typeof TMPaper !== "undefined") TMPaper.render(); }
const saveBook  = paper => paper ? savePaper() : saveTrades();
const logTrade  = t => { (logPaper ? paperTrades : trades).push(t); saveBook(logPaper); };

/* Every trade has the same shape whichever level logged it: market (from the fixed MARKETS list), symbol,
   instrument ("equity" | "options" | "futures") and optType. Older trades stored a symbol name or "Options (CE)"
   in the market field, which broke the Market filter; this repairs them once on load. */
const TRADE_NUM_KEYS = ["entry", "sl", "target", "exit", "qty", "lots", "lotSize", "fees", "fx", "funding", "margin"];
function normalizeTrade(t) {
  let changed = false;
  const set = (k, v) => { if (t[k] !== v) { t[k] = v; changed = true; } };
  /* Data can come from an old version or a restored backup, so never trust its shape: ids, dates,
     symbols and numbers are forced into safe forms here, and text is escaped again wherever it is drawn. */
  if (typeof t.id !== "string" || !/^[\w-]{1,40}$/.test(t.id)) set("id", uid());
  if (t.date != null && !/^\d{4}-\d{2}-\d{2}$/.test(t.date)) set("date", "");
  if (t.symbol) set("symbol", cleanSymbol(String(t.symbol)) || null);
  if (t.optType && !/^(CE|PE)$/.test(t.optType)) set("optType", null);
  if (t.ccy && !/^[A-Z]{2,6}$/.test(t.ccy)) set("ccy", null);
  ["setup", "notes", "market"].forEach(k => { if (t[k] != null && typeof t[k] !== "string") set(k, String(t[k])); });
  const num = v => { if (v == null || v === "" || typeof v === "number") return v; const n = parseFloat(v); return isFinite(n) ? n : null; };
  TRADE_NUM_KEYS.forEach(k => { if (t[k] != null) { const n = num(t[k]); if (n !== t[k]) set(k, n); } });
  if (t.exits != null && !Array.isArray(t.exits)) { delete t.exits; changed = true; }
  if (Array.isArray(t.exits)) t.exits = t.exits.filter(ex => ex && typeof ex === "object");
  (t.exits || []).forEach(ex => {
    ["price", "qty", "fees"].forEach(k => { if (ex[k] != null) { const n = num(ex[k]); if (n !== ex[k]) { ex[k] = n; changed = true; } } });
    if (ex.date != null && !/^\d{4}-\d{2}-\d{2}$/.test(ex.date)) { ex.date = ""; changed = true; }
  });
  const m = t.market || "";
  if (!MARKETS.includes(m)) {
    const sym = SYMBOLS.find(x => x.name === m.toUpperCase());
    if (m === "BTC Perp") set("market", "Crypto");
    else if (sym) {
      if (!t.symbol) set("symbol", sym.name);
      const inst = t.instrument || (t.lots || sym.indexOnly ? "options" : "equity");
      set("instrument", inst);
      set("market", marketForSymbol(sym, inst));
    } else if (/^options/i.test(m)) {
      set("instrument", "options");
      const mm = m.match(/\((CE|PE)\)/i);
      if (mm && !t.optType) set("optType", mm[1].toUpperCase());
      set("market", "Other");
    } else if (/^futures/i.test(m)) { set("instrument", "futures"); set("market", "Other"); }
    else set("market", "Other");
  }
  return changed;
}
function cleanSymbol(v) { return (v || "").toUpperCase().replace(/[^A-Z0-9&_.:-]/g, "").slice(0, 40); }

/* If the saved journal cannot be read, the raw text is kept under its own key (never thrown away) and offered as a download. */
function keepUnreadable(raw) {
  tmSet("tm_trades_corrupt", raw);
}
function showRescueBanner() {
  let raw = null;
  try { raw = localStorage.getItem("tm_trades_corrupt"); } catch (e) {}
  if (!raw) { tmBannerOff("tm_rescue_banner"); return; }
  tmBanner("tm_rescue_banner", '<span><b>Part of your saved journal could not be read.</b> A copy of the original data was kept so nothing is lost.</span><button type="button" id="rescue_dl">Download copy</button><button type="button" id="rescue_dismiss">Dismiss</button>', b => {
    b.querySelector("#rescue_dl").onclick = () => tmDownload("tradingmath-unreadable-journal.json", raw);
    b.querySelector("#rescue_dismiss").onclick = async () => {
      if (await tmAsk({ title: "Delete the kept copy?", body: "Download it first if you might need it. This cannot be undone.", ok: "Delete", danger: true })) { try { localStorage.removeItem("tm_trades_corrupt"); } catch (e) {} tmBannerOff("tm_rescue_banner"); }
    };
  });
}
function loadTrades() {
  let raw = null, list = [];
  try { raw = localStorage.getItem("tm_trades"); } catch (e) {}
  if (raw) {
    let parsed = null;
    try { parsed = JSON.parse(raw); } catch (e) { parsed = null; }
    if (!Array.isArray(parsed)) keepUnreadable(raw);
    else {
      list = parsed.filter(t => t && typeof t === "object" && (t.dir === "LONG" || t.dir === "SHORT"));
      if (list.length !== parsed.length) keepUnreadable(raw);   // some entries were unusable; the original stays in the rescue copy
    }
  }
  trades = list;
  let changed = false;
  trades.forEach(t => { if (normalizeTrade(t)) changed = true; });
  if (changed) tmSet("tm_trades", trades);
  window.trades = trades; // expose for calc.js checkDailyLimits
  const pl = tmGet("tm_paper_trades", []);
  paperTrades = (Array.isArray(pl) ? pl : []).filter(t => t && typeof t === "object" && (t.dir === "LONG" || t.dir === "SHORT"));
  paperTrades.forEach(normalizeTrade);
  showRescueBanner();
  renderBackupInfo();
}
function saveTrades() {
  tmSet("tm_trades", trades);
  window.trades = trades;
  renderTodayTrades();
  renderBackupInfo();
  if (window.tmDemoBar) window.tmDemoBar();
}

/* ── Backup & restore (Settings → Your data) ── */
const BACKUP_KEYS = { settings: "tm_settings", checklist: "tm_checklist", alert: "tm_alert", projection: "tm_proj", paper: "tm_paper_trades" };
function buildBackup() {
  const out = { app: "TradingMath", version: 1, exported: new Date().toISOString(), trades: trades.filter(t => !t.demo) };   // sample trades are never saved
  Object.keys(BACKUP_KEYS).forEach(k => { out[k] = tmGet(BACKUP_KEYS[k], null); });
  out.paper = paperTrades;
  return out;
}
/* Backups are encrypted (AES-256-GCM), so the file is unreadable outside TradingMath and any edit to it is detected on restore.
   The key is built into the app, which stops other tools and casual copying but is not a password: anyone with this
   page's source could still derive it. Older, unencrypted backups can still be restored. */
const BK_SECRET = "TradingMath/backup/v2/7f3c9a1e5b8d4062";
const bkB64  = u8 => { let s = ""; u8.forEach(b => { s += String.fromCharCode(b); }); return btoa(s); };
const bkUnB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function bkKey(salt) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(BK_SECRET), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 150000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function bkEncrypt(obj) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await bkKey(salt), new TextEncoder().encode(JSON.stringify(obj))));
  return JSON.stringify({ app: "TradingMath", format: "encrypted-backup", v: 2, salt: bkB64(salt), iv: bkB64(iv), data: bkB64(ct) });
}
async function bkDecrypt(w) {
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bkUnB64(w.iv) }, await bkKey(bkUnB64(w.salt)), bkUnB64(w.data));
  return JSON.parse(new TextDecoder().decode(pt));
}
async function downloadBackup() {
  const msg = $("bk_msg");
  if (!(window.crypto && crypto.subtle)) { msg.textContent = "This browser cannot encrypt the backup here. Open TradingMath over https and try again."; msg.className = "bk-msg bad"; return; }
  try {
    tmDownload("tradingmath-backup-" + todayStr() + ".tmbackup", await bkEncrypt(buildBackup()));
    tmSet("tm_last_backup", new Date().toISOString());
    renderBackupInfo();
    msg.textContent = "Encrypted backup downloaded. It can only be restored in TradingMath."; msg.className = "bk-msg";
  } catch (e) { msg.textContent = "Could not create the backup. Try again."; msg.className = "bk-msg bad"; }
}
function renderBackupInfo() {
  const el = $("bk_info"); if (!el) return;
  const last = tmGet("tm_last_backup", null);
  const when = last ? new Date(last).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : null;
  el.textContent = trades.length + " trade" + (trades.length === 1 ? "" : "s") + (paperTrades.length ? " and " + paperTrades.length + " paper trade" + (paperTrades.length === 1 ? "" : "s") : "") + " saved in this browser. " + (when ? "Last backup: " + when + "." : "You have never downloaded a backup.");
}
let pendingRestore = null;
function readBackupFile(file) {
  const msg = $("bk_msg"), box = $("bk_confirm");
  box.hidden = true; pendingRestore = null;
  const fail = t => { msg.textContent = t; msg.className = "bk-msg bad"; };
  if (!file) return;
  if (file.size > 20 * 1024 * 1024) return fail("That file is too large to be a TradingMath backup.");
  const r = new FileReader();
  r.onerror = () => fail("Could not read that file.");
  r.onload = async () => {
    let data;
    try { data = JSON.parse(r.result); } catch (e) { return fail("That file is not a TradingMath backup."); }
    if (data && data.format === "encrypted-backup") {
      if (!(window.crypto && crypto.subtle)) return fail("This browser cannot open encrypted backups here. Open TradingMath over https and try again.");
      try { data = await bkDecrypt(data); } catch (e) { return fail("Could not open that backup. It may be damaged, edited, or not made by TradingMath."); }
    }
    if (!data || (data.app !== "TradingMath" && data.app !== "TradeMath") || !Array.isArray(data.trades)) return fail("That file is not a TradingMath backup.");
    const good = data.trades.filter(t => t && typeof t === "object" && (t.dir === "LONG" || t.dir === "SHORT"));
    if (!good.length && data.trades.length) return fail("No usable trades were found in that backup.");
    pendingRestore = { data, good };
    msg.className = "bk-msg";
    msg.textContent = "This backup has " + good.length + " trade" + (good.length === 1 ? "" : "s") + (data.exported ? " (saved " + new Date(data.exported).toLocaleDateString("en-IN") + ")" : "") + ". Restoring replaces the " + trades.length + " trade" + (trades.length === 1 ? "" : "s") + " and the settings currently in this browser. A copy of what is here now is kept first.";
    box.hidden = false;
  };
  r.readAsText(file);
}
function applyRestore() {
  if (!pendingRestore) return;
  const { data, good } = pendingRestore;
  tmSet("tm_prerestore", JSON.stringify(buildBackup()));   // the way back: what was here before
  const ok = tmSet("tm_trades", good) &&
    Object.keys(BACKUP_KEYS).every(k => data[k] == null || typeof data[k] !== "object" || tmSet(BACKUP_KEYS[k], data[k]));
  if (!ok) { $("bk_msg").textContent = "Restore failed: the browser would not store the data. Free some space and try again."; $("bk_msg").className = "bk-msg bad"; return; }
  location.reload();
}

function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

/* Profit already booked: a closed trade, or a trade with some of its position sold (a partial exit). Profit and loss totals
   count it straight away, the same way the daily-loss bar does. Win rate and risk-reward still wait for the full close. */
function hasRealized(t) {
  if (isClosed(t)) return true;
  return !!(t.exits && t.exits.length && t.exits.some(ex => (ex.qty || 0) > 0));
}
function isClosed(t) {
  if (t.exit) return true;
  if (t.exits && t.exits.length) {
    const exitedQty = t.exits.reduce((s, ex) => s + (ex.qty || 0), 0);
    return exitedQty >= (t.qty || 0);
  }
  return false;
}

function fxOf(t) { return t.instrument === "crypto" ? (t.fx || 1) : 1; }   // crypto prices are USDT; P&L is in ₹
/* Fees are only counted when "Include estimated fees" is on in Settings. Turned off, profit is shown before charges. */
const feesCounted = () => typeof getAppSettings === "function" && getAppSettings().showFees === true;
/* Journal table in dollars: only while the table shows crypto alone and the ₹/$ switch is on. Each trade is converted at its own saved rate. */
let repFiltered = null;                                   // the trades the table is showing now (for Export)
let JUSD = false, JMIX = false, JMODE = "";   // JMODE outlives a render: trade rows are built later, when a day is opened
const jFx = t => JUSD ? fxOf(t) : 1;
const pnlForTrade = t => { const v = pnlRaw(t); return v === null ? v : v / jFx(t); };
function pnlRaw(t) {
  const dir = t.dir === "LONG" ? 1 : -1;
  const F = feesCounted() ? 1 : 0;
  const k = fxOf(t);
  const funding = F && t.instrument === "crypto" ? (t.funding || 0) : 0;            // ₹ paid/received on the perpetual, counted once
  const entryFees = F ? (t.entryFees || 0) : 0;                                         // charges paid on extra buys (Add to position)
  if (t.exits && t.exits.length) {
    return t.exits.reduce((sum, ex) => sum + dir * (ex.price - t.entry) * ex.qty * k - F * (ex.fees || 0), 0) - funding - entryFees;
  }
  if (!t.exit) return null;
  return dir * (t.exit - t.entry) * t.qty * k - F * (t.fees || 0) - funding - entryFees;
}

function rrActual(t) {
  if (!isClosed(t) || !t.sl || !t.entry) return null;
  const slDist = Math.abs(t.entry - t.sl);
  if (!slDist) return null;
  const dir = t.dir === "LONG" ? 1 : -1;
  if (t.exits && t.exits.length) {
    const exQty = t.exits.reduce((s, ex) => s + (ex.qty || 0), 0);
    if (!(exQty > 0)) return null;                                  // an exit with no quantity cannot give a ratio
    const avgExit = t.exits.reduce((s, ex) => s + ex.price * (ex.qty || 0), 0) / exQty;
    return ((avgExit - t.entry) * dir) / slDist;
  }
  return ((t.exit - t.entry) * dir) / slDist;
}

/* ── Date range filter (Journal): applies to the stats, the calendars and the trade log ── */
const isoOf = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
function rangeBounds() { return { from: $("flt_from") ? $("flt_from").value : "", to: $("flt_to") ? $("flt_to").value : "" }; }
function rangeActive() { const r = rangeBounds(); return !!(r.from || r.to); }
function inRange(t) {
  const r = rangeBounds(); if (!r.from && !r.to) return true;
  if (!t.date) return false;
  return (!r.from || t.date >= r.from) && (!r.to || t.date <= r.to);
}
function applyPreset(v) {
  const now = new Date(), y = now.getFullYear(), m = now.getMonth();
  let from = "", to = "";
  if (v === "today") from = to = isoOf(now);
  else if (v === "7d")  { const d = new Date(now); d.setDate(d.getDate() - 6);  from = isoOf(d); to = isoOf(now); }
  else if (v === "30d") { const d = new Date(now); d.setDate(d.getDate() - 29); from = isoOf(d); to = isoOf(now); }
  else if (v === "month")     { from = isoOf(new Date(y, m, 1)); to = isoOf(new Date(y, m + 1, 0)); }
  else if (v === "lastmonth") { from = isoOf(new Date(y, m - 1, 1)); to = isoOf(new Date(y, m, 0)); }
  else if (v === "3m")   { from = isoOf(new Date(y, m - 2, 1)); to = isoOf(new Date(y, m + 1, 0)); }
  else if (v === "year") { from = y + "-01-01"; to = y + "-12-31"; }
  $("flt_from").value = from; $("flt_to").value = to;
  $("flt_clear").hidden = !(from || to);
}
function clearRange() { $("flt_range").value = ""; applyPreset(""); refreshJournal(); }
$("flt_range").addEventListener("change", () => { if ($("flt_range").value !== "custom") applyPreset($("flt_range").value); else $("flt_clear").hidden = !rangeActive(); refreshJournal(); });
["flt_from", "flt_to"].forEach(id => $(id).addEventListener("change", () => {
  const r = rangeBounds();
  if (r.from && r.to && r.from > r.to) { if (id === "flt_from") $("flt_to").value = r.from; else $("flt_from").value = r.to; }   // keep From before To
  $("flt_range").value = rangeActive() ? "custom" : ""; $("flt_clear").hidden = !rangeActive(); refreshJournal();
}));
$("flt_clear").addEventListener("click", clearRange);

function renderStats() {
  const list   = trades.filter(inRange);
  const closed = list.filter(t => isClosed(t));
  const wins   = closed.filter(t => (pnlForTrade(t) || 0) > 0);
  const realized = list.filter(hasRealized);
  const totalPnl = realized.reduce((s, t) => s + (pnlForTrade(t) || 0), 0);   // includes profit booked on partly closed trades
  const rrs    = closed.map(rrActual).filter(r => r !== null);
  const avgRR  = rrs.length ? rrs.reduce((a, b) => a + b, 0) / rrs.length : null;
  $("st_trades").textContent = list.length;
  $("st_wr").textContent     = closed.length ? Math.round(wins.length / closed.length * 100) + "%" : "—";
  const pnlEl = $("st_pnl");
  pnlEl.textContent  = fmtINR(totalPnl);
  pnlEl.className    = "stat-card-val " + (totalPnl > 0 ? "pos" : totalPnl < 0 ? "neg" : "acc");
  $("st_rr").textContent = avgRR !== null ? avgRR.toFixed(2) : "—";
  const cap = getAppSettings().defaultCap || 100000, ret = $("st_ret");
  ret.textContent = realized.length ? pctTxt(totalPnl / cap * 100) : "—";
  ret.className = "stat-card-val " + (!realized.length ? "acc" : totalPnl > 0 ? "pos" : totalPnl < 0 ? "neg" : "acc");
  $("st_ret_sub").textContent = "of your " + fullINR(cap, true) + " capital";
}

function refreshJournal() { renderStats(); renderReports(); renderCalendar(); }


/* ── Setup tags quick chips ── */
/* The user's own strategies (Settings → My strategies). None are added by default. */
const myStrategies = () => String((typeof getAppSettings === "function" ? getAppSettings().strategies : "") || "").split("|").filter(Boolean);
const MISTAKE_PRESETS = ["FOMO","Moved SL","Oversized","No Plan","Chased Entry","Revenge Trade","Early Exit"];

let selectedSetupTags   = [];
let selectedMistakeTags = [];

function renderSetupChips(containerId, presets, selected, onToggle) {
  const el = $(containerId);
  if (!el) return;
  el.hidden = !presets.length;                     // no strategies saved: show only the text box
  el.innerHTML = presets.map(tag => `
    <span class="tag-chip${selected.includes(tag) ? " active" : ""}" data-tag="${tag}">${tag}</span>
  `).join("");
  el.querySelectorAll(".tag-chip").forEach(chip => {
    chip.addEventListener("click", () => {
      const tag = chip.dataset.tag;
      const idx = selected.indexOf(tag);
      if (idx > -1) selected.splice(idx, 1); else selected.push(tag);
      renderSetupChips(containerId, presets, selected, onToggle);
      if (onToggle) onToggle();
    });
  });
}

/* ── Market dropdowns come from the single MARKETS list, so they can never drift apart ── */
function fillMarketSelects() {
  const mk = m => `<option>${m.replace("&", "&amp;")}</option>`;
  const opts = MARKETS.map(mk).join("");
  /* New-trade and default-market lists only offer markets the user trades; the edit form and filters keep every market,
     so an older trade in a market that was switched off can still be opened. */
  const p = typeof marketPrefs === "function" ? marketPrefs() : { stocks: true, fno: true, crypto: true };
  const allowed = m => m === "NSE Equity" ? p.stocks : FNO_MARKETS.includes(m) ? p.fno : m === "Crypto" ? p.crypto : true;
  const mine = MARKETS.filter(allowed).map(mk).join("");
  ["j_market", "s_default_market"].forEach(id => { const el = $(id); if (el) el.innerHTML = mine; });
  const dm = $("d_market"); if (dm) dm.innerHTML = opts;
  const f = $("flt_market"); if (f) f.innerHTML = '<option value="">All Markets</option>' + opts;
  const dl = $("sym_list"); if (dl) dl.innerHTML = (window.TM_REGION && !TM_REGION.india ? [] : SYMBOLS).map(x => `<option value="${x.name}">`).join("");
}
fillMarketSelects();

/* ── Add form ── */
$("showAddBtn").addEventListener("click", () => {
  editId = null;
  $("formTitle").textContent = "New Trade";
  $("j_date").value   = todayStr();
  $("j_symbol").value = "";
  $("j_hint").hidden = $("j_market").value !== "Crypto";
  $("j_exit").value   = "";
  $("j_notes").value  = "";
  $("j_setup").value  = "";
  $("j_entry").value  = ""; $("j_sl").value = ""; $("j_target").value = "";
  $("j_qty").value    = ""; $("j_fees").value = "";
  selectedSetupTags   = [];
  selectedMistakeTags = [];
  renderSetupChips("j_setup_chips",   myStrategies(),   selectedSetupTags,   null);
  renderSetupChips("j_mistake_chips", MISTAKE_PRESETS, selectedMistakeTags, null);
  $("addForm").hidden = false;
  $("addForm").scrollIntoView({ behavior: "smooth", block: "nearest" });
});

/* ── Toast notification helper ── */
function showToast(msg, action) {
  let toast = document.getElementById("tm_toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "tm_toast";
    toast.className = "tm-toast";
    toast.setAttribute("role", "status");
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.classList.toggle("has-action", !!action);
  if (action) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "tm-toast-btn"; b.textContent = action.label;
    b.onclick = () => { toast.classList.remove("show"); clearTimeout(toast._timer); action.fn(); };
    toast.appendChild(b);
  }
  toast.classList.add("show");
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => { toast.classList.remove("show"); }, action ? 8000 : 2600);
}

/* ── Pre-log modal & Quick Log (from Calc) ── */
$("logTradeBtn").addEventListener("click", () => {
  if (!lastCalc) {
    showToast("⚠️ Enter valid Entry & Stop Loss first");
    return;
  }
  const s = typeof getAppSettings === "function" ? getAppSettings() : {};
  // If quickLog is enabled (default), log directly without popup
  if (s.quickLog !== false || document.documentElement.dataset.ui === "quick") {
    quickLogTrade();
    return;
  }
  openPreLogModal();
});

function quickLogTrade() {
  if (!lastCalc) return;
  const lc = lastCalc;
  const unitWord = lc.instrument === "crypto" && !lc.isLots ? (lc.unitName || "coins") : lc.isLots ? (lc.units === 1 ? "lot" : "lots") : (lc.units === 1 ? "share" : "shares");
  const targetPx = lc.targetPrice || (lc.targets && lc.targets[2] ? lc.targets[2].tp : (lc.isLong ? lc.entry + Math.abs(lc.entry - lc.sl) * 2 : lc.entry - Math.abs(lc.entry - lc.sl) * 2));
  
  const symLabel = lc.symbolName && lc.symbolName !== "Equity" ? lc.symbolName : "";
  const t = {
    id: uid(),
    date: todayStr(),
    ts: Date.now(),
    margin: lc.margin > 0 ? Math.round(lc.margin) : null,   // margin the calculator says this trade needs (an estimate; short options can be corrected on close)
    marginActual: false,
    market: lc.market || "NSE Equity",
    symbol: lc.symbol || null,
    instrument: lc.instrument || null,
    optType: lc.optType || null,
    leverage: lc.cryptoLev || null,
    fx: lc.fx || null,
    ccy: lc.instrument === "crypto" ? "USDT" : null,
    liq: lc.liq || null,
    dir: lc.isLong ? "LONG" : "SHORT",
    entry: lc.entry,
    sl: lc.sl,
    target: parseFloat(targetPx.toFixed(2)),
    qty: Math.round(lc.units * (lc.isLots ? lc.lotSize : 1) * 1e8) / 1e8,   // no 1.6600000000000001
    lots: lc.isLots ? lc.units : null,
    lotSize: lc.isLots ? lc.lotSize : null,
    exit: null,
    exits: [],
    fees: 0,
    notes: "",
    setup: "",
    mistakes: [],
    confidence: 3,
    checklistSkipped: false
  };

  logTrade(t);
  renderTodayTrades();
  { const row = document.querySelector('.today-trade[data-id="' + t.id + '"]');      // the new trade slides in, so you see where it went
    if (row && row.animate && !lessMotion()) row.animate([{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: "ease-out" }); }
  if (typeof renderDailyBanner === "function") renderDailyBanner();
  
  showToast(`✓ Logged${logPaper ? " as paper" : ""}: ${symLabel ? symLabel + " · " : ""}${t.dir === "LONG" ? "▲ LONG" : "▼ SHORT"} ${lc.units} ${unitWord} @ ${pxs(t, t.entry)}`);
}

function openPreLogModal() {
  if (!lastCalc) return;
  const lc = lastCalc;
  const unitWord = lc.instrument === "crypto" && !lc.isLots ? (lc.unitName || "coins") : lc.isLots ? (lc.units === 1 ? "lot" : "lots") : (lc.units === 1 ? "share" : "shares");
  const symLabel = lc.symbolName && lc.symbolName !== "Equity" ? lc.symbolName + " · " : "";
  $("pl_summary").textContent =
    `${symLabel}${lc.isLong ? "▲ LONG" : "▼ SHORT"} · ${lc.market} · Entry ₹${lc.entry} · SL ₹${lc.sl} · ${lc.units} ${unitWord}`;
  $("pl_notes").value  = "";
  $("pl_confidence").dataset.val = "3";
  renderStars(3);
  selectedSetupTags   = [];
  selectedMistakeTags = [];
  renderSetupChips("pl_setup_chips",   myStrategies(),   selectedSetupTags,   null);
  renderSetupChips("pl_mistake_chips", MISTAKE_PRESETS, selectedMistakeTags, null);
  renderPreLogChecklist();
  $("preLogModal").hidden = false;
}

/* Stars */
function renderStars(val) {
  document.querySelectorAll(".star-btn").forEach((s, i) => {
    s.classList.toggle("lit", i < val);
  });
}
document.querySelectorAll(".star-btn").forEach((s, i) => {
  s.addEventListener("click", () => {
    $("pl_confidence").dataset.val = String(i + 1);
    renderStars(i + 1);
  });
});

/* Pre-log checklist */
function renderPreLogChecklist() {
  const el = $("pl_checklist");
  if (!el) return;
  const items = getChecklistItems();
  if (!items.length) { el.innerHTML = `<div style="font-size:12px;color:var(--fg3);padding:4px 0">No checklist items. Add them in Settings.</div>`; return; }
  el.innerHTML = `<div class="chk-list">${items.map((item, i) => `
    <div class="chk-item">
      <div class="chk-box" data-i="${i}" onclick="togglePreCheck(this)">✓</div>
      <span class="chk-label">${esc(item)}</span>
    </div>`).join("")}</div>`;
}

function togglePreCheck(el) {
  el.classList.toggle("checked");
}

$("pl_confirm").addEventListener("click", () => {
  if (!lastCalc) return;
  const lc = lastCalc;
  const confidence = parseInt($("pl_confidence").dataset.val) || 3;
  const unchecked  = document.querySelectorAll("#pl_checklist .chk-box:not(.checked)").length;
  const targetPx   = lc.targetPrice || (lc.targets && lc.targets[2] ? lc.targets[2].tp : (lc.isLong ? lc.entry + Math.abs(lc.entry - lc.sl) * 2 : lc.entry - Math.abs(lc.entry - lc.sl) * 2));
  const symLabel   = lc.symbolName && lc.symbolName !== "Equity" ? lc.symbolName : "";

  const t = {
    id: uid(),
    date: todayStr(),
    ts: Date.now(),
    margin: lc.margin > 0 ? Math.round(lc.margin) : null,   // margin the calculator says this trade needs (an estimate; short options can be corrected on close)
    marginActual: false,
    market: lc.market || "NSE Equity",
    symbol: lc.symbol || null,
    instrument: lc.instrument || null,
    optType: lc.optType || null,
    leverage: lc.cryptoLev || null,
    fx: lc.fx || null,
    ccy: lc.instrument === "crypto" ? "USDT" : null,
    liq: lc.liq || null,
    dir:    lc.isLong ? "LONG" : "SHORT",
    entry:  lc.entry,
    sl:     lc.sl,
    target: parseFloat(targetPx.toFixed(2)),
    qty:    Math.round(lc.units * (lc.isLots ? lc.lotSize : 1) * 1e8) / 1e8,
    lots:   lc.isLots ? lc.units : null,
    lotSize: lc.isLots ? lc.lotSize : null,
    exit:   null,
    exits:  [],
    fees:   0,
    notes:  $("pl_notes").value.trim(),
    setup:  selectedSetupTags.join(", ") || "",
    mistakes: [...selectedMistakeTags],
    confidence,
    checklistSkipped: unchecked > 0 && document.documentElement.dataset.ui === "pro",
  };
  logTrade(t);
  $("preLogModal").hidden = true;
  renderTodayTrades();
  if (typeof renderDailyBanner === "function") renderDailyBanner();
  showToast(`✓ Logged ${lc.units} ${lc.isLots ? (lc.units === 1 ? "lot" : "lots") : "shares"} ${logPaper ? "as a paper trade" : "to Journal"}`);
});

$("pl_cancel").addEventListener("click", () => { $("preLogModal").hidden = true; });
$("preLogModal").addEventListener("click", e => { if (e.target === $("preLogModal")) $("preLogModal").hidden = true; });

$("j_market").addEventListener("change", () => { $("j_hint").hidden = $("j_market").value !== "Crypto"; });
$("j_symbol").addEventListener("input", () => {
  const sym = SYMBOLS.find(x => x.name === cleanSymbol($("j_symbol").value));
  if (sym) $("j_market").value = marketForSymbol(sym, sym.indexOnly || FNO_MARKETS.includes($("j_market").value) ? "options" : "equity");
});

$("cancelAddBtn").addEventListener("click", () => { $("addForm").hidden = true; editId = null; });

$("saveTradeBtn").addEventListener("click", () => {
  const t = {
    id:     editId || uid(),
    date:   $("j_date").value,
    market: $("j_market").value,
    symbol: cleanSymbol($("j_symbol").value) || null,
    ...($("j_market").value === "Crypto" ? { instrument: "crypto", fx: rememberedFx(), ccy: "USDT" } : {}),
    dir:    $("j_dir").value,
    entry:  parseFloat($("j_entry").value)  || null,
    sl:     parseFloat($("j_sl").value)     || null,
    target: parseFloat($("j_target").value) || null,
    exit:   parseFloat($("j_exit").value)   || null,
    qty:    parseFloat($("j_qty").value)    || null,
    fees:   parseFloat($("j_fees").value)   || 0,
    notes:  $("j_notes").value.trim(),
    setup:  $("j_setup").value.trim() || selectedSetupTags.join(", "),
    mistakes: [...selectedMistakeTags],
    exits: [],
  };
  if (!t.entry || !t.qty) { tmAsk({ title: "Missing details", body: "Entry price and Qty are required.", ok: "OK", cancel: false }); return; }
  if (t.entry <= 0 || t.qty <= 0 || [t.sl, t.target, t.exit].some(v => v != null && v <= 0) || t.fees < 0) { tmAsk({ title: "Check the numbers", body: "Prices and quantity must be greater than zero, and fees cannot be negative.", ok: "OK", cancel: false }); return; }
  const paper = editId ? isPaper(editId) : TMPaper.view() === "paper";                        // the form belongs to the list that is on screen
  if (editId) inBook(editId, l => l.map(x => x.id === editId ? t : x));
  else (paper ? paperTrades : trades).push(t);
  saveBook(paper);
  $("addForm").hidden = true;
  editId = null;
  refreshJournal();
});

/* ── Filters ── */
["flt_market","flt_dir","flt_result"].forEach(id => { $(id).addEventListener("change", renderReports); });

/* ══════════════ TRADE DETAILS: the one-tap way to tidy a trade you logged in a hurry ══════════════ */
let detailsId = null;
function openDetails(id) {
  const t = tradeById(id); if (!t) return;
  detailsId = id;
  $("d_info").textContent = `${t.dir} · ${t.date} · Entry ₹${t.entry}`;
  $("d_market").value = MARKETS.includes(t.market) ? t.market : "Other";
  $("d_symbol").value = t.symbol || "";
  $("d_setup").value  = t.setup || "";
  $("d_notes").value  = t.notes || "";
  $("d_cry").hidden = t.instrument !== "crypto";
  $("d_lev").value  = t.leverage || "";
  $("d_fx").value   = t.fx || "";
  $("detailsModal").hidden = false;
  $("d_symbol").focus();
}
function closeDetails() { $("detailsModal").hidden = true; detailsId = null; }
$("d_symbol").addEventListener("input", () => {            // a known symbol picks its own market
  const sym = SYMBOLS.find(x => x.name === cleanSymbol($("d_symbol").value));
  if (!sym) return;
  const t = tradeById(detailsId);
  const inst = sym.indexOnly ? "options" : ((t && t.instrument) || (FNO_MARKETS.includes($("d_market").value) ? "options" : "equity"));
  $("d_market").value = marketForSymbol(sym, inst);
});
$("d_save").addEventListener("click", () => {
  const t = tradeById(detailsId); if (!t) return;
  t.market = $("d_market").value;
  t.symbol = cleanSymbol($("d_symbol").value) || null;
  t.setup  = $("d_setup").value.trim();
  t.notes  = $("d_notes").value.trim();
  if (t.instrument === "crypto") {
    t.leverage = parseFloat($("d_lev").value) || null;
    const fx = parseFloat($("d_fx").value); if (fx > 0) t.fx = fx;
  }
  saveBook(isPaper(t.id));
  closeDetails();
  if (!$("tab-journal").hidden) refreshJournal();
  showToast("✓ Trade updated");
});
$("d_cancel").addEventListener("click", closeDetails);
$("detailsModal").addEventListener("click", e => { if (e.target === $("detailsModal")) closeDetails(); });

/* ══════════════ CLOSE TRADE MODAL ══════════════ */
let closeTradeId  = null;
let partialMode   = false;

const exitedQty = t => (t.exits || []).reduce((s, ex) => s + (ex.qty || 0), 0);                       // already sold in partial exits
const openQty   = t => Math.max(0, (t.qty || 0) - exitedQty(t));                                       // what is still open
const closeDefaultQty = t => (exitedQty(t) > 0 ? openQty(t) : t.qty) || "";                          // closing the rest: offer what is left, not the original total
const closeQtyLabel   = t => exitedQty(t) > 0 ? `Exit Qty (remaining: ${openQty(t)})` : `Exit Qty (total: ${t.qty})`;
function openCloseModal(id) {
  const t = tradeById(id); if (!t) return;
  closeTradeId = id;
  partialMode  = false;
  $("cm_info").textContent  = `${t.dir} · ${t.market} · ${t.date}`;
  $("cm_entry").value = t.entry || "";
  $("cm_exit").value  = "";
  $("cm_qty").value   = closeDefaultQty(t);
  $("cm_fees").value  = "";
  feesTouched = false;
  $("cm_funding_wrap").hidden = t.instrument !== "crypto";
  const shortOpt = t.margin != null && t.instrument === "options" && t.dir === "SHORT";
  $("cm_margin_wrap").hidden = !shortOpt;
  $("cm_margin").value = shortOpt ? t.margin : "";
  $("cm_funding").value = "";
  $("cm_notes").value = t.notes || "";
  // Show existing partial exits
  renderPartialExitList(t);
  $("cm_full_btn").classList.add("active");
  $("cm_partial_btn").classList.remove("active");
  $("cm_partial_label").textContent = closeQtyLabel(t);
  $("cm_hit_sl").onclick = () => { $("cm_exit").value = t.sl     || ""; autoCryptoFees(); $("cm_exit").focus(); };
  $("cm_hit_tp").onclick = () => { $("cm_exit").value = t.target || ""; autoCryptoFees(); $("cm_exit").focus(); };
  $("closeModal").hidden = false;
  $("cm_exit").focus();
}

let feesTouched = false;
/* Fill the Fees box with the round-trip taker fee + GST for the quantity being closed, unless the user typed their own. */
function autoCryptoFees() {
  const t = tradeById(closeTradeId);
  if (!t || t.instrument !== "crypto" || feesTouched || getAppSettings().showFees !== true) return;   // fees are only filled in when the user has turned them on
  const exit = parseFloat($("cm_exit").value), qty = parseFloat($("cm_qty").value) || t.qty;
  if (!(exit > 0) || !(qty > 0)) return;
  const f = cryptoFeeCfg(), entry = parseFloat($("cm_entry").value) || t.entry;
  $("cm_fees").value = Math.round(qty * (entry + exit) * (f.taker / 100) * (1 + f.gst / 100) * (t.fx || 1) * 100) / 100;
}
$("cm_exit").addEventListener("input", autoCryptoFees);
$("cm_qty").addEventListener("input", autoCryptoFees);
$("cm_fees").addEventListener("input", () => { feesTouched = true; });

function renderPartialExitList(t) {
  const wrap = $("cm_exits_list"); if (!wrap) return;
  if (!t.exits || !t.exits.length) { wrap.innerHTML = ""; return; }
  const dir = t.dir === "LONG" ? 1 : -1;
  wrap.innerHTML = `<div style="font-size:11px;color:var(--fg3);margin-bottom:4px">Previous exits:</div>` +
    t.exits.map(ex => {
      const pnl = dir * (ex.price - t.entry) * ex.qty * fxOf(t) - (ex.fees || 0);
      return `<div class="exit-item">
        <span>${esc(ex.date || "")}</span>
        <span class="td-mono">Qty ${esc(ex.qty)} @ ${esc(ex.price)}</span>
        <span class="${pnl >= 0 ? "td-pos" : "td-neg"}">${fmtINR(pnl)}</span>
      </div>`;
    }).join("");
}

$("cm_full_btn").addEventListener("click", () => {
  partialMode = false;
  $("cm_full_btn").classList.add("active");
  $("cm_partial_btn").classList.remove("active");
  const t = tradeById(closeTradeId);
  if (t) $("cm_partial_label").textContent = closeQtyLabel(t);
  $("cm_qty").value = t ? closeDefaultQty(t) : "";
});

$("cm_partial_btn").addEventListener("click", () => {
  partialMode = true;
  $("cm_partial_btn").classList.add("active");
  $("cm_full_btn").classList.remove("active");
  const t = tradeById(closeTradeId);
  const remaining = t ? (t.qty - (t.exits || []).reduce((s, ex) => s + ex.qty, 0)) : "";
  $("cm_partial_label").textContent = `Exit Qty (remaining: ${remaining})`;
  $("cm_qty").value = "";
});

$("cm_cancel").addEventListener("click",  () => { $("closeModal").hidden = true; closeTradeId = null; });
$("closeModal").addEventListener("click", e  => { if (e.target === $("closeModal")) { $("closeModal").hidden = true; closeTradeId = null; } });

$("cm_confirm").addEventListener("click", () => {
  const exit = parseFloat($("cm_exit").value);
  if (!exit) { $("cm_exit").focus(); return; }
  const open = tradeById(closeTradeId);
  const stillOpen = open ? Math.max(0, (open.qty || 0) - (open.exits || []).reduce((s, ex) => s + (ex.qty || 0), 0)) : 0;
  const exitQty  = parseFloat($("cm_qty").value)  || 0;
  const exitFees = Math.max(0, parseFloat($("cm_fees").value) || 0);
  if (exitQty < 0 || exitQty > stillOpen + 1e-9) { showToast("Quantity must be between 0 and " + stillOpen + " (what is still open)."); $("cm_qty").focus(); return; }
  const funding  = parseFloat($("cm_funding").value) || 0;
  inBook(closeTradeId, l => l.map(t => {
    if (t.id !== closeTradeId) return t;
    const updated = { ...t,
      entry: parseFloat($("cm_entry").value) || t.entry,
      notes: $("cm_notes").value.trim() || t.notes || "",
    };
    if (t.instrument === "crypto") updated.funding = (t.funding || 0) + funding;
    const realMgn = parseFloat($("cm_margin").value);
    if (!$("cm_margin_wrap").hidden && realMgn >= 0) { if (realMgn !== t.margin) updated.marginActual = true; updated.margin = realMgn; }
    const partialExit = { price: exit, qty: exitQty || stillOpen || t.qty, fees: exitFees, date: todayStr(), ts: Date.now() };
    if (!updated.exits) updated.exits = [];
    updated.exits = [...updated.exits, partialExit];
    if (!partialMode) {
      // Full exit: also set legacy exit field
      updated.exit = exit;
      updated.fees = exitFees;
      updated.qty  = exitedQty(t) + (parseFloat($("cm_qty").value) || stillOpen || t.qty);   // earlier partial exits stay part of the position
    }
    return updated;
  }));
  saveBook(isPaper(closeTradeId));
  $("closeModal").hidden = true; closeTradeId = null;
  refreshJournal();
});

/* ══════════════ TODAY'S TRADES ══════════════ */
function deleteTrade(id) {
  const paper = isPaper(id), list = () => paper ? paperTrades : trades, i = list().findIndex(t => t.id === id);
  if (i < 0) return;
  const removed = list().splice(i, 1)[0];
  const redraw = () => { saveBook(paper); if (typeof refreshJournal === "function") refreshJournal(); if (typeof renderDailyBanner === "function") renderDailyBanner(); };
  redraw();
  showToast("Trade deleted", { label: "Undo", fn: () => { list().splice(Math.min(i, list().length), 0, removed); redraw(); showToast("Trade restored"); } });
}
const deleteTodayTrade = deleteTrade;

function symChip(t) {
  return t.symbol ? ` <span class="sym-chip">${esc(t.symbol)}${t.optType ? " " + esc(t.optType) : ""}</span>` : "";
}
function editBtnFor(t) {
  return `<button class="btn btn-ghost btn-sm" style="font-size:10px;padding:2px 6px;color:var(--fg3)" onclick="openDetails('${t.id}')" title="Edit market, symbol and notes">✎</button>`;
}

const px  = (t, v) => v ? (t.instrument === "crypto" ? "$" + fmtUsd(v) : v) : "—";          // table cells
const pxs = (t, v) => v ? (t.instrument === "crypto" ? "$" + fmtUsd(v) : "₹" + v) : "—";   // with currency symbol
function buysOf(t) {                         // every purchase that makes up the position, oldest first
  if (t.adds && t.adds.length) return [{ date: t.date, price: t.entry0, qty: t.qty0 }].concat(t.adds);
  return [{ date: t.date, price: t.entry, qty: t.qty }];
}
function tradeName(t) { return t.symbol ? esc(t.symbol) + (t.optType ? " " + esc(t.optType) : "") : esc(t.market || "Trade"); }
function shortDate(d) { return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : ""; }
function qtyLabel(t) {
  if (t.instrument === "crypto") return (t.lots ? `${t.lots} lot${t.lots === 1 ? "" : "s"} × ${t.lotSize} = ${t.qty}` : `${t.qty}`) + (t.leverage ? " · " + esc(t.leverage) + "× lev" : "");
  const n = t.adds && t.adds.length ? ` · avg of ${t.adds.length + 1} buys` : "";
  return (t.lots ? `${t.lots} lot${t.lots === 1 ? "" : "s"} × ${t.lotSize} = ${t.qty}` : (t.qty || "—")) + n;
}

function renderTodayTrades() {
  const today  = todayStr();
  $("today_date").textContent = new Date().toLocaleDateString("en-IN", { weekday:"short", day:"numeric", month:"short" });
  const todays = (logPaper ? paperTrades : trades).filter(t => t.date === today);
  const ext    = logPaper && typeof TMPaper !== "undefined" ? TMPaper.today() : { n: 0, pnl: 0, html: "" };      // the extension's paper trades of today, listed with yours
  $("today_mode").hidden = !logPaper; todayEmptyText();
  const list   = $("today_list");
  const empty  = $("today_empty");
  if (!todays.length && !ext.n) { list.innerHTML = ""; empty.style.display = "flex"; return; }
  empty.style.display = "none";

  const closedTodays = todays.filter(t => isClosed(t)), realizedTodays = todays.filter(hasRealized);
  const todayPnlVal = realizedTodays.reduce((s, t) => s + (pnlForTrade(t) || 0), ext.pnl);
  const partialToday = realizedTodays.length - closedTodays.length;
  const pnlSummaryHTML = realizedTodays.length || ext.n ? `
    <div class="today-sum ${todayPnlVal > 0 ? "pos" : todayPnlVal < 0 ? "neg" : ""}">
      <span style="font-size:11px;color:var(--fg2);font-weight:500">Today's ${logPaper ? "Paper" : "Realized"} P&amp;L · ${closedTodays.length + ext.n} closed${partialToday ? " + " + partialToday + " partly closed" : ""}</span>
      <span class="td-mono ${todayPnlVal>=0?'td-pos':'td-neg'}" style="font-weight:700;font-size:16px">${todayPnlVal > 0 ? "+" : ""}${fmtINR(todayPnlVal)}</span>
    </div>` : "";

  list.innerHTML = pnlSummaryHTML + todays.map(tradeRow).join("") + ext.html;
  if (typeof renderDailyBanner === "function") renderDailyBanner();
}
function todayEmptyText() { $("today_empty").querySelector("b").textContent = logPaper ? "No paper trades yet today" : "No trades yet today"; }
/* One trade as a box with its buttons: Today's Trades, and the paper trades in the Journal */
function tradeRow(t) {
    const pnl    = pnlForTrade(t);
    const closed = isClosed(t);
    const pnlStr = !closed ? `<span style="color:var(--fg3)">OPEN</span>` : `<span class="${pnl>=0?'td-pos':'td-neg'}">${fmtINR(pnl)}</span>`;
    const badge  = t.dir === "LONG" ? `<span class="badge long">▲ LONG</span>` : `<span class="badge short">▼ SHORT</span>`;
    const res    = !closed ? `<span class="badge open" style="font-size:10px">OPEN</span>`
      : pnl > 0 ? `<span class="badge win" style="font-size:10px">WIN</span>`
      : `<span class="badge loss" style="font-size:10px">LOSS</span>`;
    const closeBtn = !closed ? `<button class="btn btn-ghost btn-sm" style="font-size:11px;padding:3px 10px;margin-right:6px" onclick="openAddModal('${t.id}')" title="Bought more? Add to this position and see your new average">＋ Add</button><button class="btn btn-danger btn-sm" style="font-size:11px;padding:3px 10px" onclick="openCloseModal('${t.id}')">Close</button>` : "";
    const delBtn   = `<button class="btn btn-ghost btn-sm" style="font-size:10px;padding:2px 6px;color:var(--fg3)" onclick="deleteTodayTrade('${t.id}')" title="Delete trade">✕</button>`;
    const setupTag = t.setup ? `<span style="font-size:10px;color:var(--accent);background:var(--accent-dim);border-radius:3px;padding:1px 6px">${esc(t.setup)}</span>` : "";
    return `<div class="today-trade ${!closed ? "is-open" : pnl > 0 ? "is-win" : "is-loss"}" data-id="${t.id}">
      <div class="today-trade-top">
        ${badge}
        <span style="font-size:12px;font-weight:600">${esc(t.market)}</span>${symChip(t)}
        ${res}
        ${setupTag}
        <span class="today-trade-pnl">${pnlStr}</span>
        ${editBtnFor(t)}
        ${delBtn}
      </div>
      <div class="today-trade-meta">E: ${pxs(t, t.entry)} · SL: ${pxs(t, t.sl)} · Qty: ${qtyLabel(t)}${t.margin != null ? ` · Margin: ₹${fmtP(t.margin, 0)} (${t.marginActual ? "actual" : "est."})` : ""}${closed?` · Exit: ${t.exit ? pxs(t, t.exit) : "partial"}`:""}</div>
      ${closeBtn ? `<div style="margin-top:8px;text-align:right">${closeBtn}</div>` : ""}
    </div>`;
}

/* ══════════════ MONTHLY CALENDAR ══════════════ */
function renderCalendar() {
  const wrap = $("cal_wrap"); if (!wrap) return;
  if (!trades.length) { wrap.innerHTML = ""; return; }
  const dayPnl = {};
  trades.forEach(t => {
    if (!hasRealized(t) || !t.date || !inRange(t)) return;
    const pnl = pnlForTrade(t); if (pnl === null) return;
    dayPnl[t.date] = (dayPnl[t.date] || 0) + pnl;
  });
  const today     = todayStr();
  /* Only months that hold trades are shown (plus the current month). Dates outside a chosen range are left out. */
  const monthsWithData = [...new Set(trades.filter(t => t.date && inRange(t)).map(t => t.date.slice(0,7)))].sort();
  const currentMo = today.slice(0,7);
  if (!monthsWithData.includes(currentMo) && (!rangeActive() || inRange({ date: today }))) monthsWithData.push(currentMo);
  const showMonths = monthsWithData;
  const DOWS = ["S","M","T","W","T","F","S"];

  const monthHTML = showMonths.map(mo => {
    const [yr, mn] = mo.split("-").map(Number);
    const firstDay   = new Date(yr, mn-1, 1).getDay();
    const daysInMonth = new Date(yr, mn, 0).getDate();
    const label      = new Date(yr, mn-1, 1).toLocaleString("default", { month:"short", year:"numeric" });
    const moPnl      = Object.entries(dayPnl).filter(([d]) => d.startsWith(mo)).reduce((s,[,v]) => s+v, 0);
    const tradingDays = Object.keys(dayPnl).filter(d => d.startsWith(mo)).length;
    const cells = [];
    DOWS.forEach(d => cells.push(`<div class="cal-dow">${d}</div>`));
    for (let i = 0; i < firstDay; i++) cells.push(`<div class="cal-day"></div>`);
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${yr}-${String(mn).padStart(2,"0")}-${String(d).padStart(2,"0")}`;
      const pnl     = dayPnl[dateStr];
      const cls     = pnl === undefined ? "cal-day" : pnl > 0 ? "cal-day win" : "cal-day loss";
      const todayCls = dateStr === today ? " today-dot" : "";
      cells.push(`<div class="${cls}${todayCls}" title="${dateStr}${pnl!==undefined?" · "+fmtINR(pnl):""}">${d}</div>`);
    }
    const pnlStr = tradingDays
      ? `<span class="${moPnl>=0?"td-pos":"td-neg"}">${fmtINR(moPnl)}</span> · ${tradingDays} day${tradingDays!==1?"s":""}`
      : `<span style="color:var(--fg3)">No closed trades</span>`;
    return `<div class="cal-month">
      <div class="cal-month-title">${label}</div>
      <div class="cal-grid">${cells.join("")}</div>
      <div class="cal-summary">${pnlStr}</div>
    </div>`;
  });

  const byYear = {};
  showMonths.forEach((mo, i) => { (byYear[mo.slice(0,4)] = byYear[mo.slice(0,4)] || []).push(monthHTML[i]); });
  const years = Object.keys(byYear).sort((x, y) => y - x);                     // newest year first
  let html;
  if (years.length <= 1) {
    html = `<div class="cal-section" style="--n:${monthHTML.length}">${monthHTML.join("")}</div>`;              // one year: no year group, just the months
  } else {
    html = years.map(y => {
      const yPnl = Object.entries(dayPnl).filter(([d]) => d.startsWith(y)).reduce((s2, [, v]) => s2 + v, 0);
      const yDays = Object.keys(dayPnl).filter(d => d.startsWith(y)).length;
      const ysum = yDays ? `<span class="${yPnl >= 0 ? "td-pos" : "td-neg"}">${fmtINR(yPnl)}</span> \u00b7 ${yDays} day${yDays !== 1 ? "s" : ""}` : "No closed trades";
      return `<details class="cal-year"${y === today.slice(0,4) ? " open" : ""}><summary>${y}<span class="cal-ysum">${ysum}</span></summary><div class="cal-section">${byYear[y].join("")}</div></details>`;
    }).join("");
  }

  wrap.innerHTML = `<div class="p-title" style="margin-bottom:10px">Monthly performance</div><div class="perf${years.length > 1 ? " by-year" : ""}">${html}${perfPanel(dayPnl)}</div>`;
  wrap.querySelectorAll(".cal-section").forEach(s => { s.scrollLeft = s.scrollWidth; });   // phones: start at the newest month
  const box = wrap.querySelector(".eq-plot");
  if (box) {                                                                    // point at the line to read any day
    const days = Object.keys(dayPnl).sort(), read = wrap.querySelector(".eq-read"), rest = read.innerHTML, line = box.querySelector(".eq-cur");
    let run = 0; const totals = days.map(d => run += dayPnl[d]);
    box.addEventListener("pointermove", e => {
      const r = box.getBoundingClientRect(), i = Math.max(1, Math.min(days.length, Math.round((e.clientX - r.left) / r.width * days.length)));
      line.style.left = i / days.length * 100 + "%"; line.hidden = false;
      const v = dayPnl[days[i - 1]];
      read.innerHTML = `${esc(shortDate(days[i - 1]))} <b class="${tone(v)}">${v > 0 ? "+" : ""}${fmtINR(v)}</b> · total ${fmtINR(totals[i - 1])}`;
    });
    box.addEventListener("pointerleave", () => { line.hidden = true; read.innerHTML = rest; });
  }
}

/* The space beside the calendar: running profit as a line, and the figures that explain it. Follows the same date range. */
function perfPanel(dayPnl) {
  const days = Object.keys(dayPnl).sort();
  if (!days.length) return "";
  let run = 0; const pts = [0, ...days.map(d => run += dayPnl[d])];
  const hi = Math.max(...pts), lo = Math.min(...pts), span = hi - lo || 1, H = 100;
  const x = i => +(i / days.length * 100).toFixed(3), y = v => +((hi - v) / span * H).toFixed(2);
  const d = pts.map((v, i) => (i ? "L" : "M") + x(i) + " " + y(v)).join(""), up = run >= 0 ? "up" : "down";
  const list = trades.filter(t => inRange(t) && hasRealized(t)).map(t => pnlForTrade(t) || 0);
  const W = list.filter(v => v > 0), L = list.filter(v => v < 0), sum = a => a.reduce((s, v) => s + v, 0);
  const best = days.reduce((a, b) => dayPnl[b] > dayPnl[a] ? b : a), worst = days.reduce((a, b) => dayPnl[b] < dayPnl[a] ? b : a);
  const m = v => fmtINR(Math.abs(v) >= 100 ? Math.round(v) : v).replace(/\.00$/, "");      // whole rupees: this is an overview
  const row = (k, v, cls) => `<div><span>${k}</span><b class="${cls || ""}">${v}</b></div>`;
  return `<section class="eq" aria-label="Running profit and loss">
    <div class="eq-chart">
      <div class="eq-head"><span>Running profit and loss</span><span class="eq-read">${days.length} trading day${days.length !== 1 ? "s" : ""} · total <b class="${tone(run)}">${m(run)}</b></span></div>
      ${days.length < 2 ? `<div class="eq-wait">Your profit line starts here. It draws itself once you have closed trades on two or more days.</div>` : `<div class="eq-body"><div class="eq-y"><span>${m(hi)}</span><span>${m(lo)}</span></div>
        <div class="eq-plot"><svg viewBox="0 0 100 ${H}" preserveAspectRatio="none" aria-hidden="true"><path class="eq-fill ${up}" d="${d}L100 ${y(0)}L0 ${y(0)}Z"/><line class="eq-zero" x1="0" x2="100" y1="${y(0)}" y2="${y(0)}"/><path class="eq-line ${up}" d="${d}"/></svg><i class="eq-cur" hidden></i></div></div>
      <div class="eq-x"><span>${esc(shortDate(days[0]))}</span><span>${esc(shortDate(days[days.length - 1]))}</span></div>`}
    </div>
    <div class="eq-facts">
      ${row("Best day", dayPnl[best] > 0 ? m(dayPnl[best]) : "—", dayPnl[best] > 0 ? "td-pos" : "")}
      ${row("Worst day", dayPnl[worst] < 0 ? m(dayPnl[worst]) : "—", dayPnl[worst] < 0 ? "td-neg" : "")}
      ${row("Average win", W.length ? m(sum(W) / W.length) : "—", W.length ? "td-pos" : "")}
      ${row("Average loss", L.length ? m(sum(L) / L.length) : "—", L.length ? "td-neg" : "")}
      ${row('<span title="Total won divided by total lost. Above 1 means you are making money.">Profit factor</span>', W.length && L.length ? (sum(W) / -sum(L)).toFixed(2) : "—")}
    </div>
  </section>`;
}

/* ══════════════ TOGGLE FUNCTIONS (called from HTML onclick) ══════════════ */
function toggleYear(btn, yr) {
  const caret = btn.querySelector('.rep-caret'), opening = !caret.classList.contains('open');
  document.querySelectorAll('tr.mo-row[data-yr="' + yr + '"]').forEach(r => { r.style.display = opening ? '' : 'none'; });
  if (!opening) {                                   // folding a year folds everything under it
    document.querySelectorAll('tr.dy-row[data-mo^="' + yr + '"], tr.tr-row[data-mo^="' + yr + '"]').forEach(r => { r.style.display = 'none'; });
    document.querySelectorAll('tr.mo-row[data-yr="' + yr + '"] .rep-caret, tr.dy-row[data-mo^="' + yr + '"] .rep-caret').forEach(x => x.classList.remove('open'));
  }
  caret.classList.toggle('open');
}
function toggleMonth(btn, moId) {
  const opening = !btn.querySelector('.rep-caret').classList.contains('open');
  document.querySelectorAll('tr.dy-row[data-mo="'+moId+'"]').forEach(r => { r.style.display = opening ? '' : 'none'; });
  if (!opening) {
    document.querySelectorAll('tr.tr-row[data-mo="'+moId+'"]').forEach(r => { r.style.display = 'none'; });
    document.querySelectorAll('tr.dy-row[data-mo="'+moId+'"] .rep-caret').forEach(c => c.classList.remove('open'));
  }
  btn.querySelector('.rep-caret').classList.toggle('open');
}
function toggleDay(btn, dayId) {
  const caret = btn.querySelector('.rep-caret');
  const opening = !caret.classList.contains('open');
  if (opening && !btn.dataset.loaded) {          // trade rows are only built the first time a day is opened
    const d = repDays.get(dayId);
    if (d) btn.insertAdjacentHTML("afterend", (JMODE === "all" ? (JUSD = true) : (JMIX = JMODE === "mix"), d.trades.map(t => repTradeRow(t, dayId, d.mo)).join("")) + (JUSD = false, JMIX = false, ""));
    btn.dataset.loaded = "1";
  }
  document.querySelectorAll('tr.tr-row[data-grp="'+dayId+'"]').forEach(r => { r.style.display = opening ? '' : 'none'; });
  caret.classList.toggle('open');
}

/* ══════════════ REPORTS ══════════════ */
function grossPnl(t) {
  const dir = t.dir === "LONG" ? 1 : -1, k = fxOf(t) / jFx(t);
  if (t.exits && t.exits.length) return t.exits.reduce((s, ex) => s + dir * (ex.price - t.entry) * ex.qty * k, 0);
  return t.exit ? dir * (t.exit - t.entry) * t.qty * k : null;
}
/* Full Indian grouping (₹3,42,819), like a broker statement. */
function fullINR(v, plain) {
  const intl = window.TM_REGION && !TM_REGION.inr, loc = intl ? "en-US" : "en-IN";           // India keeps its own digit grouping
  const a = Math.abs(v), s = a >= 100 ? Math.round(a).toLocaleString(loc) : a.toLocaleString(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (v < 0 ? "−" : plain || v === 0 ? "" : "+") + (JUSD ? "$" : intl ? TM_REGION.pre : "₹") + s;
}
const signed = v => fullINR(v);
const pctTxt = v => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(Math.abs(v) >= 10 ? 1 : 2) + "%";
const tone = v => v > 0 ? "td-pos" : v < 0 ? "td-neg" : "td-muted";
/* Margin a trade ties up: the estimate saved when it was logged from the calculator, otherwise its full value. */
function capitalUsed(t) {
  if (t.margin > 0) return t.margin / jFx(t);
  const v = (t.entry || 0) * (t.qty || 0) * fxOf(t) / jFx(t);
  return v > 0 ? v : null;
}
/* Peak margin: the most capital in use at any one time.
   Trades that overlap (a position held across the same days, or two intraday trades open at once) are added together;
   trades that do not overlap are NOT, because the same money is used again. Without clock times, intraday trades on one day
   are treated as one after another, so that day counts the largest one. */
const dayNum = s => /^\d{4}-\d{2}-\d{2}$/.test(s || "") ? Math.floor(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5) : null;
function peakMargin(list) {
  const multi = {}, same = {}, today = dayNum(todayStr());
  list.forEach(t => {
    const m = capitalUsed(t), s = dayNum(t.date); if (!m || s === null) return;
    let e = isClosed(t) ? dayNum(exitDateOf(t) || t.date) : today;
    if (e === null || e < s) e = s;
    if (e > s) { for (let d = s; d <= Math.min(e, s + 400); d++) multi[d] = (multi[d] || 0) + m; }
    else (same[s] = same[s] || []).push({ m, a: t.ts, b: t.exits && t.exits.length ? t.exits[t.exits.length - 1].ts : null });
  });
  let peak = 0;
  new Set([...Object.keys(multi), ...Object.keys(same)].map(Number)).forEach(d => {
    const g = same[d] || []; let intra = 0;
    if (g.length) {
      if (g.every(x => x.a && x.b)) {                                           // real times known: sweep through the day
        const ev = []; g.forEach(x => ev.push([x.a, x.m], [x.b, -x.m]));
        ev.sort((p, q) => p[0] - q[0] || p[1] - q[1]);                           // a close frees its money before the next open
        let cur = 0; ev.forEach(([, v]) => { cur += v; intra = Math.max(intra, cur); });
      } else intra = Math.max(...g.map(x => x.m));
    }
    peak = Math.max(peak, (multi[d] || 0) + intra);
  });
  return peak;
}
function exitDateOf(t) { return t.exits && t.exits.length ? t.exits[t.exits.length - 1].date : null; }
function daysHeld(t) {
  const a = t.date, b = exitDateOf(t) || (isClosed(t) ? t.date : todayStr());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a || "") || !/^\d{4}-\d{2}-\d{2}$/.test(b || "")) return null;
  return Math.max(0, Math.round((new Date(b + "T00:00:00") - new Date(a + "T00:00:00")) / 864e5));
}
function repTradeRow(t, dayId, moKey) {
  if (JMIX && t.instrument === "crypto") { JUSD = true; try { return repTradeRowIn(t, dayId, moKey); } finally { JUSD = false; } }
  return repTradeRowIn(t, dayId, moKey);
}
function repTradeRowIn(t, dayId, moKey) {
  const pnl = pnlForTrade(t), rr = rrActual(t), closed = isClosed(t);
  const cap = capitalUsed(t), ret = pnl !== null && cap ? pnl / cap * 100 : null;
  const partial = !t.exit && t.exits && t.exits.length;
  const result = !closed ? `<span class="pill pill-open">${partial ? "PARTIAL" : "OPEN"}</span>` : pnl > 0 ? '<span class="pill pill-win">WIN</span>' : '<span class="pill pill-loss">LOSS</span>';
  const xd = exitDateOf(t), exitTxt = t.exit ? px(t, t.exit) + (xd && xd !== t.date ? ` <span class="t-dim">${esc(shortDate(xd))}</span>` : "") : partial ? "partial" : "—";
  const gross = pnl !== null ? grossPnl(t) : null, fees = gross !== null ? gross - pnl : null, held = daysHeld(t);
  const avgTag = t.adds && t.adds.length ? ` <span class="t-dim" title="Average of ${t.adds.length + 1} buys">avg</span>` : "";
  const tip = [t.sl ? "Stop-loss " + px(t, t.sl) : "", t.target ? "Target " + px(t, t.target) : "", gross !== null ? "Gross " + fullINR(gross) : "", rr !== null ? "Result " + (rr >= 0 ? "+" : "−") + Math.abs(rr).toFixed(2) + "R" : "", held !== null ? "Held " + held + (held === 1 ? " day" : " days") : "", t.setup ? "Setup " + t.setup : ""].filter(Boolean).join("  ·  ");
  return `<tr class="tr-row" data-id="${t.id}" data-grp="${dayId}" data-mo="${moKey}" title="${esc(tip)}">
      <td class="c-inst"><b>${tradeName(t)}</b> <span class="${t.dir === "LONG" ? "dir-l" : "dir-s"}">${t.dir === "LONG" ? "▲ LONG" : "▼ SHORT"}</span></td>
      <td class="num">${px(t, t.entry)}${avgTag}</td>
      <td class="num">${exitTxt}</td>
      <td class="num">${t.lots ? t.lots : (t.qty || "—")}</td>
      <td class="num ${pnl !== null ? tone(pnl) : "td-muted"}">${pnl !== null ? signed(pnl) : "—"}</td>
      <td class="num">${cap ? fullINR(cap, true) : "—"}</td>
      <td class="num ${ret !== null ? tone(ret) : "td-muted"}">${ret !== null ? pctTxt(ret) : "—"}</td>
      <td class="c-res">${result}</td>
      <td class="num fee-col">${fees !== null ? fullINR(fees, true) + (t.feesEst ? ' <span class="t-dim" title="Estimated by TradingMath, not from your broker">est.</span>' : "") : "—"}</td>
      <td class="c-act">
        ${!closed ? `<button type="button" class="rep-act rep-add-btn" data-id="${t.id}" title="Bought more? Add to this position and see your new average">＋ Add</button><button type="button" class="rep-act rep-close-btn" data-id="${t.id}">Close</button>` : ""}
        <button type="button" class="rep-act rep-edit-btn" data-id="${t.id}" title="Edit market, symbol and notes">✎</button>
        <button type="button" class="rep-act rep-del-btn" data-id="${t.id}" title="Delete trade">✕</button>
      </td>
    </tr>`;
}

const repDays = new Map();   // dayId -> { trades, mo } so a day's rows can be built when it is first opened

function showJournalEmpty(mode) {          // mode: "empty" (no trades at all) | "filtered" (filters hide everything) | null
  const el = $("jnl_empty"); if (!el) return;
  el.style.display = mode ? "block" : "none";
  if (mode) el.dataset.mode = mode;
}
function renderReports() {
  const fm = $("flt_market") ? $("flt_market").value : "";
  const hasCry = trades.some(t => t.instrument === "crypto"), allCry = trades.length && trades.every(t => t.instrument === "crypto");
  const eligible = fm ? fm === "Crypto" : allCry;
  const co = $("cry_only"); if (co) { co.hidden = !hasCry; co.classList.toggle("on", fm === "Crypto"); co.setAttribute("aria-pressed", String(fm === "Crypto")); }
  const sw = $("ccy_sw"); if (sw) { sw.hidden = !hasCry; const on = getAppSettings().jnlUsd === true; sw.querySelectorAll("button").forEach(b => b.classList.toggle("on", (b.dataset.ccy === "usd") === on)); }
  const usdOn = hasCry && getAppSettings().jnlUsd === true;
  JUSD = !!(usdOn && eligible);          // crypto alone: every figure in dollars
  JMIX = !!(usdOn && !eligible);         // stocks and crypto together: crypto rows in dollars, stock rows and all totals stay in rupees
  JMODE = JUSD ? "all" : JMIX ? "mix" : "";
  try { renderReportsInner(); } finally { JUSD = false; JMIX = false; }
}
function renderReportsInner() {
  if (!trades.length) { $("rep_body").innerHTML = ""; showJournalEmpty("empty"); return; }

  const fMkt = $("flt_market").value;
  const fDir = $("flt_dir").value;
  const fRes = $("flt_result").value;
  const filtered = trades.filter(t => {
    if (!inRange(t))                                        return false;
    if (fMkt && t.market !== fMkt)                          return false;
    if (fDir && t.dir !== fDir)                             return false;
    if (fRes === "win"  && !(isClosed(t) && (pnlForTrade(t)||0) > 0))  return false;
    if (fRes === "loss" && !(isClosed(t) && (pnlForTrade(t)||0) <= 0)) return false;
    if (fRes === "open" && isClosed(t))                     return false;
    return true;
  });

  if (!filtered.length) { $("rep_body").innerHTML = ""; if ($("rng_note")) { $("rng_note").hidden = !rangeActive(); if (rangeActive()) $("rng_note").textContent = "No trades in this date range."; } showJournalEmpty("filtered"); return; }
  showJournalEmpty(null);

  repFiltered = filtered;
  const fset = new Set(filtered);
  repDays.clear();
  const byMonth = {};
  [...trades].sort((a,b) => b.date > a.date ? 1 : -1).forEach(t => {
    const mo  = t.date ? t.date.slice(0,7) : "unknown";
    const day = t.date || "unknown";
    if (!byMonth[mo]) byMonth[mo] = { days:{} };
    if (!byMonth[mo].days[day]) byMonth[mo].days[day] = [];
    byMonth[mo].days[day].push(t);
  });

  const REP_HEAD = `<thead><tr><th class="c-inst">Instrument</th><th class="num">Entry</th><th class="num">Exit</th><th class="num">Lots</th><th class="num">Net P&amp;L</th><th class="num" title="Margin used by each trade. Day and month totals show the PEAK: the most capital in use at one time.">Margin</th><th class="num">Return</th><th class="c-res">Result</th><th class="num fee-col">Fees</th><th class="c-act"></th></tr></thead>`;
  const monthKeys = Object.keys(byMonth), yearsSeen = [...new Set(monthKeys.filter(k => k !== "unknown").map(k => k.slice(0,4)))];
  const showYears = yearsSeen.length > 1;                       // year rows appear only once the journal covers more than one year
  const yrFirst = {}; yearsSeen.forEach(y => { yrFirst[monthKeys.find(k => k.slice(0,4) === y)] = true; });
  const yearRowHTML = y => {
    const ts = filtered.filter(t => t.date && t.date.startsWith(y)), real = ts.filter(hasRealized);
    const yp = real.reduce((s2, t) => s2 + (pnlForTrade(t) || 0), 0);
    return `<tbody><tr class="yr-row" onclick="toggleYear(this,'${y}')"><td class="c-inst" colspan="4"><span class="rep-caret open">&#9654;</span><b>${y}</b> <span class="t-dim">&middot; ${ts.length} trade${ts.length !== 1 ? "s" : ""} &middot; Yearly total</span></td><td class="num"><b class="${real.length ? tone(yp) : ""}">${real.length ? signed(yp) : "&mdash;"}</b></td><td></td><td></td><td></td><td class="fee-col"></td><td></td></tr></tbody>`;   // one cell per column, so the hidden Fees column is skipped when fees are off
  };
  $("rep_body").innerHTML = '<div class="rep-log"><div class="rep-scroll"><table class="rep-log-tbl">' + REP_HEAD + Object.entries(byMonth).map(([mo, {days}]) => {
    const allTrades = Object.values(days).flat().filter(t => fset.has(t));
    if (!allTrades.length) return "";
    const moClosed = allTrades.filter(t => isClosed(t));
    const moWins   = moClosed.filter(t => (pnlForTrade(t)||0) > 0);
    const moReal   = allTrades.filter(hasRealized);
    const moPnl    = moReal.reduce((s,t) => s + (pnlForTrade(t)||0), 0);
    const moLabel  = mo === "unknown" ? "Unknown" : new Date(mo+"-01T00:00:00").toLocaleString("default",{month:"long",year:"numeric"});
    const pnlCls   = moPnl > 0 ? "td-pos" : moPnl < 0 ? "td-neg" : "";

    const daysHTML = Object.entries(days).map(([day, dayTrades]) => {
      const filteredDay = dayTrades.filter(t => fset.has(t));
      if (!filteredDay.length) return "";
      const dayClosed = filteredDay.filter(t => isClosed(t));
      const dayReal   = filteredDay.filter(hasRealized);
      const dayPnlVal = dayReal.reduce((s,t) => s + (pnlForTrade(t)||0), 0);
      const dayWins   = dayClosed.filter(t => (pnlForTrade(t)||0) > 0);
      const dayLosses = dayClosed.filter(t => (pnlForTrade(t)||0) <= 0);
      const pCls      = dayPnlVal > 0 ? "td-pos" : dayPnlVal < 0 ? "td-neg" : "td-muted";
      const dayLabel  = day === "unknown" ? "Unknown" : new Date(day+"T00:00:00").toLocaleDateString("en-IN",{weekday:"short",day:"numeric",month:"short"});
      const dayId     = `d${mo}${day}`.replace(/[^a-z0-9]/gi,"");
      const wl        = `${dayWins.length}W / ${dayLosses.length}L`;

      repDays.set(dayId, { trades: filteredDay, mo: mo.replace(/[^a-z0-9]/gi, "") });

      const dayCap = peakMargin(filteredDay), dayRet = dayCap && dayReal.length ? dayPnlVal / dayCap * 100 : null;
      const dayFees = dayReal.reduce((s, t) => s + (grossPnl(t) - pnlForTrade(t)), 0);
      return `<tr class="dy-row" data-mo="${mo.replace(/[^a-z0-9]/gi,'')}" data-grp="${dayId}" onclick="toggleDay(this,'${dayId}')">
        <td class="c-inst" colspan="4"><span class="rep-caret">▶</span><b>${esc(day === "unknown" ? "Unknown" : day)}</b> <span class="t-dim">· ${filteredDay.length} trade${filteredDay.length!==1?"s":""} · Daily total</span></td>
        <td class="num"><b class="${dayReal.length ? tone(dayPnlVal) : ""}">${dayReal.length ? signed(dayPnlVal) : "—"}</b></td>
        <td class="num" title="Peak margin: the most capital in use at one time that day"><span class="t-dim">peak</span> <b>${dayCap ? fullINR(dayCap, true) : "—"}</b></td>
        <td class="num"><b class="${dayRet !== null ? tone(dayRet) : ""}">${dayRet !== null ? pctTxt(dayRet) : "—"}</b></td>
        <td class="c-res t-dim">${wl}</td>
        <td class="num fee-col">${dayReal.length ? fullINR(dayFees, true) : "—"}</td>
        <td></td>
      </tr>`;
    }).join("");

    const moId = mo.replace(/[^a-z0-9]/gi,"");
    const moCap = peakMargin(allTrades), moRet = moCap && moReal.length ? moPnl / moCap * 100 : null;
    const moFees = moReal.reduce((s, t) => s + (grossPnl(t) - pnlForTrade(t)), 0);
    const yrRow = (showYears && mo !== "unknown" && yrFirst[mo]) ? yearRowHTML(mo.slice(0,4)) : "";
    return yrRow + `<tbody>
          <tr class="mo-row" data-yr="${mo.slice(0,4)}" onclick="toggleMonth(this,'${moId}')">
            <td class="c-inst" colspan="4"><span class="rep-caret open">▶</span><b>${moLabel}</b> <span class="t-dim">· ${allTrades.length} trade${allTrades.length!==1?"s":""} · Monthly total</span></td>
            <td class="num"><b class="${moReal.length ? tone(moPnl) : ""}">${moReal.length ? signed(moPnl) : "—"}</b></td>
            <td class="num" title="Peak margin: the most capital in use at one time this month. Trades that overlap are added together; trades that do not overlap are not."><span class="t-dim">peak</span> <b>${moCap ? fullINR(moCap, true) : "—"}</b></td>
            <td class="num"><b class="${moRet !== null ? tone(moRet) : ""}">${moRet !== null ? pctTxt(moRet) : "—"}</b></td>
            <td class="c-res t-dim">${moWins.length}W / ${moClosed.length-moWins.length}L</td>
            <td class="num fee-col">${moReal.length ? fullINR(moFees, true) : "—"}</td>
            <td class="c-act"><button type="button" class="btn btn-ghost btn-sm rep-share" data-level="trader" onclick="event.stopPropagation();openReportCard('${mo}')" title="Share this month as a card" aria-label="Share this month as a card"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 20v-7M12 20V4M19 20v-10"/></svg></button></td>
          </tr>
          ${daysHTML}
        </tbody>`;
  }).join("") + '</table></div></div>';
  const rn = $("rng_note");
  if (rn) {
    const r = rangeBounds(), fmt = d => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    rn.hidden = !rangeActive();
    if (rangeActive()) rn.textContent = "Showing " + (r.from ? fmt(r.from) : "the start") + " to " + (r.to ? fmt(r.to) : "today") + " \u00b7 " + filtered.length + " trade" + (filtered.length === 1 ? "" : "s");
  }
}

$("rep_body").addEventListener("click", e => {
  const edit = e.target.closest(".rep-edit-btn");
  if (edit) { e.stopPropagation(); openDetails(edit.dataset.id); return; }
  const add = e.target.closest(".rep-add-btn");
  if (add) { e.stopPropagation(); openAddModal(add.dataset.id); return; }
  const close = e.target.closest(".rep-close-btn");
  if (close) { e.stopPropagation(); openCloseModal(close.dataset.id); return; }
  const del = e.target.closest(".rep-del-btn");
  if (del) { e.stopPropagation(); deleteTrade(del.dataset.id); }
});

function drawEquityCurve(closed) {
  if (!closed.length) return '<div class="an-empty">Not enough data</div>';
  let cum = 0;
  const points = [0];
  closed.forEach(t => { cum += pnlForTrade(t)||0; points.push(cum); });
  const W = 560, H = 160, PL = 50, PR = 10, PT = 10, PB = 24;
  const cW = W - PL - PR, cH = H - PT - PB;
  const maxV = Math.max(...points), minV = Math.min(...points);
  const range = (maxV - minV) || 1;
  const xS = i => PL + (i / (points.length - 1)) * cW;
  const yS = v => PT + cH - ((v - minV) / range) * cH;
  const zY = yS(0);
  const lineD = points.map((v,i) => `${i===0?"M":"L"}${xS(i).toFixed(1)},${yS(v).toFixed(1)}`).join(" ");
  const fillD = `M${xS(0).toFixed(1)},${zY.toFixed(1)} ` + points.map((v,i) => `L${xS(i).toFixed(1)},${yS(v).toFixed(1)}`).join(" ") + ` L${xS(points.length-1).toFixed(1)},${zY.toFixed(1)} Z`;
  const finalColor = cum >= 0 ? "#22c55e" : "#ef4444";
  const fillColor  = cum >= 0 ? "rgba(34,197,94,.15)" : "rgba(239,68,68,.15)";

  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:180px;display:block">
    <defs><clipPath id="ec"><rect x="${PL}" y="${PT}" width="${cW}" height="${cH}"/></clipPath></defs>
    <line x1="${PL}" y1="${zY.toFixed(1)}" x2="${W-PR}" y2="${zY.toFixed(1)}" stroke="rgba(148,163,184,.2)" stroke-width="1" stroke-dasharray="3,3"/>
    <path d="${fillD}" fill="${fillColor}" clip-path="url(#ec)"/>
    <path d="${lineD}" fill="none" stroke="${finalColor}" stroke-width="2" clip-path="url(#ec)"/>
    <text x="${PL-4}" y="${PT+10}" text-anchor="end" font-size="10" fill="rgba(148,163,184,.6)">${fmtINR(maxV)}</text>
    <text x="${PL-4}" y="${(PT+cH+PB-4).toFixed(0)}" text-anchor="end" font-size="10" fill="rgba(148,163,184,.6)">${fmtINR(minV)}</text>
    <text x="${PL-4}" y="${(zY+4).toFixed(0)}" text-anchor="end" font-size="10" fill="rgba(148,163,184,.4)">₹0</text>
    <text x="${(W/2).toFixed(0)}" y="${H}" text-anchor="middle" font-size="10" fill="rgba(148,163,184,.5)">${closed.length} trades</text>
  </svg>`;
}

/* ══════════════ REPORT CARD ══════════════ */
function openReportCard(monthStr) {
  const moTrades  = trades.filter(t => t.date && t.date.startsWith(monthStr));
  const moClosed  = moTrades.filter(t => isClosed(t));
  const moWins    = moClosed.filter(t => (pnlForTrade(t)||0) > 0);
  const moPnl     = moTrades.filter(hasRealized).reduce((s,t) => s + (pnlForTrade(t)||0), 0);
  const moWR      = moClosed.length ? Math.round(moWins.length / moClosed.length * 100) : 0;
  const rrs       = moClosed.map(rrActual).filter(r => r !== null);
  const avgRR     = rrs.length ? (rrs.reduce((a,b)=>a+b,0)/rrs.length).toFixed(2) : "—";
  const label     = new Date(monthStr+"-01T00:00:00").toLocaleString("default",{month:"long",year:"numeric"});
  const pnlColor  = moPnl >= 0 ? "var(--green)" : "var(--red)";

  $("rc_title").textContent  = label;
  $("rc_trades").textContent = moTrades.length;
  $("rc_wr").textContent     = moClosed.length ? moWR + "%" : "—";
  $("rc_pnl").textContent    = fmtINR(moPnl);
  $("rc_pnl").style.color    = pnlColor;
  $("rc_rr").textContent     = avgRR;
  $("rc_wins").textContent   = moWins.length + "W / " + (moClosed.length - moWins.length) + "L";
  $("rc_equity").innerHTML   = drawEquityCurve(moClosed.sort((a,b) => a.date > b.date ? 1 : -1));
  $("reportCardModal").hidden = false;
}

$("rc_close").addEventListener("click", () => { $("reportCardModal").hidden = true; });
$("reportCardModal").addEventListener("click", e => { if (e.target === $("reportCardModal")) $("reportCardModal").hidden = true; });

$("rc_download").addEventListener("click", () => {
  // Basic SVG export of card stats as a shareable image
  const title = $("rc_title").textContent;
  const stats  = [
    ["Trades",  $("rc_trades").textContent],
    ["Win Rate",$("rc_wr").textContent],
    ["Net P&L", $("rc_pnl").textContent],
    ["Avg R:R", $("rc_rr").textContent],
    ["Record",  $("rc_wins").textContent],
  ];
  const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#3b82f6";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300" style="font-family:monospace">
    <rect width="480" height="300" fill="#0f1623" rx="12"/>
    <rect x="1" y="1" width="478" height="298" fill="none" stroke="#1e2d45" stroke-width="2" rx="12"/>
    <text x="240" y="44" text-anchor="middle" font-size="22" font-weight="bold" fill="${accent}">TradingMath</text>
    <text x="240" y="68" text-anchor="middle" font-size="14" fill="#94a3b8">${title}</text>
    <line x1="24" y1="80" x2="456" y2="80" stroke="#1e2d45" stroke-width="1"/>
    ${stats.map((s,i) => {
      const col = i % 2 === 0 ? 90 : 330;
      const row = Math.floor(i / 2);
      const y = 120 + row * 60;
      return `<text x="${col}" y="${y-2}" font-size="10" fill="#475569" text-transform="uppercase" letter-spacing="1">${s[0].toUpperCase()}</text>
               <text x="${col}" y="${y+22}" font-size="20" font-weight="bold" fill="${s[0]==='Net P&L'?($("rc_pnl").style.color||'#e2e8f0'):'#e2e8f0'}">${s[1]}</text>`;
    }).join("")}
    <text x="240" y="288" text-anchor="middle" font-size="11" fill="#1e2d45">castlingtrader.com/tradingmath</text>
  </svg>`;
  const blob = new Blob([svg], { type:"image/svg+xml" });
  const a    = document.createElement("a");
  a.href     = URL.createObjectURL(blob);
  a.download = `tradingmath-${title.replace(/\s+/g,"-")}.svg`;
  a.click();
});


/* ── Your data: backup / restore wiring ── */
$("bk_download").addEventListener("click", downloadBackup);
$("bk_pick").addEventListener("click", () => $("bk_file").click());
$("bk_file").addEventListener("change", e => { readBackupFile(e.target.files[0]); e.target.value = ""; });
$("bk_apply").addEventListener("click", applyRestore);
$("bk_cancel").addEventListener("click", () => { pendingRestore = null; $("bk_confirm").hidden = true; $("bk_msg").textContent = ""; });

/* ══════════════ ADD TO POSITION (average) ══════════════
   Bought more of the same trade days later? This keeps ONE position: the entry becomes the weighted average price,
   the quantity becomes the total, and every purchase is remembered in t.adds so nothing is lost. */
let addTradeId = null;
function openAddModal(id) {
  const t = tradeById(id); if (!t || isClosed(t)) return;
  addTradeId = id;
  const lots = !!(t.lotSize && t.lots);
  $("ap_title").textContent = "Add to position: " + (t.symbol ? t.symbol : t.market);
  $("ap_info").textContent = (t.dir === "LONG" ? "Long" : "Short") + " · " + (lots ? t.lots + " lots" : t.qty + " units") + " at an average of " + (t.instrument === "crypto" ? "$" + fmtUsd(t.entry) : "₹" + fmtP(t.entry, 2));
  $("ap_qty_lbl").textContent = lots ? "Lots to add" : t.instrument === "crypto" ? "Quantity to add" : "Shares to add";
  const hist = buysOf(t);
  $("ap_hist").innerHTML = hist.length > 1 ? "<b>Buys so far</b>" + hist.map(b => `<span>${esc(shortDate(b.date) || "")} · ${b.qty} @ ${px(t, b.price)}</span>`).join("") : "";
  $("ap_date").value = todayStr(); ["ap_price", "ap_qty", "ap_fees", "ap_sl", "ap_tp"].forEach(i => { $(i).value = ""; });
  $("ap_sl").placeholder = t.sl ? "now " + t.sl : "";  $("ap_tp").placeholder = t.target ? "now " + t.target : "";
  $("addModal").hidden = false; apPreview(); setTimeout(() => $("ap_price").focus(), 40);
}
function apCalc() {
  const t = tradeById(addTradeId); if (!t) return null;
  const lots = !!(t.lotSize && t.lots), dir = t.dir === "LONG" ? 1 : -1, k = fxOf(t);
  const price = parseFloat($("ap_price").value), qIn = parseFloat($("ap_qty").value);
  if (!(price > 0) || !(qIn > 0)) return { t, ready: false };
  const addUnits = lots ? qIn * t.lotSize : qIn;
  const qty = t.qty + addUnits, avg = (t.entry * t.qty + price * addUnits) / qty;
  const sl = parseFloat($("ap_sl").value) || t.sl || null;
  const risk = sl ? dir * (avg - sl) * qty * k : null, risk0 = t.sl ? dir * (t.entry - t.sl) * t.qty * k : null;
  return { t, ready: true, lots, dir, k, price, qIn, addUnits, qty, avg, sl, risk, risk0, against: dir * (price - t.entry) < 0, invested: avg * qty * k };
}
function apPreview() {
  const c = apCalc(), box = $("ap_preview"); if (!c) return;
  if (!c.ready) { box.innerHTML = '<span class="t-sub">Enter the buy price and quantity to see your new average.</span>'; $("ap_save").disabled = true; return; }
  $("ap_save").disabled = false;
  const t = c.t, chg = (c.avg / t.entry - 1) * 100, cap = (getAppSettings().defaultCap || 100000);
  const money = v => t.instrument === "crypto" ? "$" + fmtUsd(v) : "₹" + fmtP(v, 2);
  let riskLine = "Set a stop-loss to see your risk.";
  if (c.risk !== null) riskLine = c.risk > 0 ? `Risk to your stop-loss: <b>${fmtINR(c.risk)}</b> (${(c.risk / cap * 100).toFixed(2)}% of capital)${c.risk0 > 0 ? `, was ${fmtINR(c.risk0)}` : ""}` : `Your stop-loss is beyond the average, so it would lock in a profit of <b>${fmtINR(-c.risk)}</b>.`;
  box.innerHTML = `<div class="ap-new"><span>New average price</span><b>${money(c.avg)}</b><small class="${chg <= 0 === (c.dir > 0) ? "td-pos" : "td-neg"}">${chg >= 0 ? "+" : "−"}${Math.abs(chg).toFixed(2)}% vs old average</small></div>
    <div class="ap-row"><span>Total quantity</span><b>${c.lots ? (t.lots + c.qIn) + " lots" : c.qty}</b><span class="t-sub">was ${c.lots ? t.lots + " lots" : t.qty}</span></div>
    <div class="ap-row"><span>Total invested</span><b>${fmtINR(c.invested)}</b><span class="t-sub">${(c.invested / cap * 100).toFixed(1)}% of capital</span></div>
    <div class="ap-row"><span>Break-even price</span><b>${money(c.avg)}</b><span class="t-sub">before charges</span></div>
    <div class="ap-risk">${riskLine}</div>
    ${c.against ? '<div class="ap-warn">You are buying ' + (c.dir > 0 ? "below" : "above") + " your average price. Averaging into a losing trade adds risk. Add only if your original reason for the trade still holds.</div>" : ""}`;
}
["ap_price", "ap_qty", "ap_sl", "ap_tp"].forEach(id => $(id).addEventListener("input", apPreview));
$("ap_cancel").addEventListener("click", () => { $("addModal").hidden = true; addTradeId = null; });
$("addModal").addEventListener("click", e => { if (e.target === $("addModal")) { $("addModal").hidden = true; addTradeId = null; } });
$("ap_save").addEventListener("click", () => {
  const c = apCalc(); if (!c || !c.ready) return;
  const t = c.t, before = JSON.stringify(t), fees = Math.max(0, parseFloat($("ap_fees").value) || 0);
  if (!t.adds) { t.entry0 = t.entry; t.qty0 = t.qty; t.adds = []; }
  t.adds.push({ date: /^\d{4}-\d{2}-\d{2}$/.test($("ap_date").value) ? $("ap_date").value : todayStr(), price: c.price, qty: c.addUnits, fees });
  const oldQty = t.qty;
  t.entry = Math.round(c.avg * 1e6) / 1e6; t.qty = c.qty;
  if (t.margin > 0 && !t.marginActual && oldQty > 0) t.margin = Math.round(t.margin * t.qty / oldQty);   // the margin grows with the position
  if (c.lots) t.lots = t.lots + c.qIn;
  const sl = parseFloat($("ap_sl").value), tp = parseFloat($("ap_tp").value);
  if (sl > 0) t.sl = sl; if (tp > 0) t.target = tp;
  t.entryFees = (t.entryFees || 0) + fees;
  const id = t.id; $("addModal").hidden = true; addTradeId = null;
  saveBook(isPaper(id)); refreshJournal(); if (typeof renderDailyBanner === "function") renderDailyBanner();
  showToast("Position updated: average " + (t.instrument === "crypto" ? "$" + fmtUsd(t.entry) : "₹" + fmtP(t.entry, 2)) + ", quantity " + t.qty,
    { label: "Undo", fn: () => { if (tradeById(id)) { inBook(id, l => l.map(x => x.id === id ? JSON.parse(before) : x)); saveBook(isPaper(id)); refreshJournal(); showToast("Undone"); } } });
});

/* ══════════════ ESTIMATED FEES FOR PAST TRADES (Settings → Fees and charges) ══════════════
   Adds a rough fee to CLOSED trades that have no fees recorded. Fees the user typed are never touched. Every estimate is
   flagged (t.feesEst, exit.est) so "Remove estimated fees" can take back exactly what was added. */
function feeSegmentFor(t) {
  const m = t.market || "";
  if (t.instrument === "crypto") return "crypto";
  if (t.instrument === "options") return "options";
  if (t.instrument === "futures" || /^MCX/.test(m)) return "futures";
  if (m === "Other" || !t.entry) return null;                                    // cannot tell what it was: skip rather than guess
  return daysHeld(t) > 0 ? "eqDelivery" : "eqIntraday";                           // held past the day = delivery
}
function estimateLegFee(t, seg, qty, price) {
  if (seg === "crypto") { const f = cryptoFeeCfg(); return qty * (t.entry + price) * (f.taker / 100) * (1 + f.gst / 100) * (t.fx || rememberedFx()); }
  return calcFees(t.entry, price, qty, 1, t.dir === "LONG", seg).total;          // qty here is already in units
}
function oldFeePlan() {
  const plan = []; let india = 0, crypto = 0, skipped = 0;
  trades.forEach(t => {
    if (t.demo || !isClosed(t)) return;
    const legs = t.exits && t.exits.length ? t.exits.map(ex => ({ ex, qty: ex.qty, price: ex.price })) : [{ ex: null, qty: t.qty, price: t.exit }];
    const need = legs.filter(l => l.price > 0 && l.qty > 0 && !(l.ex ? l.ex.fees : t.fees));
    if (!need.length) return;
    const seg = feeSegmentFor(t);
    if (!seg) { skipped++; return; }
    plan.push({ t, seg, legs: need }); if (seg === "crypto") crypto++; else india++;
  });
  return { plan, india, crypto, skipped };
}
function applyOldFees(plan) {
  plan.forEach(({ t, seg, legs }) => {
    legs.forEach(l => { const f = Math.round(estimateLegFee(t, seg, l.qty, l.price) * 100) / 100; if (l.ex) { l.ex.fees = f; l.ex.est = true; } else t.fees = f; });
    if (t.exits && t.exits.length && t.exit) t.fees = Math.round(t.exits.reduce((s, ex) => s + (ex.fees || 0), 0) * 100) / 100;
    t.feesEst = true;
  });
}
function removeEstimatedFees() {
  let n = 0;
  trades.forEach(t => {
    if (!t.feesEst) return;
    (t.exits || []).forEach(ex => { if (ex.est) { ex.fees = 0; delete ex.est; } });
    if (t.exits && t.exits.length && t.exit) t.fees = Math.round(t.exits.reduce((s, ex) => s + (ex.fees || 0), 0) * 100) / 100; else t.fees = 0;
    delete t.feesEst; n++;
  });
  return n;
}
(function () {
  const msg = (t, bad) => { const m = $("fee_old_msg"); m.textContent = t; m.className = "bk-msg" + (bad ? " bad" : ""); };
  const redraw = () => { saveTrades(); refreshJournal(); if (typeof renderDailyBanner === "function") renderDailyBanner(); };
  $("fee_calc_old").addEventListener("click", async () => {
    if (!getAppSettings().showFees) { msg("Turn fees on and press Save changes first.", true); return; }
    if (changes().length) { msg("Save your settings first, so the right rates are used.", true); return; }
    const p = oldFeePlan();
    if (!p.plan.length) { msg(p.skipped ? p.skipped + " trade(s) could not be estimated (unknown market). Nothing else needs fees." : "Nothing to do: every closed trade already has fees, or there are none.", false); return; }
    const parts = [p.india ? p.india + " stock/F&O" : "", p.crypto ? p.crypto + " crypto" : ""].filter(Boolean).join(" and ");
    if (!await tmAsk({ title: "Add estimated fees?", body: "Add estimated fees to " + parts + " closed trade" + (p.plan.length === 1 ? "" : "s") + " that have no fees recorded?\n\nThese are rough estimates only. Your real charges can differ. You can undo this, or remove the estimates later.", ok: "Add fees" })) return;
    const snap = JSON.stringify(trades);
    applyOldFees(p.plan); redraw();
    msg("Added estimated fees to " + p.plan.length + " trade" + (p.plan.length === 1 ? "" : "s") + (p.skipped ? " (" + p.skipped + " skipped: unknown market)" : "") + ".", false);
    showToast("Estimated fees added to " + p.plan.length + " trade" + (p.plan.length === 1 ? "" : "s"), { label: "Undo", fn: () => { trades = JSON.parse(snap); redraw(); msg("Undone.", false); showToast("Undone"); } });
  });
  $("fee_remove_old").addEventListener("click", async () => {
    const n = trades.filter(t => t.feesEst).length;
    if (!n) { msg("There are no estimated fees to remove.", false); return; }
    if (!await tmAsk({ title: "Remove estimated fees?", body: "Remove the estimated fees from " + n + " trade" + (n === 1 ? "" : "s") + "? Fees you typed yourself stay.", ok: "Remove", danger: true })) return;
    const snap = JSON.stringify(trades);
    removeEstimatedFees(); redraw();
    msg("Removed estimated fees from " + n + " trade" + (n === 1 ? "" : "s") + ".", false);
    showToast("Estimated fees removed", { label: "Undo", fn: () => { trades = JSON.parse(snap); redraw(); showToast("Undone"); } });
  });
})();
document.querySelectorAll("#ccy_sw button").forEach(b => b.addEventListener("click", () => { saveSetting("jnlUsd", b.dataset.ccy === "usd"); renderReports(); }));
{ const co = $("cry_only"); if (co) co.addEventListener("click", () => { $("flt_market").value = $("flt_market").value === "Crypto" ? "" : "Crypto"; renderReports(); }); }   // one tap: crypto only, tap again for all markets

/* ══════════════ EXPORT (CSV) ══════════════
   Downloads the trades the table is showing (filters included), or every trade if none is showing. Opens in Excel and Google Sheets.
   Money is in rupees; crypto trades also get a dollar column. Cells that start with = + - @ are prefixed so a spreadsheet never runs them as formulas. */
function exportTradesCSV() {
  const list = (repFiltered && repFiltered.length ? repFiltered : trades).slice().sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  if (!list.length) { showToast("No trades to export yet"); return; }
  const cell = v => {
    let t = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(t) && !/^-?\d+(\.\d+)?$/.test(t)) t = "'" + t;
    return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  };
  const head = ["Date", "Exit date", "Market", "Symbol", "Direction", "Entry", "Exit", "Quantity", "Lots", "Stop-loss", "Target", "Status", "Net P&L (INR)", "Net P&L (USD, crypto)", "Fees (INR)", "Setup", "Mistakes", "Notes"];
  const rnd = v => v === "" || v === null ? "" : Math.round(v * 100) / 100;
  const rows = list.map(t => {
    const pnl = pnlForTrade(t), gross = grossPnl(t), fees = pnl !== null && gross !== null ? gross - pnl : "";
    const usd = t.instrument === "crypto" && pnl !== null && t.fx ? pnl / t.fx : "";
    return [t.date, exitDateOf(t) || "", t.market, (t.symbol || "") + (t.optType ? " " + t.optType : ""), t.dir, t.entry, t.exit || "", t.qty, t.lots || "", t.sl || "", t.target || "",
      isClosed(t) ? "Closed" : (hasRealized(t) ? "Partly closed" : "Open"), rnd(pnl), rnd(usd), rnd(fees), t.setup || "", (t.mistakes || []).join("; "), t.notes || ""];
  });
  const csv = "﻿" + [head].concat(rows).map(r => r.map(cell).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = "tradingmath-trades-" + todayStr() + ".csv";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  showToast("Exported " + list.length + " trade" + (list.length === 1 ? "" : "s"));
}
$("exportBtn").addEventListener("click", exportTradesCSV);

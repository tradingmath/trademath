"use strict";
/* ══════════════ PAPER TRADES ══════════════
   The Live / Paper switch above the Log button, the Live / Paper switch in the Journal, and one line under Today's Trades.
   Two sources, shown together: paper trades logged here (`paperTrades` in journal.js, saved and backed up like the journal, can be closed and edited)
   and closed paper trades from the connected browser extension (`list`, read only). cloud.js brings the second kind from the account; a copy stays on this device
   (IndexedDB "tm_paper", removed on sign-out), so a visit downloads only what is new. Neither ever enters `trades`, so no live figure can count them. */
const TMPaper = (function () {
  const el = id => document.getElementById(id), RANGES = [["1", "Today"], ["7", "7 days"], ["30", "30 days"], ["0", "All"]];
  let have = new Set(), list = [], on = false, view = "live", range = "0", show = 100;
  const dayIst = ms => new Date(ms + 19800000).toISOString().slice(0, 10), timeIst = ms => new Date(ms + 19800000).toISOString().slice(11, 16), ago = n => dayIst(Date.now() - n * 864e5);
  const net = x => (Number(x.pnl) || 0) * (x.usd ? Number(x.fx) || 1 : 1), inr = v => (v < 0 ? "−" : v > 0 ? "+" : "") + "₹" + Math.abs(v).toLocaleString("en-IN", Math.abs(v) >= 100 ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const price = (x, v) => (x.usd ? "$" : "₹") + Number(v).toLocaleString(x.usd ? "en-US" : "en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 6 }), sum = l => l.reduce((s, x) => s + net(x), 0), plural = n => n + (n === 1 ? " trade" : " trades");
  const dayName = d => d === ago(0) ? "Today" : d === ago(1) ? "Yesterday" : new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const card = (lbl, val, cls) => `<div class="stat-card"><div class="stat-card-lbl">${lbl}</div><div class="stat-card-val ${cls || ""}">${val}</div></div>`, sign = v => v > 0 ? "pos" : v < 0 ? "neg" : "";
  const seg = (items, cur, label) => `<div class="pp-seg" role="group" aria-label="${label}">` + items.map(([v, t]) => `<button type="button" data-v="${v}" aria-pressed="${v === cur}">${t}</button>`).join("") + "</div>";

  function row(x) {
    const v = net(x), long = x.side !== "SELL", d1 = dayIst(x.openedAt), d2 = dayIst(x.closedAt), lots = x.qty / (x.lot || 1);
    return `<div class="today-trade ${v > 0 ? "is-win" : "is-loss"}"><div class="today-trade-top"><span class="badge ${long ? "long" : "short"}">${long ? "▲ LONG" : "▼ SHORT"}</span><b class="pp-name">${esc(x.name || x.symbol)}</b><span class="sym-chip">${esc(x.broker)}</span><span class="today-trade-pnl"><span class="${v >= 0 ? "td-pos" : "td-neg"}">${inr(v)}</span></span></div>
      <div class="today-trade-meta">${d1 === d2 ? "" : esc(d1.slice(8) + "/" + d1.slice(5, 7)) + " "}${timeIst(x.openedAt)} → ${timeIst(x.closedAt)} · ${x.opt ? lots + (lots === 1 ? " lot" : " lots") : "Qty " + Number(x.qty)} · ${price(x, x.entry)} → ${price(x, x.exit)}${x.sl ? " · SL " + price(x, x.sl) : ""}${x.target ? " · Target " + price(x, x.target) : ""}</div></div>`;
  }
  const todayExt = () => list.filter(x => dayIst(x.closedAt) === ago(0));
  function render() {
    const main = el("jnl_main"), mode = el("jnl_mode"), box = el("jnl_paper"), today = el("today_paper"); if (!main || !mode || !box || !today) return;
    mode.hidden = false; mode.innerHTML = seg([["live", "Live"], ["paper", "Paper"]], view, "Live or paper trades");
    main.classList.toggle("paper-on", view === "paper"); box.hidden = view !== "paper";
    const mine = paperTrades.filter(x => x.date === todayStr()), t = todayExt(), n = mine.length + t.length, ts = sum(t) + mine.reduce((v, x) => v + (hasRealized(x) ? pnlForTrade(x) || 0 : 0), 0);
    today.hidden = logPaper || !n;                       // on Paper the list above already shows them
    today.innerHTML = today.hidden ? "" : `<span>Paper, not counted above: ${plural(n)}</span><b class="${ts >= 0 ? "td-pos" : "td-neg"}">${inr(ts)}</b><button type="button" class="btn btn-ghost btn-sm">See them</button>`;
    if (view !== "paper") { box.innerHTML = ""; return; }
    const from = +range ? ago(+range - 1) : "", open = paperTrades.filter(x => !isClosed(x));
    const l = list.map(x => ({ d: dayIst(x.closedAt), at: x.closedAt, v: net(x), html: () => row(x) }))
      .concat(paperTrades.filter(isClosed).map(x => { const e = (x.exits || []).slice(-1)[0]; return { d: exitDateOf(x) || x.date || "", at: (e && e.ts) || x.ts || 0, v: pnlForTrade(x) || 0, html: () => tradeRow(x) }; }))
      .filter(x => x.d >= from).sort((a, b) => b.d.localeCompare(a.d) || b.at - a.at);
    const win = l.filter(x => x.v > 0), loss = l.filter(x => x.v < 0), add = q => q.reduce((v, x) => v + x.v, 0), s = add(l);
    let day = null;
    box.innerHTML = `<p class="pp-note">Practice trades${on ? ", yours and those of your connected browsers" : ""}. They never count in your live journal.</p>` + seg(RANGES, range, "Period") +
      (l.length ? `<div class="stats-row">${card("Closed paper trades", l.length)}${card("Win rate", Math.round(win.length / l.length * 100) + "%")}${card("Net P&amp;L (₹)", inr(s), sign(s))}${card("Average win", win.length ? inr(add(win) / win.length) : "—", win.length ? "pos" : "")}${card("Average loss", loss.length ? inr(add(loss) / loss.length) : "—", loss.length ? "neg" : "")}</div>` : "") +
      (open.length ? `<h3 class="pp-day">Open</h3>` + open.map(tradeRow).join("") : "") +
      l.slice(0, show).map(x => { const h = x.d === day ? "" : `<h3 class="pp-day">${x.d ? dayName(x.d) : "No date"}</h3>`; day = x.d; return h + x.html(); }).join("") + (l.length > show ? `<button type="button" class="btn btn-ghost" id="pp_more">Show more (${l.length - show})</button>` : "") +
      (l.length || open.length ? "" : `<div class="pp-none">${list.length || paperTrades.length ? "No paper trades in this period." : "No paper trades yet. In the Calculator choose Paper above the Log button, or press + Add Trade here."}</div>`);
  }
  function mode() {                                        // the switch above the Log button
    document.querySelectorAll("#log_as [data-v]").forEach(b => b.setAttribute("aria-pressed", String((b.dataset.v === "paper") === logPaper)));
    el("log_as_note").hidden = !logPaper; el("log_txt").textContent = logPaper ? "+ Log This Paper Trade" : "+ Log This Trade to Journal"; el("logTradeBtn").classList.toggle("log-paper", logPaper);
  }
  document.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.closest("#log_as")) { logPaper = b.dataset.v === "paper"; tmSet("tm_logmode", { paper: logPaper }); view = logPaper ? "paper" : "live"; mode(); renderTodayTrades(); render(); }
    else if (b.closest("#jnl_mode")) { if (b.dataset.v !== view) el("addForm").hidden = true; view = b.dataset.v; show = 100; render(); const n = document.querySelector(`#jnl_mode [data-v="${view}"]`); if (n) n.focus(); }
    else if (b.closest("#jnl_paper .pp-seg")) { range = b.dataset.v; show = 100; render(); const n = document.querySelector(`#jnl_paper .pp-seg [data-v="${range}"]`); if (n) n.focus(); }
    else if (b.id === "pp_more") { show += 200; render(); }
    else if (b.closest("#today_paper")) { view = "paper"; range = "1"; render(); switchTab("journal"); }
  });
  /* one record { email, cursor, list }. Any failure (private window, storage off) only means that everything is downloaded again */
  const disk = (mode, job) => new Promise(done => {
    try {
      const o = indexedDB.open("tm_paper", 1); o.onupgradeneeded = () => o.result.createObjectStore("d"); o.onerror = o.onblocked = () => done(null);
      o.onsuccess = () => { const db = o.result, fin = v => { db.close(); done(v); }; try { const t = db.transaction("d", mode), q = job(t.objectStore("d")); t.oncomplete = () => fin(q.result); t.onerror = t.onabort = () => fin(null); } catch (e) { fin(null); } };
    } catch (e) { done(null); }
  });
  if (logPaper) view = "paper"; mode();
  setTimeout(() => { renderTodayTrades(); render(); }, 0);
  return {
    render, view: () => view,
    today() { const t = todayExt(); return { n: t.length, pnl: sum(t), html: t.map(row).join("") }; },
    /* the copy kept here; answers how far it goes (0 = nothing kept) */
    async open(email) { const d = await disk("readonly", s => s.get("me")); if (!d || d.email !== email || !Array.isArray(d.list)) return 0; list = d.list; have = new Set(list.map(x => x.id)); on = on || list.length > 0; if (logPaper) renderTodayTrades(); render(); return Number(d.cursor) || 0; },
    keep(email, cursor) { return disk("readwrite", s => s.put({ email, cursor, list }, "me")); },
    /* connected: at least one browser is linked, or trades were saved before. add: records as the extension wrote them */
    add(connected, more) {
      const n = list.length, was = on; for (const x of more || []) if (x && x.mode === "paper" && x.closedAt > 0 && x.openedAt > 0 && !have.has(x.id)) { have.add(x.id); list.push(x); }
      on = !!connected || list.length > 0; if (on !== was || list.length !== n) { if (logPaper) renderTodayTrades(); render(); }
    },
    clear(forget) { if (forget) disk("readwrite", s => s.clear()); if (!on && !list.length) return; list = []; have = new Set(); on = false; if (logPaper) renderTodayTrades(); render(); },
  };
})();

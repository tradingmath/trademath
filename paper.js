"use strict";
/* ══════════════ PAPER TRADES ══════════════
   Practice trades from the connected browser extension, shown on their own: a Real / Paper switch in the Journal and one line under Today's Trades.
   They never enter `trades`, so no real figure, report, streak, backup or export can count them. cloud.js brings them from the account; a copy stays on this device
   (IndexedDB "tm_paper", removed on sign-out), so a visit downloads only the trades that are new.
   Everything here stays hidden for people who have not connected a browser. */
const TMPaper = (function () {
  const el = id => document.getElementById(id), RANGES = [["1", "Today"], ["7", "7 days"], ["30", "30 days"], ["0", "All"]];
  let have = new Set(), list = [], on = false, view = "real", range = "0", show = 100;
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
  function render() {
    const main = el("jnl_main"), mode = el("jnl_mode"), box = el("jnl_paper"), today = el("today_paper"); if (!main || !mode || !box || !today) return;
    if (!on) view = "real";
    mode.hidden = !on; mode.innerHTML = on ? seg([["real", "Real"], ["paper", "Paper"]], view, "Real or paper trades") : "";
    main.classList.toggle("paper-on", view === "paper"); box.hidden = view !== "paper";
    const t = list.filter(x => dayIst(x.closedAt) === ago(0)), ts = sum(t); today.hidden = !t.length;
    today.innerHTML = t.length ? `<span>Paper, not counted above: ${plural(t.length)}</span><b class="${ts >= 0 ? "td-pos" : "td-neg"}">${inr(ts)}</b><button type="button" class="btn btn-ghost btn-sm">See them</button>` : "";
    if (view !== "paper") { box.innerHTML = ""; return; }
    const from = +range ? ago(+range - 1) : "", l = list.filter(x => dayIst(x.closedAt) >= from).sort((a, b) => b.closedAt - a.closedAt), win = l.filter(x => net(x) > 0), loss = l.filter(x => net(x) < 0), s = sum(l);
    let day = "";
    box.innerHTML = `<p class="pp-note">Practice trades from your connected browsers, after estimated fees. They never count in your real journal.</p>` + seg(RANGES, range, "Period") +
      (l.length ? `<div class="stats-row">${card("Paper trades", l.length)}${card("Win rate", Math.round(win.length / l.length * 100) + "%")}${card("Net P&amp;L (₹)", inr(s), sign(s))}${card("Average win", win.length ? inr(sum(win) / win.length) : "—", win.length ? "pos" : "")}${card("Average loss", loss.length ? inr(sum(loss) / loss.length) : "—", loss.length ? "neg" : "")}</div>` +
        l.slice(0, show).map(x => { const d = dayIst(x.closedAt), h = d === day ? "" : `<h3 class="pp-day">${dayName(d)}</h3>`; day = d; return h + row(x); }).join("") + (l.length > show ? `<button type="button" class="btn btn-ghost" id="pp_more">Show more (${l.length - show})</button>` : "")
        : `<div class="pp-none">${list.length ? "No paper trades in this period." : "No paper trades yet. Close a paper trade in the extension and it appears here."}</div>`);
  }
  document.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.closest("#jnl_mode")) { view = b.dataset.v; show = 100; render(); const n = document.querySelector(`#jnl_mode [data-v="${view}"]`); if (n) n.focus(); }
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
  return {
    /* the copy kept here; answers how far it goes (0 = nothing kept) */
    async open(email) { const d = await disk("readonly", s => s.get("me")); if (!d || d.email !== email || !Array.isArray(d.list)) return 0; list = d.list; have = new Set(list.map(x => x.id)); on = on || list.length > 0; render(); return Number(d.cursor) || 0; },
    keep(email, cursor) { return disk("readwrite", s => s.put({ email, cursor, list }, "me")); },
    /* connected: at least one browser is linked, or trades were saved before. add: records as the extension wrote them */
    add(connected, more) {
      const n = list.length, was = on; for (const x of more || []) if (x && x.mode === "paper" && x.closedAt > 0 && x.openedAt > 0 && !have.has(x.id)) { have.add(x.id); list.push(x); }
      on = !!connected || list.length > 0; if (on !== was || list.length !== n) render();
    },
    clear(forget) { if (forget) disk("readwrite", s => s.clear()); if (!on && !list.length) return; list = []; have = new Set(); on = false; render(); },
  };
})();

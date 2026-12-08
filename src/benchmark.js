// "Face à l'indice" card: one envelope (config.benchmark.envelope) -- or the whole net worth when no envelope is set,
// starting from the history snapshot of the start date -- against an index fund bought with the same money on
// the same start date. Deliberately simple (user, 2026-12-08): one start date, one amount (money paid in), no
// per-transfer cash flows. Accumulating index fund = dividends reinvested; the envelope's dividends sit in its cash,
// so both sides include them. Current index price: proxy /quotes, cached in localStorage (wb.cache.benchmark, 6 h).

import * as fmt from './format.js';
import yahooProxy from './providers/yahoo-proxy.js';

const CACHE_KEY = 'wb.cache.benchmark';
const TTL_MS = 6 * 3600e3;
const DAY = 86400e3;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Pure (tested). bm = config.benchmark, value = envelope value now (base currency), nowPrice = index fund price now,
 * added = money put in (+) or taken out (−) since the start (config.benchmark.flows, entered by hand). Added money is
 * not performance: it is taken out of your return, and the index side gets the same amount as cash (simple: no
 * index price needed at each flow date).
 * Returns { invested, added, value, gain, ret, index_value, index_ret, gap (points), gap_amount, days, annualized? }.
 * Annualized figures only from 365 days on (shorter periods would be extrapolated noise).
 */
export function compareBenchmark(bm, value, nowPrice, now = new Date(), added = 0) {
  const days = Math.floor((now - new Date(`${bm.start}T00:00:00Z`)) / DAY);
  const ret = (value - added) / bm.invested - 1;
  const index_ret = typeof nowPrice === 'number' ? nowPrice / bm.start_price - 1 : null;
  const index_value = index_ret === null ? null : bm.invested * (1 + index_ret) + added;
  const ann = (r) => (days >= 365 && r !== null ? (1 + r) ** (365 / days) - 1 : null);
  return {
    invested: bm.invested, added, value, gain: value - added - bm.invested, ret, index_value, index_ret,
    gap: index_ret === null ? null : ret - index_ret, gap_amount: index_value === null ? null : value - index_value,
    days, ret_ann: ann(ret), index_ann: ann(index_ret),
  };
}

/**
 * Pure (tested). Starting amount: `invested` when given; else, for the whole net worth (no envelope), the total of the
 * history snapshot on the start date or the closest one before it. Returns { amount, date } or null.
 */
export function startAmount(bm, history) {
  if (typeof bm.invested === 'number') return { amount: bm.invested, date: bm.start };
  if (bm.envelope) return null;
  const snap = (history?.snapshots ?? []).filter((x) => x.date <= bm.start && typeof x.total === 'number').at(-1);
  return snap ? { amount: snap.total, date: snap.date } : null;
}

/** Pure (tested). Sum of the money added (+) / taken out (−) after the starting point (date strictly after). */
export function flowsAfter(bm, fromDate) {
  return (bm.flows ?? []).filter((f) => f.date > fromDate).reduce((s, f) => s + f.amount, 0);
}

/**
 * Pure (tested). Last month: the snapshot on or before (now − 30 days) is the starting point, money noted since is
 * taken out; the index side uses the fund's close ~30 days ago (Price.close_1m from the proxy, same cut-off).
 * Returns { from, amount, added } or null when no snapshot is that old yet (then `ready` = first date it will be).
 */
export function monthWindow(bm, history, now = new Date()) {
  const cutoff = new Date(now.getTime() - 30 * DAY).toISOString().slice(0, 10);
  const snaps = (history?.snapshots ?? []).filter((x) => typeof (bm.envelope ? x.by_envelope?.[bm.envelope] : x.total) === 'number');
  const snap = snaps.filter((x) => x.date <= cutoff).at(-1);
  if (!snap) {
    const first = snaps[0]?.date;
    return { ready: first ? new Date(new Date(`${first}T00:00:00Z`).getTime() + 30 * DAY).toISOString().slice(0, 10) : null };
  }
  return { from: snap.date, amount: bm.envelope ? snap.by_envelope[bm.envelope] : snap.total, added: flowsAfter(bm, snap.date) };
}

export function loadCache(storage = globalThis.localStorage) {
  try { return JSON.parse(storage.getItem(CACHE_KEY)) ?? null; } catch { return null; }
}
export function saveCache(c, storage = globalThis.localStorage) { storage.setItem(CACHE_KEY, JSON.stringify(c)); }
export const isStale = (c, symbol, now = new Date()) => c?.symbol !== symbol || !c?.fetched_at || now - new Date(c.fetched_at) > TTL_MS;

export async function fetchIndexPrice(symbol, ctx) {
  const r = await yahooProxy.fetch([symbol], ctx);
  if (!r.results[symbol]) throw new Error(r.errors[symbol] ?? 'cours absent');
  return r.results[symbol];
}

export function renderBenchmark(el, rows, config, { cache, history, total, onAddFlow } = {}) {
  const bm = config.benchmark;
  el.hidden = !bm;
  if (!bm) { el.innerHTML = ''; return; }
  const base = config.base_currency;
  // Scope: one envelope, or the whole net worth (same total as the headline figure) when no envelope is set.
  const env = bm.envelope ? config.envelopes.find((e) => e.id === bm.envelope)?.label ?? bm.envelope : 'patrimoine';
  const inEnv = bm.envelope ? rows.filter((r) => r.h.envelope === bm.envelope) : [];
  const value = bm.envelope ? inEnv.reduce((s, r) => s + (r.value_base ?? 0), 0) : total;
  const unvalued = inEnv.filter((r) => r.value_base === null).length;
  const price = cache?.symbol === bm.symbol && cache.price?.currency === base ? cache.price.value : null;
  const start = startAmount(bm, history);
  if (!start || typeof value !== 'number') {
    el.innerHTML = `<header class="card-head"><div><h2>Face à l’indice</h2><p class="sub-title">Aucun relevé du patrimoine le ${fmt.date(bm.start)} ou avant : choisissez une date de départ où un relevé existe, ou indiquez « invested ».</p></div></header>`;
    return;
  }
  const c = compareBenchmark({ ...bm, invested: start.amount }, value, price, new Date(), flowsAfter(bm, start.date));
  const flows = (bm.flows ?? []).filter((f) => f.date > start.date);
  const mw = monthWindow(bm, history);
  const p1m = cache?.symbol === bm.symbol && cache.price?.currency === base && typeof cache.price.close_1m === 'number' ? cache.price.close_1m : null;
  const m = mw.from ? compareBenchmark({ start: mw.from, start_price: p1m ?? 1, invested: mw.amount }, value, p1m === null ? null : price, new Date(), mw.added) : null;
  const mcell = (v) => (m ? pct(v) : '<span class="sub">n/d</span>');
  const money = (v) => fmt.money(v, base, { digits: 0 });
  const signed = (v) => `<span class="${v >= 0 ? 'pos' : 'neg'}">${(v > 0 ? '+' : v < 0 ? '−' : '') + money(Math.abs(v))}</span>`;
  const pct = (v) => (v === null ? 'n/d' : `<span class="${v >= 0 ? 'pos' : 'neg'}">${fmt.pct(v)}</span>`);
  const label = esc(bm.label ?? bm.symbol);
  el.innerHTML = `
    <header class="card-head"><div><h2>${bm.envelope ? esc(env) : 'Patrimoine'} face à l’indice</h2>
      <p class="sub-title">Depuis le ${fmt.date(bm.start)} (${c.days} jours) · ${money(start.amount)} ${bm.envelope ? 'versés' : `au relevé du ${fmt.date(start.date)}`}, comme si tout avait été placé en ${label} ce jour-là.</p></div></header>
    <table class="mini benchmark"><thead><tr><th></th><th class="num">Valeur</th><th class="num">Depuis le début</th><th class="num" title="${m ? `Depuis le relevé du ${fmt.date(mw.from)}` : mw.ready ? `Disponible à partir du ${fmt.date(mw.ready)} (30 jours de relevés)` : 'Aucun relevé'}">Sur 1 mois</th>${c.ret_ann !== null ? '<th class="num">Par an</th>' : ''}</tr></thead>
      <tbody>
        <tr><td>Votre ${esc(env)}</td><td class="num">${money(c.value)}</td><td class="num">${pct(c.ret)}</td><td class="num">${mcell(m?.ret)}</td>${c.ret_ann !== null ? `<td class="num">${pct(c.ret_ann)}</td>` : ''}</tr>
        <tr><td>${label}</td><td class="num">${c.index_value === null ? 'n/d' : money(c.index_value)}</td><td class="num">${pct(c.index_ret)}</td><td class="num">${mcell(m?.index_ret ?? null)}</td>${c.ret_ann !== null ? `<td class="num">${pct(c.index_ann)}</td>` : ''}</tr>
      </tbody>
      ${c.gap !== null ? `<tfoot><tr><td>Écart</td><td class="num">${signed(c.gap_amount)}</td><td class="num"><span class="${c.gap >= 0 ? 'pos' : 'neg'}">${fmt.signedNumber(c.gap * 100, 1)} pts</span></td><td class="num">${m?.gap != null ? `<span class="${m.gap >= 0 ? 'pos' : 'neg'}">${fmt.signedNumber(m.gap * 100, 1)} pts</span>` : '<span class="sub">n/d</span>'}</td>${c.ret_ann !== null ? '<td></td>' : ''}</tr></tfoot>` : ''}</table>
    <p class="sub-title">${price === null ? `Cours de ${label} pas encore récupéré. ` : ''}${unvalued ? `${unvalued} ligne(s) sans valeur non comptée(s). ` : ''}${c.added ? `Argent ajouté depuis (${signed(c.added)}) retiré de votre performance. ` : ''}${!m && mw.ready ? `« Sur 1 mois » disponible à partir du ${fmt.date(mw.ready)}. ` : ''}${c.days < 365 ? 'Moins d’un an : l’écart reflète surtout la répartition (Europe, métaux…) face à un indice à ~70 % américain, pas encore vos choix.' : ''}</p>
    <details class="bench-flows"><summary>Argent ajouté ou retiré (${flows.length})</summary>
      <p class="sub">À noter quand vous ajoutez de l’argent neuf (épargne, versement) ou en retirez, ou quand vous corrigez un solde :
        sinon il compte comme de la performance. Montant négatif = retrait.</p>
      ${flows.length ? `<ul class="trade-list">${flows.map((f) => `<li>${fmt.date(f.date)} · ${signed(f.amount)}${f.note ? ` · ${esc(f.note)}` : ''}</li>`).join('')}</ul>` : ''}
      <form class="flow-form">
        <input type="date" name="date" required value="${new Date().toISOString().slice(0, 10)}" aria-label="Date">
        <input type="text" name="amount" inputmode="decimal" required placeholder="Montant (€)" aria-label="Montant">
        <input type="text" name="note" placeholder="Note (facultatif)" aria-label="Note">
        <button type="submit" class="small">Noter</button>
      </form></details>`;
  el.querySelector('.flow-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const amount = fmt.parseNumber(String(f.get('amount')));
    if (!Number.isFinite(amount) || amount === 0) { e.target.amount.setCustomValidity('Montant non nul attendu'); e.target.amount.reportValidity(); return; }
    const note = String(f.get('note') ?? '').trim();
    onAddFlow?.({ date: String(f.get('date')), amount, ...(note ? { note } : {}) });
  });
}

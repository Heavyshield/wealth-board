// "Ventes" card: a trade journal of every sale (full exit or partial), derived from the import journal like the
// "Ordres" card (src/trades.js) -- nothing new is stored: a removed line stays whole in the changelog.
// Per sale: realized P&L (exit price vs the cost price at that date) and what the line did SINCE the sale
// ("si vous aviez gardé"), the post-trade review a trader keeps to judge the decision, not just the result.
// Exit price = price of the export (partial sale) or last known price of the line (full exit: it is absent from the
// export) -- an estimate of the execution price, said so on the card. Current price of a closed line: proxy /quotes,
// cached in localStorage (wb.cache.exits, 6 h); market data, never written into the data files.

import * as fmt from './format.js';
import yahooProxy from './providers/yahoo-proxy.js';
import { deriveTrades } from './trades.js';

const CACHE_KEY = 'wb.cache.exits';
const TTL_MS = 6 * 3600e3;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Pure (tested). Sales from the import journal, newest first:
 * [{ date, target, name, envelope, qty, price, price_as_of, unit_cost, currency, symbol, closed }].
 * unit_cost = cost price at the sale: `old` of the first cost change at or after the sale, else the line's cost
 * (a sale does not move the average cost price; a later buy does).
 */
export function deriveExits(portfolio, { envelope = null } = {}) {
  const byId = new Map(portfolio.holdings.map((h) => [h.id, h]));
  const log = portfolio.changelog ?? [];
  const removedLine = (t) => log.find((c) => c.target === t.target && c.date === t.date && c.field === 'holding' && c.new === 'suppression')?.old;
  return deriveTrades(portfolio, { envelope }).filter((t) => t.side === 'sell').map((t) => {
    const gone = removedLine(t);
    // Line data: the removed line at a full exit, else today's line, else (earlier partial sale of a line sold
    // out since) the line kept whole in its later removal entry.
    const later = log.find((c) => c.target === t.target && c.field === 'holding' && c.new === 'suppression' && c.old && typeof c.old === 'object')?.old;
    const h = (gone && typeof gone === 'object' ? gone : byId.get(t.target) ?? later) ?? {};
    const costChange = log.find((c) => c.target === t.target && c.field === 'unit_cost' && c.date >= t.date && typeof c.old === 'number');
    return {
      date: t.date, target: t.target, name: h.name ?? t.name, envelope: t.envelope, qty: t.qty, price: t.price,
      price_as_of: gone ? gone.last_price?.as_of ?? null : t.date,
      unit_cost: costChange ? costChange.old : typeof h.unit_cost === 'number' ? h.unit_cost : null,
      currency: h.currency ?? null, symbol: h.symbols?.yahoo_proxy ?? h.ticker ?? null, closed: Boolean(gone), held: byId.has(t.target),
    };
  }).sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Pure (tested). Adds realized P&L and the move since the sale. `nowPrice(exit)` -> current price in the line
 * currency or null. Amounts stay in the line currency; totals only sum lines in `base`.
 */
export function reviewExits(exits, nowPrice, base) {
  const rows = exits.map((e) => {
    const ok = typeof e.qty === 'number' && typeof e.price === 'number';
    const realized = ok && typeof e.unit_cost === 'number' ? e.qty * (e.price - e.unit_cost) : null;
    const now = nowPrice(e);
    const kept = ok && typeof now === 'number' ? e.qty * (now - e.price) : null;
    return { ...e, realized, realized_pct: realized !== null && e.unit_cost ? e.price / e.unit_cost - 1 : null,
      now, since_pct: kept !== null && e.price ? now / e.price - 1 : null, kept };
  });
  const inBase = rows.filter((r) => r.currency === base);
  const sum = (k) => inBase.reduce((s, r) => s + (r[k] ?? 0), 0);
  const other = rows.filter((r) => r.currency !== base && (r.realized !== null || r.kept !== null)).length;
  return { rows, realized: sum('realized'), kept: sum('kept'), other_ccy: other };
}

export function loadCache(storage = globalThis.localStorage) {
  try { return JSON.parse(storage.getItem(CACHE_KEY)) ?? null; } catch { return null; }
}
export function saveCache(c, storage = globalThis.localStorage) { storage.setItem(CACHE_KEY, JSON.stringify(c)); }
export const isStale = (c, now = new Date()) => !c?.fetched_at || now - new Date(c.fetched_at) > TTL_MS;

/** Current prices of lines no longer held through the proxy, 20 symbols per call. Returns { quotes: {sym: Price}, errors }. */
export async function fetchExitQuotes(symbols, ctx) {
  const quotes = {}, errors = {};
  for (let i = 0; i < symbols.length; i += yahooProxy.batch) {
    const r = await yahooProxy.fetch(symbols.slice(i, i + yahooProxy.batch), ctx);
    Object.assign(quotes, r.results); Object.assign(errors, r.errors);
  }
  return { quotes, errors };
}

export function renderExits(el, portfolio, rows, config, { cache, onSelect } = {}) {
  const env = config.discipline?.envelope ?? 'pea';
  const base = config.base_currency;
  const live = new Map(rows.map((r) => [r.id, r.price]));
  const nowPrice = (e) => {
    if (e.held) { const p = live.get(e.target); return p && p.currency === e.currency ? p.value : null; }
    const q = cache?.quotes?.[e.symbol];
    return q && q.currency === e.currency ? q.value : null;
  };
  const r = reviewExits(deriveExits(portfolio, { envelope: env }), nowPrice, base);
  const label = config.envelopes.find((e) => e.id === env)?.label ?? env;
  const m = (v, ccy) => (v === null ? '<span class="sub">n/d</span>' : `<span class="${v >= 0 ? 'pos' : 'neg'}">${fmt.signedMoney(v, ccy)}</span>`);
  const p = (v) => (v === null ? '' : ` <span class="sub">${fmt.pct(v)}</span>`);
  el.innerHTML = `
    <header class="card-head"><div><h2>Ventes ${esc(label)}</h2>
      <p class="sub-title">${r.rows.length ? `Plus-values réalisées ${m(r.realized, base)} · en gardant les titres vendus : ${m(r.kept, base)}` : 'Aucune vente détectée pour l’instant'}
        · d’après vos imports Boursorama.</p></div></header>
    ${r.rows.length ? `<table class="mini exits"><thead><tr><th>Vente</th><th class="num">Réalisé</th><th class="num" title="Gain ou perte que vous auriez eu en gardant les titres vendus">Depuis la vente</th></tr></thead>
      <tbody>${r.rows.slice(0, 20).map((e) => `<tr><td>${e.closed ? `<strong>${esc(e.name)}</strong>` : `<button type="button" class="linklike" data-target="${esc(e.target)}">${esc(e.name)}</button>`}
          <span class="sub">${fmt.date(e.date.slice(0, 10))} · ${e.closed ? 'soldée' : 'partielle'} · ${typeof e.qty === 'number' ? fmt.number(e.qty, 4) : '?'}
          ${typeof e.unit_cost === 'number' && typeof e.price === 'number' ? `× (${fmt.number(e.price, 2)} − PRU ${fmt.number(e.unit_cost, 2)})` : ''}${e.closed && e.price_as_of ? ` · cours du ${fmt.date(e.price_as_of.slice(0, 10))}` : ''}</span></td>
        <td class="num">${m(e.realized, e.currency)}${p(e.realized_pct)}</td>
        <td class="num">${m(e.kept, e.currency)}${p(e.since_pct)}</td></tr>`).join('')}</tbody></table>
      <p class="sub-title">Prix de sortie estimé : cours de l’export (vente partielle) ou dernier cours connu (ligne soldée), pas le prix d’exécution exact.${r.other_ccy ? ` ${r.other_ccy} vente(s) hors ${esc(base)} non additionnée(s).` : ''}</p>` : ''}`;
  el.querySelectorAll('[data-target]').forEach((b) => b.addEventListener('click', () => onSelect?.(b.dataset.target)));
}

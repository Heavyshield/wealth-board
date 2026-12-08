// "Dividendes à venir" card: next 12 months of dividends, projected from Yahoo's dividend history (proxy /dividends).
// Method (an estimate, said so on the card): every dividend detached in the last 12 months is expected again one
// year later, times the CURRENT quantity. Lines paying 3+ times a year (quarterly) repeat their LATEST amount.
// Dates are ex-dividend dates (payment follows a few days later). Accumulating ETFs pay nothing and are not listed.
// History is cached in localStorage (wb.cache.dividends, 24 h): it is market data, never written into the data files.

import * as fmt from './format.js';
import { getJson, ProviderError } from './providers/common.js';

const CACHE_KEY = 'wb.cache.dividends';
const TTL_MS = 24 * 3600e3;
const CLASSES = ['equity', 'preferred'];
const DAY = 86400e3;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

const symbolOf = (h) => h.symbols?.yahoo_proxy ?? h.ticker;

/** Valued rows that can pay a dividend: stock or preferred, with a ticker and a quantity. */
export function dividendTargets(rows) {
  return rows.filter((r) => CLASSES.includes(r.h.asset_class) && symbolOf(r.h) && r.h.quantity > 0);
}

/** Call the proxy, 20 symbols per request. Returns { results: { symbol: {currency, dividends} }, errors }. */
export async function fetchDividends(symbols, ctx) {
  const base = ctx.settings.yahoo_proxy_url?.replace(/\/+$/, '');
  if (!base) throw new ProviderError('URL du proxy absente (Réglages)');
  const results = {}, errors = {};
  for (let i = 0; i < symbols.length; i += 20) {
    const chunk = symbols.slice(i, i + 20);
    const { body, status } = await getJson(ctx, `${base}/dividends?symbols=${chunk.map(encodeURIComponent).join(',')}`, { timeoutMs: 45000 });
    if (status === 404) throw new ProviderError('le proxy ne connaît pas /dividends : recopiez la dernière version de tools/yahoo-proxy-worker.js dans Cloudflare');
    if (!body?.results) throw new ProviderError(body?.error ?? 'réponse du proxy inattendue');
    Object.assign(results, body.results); Object.assign(errors, body.errors ?? {});
  }
  return { results, errors };
}

const addYear = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${y + 1}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; };
const isoDay = (date) => date.toISOString().slice(0, 10);

/**
 * Pure projection (tested). rows = valued rows, history = { symbol: {currency, dividends:[{date, amount}]} }.
 * Returns { events (sorted by date), months [{key, label, total_base, events}], total_base, payers, unconverted, missing }.
 * Amount in base currency = quantity x amount x (value_base / (quantity x price)) when the dividend is paid in the
 * price currency; otherwise the line goes to `unconverted` (shown, not summed). Nothing is invented.
 */
export function projectDividends(rows, history, now = new Date()) {
  const from = isoDay(new Date(now.getTime() - 365 * DAY));
  const events = [], unconverted = [], missing = [];
  for (const r of dividendTargets(rows)) {
    const hist = history[symbolOf(r.h)];
    if (!hist) { missing.push(r.h.name); continue; }
    const last12 = (hist.dividends ?? []).filter((d) => d.date > from);
    if (!last12.length) continue; // pays nothing (or stopped)
    const latest = last12[last12.length - 1].amount;
    const sameCcy = hist.currency && hist.currency === r.price?.currency;
    const rate = sameCcy && r.value_base !== null && r.price?.value ? r.value_base / (r.h.quantity * r.price.value) : null;
    for (const d of last12) {
      const per_share = last12.length >= 3 ? latest : d.amount;
      const local = r.h.quantity * per_share;
      const ev = { id: r.id, name: r.h.name, envelope: r.h.envelope, date: addYear(d.date), per_share, currency: hist.currency, local, base: rate === null ? null : local * rate };
      events.push(ev);
      if (ev.base === null) unconverted.push(ev);
    }
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || (b.base ?? 0) - (a.base ?? 0));
  const byMonth = new Map();
  for (const e of events) {
    const key = e.date.slice(0, 7);
    const m = byMonth.get(key) ?? { key, label: `${MONTHS[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}`, total_base: 0, events: [] };
    m.events.push(e); m.total_base += e.base ?? 0;
    byMonth.set(key, m);
  }
  return {
    events, months: [...byMonth.values()], total_base: events.reduce((s, e) => s + (e.base ?? 0), 0),
    payers: new Set(events.map((e) => e.id)).size, unconverted, missing,
  };
}

export function loadCache(storage = globalThis.localStorage) {
  try { return JSON.parse(storage.getItem(CACHE_KEY)) ?? null; } catch { return null; }
}
export function saveCache(c, storage = globalThis.localStorage) { storage.setItem(CACHE_KEY, JSON.stringify(c)); }
export const isStale = (c, now = new Date()) => !c?.fetched_at || now - new Date(c.fetched_at) > TTL_MS;

export function renderDividends(el, rows, config, { cache, busy, error, onRefresh, onSelect } = {}) {
  const base = config.base_currency;
  const targets = dividendTargets(rows);
  const p = cache ? projectDividends(rows, cache.results ?? {}) : null;
  const money = (v) => fmt.money(v, base, { digits: 0 });
  const status = busy ? 'Récupération des dividendes…'
    : error ? `Dividendes indisponibles : ${esc(error)}`
      : cache ? `Historique Yahoo du ${esc(new Date(cache.fetched_at).toLocaleDateString('fr-FR'))}` : 'Historique pas encore récupéré.';
  el.innerHTML = `
    <header class="card-head"><div><h2>Dividendes à venir</h2>
      <p class="sub-title">${p ? `≈ ${money(p.total_base)} sur 12 mois · ${p.payers} ligne(s) qui versent sur ${targets.length} action(s)` : `${targets.length} action(s) avec ticker`} · ${status}</p></div>
      <button type="button" class="linklike small" data-act="refresh" ${busy ? 'disabled' : ''}>Mettre à jour</button></header>
    ${p && p.months.length ? `<table class="mini dividends"><thead><tr><th>Mois</th><th>Lignes (date de détachement)</th><th class="num">Montant</th></tr></thead>
      <tbody>${p.months.map((m) => `<tr><td>${esc(m.label)}</td><td>${m.events.map((e) => `<button type="button" class="linklike" data-target="${esc(e.id)}">${esc(e.name)}</button> <span class="muted">${esc(e.date.slice(8))}/${esc(e.date.slice(5, 7))} · ${e.base === null ? `${fmt.number(e.local, 2)} ${esc(e.currency)}` : money(e.base)}</span>`).join('<br>')}</td>
        <td class="num">${money(m.total_base)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td>Total</td><td></td><td class="num">${money(p.total_base)}</td></tr></tfoot></table>` : ''}
    ${p && p.unconverted.length ? `<p class="sub-title">${p.unconverted.length} versement(s) dans une autre devise que le cours : montrés, non additionnés.</p>` : ''}
    ${p && p.missing.length ? `<p class="sub-title">Sans historique : ${esc(p.missing.join(', '))}.</p>` : ''}
    <p class="sub-title">Estimation : chaque dividende des 12 derniers mois est reconduit un an plus tard, au dernier montant connu et aux quantités actuelles. Les ETF capitalisants ne versent rien.</p>`;
  el.querySelector('[data-act="refresh"]')?.addEventListener('click', () => onRefresh?.());
  el.querySelectorAll('[data-target]').forEach((b) => b.addEventListener('click', () => onSelect?.(b.dataset.target)));
}

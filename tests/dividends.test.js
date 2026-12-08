// Dividend calendar (src/dividends.js + proxy /dividends): parsing on REAL captured Yahoo chart answers for public
// companies (L'Oréal annual in EUR, Shell quarterly in GBp, captured 2026-12-08) and the projection on FAKE lines.

import worker from '../tools/yahoo-proxy-worker.js';
import { projectDividends, dividendTargets } from '../src/dividends.js';

const fx = async (n) => (await fetch(`./fixtures/yahoo-div-${n}.json`, { cache: 'no-store' })).json();

export async function dividendsTests({ test, assert, eq }) {
  const or = await fx('or'), shel = await fx('shel');
  const NOW = new Date('2026-12-08T12:00:00Z');

  await test('Dividendes Yahoo : L’Oréal annuel en EUR, dates de détachement', () => {
    const r = worker.parseDividends(or);
    eq(r.currency, 'EUR', 'devise');
    eq(JSON.stringify(r.dividends), JSON.stringify([{ date: '2025-05-05', amount: 7 }, { date: '2026-04-29', amount: 7.2 }]), 'historique 2 ans');
  });

  await test('Dividendes Yahoo : Shell trimestriel en pence converti en livres', () => {
    const r = worker.parseDividends(shel);
    eq(r.currency, 'GBP', 'GBp -> GBP');
    eq(r.dividends.length, 8, '8 trimestres');
    assert(Math.abs(r.dividends[7].amount - 0.300532) < 1e-6, `dernier coupon ${r.dividends[7].amount}`);
  });

  const row = (id, symbol, qty, price, ccy, rate, cls = 'equity') => ({ id, h: { id, name: id.toUpperCase(), asset_class: cls, ticker: symbol, quantity: qty, envelope: 'pea' }, price: { value: price, currency: ccy }, value_base: qty * price * rate });

  await test('Dividendes : projection sur 12 mois (annuel reconduit, trimestriel au dernier montant)', () => {
    const rows = [row('ann', 'OR.PA', 10, 400, 'EUR', 1), row('qtr', 'SHEL.L', 100, 38, 'GBP', 1.2), row('etf', 'ETF.PA', 50, 20, 'EUR', 1, 'etf')];
    const hist = { 'OR.PA': worker.parseDividends(or), 'SHEL.L': worker.parseDividends(shel) };
    eq(dividendTargets(rows).length, 2, 'les ETF ne sont pas concernés');
    const p = projectDividends(rows, hist, NOW);
    const ann = p.events.filter((e) => e.id === 'ann');
    eq(ann.length, 1, 'un seul détachement L’Oréal dans les 12 derniers mois');
    eq(ann[0].date, '2027-04-29', 'reconduit un an plus tard');
    eq(Math.round(ann[0].base * 100), 7200, '10 x 7,20 €');
    const q = p.events.filter((e) => e.id === 'qtr');
    eq(q.map((e) => e.date).join(','), '2027-02-19,2027-05-21,2027-08-13,2027-11-12', '4 trimestres');
    assert(q.every((e) => Math.abs(e.base - 100 * 0.300532 * 1.2) < 0.01), 'dernier montant x quantité x change');
    eq(Math.round(p.total_base * 100), Math.round((72 + 4 * 100 * 0.300532 * 1.2) * 100), 'total = somme des versements');
    eq(p.payers, 2, 'deux lignes qui versent');
    eq(p.months[0].key, '2027-02', 'mois triés');
  });

  await test('Dividendes : contrôle à la main (coupon trimestriel 0,90 € x 218 = 196,20 €)', () => {
    const rows = [row('q', 'FAKE.PA', 218, 60, 'EUR', 1)];
    const hist = { 'FAKE.PA': { currency: 'EUR', dividends: [{ date: '2026-03-31', amount: 0.85 }, { date: '2026-06-30', amount: 0.85 }, { date: '2026-09-30', amount: 0.9 }] } };
    const p = projectDividends(rows, hist, NOW);
    eq(p.events.length, 3, 'trois versements dans les 12 derniers mois');
    assert(p.events.every((e) => Math.abs(e.base - 196.2) < 1e-9), 'chaque versement = 196,20 €');
  });

  await test('Dividendes : devise différente du cours = montré, non additionné ; sans historique = listé', () => {
    const rows = [row('usd', 'X.MI', 100, 20, 'EUR', 1), row('none', 'Y.PA', 5, 10, 'EUR', 1)];
    const p = projectDividends(rows, { 'X.MI': { currency: 'USD', dividends: [{ date: '2026-05-18', amount: 0.5 }] } }, NOW);
    eq(p.unconverted.length, 1, 'non converti');
    eq(p.total_base, 0, 'pas dans le total');
    eq(p.missing.join(), 'NONE', 'ligne sans historique signalée');
  });

  await test('Proxy /dividends : route de bout en bout (origine, symboles, parse)', async () => {
    const upstream = async (url) => ({ json: async () => (/OR\.PA/.test(url) ? or : shel) });
    // Request-like object: browsers strip a forged Origin header from real Request objects.
    const req = (q, origin = 'http://localhost:8770') => ({ url: `https://w.test/dividends?symbols=${q}`, method: 'GET', headers: new Headers({ Origin: origin }) });
    const ok = await (await worker.handle(req('OR.PA,SHEL.L'), {}, upstream)).json();
    eq(Object.keys(ok.results).sort().join(), 'OR.PA,SHEL.L', 'deux résultats');
    eq(ok.results['SHEL.L'].currency, 'GBP', 'conversion appliquée');
    eq((await worker.handle(req('OR.PA', 'https://evil.test'), {}, upstream)).status, 403, 'origine refusée');
  });
}

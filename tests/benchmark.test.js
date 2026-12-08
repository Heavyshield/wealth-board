// Envelope vs index (src/benchmark.js): one start date, one amount. FAKE amounts, real CW8 close of 09/10/2026 (715.80).

import { compareBenchmark, startAmount, flowsAfter, monthWindow } from '../src/benchmark.js';
import { mergeFragment } from '../src/data.js';

export async function benchmarkTests({ test, assert, eq, files, schemas, validate, NOW }) {
  const bm = { symbol: 'CW8.PA', label: 'MSCI World (CW8)', envelope: 'pea', start: '2026-10-09', start_price: 715.8, invested: 100000 };

  await test('Indice : écart calculé à la main (même argent, même date)', () => {
    const c = compareBenchmark(bm, 103500, 696.94, new Date('2026-12-08T12:00:00Z'));
    eq(c.days, 60, 'jours'); eq(c.gain, 3500, 'gain');
    assert(Math.abs(c.ret - 0.035) < 1e-12, 'enveloppe +3,5 %');
    assert(Math.abs(c.index_ret - (696.94 / 715.8 - 1)) < 1e-12, 'indice −2,63 %');
    assert(Math.abs(c.index_value - 100000 * 696.94 / 715.8) < 1e-6, 'valeur indice');
    assert(Math.abs(c.gap_amount - (103500 - 100000 * 696.94 / 715.8)) < 1e-6, 'écart en €');
    eq(c.ret_ann, null, 'pas d’annualisé avant un an');
    eq(compareBenchmark(bm, 103500, null).gap, null, 'cours inconnu = pas d’écart');
    const y = compareBenchmark(bm, 110000, 715.8, new Date('2028-10-08T00:00:00Z'));
    assert(Math.abs(y.ret_ann - (1.1 ** (365 / y.days) - 1)) < 1e-12 && y.index_ann === 0, 'annualisé après un an');
  });

  await test('Indice : patrimoine entier, départ = relevé du jour de départ (ou le plus proche avant)', () => {
    const history = { snapshots: [{ date: '2026-11-25', total: 250000 }, { date: '2026-11-28', total: 260000 }, { date: '2026-12-02', total: 265000 }] };
    const whole = { symbol: 'CW8.PA', start: '2026-11-30', start_price: 699.26 };
    eq(JSON.stringify(startAmount(whole, history)), '{"amount":260000,"date":"2026-11-28"}', 'relevé du 28/11');
    eq(startAmount({ ...whole, start: '2026-11-20' }, history), null, 'aucun relevé avant');
    eq(startAmount({ ...whole, invested: 1000 }, history).amount, 1000, 'montant explicite prioritaire');
    eq(startAmount({ ...whole, envelope: 'pea' }, history), null, 'enveloppe sans montant = pas de départ');
    const r = mergeFragment(files, { benchmark: whole }, 'user', NOW);
    assert(validate(schemas.config, r.files.config).length === 0, 'config valide sans enveloppe ni montant');
  });

  await test('Indice : argent ajouté = pas de la performance (contrôle à la main)', () => {
    const b = { ...bm, invested: 100000, flows: [{ date: '2026-10-09', amount: 999 }, { date: '2026-11-15', amount: 5000, note: 'épargne' }, { date: '2026-12-01', amount: -1000 }] };
    eq(flowsAfter(b, '2026-10-09'), 4000, 'mouvements après le départ seulement (+5 000 − 1 000)');
    const c = compareBenchmark(b, 107500, 715.8, new Date('2026-12-08T12:00:00Z'), 4000);
    eq(c.gain, 3500, 'gain hors argent ajouté'); assert(Math.abs(c.ret - 0.035) < 1e-12, '+3,5 % et non +7,5 %');
    eq(c.index_value, 104000, 'indice à 0 % + même argent ajouté'); eq(c.gap_amount, 3500, 'écart');
    const r = mergeFragment(files, { benchmark: b }, 'user', NOW);
    assert(validate(schemas.config, r.files.config).length === 0, 'config valide avec mouvements');
  });

  await test('Indice : sur 1 mois, relevé d’il y a 30 jours, argent ajouté depuis retiré', () => {
    const now = new Date('2027-01-10T12:00:00Z'); // cut-off 2026-12-11
    const history = { snapshots: [{ date: '2026-11-25', total: 250000, by_envelope: { pea: 150000 } }, { date: '2026-12-08', total: 270000, by_envelope: { pea: 155000 } }, { date: '2026-12-20', total: 275000 }] };
    const whole = { symbol: 'CW8.PA', start: '2026-11-27', start_price: 691.24, flows: [{ date: '2026-12-05', amount: 9999 }, { date: '2026-12-15', amount: 2000 }] };
    eq(JSON.stringify(monthWindow(whole, history, now)), '{"from":"2026-12-08","amount":270000,"added":2000}', 'relevé du 08/12, versement du 15/12 seulement');
    eq(monthWindow({ ...whole, envelope: 'pea' }, history, now).amount, 155000, 'enveloppe : montant du relevé par enveloppe');
    eq(monthWindow(whole, history, new Date('2026-12-08T12:00:00Z')).ready, '2026-12-25', 'pas encore 30 jours de relevés');
    const m = compareBenchmark({ start: '2026-12-08', start_price: 700, invested: 270000 }, 280000, 707, now, 2000);
    assert(Math.abs(m.ret - 8000 / 270000) < 1e-12 && Math.abs(m.index_ret - 0.01) < 1e-12, 'mois : +2,96 % contre +1 %');
  });

  await test('Éditeur : indice de référence collé, journalisé, config valide', () => {
    const r = mergeFragment(files, { benchmark: bm }, 'user', NOW);
    eq(JSON.stringify(r.files.config.benchmark), JSON.stringify(bm), 'remplacé en entier');
    assert(r.files.portfolio.changelog.at(-1).field === 'benchmark', 'journalisé');
    assert(validate(schemas.config, r.files.config).length === 0, JSON.stringify(validate(schemas.config, r.files.config).slice(0, 2)));
    eq(mergeFragment(r.files, { benchmark: bm }, 'user', NOW).updated.length, 0, 'même valeur = rien');
  });
}

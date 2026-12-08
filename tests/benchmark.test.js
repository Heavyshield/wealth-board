// Envelope vs index (src/benchmark.js): one start date, one amount. FAKE amounts, real CW8 close of 09/10/2026 (715.80).

import { compareBenchmark } from '../src/benchmark.js';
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

  await test('Éditeur : indice de référence collé, journalisé, config valide', () => {
    const r = mergeFragment(files, { benchmark: bm }, 'user', NOW);
    eq(JSON.stringify(r.files.config.benchmark), JSON.stringify(bm), 'remplacé en entier');
    assert(r.files.portfolio.changelog.at(-1).field === 'benchmark', 'journalisé');
    assert(validate(schemas.config, r.files.config).length === 0, JSON.stringify(validate(schemas.config, r.files.config).slice(0, 2)));
    eq(mergeFragment(r.files, { benchmark: bm }, 'user', NOW).updated.length, 0, 'même valeur = rien');
  });
}

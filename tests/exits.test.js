// Sales journal (src/exits.js): sales from the import journal, realized P&L and the move since the sale.
// FAKE lines, amounts computed by hand in the comments.

import { deriveExits, reviewExits } from '../src/exits.js';

export async function exitsTests({ test, assert, eq }) {
  const imp = (date, n) => ({ date, note: `import Boursorama — positions (CSV) (export-${n}.csv)`, author: 'user', file: 'portfolio' });
  const portfolio = {
    holdings: [{ id: 'pea-alpha', name: 'ALPHA', envelope: 'pea', quantity: 70, unit_cost: 175, currency: 'EUR', ticker: 'ALPHA.PA' }],
    changelog: [
      { ...imp('2026-11-25T10:00:00Z', 1), target: 'pea-alpha', field: 'holding', old: null, new: 'ajout' }, // start
      // partial sale: 24 ALPHA at 188, cost price 169 at that date
      { ...imp('2026-12-01T10:00:00Z', 2), target: 'pea-alpha', field: 'quantity', old: 80, new: 56, price: 188 },
      // later buy moves the cost price 169 -> 175 (must not change the earlier sale)
      { ...imp('2026-12-05T10:00:00Z', 3), target: 'pea-alpha', field: 'quantity', old: 56, new: 70, price: 200 },
      { ...imp('2026-12-05T10:00:00Z', 3), target: 'pea-alpha', field: 'unit_cost', old: 169, new: 175 },
      // earlier partial sale of GONE (before the price was recorded): named and costed from its later removal
      { ...imp('2026-12-03T10:00:00Z', 6), target: 'pea-gone', field: 'quantity', old: 14, new: 10 },
      // full exit: line absent from the export, price = last known (05/12)
      { ...imp('2026-12-06T10:00:00Z', 4), target: 'pea-gone', field: 'holding', new: 'suppression', price: 12,
        old: { id: 'pea-gone', name: 'GONE', envelope: 'pea', quantity: 10, unit_cost: 15, currency: 'EUR', ticker: 'GONE.PA', last_price: { value: 12, as_of: '2026-12-05T08:00:00Z' } } },
      { ...imp('2026-12-07T10:00:00Z', 5), target: 'pea-us', field: 'holding', new: 'suppression', price: 110,
        old: { id: 'pea-us', name: 'US', envelope: 'pea', quantity: 5, unit_cost: 100, currency: 'USD', ticker: 'US' } },
      // manual removal (not an import) is not a sale
      { date: '2026-12-07T11:00:00Z', file: 'portfolio', target: 'pea-typo', field: 'holding', new: 'suppression', author: 'user', old: { id: 'pea-typo', name: 'TYPO', envelope: 'pea', quantity: 1 } },
    ],
  };

  await test('Ventes : partielles et soldées, PRU à la date de la vente, plus récentes d’abord', () => {
    const x = deriveExits(portfolio, { envelope: 'pea' });
    eq(x.map((e) => e.name).join(), 'US,GONE,GONE,ALPHA', 'ventes seulement (achats et suppression manuelle exclus)');
    const a = x.find((e) => e.target === 'pea-alpha');
    eq(a.unit_cost, 169, 'PRU avant le renforcement suivant'); eq(a.qty, 24, 'quantité vendue'); eq(a.closed, false, 'partielle');
    const g = x.find((e) => e.target === 'pea-gone' && e.closed);
    const g0 = x.find((e) => e.target === 'pea-gone' && !e.closed);
    assert(g0.name === 'GONE' && g0.currency === 'EUR' && g0.unit_cost === 15 && g0.held === false, 'vente partielle d’une ligne soldée depuis : nom, devise, PRU retrouvés');
    eq(g.closed, true, 'soldée'); eq(g.price_as_of, '2026-12-05T08:00:00Z', 'date du dernier cours connu'); eq(g.symbol, 'GONE.PA', 'ticker gardé');
  });

  await test('Ventes : réalisé et « si vous aviez gardé » (contrôle à la main)', () => {
    const now = { 'pea-alpha': 190, 'pea-gone': 9 };
    const r = reviewExits(deriveExits(portfolio, { envelope: 'pea' }), (e) => now[e.target] ?? null, 'EUR');
    const a = r.rows.find((e) => e.target === 'pea-alpha'), g = r.rows.find((e) => e.target === 'pea-gone' && e.closed);
    eq(a.realized, 456, '24 x (188 - 169)'); assert(Math.abs(a.realized_pct - (188 / 169 - 1)) < 1e-12, 'réalisé en %');
    eq(a.kept, 48, 'gardé : 24 x (190 - 188)');
    eq(g.realized, -30, '10 x (12 - 15)'); eq(g.kept, -30, 'gardé : 10 x (9 - 12)');
    assert(Math.abs(g.since_pct - (9 / 12 - 1)) < 1e-12, 'depuis la vente en %');
    eq(r.realized, 426, 'total réalisé en EUR'); eq(r.kept, 18, 'total si gardé'); eq(r.other_ccy, 1, 'vente en USD non additionnée (une vente sans prix n’est pas comptée)');
    eq(r.rows.find((e) => e.target === 'pea-us').kept, null, 'cours actuel inconnu = n/d');
  });
}

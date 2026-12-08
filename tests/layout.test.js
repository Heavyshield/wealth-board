// Card order (src/layout.js): saved order applied, removed cards dropped, new cards appended, keyboard moves.

import { orderIds, moveId } from '../src/layout.js';

export async function layoutTests({ test, eq }) {
  const page = ['alloc', 'history', 'targets', 'pnl', 'dividends'];

  await test('Agencement : ordre mémorisé appliqué, cartes disparues ignorées, nouvelles cartes à la fin', () => {
    eq(orderIds(['dividends', 'alloc'], page).join(), 'dividends,alloc,history,targets,pnl', 'mémorisé puis le reste');
    eq(orderIds(['gone', 'pnl', 'pnl'], page).join(), 'pnl,alloc,history,targets,dividends', 'inconnu et doublon ignorés');
    eq(orderIds(null, page).join(), page.join(), 'rien de mémorisé = ordre de la page');
    eq(orderIds('{bad', page).join(), page.join(), 'valeur corrompue = ordre de la page');
  });

  await test('Agencement : Alt+↑ / Alt+↓ déplacent d’un cran, rien aux extrémités', () => {
    eq(moveId(page, 'targets', -1).join(), 'alloc,targets,history,pnl,dividends', 'monte');
    eq(moveId(page, 'targets', 1).join(), 'alloc,history,pnl,targets,dividends', 'descend');
    eq(moveId(page, 'alloc', -1), page, 'déjà en haut');
    eq(moveId(page, 'dividends', 1), page, 'déjà en bas');
  });
}

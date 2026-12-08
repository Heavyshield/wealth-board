// Card order (src/layout.js): saved order applied, removed cards dropped, new cards appended, keyboard moves.

import { orderIds, moveId } from '../src/layout.js';

export async function layoutTests({ test, eq }) {
  const page = ['alloc', 'history', 'targets', 'pnl', 'dividends'];

  await test('Agencement : ordre mémorisé appliqué, cartes disparues ignorées, nouvelles cartes à leur place', () => {
    eq(orderIds(['dividends', 'alloc'], page).join(), 'dividends,alloc,history,targets,pnl', 'mémorisé puis le reste');
    eq(orderIds(['gone', 'pnl', 'pnl'], page).join(), 'alloc,history,targets,pnl,dividends', 'inconnu et doublon ignorés');
    eq(orderIds(['dividends', 'pnl', 'alloc', 'history'], ['review', ...page]).join(), 'review,dividends,pnl,alloc,history,targets', 'nouvelle carte en tête de page = en tête');
    eq(orderIds(['history', 'alloc'], page).join(), 'history,targets,pnl,dividends,alloc', 'nouvelle carte après sa voisine de page');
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

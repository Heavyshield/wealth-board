// Movable cards in the "viz" area: drag a card by its header (or Alt+Up / Alt+Down from inside it) to reorder.
// The order is a UI preference (localStorage wb.ui.layout, list of card ids), never part of the data files.
// Layout itself is CSS multi-column (styles.css .viz): cards fill both columns top to bottom, no holes.

const KEY = 'wb.ui.layout';
// Drag handles: a card's header, and the header of each constraint tile (people grab « Poche métaux précieux »).
const HANDLES = '.card-head, .constraint-head';

/**
 * Pure (tested): saved order (ids that still exist); a card not in the saved list (added to the page since) goes right
 * after the card that precedes it on the page, or first when it is first on the page.
 */
export function orderIds(saved, current) {
  const known = new Set(current);
  const out = (Array.isArray(saved) ? saved : []).filter((id, i, a) => known.has(id) && a.indexOf(id) === i);
  current.forEach((id, i) => {
    if (out.includes(id)) return;
    out.splice(i === 0 ? 0 : out.indexOf(current[i - 1]) + 1, 0, id);
  });
  return out;
}

/** Pure (tested): move one id up (-1) or down (+1); unchanged at the ends. */
export function moveId(order, id, delta) {
  const i = order.indexOf(id), j = i + delta;
  if (i < 0 || j < 0 || j >= order.length) return order;
  const next = order.slice(); [next[i], next[j]] = [next[j], next[i]];
  return next;
}

const cardsOf = (box) => [...box.children].filter((el) => el.classList.contains('card') && el.id);

function load(storage) { try { return JSON.parse(storage.getItem(KEY)); } catch { return null; } }

function apply(box, order) {
  const byId = new Map(cardsOf(box).map((c) => [c.id, c]));
  for (const id of order) { const c = byId.get(id); if (c) box.appendChild(c); }
}

export function initLayout(box, { storage = globalThis.localStorage, resetButton, onChange } = {}) {
  const defaults = cardsOf(box).map((c) => c.id);
  const save = () => { storage.setItem(KEY, JSON.stringify(cardsOf(box).map((c) => c.id))); onChange?.(); };
  apply(box, orderIds(load(storage), defaults));

  // Drag: only from a card header (never from its buttons, links or form fields).
  let dragged = null;
  box.addEventListener('pointerdown', (e) => {
    const card = e.target.closest('.viz > .card');
    const fromHead = e.target.closest(HANDLES) && !e.target.closest('button, a, input, select, label, summary, canvas');
    if (card && fromHead) card.draggable = true;
  });
  box.addEventListener('dragstart', (e) => {
    const card = e.target.closest?.('.viz > .card');
    if (!card?.draggable) return;
    dragged = card; card.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', card.id);
  });
  box.addEventListener('dragover', (e) => {
    if (!dragged) return;
    e.preventDefault();
    const over = e.target.closest('.viz > .card');
    if (!over || over === dragged) return;
    const r = over.getBoundingClientRect();
    box.insertBefore(dragged, e.clientY < r.top + r.height / 2 ? over : over.nextSibling);
  });
  box.addEventListener('drop', (e) => { if (dragged) e.preventDefault(); });
  box.addEventListener('dragend', () => {
    if (!dragged) return;
    dragged.classList.remove('dragging'); dragged.draggable = false; dragged = null;
    save();
  });
  document.addEventListener('pointerup', () => { for (const c of cardsOf(box)) if (c !== dragged) c.draggable = false; });

  // Keyboard: Alt+ArrowUp / Alt+ArrowDown from any element inside a card.
  box.addEventListener('keydown', (e) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    const card = e.target.closest('.viz > .card');
    if (!card) return;
    e.preventDefault();
    apply(box, moveId(cardsOf(box).map((c) => c.id), card.id, e.key === 'ArrowUp' ? -1 : 1));
    e.target.focus();
    save();
  });

  resetButton?.addEventListener('click', () => { storage.removeItem(KEY); apply(box, defaults); onChange?.(); });
}

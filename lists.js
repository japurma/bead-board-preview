// m4.19 (Lists): lists for things with no date (groceries, packing, gift ideas, questions for the
// doctor), pure. Ticks reset for the next trip. A list earns no gems and counts toward nothing.
// Stored in the board settings as `lists` (checked by boardkeys.js validateLists).
import { MAX_LISTS, MAX_LIST_ITEMS, MAX_LIST_ITEM, MAX_LIST_NAME } from './boardkeys.js';

export const PRIVACY_LINE = 'Lists stay on this phone. Backups are plain files, so keep them private. Don’t store passwords or account numbers.';
export const LIST_STARTERS = [
  // m4.27 (fresh-eyes 8, PM decision 7): fuller starters; an example line where a list would otherwise start empty.
  // Only new lists get these: a list already made keeps its own items.
  { key: 'groceries', name: 'Groceries', items: ['Milk', 'Eggs', 'Bread', 'Fruit', 'Vegetables', 'Rice or pasta', 'Chicken', 'Cheese', 'Coffee or tea', 'Toilet paper'] },
  { key: 'packing', name: 'Packing: weekend trip', items: ['Phone charger', 'Medicines', 'Toothbrush and toothpaste', 'Toiletries', 'Clothes for each day', 'Underwear and socks', 'Sleepwear',
    'Jacket', 'Glasses or contacts', 'ID and wallet', 'Snacks', 'Book or headphones'] },
  // m4.31 (Codex fresh eyes 10, PM): an example is a hint in the box, never a real item to clear out.
  { key: 'gifts', name: 'Gift ideas', items: [], hint: 'Mom: a cozy scarf' },
  { key: 'doctor', name: 'Questions for the doctor', items: [], hint: 'Anything new since my last visit?', privacy: true },
  { key: 'blank', name: 'New list', items: [] },
];

const clean = (s, max) => String(s || '').replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const nextOrder = l => l.items.reduce((m, it) => Math.max(m, it.order), 0) + 1;

/** A new list from a starter (its example items can be removed). `id` makes the IDs. */
export function newList(starterKey, id, at, name = null) {
  const s = LIST_STARTERS.find(x => x.key === starterKey) || LIST_STARTERS[LIST_STARTERS.length - 1];
  return { id: id(), name: clean(name || s.name, MAX_LIST_NAME) || 'New list', starter: s.key, link: null, usedAt: at,
    items: s.items.map((text, i) => ({ id: id(), text, ticked: false, order: i + 1 })) };
}

/** Adds an item at the end of the open ones. Returns {list} or {error}. */
export function addItem(list, text, id, at) {
  const t = clean(text, MAX_LIST_ITEM + 1);
  if (!t) return { error: 'Type the item first.' };
  if (t.length > MAX_LIST_ITEM) return { error: `Keep an item to ${MAX_LIST_ITEM} characters.` };
  if (list.items.length >= MAX_LIST_ITEMS) return { error: `A list holds up to ${MAX_LIST_ITEMS} items. Clear the ticked ones first.` };
  return { list: { ...list, usedAt: at, items: [...list.items, { id: id(), text: t, ticked: false, order: nextOrder(list) }] } };
}
export const tickItem = (list, itemId, ticked, at) => ({ ...list, usedAt: at, items: list.items.map(it => (it.id === itemId ? { ...it, ticked } : it)) });
export const editItem = (list, itemId, text) => { const t = clean(text, MAX_LIST_ITEM); return t ? { ...list, items: list.items.map(it => (it.id === itemId ? { ...it, text: t } : it)) } : list; };
export const removeItem = (list, itemId) => ({ ...list, items: list.items.filter(it => it.id !== itemId) });
/** Start over: everything unticked, for the next trip. */
export const startOver = (list, at) => ({ ...list, usedAt: at, items: list.items.map(it => ({ ...it, ticked: false })) });
/** Clear ticked: the one-time items go. */
export const clearTicked = list => ({ ...list, items: list.items.filter(it => !it.ticked) });
/** Moves an open item up (-1) or down (+1) among the open items. */
export function moveItem(list, itemId, dir) {
  const open = openItems(list);
  const i = open.findIndex(it => it.id === itemId), j = i + dir;
  if (i < 0 || j < 0 || j >= open.length) return list;
  const a = open[i], b = open[j];
  return { ...list, items: list.items.map(it => (it.id === a.id ? { ...it, order: b.order } : it.id === b.id ? { ...it, order: a.order } : it)) };
}
export const openItems = list => list.items.filter(it => !it.ticked).sort((a, b) => a.order - b.order);
export const tickedItems = list => list.items.filter(it => it.ticked).sort((a, b) => a.order - b.order);
export const leftCount = list => list.items.filter(it => !it.ticked).length;
/** Most recently used first. */
export const listsByUse = lists => [...(Array.isArray(lists) ? lists : [])].sort((a, b) => (b.usedAt || 0) - (a.usedAt || 0));
/** "Copy list": plain text for the share sheet; open items, then what is already got. */
export function listText(list) {
  const open = openItems(list).map(it => `- ${it.text}`), got = tickedItems(list).map(it => `- ${it.text} (got it)`);
  return [list.name, ...open, ...got].join('\n');
}
export const canAddList = lists => (Array.isArray(lists) ? lists.length : 0) < MAX_LISTS;
/** The list linked to a task (by its series' first ID, so a repeating task keeps its list) or a Date. */
export const listFor = (lists, kind, id) => (Array.isArray(lists) ? lists.find(l => l.link && l.link.kind === kind && l.link.id === id) : null) || null;
export { MAX_LISTS, MAX_LIST_ITEMS, MAX_LIST_ITEM, MAX_LIST_NAME };

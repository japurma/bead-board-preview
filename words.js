// The app's name and its word for a bead, each in one place, so either can change in one line.
// (The name is still to be cleared for use; the database, caches and file names never use it.)
export const APP_TITLE = 'Gemlet';
// true: the app says "gem" and uses the name above. false: the earlier wording ("bead",
// "Bead Board"). The earlier wording stays available as a switch (set before the app loads), so
// the long-standing test suites keep checking the exact sentences they were written against.
export const GEM_WORDING = !(typeof globalThis !== 'undefined' && globalThis.__beadWords === true);

// The same switch keeps the earlier screens (Focus, Board, Review) for those suites. People using
// the app always get the current ones: Tasks, Habits, Progress.
export const CLASSIC = !GEM_WORDING;

const ONE = GEM_WORDING ? 'gem' : 'bead';
const MANY = GEM_WORDING ? 'gems' : 'beads';
const cap = s => s[0].toUpperCase() + s.slice(1);
export const W = { bead: ONE, beads: MANY, Bead: cap(ONE), Beads: cap(MANY) };
/** "1 gem", "3 gems". */
export const beadCount = n => `${n} ${n === 1 ? ONE : MANY}`;

const swap = s => (GEM_WORDING
  ? s.replace(/\bBead Board\b/g, APP_TITLE).replace(/\bbead(s?)\b/g, 'gem$1').replace(/\bBead(s?)\b/g, 'Gem$1')
  : s);
/**
 * Puts a sentence into the current wording. Use it as a function on plain text, gw('Bead jar'),
 * or as a template tag, gw`${name}: 3 beads`. As a tag it changes only the fixed text and never
 * a value put into it, so a row or to-do name is shown exactly as it was typed.
 */
export function gw(strings, ...values) {
  if (typeof strings === 'string') return swap(strings);
  let out = '';
  strings.forEach((s, i) => { out += swap(s) + (i < values.length ? String(values[i]) : ''); });
  return out;
}

const habit = s => (GEM_WORDING
  ? s.replace(/\brow(s?)\b/g, 'habit$1').replace(/\bRow(s?)\b/g, 'Habit$1')
  : s);
/**
 * Says "habit" where the earlier wording said "row". Used like gw. As a template tag, a count
 * of rows ("${n} rows") reads "habits and tasks", because a board's rows are both.
 */
export function hw(strings, ...values) {
  if (typeof strings === 'string') return habit(strings);
  let out = '';
  strings.forEach((s, i) => {
    const t = GEM_WORDING && i > 0 ? s.replace(/^ rows\b/, ' habits and tasks') : s;
    out += habit(t) + (i < values.length ? String(values[i]) : '');
  });
  return out;
}
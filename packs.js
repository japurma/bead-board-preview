// Bead Board starter packs (pure data and helpers). A pack is only a list of suggestions:
// ordinary rows, routines over those rows, and repeating to-dos. Nothing here is stored;
// what the user ticks is saved as the same rows, routines and to-dos they could make by hand,
// and everything stays editable afterwards. Targets are modest starting points, not advice.
import { normalizeRule, goalOf, unitWord, PERIODS, validateRule, validateRowMeta, MAX_TODO_TITLE, undoneIds } from './model.js';
import { validateRepeat, repeatText } from './todos.js';

const rule = (beads, perBead, unit, period = 'day', counting = 'any') => ({ beads, perBead, unit, period, counting });
const days = (n, period = 'week') => rule(n, 1, 'days', period, 'distinct-day');
const row = (name, category, r, extra = {}) => ({ kind: 'row', name, category, subgroup: null, rule: r, on: true, ...extra });
const workout = (name, subgroup, levels) => ({ kind: 'row', name, category: 'Workouts', subgroup, levels, on: true });
const todo = (name, every, unit, extra = {}) => ({ kind: 'todo', name, repeat: { every, unit }, on: true, ...extra });
const routine = (name, rowNames, extra = {}) => ({ kind: 'routine', name, rowNames, on: true, ...extra });

export const LEVELS = [['starting', 'Just starting'], ['some', 'Some experience'], ['strong', 'Strong']];
export const DEFAULT_LEVEL = 'starting';

export const PACKS = [
  { key: 'stronger', name: 'Get stronger', about: 'Five basic moves, a little each day. Pick a level; change any number later.', levels: true, items: [
    workout('Push-ups', 'Upper body', { starting: rule(2, 5, 'reps'), some: rule(5, 5, 'reps'), strong: rule(10, 5, 'reps') }),
    workout('Pull-ups', 'Upper body', { starting: rule(3, 1, 'reps'), some: rule(5, 2, 'reps'), strong: rule(5, 4, 'reps') }),
    workout('Squats', 'Lower body', { starting: rule(2, 10, 'reps'), some: rule(4, 10, 'reps'), strong: rule(6, 10, 'reps') }),
    workout('Plank (30-second hold)', 'Core', { starting: rule(1, 1, 'times'), some: rule(3, 1, 'times'), strong: rule(5, 1, 'times') }),
    workout('Lunges', 'Lower body', { starting: rule(2, 5, 'reps-per-side'), some: rule(3, 8, 'reps-per-side'), strong: rule(4, 10, 'reps-per-side') }),
    routine('Strength', ['Squats', 'Push-ups', 'Lunges', 'Pull-ups', 'Plank (30-second hold)']),
  ] },
  { key: 'skincare', name: 'Skincare', about: 'A morning and an evening routine, plus one weekly extra.', items: [
    row('Cleanse (morning)', 'Habits', rule(1, 1, 'times')),
    row('Moisturize (morning)', 'Habits', rule(1, 1, 'times')),
    row('Sunscreen', 'Habits', rule(1, 1, 'times')),
    row('Cleanse (evening)', 'Habits', rule(1, 1, 'times')),
    row('Treat (evening)', 'Habits', rule(1, 1, 'times')),
    row('Moisturize (evening)', 'Habits', rule(1, 1, 'times')),
    row('Mask or exfoliate', 'Habits', rule(1, 1, 'times', 'week')),
    routine('Morning skincare', ['Cleanse (morning)', 'Moisturize (morning)', 'Sunscreen']),
    routine('Evening skincare', ['Cleanse (evening)', 'Treat (evening)', 'Moisturize (evening)']),
  ] },
  { key: 'home', name: 'Home maintenance', about: 'The jobs that are easy to forget. The yearly ones come back after you do them.', items: [
    row('Replace air filter', 'Household', rule(1, 1, 'times', 'quarter'), { line: 'Once each quarter (every 3 months)' }),
    row('Test smoke alarms', 'Household', rule(1, 1, 'times', 'month'), { line: 'Once each month' }),
    todo('HVAC service', 52, 'weeks', { askDate: true }),
    todo('Clean dryer vent', 52, 'weeks', { askDate: true }),
    todo('Clean gutters', 26, 'weeks', { askDate: true, on: false }),
    todo('Flush water heater', 52, 'weeks', { askDate: true, on: false }),
  ] },
  { key: 'household', name: 'Weekly household', about: 'The weekly round. Untick what someone else does.', items: [
    row('Change bed sheets', 'Household', rule(1, 1, 'times', 'week')),
    row('Laundry', 'Household', rule(3, 1, 'times', 'week')),
    row('Clean bathrooms', 'Household', rule(1, 1, 'times', 'week')),
    row('Vacuum', 'Household', rule(1, 1, 'times', 'week')),
    row('Trash and recycling', 'Household', rule(1, 1, 'times', 'week')),
    row('Water houseplants', 'Household', rule(1, 1, 'times', 'week')),
  ] },
  { key: 'health', name: 'Health basics', about: 'Small daily basics. Change any number to suit you.', items: [
    row('Water (glasses)', 'Habits', rule(8, 1, 'times')),
    row('Vitamins or medication', 'Habits', rule(1, 1, 'times')),
    row('In bed on time', 'Habits', rule(1, 1, 'times')),
    row('Daily walk', 'Habits', rule(1, 1, 'times')),
  ] },
  { key: 'movement', name: 'Movement', about: 'Gentle movement through the week.', items: [
    row('Stretching', 'Habits', rule(1, 5, 'minutes')),
    row('Yoga or Pilates', 'Habits', days(2)),
    row('Walking', 'Habits', days(3)),
  ] },
  { key: 'mind', name: 'Mind and downtime', about: 'Time for yourself and for people you like.', items: [
    row('Reading', 'Habits', rule(1, 10, 'minutes')),
    row('Journaling', 'Habits', days(3)),
    row('Time outside', 'Habits', days(3)),
    row('Call a friend or family member', 'Habits', rule(1, 1, 'times', 'week')),
  ] },
  { key: 'appointments', name: 'Repeating appointments', about: 'Each comes back after you mark it done. Add the next date if you know it.', items: [
    todo('Haircut', 6, 'weeks', { askDate: true }),
    todo('Dentist', 26, 'weeks', { askDate: true }),
    todo('Annual checkup', 52, 'weeks', { askDate: true, on: false }),
    todo('Eye exam', 52, 'weeks', { askDate: true, on: false }),
    todo('Oil change', 26, 'weeks', { askDate: true, on: false }),
  ] },
];

/** The rule an item uses at a level (items without levels ignore it). */
export function itemRule(item, level = DEFAULT_LEVEL) {
  if (item.kind !== 'row') return null;
  return normalizeRule(item.levels ? (item.levels[level] || item.levels[DEFAULT_LEVEL]) : item.rule);
}

/** "50 reps each day", "3 separate days each week", "Once each month", "To-do · again 6 weeks after it’s done". */
export function itemLine(item, level = DEFAULT_LEVEL, rowCount = 0) {
  if (item.kind === 'routine') return `Routine · ${rowCount || item.rowNames.length} steps in order`;
  if (item.kind === 'todo') return `To-do · ${repeatText(item.repeat).replace(/^A/, 'a')}`;
  if (item.line) return item.line;
  const r = itemRule(item, level);
  const goal = goalOf(r);
  const amount = r.counting === 'distinct-day' ? `${goal} separate ${unitWord('days', goal)}` : `${goal} ${unitWord(r.unit, goal)}`;
  return `${amount} ${PERIODS[r.period].every}`;
}

/** Problems in the pack data itself; empty when every pack is sound. Used by the tests. */
export function checkPacks(packs = PACKS) {
  const problems = [];
  const keys = new Set();
  for (const p of packs) {
    if (!p.key || keys.has(p.key)) problems.push(`pack key ${p.key}`);
    keys.add(p.key);
    const names = new Set();
    const rowNames = new Set(p.items.filter(i => i.kind === 'row').map(i => i.name));
    for (const it of p.items) {
      const where = `${p.name} › ${it.name}`;
      if (names.has(it.kind + ':' + it.name.toLowerCase())) problems.push(`${where}: repeated`);
      names.add(it.kind + ':' + it.name.toLowerCase());
      if (it.kind === 'row') {
        for (const lv of it.levels ? LEVELS.map(l => l[0]) : [DEFAULT_LEVEL]) {
          if (it.levels && !it.levels[lv]) problems.push(`${where}: no ${lv} level`);
          for (const x of validateRule(itemRule(it, lv))) problems.push(`${where} (${lv}): ${x}`);
        }
        for (const x of validateRowMeta(it)) problems.push(`${where}: ${x}`);
      } else if (it.kind === 'todo') {
        if (!it.name.trim() || it.name.length > MAX_TODO_TITLE) problems.push(`${where}: title`);
        if (!it.repeat || validateRepeat(it.repeat).length) problems.push(`${where}: repeat`);
      } else if (it.kind === 'routine') {
        if (!it.name.trim() || it.name.length > 40) problems.push(`${where}: routine name`);
        if (!it.rowNames.length || it.rowNames.some(n => !rowNames.has(n))) problems.push(`${where}: routine rows`);
      } else problems.push(`${where}: kind`);
    }
  }
  return problems;
}

const key = name => String(name).trim().toLowerCase();

/**
 * What is already on a board, by lower-cased name: active rows, open to-dos, and routines.
 * A finished or removed to-do does not count, so its pack item can be added again.
 */
export function onBoard(rows, events, routines) {
  const undone = undoneIds(events);
  const logged = new Set(events.filter(e => e.type === 'log' && !undone.has(e.id)).map(e => e.rowId));
  return {
    rows: new Map(rows.filter(r => !r.archived && !r.todo).map(r => [key(r.name), r.id])),
    todos: new Set(rows.filter(r => !r.archived && r.todo && !logged.has(r.id)).map(r => key(r.name))),
    routines: new Set((Array.isArray(routines) ? routines : []).map(r => key(r.name))),
  };
}
export const isOnBoard = (item, have) =>
  (item.kind === 'row' ? have.rows.has(key(item.name)) : item.kind === 'todo' ? have.todos.has(key(item.name)) : have.routines.has(key(item.name)));

/**
 * Turns the ticked items of a pack into what the store saves: {rows, todos, routines}.
 * `ticked` is a set of item names per kind ("row:Push-ups"); `dates` maps a to-do name to a
 * chosen date. Items already on the board are left out here; the store checks again as it saves.
 */
export function packSelection(pack, level, ticked, dates, have) {
  const want = it => ticked.has(`${it.kind}:${it.name}`) && !isOnBoard(it, have);
  return {
    rows: pack.items.filter(it => it.kind === 'row' && want(it)).map(it => ({ name: it.name, category: it.category, subgroup: it.subgroup || null, rule: itemRule(it, level) })),
    todos: pack.items.filter(it => it.kind === 'todo' && want(it)).map(it => ({ name: it.name, repeat: { ...it.repeat }, due: dates && dates[it.name] ? { date: dates[it.name], time: null } : null })),
    routines: pack.items.filter(it => it.kind === 'routine' && want(it)).map(it => ({ name: it.name, rowNames: [...it.rowNames] })),
  };
}

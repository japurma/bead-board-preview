// Bead Board starter packs (pure data and helpers). A pack is only a list of suggestions:
// ordinary rows, routines over those rows, and repeating to-dos. Nothing here is stored;
// what the user ticks is saved as the same rows, routines and to-dos they could make by hand,
// and everything stays editable afterwards. Targets are modest starting points, not advice.
import { normalizeRule, goalOf, unitWord, PERIODS, validateRule, validateRowMeta, MAX_TODO_TITLE, undoneIds, checklistRule, isChecklist } from './model.js';
import { hw, CLASSIC } from './words.js';
/** "Oil change" → "Book oil change": the to-do for a visit whose date isn't known yet. */
export const bookName = name => `Book ${name.charAt(0).toLowerCase()}${name.slice(1)}`;
import { validateRepeat, repeatText } from './todos.js';

const rule = (beads, perBead, unit, period = 'day', counting = 'any') => ({ beads, perBead, unit, period, counting });
const days = (n, period = 'week') => rule(n, 1, 'days', period, 'distinct-day');
const row = (name, category, r, extra = {}) => ({ kind: 'row', name, category, subgroup: null, rule: r, on: true, ...extra });
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
/** A checklist row: one bead per named item, with fixed item IDs made from the names. */
const checklist = (name, category, names, period = 'day', extra = {}) =>
  row(name, category, checklistRule(names.map(n => ({ id: slug(n), name: n })), period), extra);
const workout = (name, subgroup, levels) => ({ kind: 'row', name, category: 'Workouts', subgroup, levels, on: true });
const todo = (name, every, unit, extra = {}) => ({ kind: 'todo', name, repeat: { every, unit }, on: true, ...extra });
const routine = (name, rowNames, extra = {}) => ({ kind: 'routine', name, rowNames, on: true, ...extra });

const MONTHLY = 'Once each month';
const QUARTERLY = 'Once each quarter (every 3 months)';
// How many weeks read as in everyday words, for the line under a repeating to-do.
const ABOUT = { 8: 'about 2 months', 13: 'about 3 months', 26: 'about 6 months', 52: 'about a year' };

export const LEVELS = [['starting', 'Just starting'], ['some', 'Some experience'], ['strong', 'Strong']];
export const DEFAULT_LEVEL = 'starting';

export const PACKS = [
  { key: 'stronger', name: 'Get stronger', about: 'Five basic moves, a little each day. Pick a level; change any number later.', levels: true, items: [
    // `build` lists the targets a build-up plan can grow the goal to (offered, never ticked for you).
    { ...workout('Push-ups', 'Upper body', { starting: rule(2, 5, 'reps'), some: rule(5, 5, 'reps'), strong: rule(10, 5, 'reps') }), build: [{ target: 50 }, { target: 100 }] },
    { ...workout('Pull-ups', 'Upper body', { starting: rule(3, 1, 'reps'), some: rule(5, 2, 'reps'), strong: rule(5, 4, 'reps') }), build: [{ target: 10 }, { target: 20 }] },
    { ...workout('Squats', 'Lower body', { starting: rule(2, 10, 'reps'), some: rule(4, 10, 'reps'), strong: rule(6, 10, 'reps') }), build: [{ target: 100 }] },
    { ...workout('Plank (30-second hold)', 'Core', { starting: rule(1, 1, 'times'), some: rule(3, 1, 'times'), strong: rule(5, 1, 'times') }), build: [{ target: 4, label: '2 minutes a day (4 holds)' }, { target: 6, label: '3 minutes a day (6 holds)' }] },
    workout('Lunges', 'Lower body', { starting: rule(2, 5, 'reps-per-side'), some: rule(3, 8, 'reps-per-side'), strong: rule(4, 10, 'reps-per-side') }),
    routine('Strength', ['Squats', 'Push-ups', 'Lunges', 'Pull-ups', 'Plank (30-second hold)']),
  ] },
  // Each routine is one checklist row. `instead` names the separate rows an earlier version of
  // this pack added: someone who has those is not pushed to add the same thing twice.
  { key: 'skincare', name: 'Skincare', about: 'A morning and an evening checklist, plus one weekly extra.', items: [
    checklist('Morning skincare', 'Habits', ['Cleanse', 'Moisturize', 'Sunscreen'], 'day', { when: 'morning', instead: ['Cleanse (morning)', 'Moisturize (morning)', 'Sunscreen'] }),
    checklist('Evening skincare', 'Habits', ['Cleanse', 'Treat', 'Moisturize'], 'day', { when: 'evening', instead: ['Cleanse (evening)', 'Treat (evening)', 'Moisturize (evening)'] }),
    row('Mask or exfoliate', 'Habits', rule(1, 1, 'times', 'week')),
  ] },
  // Home care comes in two packs. `aka` lists other names the same job has gone by (an
  // earlier single "Home maintenance" pack used "Test smoke alarms"), so a row someone
  // already has is recognised as "Already on your board" in both packs.
  { key: 'home-house', name: 'Home care: house', about: 'The jobs a house needs that are easy to forget. The yearly ones come back after you do them.', items: [
    row('Replace air filter', 'Household', rule(1, 1, 'times', 'quarter'), { line: QUARTERLY }),
    row('Test smoke and CO alarms', 'Household', rule(1, 1, 'times', 'month'), { line: MONTHLY, aka: ['Test smoke alarms'] }),
    todo('HVAC service', 1, 'years', { askDate: true }),
    todo('Clean dryer vent', 1, 'years', { askDate: true }),
    todo('Clean gutters', 6, 'months', { askDate: true, on: false }),
    todo('Flush water heater', 1, 'years', { askDate: true, on: false }),
    todo('Check roof and outside walls', 1, 'years', { askDate: true, on: false }),
    todo('Sweep chimney', 1, 'years', { askDate: true, on: false }),
  ] },
  { key: 'home-apartment', name: 'Home care: apartment', about: 'The few jobs a rented place still needs. Untick what your landlord takes care of.', items: [
    row('Test smoke and CO alarms', 'Household', rule(1, 1, 'times', 'month'), { line: MONTHLY, aka: ['Test smoke alarms'] }),
    row('Clean range-hood filter', 'Household', rule(1, 1, 'times', 'quarter'), { line: QUARTERLY }),
    todo('Deep clean', 6, 'months', { askDate: true }),
    row('Clean AC or window-unit filter', 'Household', rule(1, 1, 'times', 'month'), { line: MONTHLY, on: false }),
    row('Replace air filter', 'Household', rule(1, 1, 'times', 'quarter'), { line: QUARTERLY, on: false }),
    todo('Clean dryer vent', 1, 'years', { askDate: true, on: false }),
    todo('Check renter’s insurance', 1, 'years', { askDate: true, on: false }),
  ] },
  { key: 'filters', name: 'Filters and appliances', about: 'Filters and cleaning cycles. Typical timings. Check your manual and change any of them.', items: [
    row('Clean dishwasher filter', 'Household', rule(1, 1, 'times', 'month'), { line: MONTHLY }),
    row('Run washing-machine clean cycle', 'Household', rule(1, 1, 'times', 'month'), { line: MONTHLY }),
    row('Clean range-hood filter', 'Household', rule(1, 1, 'times', 'quarter'), { line: QUARTERLY }),
    todo('Replace fridge water filter', 6, 'months', { askDate: true }),
    todo('Replace fridge air filter', 6, 'months', { askDate: true, on: false }),
    todo('Clean vacuum filter', 3, 'months', { askDate: true, on: false }),
    todo('Replace water-pitcher filter', 2, 'months', { askDate: true, on: false }),
  ] },
  { key: 'household', name: 'Weekly household', about: 'The weekly round. Untick what someone else does.', items: [
    // Pre-wife audit: three ticked to start with, so a new board isn't six chores at once.
    row('Change bed sheets', 'Household', rule(1, 1, 'times', 'week'), { on: false }),
    row('Laundry', 'Household', rule(3, 1, 'times', 'week'), { on: false }),
    row('Clean bathrooms', 'Household', rule(1, 1, 'times', 'week')),
    row('Vacuum', 'Household', rule(1, 1, 'times', 'week'), { on: false }),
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
    checklist('Stretching', 'Habits', ['Touch toes', 'Forward bend', 'Frog', 'Downward dog', 'Butterfly', 'Side bend', 'Shoulder rolls', 'Neck rolls', 'Quad stretch', 'Calf stretch']),
    row('Yoga or Pilates', 'Habits', days(2)),
    // A gentle start (pretend month): two walks a week; any number can be raised later.
    row('Walking', 'Habits', days(2)),
  ] },
  { key: 'mind', name: 'Mind and downtime', about: 'Time for yourself and for people you like.', items: [
    row('Reading', 'Habits', rule(1, 10, 'minutes')),
    row('Journaling', 'Habits', days(3)),
    row('Time outside', 'Habits', days(3)),
    row('Call a friend or family member', 'Habits', rule(1, 1, 'times', 'week')),
  ] },
  { key: 'checkups', name: 'Health checkups', about: 'Each comes back after you mark it done. Common timings, not medical advice. Ask your doctor what’s right for you.', items: [
    todo('Dentist', 6, 'months', { askDate: true, needDate: true }),
    todo('Annual checkup', 1, 'years', { askDate: true, needDate: true }),
    todo('Skin check', 1, 'years', { askDate: true, needDate: true, on: false }),
    todo('Eye exam', 1, 'years', { askDate: true, needDate: true, on: false }),
  ] },
  { key: 'appointments', name: 'Repeating appointments', about: 'Each comes back after you mark it done. Add the next date if you know it.', items: [
    todo('Haircut', 6, 'weeks', { askDate: true, needDate: true }),
    todo('Oil change', 6, 'months', { askDate: true, needDate: true }),
    todo('Vehicle registration or inspection', 1, 'years', { askDate: true, needDate: true, on: false }),
    todo('Vet visit', 1, 'years', { askDate: true, needDate: true, on: false }),
  ] },
];

/** The build-up targets an item offers at a level: only those above its starting goal. Each has a plain label. */
export function buildChoices(item, level = DEFAULT_LEVEL) {
  if (item.kind !== 'row' || !Array.isArray(item.build)) return [];
  const r = itemRule(item, level);
  return item.build.filter(b => b.target > goalOf(r)).map(b => ({ target: b.target, label: b.label || `${b.target} ${unitWord(r.unit, b.target)} a day` }));
}

/** The rule an item uses at a level (items without levels ignore it). */
export function itemRule(item, level = DEFAULT_LEVEL) {
  if (item.kind !== 'row') return null;
  return normalizeRule(item.levels ? (item.levels[level] || item.levels[DEFAULT_LEVEL]) : item.rule);
}

/** "50 reps each day", "3 separate days each week", "Once each month", "To-do · again 6 weeks after it’s done". */
export function itemLine(item, level = DEFAULT_LEVEL, rowCount = 0) {
  if (item.kind === 'routine') return `Routine · ${rowCount || item.rowNames.length} steps in order`;
  if (item.kind === 'todo') {
    const about = item.repeat.unit === 'weeks' && ABOUT[item.repeat.every] ? ` (${ABOUT[item.repeat.every]})` : '';
    return `To-do · ${repeatText(item.repeat).replace(/^A/, 'a').replace(' after', `${about} after`)}`;
  }
  if (item.line) return item.line;
  const r = itemRule(item, level);
  const goal = goalOf(r);
  if (isChecklist(r)) return `Checklist ${PERIODS[r.period].every}: ${r.items.map(i => i.name).join(', ')}`;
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
      if (it.aka !== undefined && !(Array.isArray(it.aka) && it.aka.length && it.aka.every(n => typeof n === 'string' && n.trim()))) problems.push(`${where}: aka`);
      if (names.has(it.kind + ':' + it.name.toLowerCase())) problems.push(`${where}: repeated`);
      names.add(it.kind + ':' + it.name.toLowerCase());
      if (it.kind === 'row') {
        for (const lv of it.levels ? LEVELS.map(l => l[0]) : [DEFAULT_LEVEL]) {
          if (it.levels && !it.levels[lv]) problems.push(`${where}: no ${lv} level`);
          for (const x of validateRule(itemRule(it, lv))) problems.push(`${where} (${lv}): ${x}`);
        }
        for (const x of validateRowMeta(it)) problems.push(`${where}: ${x}`);
        if (it.instead !== undefined && !(Array.isArray(it.instead) && it.instead.length && it.instead.every(n => typeof n === 'string' && n))) problems.push(`${where}: instead`);
        if (it.build !== undefined && !(Array.isArray(it.build) && it.build.length && it.build.every(b => Number.isInteger(b.target) && b.target > goalOf(itemRule(it, DEFAULT_LEVEL)) && b.target <= 100000))) problems.push(`${where}: build targets`);
      } else if (it.kind === 'todo') {
        if (!it.name.trim() || it.name.length > MAX_TODO_TITLE) problems.push(`${where}: title`);
        if (!it.repeat || validateRepeat(it.repeat).length) problems.push(`${where}: repeat`);
      } else if (it.kind === 'routine') {
        if (!it.name.trim() || it.name.length > 40) problems.push(`${where}: routine name`);
        if (!it.rowNames.length || it.rowNames.some(n => !rowNames.has(n))) problems.push(hw`${where}: routine rows`);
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
export const isOnBoard = (item, have) => [item.name, ...(Array.isArray(item.aka) ? item.aka : [])].some(n =>
  (item.kind === 'row' ? have.rows.has(key(n)) : item.kind === 'todo' ? have.todos.has(key(n)) : have.routines.has(key(n))));
/**
 * True when the board already has this item in an earlier form: the separate rows a previous
 * version of the pack added (`instead`). The item is then offered unticked, with a note, so
 * nobody ends up with the same thing twice without choosing to.
 */
export const hasSeparate = (item, have) => Array.isArray(item.instead) && item.instead.some(n => have.rows.has(key(n)));

/** What to say after a pack added routines while the Routines feature is switched off. */
export function routinesOffNote(count) {
  if (!count) return '';
  return ` Routines are switched off in Settings, so the new ${count === 1 ? 'routine stays' : 'routines stay'} hidden until you switch them on.`;
}

/**
 * Turns the ticked items of a pack into what the store saves: {rows, todos, routines}.
 * `ticked` is a set of item names per kind ("row:Push-ups"); `dates` maps a to-do name to a
 * chosen date. Items already on the board are left out here; the store checks again as it saves.
 */
export function packSelection(pack, level, ticked, dates, have, builds = {}) {
  const want = it => ticked.has(`${it.kind}:${it.name}`) && !isOnBoard(it, have);
  // A build-up target is added only when it is one the item offers at this level.
  const plan = it => (buildChoices(it, level).some(b => b.target === builds[it.name]) ? { plan: builds[it.name] } : {});
  return {
    rows: pack.items.filter(it => it.kind === 'row' && want(it)).map(it => ({ name: it.name, category: it.category, subgroup: it.subgroup || null, rule: itemRule(it, level), ...(it.when ? { when: it.when } : {}), ...plan(it) })),
    // A visit (dentist, haircut) is added once its next date is picked: without one it would sit in
    // today's list and look due now. Home jobs may stay undated.
    // Codex demo 3 (m4.11): a visit ticked without a date is added as a one-off "Book …" task with no date
    // (under Anytime); once it is booked, its date goes on that task.
    todos: pack.items.filter(it => it.kind === 'todo' && want(it) && (!it.needDate || (dates && dates[it.name]) || !CLASSIC)).map(it => (it.needDate && !(dates && dates[it.name])
      ? { name: bookName(it.name), due: null }
      : { name: it.name, repeat: { ...it.repeat }, due: dates && dates[it.name] ? { date: dates[it.name], time: null } : null })),
    routines: pack.items.filter(it => it.kind === 'routine' && want(it)).map(it => ({ name: it.name, rowNames: [...it.rowNames] })),
  };
}

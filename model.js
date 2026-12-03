// Bead Board M2: pure logic (no DOM, no storage). Shared by the app, the store and the unit tests.
import { periodAt, localDate, addDays, daysLeftIn, startOfDate, dateLabel, windowDates, isDateKey, isClockTime, zonedTime } from './calendar.js';
import { gw, hw } from './words.js';

export const UNITS = {
  'reps': { label: 'reps', one: 'rep', many: 'reps' },
  'reps-per-side': { label: 'reps per side', one: 'rep per side', many: 'reps per side' },
  'times': { label: 'times', one: 'time', many: 'times' },
  'minutes': { label: 'minutes', one: 'minute', many: 'minutes' },
  'days': { label: 'days', one: 'day', many: 'days' },
};
// Units offered for "any time" rows; "days" belongs to separate-day rows only.
export const AMOUNT_UNITS = ['reps', 'reps-per-side', 'times', 'minutes'];

export const PERIODS = {
  once: { label: 'One-time', every: '', word: '' },
  day: { label: 'Every day', every: 'each day', word: 'day' },
  week: { label: 'Every week', every: 'each week', word: 'week' },
  month: { label: 'Every month', every: 'each month', word: 'month' },
  quarter: { label: 'Every quarter', every: 'each quarter', word: 'quarter' },
};
export const COUNTING = {
  any: 'Any time',
  'distinct-day': 'Once a day',
};
// Most separate days a complete period can hold (shortest month and quarter).
export const MAX_DAYS = { day: 1, week: 7, month: 28, quarter: 90 };

export const CATEGORIES = ['Workouts', 'Habits', 'Household'];
export const WORKOUT_GROUPS = ['Upper body', 'Lower body', 'Core', 'Full body'];
export const MAX_BEADS = 10;
export const MAX_PER_BEAD = 1000;
export const MAX_GOAL = 100000;

const isPosInt = n => Number.isInteger(n) && n > 0;

export function goalOf(rule) { return Number.isInteger(rule.goal) && rule.goal > 0 ? rule.goal : rule.beads * rule.perBead; }
/**
 * What one gem of a rule is worth. Usually the amount per tap. With an exact goal (a build-up
 * plan's 32) the gems share the goal evenly, so a full track always means the goal is reached,
 * and a bigger goal never earns fewer gems than a smaller one.
 */
export function gemWorth(rule) { return goalOf(rule) / rule.beads; }

export function unitWord(unit, n) {
  const u = UNITS[unit];
  return n === 1 ? u.one : u.many;
}

// ---------- checklist rows ----------
// A checklist row is a row whose beads each have a name: `rule.items = [{id, name}, …]`,
// one bead per item (perBead 1, unit 'times', counting 'any'). A log on such a row carries
// `item: <id>` and each item can be logged once per period. Item IDs are stable, so renaming
// or reordering an item never changes what an earlier log means.
export const MAX_ITEM_NAME = 40;
export const isChecklist = rule => !!rule && Array.isArray(rule.items);
const cleanItems = items => items.map(i => ({ id: i && i.id, name: i && i.name }));

/** Fills in schedule fields for rules saved before M2 (one-time, any time). Keeps a checklist's items. */
export function normalizeRule(rule) {
  const out = { beads: rule.beads, perBead: rule.perBead, unit: rule.unit, period: rule.period || 'once', counting: rule.counting || 'any' };
  // An exact goal that is not a whole number of taps (a build-up plan's 32 at 5 per tap): the last tap logs what is left.
  if (rule.goal !== undefined) out.goal = rule.goal;
  if (Array.isArray(rule.items)) out.items = cleanItems(rule.items);
  return out;
}

/** Problems with a checklist's item list; empty when it is fine. */
export function validateItems(rule) {
  const items = rule.items;
  const problems = [];
  if (!Array.isArray(items) || !items.length) return ['Add at least one item.'];
  if (items.length > MAX_BEADS) problems.push(`A checklist holds up to ${MAX_BEADS} items.`);
  const ids = new Set(), names = new Set();
  for (const it of items) {
    const name = it && typeof it.name === 'string' ? it.name.trim() : '';
    if (!it || typeof it.id !== 'string' || !it.id || ids.has(it.id)) problems.push('An item has no ID of its own.');
    else ids.add(it.id);
    if (!name || it.name !== name) problems.push('Give every item a name.');
    else if (name.length > MAX_ITEM_NAME) problems.push(`Keep each item to ${MAX_ITEM_NAME} characters or fewer.`);
    else if (names.has(name.toLowerCase())) problems.push(`“${name}” is listed twice.`);
    names.add(name.toLowerCase());
  }
  if (rule.beads !== items.length || rule.perBead !== 1 || rule.unit !== 'times' || rule.counting !== 'any') problems.push(gw('A checklist counts one bead per item.'));
  return [...new Set(problems)];
}

/** A checklist rule from an ordered item list and a period. */
export function checklistRule(items, period) {
  return { beads: items.length, perBead: 1, unit: 'times', period, counting: 'any', items: cleanItems(items) };
}

/**
 * Bead fills for a checklist: each done item's own bead, plus one open bead (from the end)
 * for every tick that has no item name, so the number of filled beads equals the total.
 */
export function checklistFills(items, unnamed = 0) {
  const fills = items.map(i => (i.done ? 1 : 0));
  for (let i = fills.length - 1, u = unnamed; i >= 0 && u > 0; i--) if (!fills[i]) { fills[i] = 1; u--; }
  return fills;
}

/** Each item of a checklist with whether it is done in these (live, same-period) logs. */
export function itemStates(rule, logs) {
  if (!isChecklist(rule)) return null;
  const done = new Set(logs.map(e => e.item));
  return rule.items.map(it => ({ id: it.id, name: it.name, done: done.has(it.id) }));
}

/** Returns a list of problems with a row's rule; empty when valid. */
export function validateRule(rule) {
  const problems = [];
  if (!rule || typeof rule !== 'object') return ['Missing rule'];
  if (!isPosInt(rule.beads) || rule.beads > MAX_BEADS) problems.push(gw`Beads must be a whole number from 1 to ${MAX_BEADS}.`);
  if (!PERIODS[rule.period]) problems.push('Choose how often it repeats.');
  if (!COUNTING[rule.counting]) problems.push('Choose how it counts.');
  if (rule.items !== undefined) problems.push(...validateItems(rule));
  if (rule.counting === 'distinct-day') {
    if (rule.unit !== 'days' || rule.perBead !== 1) problems.push(hw(gw('A separate-days row counts one day per bead.')));
    const max = MAX_DAYS[rule.period];
    if (max && isPosInt(rule.beads) && rule.beads > max) {
      problems.push(rule.period === 'day'
        ? hw(gw('A daily row can count only 1 separate day. Use 1 bead, or choose “Any time”.'))
        : gw`A ${PERIODS[rule.period].word} has at most ${max} separate days. Use ${max} beads or fewer.`);
    }
  } else {
    if (!isPosInt(rule.perBead) || rule.perBead > MAX_PER_BEAD) problems.push(gw`Amount per bead must be a whole number from 1 to ${MAX_PER_BEAD}.`);
    if (!AMOUNT_UNITS.includes(rule.unit)) problems.push('Choose a unit.');
  }
  // An exact goal fits its last gem: more than one gem fewer would hold, and no more than all of them hold.
  if (rule.goal !== undefined) {
    if (rule.counting === 'distinct-day' || rule.items !== undefined) problems.push('Only a habit counted in amounts can have an exact goal.');
    else if (!isPosInt(rule.goal) || rule.goal > MAX_GOAL) problems.push('The goal must be a whole number above zero.');
  }
  return problems;
}

// R2e: an optional time of day on a row or routine (absent = any time), and an optional
// group name of the user's own (absent = the row's category). Older builds ignore both.
export const TIMES_OF_DAY = { morning: 'Morning', evening: 'Evening' };
export const MAX_GROUP = 30;
/** The evening group waits until this hour (board time); before it, evening items sit apart. */
export const EVENING_FROM = 12;
/** From this hour (board time) the evening group is listed first and the morning group last. */
export const EVENING_FIRST_FROM = 17;
/** A group name as stored: outer spaces trimmed, inner runs of spaces made one. '' = none. */
export const cleanGroup = s => (typeof s === 'string' ? s.trim().replace(/\s+/g, ' ') : '');
/** Names that differ only by case or spaces are the same group. */
export const groupKey = s => cleanGroup(s).toLowerCase();
/** The custom group a row is shown under, or null (its category). A name equal to a category is that category. */
export function customGroup(row) {
  const g = cleanGroup(row && row.group);
  return g && !CATEGORIES.some(c => c.toLowerCase() === g.toLowerCase()) ? g : null;
}
/** Name, category, workout group, own group and time of day, as stored (empty optional fields left out). */
export function rowMeta({ name, category, subgroup, group, when }) {
  const meta = { name: (name || '').trim(), category, subgroup: category === 'Workouts' ? (subgroup || null) : null };
  const g = cleanGroup(group);
  if (g) meta.group = g;
  if (when) meta.when = when;
  return meta;
}

/** Validates name and grouping; returns problems. */
export function validateRowMeta(meta) {
  const problems = [];
  const name = (meta.name || '').trim();
  if (!name) problems.push(hw('Give the row a name.'));
  if (name.length > 60) problems.push('Keep the name to 60 characters or fewer.');
  if (!CATEGORIES.includes(meta.category)) problems.push('Choose a category.');
  if (meta.category === 'Workouts' && meta.subgroup && !WORKOUT_GROUPS.includes(meta.subgroup)) problems.push('Choose a workout group.');
  if (meta.group !== undefined && (typeof meta.group !== 'string' || !cleanGroup(meta.group) || cleanGroup(meta.group).length > MAX_GROUP)) problems.push(`Keep the group name to ${MAX_GROUP} characters or fewer.`);
  if (meta.when !== undefined && !Object.keys(TIMES_OF_DAY).includes(meta.when)) problems.push('Choose Morning, Evening or Any time.');
  return problems;
}

/**
 * Ready-now list split by time of day (pure): morning, any time, then evening. Before
 * EVENING_FROM, evening items wait apart in `later`. A routine or row with no time is "any".
 */
export function splitByTime(list, hour, whenOf = s => s.row.when) {
  const out = { morning: [], any: [], evening: [], later: [] };
  for (const s of list) {
    const w = whenOf(s);
    if (w === 'morning') out.morning.push(s);
    else if (w === 'evening') (hour < EVENING_FROM ? out.later : out.evening).push(s);
    else out.any.push(s);
  }
  return out;
}

export function sameRule(a, b) {
  const x = normalizeRule(a), y = normalizeRule(b);
  return x.beads === y.beads && x.perBead === y.perBead && x.unit === y.unit && x.period === y.period && x.counting === y.counting && (x.goal || null) === (y.goal || null)
    && JSON.stringify(x.items || null) === JSON.stringify(y.items || null);
}

/** Set of log event ids that were reversed by an undo event. */
export function undoneIds(events) {
  const s = new Set();
  for (const e of events) if (e.type === 'undo') s.add(e.target);
  return s;
}

/** Live (not undone) log events for one row revision, optionally one period. */
export function liveLogs(events, rowId, revision, periodKey, undone = undoneIds(events)) {
  return events.filter(e => e.type === 'log' && e.rowId === rowId && e.revision === revision
    && (periodKey === undefined || (e.periodKey || 'once:' + e.revision) === periodKey) && !undone.has(e.id));
}

// ---------- logging past the goal ----------
// Once a count row has reached its goal, further logs are "extras": entries of their own kind
// (type 'extra'). They show in the card, History, Review, charts and bests. They are not part
// of the goal's total, so the goal is never "more than reached", and they earn no gems, no
// Today's-three credit and no picture squares (EXTRA_EARNS_GEMS, the one place to change that).
export const EXTRA_EARNS_GEMS = false;
export const MAX_EXTRA = 10000;
/** Rows that can take extras: rows counted in amounts. Not to-dos, checklists, once-a-day or one-time rows. */
export function takesExtra(row, rule) {
  const r = normalizeRule(rule);
  return !row.todo && !isChecklist(r) && r.counting !== 'distinct-day' && r.period !== 'once';
}
/** Live (not undone) extras for one row revision, optionally one period. */
export function liveExtras(events, rowId, revision, periodKey, undone = undoneIds(events)) {
  return events.filter(e => e.type === 'extra' && e.rowId === rowId && e.revision === revision
    && (periodKey === undefined || e.periodKey === periodKey) && !undone.has(e.id));
}
/** Logs and extras together, oldest first: what "Remove last log" and "Reset to zero" work on. */
export function liveEntries(events, rowId, revision, periodKey, undone = undoneIds(events)) {
  return [...liveLogs(events, rowId, revision, periodKey, undone), ...liveExtras(events, rowId, revision, periodKey, undone)].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
}
/** Why an extra amount is not allowed, or null when it is. */
export function checkExtraAmount(amount) {
  if (!isPosInt(amount)) return 'Enter a whole number above zero.';
  if (amount > MAX_EXTRA) return `That is more than can be logged at once (${MAX_EXTRA}).`;
  return null;
}

export function totalFor(events, rowId, revision, periodKey) {
  return liveLogs(events, rowId, revision, periodKey).reduce((sum, e) => sum + e.amount, 0);
}

/** Fill fraction (0..1) for each bead from the exact total. */
export function beadFill(total, rule) {
  const out = [];
  // Each gem is worth the same share of the goal (the amount per tap, unless the goal is an exact one).
  const worth = gemWorth(rule);
  for (let i = 0; i < rule.beads; i++) out.push(Math.max(0, Math.min(1, (total - i * worth) / worth)));
  return out;
}

/** The preset tap amount: the usual increment, or what is left if smaller. 0 when done. */
export function presetAmount(total, rule) {
  return Math.max(0, Math.min(rule.perBead, goalOf(rule) - total));
}

export function presetLabel(amount, unit) {
  if (unit === 'days') return 'Count today';
  if (unit === 'reps') return `+${amount} ${amount === 1 ? 'rep' : 'reps'}`;
  if (unit === 'reps-per-side') return `+${amount} per side`;
  if (unit === 'minutes') return `+${amount} min`;
  return amount === 1 ? 'Log one' : `Log ${amount}`;
}

/** Plain-language explanation of what a tap does. */
export function explainRule(input) {
  const rule = normalizeRule(input);
  const goal = goalOf(rule);
  if (isChecklist(rule)) {
    const when = rule.period === 'once' ? '' : ` ${PERIODS[rule.period].every}`;
    return `Each tap ticks one item, once${rule.period === 'once' ? '' : ` a ${PERIODS[rule.period].word}`}. Goal: all ${goal} ${goal === 1 ? 'item' : 'items'}${when}.`;
  }
  if (rule.counting === 'distinct-day') {
    const when = rule.period === 'once' ? '' : ` ${PERIODS[rule.period].every}`;
    return `Each tap counts today, once a day. Goal: ${goal} separate ${unitWord('days', goal)}${when}.`;
  }
  const each = rule.unit === 'times'
    ? (rule.perBead === 1 ? 'Each tap logs one time' : `Each tap logs ${rule.perBead} times`)
    : `Each tap logs ${rule.perBead} ${unitWord(rule.unit, rule.perBead)}`;
  if (rule.period === 'day') return `${each}. Today’s goal: ${goal} ${unitWord(rule.unit, goal)}, every day.`;
  const when = rule.period === 'once' ? '' : ` ${PERIODS[rule.period].every}`;
  return `${each}. Goal: ${goal} ${unitWord(rule.unit, goal)}${when}.`;
}

export function progressText(total, rule, extra = 0) {
  const goal = goalOf(rule);
  const left = goal - total;
  // Past the goal: "60 of 50 reps · +10 extra".
  if (extra > 0 && left <= 0) return `${total + extra} of ${goal} ${unitWord(rule.unit, goal)} · +${extra} extra`;
  const base = isChecklist(rule) ? `${total} of ${goal} done` : `${total} of ${goal} ${unitWord(rule.unit, goal)}`;
  return left > 0 ? `${base} · ${left} left` : `${base} · Goal reached`;
}

/** Why a log amount is not allowed, or null when it is. */
export function checkLogAmount(total, rule, amount) {
  if (!isPosInt(amount)) return 'Enter a whole number above zero.';
  const left = goalOf(rule) - total;
  if (left <= 0) return hw('This row has reached its goal.');
  if (rule.counting === 'distinct-day' && amount !== 1) return hw('A separate-days row counts one day at a time.');
  if (amount > left) return `Only ${left} ${unitWord(rule.unit, left)} left. Log ${left} or less.`;
  return null;
}

// ---------- schedules ----------

/** The revision in force at instant t (latest effectiveFrom <= t), or null if none has started. */
export function revisionAt(row, t) {
  let cur = null;
  for (const r of row.revisions) if (r.effectiveFrom <= t && (!cur || r.effectiveFrom >= cur.effectiveFrom)) cur = r;
  return cur;
}
/** A revision saved to start later (a goal change waiting for the next reset). */
export function pendingRevision(row, t) {
  return row.revisions.filter(r => r.effectiveFrom > t).sort((a, b) => a.effectiveFrom - b.effectiveFrom)[0] || null;
}

/**
 * When a new rule can start, from instant t. A separate-days goal that cannot fit the days
 * left in its first (partial) period starts at the next full period instead.
 */
export function ruleStart(rule, t, zone) {
  const r = normalizeRule(rule);
  if (r.counting !== 'distinct-day' || r.period === 'once') return t;
  const period = periodAt(r.period, t, zone);
  const today = localDate(t, zone);
  return daysLeftIn(period, today, zone) >= goalOf(r) ? t : period.end;
}

const periodNoun = kind => PERIODS[kind].word;

/**
 * Everything the board and Focus need to know about a row at instant `now`.
 * Eligibility (can it be logged now?) is tracked apart from remaining progress.
 */
export function rowState(row, events, now, zone, undone = undoneIds(events)) {
  const rev = revisionAt(row, now);
  const pending = pendingRevision(row, now);
  const today = localDate(now, zone);
  const countedToday = events.some(e => e.type === 'log' && e.rowId === row.id && !undone.has(e.id)
    && (e.boardDate || (e.at && localDate(Date.parse(e.at), zone))) === today);
  if (!rev) {
    const first = pending;
    const rule = normalizeRule(first.rule);
    const startDate = localDate(first.effectiveFrom, zone);
    const ns = {
      row, rev: null, rule, pending: null, started: false, total: 0, goal: goalOf(rule), left: goalOf(rule),
      items: itemStates(rule, []), nextItem: null, unnamed: 0,
      fills: beadFill(0, rule), preset: 0, ready: false, reached: false, countedToday, dayUsed: false,
      beadsLeft: rule.beads, nextReset: first.effectiveFrom, period: null, lastDay: false,
      status: 'not-started', note: `Starts ${dateLabel(startDate, zone)}, with a full ${periodNoun(rule.period)}`,
      waitUntil: first.effectiveFrom,
    };
    return row.paused ? pausedState(ns) : ns;
  }
  const rule = normalizeRule(rev.rule);
  const period = periodAt(rule.period, now, zone, rev.revision);
  const logs = liveLogs(events, row.id, rev.revision, period.key, undone);
  const total = logs.reduce((s, e) => s + e.amount, 0);
  const goal = goalOf(rule);
  const left = Math.max(0, goal - total);
  const distinct = rule.counting === 'distinct-day';
  const dayUsed = distinct && logs.some(e => e.boardDate === today);
  const reached = left <= 0;
  const items = itemStates(rule, logs);
  // Ticks with no item name (made on this row by an older version of the app): they count
  // toward the total, and no named bead is marked for them.
  const unnamed = items ? logs.filter(e => e.item === undefined).reduce((s, e) => s + e.amount, 0) : 0;
  const lastDay = rule.period !== 'once' && addDays(today, 1) >= period.endDate;
  const ready = !row.archived && !reached && !dayUsed;
  let status = ready ? 'ready' : reached ? 'reached' : 'waiting';
  let note = '';
  let waitUntil = null;
  const nextPeriodNote = () => `next: ${dateLabel(period.endDate, zone)} (new ${periodNoun(rule.period)})`;
  if (dayUsed && !reached) {
    if (lastDay) { note = `Counted today · ${left} ${unitWord('days', left)} left · ${nextPeriodNote()}`; waitUntil = period.end; }
    else { note = `Counted today · ${left} ${unitWord('days', left)} left · next: tomorrow`; waitUntil = startOfDate(addDays(today, 1), zone); }
  } else if (reached) {
    note = rule.period === 'once' ? 'Done' : `Done for this ${periodNoun(rule.period)} · ${nextPeriodNote()}`;
    waitUntil = rule.period === 'once' ? null : period.end;
  } else if (lastDay) {
    note = rule.period === 'day' ? 'Resets tonight at midnight' : `Last day of this ${periodNoun(rule.period)}`;
  } else if (rule.period !== 'once') {
    const daysLeft = daysLeftIn(period, today, zone);
    note = distinct && daysLeft < left
      ? `Only ${daysLeft} ${unitWord('days', daysLeft)} left this ${periodNoun(rule.period)} · resets ${dateLabel(period.endDate, zone)}`
      : `Resets ${dateLabel(period.endDate, zone)}`;
  }
  const canExtra = reached && !row.archived && !row.paused && takesExtra(row, rule);
  const extra = takesExtra(row, rule) ? liveExtras(events, row.id, rev.revision, period.key, undone).reduce((s, e) => s + e.amount, 0) : 0;
  const out = {
    row, rev, rule, pending, started: true, period, total, goal, left, extra, canExtra,
    // A checklist fills the bead of each item that is done (in any order); other rows fill from the left.
    items, nextItem: items ? items.find(i => !i.done) || null : null, unnamed,
    fills: items ? checklistFills(items, unnamed) : beadFill(total, rule),
    preset: ready ? presetAmount(total, rule) : 0, ready, reached, countedToday, dayUsed, lastDay,
    beadsLeft: rule.beads - Math.floor(total / gemWorth(rule) + 1e-9), nextReset: period.end, status, note, waitUntil,
  };
  return row.paused ? pausedState(out) : out;
}

/** Pause blocks new logs while the calendar keeps going; goal and logs are kept. */
function pausedState(s) {
  return { ...s, ready: false, preset: 0, status: 'paused', waitUntil: null,
    note: s.reached ? 'Paused · goal reached this period' : 'Paused · tap More › Resume to log again' };
}

// ---------- quick tasks (to-dos) ----------
// A to-do is an ordinary one-time row worth one bead, marked `todo: true`, so its log, its
// bead, Undo, history and backups all work as for any row. It may carry an optional due date
// and time: `due: {date: 'YYYY-MM-DD', time: 'HH:MM' | null, seq}` in the board's local time.
// Nothing is stored when it is finished: a to-do whose goal is reached simply leaves the
// list, and Undo (which removes the log) brings it back.
export const TODO_RULE = { beads: 1, perBead: 1, unit: 'times', period: 'once', counting: 'any' };
export const TODO_CATEGORY = 'Household';
export const TODOS_LABEL = 'To-dos';
export const MAX_TODO_TITLE = 60;

/** Problems with an optional due value; empty when it is fine (or absent). */
export function validateDue(due) {
  if (due === undefined || due === null) return [];
  if (typeof due !== 'object' || !isDateKey(due.date)) return ['Pick a date.'];
  if (due.time !== null && due.time !== undefined && !isClockTime(due.time)) return ['Pick a time.'];
  if (due.seq !== undefined && !(Number.isInteger(due.seq) && due.seq >= 0)) return ['The reminder is damaged.'];
  return [];
}

/** The instant a to-do is due (a date without a time means the start of that day), or null. */
export function dueInstant(row, zone) {
  if (!row.due || validateDue(row.due).length) return null;
  return row.due.time ? zonedTime(row.due.date, row.due.time, zone) : startOfDate(row.due.date, zone);
}

/** "Sat, Dec 5, 9:00 AM" for a due value. */
export function dueLabel(due, zone) {
  if (!due.time) return dateLabel(due.date, zone);
  const [H, M] = due.time.split(':').map(Number);
  return `${dateLabel(due.date, zone)}, ${H % 12 || 12}:${String(M).padStart(2, '0')} ${H < 12 ? 'AM' : 'PM'}`;
}

/** Open to-dos: dated ones first (soonest first), then the rest in the order they were added. */
export function openTodos(states) {
  const key = s => (s.row.due && !validateDue(s.row.due).length ? `${s.row.due.date}T${s.row.due.time || '00:00'}` : null);
  return states.filter(s => s.row.todo && !s.row.archived && !s.reached).sort((a, b) => {
    const ka = key(a), kb = key(b);
    if (ka && kb && ka !== kb) return ka < kb ? -1 : 1;
    if (!!ka !== !!kb) return ka ? -1 : 1;
    return a.row.order - b.row.order;
  });
}

/** Finished to-dos, newest first, each with the log that finished it. Ones removed from the Done list (`doneHidden`) are left out; their logs and beads stay. */
export function doneTodos(states, events) {
  const undone = undoneIds(events);
  const last = new Map();
  for (const e of events) if (e.type === 'log' && !undone.has(e.id)) last.set(e.rowId, e);
  return states.filter(s => s.row.todo && !s.row.archived && s.reached && !s.row.doneHidden)
    .map(s => ({ state: s, log: last.get(s.row.id) || null }))
    .sort((a, b) => ((b.log && b.log.seq) || 0) - ((a.log && a.log.seq) || 0));
}

/** Rows in board order, grouped by category then workout subgroup. Archived rows and to-dos excluded. */
export function groupRows(rows) {
  const all = rows.filter(r => !r.archived && !r.todo).sort((a, b) => a.order - b.order);
  const active = all.filter(r => !customGroup(r));
  const groups = [];
  for (const cat of CATEGORIES) {
    const inCat = active.filter(r => r.category === cat);
    if (!inCat.length) continue;
    if (cat === 'Workouts') {
      const subs = [];
      for (const g of [...WORKOUT_GROUPS, null]) {
        const inSub = inCat.filter(r => (r.subgroup || null) === g || (g === null && r.subgroup && !WORKOUT_GROUPS.includes(r.subgroup)));
        if (inSub.length) subs.push({ subgroup: g, rows: inSub });
      }
      groups.push({ category: cat, subgroups: subs });
    } else {
      groups.push({ category: cat, subgroups: [{ subgroup: null, rows: inCat }] });
    }
  }
  // The user's own groups follow, in the order of their first row; the first row's spelling names it.
  const own = new Map();
  for (const r of all) {
    const g = customGroup(r);
    if (!g) continue;
    const k = g.toLowerCase();
    if (!own.has(k)) own.set(k, { category: g, custom: true, subgroups: [{ subgroup: null, rows: [] }] });
    own.get(k).subgroups[0].rows.push(r);
  }
  return [...groups, ...own.values()];
}

/** The list a row is moved within: its own group, or its category and workout group. */
const sameList = (a, b) => {
  const ga = customGroup(a), gb = customGroup(b);
  if (ga || gb) return !!ga && !!gb && ga.toLowerCase() === gb.toLowerCase();
  return a.category === b.category && (a.subgroup || null) === (b.subgroup || null);
};

/** Board order as a flat list (category, workout group, then the row's own order). */
export function boardOrder(rows) {
  return groupRows(rows).flatMap(g => g.subgroups.flatMap(s => s.rows));
}

export const FOCUS_FILTERS = {
  ready: 'Ready now', unfinished: 'All unfinished', today: 'Counted today', reached: 'Goal reached',
};
export const FOCUS_SORTS = { board: 'Board order', reset: 'Soonest reset', beads: gw('Fewest beads left') };

/**
 * Focus list: states filtered and sorted. opts = {filter, category, subgroup, period, sort}.
 * Ties always keep board order.
 */
export function focusList(states, opts) {
  const order = new Map(boardOrder(states.map(s => s.row)).map((r, i) => [r.id, i]));
  let list = states.filter(s => !s.row.archived && order.has(s.row.id));
  const f = opts.filter || 'ready';
  if (f === 'ready') list = list.filter(s => s.ready);
  else if (f === 'unfinished') list = list.filter(s => !s.reached);
  else if (f === 'today') list = list.filter(s => s.countedToday);
  else if (f === 'reached') list = list.filter(s => s.reached);
  if (opts.category) list = list.filter(s => s.row.category === opts.category);
  if (opts.category === 'Workouts' && opts.subgroup) list = list.filter(s => (s.row.subgroup || null) === opts.subgroup);
  if (opts.period) list = list.filter(s => s.rule.period === opts.period);
  const byBoard = (a, b) => order.get(a.row.id) - order.get(b.row.id);
  // Pinned rows come first (they still respect the filters), then the chosen sort.
  const pins = (a, b) => (b.row.pinned ? 1 : 0) - (a.row.pinned ? 1 : 0);
  const sort = opts.sort || 'board';
  if (sort === 'reset') list.sort((a, b) => pins(a, b) || (a.nextReset === b.nextReset ? 0 : a.nextReset < b.nextReset ? -1 : 1) || byBoard(a, b));
  else if (sort === 'beads') list.sort((a, b) => pins(a, b) || (a.beadsLeft - b.beadsLeft) || byBoard(a, b));
  else list.sort((a, b) => pins(a, b) || byBoard(a, b));
  return list;
}

export const MAX_PINS = 5;

// ---------- weekly review ----------

/** Monday date key of the week containing date key. */
export function weekStartOf(key) { return windowDates('week', key).startDate; }

/**
 * Weekly review for one row: actual progress beside the goal, with this week's dated
 * activity. Completed and partial periods come from the saved, dated logs, so past weeks
 * stay readable. `today` limits what counts as "so far".
 */
export function rowWeekReview(row, events, weekStart, today, zone, undone = undoneIds(events)) {
  const days = [];
  for (let i = 0; i < 7; i++) days.push(addDays(weekStart, i));
  const live = events.filter(e => e.type === 'log' && e.rowId === row.id && !undone.has(e.id));
  const dateOf = e => e.boardDate || localDate(Date.parse(e.at), zone);
  const keyOf = e => e.periodKey || 'once:' + e.revision;
  const firstStart = Math.min(...row.revisions.map(r => r.effectiveFrom));
  const created = localDate(Math.min(firstStart, Date.parse(row.createdAt) || Infinity), zone);
  const started = localDate(Math.max(firstStart, -8.64e15), zone);
  const past = today > days[6];
  const refDate = past ? days[6] : today;
  // A checklist row counts ticked items, so it says "8 items done", not "8 times".
  const unitOf = (r, n) => (isChecklist(r) ? (n === 1 ? 'item done' : 'items done') : unitWord(normalizeRule(r).unit, n));
  // A paused day with nothing logged is neutral: shown as "–" and left out of counts (G4).
  const pausedOn = d => {
    const s = startOfDate(d, zone), e = startOfDate(addDays(d, 1), zone);
    return (row.pauses || []).some(p => p.from < e && (p.to === null || p.to === undefined || p.to > s));
  };
  // Extras are part of what was done that day, though never part of the goal's own count.
  const extras = events.filter(e => e.type === 'extra' && e.rowId === row.id && !undone.has(e.id));
  const strip = days.map(d => {
    const amount = [...live, ...extras].filter(e => dateOf(e) === d).reduce((s, e) => s + e.amount, 0);
    return { date: d, amount, future: d > today, before: d < created || d < started, paused: amount === 0 && pausedOn(d), reached: null };
  });
  const ref = revisionAt(row, startOfDate(addDays(refDate, 1), zone) - 1);
  const base = { row, strip, paused: !!row.paused, archived: !!row.archived };
  if (!ref) {
    // Not started during this week (G6), e.g. a separate-days goal waiting for a full week.
    const rule = normalizeRule(row.revisions[0].rule);
    return { ...base, rule, headline: `Starts ${dateLabel(started, zone)}`, state: 'none' };
  }
  const rule = normalizeRule(ref.rule);
  let headline = '';
  let state = 'none';
  if (rule.period === 'day') {
    let reachedDays = 0, counted = 0;
    for (const cell of strip) {
      if (cell.future || cell.before || cell.paused) continue;
      const rev = revisionAt(row, startOfDate(addDays(cell.date, 1), zone) - 1);
      if (!rev) continue;
      const r = normalizeRule(rev.rule);
      const total = live.filter(e => keyOf(e) === 'd:' + cell.date && e.revision === rev.revision).reduce((s, e) => s + e.amount, 0);
      cell.reached = total >= goalOf(r);
      counted++;
      if (cell.reached) reachedDays++;
    }
    const sum = strip.reduce((s, c) => s + c.amount, 0);
    const pausedDays = strip.filter(c => c.paused && !c.future && !c.before).length;
    headline = counted
      ? `Goal reached on ${reachedDays} of ${counted} ${unitWord('days', counted)}${!past && today >= days[0] ? ' so far' : ''} · ${sum} ${unitOf(rule, sum)} ${past ? 'that' : 'this'} week`
        + (pausedDays ? ` · paused ${pausedDays} ${unitWord('days', pausedDays)}` : '')
      : pausedDays ? 'Paused this week' : 'Not started yet this week';
    state = counted && reachedDays === counted ? 'complete' : sum > 0 ? 'partial' : 'none';
  } else {
    // The period that contains the viewed week's end (or today), counted only up to that day (G5).
    const period = rule.period === 'once' ? null : periodAt(rule.period, startOfDate(refDate, zone), zone, ref.revision);
    const pkey = period ? period.key : 'once:' + ref.revision;
    const total = live.filter(e => keyOf(e) === pkey && e.revision === ref.revision && dateOf(e) <= refDate).reduce((s, e) => s + e.amount, 0);
    const goal = goalOf(rule);
    const what = rule.counting === 'distinct-day' ? `${unitWord('days', goal)}` : unitOf(rule, goal);
    const by = `by ${dateLabel(refDate, zone)}`;
    let label;
    if (rule.period === 'week') label = past ? 'That week' : 'This week';
    else if (rule.period === 'once') label = past ? `Total ${by}` : 'So far';
    else if (!past) label = rule.period === 'month' ? 'This month' : 'This quarter';
    else {
      const [y, m] = period.startDate.split('-').map(Number);
      const name = rule.period === 'month'
        ? new Date(Date.UTC(y, m - 1, 15)).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' })
        : `Q${Math.floor((m - 1) / 3) + 1}`;
      label = `${name} ${by}`;
    }
    const weekSum = strip.reduce((s, c) => s + c.amount, 0);
    headline = `${label}: ${total} of ${goal} ${what}${total >= goal ? ' ✓' : ''}`;
    if (rule.period !== 'week') headline += ` · ${weekSum} ${unitOf(rule, weekSum)} ${past ? 'that' : 'this'} week`;
    state = total >= goal ? 'complete' : total > 0 || weekSum > 0 ? 'partial' : 'none';
  }
  return { ...base, rule, headline, state };
}

/**
 * One week in a few numbers, from that week's review items (pure). It counts what was done and
 * never counts a miss: days with anything logged, goals reached, and tasks finished.
 */
export function weekSummary(items) {
  const days = items.length ? items[0].strip.map(c => ({ date: c.date, future: c.future, active: false })) : [];
  let goals = 0, tasks = 0;
  for (const it of items) {
    it.strip.forEach((c, i) => { if (c.amount > 0) days[i].active = true; });
    const weekSum = it.strip.reduce((s, c) => s + c.amount, 0);
    if (it.row.todo) { tasks += weekSum; continue; }
    if (it.rule.period === 'day') goals += it.strip.filter(c => c.reached).length;
    else if (it.state === 'complete' && weekSum > 0) goals++;   // reached, with part of it done this week
  }
  return { days, activeDays: days.filter(d => d.active).length, goals, tasks };
}

/**
 * Whole-board review for the week starting weekStart: active rows in board order, then rows
 * archived since but logged that week, so past weeks keep them (G7).
 */
export function weekReview(rows, events, weekStart, today, zone) {
  const undone = undoneIds(events);
  const weekEnd = addDays(weekStart, 7);
  const loggedThatWeek = new Set(events.filter(e => e.type === 'log' && !undone.has(e.id) && e.boardDate >= weekStart && e.boardDate < weekEnd).map(e => e.rowId));
  const archived = rows.filter(r => r.archived && loggedThatWeek.has(r.id)).sort((a, b) => a.order - b.order);
  // To-dos appear only in the week they were finished, after the regular rows.
  const todos = rows.filter(r => r.todo && !r.archived && loggedThatWeek.has(r.id)).sort((a, b) => a.order - b.order);
  return [...boardOrder(rows), ...todos, ...archived]
    .filter(r => localDate(Math.min(...r.revisions.map(x => x.effectiveFrom)), zone) < weekEnd || r.revisions.some(x => x.effectiveFrom <= 0))
    .map(r => rowWeekReview(r, events, weekStart, today, zone, undone));
}

/**
 * Days since the last surviving log before `today` anywhere on the board, or null when
 * there is none. Used for the small "welcome back" after a break.
 */
export function daysSinceLastLog(events, today, zone, excludeId) {
  const undone = undoneIds(events);
  let last = null;
  for (const e of events) {
    if (e.type !== 'log' || undone.has(e.id) || e.id === excludeId) continue;
    const d = e.boardDate || localDate(Date.parse(e.at), zone);
    if (d >= today) return 0; // already logged today: no break
    if (!last || d > last) last = d;
  }
  if (!last) return null;
  return Math.round((Date.UTC(...today.split('-').map((n, i) => i === 1 ? n - 1 : +n)) - Date.UTC(...last.split('-').map((n, i) => i === 1 ? n - 1 : +n))) / 86400000);
}
// Welcome back after this many quiet days in a row (G8): last log Monday, next on Friday.
export const WELCOME_BACK_DAYS = 3;
export const isWelcomeBack = gap => gap !== null && gap - 1 >= WELCOME_BACK_DAYS;

/**
 * Swap a row with its neighbour inside the same category/subgroup list.
 * Returns [{id, order}] updates, or [] when it cannot move.
 */
export function moveRow(rows, rowId, direction) {
  const row = rows.find(r => r.id === rowId);
  if (!row || row.archived) return [];
  const peers = rows
    .filter(r => !r.archived && !r.todo === !row.todo && (row.todo ? r.category === row.category : sameList(r, row)))
    .sort((a, b) => a.order - b.order);
  const i = peers.findIndex(r => r.id === rowId);
  const j = direction === 'up' ? i - 1 : i + 1;
  if (j < 0 || j >= peers.length) return [];
  return [{ id: peers[i].id, order: peers[j].order }, { id: peers[j].id, order: peers[i].order }];
}

export { windowDates };

/** Review cards lead with what was done ("10 reps this week"), then how the goal went. */
export function effortFirst(headline) {
  const parts = String(headline).split(' · ');
  const i = parts.findIndex(p => / (this|that) week$/.test(p));
  if (i <= 0 || !/^Goal reached on /.test(parts[0])) return headline;
  const effort = parts.splice(i, 1)[0];
  parts[0] = 'goal' + parts[0].slice(4);
  return [effort.charAt(0).toUpperCase() + effort.slice(1), ...parts].join(' · ');
}

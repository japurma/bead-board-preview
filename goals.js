// m4.21 (Goals): a goal ties a few tasks and habits together, with one bar. Pure: no storage here.
// Progress is never stored. It is worked out from the saved logs each time, so it follows Undo and
// restores like every other reward, and nothing goes backwards on its own: a missed week resets nothing.
// Goals add no gems (each step already earns its own). Finishing one gives one celebration.
import { addDays, seasonDate } from './calendar.js';
import { undoneIds, weekStartOf } from './model.js';
import { weeksOnTrack } from './rewards.js';
import { MAX_GOALS, MAX_ACTIVE_GOALS, MAX_GOAL_STEPS, MAX_GOAL_TITLE, MAX_DATE_TITLE, goalActive } from './boardkeys.js';

const RUN_RULE = { beads: 3, perBead: 1, unit: 'times', period: 'week', counting: 'distinct-day' };
const WEEKLY_RULE = { beads: 1, perBead: 1, unit: 'times', period: 'week', counting: 'any' };

/**
 * The templates. `ask` is the one question a template has: 'aim' (an "Aim for" date, suggested),
 * 'trip' (the trip date, and whether it is abroad) or 'name' (My own). A step's `before` dates a task
 * that many days before the trip. `aka` lists other names the same job goes by on the board.
 */
export const GOAL_TEMPLATES = [
  { key: '5k', title: 'Run a 5K', about: 'A gentle start: run-walk on 3 separate days a week, for 9 weeks on track. Check with your doctor if you’re new to running.', ask: null,
    steps: [{ kind: 'habit', name: 'Run-walk', rule: RUN_RULE, weeks: 9 }, { kind: 'task', name: 'Pick a 5K race' }, { kind: 'task', name: 'Sign up' }] },
  { key: 'winter', title: 'Winter-ready house', about: 'The jobs that keep a house warm and dry. Ones already on your board are used as they are.', ask: 'aim', aimMonthDay: '11-01', aimUntil: '12-31',
    // m4.27 (fresh-eyes note): no "Winter prep" step, which is itself a bundle of these jobs; its outside taps get their own step.
    steps: [{ kind: 'task', name: 'Cover outside taps and hoses' }, { kind: 'task', name: 'HVAC service' }, { kind: 'task', name: 'Replace air filter' },
      { kind: 'task', name: 'Test smoke and CO alarms', aka: ['Test smoke alarms'] }, { kind: 'task', name: 'Clean gutters' }, { kind: 'task', name: 'Check door and window seals' },
      { kind: 'task', name: 'Stock a winter kit', note: 'Blankets, flashlight, batteries, water' }] },
  { key: 'vacation', title: 'Plan the vacation', about: 'A countdown to the trip, a packing list and the jobs before you go.', ask: 'trip', date: { title: 'Trip', kind: 'countdown' }, list: 'packing',
    steps: [{ kind: 'task', name: 'Book travel' }, { kind: 'task', name: 'Book a place to stay' }, { kind: 'task', name: 'Check passports and IDs', before: 90, abroadOnly: true },
      { kind: 'task', name: 'Arrange pet or house care' }, { kind: 'task', name: 'Hold the mail', before: 7 }, { kind: 'task', name: 'Pack', before: 1 }] },
  // m4.28 (fresh-eyes 8): three more. The habits use the Money habits pack's names, so one already there is reused.
  // No amounts are asked for or stored. A step's `inDays` dates a task that many days after the start.
  { key: 'save', title: 'Save for something', about: 'Say what it’s for. A weekly habit of putting a little aside; no amounts are stored. Nothing here is money advice.', ask: 'name', aimToo: true,
    nameStart: 'Save for ', nameLabel: 'What are you saving for?', namePlaceholder: 'Save for a new couch',
    steps: [{ kind: 'task', name: 'Decide how much to put aside each week' }, { kind: 'habit', name: 'Move money to savings', rule: WEEKLY_RULE, weeks: 8 }] },
  { key: 'card', title: 'Pay off a card', about: 'A weekly look at spending until the last payment. No amounts or card numbers are stored. Nothing here is money advice.', ask: 'aim',
    steps: [{ kind: 'task', name: 'Look up the balance and due day' }, { kind: 'habit', name: 'Weekly spending check', rule: WEEKLY_RULE, weeks: 8 }, { kind: 'task', name: 'Make the last payment' }] },
  { key: 'books', title: 'Read 12 books', about: 'About a book a month: one step for each book you finish, spread over the year. Finish one early and it still counts.', ask: null,
    steps: Array.from({ length: 12 }, (_, i) => ({ kind: 'task', name: `Finish book ${i + 1}`, inDays: 30 * (i + 1) })) },
  { key: 'own', title: 'My own', about: 'Name it, then add the tasks and habits that get you there.', ask: 'name', steps: [] },
];
export const templateByKey = key => GOAL_TEMPLATES.find(t => t.key === key) || null;

const nameKey = n => String(n || '').trim().toLowerCase();
const namesOf = s => [s.name, ...(s.aka || [])].map(nameKey);

/**
 * The suggested "Aim for" date: Nov 1 (or the template's day) while it is ahead; m4.27 (fresh-eyes 2):
 * within the next week while its season is still on (imUntil), else next year's.
 */
export function suggestedAim(template, today) {
  if (!template || !template.aimMonthDay) return null;
  if (template.aimUntil) return seasonDate(template.aimMonthDay, template.aimUntil, today);
  const y = Number(today.slice(0, 4));
  const d = `${y}-${template.aimMonthDay}`;
  return d >= today ? d : `${y + 1}-${template.aimMonthDay}`;
}

/**
 * What Start would do, for the preview with ticks. `board` holds open tasks and active habits as
 * {id, name}; a step already there is reused (`existing`), not added again. `answers` holds
 * {trip, abroad, aim, name}. Trip-dated tasks get a date from today on.
 */
export function goalPlan(template, answers, board, today) {
  const a = answers || {};
  const found = s => [...(board.tasks || []).map(x => ({ ...x, kind: 'task' })), ...(board.habits || []).map(x => ({ ...x, kind: 'habit' }))]
    .find(x => namesOf(s).includes(nameKey(x.name))) || null;
  // The key keeps the template's own order, so a tick stays with its step when "abroad" changes.
  const items = template.steps.map((s, i) => [s, i]).filter(([s]) => !s.abroadOnly || a.abroad).map(([s, i]) => {
    const have = found(s);
    const due = a.trip && s.before ? (addDays(a.trip, -s.before) < today ? today : addDays(a.trip, -s.before)) : s.inDays ? addDays(today, s.inDays) : null;
    return { key: `${i}:${s.name}`, kind: have ? have.kind : s.kind, name: have ? have.name : s.name, existing: have ? have.id : null,
      rule: s.rule || null, weeks: s.kind === 'habit' ? s.weeks || 1 : undefined, due, note: s.note || null };
  });
  const title = template.ask === 'name' ? String(a.name || '').trim() : template.title;
  return { template: template.key, title, aim: template.ask === 'aim' || template.aimToo ? a.aim || null : template.ask === 'trip' ? a.trip || null : null,
    // m4.23: the countdown carries the trip's own name ("Beach trip") when one is given.
    date: template.date && a.trip ? { title: String(a.tripName || '').trim().slice(0, MAX_DATE_TITLE) || template.date.title, kind: template.date.kind, date: a.trip } : null, list: template.list || null, items };
}

/** Why a goal can't start now, or null. */
export function cantStart(goals, plan, today) {
  const list = Array.isArray(goals) ? goals : [];
  if (list.filter(goalActive).length >= MAX_ACTIVE_GOALS) return `You can work on ${MAX_ACTIVE_GOALS} goals at a time. Finish or remove one first.`;
  if (list.length >= MAX_GOALS) return `You can keep up to ${MAX_GOALS} goals. Remove an old one first.`;
  if (!plan.title) return 'Give it a name.';
  // m4.28: "Save for" alone says nothing yet.
  const t = templateByKey(plan.template);
  if (t && t.nameStart && nameKey(plan.title) === nameKey(t.nameStart)) return 'Say what it’s for.';
  if (plan.title.length > MAX_GOAL_TITLE) return `Keep the name to ${MAX_GOAL_TITLE} characters.`;
  if (plan.aim && plan.aim < today) return 'Pick a date from today on.';
  if (plan.items.length > MAX_GOAL_STEPS) return `A goal can hold up to ${MAX_GOAL_STEPS} steps.`;
  return null;
}

/** Every row of a task's series from `id` on: a repeating task is a new row each time it is done. */
export function seriesIds(rows, events, id) {
  const ids = new Set([id]);
  const logRow = new Map(events.filter(e => e.type === 'log').map(e => [e.id, e.rowId]));
  for (let grew = true; grew;) {
    grew = false;
    for (const r of rows) if (!ids.has(r.id) && r.spawnedBy && ids.has(logRow.get(r.spawnedBy))) { ids.add(r.id); grew = true; }
  }
  return ids;
}

/**
 * One step's state. A task step is done by the first completion on or after the goal's start (any row
 * of its series). A habit step is done after N weeks on track since the goal started, not in a row.
 * A removed task or habit shows "removed" and leaves the count.
 */
export function stepStatus(step, { rows, events, start, today, zone }) {
  if (step.kind === 'task') {
    const ids = seriesIds(rows, events, step.id);
    const series = rows.filter(r => ids.has(r.id));
    const undone = undoneIds(events);
    const done = events.some(e => e.type === 'log' && !undone.has(e.id) && ids.has(e.rowId) && e.boardDate >= start);
    const open = series.filter(r => !r.archived);
    const latest = open[open.length - 1] || series[series.length - 1] || null;
    if (!done && !open.length) return { ...step, name: latest ? latest.name : null, done: false, removed: true };
    return { ...step, name: latest.name, rowId: latest.id, done, removed: false };
  }
  const row = rows.find(r => r.id === step.id);
  if (!row || row.archived || row.todo) return { ...step, name: row ? row.name : null, done: false, removed: true, weeks: step.weeks || 1, weeksDone: 0 };
  const weeks = step.weeks || 1;
  const own = events.filter(e => e.type !== 'log' || e.rowId === row.id);
  const w = weeksOnTrack([row], own, today, zone);
  const from = weekStartOf(start);
  // This week counts as soon as it is on track: effort only adds up, so it can't slip back by itself.
  const n = [...w.weeks, ...(w.thisWeek ? [w.thisWeek] : [])].filter(x => x.onTrack && x.week >= from).length;
  return { ...step, name: row.name, rowId: row.id, done: n >= weeks, removed: false, weeks, weeksDone: Math.min(n, weeks) };
}

/** The bar: finished steps of the ones still there; the next step; reached when all are done (or Finish now). */
export function goalProgress(goal, ctx) {
  const steps = (goal.steps || []).map(s => stepStatus(s, { ...ctx, start: goal.start }));
  const counted = steps.filter(s => !s.removed);
  const done = counted.filter(s => s.done).length;
  const next = counted.find(s => !s.done) || null;
  const reached = !!goal.finishedAt || (counted.length > 0 && done === counted.length);
  return { steps, total: counted.length, done, next, reached, early: !!goal.finishedAt && done < counted.length };
}

/** "4 of 7 steps", or "Goal reached". */
export const barWords = p => (p.reached ? 'Goal reached' : `${p.done} of ${p.total} ${p.total === 1 ? 'step' : 'steps'}`);
/** "3 of 9 weeks on track" for a habit step. */
export const weeksWords = s => `${s.weeksDone} of ${s.weeks} ${s.weeks === 1 ? 'week' : 'weeks'} on track`;

/** Goal tags for Week ahead: the goal names of each step's task or habit row, by row id. */
export function goalTags(goals, rows, events) {
  const tags = new Map();
  for (const g of (goals || []).filter(goalActive)) {
    for (const s of g.steps || []) {
      const ids = s.kind === 'task' ? seriesIds(rows, events, s.id) : new Set([s.id]);
      for (const id of ids) tags.set(id, [...(tags.get(id) || []), g.title]);
    }
  }
  return tags;
}

/** Adds a step (at most 30, no repeats). Returns the new goal, or null when it can't. */
export function addStep(goal, step) {
  const steps = goal.steps || [];
  if (steps.length >= MAX_GOAL_STEPS || steps.some(s => s.kind === step.kind && s.id === step.id)) return null;
  return { ...goal, steps: [...steps, { kind: step.kind, id: step.id, ...(step.kind === 'habit' ? { weeks: step.weeks || 4 } : {}) }] };
}
export const removeStep = (goal, kind, id) => ({ ...goal, steps: (goal.steps || []).filter(s => !(s.kind === kind && s.id === id)) });

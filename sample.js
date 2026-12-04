// A made-up board for the preview copy of the app ("Load sample board"), so the new look can
// be seen full of life without anyone's real data. Pure: it builds the same shapes the app
// itself saves (rows, logs, settings), dated in the three weeks before `now`.
import { normalizeRule, checklistRule, TODO_RULE, TODO_CATEGORY } from './model.js';
import { localDate, addDays, startOfDate, periodAt } from './calendar.js';

const rule = (beads, perBead, unit, period = 'day', counting = 'any') => ({ beads, perBead, unit, period, counting });

export function buildSample(now, zone) {
  const today = localDate(now, zone);
  const rows = [];
  const events = [];
  let seq = 0, order = 0;
  const start = startOfDate(addDays(today, -45), zone);
  // One whole calendar week, three weeks back, has no logs at all: a rest week.
  const restWeek = periodAt('week', startOfDate(addDays(today, -21), zone), zone, 1).key;
  const iso = t => new Date(t).toISOString();
  const add = (name, category, subgroup, r, extra = {}) => {
    const row = { id: 'sample-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, category, subgroup, order: ++order, archived: false,
      revisions: [{ revision: 1, rule: normalizeRule(r), startedAt: iso(start), effectiveFrom: start }], createdAt: iso(start), updatedAt: iso(start), ...extra };
    rows.push(row);
    return row;
  };
  // One log, `daysAgo` days back at the given hour, never later than now.
  const log = (row, daysAgo, hour, amount, item) => {
    const day = addDays(today, -daysAgo);
    const t = Math.min(now - (seq % 7) * 1000, startOfDate(day, zone) + hour * 3600000 + (seq % 50) * 60000);
    if (localDate(t, zone) !== day) return;
    if (periodAt('week', t, zone, 1).key === restWeek) return;
    const r = normalizeRule(row.revisions[0].rule);
    const { items: _names, ...plain } = r;
    const e = { id: `sample-log-${++seq}`, type: 'log', seq, rowId: row.id, revision: 1, amount, unit: r.unit, rule: plain,
      at: iso(t), atMs: t, boardDate: day, periodKey: periodAt(r.period, t, zone, 1).key };
    if (item) e.item = item;
    events.push(e);
  };

  const push = add('Push-ups', 'Workouts', 'Upper body', rule(10, 5, 'reps'));
  const squats = add('Squats', 'Workouts', 'Lower body', rule(4, 10, 'reps'));
  const walk = add('Walking', 'Habits', null, rule(3, 1, 'days', 'week', 'distinct-day'));
  const water = add('Water (glasses)', 'Habits', null, rule(8, 1, 'times'));
  const stretch = add('Stretching', 'Habits', null, checklistRule(['Touch toes', 'Forward bend', 'Frog', 'Downward dog'].map(n => ({ id: n.toLowerCase().replace(/\W+/g, '-'), name: n })), 'day'));
  const laundry = add('Laundry', 'Household', null, rule(3, 1, 'times', 'week'));
  add('Replace air filter', 'Household', null, rule(1, 1, 'times', 'quarter'));

  // Three weeks of ordinary use: most days, not all; one quiet week in the middle.
  for (let d = 44; d >= 0; d--) {
    const quiet = d >= 9 && d <= 13;
    if (quiet) continue;
    const full = d % 3 !== 1;
    const reps = d === 0 ? 6 : full ? 10 : 6;
    for (let i = 0; i < reps; i++) log(push, d, 7 + i * 0.3, 5);
    if (d % 2 === 0 && d !== 0) for (let i = 0; i < 4; i++) log(squats, d, 8 + i * 0.2, 10);
    for (let i = 0; i < (d === 0 ? 3 : full ? 8 : 5); i++) log(water, d, 9 + i, 1);
    if (d !== 0 && d % 4 !== 3) for (const it of stretch.revisions[0].rule.items) log(stretch, d, 20, 1, it.id);
  }
  log(stretch, 0, 7, 1, 'touch-toes');
  // Walking: separate days, up to three in each calendar week.
  const perWeek = new Map();
  for (let d = 44; d >= 1; d -= 2) {
    if (d >= 9 && d <= 13) continue;
    const key = periodAt('week', startOfDate(addDays(today, -d), zone), zone, 1).key;
    if ((perWeek.get(key) || 0) >= 3) continue;
    perWeek.set(key, (perWeek.get(key) || 0) + 1);
    log(walk, d, 18, 1);
  }
  const lw = new Map();
  for (const d of [43, 41, 39, 36, 34, 32, 29, 27, 25, 20, 17, 15, 6, 3, 1]) {
    const key = periodAt('week', startOfDate(addDays(today, -d), zone), zone, 1).key;
    if ((lw.get(key) || 0) >= 3) continue;
    lw.set(key, (lw.get(key) || 0) + 1);
    log(laundry, d, 19, 1);
  }

  // To-dos: one open, one due today, two coming up, one repeating, two finished.
  const mk = (name, extra = {}) => {
    const row = { id: 'sample-todo-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, category: TODO_CATEGORY, subgroup: null, todo: true, order: ++order, archived: false,
      revisions: [{ revision: 1, rule: { ...TODO_RULE }, startedAt: iso(start), effectiveFrom: start }], createdAt: iso(start), updatedAt: iso(start), ...extra };
    rows.push(row);
    return row;
  };
  mk('Call the bank');
  mk('Buy a birthday card', { due: { date: today, time: null, seq: 0 } });
  mk('Haircut', { due: { date: addDays(today, 10), time: '10:30', seq: 0 }, repeat: { every: 6, unit: 'weeks' } });
  mk('Dr. appointment', { due: { date: addDays(today, 14), time: '14:00', seq: 0 } });
  mk('Oil change', { due: { date: addDays(today, 33), time: null, seq: 0 }, repeat: { every: 6, unit: 'months' } });
  for (const [name, d] of [['Return library books', 2], ['Water the garden', 1]]) {
    const r = mk(name);
    const t = startOfDate(addDays(today, -d), zone) + 17 * 3600000;
    events.push({ id: `sample-log-${++seq}`, type: 'log', seq, rowId: r.id, revision: 1, amount: 1, unit: 'times', rule: { ...TODO_RULE },
      at: iso(t), atMs: t, boardDate: addDays(today, -d), periodKey: 'once:1' });
  }
  events.sort((a, b) => a.atMs - b.atMs).forEach((e, i) => { e.seq = i + 1; });
  return {
    rows, events,
    kv: { zone, weekStart: 'monday', seq: events.length, setupDone: true, settings: { sample: true, look: 'tide', gemletLook: 1, tideLook: 1 },
      routines: [{ id: 'sample-routine', name: 'Morning', rowIds: [stretch.id, push.id, squats.id] }],
      // m4.16: one list, two Dates and one goal, so testers see all the new parts.
      lists: [{ id: 'sample-list-groceries', name: 'Groceries', starter: 'groceries', link: null, usedAt: now,
        items: ['Milk', 'Eggs', 'Apples', 'Bread'].map((text, i) => ({ id: `sample-item-${i + 1}`, text, ticked: i === 1, order: i + 1 })) }],
      dates: [
        { id: 'sample-date-birthday', title: 'Sam’s birthday', kind: 'birthday', date: addDays(today, 20), repeat: 'yearly', headsUp: 7, pinned: false, createdAt: now },
        { id: 'sample-date-newyear', title: 'New Year’s Day', kind: 'holiday', holiday: 'newyear', date: `${Number(today.slice(0, 4)) + 1}-01-01`, repeat: 'yearly', headsUp: 7, pinned: true, createdAt: now },
      ],
      goals: [{ id: 'sample-goal', title: 'Get walking', template: 'own', start: addDays(today, -14), aim: null,
        steps: [{ kind: 'habit', id: walk.id, weeks: 4 }, { kind: 'task', id: 'sample-todo-haircut' }], archived: false }] },
  };
}

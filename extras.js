// Bead Board M3.6: nice-to-have helpers (pure). Like the rewards, everything here is worked
// out from the saved logs; nothing changes a logged count.
import { normalizeRule, undoneIds, boardOrder, revisionAt, gemWorth } from './model.js';
import { hw } from './words.js';
import { addDays, localDate, windowDates } from './calendar.js';

export const MAX_NOTE = 140;

const liveLogsOf = (events, rowId, undone) =>
  events.filter(e => (e.type === 'log' || e.type === 'extra') && (!rowId || e.rowId === rowId) && !undone.has(e.id));

/** Most-used active rows over the last 30 board days (most logs first, ties in board order). */
export function mostUsed(rows, events, today, n = 3) {
  const undone = undoneIds(events);
  const from = addDays(today, -29);
  const counts = new Map();
  for (const e of liveLogsOf(events, null, undone)) if (e.boardDate >= from) counts.set(e.rowId, (counts.get(e.rowId) || 0) + 1);
  const order = boardOrder(rows);
  return order.filter(r => !r.paused && counts.get(r.id))
    .map((r, i) => ({ id: r.id, count: counts.get(r.id), i }))
    .sort((a, b) => b.count - a.count || a.i - b.i).slice(0, n).map(x => x.id);
}

/** Sets logged today for a row (each log of a workout row is one set). */
export function setsToday(events, rowId, today) {
  const undone = undoneIds(events);
  return liveLogsOf(events, rowId, undone).filter(e => e.boardDate === today).length;
}

/**
 * Best single day for a row, in the unit of its current goal (days logged in another unit are
 * left out). Returns {best: {date, amount}|null, today, previous}: `previous` excludes today.
 */
export function bestDay(row, events, today, now) {
  const undone = undoneIds(events);
  const rev = revisionAt(row, now) || row.revisions[0];
  const unit = normalizeRule(rev.rule).unit;
  const byDate = new Map();
  for (const e of liveLogsOf(events, row.id, undone)) {
    if ((e.unit || unit) !== unit) continue;
    byDate.set(e.boardDate, (byDate.get(e.boardDate) || 0) + e.amount);
  }
  let best = null, previous = null;
  for (const [date, amount] of byDate) {
    if (!best || amount > best.amount) best = { date, amount };
    if (date !== today && (!previous || amount > previous.amount)) previous = { date, amount };
  }
  return { unit, best, previous, today: byDate.get(today) || 0 };
}

/**
 * Totals per week or month for a row's chart (oldest first). Uses the current goal's unit
 * when every log in range has it; otherwise counts beads so mixed units still compare.
 */
export function chartSeries(row, events, today, mode = 'week', count = 12) {
  const undone = undoneIds(events);
  const logs = liveLogsOf(events, row.id, undone);
  const starts = [];
  let k = mode === 'week' ? windowDates('week', today).startDate : windowDates('month', today).startDate;
  for (let i = 0; i < count; i++) {
    starts.unshift(k);
    k = mode === 'week' ? addDays(k, -7) : windowDates('month', addDays(k, -1)).startDate;
  }
  const endOf = s => (mode === 'week' ? addDays(s, 7) : windowDates('month', s).endDate);
  const inRange = logs.filter(e => e.boardDate >= starts[0] && e.boardDate < endOf(starts[starts.length - 1]));
  const units = new Set(inRange.map(e => e.unit));
  const useBeads = units.size > 1;
  // An entry without its own goal (an older extra) uses the goal it was logged under.
  const ruleOf = e => e.rule || (row.revisions.find(r => r.revision === e.revision) || {}).rule || { beads: 1, perBead: 1, unit: 'times' };
  const value = e => (useBeads ? e.amount / gemWorth(normalizeRule(ruleOf(e))) : e.amount);
  const points = starts.map(s => ({ start: s, value: Math.round(inRange.filter(e => e.boardDate >= s && e.boardDate < endOf(s)).reduce((t, e) => t + value(e), 0) * 10) / 10 }));
  return { mode, unit: useBeads ? 'beads' : ([...units][0] || normalizeRule(row.revisions[row.revisions.length - 1].rule).unit), points };
}

/**
 * Routine progress today: steps in order; the current step is the first not done or skipped.
 * A checklist row is done only when every item is ticked for its period, so the routine
 * stays on it (showing its next item) until then. Any other row is done once logged today.
 */
export function routineProgress(routine, states, skipped = []) {
  // A row listed twice (only possible from a hand-made routine or backup) is one step.
  const steps = [...new Set(routine.rowIds)].map(id => states.find(s => s.row.id === id)).filter(s => s && !s.row.archived)
    .map(s => ({ id: s.row.id, name: s.row.name, done: s.items ? s.reached : (s.countedToday || s.reached), skipped: skipped.includes(s.row.id), state: s }));
  const current = steps.find(s => !s.done && !s.skipped) || null;
  return { steps, current, finished: !current, doneCount: steps.filter(s => s.done).length };
}

export function validateRoutines(list, rowIds) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) return ['The routines are damaged.'];
  const problems = [];
  const ids = new Set();
  list.forEach((r, i) => {
    if (!r || typeof r.id !== 'string' || !r.id || ids.has(r.id)) problems.push(`Routine ${i + 1} has no valid ID.`);
    else ids.add(r.id);
    if (!r || typeof r.name !== 'string' || !r.name.trim() || r.name.length > 40) problems.push(`Routine ${i + 1} needs a name of 40 characters or fewer.`);
    if (!r || !Array.isArray(r.rowIds) || r.rowIds.some(id => !rowIds.has(id))) problems.push(hw`Routine ${i + 1} refers to a row that is not in the backup.`);
    if (r && r.when !== undefined && r.when !== 'morning' && r.when !== 'evening') problems.push(`Routine ${i + 1} has an unknown time of day.`);
  });
  return problems;
}

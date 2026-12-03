// Build-up plans (pure): a goal that rises toward a target, one small step at a time, and only
// when it has been earned. A plan lives on its row as `row.plan`:
//   { target, pace, step, need, of, paused, reached, lastStep, decided, reachedCount }
// The goal itself is always the row's ordinary goal: a step is an ordinary new goal (a revision),
// so History keeps every goal the row ever had. Nothing here reads the clock or the device.
import { normalizeRule, goalOf, MAX_BEADS, MAX_PER_BEAD, isChecklist, revisionAt, pendingRevision, undoneIds } from './model.js';
import { addDays, localDate, periodAt, startOfDate, daysBetween, dateLabel } from './calendar.js';

/** How often the goal may step: the least number of days between two steps. */
export const PACES = {
  daily: { label: 'Every day', days: 1 },
  alternate: { label: 'Every other day', days: 2 },
  twice: { label: 'Twice a week', days: 3 },
  weekly: { label: 'Once a week', days: 7 },
};
// A step is earned when the goal was reached on at least PLAN_NEED of the last PLAN_OF days
// (weeks, for a weekly habit). One place to change the default; each plan stores its own.
export const PLAN_NEED = 2;
export const PLAN_OF = 3;
export const MAX_TARGET = 100000;
// The least real time between two steps on the fastest pace (longer paces add whole days).
export const MIN_STEP_GAP_MS = 6 * 3600000;

const isPosInt = n => Number.isInteger(n) && n > 0;

/** Habits that can have a plan: counted in amounts, every day or every week. */
export function planTakes(row, rule) {
  const r = normalizeRule(rule);
  return !row.todo && !isChecklist(r) && r.counting !== 'distinct-day' && (r.period === 'day' || r.period === 'week');
}

/** A small whole step, scaled to the goal: +1 under 10, +2 under 30, +5 under 80, then +10. */
export function defaultStep(goal) { return goal < 10 ? 1 : goal < 30 ? 2 : goal < 80 ? 5 : 10; }

/**
 * The rule for a goal of exactly `goal`. The amount per tap the person chose never changes, and
 * neither does the number of gems: each gem is worth an equal share of the goal, so reaching
 * the goal always fills the track and earns the same gems, whatever the goal has grown to.
 * The last tap logs what is left, as on any row.
 */
export function ruleForGoal(rule, goal) {
  const r = normalizeRule(rule);
  const out = { beads: r.beads, perBead: r.perBead, unit: r.unit, period: r.period, counting: r.counting };
  if (r.beads * r.perBead !== goal) out.goal = goal;
  return out;
}

/** Problems with a plan for a row whose goal is `goal` now; empty when it is fine. */
export function validatePlan(plan, goal) {
  const p = [];
  if (!plan || typeof plan !== 'object') return ['The plan is missing.'];
  if (!isPosInt(plan.target) || plan.target > MAX_TARGET) p.push('Choose a target as a whole number.');
  else if (!plan.reached && plan.target <= goal) p.push(`Choose a target above today’s goal of ${goal}.`);
  if (!PACES[plan.pace]) p.push('Choose how often the goal may step up.');
  if (!isPosInt(plan.step) || (isPosInt(plan.target) && plan.step > plan.target)) p.push('Choose a step as a whole number above zero.');
  if (!isPosInt(plan.need) || !isPosInt(plan.of) || plan.need > plan.of || plan.of > 7) p.push('The plan’s “good days” rule is damaged.');
  for (const k of ['paused', 'reached']) if (plan[k] !== undefined && typeof plan[k] !== 'boolean') p.push('The plan is damaged.');
  for (const k of ['lastStep', 'decided', 'since']) if (plan[k] !== undefined && plan[k] !== null && typeof plan[k] !== 'string') p.push('The plan is damaged.');
  if (plan.lastStepAt !== undefined && plan.lastStepAt !== null && !Number.isFinite(plan.lastStepAt)) p.push('The plan is damaged.');
  return [...new Set(p)];
}

/** A new plan with the defaults filled in. */
export function newPlan(goal, { target, pace = 'alternate', step } = {}) {
  return { target, pace, step: step || defaultStep(goal), need: PLAN_NEED, of: PLAN_OF, paused: false, reached: false, lastStep: null, decided: null };
}

const pausedOn = (row, from, to) => (row.pauses || []).some(p => p.from < to && (p.to === null || p.to === undefined || p.to > from));

/**
 * The last `count` finished periods before the one that contains `now` (days, or weeks for a
 * weekly habit): for each, whether that period's own goal was reached. A period the row was
 * paused in, or had not started in, is left out and does not count either way.
 */
export function recentPeriods(row, events, now, zone, count, undone = undoneIds(events)) {
  const cur = revisionAt(row, now);
  if (!cur) return [];
  const kind = normalizeRule(cur.rule).period;
  const today = localDate(now, zone);
  let start = periodAt(kind, now, zone, cur.revision).startDate;
  const out = [];
  for (let i = 0; i < count + 14 && out.length < count; i++) {
    const end = start;                                   // exclusive end of the earlier period
    start = kind === 'week' ? addDays(end, -7) : addDays(end, -1);
    const from = startOfDate(start, zone), to = startOfDate(end, zone);
    const rev = revisionAt(row, to - 1);
    if (!rev || normalizeRule(rev.rule).period !== kind) break;
    if (pausedOn(row, from, to)) continue;
    const key = periodAt(kind, from, zone, rev.revision).key;
    const total = events.filter(e => e.type === 'log' && e.rowId === row.id && e.revision === rev.revision && e.periodKey === key && !undone.has(e.id)).reduce((s, e) => s + e.amount, 0);
    out.push({ start, key, goal: goalOf(normalizeRule(rev.rule)), total, reached: total >= goalOf(normalizeRule(rev.rule)) });
  }
  return out;
}

/**
 * What a plan should do at instant `now`. It decides once for each period (`plan.decided` holds
 * the period it last decided for), so a reload, a replay or a second tab cannot step twice, and
 * a correction made later in an earlier period cannot change a step already taken.
 * Returns {action: 'none' | 'hold' | 'step', period, goal, newGoal, good, counted, reason}.
 */
export function planDecision(row, events, now, zone) {
  const plan = row.plan;
  const none = reason => ({ action: 'none', reason });
  if (!plan || row.archived || row.todo) return none('no plan');
  const rev = revisionAt(row, now);
  if (!rev) return none('not started');
  const rule = normalizeRule(rev.rule);
  if (!planTakes(row, rule)) return none('not a plan row');
  const goal = goalOf(rule);
  const period = periodAt(rule.period, now, zone, rev.revision);
  if (plan.paused || row.paused) return none('paused');
  if (plan.reached || goal >= plan.target) return none('reached');
  if (plan.decided === period.key) return none('decided');
  const base = { period, goal };
  const hold = reason => ({ ...base, action: 'hold', reason });
  // A goal change that is already waiting, or logs already made in this period: today's goal stays.
  if (pendingRevision(row, now)) return hold('a goal change is waiting');
  const undone = undoneIds(events);
  if (events.some(e => e.type === 'log' && e.rowId === row.id && e.periodKey === period.key && !undone.has(e.id))) return hold('already logged in this period');
  const today = localDate(now, zone);
  const gap = rule.period === 'week' ? Math.max(7, PACES[plan.pace].days) : PACES[plan.pace].days;
  if (plan.lastStep && daysBetween(plan.lastStep, today) < gap) return hold('pace');
  // Real time as well: changing the device's or the board's time zone cannot bring a second step early.
  if (Number.isFinite(plan.lastStepAt) && now - plan.lastStepAt < (gap - 1) * 86400000 + MIN_STEP_GAP_MS) return hold('pace');
  // After an ease-off or a goal changed by hand, only the days from then on count.
  const recent = recentPeriods(row, events, now, zone, plan.of, undone).filter(p => !plan.since || p.start >= plan.since);
  const good = recent.filter(p => p.reached).length;
  if (good < plan.need) return { ...hold('not earned yet'), good, counted: recent.length };
  return { ...base, action: 'step', newGoal: Math.min(plan.target, goal + plan.step), good, counted: recent.length, reason: 'earned' };
}

/**
 * What the card says about a plan: today's goal, the target, and what the next step needs.
 * The finish date is an estimate at the plan's pace with every step earned; it moves when a
 * goal holds, and it is always labelled as an estimate.
 */
export function planStatus(row, events, now, zone) {
  const plan = row.plan;
  const rev = plan && revisionAt(row, now);
  if (!plan || !rev) return null;
  const rule = normalizeRule(rev.rule);
  const goal = goalOf(rule);
  const unit = rule.period === 'week' ? 'week' : 'day';
  if (plan.reached || goal >= plan.target) return { goal, target: plan.target, state: 'reached', line: goal > plan.target ? `Past your target of ${plan.target}` : `Target reached: ${plan.target}` };
  if (plan.paused || row.paused) return { goal, target: plan.target, state: 'paused', line: `Target ${plan.target} · plan paused` };
  const recent = recentPeriods(row, events, now, zone, plan.of).filter(p => !plan.since || p.start >= plan.since);
  const cur = periodAt(rule.period, now, zone, rev.revision);
  const undone = undoneIds(events);
  const totalNow = events.filter(e => e.type === 'log' && e.rowId === row.id && e.revision === rev.revision && e.periodKey === cur.key && !undone.has(e.id)).reduce((s, e) => s + e.amount, 0);
  // Good periods among the most recent ones, counting this one once its goal is reached.
  const window = [...(totalNow >= goal ? [{ reached: true }] : []), ...recent].slice(0, plan.of);
  const good = window.filter(p => p.reached).length;
  const more = Math.max(0, plan.need - good);
  const stepsLeft = Math.ceil((plan.target - goal) / plan.step);
  const gap = rule.period === 'week' ? Math.max(7, PACES[plan.pace].days) : PACES[plan.pace].days;
  const eta = addDays(localDate(now, zone), stepsLeft * gap);
  // True for every pace: after a step, the next one can come no sooner than the pace allows.
  const today = localDate(now, zone);
  const soonest = plan.lastStep ? addDays(plan.lastStep, gap) : null;
  const waits = soonest && soonest > addDays(today, 1);
  const next = more > 0 ? `next step after ${more} more good ${unit}${more === 1 ? '' : 's'}`
    : waits ? `next step from ${dateLabel(soonest, zone)}, at this pace` : `next step on the next ${unit}, at this pace`;
  return { goal, target: plan.target, state: 'building', good, more, stepsLeft, eta,
    line: `Target ${plan.target} · ${next}`, estimate: `At this pace, about ${dateLabel(eta, zone)} (an estimate)` };
}

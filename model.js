// Bead Board M1: pure logic (no DOM, no storage). Shared by the app and the unit tests.

export const UNITS = {
  'reps': { label: 'reps', one: 'rep', many: 'reps' },
  'reps-per-side': { label: 'reps per side', one: 'rep per side', many: 'reps per side' },
  'times': { label: 'times', one: 'time', many: 'times' },
  'minutes': { label: 'minutes', one: 'minute', many: 'minutes' },
};

export const CATEGORIES = ['Workouts', 'Habits', 'Household'];
export const WORKOUT_GROUPS = ['Upper body', 'Lower body', 'Core', 'Full body'];
export const MAX_BEADS = 10;
export const MAX_PER_BEAD = 1000;

const isPosInt = n => Number.isInteger(n) && n > 0;

export function goalOf(rule) { return rule.beads * rule.perBead; }

export function unitWord(unit, n) {
  const u = UNITS[unit];
  return n === 1 ? u.one : u.many;
}

/** Returns a list of problems with a row's rule; empty when valid. */
export function validateRule(rule) {
  const problems = [];
  if (!rule || typeof rule !== 'object') return ['Missing rule'];
  if (!isPosInt(rule.beads) || rule.beads > MAX_BEADS) problems.push(`Beads must be a whole number from 1 to ${MAX_BEADS}.`);
  if (!isPosInt(rule.perBead) || rule.perBead > MAX_PER_BEAD) problems.push(`Amount per bead must be a whole number from 1 to ${MAX_PER_BEAD}.`);
  if (!UNITS[rule.unit]) problems.push('Choose a unit.');
  return problems;
}

/** Validates name and grouping; returns problems. */
export function validateRowMeta(meta) {
  const problems = [];
  const name = (meta.name || '').trim();
  if (!name) problems.push('Give the row a name.');
  if (name.length > 60) problems.push('Keep the name to 60 characters or fewer.');
  if (!CATEGORIES.includes(meta.category)) problems.push('Choose a category.');
  if (meta.category === 'Workouts' && meta.subgroup && !WORKOUT_GROUPS.includes(meta.subgroup)) problems.push('Choose a workout group.');
  return problems;
}

export function sameRule(a, b) {
  return a.beads === b.beads && a.perBead === b.perBead && a.unit === b.unit;
}

/** Set of log event ids that were reversed by an undo event. */
export function undoneIds(events) {
  const s = new Set();
  for (const e of events) if (e.type === 'undo') s.add(e.target);
  return s;
}

/** Live (not undone) log events for one row revision. */
export function liveLogs(events, rowId, revision) {
  const undone = undoneIds(events);
  return events.filter(e => e.type === 'log' && e.rowId === rowId && e.revision === revision && !undone.has(e.id));
}

export function totalFor(events, rowId, revision) {
  return liveLogs(events, rowId, revision).reduce((sum, e) => sum + e.amount, 0);
}

/** Fill fraction (0..1) for each bead from the exact total. */
export function beadFill(total, rule) {
  const out = [];
  for (let i = 0; i < rule.beads; i++) {
    const inBead = total - i * rule.perBead;
    out.push(Math.max(0, Math.min(1, inBead / rule.perBead)));
  }
  return out;
}

/** The preset tap amount: the usual increment, or what is left if smaller. 0 when done. */
export function presetAmount(total, rule) {
  return Math.max(0, Math.min(rule.perBead, goalOf(rule) - total));
}

export function presetLabel(amount, unit) {
  if (unit === 'reps') return `+${amount} ${amount === 1 ? 'rep' : 'reps'}`;
  if (unit === 'reps-per-side') return `+${amount} per side`;
  if (unit === 'minutes') return `+${amount} min`;
  return amount === 1 ? 'Log one' : `Log ${amount}`;
}

/** Plain-language explanation of what a tap does. */
export function explainRule(rule) {
  const goal = goalOf(rule);
  const each = rule.unit === 'times'
    ? (rule.perBead === 1 ? 'Each tap logs one time' : `Each tap logs ${rule.perBead} times`)
    : `Each tap logs ${rule.perBead} ${unitWord(rule.unit, rule.perBead)}`;
  return `${each}. Goal: ${goal} ${unitWord(rule.unit, goal)}.`;
}

export function progressText(total, rule) {
  const goal = goalOf(rule);
  const left = goal - total;
  const base = `${total} of ${goal} ${unitWord(rule.unit, goal)}`;
  return left > 0 ? `${base} · ${left} left` : `${base} · Goal reached`;
}

/** Why a log amount is not allowed, or null when it is. */
export function checkLogAmount(total, rule, amount) {
  if (!isPosInt(amount)) return 'Enter a whole number above zero.';
  const left = goalOf(rule) - total;
  if (left <= 0) return 'This row has reached its goal.';
  if (amount > left) return `Only ${left} ${unitWord(rule.unit, left)} left. Log ${left} or less.`;
  return null;
}

/** Rows in board order, grouped by category then workout subgroup. Archived rows excluded. */
export function groupRows(rows) {
  const active = rows.filter(r => !r.archived).sort((a, b) => a.order - b.order);
  const groups = [];
  const cats = [...CATEGORIES];
  for (const cat of cats) {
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
  return groups;
}

/**
 * Swap a row with its neighbour inside the same category/subgroup list.
 * Returns [{id, order}] updates, or [] when it cannot move.
 */
export function moveRow(rows, rowId, direction) {
  const row = rows.find(r => r.id === rowId);
  if (!row || row.archived) return [];
  const peers = rows
    .filter(r => !r.archived && r.category === row.category && (r.subgroup || null) === (row.subgroup || null))
    .sort((a, b) => a.order - b.order);
  const i = peers.findIndex(r => r.id === rowId);
  const j = direction === 'up' ? i - 1 : i + 1;
  if (j < 0 || j >= peers.length) return [];
  return [{ id: peers[i].id, order: peers[j].order }, { id: peers[j].id, order: peers[i].order }];
}

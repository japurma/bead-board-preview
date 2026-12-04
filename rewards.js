// Bead Board M3.5: fun and follow-through (pure). Every reward is computed from the saved,
// dated logs, so it rebuilds itself after an update, a restore or an Undo, and it never
// changes a logged count or history. The only stored reward input is the daily "today's
// three" picks (kv 'picks'), which is included in backups.
import { normalizeRule, goalOf, gemWorth, undoneIds, rowWeekReview, weekStartOf, revisionAt, boardOrder } from './model.js';
import { gw, hw, CLASSIC } from './words.js';
import { addDays, localDate, daysBetween } from './calendar.js';

export const JAR_SIZE = 50;

/**
 * Bead pictures: every bead earned places one square, and a full picture starts the next one.
 * Worked out from the bead total alone, so it follows Undo and corrections like the jar does.
 */
export function pictureProgress(beads, pictures, cells, firstCells = cells) {
  const n = Math.max(0, Math.floor(beads) || 0);
  if (firstCells === cells) {
    const finished = Math.floor(n / cells);
    return { index: finished % pictures, filled: n % cells, finished };
  }
  // A smaller first picture (`firstCells` squares), then the usual size; `cells` says the size of the one being filled.
  if (n < firstCells) return { index: 0, filled: n, finished: 0, cells: firstCells };
  const rest = n - firstCells, finished = 1 + Math.floor(rest / cells);
  return { index: finished % pictures, filled: rest % cells, finished, cells };
}
/**
 * Pictures of any sizes, one after another: `cellsAt(slot)` gives the squares of slot `slot`.
 * Returns how many are finished, how far the current one is filled, and its size.
 */
export function pictureWalk(beads, cellsAt) {
  let n = Math.max(0, Math.floor(beads) || 0), finished = 0;
  for (let c = cellsAt(0); n >= c; c = cellsAt(finished)) { n -= c; finished++; }
  return { finished, filled: n, cells: cellsAt(finished) };
}
/**
 * Which picture fills slot `slot` (0 is the first picture ever): the one chosen for that slot
 * (`choices` maps a slot to a picture key), or the usual order when none was chosen. `offset`
 * slots come before the usual order starts (a fixed first picture).
 */
export function pictureIndex(slot, keys, choices, offset = 0) {
  const i = choices && typeof choices === 'object' ? keys.indexOf(choices[slot]) : -1;
  return i >= 0 ? i : Math.max(0, slot - offset) % keys.length;
}
export const WELCOME_GAP_DAYS = 3;

export const FUN_FEATURES = {
  celebrate: gw('Bead bounce and celebrations'),
  jar: gw('Bead jar and shelf'),
  styles: gw('Bead styles'),
  badges: 'Milestone badges',
  weeks: 'Weeks on track',
  three: 'Today’s three',
  welcome: 'Welcome-back bonus',
  recap: 'Weekly recap card',
  quick: hw('Quick-log strip (most-used rows)'),
  bests: 'Personal bests',
  charts: 'Progress charts in History',
  routines: 'Routines',
};
export function funOn(settings, key) {
  const f = (settings && settings.fun) || {};
  return f[key] !== false; // every fun feature is on unless turned off
}

// The two switches that earn bonus beads.
export const BONUS_KEYS = ['welcome', 'three'];
/**
 * A bonus switched off before switch-off dates were kept has no date, so it would keep
 * earning (review J1). Returns settings with today stamped for each such bonus (earlier beads
 * stay, new ones stop), or null when nothing needs stamping.
 */
export function stampFunOff(settings, today) {
  const s = settings || {};
  const missing = BONUS_KEYS.filter(k => s.fun && s.fun[k] === false && !(s.funOff && s.funOff[k]));
  if (!missing.length) return null;
  return { ...s, funOff: { ...(s.funOff || {}), ...Object.fromEntries(missing.map(k => [k, today])) } };
}

export const BEAD_STYLES = [
  { key: 'classic', name: 'Classic', need: 0 },
  { key: 'sunrise', name: 'Sunrise', need: 25 },
  { key: 'ocean', name: 'Ocean', need: 100 },
  { key: 'forest', name: 'Forest', need: 250 },
  { key: 'galaxy', name: 'Galaxy', need: 500 },
];

// Seasonal styles: unlocked by logging anything during that season, then kept.
export const SEASONS = [
  { key: 'winter', name: 'Winter', months: [12, 1, 2], hint: 'Dec–Feb' },
  { key: 'spring', name: 'Spring', months: [3, 4, 5], hint: 'Mar–May' },
  { key: 'summer', name: 'Summer', months: [6, 7, 8], hint: 'Jun–Aug' },
  { key: 'autumn', name: 'Autumn', months: [9, 10, 11], hint: 'Sep–Nov' },
];

const BADGES = [
  { key: 'first-log', name: gw('First bead'), desc: 'Logged your first action', test: m => m.logs >= 1 },
  { key: 'logs-10', name: 'Ten taps', desc: '10 logs', test: m => m.logs >= 10 },
  { key: 'logs-100', name: 'Hundred taps', desc: '100 logs', test: m => m.logs >= 100 },
  { key: 'beads-50', name: 'Handful', desc: gw('50 beads earned'), test: m => m.beads >= 50 },
  { key: 'beads-250', name: 'Bowlful', desc: gw('250 beads earned'), test: m => m.beads >= 250 },
  { key: 'goal-1', name: 'Goal!', desc: 'Reached a goal', test: m => m.goals >= 1 },
  { key: 'goal-10', name: 'Ten goals', desc: 'Reached 10 goals', test: m => m.goals >= 10 },
  { key: 'goal-50', name: 'Fifty goals', desc: 'Reached 50 goals', test: m => m.goals >= 50 },
  { key: 'days-7', name: 'Seven days', desc: 'Logged on 7 different days', test: m => m.days >= 7 },
  { key: 'days-30', name: 'Thirty days', desc: 'Logged on 30 different days', test: m => m.days >= 30 },
  { key: 'week-1', name: 'On track', desc: 'A week on track', test: m => m.weeksOnTrack >= 1 },
  { key: 'week-4', name: 'Four good weeks', desc: '4 weeks on track', test: m => m.weeksOnTrack >= 4 },
  { key: 'jar-1', name: 'Full jar', desc: gw('Filled a bead jar'), test: m => m.beads >= JAR_SIZE },
  { key: 'comeback', name: 'Welcome back', desc: 'Came back after a break', test: m => m.welcomeBonus >= 1 },
  { key: 'target-1', name: 'Target reached', desc: 'Built a habit up to its target', test: m => m.targets >= 1 },
];

/** Surviving logs with their bead value (amount ÷ amount per bead, under the log's own rule). */
function liveWithBeads(rows, events, undone) {
  const byId = new Map(rows.map(r => [r.id, r]));
  const out = [];
  for (const e of events) {
    if (e.type !== 'log' || undone.has(e.id)) continue;
    const row = byId.get(e.rowId);
    const rev = row && row.revisions.find(r => r.revision === e.revision);
    const rule = normalizeRule(e.rule || (rev && rev.rule) || { beads: 1, perBead: 1, unit: 'times' });
    out.push({ e, row, rule, beads: e.amount / gemWorth(rule), date: e.boardDate });
  }
  return out;
}

/** Days on which a welcome-back bonus was earned: first log after 3+ quiet days (G8). */
export function welcomeBonusDates(dates) {
  const sorted = [...new Set(dates)].sort();
  const out = [];
  for (let i = 1; i < sorted.length; i++) if (daysBetween(sorted[i - 1], sorted[i]) - 1 >= WELCOME_GAP_DAYS) out.push(sorted[i]);
  return out;
}

/** Today's three for a date: stored picks, or new suggestions from Ready now (quick wins first). */
export function suggestThree(states) {
  const ready = states.filter(s => s.ready && !s.row.archived && !s.row.todo);
  const order = new Map(boardOrder(states.map(s => s.row)).map((r, i) => [r.id, i]));
  return ready
    .sort((a, b) => (b.row.pinned ? 1 : 0) - (a.row.pinned ? 1 : 0) || a.beadsLeft - b.beadsLeft || order.get(a.row.id) - order.get(b.row.id))
    .slice(0, 3).map(s => s.row.id);
}

export function threeStatus(picks, date, live) {
  const ids = (picks && picks[date]) || [];
  const done = ids.filter(id => live.some(x => x.e.rowId === id && x.date === date));
  return { date, ids, done, complete: ids.length > 0 && done.length === ids.length };
}

/** Bonus beads from today's three: one for each date whose picks (up to three) were all logged. */
function threeBonusDates(picks, live) {
  return Object.keys(picks || {}).filter(d => threeStatus(picks, d, live).complete);
}

/**
 * Forgiving weeks on track. A finished week counts when at least half of its weekly-measurable
 * goals were hit, rounded down and at least one (see below; review m4.9 N1). Effort counts, not only full goals: a daily row is hit by any effort (a tick,
 * one set) on 3 days of the week; a weekly row by about two thirds of its goal. A week a row only
 * partly had (it started mid-week, or was paused some days) asks for that share. A week with no
 * logs is a rest week and a missed week doesn't count; neither resets the total.
 *
 * Pre-wife audit (m4.7): a week counts when at least half of the goals it had were met, rounded
 * down and at least one (6 of 12, 1 of 3). The board's first week, when it started after Monday,
 * is never a miss: it counts only if it was on track, otherwise it is left out.
 */
export const TRACK_DAYS = 3;
export const TRACK_SHARE = 2 / 3;
export function weeksOnTrack(rows, events, today, zone) {
  const undone = undoneIds(events);
  const live = events.filter(e => e.type === 'log' && !undone.has(e.id));
  const result = { total: 0, weeks: [], thisWeek: null };
  if (!live.length) return result;
  const first = weekStartOf(live.reduce((m, e) => (e.boardDate < m ? e.boardDate : m), live[0].boardDate));
  const thisWeek = weekStartOf(today);
  const starts = rows.filter(r => r.revisions && r.revisions.length).map(r => localDate(Math.max(0, Math.min(...r.revisions.map(x => x.effectiveFrom))), zone));
  const boardStart = starts.length ? starts.reduce((m, d) => (d < m ? d : m)) : first;
  for (let w = first; w <= thisWeek; w = addDays(w, 7)) {
    const end = addDays(w, 7);
    const hasLogs = live.some(e => e.boardDate >= w && e.boardDate < end);
    let n = 0, hits = 0;
    for (const row of rows) {
      const firstStart = localDate(Math.max(0, Math.min(...row.revisions.map(r => r.effectiveFrom))), zone);
      if (firstStart >= end) continue;
      const pausedAll = (row.pauses || []).some(p => p.from <= Date.parse(w + 'T00:00:00Z') - 14 * 3600000 && (p.to === null || p.to >= Date.parse(end + 'T00:00:00Z') + 14 * 3600000));
      if (pausedAll) continue;
      const ref = revisionAt(row, Date.parse(addDays(end, -1) + 'T12:00:00Z'));
      if (!ref) continue;
      const rule = normalizeRule(ref.rule);
      if (rule.period !== 'day' && rule.period !== 'week') continue;
      if (row.archived && !live.some(e => e.rowId === row.id && e.boardDate >= w && e.boardDate < end)) continue;
      const rv = rowWeekReview(row, events, w, w === thisWeek ? today : addDays(w, 6), zone, undone);
      // The days this row had this week: not before it started, not paused (G4). The current week
      // counts its whole length, so it shows what is still to do.
      const had = rv.strip.filter(c => !c.before && !c.paused).length;
      if (had === 0) continue;
      const share = had / 7;
      n++;
      if (rule.period === 'day') {
        const effortDays = rv.strip.filter(c => !c.before && c.amount > 0).length;
        if (effortDays >= Math.max(1, Math.ceil(TRACK_DAYS * share))) hits++;
      } else {
        const done = rule.counting === 'distinct-day' ? rv.strip.filter(c => c.amount > 0).length : rv.strip.reduce((s, c) => s + c.amount, 0);
        if (rv.state === 'complete' || done >= Math.max(1, Math.ceil(goalOf(rule) * TRACK_SHARE * share))) hits++;
      }
    }
    const onTrack = hasLogs && n > 0 && hits >= Math.max(1, Math.floor(n / 2));
    const entry = { week: w, n, hits, onTrack, rest: !hasLogs };
    const partialFirst = w === weekStartOf(boardStart) && boardStart > w;
    if (w === thisWeek) result.thisWeek = entry;
    else if (partialFirst && !onTrack) continue;   // the first part-week is never a miss
    else { result.weeks.push(entry); if (onTrack) result.total++; }
  }
  return result;
}

/**
 * All rewards at once. Light enough for every render except `weeks`, which callers pass in
 * (from weeksOnTrack) when they need badges that depend on it.
 */
/** Gems earned by logs dated from `from` up to, not including, `to` (whole gems; bonuses are counted apart). */
export function gemsBetween({ rows, events }, from, to) {
  const sum = liveWithBeads(rows, events, undoneIds(events)).filter(x => x.date >= from && x.date < to).reduce((s, x) => s + x.beads, 0);
  return Math.floor(sum + 1e-9);
}

export function computeRewards({ rows, events, kv }, today, zone, weeks = null) {
  const undone = undoneIds(events);
  const live = liveWithBeads(rows, events, undone);
  const logBeads = live.reduce((s, x) => s + x.beads, 0);
  const welcome = welcomeBonusDates(live.map(x => x.date));
  const threeDates = threeBonusDates(kv.picks, live);
  const s = kv.settings || {};
  // A switched-off bonus earns nothing new, but beads earned before it was switched off stay
  // (review H4). Older boards switched off before this rule have no date and simply keep all.
  const off = s.funOff || {};
  const kept = (key, dates) => (funOn(s, key) ? dates : off[key] ? dates.filter(d => d <= off[key]) : dates);
  const bonus = kept('welcome', welcome).length + kept('three', threeDates).length;
  const beads = Math.floor(logBeads + 1e-9) + bonus;
  // Goals reached: each (row, goal revision, period) whose surviving total met the goal.
  const groups = new Map();
  for (const x of live) {
    const k = `${x.e.rowId}|${x.e.revision}|${x.e.periodKey || 'once:' + x.e.revision}`;
    const g = groups.get(k) || { total: 0, rule: x.rule, todo: !!(x.row && x.row.todo) };
    g.total += x.e.amount;
    groups.set(k, g);
  }
  // Deep demo fix 10 (PM, 2026-12-03): the habit badges (taps, goals, days) count habits only. A
  // finished task still puts its gem in the jar, but it is not a "goal" and earns no habit badge.
  let goals = 0;
  // The classic look keeps counting tasks as before.
  for (const g of groups.values()) if (g.total >= goalOf(g.rule) && (CLASSIC || !g.todo)) goals++;
  const habit = CLASSIC ? live : live.filter(x => !(x.row && x.row.todo));
  const metrics = {
    logs: habit.length, beads, goals, days: new Set(habit.map(x => x.date)).size,
    weeksOnTrack: weeks ? weeks.total : 0, welcomeBonus: welcome.length,
    // Build-up targets reached, counted on the plans themselves (a plan keeps its count when eased off).
    targets: rows.reduce((s, r) => s + (r.plan && Number.isInteger(r.plan.reachedCount) ? r.plan.reachedCount : 0), 0),
  };
  return {
    beads, logBeads: Math.floor(logBeads + 1e-9), bonus, welcomeDates: welcome, threeDates,
    bonusDates: [...kept('welcome', welcome), ...kept('three', threeDates)],
    jars: Math.floor(beads / JAR_SIZE), inJar: beads % JAR_SIZE,
    styles: [
      ...BEAD_STYLES.map(st => ({ ...st, unlocked: beads >= st.need })),
      ...SEASONS.map(se => ({ key: se.key, name: se.name, need: null, season: se.hint,
        unlocked: live.some(x => se.months.includes(Number(x.date.slice(5, 7)))) })),
    ],
    badges: BADGES.filter(b => weeks || !b.key.startsWith('week')).map(b => ({ key: b.key, name: b.name, desc: b.desc, earned: b.test(metrics) })),
    three: threeStatus(kv.picks, today, live),
    metrics,
  };
}

/** The bead style to show: the chosen one if unlocked, otherwise Classic. */
export function activeStyle(settings, rewards) {
  const want = (settings && settings.beadStyle) || 'classic';
  const st = rewards.styles.find(x => x.key === want);
  return st && st.unlocked ? want : 'classic';
}

// Bead Board M2: calendar windows in the board time zone (pure, no DOM, no storage).
// Frozen defaults (plan, 2026-12-01): the board zone is set from the device when the board
// is created and then stays fixed (travel and device-zone changes do not move it); weeks
// start on Monday. Windows include their start and exclude their next boundary. A day starts
// at the first instant of its local date, so daylight-saving days can be 23 or 25 hours.

export const WEEK_START = 'monday';

const fmtCache = new Map();
function formatter(zone) {
  let f = fmtCache.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    fmtCache.set(zone, f);
  }
  return f;
}

export function deviceZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
}

export function isValidZone(zone) {
  if (typeof zone !== 'string' || !zone) return false;
  try { formatter(zone).format(0); return true; } catch { return false; }
}

/** Wall-clock parts of instant t (ms) in zone. */
export function partsIn(t, zone) {
  const p = {};
  for (const { type, value } of formatter(zone).formatToParts(new Date(t))) p[type] = value;
  return { y: +p.year, m: +p.month, d: +p.day, H: +p.hour, M: +p.minute, S: +p.second };
}

const pad = n => String(n).padStart(2, '0');
export const dateKey = (y, m, d) => `${String(y).padStart(4, '0')}-${pad(m)}-${pad(d)}`;
const splitKey = key => key.split('-').map(Number);
const keyToUtcDay = key => { const [y, m, d] = splitKey(key); return Date.UTC(y, m - 1, d) / 86400000; };
const utcDayToKey = n => { const dt = new Date(n * 86400000); return dateKey(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()); };

/** Local board date (YYYY-MM-DD) of instant t. */
export function localDate(t, zone) { const p = partsIn(t, zone); return dateKey(p.y, p.m, p.d); }
export function addDays(key, n) { return utcDayToKey(keyToUtcDay(key) + n); }
/** Number of dates from a (inclusive) to b (exclusive). */
export function daysBetween(a, b) { return keyToUtcDay(b) - keyToUtcDay(a); }
/** ISO weekday, Monday = 1 … Sunday = 7. */
export function weekday(key) { const w = new Date(keyToUtcDay(key) * 86400000).getUTCDay(); return w === 0 ? 7 : w; }

const startCache = new Map();
/** First instant (ms) whose local date in zone is on or after the date key. */
export function startOfDate(key, zone) {
  const ck = zone + '|' + key;
  if (startCache.has(ck)) return startCache.get(ck);
  const [y, m, d] = splitKey(key);
  const reached = t => localDate(t, zone) >= key;
  // Step through the possible offsets (UTC-14 … UTC+14) in 15-minute steps, then refine to the second.
  const step = 15 * 60000;
  let lo = Date.UTC(y, m - 1, d) - 15 * 3600000;
  while (!reached(lo + step)) lo += step;
  let hi = lo + step;
  while (hi - lo > 1000) { const mid = lo + Math.floor((hi - lo) / 2000) * 1000; if (reached(mid)) hi = mid; else lo = mid; }
  if (startCache.size > 2000) startCache.clear();
  startCache.set(ck, hi);
  return hi;
}

/** Minutes the zone is ahead of UTC at instant t (Chicago in winter: -360). */
export function offsetAt(t, zone) {
  const p = partsIn(t, zone);
  return Math.round((Date.UTC(p.y, p.m - 1, p.d, p.H, p.M, p.S) - Math.floor(t / 1000) * 1000) / 60000);
}

export const isDateKey = key => typeof key === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(key) && utcDayToKey(keyToUtcDay(key)) === key;
export const isClockTime = v => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/** Days ahead a suggestion lands when its day has just passed but its season is still on. */
export const SEASON_SOON_DAYS = 7;
/**
 * m4.27 (fresh-eyes 2, PM decision 2): the suggested day for a yearly job with a usual month and day
 * ("12-01") and the last day its season is still on (`until`, same year). This year's day if it is
 * still ahead; a day within the next week if it has passed but the season is still on (Holiday cards
 * on Dec 5 → Dec 12, never after `until`); otherwise next year's day.
 */
export function seasonDate(md, until, today) {
  const y = Number(today.slice(0, 4));
  const day = `${y}-${md}`;
  if (day >= today) return day;
  const end = until && `${y}-${until}` >= day ? `${y}-${until}` : null;
  if (end && today <= end) { const soon = addDays(today, SEASON_SOON_DAYS); return soon < end ? soon : end; }
  return `${y + 1}-${md}`;
}

/**
 * The instant (ms) of a wall-clock date and time ("YYYY-MM-DD", "HH:MM") in zone. A time that
 * happens twice (clocks going back) means the first one; a time that never happens (clocks
 * going forward) moves forward by the size of the jump, as phone calendars do.
 */
export function zonedTime(date, time, zone) {
  const [y, m, d] = splitKey(date);
  const [H, M] = time.split(':').map(Number);
  const wall = Date.UTC(y, m - 1, d, H, M);
  const before = offsetAt(wall - 86400000, zone), after = offsetAt(wall + 86400000, zone);
  const fits = [...new Set([before, after])].map(o => wall - o * 60000).filter(t => offsetAt(t, zone) * 60000 === wall - t);
  return fits.length ? Math.min(...fits) : wall - before * 60000;
}

export const PERIOD_KINDS =['once', 'day', 'week', 'month', 'quarter'];

/** Calendar date window [startDate, endDate) of the given kind containing date key. */
export function windowDates(kind, key) {
  const [y, m] = splitKey(key);
  if (kind === 'day') return { startDate: key, endDate: addDays(key, 1) };
  if (kind === 'week') { const s = addDays(key, 1 - weekday(key)); return { startDate: s, endDate: addDays(s, 7) }; }
  if (kind === 'month') {
    const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
    return { startDate: dateKey(y, m, 1), endDate: dateKey(ny, nm, 1) };
  }
  if (kind === 'quarter') {
    const qm = Math.floor((m - 1) / 3) * 3 + 1;
    const ny = qm === 10 ? y + 1 : y, nm = qm === 10 ? 1 : qm + 3;
    return { startDate: dateKey(y, qm, 1), endDate: dateKey(ny, nm, 1) };
  }
  throw new Error('Unknown period ' + kind);
}

/**
 * The period of a rule that contains instant t.
 * One-time rows have a single open-ended period keyed by their revision.
 */
export function periodAt(kind, t, zone, revision = 1) {
  if (kind === 'once') return { kind, key: 'once:' + revision, start: -Infinity, end: Infinity, startDate: null, endDate: null };
  const { startDate, endDate } = windowDates(kind, localDate(t, zone));
  return {
    kind, key: kind[0] + ':' + startDate, startDate, endDate,
    start: startOfDate(startDate, zone), end: startOfDate(endDate, zone),
  };
}

/** Dates in [fromDate, period end) that actually exist (a skipped date has zero eligible days). */
export function daysLeftIn(period, fromDate, zone) {
  if (!period.endDate) return Infinity;
  let n = 0;
  for (let k = fromDate; k < period.endDate; k = addDays(k, 1)) {
    if (startOfDate(k, zone) < startOfDate(addDays(k, 1), zone) && localDate(startOfDate(k, zone), zone) === k) n++;
  }
  return n;
}

const labelCache = new Map();
function labelFmt(zone, opts) {
  const k = zone + JSON.stringify(opts);
  if (!labelCache.has(k)) labelCache.set(k, new Intl.DateTimeFormat('en-US', { timeZone: zone, ...opts }));
  return labelCache.get(k);
}
/** "Mon, Dec 7" for a date key. */
export function dateLabel(key, zone) {
  return labelFmt(zone, { weekday: 'short', month: 'short', day: 'numeric' }).format(startOfDate(key, zone));
}
/** "Dec 1, 2026, 7:05 PM" for an instant, in the board zone. */
export function instantLabel(t, zone) {
  return labelFmt(zone, { dateStyle: 'medium', timeStyle: 'short' }).format(t);
}

// m4.17 (Countdowns): Dates worth remembering, worked out from the stored list (pure).
// A Date is yearly (a birthday, an anniversary, a holiday) or one time (a trip). It is never
// "done" and never overdue: it counts down, shows on its day, and a yearly one rolls on by itself.
import { addDays, daysBetween, isDateKey } from './calendar.js';

const pad = n => String(n).padStart(2, '0');
const isLeap = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const daysIn = (y, m) => [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
/** Sunday 0 … Saturday 6 for a date key. */
export const dayOfWeek = key => new Date(`${key}T00:00:00Z`).getUTCDay();

/** Build M: the nth (1–4, or -1 for the last) weekday (0 = Sunday) of a month, as a date key. */
export function nthWeekday(year, month, nth, weekday) {
  if (nth === -1) {
    const last = `${year}-${pad(month)}-${pad(daysIn(year, month))}`;
    return addDays(last, -((dayOfWeek(last) - weekday + 7) % 7));
  }
  const first = `${year}-${pad(month)}-01`;
  return addDays(first, ((weekday - dayOfWeek(first) + 7) % 7) + 7 * (nth - 1));
}

const ORD = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', '-1': 'last' };
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "Second Sunday in May". */
export const ruleWords = r => `${ORD[r.nth][0].toUpperCase()}${ORD[r.nth].slice(1)} ${WEEKDAYS[r.weekday]} in ${MONTHS[r.month - 1]}`;
/** The rule a date key matches: its weekday and which one of the month it is ("the second Sunday"). */
export function ruleOf(key) {
  const day = Number(key.slice(8));
  // The 29th–31st is always the last of its weekday in that month.
  return { month: Number(key.slice(5, 7)), nth: day > 28 ? -1 : Math.ceil(day / 7), weekday: dayOfWeek(key) };
}

/** The Date's day in a given year (Feb 29 falls on Feb 28 in other years). */
export function occurrenceIn(d, year) {
  if (d.rule) return nthWeekday(year, d.rule.month, d.rule.nth, d.rule.weekday);
  const m = Number(d.date.slice(5, 7)), day = Number(d.date.slice(8));
  return `${year}-${pad(m)}-${pad(Math.min(day, daysIn(year, m)))}`;
}

/** The next time it comes, today included: a one-time Date keeps its own day (which may have passed). */
export function nextOccurrence(d, today) {
  if (d.repeat !== 'yearly') return d.date;
  const y = Number(today.slice(0, 4));
  const now = occurrenceIn(d, y);
  return now >= today ? now : occurrenceIn(d, y + 1);
}

/** Days to go (0 on the day, negative once a one-time Date has passed). */
export const daysTo = (d, today) => daysBetween(today, nextOccurrence(d, today));

/** "21 days", "Tomorrow", "Today". */
export const daysWords = n => (n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `${n} days`);

/** Every Date with its next day and days to go, soonest first; passed one-time Dates last, under Past. */
export function datesBySoonest(list, today) {
  const all = (Array.isArray(list) ? list : []).map(d => ({ d, on: nextOccurrence(d, today), days: daysTo(d, today) }));
  const coming = all.filter(x => x.days >= 0).sort((a, b) => a.days - b.days || a.d.title.localeCompare(b.d.title));
  const past = all.filter(x => x.days < 0).sort((a, b) => b.days - a.days);
  return { coming, past };
}

export const SLIM_DAYS = 100;
/**
 * The slim line on Habits: the nearest Date in the next 100 days (a pinned one shows from further
 * out), and how many more are coming in that time. null when there is none.
 */
export function slimLine(list, today) {
  const { coming } = datesBySoonest(list, today);
  const near = coming.filter(x => x.days <= SLIM_DAYS || x.d.pinned);
  if (!near.length) return null;
  const pinned = near.find(x => x.d.pinned && x.days > 0);
  const first = near.find(x => x.days > 0) || near[0];
  const top = first.days <= SLIM_DAYS ? first : pinned || first;
  return { ...top, more: near.filter(x => x !== top && x.days > 0).length };
}

/** Today's Dates, for the warm card on Habits. */
export const datesToday = (list, today) => datesBySoonest(list, today).coming.filter(x => x.days === 0);

/**
 * Heads-up day: a Date with a heads-up whose day is that many days away or closer (not today),
 * and not already handled this year ("Got it" or "Make it a task" record the year of its day).
 */
export function headsUpDue(list, today) {
  return datesBySoonest(list, today).coming.filter(x => x.d.headsUp > 0 && x.days > 0 && x.days <= x.d.headsUp
    && x.d.headsUpYear !== Number(x.on.slice(0, 4)));
}

/** One-time Dates that passed more than 30 days ago are removed. */
export const PAST_KEEP_DAYS = 30;
export const prunePast = (list, today) => (Array.isArray(list) ? list.filter(d => d.repeat === 'yearly' || !isDateKey(d.date) || daysBetween(d.date, today) <= PAST_KEEP_DAYS) : []);

/** The task "Make it a task" adds: "Get Mom’s gift" for a birthday, "Plan: …" otherwise; due in 3 days (never after the day). */
export function prepTask(d, today) {
  const on = nextOccurrence(d, today);
  const who = d.title.replace(/[’']s (birthday|bday)$/i, '').trim();
  const name = d.kind === 'birthday' && who !== d.title ? `Get ${who}’s gift` : d.kind === 'birthday' ? 'Get a birthday gift' : `Get ready for ${d.title}`;
  const due = addDays(today, 3) < on ? addDays(today, 3) : addDays(on, -1) >= today ? addDays(on, -1) : today;
  return { name: name.slice(0, 60), due };
}

/** The kinds a new Date can start from, with what each fills in. */
export const DATE_CHIPS = [
  { kind: 'birthday', label: 'Birthday', repeat: 'yearly', headsUp: 7, placeholder: 'Mom’s birthday' },
  { kind: 'anniversary', label: 'Anniversary', repeat: 'yearly', headsUp: 7, placeholder: 'Our anniversary' },
  { kind: 'countdown', label: 'Trip', repeat: 'once', headsUp: 0, placeholder: 'Beach trip' },
  { kind: 'other', label: 'Event', repeat: 'once', headsUp: 0, placeholder: 'Concert' },
];

// ---------- Holiday suggestions (m4.18) ----------
// Built into the app: nothing is looked up online. US holidays to start with, so the switch starts on
// only when the board's time zone is in the US.
// m4.26 (pack sweep F17, John 12-05): only the holidays marked `ask` show a card unasked. The others
// (Valentine's, Mother's and Father's Day, Christmas) wait in the "Holidays" list inside Dates: a
// Mother's or Father's Day prompt can hurt after a loss, and not everyone keeps Christmas.
export const HOLIDAYS = [
  { key: 'newyear', title: 'New Year’s Day', date: '01-01', headsUp: 0, ask: true },
  { key: 'valentines', title: 'Valentine’s Day', date: '02-14', headsUp: 7 },
  { key: 'mothers', title: 'Mother’s Day', rule: { month: 5, nth: 2, weekday: 0 }, headsUp: 7 },
  { key: 'fathers', title: 'Father’s Day', rule: { month: 6, nth: 3, weekday: 0 }, headsUp: 7 },
  { key: 'july4', title: 'July 4', date: '07-04', headsUp: 0, ask: true },
  { key: 'halloween', title: 'Halloween', date: '10-31', headsUp: 7, ask: true },
  { key: 'thanksgiving', title: 'Thanksgiving', rule: { month: 11, nth: 4, weekday: 4 }, headsUp: 7, ask: true },
  { key: 'christmas', title: 'Christmas', date: '12-25', headsUp: 14 },
];
export const CARD_FROM_DAYS = 42;
export const CARD_TO_DAYS = 7;
export const CARD_MAX_SHOWS = 3;
export const FIRST_DAYS_QUIET = 7;
const US_ZONES = new Set(['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'America/Juneau',
  'America/Sitka', 'America/Nome', 'America/Yakutat', 'America/Metlakatla', 'America/Adak', 'America/Boise', 'America/Detroit', 'America/Menominee', 'Pacific/Honolulu',
  'America/Puerto_Rico', 'US/Eastern', 'US/Central', 'US/Mountain', 'US/Pacific', 'US/Alaska', 'US/Hawaii', 'US/Arizona']);
export const usZone = z => typeof z === 'string' && (US_ZONES.has(z) || /^America\/(Indiana|Kentucky|North_Dakota)\//.test(z));
/** The switch: as set in Settings, or on by default only in a US time zone. */
export const holidaysOn = (settings, zone) => (settings && typeof settings.holidays === 'boolean' ? settings.holidays : usZone(zone));

/** A holiday as a Date (yearly, with its rule when it has one), on its next day from today. */
export function holidayDate(hol, today) {
  const d = { title: hol.title, kind: 'holiday', holiday: hol.key, repeat: 'yearly', headsUp: hol.headsUp, pinned: false,
    date: hol.rule ? nthWeekday(Number(today.slice(0, 4)), hol.rule.month, hol.rule.nth, hol.rule.weekday) : `${today.slice(0, 4)}-${hol.date}`, ...(hol.rule ? { rule: { ...hol.rule } } : {}) };
  d.date = nextOccurrence(d, today);
  return d;
}

/**
 * The one holiday card for today, or null. One at a time, nearest first, from 6 weeks to 1 week before;
 * not one already among the Dates, not one answered "Not this year" (or shown 3 days unanswered) for that
 * year, never in the board's first 7 days, and none on a day another card was answered.
 * `shows` is {"christmas:2026": {n, last}}; `answeredOn` is the date of the last answer.
 */
export function holidayCard({ dates, holidayNo, shows, answeredOn, today, since, on }) {
  if (!on) return null;
  if (!since || daysBetween(since, today) < FIRST_DAYS_QUIET) return null;
  if (answeredOn === today) return null;
  const have = new Set((Array.isArray(dates) ? dates : []).map(d => d.holiday).filter(Boolean));
  const no = holidayNo && typeof holidayNo === 'object' ? holidayNo : {};
  const seen = shows && typeof shows === 'object' ? shows : {};
  const cand = HOLIDAYS.filter(hol => hol.ask).map(hol => ({ hol, d: holidayDate(hol, today) })).map(x => ({ ...x, days: daysBetween(today, x.d.date), year: Number(x.d.date.slice(0, 4)) }))
    .filter(x => x.days <= CARD_FROM_DAYS && x.days >= CARD_TO_DAYS && !have.has(x.hol.key) && no[x.hol.key] !== x.year)
    .filter(x => { const s = seen[`${x.hol.key}:${x.year}`]; return !s || s.n < CARD_MAX_SHOWS || s.last === today; })
    .sort((a, b) => a.days - b.days);
  return cand[0] || null;
}

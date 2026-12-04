// Bead Board quick tasks: dates, Coming up, Tomorrow, repeat-after-done and task links (pure).
// A to-do is a one-time row marked `todo: true` (see model.js). Optional fields on the row:
//   due      {date:'YYYY-MM-DD', time:'HH:MM'|null, seq}  when it is due, in the board's zone
//   showDays whole number 0–30: how many days before its date it enters Ready now (default 1)
//   showFrom 'YYYY-MM-DD': set by "Tomorrow"; it stays out of Ready now until that day
//   repeat   {every: 1–365, unit:'days'|'weeks'}: finishing it schedules the next one
//   moves    [{id, at, to, fromDue, fromShow, undone?}]: the "Tomorrow" taps, kept as history
//   spawnedBy the ID of the log that scheduled this occurrence (repeat-after-done)
//   doneHidden true once a finished to-do was removed from the Done list (its log and bead stay)
// Everything about days uses board dates, so daylight saving and midnight are handled by
// calendar.js: a day is a calendar date, never 24 hours.
import { validateDue, TODO_RULE, TODO_CATEGORY, MAX_TODO_TITLE } from './model.js';
import { addDays, daysBetween, dateLabel, isDateKey, isClockTime } from './calendar.js';
import { APP_TITLE } from './words.js';
import { IS_PREVIEW } from './channel.js';
import { nthWeekday } from './dates.js';

export const DEFAULT_SHOW_DAYS = 1;
export const MAX_SHOW_DAYS = 30;
export const SHOW_CHOICES = [0, 1, 2, 3, 7, 14];
export const MAX_MOVES = 20;
// Days and weeks are counted in days; months and years are calendar months ("every 6 months"):
// Jan 31 plus one month is the last day of February. Dates are calendar dates, so daylight
// saving never shifts them.
export const REPEAT_UNITS = { days: 1, weeks: 7 };
export const MONTH_UNITS = { months: 1, years: 12 };
export const MAX_REPEAT = 365;
export const REPEAT_MAX = { days: MAX_REPEAT, weeks: 104, months: 60, years: 10 };
const UNIT_WORDS = { days: ['day', 'days'], weeks: ['week', 'weeks'], months: ['month', 'months'], years: ['year', 'years'] };

/**
 * A calendar date `n` months later, kept to the month's last day when it is shorter. `day` is the
 * day of the month the repeat belongs to (review m4.6 M2): Jan 31 → Feb 28 → Mar 31, never stuck on the 28th.
 */
export function addMonths(date, n, day) {
  const [y, m, dd] = date.split('-').map(Number);
  const d = Number.isInteger(day) && day >= 1 && day <= 31 ? day : dd;
  const total = y * 12 + (m - 1) + n, ny = Math.floor(total / 12), nm = total % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${String(ny).padStart(4, '0')}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
/** The date one repeat after `date`. */
export function repeatFrom(date, r) {
  // Build M (m4.17): "the second Sunday" lands on that weekday of the later month, not on the same day number.
  if (MONTH_UNITS[r.unit] && validNth(r.nth)) {
    const m = addMonths(date, r.every * MONTH_UNITS[r.unit], 1);
    return nthWeekday(Number(m.slice(0, 4)), Number(m.slice(5, 7)), r.nth.nth, r.nth.weekday);
  }
  return MONTH_UNITS[r.unit] ? addMonths(date, r.every * MONTH_UNITS[r.unit], r.day) : addDays(date, r.every * REPEAT_UNITS[r.unit]);
}
/** Build M: {nth: 1–4 or -1 (the last), weekday: 0 (Sunday)–6}. An older app ignores it and repeats on the day number. */
export const validNth = n => !!n && typeof n === 'object' && (n.nth === -1 || (Number.isInteger(n.nth) && n.nth >= 1 && n.nth <= 4)) && Number.isInteger(n.weekday) && n.weekday >= 0 && n.weekday <= 6;

const hasDue = row => !!row.due && validateDue(row.due).length === 0;

export function validateShowDays(n) {
  return n === undefined || (Number.isInteger(n) && n >= 0 && n <= MAX_SHOW_DAYS) ? [] : ['Choose how many days before to show it.'];
}
export function validateRepeat(r) {
  if (r === undefined || r === null) return [];
  return typeof r === 'object' && Number.isInteger(r.every) && r.every >= 1 && REPEAT_MAX[r.unit] && r.every <= REPEAT_MAX[r.unit]
    && (r.day === undefined || (MONTH_UNITS[r.unit] && Number.isInteger(r.day) && r.day >= 1 && r.day <= 31))
    // Tasks deep dive B2 (m4.12): days and weeks may count from when it is finished ("after: true").
    && (r.after === undefined || (r.after === true && !!REPEAT_UNITS[r.unit]))
    && (r.nth === undefined || (!!MONTH_UNITS[r.unit] && validNth(r.nth)))
    ? [] : [`Repeat every 1 to ${MAX_REPEAT} days, 104 weeks, 60 months or 10 years.`];
}
/** Days and weeks counted from when it is finished, not from its date (an opt-in; B2). */
export const countsFromDone = r => !!(r && r.after === true && REPEAT_UNITS[r.unit]);
export const MAX_SKIPS = 20;
export const MAX_NOTE = 300;
export function validateNote(n) {
  return n === undefined || (typeof n === 'string' && n.trim() && n.length <= MAX_NOTE) ? [] : [`Keep the note to ${MAX_NOTE} characters.`];
}
export function validateSkips(s) {
  if (s === undefined) return [];
  return Array.isArray(s) && s.length <= MAX_SKIPS && s.every(x => x && typeof x === 'object' && isDateKey(x.from) && isDateKey(x.to) && typeof x.at === 'string' && isFinite(Date.parse(x.at)))
    ? [] : ['The skipped-dates history is damaged.'];
}
/** What Calendar was last given for this task (B5): its name, date, time and repeat when the file was made. */
export function validateCal(c) {
  if (c === undefined) return [];
  return c && typeof c === 'object' && typeof c.name === 'string' && isDateKey(c.date) && (c.time === null || isClockTime(c.time))
    && typeof c.at === 'string' && isFinite(Date.parse(c.at)) && (c.repeat === null || !validateRepeat(c.repeat).length) && (c.allDay === undefined || typeof c.allDay === 'boolean')
    ? [] : ['The Calendar mark is damaged.'];
}
export function validateMoves(m) {
  if (m === undefined) return [];
  const ok = Array.isArray(m) && m.length <= MAX_MOVES && m.every(x => x && typeof x === 'object' && typeof x.id === 'string' && x.id
    && isDateKey(x.to) && typeof x.at === 'string' && isFinite(Date.parse(x.at))
    && (x.fromShow === null || isDateKey(x.fromShow)) && (x.fromDue === null || validateDue(x.fromDue).length === 0 && x.fromDue !== undefined));
  return ok ? [] : ['The moved-to-tomorrow history is damaged.'];
}
/** Problems with a row's optional to-do fields (used by backups); empty when fine. */
export function validateTodoFields(row) {
  const p = [];
  if (row.showFrom !== undefined && !isDateKey(row.showFrom)) p.push('damaged show date');
  if (validateShowDays(row.showDays).length) p.push('damaged show-before setting');
  if (validateRepeat(row.repeat).length) p.push('damaged repeat setting');
  if (row.repeatBase !== undefined && !isDateKey(row.repeatBase)) p.push('damaged repeat date');
  if (validateMoves(row.moves).length) p.push('damaged moved-to-tomorrow history');
  if (row.spawnedBy !== undefined && (typeof row.spawnedBy !== 'string' || !row.spawnedBy)) p.push('damaged repeat link');
  if (row.doneHidden !== undefined && typeof row.doneHidden !== 'boolean') p.push('damaged Done-list mark');
  if (validateNote(row.note).length) p.push('damaged note');
  if (validateSkips(row.skips).length) p.push('damaged skipped-dates history');
  if (validateCal(row.cal).length) p.push('damaged Calendar mark');
  return p;
}

export function repeatText(r) {
  if (!r || validateRepeat(r).length) return '';
  return `Again ${r.every} ${UNIT_WORDS[r.unit][r.every === 1 ? 0 : 1]} after it’s done`;
}
const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/**
 * Codex demo 3 (m4.11): the repeat line on a task card. Months and years always count from the
 * task's own date (bills), so the line says which day and the next date: "Again on the 2nd of each
 * month · after this one: Jan 2". Days and weeks keep their words, as does a task with no date.
 */
export function repeatLine(row, zone, today) {
  const r = row && row.repeat;
  if (!r || validateRepeat(r).length) return '';
  if (countsFromDone(r) || !hasDue(row)) return repeatText(r);
  if (!MONTH_UNITS[r.unit]) {
    // Tasks deep dive B2 (m4.12): days and weeks keep their schedule too, like the Calendar event.
    const base = isDateKey(row.repeatBase) ? row.repeatBase : row.due.date;
    const next = repeatFrom(base, r);
    return `${everyText(r).replace(/^e/, 'E')} · after this one: ${farLabel(next, today || base, zone)}`;
  }
  const base = isDateKey(row.repeatBase) ? row.repeatBase : row.due.date;
  const day = Number.isInteger(r.day) ? r.day : Number(base.slice(8, 10));
  const next = repeatFrom(base, { ...r, day });
  if (validNth(r.nth)) {
    const which = `the ${['', 'first', 'second', 'third', 'fourth'][r.nth.nth] || 'last'} ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][r.nth.weekday]}`;
    const when = r.unit === 'years' ? `on ${which} of ${MONTH_NAMES[Number(base.slice(5, 7)) - 1]} ${r.every === 1 ? 'each year' : `every ${r.every} years`}`
      : `on ${which} ${r.every === 1 ? 'of each month' : `every ${r.every} months`}`;
    return `Again ${when} · after this one: ${farLabel(next, today || base, zone)}`;
  }
  const on = r.unit === 'years'
    ? `Again on ${MONTH_NAMES[Number(base.slice(5, 7)) - 1]} ${day} ${r.every === 1 ? 'each year' : `every ${r.every} years`}`
    : `Again on the ${ordinal(day)} ${r.every === 1 ? 'of each month' : `every ${r.every} months`}`;
  return `${on} · after this one: ${farLabel(next, today || base, zone)}`;
}
/** B7 (m4.12): a date about 6 months or more away carries its year: "Tue, Dec 28, 2027". */
export const FAR_DAYS = 183;
export function farLabel(date, today, zone) {
  const label = dateLabel(date, zone);
  return isDateKey(today) && Math.abs(daysBetween(today, date)) >= FAR_DAYS ? `${label}, ${date.slice(0, 4)}` : label;
}
/** "every 6 months", "every week": the plain words for a repeat. */
export function everyText(r) {
  if (!r || validateRepeat(r).length) return '';
  return r.every === 1 ? `every ${UNIT_WORDS[r.unit][0]}` : `every ${r.every} ${UNIT_WORDS[r.unit][1]}`;
}

/** The first board date a to-do is in Ready now; null means always. */
export function showDate(row) {
  if (isDateKey(row.showFrom)) return row.showFrom;
  if (!hasDue(row)) return null;
  const n = validateShowDays(row.showDays).length || row.showDays === undefined ? DEFAULT_SHOW_DAYS : row.showDays;
  return addDays(row.due.date, -n);
}
export const todoReady = (row, today) => { const d = showDate(row); return d === null || d <= today; };
// "Tonight" gives a task today's date and an evening time. The times live here only, so a later
// setting can change them: the usual time, the later one used once the usual one is close, and
// the time after which "Tonight" is no longer offered (24-hour "HH:MM").
export const TONIGHT = { time: '18:00', late: '21:00', lateAfter: '17:30', offerUntil: '20:30' };
/** The time "Tonight" would set at wall-clock time `now` ("HH:MM"), or null when it is too late to offer. */
export function tonightTime(now, t = TONIGHT) {
  if (now > t.offerUntil) return null;
  return now > t.lateAfter ? t.late : t.time;
}

const sortKey = row => (hasDue(row) ? `${row.due.date}T${row.due.time || '00:00'}` : null);
const open = states => states.filter(s => s.row.todo && !s.row.archived && !s.reached);

/** Open to-dos in Ready now: dated ones first (soonest first, so overdue lead), then the rest as added. */
export function readyTodos(states, today) {
  return open(states).filter(s => todoReady(s.row, today)).sort((a, b) => {
    const ka = sortKey(a.row), kb = sortKey(b.row);
    if (ka && kb && ka !== kb) return ka < kb ? -1 : 1;
    if (!!ka !== !!kb) return ka ? -1 : 1;
    return a.row.order - b.row.order;
  });
}
/** Open to-dos not yet in Ready now, in date order (by due date, or the day they come back). */
export function comingUp(states, today) {
  const key = row => sortKey(row) || `${showDate(row)}T00:00`;
  return open(states).filter(s => !todoReady(s.row, today)).sort((a, b) => {
    const ka = key(a.row), kb = key(b.row);
    return ka === kb ? a.row.order - b.row.order : ka < kb ? -1 : 1;
  });
}

/** "today", "tomorrow", "in 5 days", "in 2 weeks", "in 3 months" for a date on or after today. */
export function relativeDay(today, date) {
  const d = daysBetween(today, date);
  if (d <= 0) return 'today';
  if (d === 1) return 'tomorrow';
  if (d < 14) return `in ${d} days`;
  if (d < 60) return `in ${Math.round(d / 7)} weeks`;
  return `in ${Math.round(d / 30)} months`;
}

const clock = time => { const [H, M] = time.split(':').map(Number); return `${H % 12 || 12}:${String(M).padStart(2, '0')} ${H < 12 ? 'AM' : 'PM'}`; };

/**
 * The line under a to-do's title. A past date reads "Was due …" in the same plain style as
 * any other date: no warning words, no colour change.
 */
export function whenText(row, today, zone) {
  if (!hasDue(row)) {
    const d = showDate(row);
    return d && d > today ? `Back ${d === addDays(today, 1) ? 'tomorrow' : dateLabel(d, zone)}` : '';
  }
  const { date, time } = row.due;
  const t = time ? `, ${clock(time)}` : '';
  if (date < today) return `Was due ${dateLabel(date, zone)}${t}`;
  if (date === today) return `Due today${t}`;
  return `${farLabel(date, today, zone)}${t} · ${relativeDay(today, date)}`;
}

/** The row "Tomorrow" produces, plus the history entry. Pure: the store saves the result. */
export function moveToTomorrow(row, today, at, moveId) {
  const to = addDays(today, 1);
  const due = hasDue(row) ? row.due : null;
  const move = { id: moveId, at, to, fromDue: due ? { ...due } : null, fromShow: isDateKey(row.showFrom) ? row.showFrom : null };
  const next = { ...row, showFrom: to, moves: [...(Array.isArray(row.moves) ? row.moves : []), move].slice(-MAX_MOVES) };
  // A date that is today or already past moves with it; a later date stays where it is.
  if (due && due.date < to) next.due = { ...due, date: to, seq: (due.seq || 0) + 1 };
  // Codex demo 3 (m4.11): an undated task gets tomorrow's date, so it is in Today tomorrow (not back in Anytime).
  if (!due) { next.due = { date: to, time: null }; move.gaveDate = true; }
  return { row: next, move };
}
/** Takes back the latest "Tomorrow" if it is the one named and still in place; null otherwise. */
export function undoMove(row, moveId) {
  const moves = Array.isArray(row.moves) ? row.moves : [];
  const last = moves[moves.length - 1];
  if (!last || last.id !== moveId || last.undone || row.showFrom !== last.to) return null;
  const next = { ...row, moves: [...moves.slice(0, -1), { ...last, undone: true }] };
  if (last.fromShow) next.showFrom = last.fromShow; else delete next.showFrom;
  if (last.fromDue) next.due = { ...last.fromDue, seq: ((row.due && row.due.seq) || 0) + (row.due && row.due.date === last.fromDue.date ? 0 : 1) };
  else if (last.gaveDate && row.due && row.due.date === last.to) delete next.due;   // undated again
  return next;
}

/**
 * The next occurrence of a repeating to-do. A dated one finished on or before its date counts
 * from that date (an appointment kept on the day, or ticked off early). A monthly or yearly one
 * always counts from its date, also when finished late. A daily or weekly one finished late, or an
 * undated one, counts from the board date it was finished on.
 * Its ID comes from the finishing log, so the same tap can never schedule two.
 */
export const nextOccurrenceId = eventId => `${eventId}-next`;
export function nextOccurrence(row, event, order) {
  if (!row.todo || validateRepeat(row.repeat).length || !row.repeat) return null;
  // The date the repeat counts from: the date it was due, even after "Tonight" moved it earlier (review m4.6 L4).
  const base = isDateKey(row.repeatBase) ? row.repeatBase : hasDue(row) ? row.due.date : null;
  // Months and years (bills, checkups) always count from the date it was due, also when done late
  // or moved by Tomorrow or Tonight (PM decision on review m4.9 L3): a bill due the 31st stays on the
  // 31st, clamped to the month's last day. Weeks and days count from the day it was done when late.
  const monthly = !!MONTH_UNITS[row.repeat.unit];
  // Tasks deep dive B2 (m4.12): days and weeks keep their schedule too (trash every other Monday stays on
  // Monday, as in Calendar), unless the task counts "from when I finish it".
  const fixed = monthly || !countsFromDone(row.repeat);
  const onTime = !!base && (fixed || event.boardDate <= base);
  const from = onTime ? base : event.boardDate;
  // Months and years keep their day of the month: the task's own, or the date it counts from.
  const day = monthly ? (onTime && Number.isInteger(row.repeat.day) ? row.repeat.day : Number(from.slice(8, 10))) : undefined;
  let date = repeatFrom(from, { ...row.repeat, day });
  // A fixed day or week schedule finished very late goes on to its first date after the day it was done.
  for (let i = 0; !monthly && onTime && date <= event.boardDate && i < 1000; i++) date = repeatFrom(date, row.repeat);
  const next = {
    id: nextOccurrenceId(event.id), name: row.name, category: row.category || TODO_CATEGORY, subgroup: null, todo: true, order, archived: false,
    revisions: [{ revision: 1, rule: { ...TODO_RULE }, startedAt: event.at, effectiveFrom: event.atMs }],
    due: { date, time: hasDue(row) ? row.due.time || null : null, seq: 0 },
    repeat: monthly ? { every: row.repeat.every, unit: row.repeat.unit, day, ...(validNth(row.repeat.nth) ? { nth: { ...row.repeat.nth } } : {}) } : { every: row.repeat.every, unit: row.repeat.unit, ...(countsFromDone(row.repeat) ? { after: true } : {}) }, spawnedBy: event.id,
    createdAt: event.at, updatedAt: event.at,
  };
  if (row.showDays !== undefined && !validateShowDays(row.showDays).length) next.showDays = row.showDays;
  // The note and the Calendar mark go on to the next one: Calendar's repeating event already holds it.
  if (typeof row.note === 'string' && !validateNote(row.note).length) next.note = row.note;
  if (row.cal && !validateCal(row.cal).length && row.cal.repeat) next.cal = { ...row.cal };
  return next;
}

/**
 * Tasks deep dive B1 (m4.12): "Skip this time" on a repeating task with a date. It moves to its next
 * scheduled date (the first one from today on), records nothing as done, and keeps a short history.
 * Returns {row, skip}, or null when the task can't be skipped (no repeat, or no date).
 */
export function skipOnce(row, today, at) {
  if (!row.todo || !row.repeat || validateRepeat(row.repeat).length || !hasDue(row)) return null;
  const base = isDateKey(row.repeatBase) ? row.repeatBase : row.due.date;
  const r = MONTH_UNITS[row.repeat.unit] ? { ...row.repeat, day: Number.isInteger(row.repeat.day) ? row.repeat.day : Number(base.slice(8, 10)) } : row.repeat;
  let date = repeatFrom(base, r);
  for (let i = 0; date < today && i < 1000; i++) date = repeatFrom(date, r);
  const skip = { at, from: base, to: date };
  const next = { ...row, due: { date, time: row.due.time || null, seq: (row.due.seq || 0) + 1 }, skips: [...(Array.isArray(row.skips) ? row.skips : []), skip].slice(-MAX_SKIPS) };
  delete next.repeatBase; delete next.showFrom;
  return { row: next, skip };
}

// ---------- sending a task to someone ----------
// The task travels in the part of the link after "#", which browsers never send to a server.
export const LINK_MARK = '#add=1&';
export const MAX_LINK = 400;

/**
 * A title made safe to show: control characters and line breaks become spaces, and hidden
 * text-direction marks (which can make text read backwards) are removed (review K2).
 */
export function cleanTitle(text) {
  const direction = c => c === 0x200e || c === 0x200f || (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069);
  return [...String(text)].map(ch => {
    const c = ch.codePointAt(0);
    if (direction(c)) return '';
    return c < 32 || c === 127 || c === 0x2028 || c === 0x2029 ? ' ' : ch;
  }).join('').replace(/\s+/g, ' ').trim();
}

export function taskLink(base, row) {
  const q = new URLSearchParams();
  q.set('t', cleanTitle(row.name));
  if (hasDue(row)) { q.set('d', row.due.date); if (row.due.time) q.set('m', row.due.time); }
  return `${base.split('#')[0]}${LINK_MARK}${q.toString()}`;
}
export function taskMessage(base, row, zone) {
  const due = hasDue(row) ? `\nDue ${dateLabel(row.due.date, zone)}${row.due.time ? `, ${clock(row.due.time)}` : ''}` : '';
  return `${cleanTitle(row.name)}${due}\nAdd it to your ${APP_TITLE}${IS_PREVIEW ? ' (preview copy)' : ''}: ${taskLink(base, row)}`;
}

/**
 * Reads a task out of a link, a fragment, or any text holding one. Returns
 * {ok:true, task:{title, due}} for a sound task, {ok:false} for a damaged one, or null when
 * the text holds no task link at all. The title is plain text, limited and never treated as HTML.
 */
export function readTaskLink(text) {
  if (typeof text !== 'string') return null;
  const i = text.indexOf(LINK_MARK);
  if (i < 0) return null;
  const raw = text.slice(i + LINK_MARK.length).split(/\s/)[0];
  if (raw.length > MAX_LINK) return { ok: false };
  let q;
  try { q = new URLSearchParams(raw); } catch { return { ok: false }; }
  const title = cleanTitle(q.get('t') || '');
  if (!title || title.length > MAX_TODO_TITLE) return { ok: false };
  const d = q.get('d'), m = q.get('m');
  if (d !== null && !isDateKey(d)) return { ok: false };
  if (m !== null && (d === null || !isClockTime(m))) return { ok: false };
  return { ok: true, task: { title, due: d ? { date: d, time: m || null } : null } };
}

// Bead Board quick tasks: builds a Calendar file (.ics, RFC 5545) for one reminder (pure).
// The file is made on the device, with no server and no network. The event is written in the
// board's local time with its time zone, and carries one alert at the event time.
import { partsIn, offsetAt, zonedTime } from './calendar.js';
import { gw } from './words.js';

const pad = (n, w = 2) => String(n).padStart(w, '0');
const stamp = p => `${pad(p.y, 4)}${pad(p.m)}${pad(p.d)}T${pad(p.H)}${pad(p.M)}${pad(p.S)}`;
const utcStamp = t => stamp(partsIn(t, 'UTC')) + 'Z';
const offsetText = min => `${min < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(min) / 60))}${pad(Math.abs(min) % 60)}`;

/** TEXT value escaping (RFC 5545 3.3.11). */
export const icsText = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Folds a content line so no line is longer than 75 bytes (RFC 5545 3.1), never splitting a character. */
export function foldLine(line) {
  const enc = new TextEncoder();
  const out = [];
  let cur = '', bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (bytes + n > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch; bytes += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

export function icsFileName(title) {
  const slug = String(title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `reminder-${slug || 'to-do'}.ics`;
}

/**
 * The zone's clock changes in `year`, as yearly rules ("the 2nd Sunday of March at 2:00"), found by
 * probing the zone's offset day by day. Empty for a zone with no daylight saving.
 */
export function zoneChanges(zone, year) {
  const out = [];
  let t = Date.UTC(year, 0, 1, 12), prev = offsetAt(t, zone);
  for (let i = 1; i <= 366; i++) {
    const t2 = Date.UTC(year, 0, 1 + i, 12), off = offsetAt(t2, zone);
    if (off !== prev) {
      // The exact minute it changes, between the two noons.
      let lo = t, hi = t2;
      while (hi - lo > 60000) { const mid = Math.floor((lo + hi) / 2 / 60000) * 60000; if (offsetAt(mid, zone) === prev) lo = mid; else hi = mid; }
      const local = new Date(hi + prev * 60000); // the wall clock just before the change, in the old offset
      const y = local.getUTCFullYear(), m = local.getUTCMonth() + 1, d = local.getUTCDate(), w = local.getUTCDay();
      const last = d + 7 > new Date(Date.UTC(y, m, 0)).getUTCDate();
      const by = `${last ? -1 : Math.ceil(d / 7)}${['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][w]}`;
      out.push({ kind: off > prev ? 'DAYLIGHT' : 'STANDARD', from: prev, to: off,
        start: `${pad(y, 4)}${pad(m)}${pad(d)}T${pad(local.getUTCHours())}${pad(local.getUTCMinutes())}00`,
        rule: `RRULE:FREQ=YEARLY;BYMONTH=${m};BYDAY=${by}` });
      prev = off;
    }
    t = t2;
  }
  return out.length === 2 ? out : [];
}

/**
 * Deep demo fix 1: the repeat as a Calendar rule (RFC 5545 RRULE), so Calendar repeats the event and its
 * alert by itself. Days and weeks repeat from the first date; months and years keep their day of the
 * month (the task's own, or the date's), clamped to a shorter month's last day like the app does:
 * the 31st becomes "the last of the 28th–31st", so February gets the 28th (or 29th), never a skip.
 * Returns '' for no repeat (or a damaged one).
 */
export function rruleFor(repeat, date) {
  if (!repeat || typeof repeat !== 'object' || !Number.isInteger(repeat.every) || repeat.every < 1) return '';
  const freq = { days: 'DAILY', weeks: 'WEEKLY', months: 'MONTHLY', years: 'YEARLY' }[repeat.unit];
  if (!freq || !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) return '';
  const parts = [`FREQ=${freq}`, `INTERVAL=${repeat.every}`];
  if (freq === 'MONTHLY' || freq === 'YEARLY') {
    const month = Number(date.slice(5, 7));
    const day = Number.isInteger(repeat.day) && repeat.day >= 1 && repeat.day <= 31 ? repeat.day : Number(date.slice(8, 10));
    if (freq === 'YEARLY') parts.push(`BYMONTH=${month}`);
    // Build M (m4.17): "the second Sunday" repeats as exactly that (BYDAY=2SU; -1 is the last one).
    const n = repeat.nth;
    if (n && typeof n === 'object' && (n.nth === -1 || (Number.isInteger(n.nth) && n.nth >= 1 && n.nth <= 4)) && Number.isInteger(n.weekday) && n.weekday >= 0 && n.weekday <= 6) {
      parts.push(`BYDAY=${n.nth}${['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][n.weekday]}`);
      return 'RRULE:' + parts.join(';');
    }
    // Only a day some months lack needs the clamp (29–31; for years, Feb 29 or a 31st).
    if (day > 28) { const days = []; for (let d = 28; d <= day; d++) days.push(d); parts.push(`BYMONTHDAY=${days.join(',')}`, 'BYSETPOS=-1'); }
    else parts.push(`BYMONTHDAY=${day}`);
  }
  return 'RRULE:' + parts.join(';');
}

/**
 * One event with one alert, at its start unless `alertMinutes` asks for earlier. Returns {text, start, wallDate, wallTime, offset}.
 * `sequence` goes up each time the same reminder is changed, so Calendar can tell a newer copy.
 * A `repeat` ({every, unit, day?}) adds a repeat rule, so every later date has the same alert.
 */
/**
 * Tasks deep dive 3 (m4.12): a task with a date and no time becomes an all-day event, with its alert at
 * `alertHour` (9 AM) on the day or `alertDays` days before. All-day dates are calendar dates, so they need no zone.
 */
export const ALL_DAY_HOUR = 9;
export function allDayTrigger(days, hour = ALL_DAY_HOUR) {
  // The alert is measured from the start of the day: 9 AM on the day is +9 h; 1 day before is -15 h.
  if (!days) return `TRIGGER:PT${hour}H`;
  const back = days * 24 - hour, d = Math.floor(back / 24), hrs = back % 24;
  return `TRIGGER:-P${d ? d + 'D' : ''}${hrs ? 'T' + hrs + 'H' : ''}`;
}
export function buildAllDayIcs({ uid, title, date, now, sequence = 0, alertDays = 0, repeat = null, note = '' }) {
  const ymd = date.replace(/-/g, '');
  const [y, m, d] = date.split('-').map(Number);
  const end = new Date(Date.UTC(y, m - 1, d + 1));
  const endYmd = `${pad(end.getUTCFullYear(), 4)}${pad(end.getUTCMonth() + 1)}${pad(end.getUTCDate())}`;
  const summary = icsText(title);
  const rule = rruleFor(repeat, date);
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', gw('PRODID:-//Bead Board//Quick tasks//EN'), 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${utcStamp(now)}`, `SEQUENCE:${sequence}`,
    `DTSTART;VALUE=DATE:${ymd}`, `DTEND;VALUE=DATE:${endYmd}`, ...(rule ? [rule] : []),
    'TRANSP:TRANSPARENT', `SUMMARY:${summary}`,
    `DESCRIPTION:${note ? icsText(note) : gw('Reminder from Bead Board')}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${summary}`, allDayTrigger(Number.isInteger(alertDays) && alertDays > 0 ? alertDays : 0), 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return { text: lines.map(foldLine).join('\r\n') + '\r\n', wallDate: date, wallTime: null, allDay: true };
}

export function buildIcs({ uid, title, date, time, zone, now, sequence = 0, minutes = 15, alertMinutes = 0, repeat = null, note = '' }) {
  const lead = Number.isInteger(alertMinutes) && alertMinutes > 0 ? alertMinutes : 0;
  const start = zonedTime(date, time, zone);
  const p = partsIn(start, zone);
  const offset = offsetAt(start, zone);
  const summary = icsText(title);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    gw('PRODID:-//Bead Board//Quick tasks//EN'),
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    // The zone as it stands at the event time; enough for a single event. A repeating one carries
    // the zone's yearly clock changes too, so 9:15 stays 9:15 after daylight saving starts or ends.
    'BEGIN:VTIMEZONE',
    `TZID:${zone}`,
    ...(rruleFor(repeat, date) && zoneChanges(zone, p.y).length ? zoneChanges(zone, p.y).flatMap(c => [
      `BEGIN:${c.kind}`, `DTSTART:${c.start}`, `TZOFFSETFROM:${offsetText(c.from)}`, `TZOFFSETTO:${offsetText(c.to)}`, c.rule, `END:${c.kind}`]) : [
      'BEGIN:STANDARD',
      'DTSTART:19700101T000000',
      `TZOFFSETFROM:${offsetText(offset)}`,
      `TZOFFSETTO:${offsetText(offset)}`,
      'END:STANDARD']),
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${utcStamp(now)}`,
    `SEQUENCE:${sequence}`,
    `DTSTART;TZID=${zone}:${stamp(p)}`,
    `DURATION:PT${minutes}M`,
    ...(rruleFor(repeat, `${pad(p.y, 4)}-${pad(p.m)}-${pad(p.d)}`) ? [rruleFor(repeat, `${pad(p.y, 4)}-${pad(p.m)}-${pad(p.d)}`)] : []),
    `SUMMARY:${summary}`,
    note ? `DESCRIPTION:${icsText(note)}` : gw('DESCRIPTION:Reminder from Bead Board'),
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${summary}`,
    lead ? `TRIGGER:-PT${lead}M` : 'TRIGGER:PT0S',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return {
    text: lines.map(foldLine).join('\r\n') + '\r\n', start, offset,
    wallDate: `${pad(p.y, 4)}-${pad(p.m)}-${pad(p.d)}`, wallTime: `${pad(p.H)}:${pad(p.M)}`,
  };
}

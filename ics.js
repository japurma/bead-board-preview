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
 * One event with one alert, at its start unless `alertMinutes` asks for earlier. Returns {text, start, wallDate, wallTime, offset}.
 * `sequence` goes up each time the same reminder is changed, so Calendar can tell a newer copy.
 */
export function buildIcs({ uid, title, date, time, zone, now, sequence = 0, minutes = 15, alertMinutes = 0 }) {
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
    // The zone as it stands at the event time; enough for a single event.
    'BEGIN:VTIMEZONE',
    `TZID:${zone}`,
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    `TZOFFSETFROM:${offsetText(offset)}`,
    `TZOFFSETTO:${offsetText(offset)}`,
    'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${utcStamp(now)}`,
    `SEQUENCE:${sequence}`,
    `DTSTART;TZID=${zone}:${stamp(p)}`,
    `DURATION:PT${minutes}M`,
    `SUMMARY:${summary}`,
    gw('DESCRIPTION:Reminder from Bead Board'),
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

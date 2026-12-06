// m4.20 (Week ahead): the next 7 days on one page, pure. Dates first, then timed tasks by time, then
// other dated tasks, then pencil marks ("Walking (planned)"). Pencil marks are not promises: they earn
// nothing, and a past day's marks disappear without a trace. Stored as `weekPlan` ({habitId, date}).
import { addDays } from './calendar.js';
import { nextOccurrence as dateNext } from './dates.js';
import { MAX_WEEK_MARKS } from './boardkeys.js';

/** The 7 date keys of a page: offset 0 is from today, 7 the week after. */
export const weekDays = (today, offset = 0) => Array.from({ length: 7 }, (_, i) => addDays(today, offset + i));

/**
 * One block per day. `tasks` are open task rows ({id, name, due}); `dates` the stored Dates;
 * `marks` the pencil marks; `habitName` gives a habit's name (null for a removed one, which is skipped).
 */
export function weekBlocks({ days, tasks, dates, marks, habitName, today = null, preps = [] }) {
  return days.map(day => {
    // m4.31 (Recheck 6): today also holds what Tasks shows for today: overdue tasks and Prepare notes
    // (a Date's heads-up), so a day reads "Free" only when it truly has nothing.
    const isToday = !!today && day === today;
    const late = isToday ? (tasks || []).filter(t => t.due && t.due.date < today).sort((a, b) => (a.due.date < b.due.date ? -1 : a.due.date > b.due.date ? 1 : 0))
      .map(t => ({ kind: 'task', id: t.id, title: t.name, time: null, overdue: true })) : [];
    const prep = isToday ? (preps || []).map(p => ({ kind: 'prep', id: p.id, title: p.title })) : [];
    const ds = (dates || []).filter(d => dateNext(d, days[0]) === day).map(d => ({ kind: 'date', id: d.id, title: d.title, holiday: d.holiday || null }));
    const dated = (tasks || []).filter(t => t.due && t.due.date === day);
    const timed = dated.filter(t => t.due.time).sort((a, b) => (a.due.time < b.due.time ? -1 : a.due.time > b.due.time ? 1 : 0)).map(t => ({ kind: 'task', id: t.id, title: t.name, time: t.due.time }));
    const plain = dated.filter(t => !t.due.time).map(t => ({ kind: 'task', id: t.id, title: t.name, time: null }));
    const pm = (marks || []).filter(m => m.date === day).map(m => ({ kind: 'mark', id: m.habitId, title: habitName(m.habitId) })).filter(m => m.title);
    return { day, items: [...late, ...prep, ...ds, ...timed, ...plain, ...pm] };
  });
}

/** "Fit these in": weekly habits not yet met this week, with how many to go. `states` are the app's row states. */
export function fitChips(states) {
  return (states || []).filter(s => !s.row.archived && !s.row.todo && !s.row.paused && s.rule && s.rule.period === 'week' && !s.reached && Number.isFinite(s.left) && s.left > 0)
    .map(s => ({ id: s.row.id, name: s.row.name, left: s.left }));
}

/** Adds a pencil mark (one per habit and day; at most 50). Returns the new list, or null when full. */
export function addMark(marks, habitId, date) {
  const list = Array.isArray(marks) ? marks : [];
  if (list.some(m => m.habitId === habitId && m.date === date)) return list;
  if (list.length >= MAX_WEEK_MARKS) return null;
  return [...list, { habitId, date }];
}
export const removeMark = (marks, habitId, date) => (Array.isArray(marks) ? marks : []).filter(m => !(m.habitId === habitId && m.date === date));
export const plannedToday = (marks, today) => new Set((Array.isArray(marks) ? marks : []).filter(m => m.date === today).map(m => m.habitId));

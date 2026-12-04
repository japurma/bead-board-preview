// m4.16 (shared base for Dates, Lists, Week ahead and Goals): the new board settings and their
// checks (pure). They live in the board settings store next to routines, so no database upgrade
// is needed. A backup holding any of them is written as format 2, which an older app refuses with
// its "made by a newer version" message instead of silently dropping them.
import { isDateKey } from './calendar.js';

export const NEW_KV = ['dates', 'holidayNo', 'lists', 'goals', 'weekPlan'];
export const MAX_DATES = 200;
export const MAX_DATE_TITLE = 60;
export const DATE_KINDS = ['birthday', 'anniversary', 'holiday', 'countdown', 'other'];
export const HEADS_UP = [0, 7, 14];
export const MAX_LISTS = 30;
export const MAX_LIST_NAME = 60;
export const MAX_LIST_ITEMS = 200;
export const MAX_LIST_ITEM = 80;
export const MAX_GOALS = 20;
export const MAX_ACTIVE_GOALS = 3;
export const MAX_GOAL_TITLE = 60;
export const MAX_GOAL_STEPS = 30;
export const MAX_WEEK_MARKS = 50;

const isStr = v => typeof v === 'string' && v.length > 0;
const isNum = v => typeof v === 'number' && isFinite(v);
const isPosInt = n => Number.isInteger(n) && n > 0;
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const optStr = v => v === undefined || v === null || isStr(v);
const textOk = (v, max) => isStr(v) && v.trim().length > 0 && v.length <= max;

/** True when a value of one of the new keys holds anything (an empty list or map holds nothing). */
export function hasNewItems(kv) {
  if (!isObj(kv)) return false;
  return NEW_KV.some(k => Array.isArray(kv[k]) ? kv[k].length > 0 : isObj(kv[k]) && Object.keys(kv[k]).length > 0);
}

/** Build M: a "second Sunday in May" rule. nth 1–4, or -1 for the last one; weekday 0 (Sunday)–6; month 1–12. */
export function validateDateRule(rule) {
  if (!isObj(rule)) return ['its rule is not readable'];
  const p = [];
  if (!(Number.isInteger(rule.nth) && ((rule.nth >= 1 && rule.nth <= 4) || rule.nth === -1))) p.push('its rule has a damaged week number');
  if (!(Number.isInteger(rule.weekday) && rule.weekday >= 0 && rule.weekday <= 6)) p.push('its rule has a damaged weekday');
  if (!(Number.isInteger(rule.month) && rule.month >= 1 && rule.month <= 12)) p.push('its rule has a damaged month');
  return p;
}

export function validateDates(list) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) return ['The dates list is not readable.'];
  if (list.length > MAX_DATES) return [`There are more than ${MAX_DATES} dates.`];
  const problems = [];
  const ids = new Set();
  list.forEach((d, i) => {
    const where = `Date ${i + 1}${d && isStr(d.title) ? ` (${d.title})` : ''}`;
    if (!isObj(d)) { problems.push(`${where} is not readable.`); return; }
    if (!isStr(d.id)) problems.push(`${where} has no ID.`);
    else if (ids.has(d.id)) problems.push(`${where} repeats another date’s ID.`);
    else ids.add(d.id);
    if (!textOk(d.title, MAX_DATE_TITLE)) problems.push(`${where} has no title, or one longer than ${MAX_DATE_TITLE} characters.`);
    if (!DATE_KINDS.includes(d.kind)) problems.push(`${where} has an unknown kind.`);
    if (!optStr(d.holiday)) problems.push(`${where} has a damaged holiday.`);
    if (!isDateKey(d.date)) problems.push(`${where} has a damaged date.`);
    if (d.rule !== undefined && d.rule !== null) for (const p of validateDateRule(d.rule)) problems.push(`${where}: ${p}.`);
    if (!['yearly', 'once'].includes(d.repeat)) problems.push(`${where} has a damaged repeat.`);
    if (!HEADS_UP.includes(d.headsUp)) problems.push(`${where} has a damaged heads-up.`);
    if (d.pinned !== undefined && typeof d.pinned !== 'boolean') problems.push(`${where} has a damaged pin.`);
    if (d.headsUpYear !== undefined && d.headsUpYear !== null && !isPosInt(d.headsUpYear)) problems.push(`${where} has a damaged heads-up year.`);
    if (!optStr(d.listId)) problems.push(`${where} has a damaged list link.`);
    if (d.createdAt !== undefined && !isNum(d.createdAt)) problems.push(`${where} has a damaged creation time.`);
  });
  return problems;
}

/** Holiday answers: holiday key → the year it was last answered ("Not this year"). */
export function validateHolidayNo(map) {
  if (map === undefined) return [];
  if (!isObj(map)) return ['The holiday answers are not readable.'];
  return Object.entries(map).some(([k, y]) => !isStr(k) || !isPosInt(y)) ? ['The holiday answers are damaged.'] : [];
}

const LINK_KINDS = ['task', 'date'];
export function validateLists(list) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) return ['The lists are not readable.'];
  if (list.length > MAX_LISTS) return [`There are more than ${MAX_LISTS} lists.`];
  const problems = [];
  const ids = new Set();
  list.forEach((l, i) => {
    const where = `List ${i + 1}${l && isStr(l.name) ? ` (${l.name})` : ''}`;
    if (!isObj(l)) { problems.push(`${where} is not readable.`); return; }
    if (!isStr(l.id)) problems.push(`${where} has no ID.`);
    else if (ids.has(l.id)) problems.push(`${where} repeats another list’s ID.`);
    else ids.add(l.id);
    if (!textOk(l.name, MAX_LIST_NAME)) problems.push(`${where} has no name, or one longer than ${MAX_LIST_NAME} characters.`);
    if (!optStr(l.starter)) problems.push(`${where} has a damaged starter.`);
    if (l.link !== undefined && l.link !== null && !(isObj(l.link) && LINK_KINDS.includes(l.link.kind) && isStr(l.link.id))) problems.push(`${where} has a damaged link.`);
    if (l.usedAt !== undefined && !isNum(l.usedAt)) problems.push(`${where} has a damaged last-used time.`);
    if (!Array.isArray(l.items)) { problems.push(`${where} has no items list.`); return; }
    if (l.items.length > MAX_LIST_ITEMS) { problems.push(`${where} has more than ${MAX_LIST_ITEMS} items.`); return; }
    const itemIds = new Set();
    for (const it of l.items) {
      if (!isObj(it) || !isStr(it.id) || itemIds.has(it.id) || !textOk(it.text, MAX_LIST_ITEM) || typeof it.ticked !== 'boolean' || !isNum(it.order)) {
        problems.push(`${where} has a damaged item.`);
        break;
      }
      itemIds.add(it.id);
    }
  });
  return problems;
}

const STEP_KINDS = ['task', 'habit'];
export const goalActive = g => isObj(g) && !g.archived && !g.finishedAt;
export function validateGoals(list) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) return ['The goals are not readable.'];
  if (list.length > MAX_GOALS) return [`There are more than ${MAX_GOALS} goals.`];
  const problems = [];
  const ids = new Set();
  list.forEach((g, i) => {
    const where = `Goal ${i + 1}${g && isStr(g.title) ? ` (${g.title})` : ''}`;
    if (!isObj(g)) { problems.push(`${where} is not readable.`); return; }
    if (!isStr(g.id)) problems.push(`${where} has no ID.`);
    else if (ids.has(g.id)) problems.push(`${where} repeats another goal’s ID.`);
    else ids.add(g.id);
    if (!textOk(g.title, MAX_GOAL_TITLE)) problems.push(`${where} has no name, or one longer than ${MAX_GOAL_TITLE} characters.`);
    if (!optStr(g.template)) problems.push(`${where} has a damaged template.`);
    if (!isDateKey(g.start)) problems.push(`${where} has a damaged start date.`);
    if (g.aim !== undefined && g.aim !== null && !isDateKey(g.aim)) problems.push(`${where} has a damaged “Aim for” date.`);
    if (!optStr(g.listId) || !optStr(g.dateId)) problems.push(`${where} has a damaged link.`);
    if (g.finishedAt !== undefined && g.finishedAt !== null && !isNum(g.finishedAt)) problems.push(`${where} has a damaged finish time.`);
    if (g.archived !== undefined && typeof g.archived !== 'boolean') problems.push(`${where} has a damaged archive mark.`);
    // A step may point at a task or habit that was removed since: it shows as "removed", so only its shape is checked.
    if (!Array.isArray(g.steps) || g.steps.length > MAX_GOAL_STEPS
      || g.steps.some(s => !isObj(s) || !STEP_KINDS.includes(s.kind) || !isStr(s.id) || (s.weeks !== undefined && !isPosInt(s.weeks)))) problems.push(`${where} has damaged steps.`);
  });
  if (list.filter(goalActive).length > MAX_ACTIVE_GOALS) problems.push(`More than ${MAX_ACTIVE_GOALS} goals are active.`);
  return problems;
}

/** Week ahead pencil marks: {habitId, date}. A mark for a removed habit is simply not shown. */
export function validateWeekPlan(list) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) return ['The week plan is not readable.'];
  if (list.length > MAX_WEEK_MARKS) return [`The week plan has more than ${MAX_WEEK_MARKS} marks.`];
  return list.some(m => !isObj(m) || !isStr(m.habitId) || !isDateKey(m.date)) ? ['The week plan has a damaged mark.'] : [];
}

/** Every check of the new keys, plus the holiday-cards switch in the board settings. */
export function validateNewKv(kv) {
  const k = isObj(kv) ? kv : {};
  const problems = [
    ...validateDates(k.dates), ...validateHolidayNo(k.holidayNo), ...validateLists(k.lists),
    ...validateGoals(k.goals), ...validateWeekPlan(k.weekPlan),
  ];
  if (isObj(k.settings) && k.settings.holidays !== undefined && typeof k.settings.holidays !== 'boolean') problems.push('The holiday cards switch is damaged.');
  return problems;
}

const VALIDATE = { dates: validateDates, holidayNo: validateHolidayNo, lists: validateLists, goals: validateGoals, weekPlan: validateWeekPlan };
export const validateNewKey = (key, value) => (VALIDATE[key] ? VALIDATE[key](value) : ['Unknown board setting.']);

/** Past days' pencil marks are cleared when the app loads: nothing ever shows as missed. */
export const freshWeekPlan = (list, today) => (Array.isArray(list) ? list.filter(m => m && isDateKey(m.date) && m.date >= today) : []);

/** Counts for the restore preview ("3 lists, 5 dates, 1 goal"); empty when there are none. */
export function newItemCounts(kv) {
  const k = isObj(kv) ? kv : {};
  const n = key => (Array.isArray(k[key]) ? k[key].length : 0);
  const parts = [[n('lists'), 'list', 'lists'], [n('dates'), 'date', 'dates'], [n('goals'), 'goal', 'goals']]
    .filter(([c]) => c > 0).map(([c, one, many]) => `${c} ${c === 1 ? one : many}`);
  return parts.join(', ');
}

// Bead Board M3: backup file format and validation (pure). A backup is checked completely
// before anything on the device changes; every problem is listed in plain words.
import { normalizeRule, validateRule, validateRowMeta, goalOf, validateDue, takesExtra, MAX_EXTRA } from './model.js';
import { isValidZone, localDate, periodAt } from './calendar.js';
import { validateRoutines, MAX_NOTE } from './extras.js';
import { validateTodoFields } from './todos.js';
import { CHANNEL } from './channel.js';
import { validatePlan } from './plan.js';
import { APP_TITLE, gw, hw, CLASSIC } from './words.js';
import { NEW_KV, hasNewItems, validateNewKv } from './boardkeys.js';

export const BACKUP_APP = 'bead-board';
// m4.16: format 2 only when the backup holds Dates, Lists, Goals or Week ahead marks (an older app refuses it
// with its own "newer version" message rather than silently dropping them). Every other backup stays format 1.
export const BACKUP_FORMAT = 1;
export const BACKUP_FORMAT_NEW = 2;
export const MAX_BACKUP_BYTES = 20 * 1024 * 1024;
const KV_KEYS = ['zone', 'weekStart', 'seq', 'collapsed', 'settings', 'setupDone', 'zoneHistory', 'lastExport', 'picks', 'routines', ...NEW_KV];

export function makeBackup({ rows, events, kv }, now, appVersion) {
  const keep = {};
  for (const k of KV_KEYS) if (kv[k] !== undefined) keep[k] = kv[k];
  return {
    // The channel marks where the file came from: a preview file must never replace a real board.
    app: BACKUP_APP, format: hasNewItems(keep) ? BACKUP_FORMAT_NEW : BACKUP_FORMAT, channel: CHANNEL, appVersion, exportedAt: new Date(now).toISOString(),
    rows: JSON.parse(JSON.stringify(rows)), events: JSON.parse(JSON.stringify(events)), kv: keep,
  };
}

export function backupFileName(dateKey, channel = CHANNEL) { return `${channel === 'preview' ? 'gemlet-preview' : 'bead-board'}-backup-${dateKey}.json`; }

const isStr = v => typeof v === 'string' && v.length > 0;
const isNum = v => typeof v === 'number' && isFinite(v);
const isPosInt = n => Number.isInteger(n) && n > 0;

/**
 * Board-rule checks on a structurally sound backup (review G3): every log's board date and
 * period match its time (in the board zone, or a zone it used before), no period holds more
 * than its goal, a separate-days row has at most one log per date, order numbers are numbers,
 * and an undo belongs to the same row as the log it reverses. A file the app saved always
 * passes; these catch hand-edited or damaged files.
 */
function ruleChecks(rows, events, kv) {
  const problems = [];
  const zones = [...new Set([kv.zone, ...(Array.isArray(kv.zoneHistory) ? kv.zoneHistory.flatMap(z => [z && z.from, z && z.to]) : [])])].filter(isValidZone);
  const rowById = new Map(rows.map(r => [r.id, r]));
  const evById = new Map(events.map(e => [e.id, e]));
  if (kv.seq !== undefined && typeof kv.seq !== 'number') problems.push('The backup’s log counter is damaged.');
  events.forEach((e, i) => {
    const where = `Log ${i + 1}`;
    if (e.seq !== undefined && typeof e.seq !== 'number') problems.push(`${where} has a damaged order number.`);
    if (e.type === 'undo') {
      const tg = evById.get(e.target);
      if (tg && tg.rowId !== e.rowId) problems.push(hw`${where} undoes a log from a different row.`);
      return;
    }
    const rev = rowById.get(e.rowId).revisions.find(r => r.revision === e.revision);
    const rule = normalizeRule(rev.rule);
    const t = typeof e.atMs === 'number' ? e.atMs : Date.parse(e.at);
    if (!isStr(e.boardDate) || !isStr(e.periodKey)) { problems.push(`${where} is missing its date or period.`); return; }
    if (!zones.some(z => localDate(t, z) === e.boardDate && periodAt(rule.period, t, z, e.revision).key === e.periodKey)) {
      problems.push(`${where} has a date or period that doesn’t match its time.`);
    }
  });
  const undone = new Set(events.filter(e => e.type === 'undo').map(e => e.target));
  const groups = new Map();
  for (const e of events) {
    if (e.type !== 'log' || undone.has(e.id)) continue;
    const k = `${e.rowId}|${e.revision}|${e.periodKey}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(e);
  }
  for (const list of groups.values()) {
    const row = rowById.get(list[0].rowId);
    const rule = normalizeRule(row.revisions.find(r => r.revision === list[0].revision).rule);
    const sum = list.reduce((s, e) => s + e.amount, 0);
    if (sum > goalOf(rule)) problems.push(`${row.name}: the logs in one period add up to more than its goal.`);
    if (rule.counting === 'distinct-day' && new Set(list.map(e => e.boardDate)).size !== list.length) problems.push(`${row.name}: a separate-days goal counts the same day twice.`);
    const named = list.filter(e => 'item' in e).map(e => e.item);
    if (rule.items && new Set(named).size !== named.length) problems.push(`${row.name}: a checklist item is ticked twice in one period.`);
  }
  // Extras only exist past a reached goal: every period with a live extra must have live logs that reach it
  // (a period with extras and no logs at all included).
  const seen = new Set();
  for (const x of events) {
    if (x.type !== 'extra' || undone.has(x.id)) continue;
    const k = `${x.rowId}|${x.revision}|${x.periodKey}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const row = rowById.get(x.rowId);
    const rev = row.revisions.find(r => r.revision === x.revision);
    const sum = (groups.get(k) || []).reduce((s, e) => s + e.amount, 0);
    if (sum < goalOf(normalizeRule(rev.rule))) problems.push(`${row.name}: extras are logged in a period whose goal is not reached.`);
  }
  return problems;
}

/**
 * Parses and checks a backup file's text. Returns {ok, problems, data, summary}.
 * data is a clean copy safe to write; nothing is written here.
 */
export function readBackup(text, channel = CHANNEL) {
  const problems = [];
  const fail = msg => ({ ok: false, problems: [msg], data: null, summary: null });
  if (typeof text !== 'string' || !text.trim()) return fail('The file is empty.');
  if (text.length > MAX_BACKUP_BYTES) return fail(gw('The file is too large to be a Bead Board backup.'));
  let raw;
  try { raw = JSON.parse(text); } catch { return fail(gw('This file is not a Bead Board backup (it is not readable as a backup file).')); }
  if (!raw || typeof raw !== 'object' || raw.app !== BACKUP_APP) return fail(gw('This file is not a Bead Board backup.'));
  if (raw.format !== BACKUP_FORMAT && raw.format !== BACKUP_FORMAT_NEW) return fail(`This backup was made by a newer or unknown version (format ${raw.format}). Update the app and try again.`);
  // A file from the preview copy (made-up sample data) must never replace a real board, and the
  // preview copy keeps to its own files: each side refuses the other's.
  const fromPreview = raw.channel === 'preview' || !!(raw.kv && typeof raw.kv === 'object' && raw.kv.settings && raw.kv.settings.sample === true);
  if (channel !== 'preview' && fromPreview) return fail('This file is from the preview copy with sample data. It can’t replace your real board.');
  if (channel === 'preview' && raw.channel !== 'preview' && !fromPreview) return fail('This file is from the real app. The preview copy keeps to its own sample data, so it can’t be loaded here.');
  if (!Array.isArray(raw.rows) || !Array.isArray(raw.events)) return fail(hw('The backup is missing its rows or logs.'));
  const kv = raw.kv && typeof raw.kv === 'object' ? raw.kv : {};
  if (!isValidZone(kv.zone)) problems.push('The backup has no valid board time zone.');

  const rowIds = new Set();
  const revs = new Map();
  const itemsOf = new Map();
  raw.rows.forEach((r, i) => {
    // Review m4.6 N1: a to-do is called a task in restore messages, not a habit.
    const where = `${r && r.todo === true && !CLASSIC ? 'Task' : hw('Row')} ${i + 1}${r && isStr(r.name) ? ` (${r.name})` : ''}`;
    if (!r || typeof r !== 'object') { problems.push(`${where} is not readable.`); return; }
    if (!isStr(r.id)) problems.push(`${where} has no ID.`);
    else if (rowIds.has(r.id)) problems.push(hw`${where} repeats another row's ID.`);
    else rowIds.add(r.id);
    for (const p of validateRowMeta(r)) problems.push(`${where}: ${p}`);
    if (!isNum(r.order)) problems.push(`${where} has no board position.`);
    if (r.todo !== undefined && typeof r.todo !== 'boolean') problems.push(`${where} has a damaged to-do mark.`);
    if (validateDue(r.due).length) problems.push(`${where} has a damaged due date.`);
    for (const p of validateTodoFields(r)) problems.push(`${where} has a ${p}.`);
    if (r.plan !== undefined) for (const p of validatePlan(r.plan, 0)) problems.push(`${where}: its build-up plan is not readable (${p})`);
    if (r.plan !== undefined && r.todo) problems.push(`${where} is a to-do with a build-up plan.`);
    if (!Array.isArray(r.revisions) || !r.revisions.length) { problems.push(`${where} has no goal.`); return; }
    const nums = new Set();
    for (const rev of r.revisions) {
      if (!rev || !isPosInt(rev.revision) || nums.has(rev.revision)) { problems.push(`${where} has a damaged goal record.`); continue; }
      nums.add(rev.revision);
      if (!isNum(rev.effectiveFrom)) problems.push(`${where} has a goal with no start time.`);
      for (const p of validateRule(normalizeRule(rev.rule || {}))) problems.push(`${where}: ${p}`);
      // A checklist goal: remember its item IDs, to check each log against the list it was made under.
      if (rev.rule && Array.isArray(rev.rule.items)) itemsOf.set(`${r.id}|${rev.revision}`, new Set(rev.rule.items.map(it => it && it.id)));
    }
    revs.set(r.id, nums);
  });

  const eventIds = new Set();
  const logIds = new Set();
  raw.events.forEach((e, i) => {
    const where = `Log ${i + 1}`;
    if (!e || typeof e !== 'object' || !isStr(e.id)) { problems.push(`${where} is not readable.`); return; }
    if (eventIds.has(e.id)) { problems.push(`${where} repeats another log's ID.`); return; }
    eventIds.add(e.id);
    if (!rowIds.has(e.rowId)) { problems.push(hw`${where} belongs to a row that is not in the backup.`); return; }
    if (!(revs.get(e.rowId) || new Set()).has(e.revision)) problems.push(`${where} refers to a goal that is not in the backup.`);
    if (!isStr(e.at) || !isFinite(Date.parse(e.at))) problems.push(`${where} has no valid time.`);
    if (e.type === 'log') {
      if (!isPosInt(e.amount)) problems.push(`${where} has an invalid amount.`);
      if (e.note !== undefined && (typeof e.note !== 'string' || e.note.length > MAX_NOTE)) problems.push(`${where} has a damaged note.`);
      // A log on a checklist goal names one item of that goal's own list; other logs name none.
      // One exception is allowed: a log on a checklist goal with no `item` field at all. That
      // is what an older version of the app writes if someone taps the row after a rollback.
      // It is kept as a tick without a name. Everything else about it is still checked: its
      // row, goal, time, date and period, a whole positive amount, and (below) that the period
      // does not add up to more than its goal. A log that does carry `item` must name a real
      // item of its own goal, exactly once.
      const items = itemsOf.get(`${e.rowId}|${e.revision}`);
      if (items) {
        if (!('item' in e)) { /* a tick without a name: tolerated */ }
        else if (!isStr(e.item) || !items.has(e.item)) problems.push(`${where} ticks an item that is not on its checklist.`);
        else if (e.amount !== 1) problems.push(`${where} ticks a checklist item more than once.`);
      } else if (e.item !== undefined) problems.push(hw`${where} ticks an item, but its row is not a checklist.`);
      logIds.add(e.id);
    } else if (e.type === 'extra') {
      // An extra: an amount logged past a reached goal, on a row that counts amounts.
      if (!isPosInt(e.amount) || e.amount > MAX_EXTRA) problems.push(`${where} has an invalid amount.`);
      const xr = raw.rows.find(r => r && r.id === e.rowId);
      const xv = xr && Array.isArray(xr.revisions) ? xr.revisions.find(r => r && r.revision === e.revision) : null;
      if (xr && xv && xv.rule && typeof xv.rule === 'object' && !takesExtra(xr, xv.rule)) problems.push(hw`${where} is an extra on a row that cannot take extras.`);
      if (e.item !== undefined) problems.push(`${where} is an extra that names a checklist item.`);
      if (e.note !== undefined && (typeof e.note !== 'string' || e.note.length > MAX_NOTE)) problems.push(`${where} has a damaged note.`);
      logIds.add(e.id);
    } else if (e.type === 'undo') {
      if (e.why !== undefined && !['removed', 'reset'].includes(e.why)) problems.push(`${where} has an unknown kind of correction.`);
    } else problems.push(`${where} has an unknown kind.`);
  });
  raw.events.forEach((e, i) => {
    if (e && e.type === 'undo' && !logIds.has(e.target)) problems.push(`Log ${i + 1} undoes a log that is not in the backup.`);
  });
  problems.push(...validateRoutines(kv.routines, rowIds));
  problems.push(...validateNewKv(kv));
  if (!problems.length) problems.push(...ruleChecks(raw.rows, raw.events, kv));
  if (problems.length > 12) problems.splice(12, problems.length - 12, `…and ${problems.length - 12} more problems.`);
  if (problems.length) return { ok: false, problems, data: null, summary: null };

  const logs = raw.events.filter(e => e.type === 'log').length;
  const data = {
    rows: JSON.parse(JSON.stringify(raw.rows)),
    events: JSON.parse(JSON.stringify(raw.events)),
    kv: Object.fromEntries(KV_KEYS.filter(k => kv[k] !== undefined).map(k => [k, kv[k]])),
  };
  return {
    ok: true, problems: [], data,
    summary: { rows: raw.rows.length, archived: raw.rows.filter(r => r.archived).length, logs, events: raw.events.length, exportedAt: raw.exportedAt || null, zone: kv.zone, appVersion: raw.appVersion || null,
      lists: Array.isArray(kv.lists) ? kv.lists.length : 0, dates: Array.isArray(kv.dates) ? kv.dates.length : 0, goals: Array.isArray(kv.goals) ? kv.goals.length : 0 },
  };
}

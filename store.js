// Bead Board M2: on-device storage (IndexedDB). Each write is one transaction, so the
// duplicate check, period/eligibility check, goal check and commit happen together, even
// across tabs. Version 2 adds schedules; an M1 board is upgraded in place with nothing lost.
import {
  goalOf, normalizeRule, validateRule, validateRowMeta, rowMeta, sameRule, checkLogAmount, undoneIds, liveLogs, liveEntries, takesExtra, checkExtraAmount,
  rowState, revisionAt, ruleStart, unitWord, TODO_RULE, TODO_CATEGORY, MAX_TODO_TITLE, validateDue,
} from './model.js';
import { hw, CLASSIC } from './words.js';
import { stampFunOff } from './rewards.js';
import { DB_NAME } from './channel.js';
import { onBoard, nameKey } from './packs.js';
import { moveToTomorrow, undoMove, nextOccurrence, nextOccurrenceId, validateShowDays, validateRepeat, skipOnce, validateNote, validateCal } from './todos.js';
import { deviceZone, isValidZone, localDate, periodAt, dateLabel, WEEK_START, startOfDate } from './calendar.js';
import { planTakes, validatePlan, planDecision, ruleForGoal, newPlan, PLAN_NEED, PLAN_OF } from './plan.js';
import { validateRoutines, MAX_NOTE } from './extras.js';
import { NEW_KV, validateNewKey } from './boardkeys.js';
import { ruleOf } from './dates.js';

// The database name comes from the channel: the real app's name never changes; the preview
// copy has one of its own (see channel.js).
const DB_VERSION = 2;
export const SCHEMA = 2;

const req = r => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
const finished = t => new Promise((resolve, reject) => {
  t.oncomplete = () => resolve();
  t.onabort = () => reject(t.error || new DOMException('Transaction aborted', 'AbortError'));
  t.onerror = () => {};
});

export function newId() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
}

/**
 * M1 → M2: every existing row becomes a one-time row (its rule and logs keep their meaning),
 * each revision gets the instant it started, and each log gets its board date and period.
 * The original M1 rows are kept in kv 'm1Backup'. Runs inside the version-change transaction,
 * so it either completes fully or leaves the M1 board untouched.
 */
function migrateFromV1(tx) {
  const kv = tx.objectStore('kv');
  const zoneReq = kv.get('zone');
  zoneReq.onsuccess = () => {
    const zone = isValidZone(zoneReq.result) ? zoneReq.result : deviceZone();
    kv.put(zone, 'zone');
    kv.put(WEEK_START, 'weekStart');
    const backup = [];
    tx.objectStore('rows').openCursor().onsuccess = e => {
      const cur = e.target.result;
      if (!cur) { kv.put({ rows: backup, migratedAt: new Date().toISOString(), from: 1, to: 2 }, 'm1Backup'); return; }
      const row = cur.value;
      backup.push(JSON.parse(JSON.stringify(row)));
      const revisions = (row.revisions && row.revisions.length ? row.revisions : [{ revision: row.revision || 1, rule: row.rule, startedAt: row.createdAt }])
        .map(r => ({ revision: r.revision, rule: normalizeRule(r.rule), startedAt: r.startedAt, effectiveFrom: Date.parse(r.startedAt) || 0 }));
      // Make sure the revision M1 treated as current is the one in force now.
      const current = revisions.find(r => r.revision === row.revision);
      if (current) for (const r of revisions) if (r !== current && r.effectiveFrom > current.effectiveFrom) r.effectiveFrom = current.effectiveFrom - 1;
      const { rule, revision, ...rest } = row;
      cur.update({ ...rest, revisions, migratedFrom: 1 });
      cur.continue();
    };
    tx.objectStore('events').openCursor().onsuccess = e => {
      const cur = e.target.result;
      if (!cur) return;
      const ev = cur.value;
      const atMs = Date.parse(ev.at) || 0;
      const add = { atMs, boardDate: localDate(atMs, zone), periodKey: 'once:' + ev.revision };
      if (ev.type === 'log' && ev.rule) add.rule = normalizeRule(ev.rule);
      cur.update({ ...ev, ...add });
      cur.continue();
    };
  };
}

export async function openStore(name = DB_NAME) {
  const open = indexedDB.open(name, DB_VERSION);
  open.onupgradeneeded = e => {
    const db = open.result;
    if (e.oldVersion < 1) {
      db.createObjectStore('rows', { keyPath: 'id' });
      const ev = db.createObjectStore('events', { keyPath: 'id' });
      ev.createIndex('rowId', 'rowId');
      db.createObjectStore('kv');
      const kv = open.transaction.objectStore('kv');
      kv.put(deviceZone(), 'zone');
      kv.put(WEEK_START, 'weekStart');
    } else if (e.oldVersion === 1) {
      migrateFromV1(open.transaction);
    }
    open.transaction.objectStore('kv').put(SCHEMA, 'schema');
  };
  const db = await req(open);
  const store = new Store(db);
  // A newer version of the app opened this board: let go of it and tell the page,
  // which reloads so the new version runs (review F1).
  db.onversionchange = () => { db.close(); store.closed = true; if (store.onVersionChange) store.onVersionChange(); };
  return store;
}

const fail = (code, message) => { const e = new Error(message); e.code = code; return e; };

// Board settings that travel with a board (backups and safety copies).
const BOARD_KV = ['zone', 'weekStart', 'seq', 'collapsed', 'settings', 'setupDone', 'zoneHistory', 'lastExport', 'picks', 'routines', ...NEW_KV];
// This device's reward memory (which moments were shown, the Monday recap, held-back notes).
// Not in backup files, but kept in saved boards, so putting one back brings it back too.
const DEVICE_KV = ['moments', 'momentsDue', 'recapSeen', 'notesDue'];
const COPY_KV = [...BOARD_KV, ...DEVICE_KV];
// Review m4.9 L1: a saved board records every device key, an absent one as null, so putting it back
// clears what the board never had (held-back notes from a newer board would otherwise be announced).
const copyKv = all => {
  const cur = Object.fromEntries(Object.entries(all).filter(([k]) => COPY_KV.includes(k)));
  for (const k of DEVICE_KV) if (!(k in cur)) cur[k] = null;
  return cur;
};
// Saved boards made before m4.9-2026-12-03.3 left absent keys out; for these two, absent means none.
const HELD_KV = ['notesDue', 'momentsDue'];
export const SAFETY_COPIES = 3;
export const CLEAR_SCOPES = ['habits', 'tasks', 'all'];
// kv entries holding whole-board copies: never part of the everyday load (review H3).
const HEAVY_KV = ['safetyCopies', 'preRestore', 'm1Backup'];

export function boardSummary(rows, events) {
  const logs = events.filter(e => e.type === 'log');
  const last = logs.reduce((m, e) => (e.at > m ? e.at : m), '');
  return { rows: rows.length, logs: logs.length, lastLog: last || null };
}

/** Saved safety copies, newest first. An M3 'preRestore' copy is treated as one of them. */
export function safetyStack(kv) {
  const stack = Array.isArray(kv.safetyCopies) ? [...kv.safetyCopies] : [];
  const pre = kv.preRestore;
  if (pre && pre.data && !stack.some(c => c.id === 'pre-restore')) {
    stack.push({ id: 'pre-restore', savedAt: pre.savedAt, reason: 'before-restore', summary: boardSummary(pre.data.rows || [], pre.data.events || []), data: pre.data });
  }
  // Newest first; copies saved at the same moment keep their order (stable sort).
  return stack.sort((a, b) => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : 0));
}

class Store {
  constructor(db) { this.db = db; this.now = () => Date.now(); }

  /**
   * The board for every redraw. Whole-board copies kept for safety (safety copies, the M3
   * pre-restore copy, the M1 upgrade backup) are skipped here and read only by Settings
   * through loadSafety(), so taps stay quick however many copies are kept (review H3).
   */
  async loadAll() {
    const t = this.db.transaction(['rows', 'events', 'kv'], 'readonly');
    const kvStore = t.objectStore('kv');
    const [rows, events, keys] = await Promise.all([
      req(t.objectStore('rows').getAll()),
      req(t.objectStore('events').getAll()),
      req(kvStore.getAllKeys()),
    ]);
    const wanted = keys.filter(k => !HEAVY_KV.includes(k));
    const values = await Promise.all(wanted.map(k => req(kvStore.get(k))));
    const kv = Object.fromEntries(wanted.map((k, i) => [k, values[i]]));
    events.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    return { rows, events, kv, zone: isValidZone(kv.zone) ? kv.zone : deviceZone() };
  }

  /** The saved boards (safety copies), newest first. Only Settings needs these. */
  async loadSafety() {
    const t = this.db.transaction('kv', 'readonly');
    const kv = t.objectStore('kv');
    const [safetyCopies, preRestore] = await Promise.all([req(kv.get('safetyCopies')), req(kv.get('preRestore'))]);
    return safetyStack({ safetyCopies, preRestore });
  }

  /**
   * Saves today's three for a date unless another tab already did, merging inside one write
   * so a stale tab can't overwrite newer picks (review H6). Picks are never pruned, so bonus
   * beads earned from them stay (review H2; about 40 KB a year). Returns the stored picks.
   */
  async savePicks(date, ids) {
    const t = this.db.transaction('kv', 'readwrite');
    const kv = t.objectStore('kv');
    const picks = (await req(kv.get('picks'))) || {};
    if (!picks[date]) { picks[date] = ids; kv.put(picks, 'picks'); }
    await finished(t);
    return picks;
  }

  /** Codex demo 3 (m4.11): swaps one date's picks, only if they are still the ones the caller saw. */
  async replacePicks(date, from, ids) {
    const t = this.db.transaction('kv', 'readwrite');
    const kv = t.objectStore('kv');
    const picks = (await req(kv.get('picks'))) || {};
    if (JSON.stringify(picks[date] || null) === JSON.stringify(from)) { picks[date] = ids; kv.put(picks, 'picks'); }
    await finished(t);
    return picks;
  }

  async setKv(key, value) {
    const t = this.db.transaction('kv', 'readwrite');
    t.objectStore('kv').put(value, key);
    await finished(t);
  }

  /**
   * Sets one key of the saved open/closed map (categories, and checklist rows' item lists).
   * The map is read and written in one transaction, so a tab holding an older copy of the
   * map cannot wipe a choice made in another tab.
   */
  async setCollapsed(key, value) {
    const t = this.db.transaction('kv', 'readwrite');
    const kv = t.objectStore('kv');
    const map = { ...((await req(kv.get('collapsed'))) || {}) };
    map[key] = !!value;
    kv.put(map, 'collapsed');
    await finished(t);
    return map;
  }

  async #zone(kvStore) {
    const z = await req(kvStore.get('zone'));
    if (isValidZone(z)) return z;
    const d = deviceZone();
    kvStore.put(d, 'zone');
    return d;
  }

  async #nextSeq(kvStore) {
    const seq = ((await req(kvStore.get('seq'))) || 0) + 1;
    kvStore.put(seq, 'seq');
    return seq;
  }

  /** Adds a new row. Returns the saved row. */
  async addRow({ name, category, subgroup, group, when, rule: input }) {
    const rule = normalizeRule(input);
    const meta = rowMeta({ name, category, subgroup, group, when });
    const problems = [...validateRowMeta(meta), ...validateRule(rule)];
    if (problems.length) throw new Error(problems.join(' '));
    const t = this.db.transaction(['rows', 'kv'], 'readwrite');
    const kv = t.objectStore('kv');
    const zone = await this.#zone(kv);
    const rows = await req(t.objectStore('rows').getAll());
    const now = this.now();
    const iso = new Date(now).toISOString();
    const row = {
      id: newId(), ...meta, order: rows.reduce((m, r) => Math.max(m, r.order), 0) + 1, archived: false,
      revisions: [{ revision: 1, rule, startedAt: iso, effectiveFrom: ruleStart(rule, now, zone) }],
      createdAt: iso, updatedAt: iso,
    };
    t.objectStore('rows').put(row);
    kv.put(true, 'setupDone');
    await finished(t);
    return row;
  }

  /**
   * Adds what the user ticked in a starter pack, in one write: ordinary rows, repeating
   * to-dos, and routines over rows by name. Names already on the board are skipped here too
   * (checked inside the write), so adding the same pack twice, even from two tabs, never
   * makes a duplicate. Returns {rows, todos, routines, skipped}.
   */
  async addPack({ rows: wantRows = [], todos: wantTodos = [], routines: wantRoutines = [] }) {
    const t = this.db.transaction(['rows', 'events', 'kv'], 'readwrite');
    const rowsStore = t.objectStore('rows');
    const kv = t.objectStore('kv');
    const abort = err => { t.abort(); return finished(t).catch(() => {}).then(() => { throw err; }); };
    const zone = await this.#zone(kv);
    const [all, events, routinesNow] = await Promise.all([req(rowsStore.getAll()), req(t.objectStore('events').getAll()), req(kv.get('routines'))]);
    const have = onBoard(all, events, routinesNow);
    const now = this.now();
    const iso = new Date(now).toISOString();
    let order = all.reduce((m, r) => Math.max(m, r.order), 0);
    const key = nameKey;   // m4.26: the same matching as onBoard (' and ’ alike)
    const out = { rows: [], todos: [], routines: [], skipped: [], noRows: [], elsewhere: [] };
    // Starter packs (m4.13, build B): every name a job has gone by (`aka`), on both sides. A job already
    // kept as a habit is not added again as a task, and the other way round ("elsewhere").
    const names = w => [w.name, ...(Array.isArray(w.aka) ? w.aka.filter(n => typeof n === 'string') : [])].map(key);
    const other = (w, set) => !CLASSIC && names(w).some(n => set.has(n));
    for (const w of wantRows) {
      const rule = normalizeRule(w.rule);
      const meta = rowMeta(w);
      const problems = [...validateRowMeta(meta), ...validateRule(rule)];
      if (problems.length) return abort(fail('invalid', problems.join(' ')));
      if (names(w).some(n => have.rows.has(n))) { out.skipped.push(meta.name); continue; }
      if (other(w, have.todos)) { out.skipped.push(meta.name); out.elsewhere.push({ name: meta.name, as: 'task' }); continue; }
      const row = { id: newId(), ...meta, order: ++order, archived: false,
        revisions: [{ revision: 1, rule, startedAt: iso, effectiveFrom: ruleStart(rule, now, zone) }], createdAt: iso, updatedAt: iso };
      if (w.plan !== undefined && w.plan !== null) {
        // A build-up plan chosen in the pack starts today: today counts as decided, as for any new plan.
        const goal = goalOf(rule);
        const plan = { ...newPlan(goal, { target: w.plan }), decided: periodAt(rule.period, Math.max(now, row.revisions[0].effectiveFrom), zone, 1).key };
        const bad = planTakes(row, rule) ? validatePlan(plan, goal) : ['A build-up plan needs a habit counted in amounts, every day or every week.'];
        if (bad.length) return abort(fail('invalid', bad.join(' ')));
        row.plan = plan;
      }
      // m4.20: the Plan the week habit opens Week ahead from its card (older versions ignore the mark).
      if (w.opensWeek === true) row.opensWeek = true;
      rowsStore.put(row);
      have.rows.set(key(meta.name), row.id);
      out.rows.push(row);
    }
    for (const w of wantTodos) {
      const name = (w.name || '').trim();
      const due = w.due ? { date: w.due.date, time: w.due.time || null, seq: 0 } : null;
      if (!name || name.length > MAX_TODO_TITLE || validateDue(due).length || validateRepeat(w.repeat).length || validateShowDays(w.showDays).length) return abort(fail('invalid', 'That pack has a to-do this app can’t save.'));
      if (names(w).some(n => have.todos.has(n))) { out.skipped.push(name); continue; }
      if (other(w, have.rows)) { out.skipped.push(name); out.elsewhere.push({ name, as: 'habit' }); continue; }
      const row = { id: newId(), name, category: TODO_CATEGORY, subgroup: null, todo: true, order: ++order, archived: false,
        revisions: [{ revision: 1, rule: { ...TODO_RULE }, startedAt: iso, effectiveFrom: now }], createdAt: iso, updatedAt: iso };
      if (due) row.due = due;
      if (w.repeat) row.repeat = { every: w.repeat.every, unit: w.repeat.unit, ...(w.repeat.after === true ? { after: true } : {}) };
      if (Number.isInteger(w.showDays)) row.showDays = w.showDays;
      // m4.14: a pack task may come with a short note (the steps of a seasonal job, "write your filter size here").
      if (typeof w.note === 'string' && w.note.trim()) {
        if (validateNote(w.note.trim()).length) return abort(fail('invalid', 'That pack has a to-do this app can’t save.'));
        row.note = w.note.trim();
      }
      rowsStore.put(row);
      have.todos.add(key(name));
      out.todos.push(row);
    }
    const list = Array.isArray(routinesNow) ? [...routinesNow] : [];
    for (const w of wantRoutines) {
      const name = (w.name || '').trim();
      if (have.routines.has(key(name))) { out.skipped.push(name); continue; }
      // Steps are the named rows that are on the board now (already there or just added).
      const rowIds = (w.rowNames || []).map(n => have.rows.get(key(n))).filter(Boolean);
      // A routine none of whose rows are on the board is not added, and is reported as that,
      // not as "already on your board" (review N1).
      if (!name || name.length > 40 || !rowIds.length) { out.noRows.push(name); continue; }
      const routine = { id: newId(), name, rowIds };
      list.push(routine);
      have.routines.add(key(name));
      out.routines.push(routine);
    }
    if (out.routines.length) {
      const ids = new Set([...all.map(r => r.id), ...out.rows.map(r => r.id)]);
      const problems = validateRoutines(list, ids);
      if (problems.length) return abort(fail('invalid', problems.join(' ')));
      kv.put(list, 'routines');
    }
    if (out.rows.length || out.todos.length) kv.put(true, 'setupDone');
    await finished(t);
    return out;
  }

  /**
   * A correction on a row's current period: 'last' takes back its latest log, 'reset' takes
   * back every log in the period. Nothing is deleted: each log gets a recorded reversal (the
   * same kind of entry as Undo, marked 'removed' or 'reset'), so History shows what happened
   * and rewards, which are worked out from the logs, follow. Past periods are never touched.
   * actionId is made once per tap, so a replay changes nothing; `expectedTotal` is the total
   * the user was shown, `expectedLast` the ID of the log shown as the last one and
   * `expectedLogs` how many logs were counted, so a change made in another tab since then
   * is refused.
   */
  async correct(rowId, { actionId, kind, expectedTotal, expectedLast, expectedLogs }) {
    const t = this.db.transaction(['rows', 'events', 'kv'], 'readwrite');
    const evStore = t.objectStore('events');
    const kv = t.objectStore('kv');
    const stop = result => { t.abort(); return finished(t).catch(() => {}).then(() => result); };
    const existing = await req(evStore.get(actionId));
    if (existing) return stop({ status: existing.type === 'undo' && existing.rowId === rowId ? 'replay' : 'rejected', reason: 'That action was already used.' });
    const row = await req(t.objectStore('rows').get(rowId));
    if (!row || row.archived) return stop({ status: 'rejected', reason: hw('That row is no longer on the board.') });
    if (kind !== 'last' && kind !== 'reset') return stop({ status: 'rejected', reason: 'Unknown correction.' });
    const events = await req(evStore.index('rowId').getAll(rowId));
    const zone = await this.#zone(kv);
    const now = this.now();
    const st = rowState(row, events, now, zone);
    if (!st.started) return stop({ status: 'rejected', reason: hw('This row hasn’t started yet.') });
    // Logs and extras together: the last one logged is the one "Remove last log" takes back.
    const logs = liveEntries(events, rowId, st.rev.revision, st.period.key);
    if (!logs.length) return stop({ status: 'rejected', reason: 'There is nothing logged in this period.' });
    // The same total can hide a different set of logs (another tab undid one tick and made
    // another), so the caller also says which log it showed as the last one and how many
    // logs it counted. Any difference is refused: the confirm named something else.
    if ((expectedTotal !== undefined && st.total !== expectedTotal)
      || (expectedLast !== undefined && logs[logs.length - 1].id !== expectedLast)
      || (expectedLogs !== undefined && logs.length !== expectedLogs)) return stop({ status: 'rejected', reason: 'The board changed. Check the numbers and try again.' });
    const targets = kind === 'reset' ? logs : [logs[logs.length - 1]];
    const iso = new Date(now).toISOString();
    let i = 0;
    for (const target of targets) {
      const seq = await this.#nextSeq(kv);
      evStore.add({
        id: i === 0 ? actionId : `${actionId}-${i}`, type: 'undo', seq, rowId, revision: target.revision, target: target.id,
        amount: target.amount, at: iso, atMs: now, periodKey: target.periodKey, why: kind === 'reset' ? 'reset' : 'removed', batch: actionId,
      });
      i++;
    }
    // The Undo bar must not offer to undo a log that was just taken back.
    const undo = await req(kv.get('undo'));
    if (undo && targets.some(x => x.id === undo.eventId)) kv.delete('undo');
    await finished(t);
    const removed = targets.filter(x => x.type === 'log').reduce((s, x) => s + x.amount, 0);
    const removedExtra = targets.filter(x => x.type === 'extra').reduce((s, x) => s + x.amount, 0);
    return { status: 'committed', kind, logs: targets.length, before: st.total, after: st.total - removed, extraAfter: (st.extra || 0) - removedExtra };
  }

  /**
   * Removes finished to-dos from the Done list. This only sets a mark on the to-do: its log,
   * its bead and its history stay, and it stays in backups. Marking again changes nothing.
   */
  async hideDone(rowIds) {
    const t = this.db.transaction('rows', 'readwrite');
    const s = t.objectStore('rows');
    let n = 0;
    for (const id of rowIds) {
      const row = await req(s.get(id));
      if (row && row.todo && !row.doneHidden) { row.doneHidden = true; s.put(row); n++; }
    }
    await finished(t);
    return n;
  }

  /**
   * "Bring back": puts a fresh copy of a finished to-do on the list. The finished one, its log
   * and its bead stay as they are. If an open to-do with that name is already there, nothing
   * is added (so a double tap can't make two). Returns {row, already}.
   */
  async bringBack(rowId) {
    const t = this.db.transaction(['rows', 'events', 'kv'], 'readwrite');
    const s = t.objectStore('rows');
    const kv = t.objectStore('kv');
    const [all, events, undo] = await Promise.all([req(s.getAll()), req(t.objectStore('events').getAll()), req(kv.get('undo'))]);
    const src = all.find(r => r.id === rowId);
    if (!src || !src.todo) { t.abort(); await finished(t).catch(() => {}); throw new Error('That to-do no longer exists.'); }
    const have = onBoard(all, events, []);
    if (have.todos.has(nameKey(src.name))) { await finished(t); return { row: null, already: true }; }
    const now = this.now();
    const iso = new Date(now).toISOString();
    const row = {
      id: newId(), name: src.name, category: TODO_CATEGORY, subgroup: null, todo: true,
      order: all.reduce((m, r) => Math.max(m, r.order), 0) + 1, archived: false,
      revisions: [{ revision: 1, rule: { ...TODO_RULE }, startedAt: iso, effectiveFrom: now }], createdAt: iso, updatedAt: iso,
    };
    s.put(row);
    // The Undo bar must not still offer to un-finish the original: that would leave two
    // identical open to-dos (review L1).
    if (undo && undo.rowId === src.id) kv.delete('undo');
    await finished(t);
    return { row, already: false };
  }

  /** Adds a to-do: a one-time row worth one bead, from just a title. Returns the saved row. */
  async addTodo(title, { due = null } = {}) {
    const name = (title || '').trim();
    if (!name) throw fail('invalid', 'Type what needs doing first.');
    if (name.length > MAX_TODO_TITLE) throw fail('invalid', `Keep it to ${MAX_TODO_TITLE} characters or fewer.`);
    if (due && validateDue(due).length) throw fail('invalid', validateDue(due).join(' '));
    const t = this.db.transaction(['rows', 'kv'], 'readwrite');
    const rows = await req(t.objectStore('rows').getAll());
    const now = this.now();
    const iso = new Date(now).toISOString();
    const row = {
      id: newId(), name, category: TODO_CATEGORY, subgroup: null, todo: true,
      order: rows.reduce((m, r) => Math.max(m, r.order), 0) + 1, archived: false,
      revisions: [{ revision: 1, rule: { ...TODO_RULE }, startedAt: iso, effectiveFrom: now }],
      createdAt: iso, updatedAt: iso,
    };
    if (due) row.due = { date: due.date, time: due.time || null, seq: 0 };
    t.objectStore('rows').put(row);
    await finished(t);
    return row;
  }

  /**
   * "Tomorrow": the to-do leaves Ready now until tomorrow (board zone); a date that is today
   * or past moves with it. The move is kept on the row as history. Returns {row, move}.
   */
  async moveTomorrow(rowId) {
    const t = this.db.transaction(['rows', 'kv'], 'readwrite');
    const s = t.objectStore('rows');
    const row = await req(s.get(rowId));
    if (!row || !row.todo) { t.abort(); await finished(t).catch(() => {}); throw new Error('That to-do no longer exists.'); }
    const zone = await this.#zone(t.objectStore('kv'));
    const now = this.now();
    const res = moveToTomorrow(row, localDate(now, zone), new Date(now).toISOString(), newId());
    // A repeating task moved to tomorrow still counts its repeat from the date it was due (review m4.6 L4).
    if (row.repeat && row.due && res.row.due && res.row.due.date !== row.due.date) res.row.repeatBase = row.repeatBase || row.due.date;
    res.row.updatedAt = new Date(now).toISOString();
    s.put(res.row);
    await finished(t);
    return res;
  }

  /** Takes back the latest "Tomorrow" on a to-do. Returns the row, or null if it no longer applies. */
  async undoMove(rowId, moveId) {
    const t = this.db.transaction('rows', 'readwrite');
    const s = t.objectStore('rows');
    const row = await req(s.get(rowId));
    const next = row && row.todo ? undoMove(row, moveId) : null;
    if (next && next.repeatBase && (!next.due || next.due.date === next.repeatBase)) delete next.repeatBase;
    if (next) { next.updatedAt = new Date(this.now()).toISOString(); s.put(next); }
    await finished(t);
    return next;
  }

  /**
   * Changes a to-do's title, its optional due date and time (`due: null` clears it), how many
   * days before its date it shows (`showDays`), and its repeat (`repeat: null` clears it).
   * Each change of the due time raises its counter, so a newer Calendar file replaces an older one.
   */
  /** Tasks deep dive B1 (m4.12): "Skip this time" on a repeating task. Returns {row, before}, or null if it can't be skipped. */
  async skipTodo(rowId) {
    const t = this.db.transaction(['rows', 'kv'], 'readwrite');
    const s = t.objectStore('rows');
    const row = await req(s.get(rowId));
    if (!row || !row.todo || row.archived) { t.abort(); await finished(t).catch(() => {}); throw new Error('That task no longer exists.'); }
    const zone = await this.#zone(t.objectStore('kv'));
    const iso = new Date(this.now()).toISOString();
    const res = skipOnce(row, localDate(this.now(), zone), iso);
    if (!res) { await finished(t); return null; }
    res.row.updatedAt = iso;
    s.put(res.row);
    await finished(t);
    return { row: res.row, before: row };
  }

  /**
   * Puts a task back as it was before one change (the bottom Undo, m4.12), only if nothing else changed it
   * since: its `updatedAt` must still be the one that change left. Returns the row, or null.
   */
  async putTodoBack(before, expectUpdatedAt) {
    const t = this.db.transaction('rows', 'readwrite');
    const s = t.objectStore('rows');
    const row = await req(s.get(before.id));
    if (!row || !row.todo || row.updatedAt !== expectUpdatedAt) { await finished(t); return null; }
    const back = { ...before, updatedAt: new Date(this.now()).toISOString() };
    if (back.due) back.due = { ...back.due, seq: ((row.due && row.due.seq) || 0) + 1 };
    s.put(back);
    await finished(t);
    return back;
  }

  /** B5 (m4.12): remembers what Calendar was given for this task (`cal: null` forgets it). */
  async setTodoCal(rowId, cal) {
    const t = this.db.transaction('rows', 'readwrite');
    const s = t.objectStore('rows');
    const row = await req(s.get(rowId));
    if (!row || !row.todo) { await finished(t); return null; }
    if (cal === null) delete row.cal;
    else {
      if (validateCal(cal).length) { t.abort(); await finished(t).catch(() => {}); throw fail('invalid', validateCal(cal).join(' ')); }
      row.cal = cal;
    }
    s.put(row);
    await finished(t);
    return row;
  }

  async setTodo(rowId, { name, due, showDays, repeat, note } = {}, { keepRepeatDate = false } = {}) {
    const t = this.db.transaction('rows', 'readwrite');
    const s = t.objectStore('rows');
    const row = await req(s.get(rowId));
    const abort = err => { t.abort(); return finished(t).catch(() => {}).then(() => { throw err; }); };
    if (!row || !row.todo) return abort(new Error('That to-do no longer exists.'));
    if (name !== undefined) {
      const title = (name || '').trim();
      if (!title || title.length > MAX_TODO_TITLE) return abort(fail('invalid', `Give it a title of ${MAX_TODO_TITLE} characters or fewer.`));
      row.name = title;
    }
    if (due === null) { delete row.due; delete row.showFrom; }
    else if (due !== undefined) {
      const next = { date: due.date, time: due.time || null };
      const problems = validateDue(next);
      if (problems.length) return abort(fail('invalid', problems.join(' ')));
      const prev = row.due;
      const same = prev && prev.date === next.date && (prev.time || null) === next.time;
      // A newly chosen date decides when it shows again; an earlier "Tomorrow" no longer applies.
      if (!prev || prev.date !== next.date) delete row.showFrom;
      row.due = { ...next, seq: prev ? (prev.seq || 0) + (same ? 0 : 1) : 0 };
      if (!prev || prev.date !== next.date) {
        // "Tonight" moves only this time: the repeat still counts from the date it was due (review m4.6 L4).
        // A date chosen by hand is the new date the repeat counts from, and its day of the month.
        if (keepRepeatDate && row.repeat && prev) row.repeatBase = row.repeatBase || prev.date;
        else {
          delete row.repeatBase;
          if (row.repeat && row.repeat.day !== undefined) row.repeat = { ...row.repeat, day: Number(next.date.slice(8, 10)) };
          // Build M (m4.17): a "second Sunday" repeat takes the new date's weekday and week of the month.
          if (row.repeat && row.repeat.nth) { const r = ruleOf(next.date); row.repeat = { ...row.repeat, nth: { nth: r.nth, weekday: r.weekday } }; }
        }
      }
    }
    if (showDays !== undefined) {
      if (validateShowDays(showDays).length) return abort(fail('invalid', validateShowDays(showDays).join(' ')));
      if (showDays !== row.showDays) delete row.showFrom;
      row.showDays = showDays;
    }
    if (repeat === null) delete row.repeat;
    else if (repeat !== undefined) {
      if (validateRepeat(repeat).length) return abort(fail('invalid', validateRepeat(repeat).join(' ')));
      row.repeat = { every: repeat.every, unit: repeat.unit, ...(repeat.after === true ? { after: true } : {}), ...(repeat.nth ? { nth: { nth: repeat.nth.nth, weekday: repeat.nth.weekday } } : {}) };
      // Months and years remember their day of the month (review m4.6 M2).
      const anchor = row.repeatBase || (row.due && row.due.date);
      if ((repeat.unit === 'months' || repeat.unit === 'years') && anchor) row.repeat.day = Number(anchor.slice(8, 10));
    }
    if (!row.repeat) delete row.repeatBase;
    // Tasks deep dive 10 (m4.12): an optional short note (an account number, a phone number, a code).
    if (note !== undefined) {
      const text = typeof note === 'string' ? note.trim() : '';
      if (!text) delete row.note;
      else if (validateNote(text).length) return abort(fail('invalid', validateNote(text).join(' ')));
      else row.note = text;
    }
    row.updatedAt = new Date(this.now()).toISOString();
    s.put(row);
    await finished(t);
    return row;
  }

  /** One-time date stamp for bonuses switched off before dates were kept (review J1). */
  async stampFunOff(today) {
    const t = this.db.transaction('kv', 'readwrite');
    const kv = t.objectStore('kv');
    const cur = await req(kv.get('settings'));
    const next = stampFunOff(cur, today);
    if (next) kv.put(next, 'settings');
    await finished(t);
    return next || cur;
  }

  /**
   * Edits a row. Name and grouping change in place, keeping the row ID.
   * A rule change (goal, unit, repeat or counting) applies going forward:
   *  - no logs yet under the current rule: it is replaced now;
   *  - a recurring row with logs in the current period: the new rule waits for the next
   *    reset (outcome 'pending'), so this period keeps its meaning;
   *  - a recurring row with no logs this period: a new revision starts now;
   *  - a one-time row with logs: needs startFresh (closes the old attempt, history kept).
   * Earlier logs always keep the rule they were made under.
   */
  async editRow(rowId, { name, category, subgroup, group, when, rule: input }, { startFresh = false } = {}) {
    const rule = normalizeRule(input);
    const t = this.db.transaction(['rows', 'events', 'kv'], 'readwrite');
    const rowsStore = t.objectStore('rows');
    const row = await req(rowsStore.get(rowId));
    const abort = err => { t.abort(); return finished(t).catch(() => {}).then(() => { throw err; }); };
    if (!row) return abort(new Error(hw('That row no longer exists.')));
    // A caller that leaves out the group or time of day keeps the row's own.
    const meta = rowMeta({ name, category, subgroup, group: group === undefined ? row.group : group, when: when === undefined ? row.when : when });
    const problems = [...validateRowMeta(meta), ...validateRule(rule)];
    if (problems.length) return abort(new Error(problems.join(' ')));
    const zone = await this.#zone(t.objectStore('kv'));
    const now = this.now();
    const iso = new Date(now).toISOString();
    const cur = revisionAt(row, now);
    const pending = row.revisions.find(r => r.effectiveFrom > now);
    const latest = pending || cur;
    // The edit form has no field for an exact goal (32 at 5 per tap). When the gems and the amount
    // per tap are unchanged, the exact goal stays, so a rename or a category change never moves it.
    const lr = latest ? normalizeRule(latest.rule) : null;
    if (lr && lr.goal !== undefined && rule.goal === undefined && !rule.items && rule.beads === lr.beads && rule.perBead === lr.perBead
      && rule.unit === lr.unit && rule.period === lr.period && rule.counting === lr.counting) rule.goal = lr.goal;
    let outcome = 'updated';
    let effectiveFrom = null;
    if (pending && cur && sameRule(cur.rule, rule)) {
      // Changed back to the goal already in force: drop the waiting change (review F6).
      row.revisions = row.revisions.filter(r => r !== pending);
      outcome = 'cancelled';
    } else if (!sameRule(latest.rule, rule)) {
      const events = await req(t.objectStore('events').index('rowId').getAll(rowId));
      const undone = undoneIds(events);
      const nextRevision = Math.max(...row.revisions.map(r => r.revision)) + 1;
      const keepStarted = () => row.revisions.filter(r => r.effectiveFrom <= now);
      if (!cur) {
        // Nothing has started yet (a separate-days row waiting for its first full period).
        pending.rule = rule; pending.effectiveFrom = ruleStart(rule, now, zone); pending.startedAt = iso;
        effectiveFrom = pending.effectiveFrom;
        outcome = effectiveFrom > now ? 'pending' : 'updated';
      } else {
        const curRule = normalizeRule(cur.rule);
        const everLogged = events.some(e => e.type === 'log' && e.revision === cur.revision);
        const period = periodAt(curRule.period, now, zone, cur.revision);
        const liveThisPeriod = liveLogs(events, rowId, cur.revision, period.key, undone).length > 0;
        if (!everLogged) {
          row.revisions = keepStarted();
          // Nothing was ever logged under this rule. If the new rule starts now it simply
          // replaces it; if it starts later, the current rule stays in force until then and
          // the new one waits as a pending revision (review F2).
          const start = ruleStart(rule, now, zone);
          if (start > now) {
            row.revisions.push({ revision: pending ? pending.revision : nextRevision, rule, startedAt: iso, effectiveFrom: start });
            outcome = 'pending';
          } else {
            cur.rule = rule; cur.startedAt = iso;
          }
          effectiveFrom = start > now ? start : cur.effectiveFrom;
        } else if (curRule.period === 'once') {
          if (!startFresh && liveThisPeriod) return abort(fail('needs-fresh-start', 'needs-fresh-start'));
          row.revisions = keepStarted();
          effectiveFrom = ruleStart(rule, now, zone);
          row.revisions.push({ revision: nextRevision, rule, startedAt: iso, effectiveFrom });
          outcome = effectiveFrom > now ? 'pending' : 'new-revision';
        } else if (!liveThisPeriod) {
          row.revisions = keepStarted();
          effectiveFrom = ruleStart(rule, now, zone);
          row.revisions.push({ revision: nextRevision, rule, startedAt: iso, effectiveFrom });
          outcome = effectiveFrom > now ? 'pending' : 'new-revision';
        } else {
          // Keep this period's meaning: the change starts at the current rule's next reset.
          effectiveFrom = ruleStart(rule, period.end, zone);
          row.revisions = keepStarted();
          row.revisions.push({ revision: pending ? pending.revision : nextRevision, rule, startedAt: iso, effectiveFrom });
          outcome = 'pending';
        }
      }
    }
    // A goal changed by hand on a habit with a build-up plan: only the days from the new goal on
    // count toward the next step, and a goal at or past the target completes the plan.
    if (row.plan && effectiveFrom !== null && outcome !== 'cancelled') {
      row.plan = { ...row.plan, since: localDate(Math.max(effectiveFrom, now), zone), reached: goalOf(rule) >= row.plan.target };
    }
    delete row.group; delete row.when;
    Object.assign(row, meta, { updatedAt: iso });
    rowsStore.put(row);
    await finished(t);
    return { row, outcome, effectiveFrom, effectiveLabel: effectiveFrom > now ? dateLabel(localDate(effectiveFrom, zone), zone) : null };
  }

  async setOrders(updates) {
    const t = this.db.transaction('rows', 'readwrite');
    const s = t.objectStore('rows');
    for (const u of updates) {
      const row = await req(s.get(u.id));
      if (row) { row.order = u.order; s.put(row); }
    }
    await finished(t);
  }

  async setArchived(rowId, archived) {
    const t = this.db.transaction('rows', 'readwrite');
    const s = t.objectStore('rows');
    const row = await req(s.get(rowId));
    if (!row) { t.abort(); throw new Error(hw('That row no longer exists.')); }
    row.archived = archived;
    row.updatedAt = new Date(this.now()).toISOString();
    if (archived) row.archivedAt = row.updatedAt;
    // Restoring a pinned row never goes past the pin limit (review nit): it comes back unpinned.
    if (!archived && row.pinned) {
      const others = (await req(s.getAll())).filter(r => r.id !== rowId && r.pinned && !r.archived).length;
      if (others >= 5) row.pinned = false;
    }
    s.put(row);
    await finished(t);
    return row;
  }

  /**
   * Changes the board time zone from now on (review F4). Saved logs keep their board dates
   * and periods; days and resets follow the new zone from this moment.
   */
  async setZone(zone) {
    if (!isValidZone(zone)) throw new Error('That time zone isn’t recognized.');
    const t = this.db.transaction('kv', 'readwrite');
    const kv = t.objectStore('kv');
    const old = await req(kv.get('zone'));
    if (old !== zone) {
      const hist = (await req(kv.get('zoneHistory'))) || [];
      hist.push({ from: old || null, to: zone, at: new Date(this.now()).toISOString() });
      kv.put(hist, 'zoneHistory');
      kv.put(zone, 'zone');
    }
    await finished(t);
  }

  /** Adds, changes or clears the optional note on a log. The log's amount never changes. */
  async setNote(eventId, note) {
    const text = (note || '').trim().slice(0, MAX_NOTE);
    const t = this.db.transaction('events', 'readwrite');
    const s = t.objectStore('events');
    const ev = await req(s.get(eventId));
    if (!ev || ev.type !== 'log') { t.abort(); await finished(t).catch(() => {}); throw new Error('That log no longer exists.'); }
    if (text) ev.note = text; else delete ev.note;
    s.put(ev);
    await finished(t);
    return ev;
  }

  /** Saves the whole routines list (checked first). */
  async saveRoutines(list) {
    const t = this.db.transaction(['rows', 'kv'], 'readwrite');
    const rows = await req(t.objectStore('rows').getAll());
    const problems = validateRoutines(list, new Set(rows.map(r => r.id)));
    // A routine may not list the same row twice. One saved that way by an older build or a
    // hand-made backup is left alone as long as its steps are not changed here.
    const saved = (await req(t.objectStore('kv').get('routines'))) || [];
    (Array.isArray(list) ? list : []).forEach(r => {
      if (!r || !Array.isArray(r.rowIds) || new Set(r.rowIds).size === r.rowIds.length) return;
      const was = saved.find(x => x && x.id === r.id);
      if (!was || JSON.stringify(was.rowIds) !== JSON.stringify(r.rowIds)) problems.push(hw`The routine “${r.name}” lists the same row twice.`);
    });
    if (problems.length) { t.abort(); await finished(t).catch(() => {}); throw new Error(problems.join(' ')); }
    t.objectStore('kv').put(list, 'routines');
    await finished(t);
  }

  /**
   * m4.16: saves one of the new board settings (dates, holidayNo, lists, goals, weekPlan) whole,
   * checked first. null removes it. Returns the saved value.
   */
  async saveBoardKey(key, value) {
    if (!NEW_KV.includes(key)) throw fail('invalid', 'Unknown board setting.');
    if (value !== null) {
      const problems = validateNewKey(key, value);
      if (problems.length) throw fail('invalid', problems.join(' '));
    }
    const t = this.db.transaction('kv', 'readwrite');
    if (value === null) t.objectStore('kv').delete(key); else t.objectStore('kv').put(value, key);
    await finished(t);
    return value;
  }

  /**
   * Sets, changes or removes (null) a habit's build-up plan. The plan's own bookkeeping (when it
   * last stepped, which period it last decided for) is kept when a plan is only changed.
   */
  async setPlan(rowId, plan) {
    const t = this.db.transaction(['rows', 'kv'], 'readwrite');
    const s = t.objectStore('rows');
    const zone = await this.#zone(t.objectStore('kv'));
    const row = await req(s.get(rowId));
    const stop = err => { t.abort(); return finished(t).catch(() => {}).then(() => { throw err; }); };
    if (!row) return stop(new Error(hw('That row no longer exists.')));
    const now = this.now();
    if (plan === null) delete row.plan;
    else {
      const latest = row.revisions.reduce((a, b) => (b.effectiveFrom >= a.effectiveFrom ? b : a));   // a goal change that is waiting counts
      if (!planTakes(row, latest.rule)) return stop(fail('invalid', 'A build-up plan needs a habit counted in amounts, every day or every week.'));
      const goal = goalOf(normalizeRule(latest.rule));
      const old = row.plan || {};
      const clean = {
        target: plan.target, pace: plan.pace, step: plan.step, need: plan.need ?? old.need ?? PLAN_NEED, of: plan.of ?? old.of ?? PLAN_OF,
        paused: !!plan.paused, reached: false, lastStep: old.lastStep ?? null, decided: old.decided ?? null,
      };
      if (old.reachedCount) clean.reachedCount = old.reachedCount;
      for (const k of ['lastStepAt', 'since']) if (old[k] !== undefined && old[k] !== null) clean[k] = old[k];
      // A plan that is new, or resumed after a pause, starts where the goal is: the period it is
      // saved in counts as decided, so it cannot step on days from before it existed or was resumed.
      const cur = revisionAt(row, now);
      if (cur && (!row.plan || (old.paused && !clean.paused))) clean.decided = periodAt(normalizeRule(cur.rule).period, now, zone, cur.revision).key;
      const problems = validatePlan(clean, goal);
      if (problems.length) return stop(fail('invalid', problems.join(' ')));
      row.plan = clean;
    }
    row.updatedAt = new Date(now).toISOString();
    s.put(row);
    await finished(t);
    return row;
  }

  /**
   * Makes each plan's decision for the period that contains now, in one write: step the goal up
   * (an ordinary new goal, starting with this period) when it has been earned, or hold. The
   * period decided for is recorded on the plan inside the same write, so a reload, a replay or a
   * second tab finds it already decided and cannot step twice. Returns the steps taken.
   */
  async advancePlans() {
    const t = this.db.transaction(['rows', 'events', 'kv'], 'readwrite');
    const rowsStore = t.objectStore('rows');
    const rows = await req(rowsStore.getAll());
    const zone = await this.#zone(t.objectStore('kv'));
    const now = this.now();
    const out = [];
    for (const row of rows) {
      if (!row.plan) continue;
      const events = await req(t.objectStore('events').index('rowId').getAll(row.id));
      const d = planDecision(row, events, now, zone);
      if (d.action === 'none') continue;
      row.plan = { ...row.plan, decided: d.period.key };
      if (d.action === 'step') {
        const cur = revisionAt(row, now);
        const start = startOfDate(d.period.startDate, zone);
        row.revisions.push({ revision: Math.max(...row.revisions.map(r => r.revision)) + 1, rule: ruleForGoal(cur.rule, d.newGoal),
          startedAt: new Date(now).toISOString(), effectiveFrom: Math.max(start, cur.effectiveFrom + 1) });
        row.plan.lastStep = localDate(now, zone);
        row.plan.lastStepAt = now;
        if (d.newGoal >= row.plan.target) { row.plan.reached = true; row.plan.reachedCount = (row.plan.reachedCount || 0) + 1; }
        row.updatedAt = new Date(now).toISOString();
        out.push({ rowId: row.id, name: row.name, from: d.goal, to: d.newGoal, reached: !!row.plan.reached });
      }
      rowsStore.put(row);
    }
    await finished(t);
    return out;
  }

  /**
   * One step by hand: 'down' (ease off) or 'up' (step up now). When this period already has
   * logs, the new goal starts with the next period, like any goal change; otherwise it starts now.
   */
  // Deep demo fix 5: `opts.step` moves by the habit's own tap size; `dir: 'to'` with `opts.to` is the
  // one-tap lighter goal after a gap (below today's goal, never below 1).
  async planNudge(rowId, dir, opts = {}) {
    const t = this.db.transaction(['rows', 'events', 'kv'], 'readwrite');
    const s = t.objectStore('rows');
    const row = await req(s.get(rowId));
    const stop = err => { t.abort(); return finished(t).catch(() => {}).then(() => { throw err; }); };
    if (!row || !row.plan) return stop(fail('invalid', 'That habit has no build-up plan.'));
    const now = this.now();
    const zone = await this.#zone(t.objectStore('kv'));
    const cur = revisionAt(row, now);
    if (!cur) return stop(fail('invalid', 'This habit hasn’t started yet.'));
    if (row.revisions.some(r => r.effectiveFrom > now)) return stop(fail('invalid', 'A new goal is already waiting for the next reset.'));
    const rule = normalizeRule(cur.rule);
    const goal = goalOf(rule);
    const plan = row.plan;
    const step = Number.isInteger(opts.step) && opts.step > 0 ? opts.step : plan.step;
    const to = dir === 'to' ? (Number.isInteger(opts.to) && opts.to >= 1 && opts.to < goal ? opts.to : goal)
      : dir === 'up' ? Math.min(plan.target, goal + step) : Math.max(1, goal - step);
    if (to === goal) return stop(fail('invalid', dir === 'up' ? 'The goal is already at the target.' : 'The goal can’t go lower.'));
    const period = periodAt(rule.period, now, zone, cur.revision);
    const events = await req(t.objectStore('events').index('rowId').getAll(rowId));
    const hasLogs = liveLogs(events, rowId, cur.revision, period.key).length > 0;
    row.revisions.push({ revision: Math.max(...row.revisions.map(r => r.revision)) + 1, rule: ruleForGoal(cur.rule, to),
      startedAt: new Date(now).toISOString(), effectiveFrom: hasLogs ? period.end : now });
    // Only the days from the new goal on count toward the next step (so an earned step cannot undo an ease-off the next morning).
    const from = hasLogs ? period.endDate : localDate(now, zone);
    row.plan = { ...plan, lastStep: from, lastStepAt: now, since: from, decided: period.key, reached: to >= plan.target };
    if (row.plan.reached && !plan.reached) row.plan.reachedCount = (plan.reachedCount || 0) + 1;
    row.updatedAt = new Date(now).toISOString();
    s.put(row);
    await finished(t);
    return { from: goal, to, startsNow: !hasLogs, reached: row.plan.reached };
  }

  /** Pause or resume a row. Goal and logs are kept; pauses are recorded with their times. */
  async setPaused(rowId, paused) {
    const t = this.db.transaction(['rows', 'kv'], 'readwrite');
    const s = t.objectStore('rows');
    const zone = await this.#zone(t.objectStore('kv'));
    const row = await req(s.get(rowId));
    if (!row) { t.abort(); throw new Error(hw('That row no longer exists.')); }
    const now = this.now();
    if (!!row.paused !== paused) {
      row.paused = paused;
      row.pauses = row.pauses || [];
      if (paused) row.pauses.push({ from: now, to: null });
      else { const open = row.pauses[row.pauses.length - 1]; if (open && open.to === null) open.to = now; }
      // A habit resumed with a build-up plan holds on the day it is resumed.
      const cur = revisionAt(row, now);
      if (!paused && row.plan && cur) row.plan = { ...row.plan, decided: periodAt(normalizeRule(cur.rule).period, now, zone, cur.revision).key };
      row.updatedAt = new Date(now).toISOString();
      s.put(row);
    }
    await finished(t);
    return row;
  }

  /** Pin or unpin a row (at most `max` pinned rows). */
  async setPinned(rowId, pinned, max) {
    const t = this.db.transaction('rows', 'readwrite');
    const s = t.objectStore('rows');
    const rows = await req(s.getAll());
    const row = rows.find(r => r.id === rowId);
    if (!row) { t.abort(); throw new Error(hw('That row no longer exists.')); }
    if (pinned && !row.pinned && rows.filter(r => r.pinned && !r.archived).length >= max) {
      t.abort(); await finished(t).catch(() => {});
      throw fail('pin-limit', hw`You can pin up to ${max} rows. Unpin one first.`);
    }
    row.pinned = pinned;
    s.put(row);
    await finished(t);
    return row;
  }

  /**
   * Replaces the whole board with checked backup data in one transaction. The board as it
   * was just before is always kept first as a dated safety copy (review G1/G2): up to
   * SAFETY_COPIES copies are kept in kv 'safetyCopies', newest first, so neither a second
   * restore nor a put-back can lose a board.
   * Returns counts of what was written and the safety copy that was made.
   */
  async restoreData(data, { reason = 'before-restore', takeCopyId = null } = {}) {
    const t = this.db.transaction(['rows', 'events', 'kv'], 'readwrite');
    const rowsStore = t.objectStore('rows');
    const evStore = t.objectStore('events');
    const kv = t.objectStore('kv');
    const [rows, events, keys, values] = await Promise.all([
      req(rowsStore.getAll()), req(evStore.getAll()), req(kv.getAllKeys()), req(kv.getAll()),
    ]);
    const all = Object.fromEntries(keys.map((k, i) => [k, values[i]]));
    const cur = copyKv(all);
    let stack = safetyStack(all).filter(c => c.id !== takeCopyId);
    let copy = null;
    if (rows.length || events.length) {
      copy = { id: newId(), savedAt: new Date(this.now()).toISOString(), reason, summary: boardSummary(rows, events), data: { rows, events, kv: cur } };
      stack = [copy, ...stack].slice(0, SAFETY_COPIES);
    }
    kv.put(stack, 'safetyCopies');
    kv.delete('preRestore');
    rowsStore.clear();
    evStore.clear();
    for (const r of data.rows) rowsStore.put(r);
    for (const e of data.events) evStore.put(e);
    for (const k of ['zone', 'weekStart', 'seq', 'collapsed', 'settings', 'zoneHistory', 'picks', 'routines', ...NEW_KV]) {
      if (data.kv[k] !== undefined) kv.put(data.kv[k], k); else if (k !== 'zone' && k !== 'weekStart') kv.delete(k);
    }
    // A saved board brings back this device's reward memory with it; a backup file has none,
    // so restoring a file leaves it as it is.
    for (const k of DEVICE_KV) if (Object.prototype.hasOwnProperty.call(data.kv, k)) { if (data.kv[k] === null) kv.delete(k); else kv.put(data.kv[k], k); }
    const maxSeq = data.events.reduce((m, e) => Math.max(m, typeof e.seq === 'number' ? e.seq : 0), 0);
    kv.put(Math.max(maxSeq, typeof data.kv.seq === 'number' ? data.kv.seq : 0), 'seq');
    kv.put(true, 'setupDone');
    kv.delete('undo');
    await finished(t);
    return { rows: data.rows.length, events: data.events.length, copy: copy && { id: copy.id, savedAt: copy.savedAt, summary: copy.summary } };
  }

  /**
   * "Start over" (John, 2026-12-03): clears the habits, the tasks, or everything, in one write.
   * Habits are every row that is not a to-do, with their logs, routines, today's three, and the
   * rewards memory (moments, recap, notes, picture choices, the chosen gem style). Tasks are the
   * to-do rows (open, Coming up, done, repeating) with their logs. Rewards are worked out from
   * the logs, so they follow by themselves. The board as it was is kept first as a saved board,
   * with `extra` (the caller's device-only data, such as remembered alerts), so Put back brings
   * it all back. Settings, the time zone, saved boards and the log counter are kept. When no
   * row is left the first screen shows again. Returns {rows, events, copy}.
   */
  async clearBoard(scope, { extra = {} } = {}) {
    if (!CLEAR_SCOPES.includes(scope)) throw fail('invalid', 'Unknown choice.');
    const t = this.db.transaction(['rows', 'events', 'kv'], 'readwrite');
    const rowsStore = t.objectStore('rows');
    const evStore = t.objectStore('events');
    const kv = t.objectStore('kv');
    const [rows, events, keys, values] = await Promise.all([
      req(rowsStore.getAll()), req(evStore.getAll()), req(kv.getAllKeys()), req(kv.getAll()),
    ]);
    const all = Object.fromEntries(keys.map((k, i) => [k, values[i]]));
    const goes = r => scope === 'all' || (scope === 'tasks' ? !!r.todo : !r.todo);
    const ids = new Set(rows.filter(goes).map(r => r.id));
    // Everything belonging to a cleared row goes, and for "everything" any stray entry too.
    const goneEvents = events.filter(e => scope === 'all' || ids.has(e.rowId));
    // m4.16: "Clear tasks" also clears lists, Dates, holiday answers and week plans; "Clear habits"
    // clears the pencil marks; "Clear all" clears everything, goals included.
    const goneKv = (scope === 'all' ? NEW_KV : scope === 'tasks' ? ['lists', 'dates', 'holidayNo', 'weekPlan'] : ['weekPlan'])
      .filter(k => all[k] !== undefined && !(Array.isArray(all[k]) && !all[k].length));
    if (!ids.size && !goneEvents.length && !goneKv.length) { t.abort(); await finished(t).catch(() => {}); return { rows: 0, events: 0, copy: null }; }
    const cur = copyKv(all);
    const copy = { id: newId(), savedAt: new Date(this.now()).toISOString(), reason: 'before-clear-' + scope, summary: boardSummary(rows, events), data: { ...extra, rows, events, kv: cur } };
    kv.put([copy, ...safetyStack(all)].slice(0, SAFETY_COPIES), 'safetyCopies');
    kv.delete('preRestore');
    if (scope === 'all') { rowsStore.clear(); evStore.clear(); }
    else { for (const id of ids) rowsStore.delete(id); for (const e of goneEvents) evStore.delete(e.id); }
    for (const k of goneKv) kv.delete(k);
    if (scope !== 'tasks') {
      for (const k of ['routines', 'picks', ...DEVICE_KV]) kv.delete(k);
      const s = all.settings;
      if (s && typeof s === 'object' && ('pictures' in s || 'beadStyle' in s)) { const { pictures, beadStyle, ...rest } = s; kv.put(rest, 'settings'); }
    }
    // A checklist row's open/closed choice goes with the row; category choices stay.
    const col = all.collapsed;
    if (col && typeof col === 'object') kv.put(Object.fromEntries(Object.entries(col).filter(([k]) => !(k.startsWith('items:') && ids.has(k.slice(6))))), 'collapsed');
    if (all.undo && (scope === 'all' || ids.has(all.undo.rowId))) kv.delete('undo');
    if (rows.length === ids.size) kv.delete('setupDone');
    await finished(t);
    return { rows: ids.size, events: goneEvents.length, copy: { id: copy.id, savedAt: copy.savedAt, summary: copy.summary } };
  }

  /**
   * Puts back a saved board as a swap: the current board becomes a new safety copy first,
   * so putting back can itself be undone (review G1).
   */
  async putBack(copyId, { keepSettings = [] } = {}) {
    const t = this.db.transaction('kv', 'readonly');
    const [keys, values] = await Promise.all([req(t.objectStore('kv').getAllKeys()), req(t.objectStore('kv').getAll())]);
    await finished(t);
    const all = Object.fromEntries(keys.map((k, i) => [k, values[i]]));
    const stack = safetyStack(all);
    const saved = stack.find(c => c.id === copyId);
    if (!saved) throw new Error('That saved board is no longer here.');
    const data = { ...saved.data, kv: { ...(saved.data.kv || {}) } };
    // Review m4.9 L1: an older saved board without held-back notes or moments had none.
    for (const k of HELD_KV) if (!(k in data.kv)) data.kv[k] = null;
    // Review m4.9 L2: this device's one-time look flags stay as they are, as for a restored file.
    const mine = all.settings && typeof all.settings === 'object' ? all.settings : {};
    const keep = Object.fromEntries(keepSettings.filter(k => k in mine).map(k => [k, mine[k]]));
    if (Object.keys(keep).length) data.kv.settings = { ...(data.kv.settings || {}), ...keep };
    return this.restoreData(data, { reason: 'before-put-back', takeCopyId: copyId });
  }

  /**
   * Records one intentional log. actionId is created once per tap; replaying the same
   * actionId with the same input returns the earlier result and changes nothing. The tap
   * carries the revision and period it was made for; if a reset or rule change happened in
   * between, it is refused and the board refreshes.
   * Result: {status:'committed'|'replay'|'rejected', event?, reason?, total}
   */
  async commitLog({ actionId, rowId, revision, periodKey, amount, item }) {
    const t = this.db.transaction(['rows', 'events', 'kv'], 'readwrite');
    const evStore = t.objectStore('events');
    const kv = t.objectStore('kv');
    const existing = await req(evStore.get(actionId));
    const row = await req(t.objectStore('rows').get(rowId));
    const events = await req(evStore.index('rowId').getAll(rowId));
    const zone = await this.#zone(kv);
    const now = this.now();
    const st = row ? rowState(row, events, now, zone) : null;
    const totalNow = st ? st.total : 0;
    const reject = reason => { t.abort(); return finished(t).catch(() => {}).then(() => ({ status: 'rejected', reason, total: totalNow })); };
    if (existing) {
      if (existing.type === 'log' && existing.rowId === rowId && existing.revision === revision && (existing.asked ?? existing.amount) === amount
        && existing.item === item && (periodKey === undefined || existing.periodKey === periodKey)) {
        t.abort(); await finished(t).catch(() => {});
        return { status: 'replay', event: existing, total: totalNow };
      }
      return reject('That action was already used for something else.');
    }
    if (!row) return reject(hw('That row no longer exists.'));
    if (row.archived) return reject(hw('This row is archived. Restore it to log.'));
    if (row.paused) return reject(hw('This row is paused. Resume it to log.'));
    if (!st.started) return reject(hw`This row ${st.note.charAt(0).toLowerCase() + st.note.slice(1)}.`);
    if (st.rev.revision !== revision) return reject(hw('This row’s goal changed. The board has been refreshed.'));
    if (periodKey !== undefined && st.period.key !== periodKey) return reject('A new period has started. The board has been refreshed.');
    if (st.dayUsed && !st.reached) return reject(`Already counted today. ${st.note.split(' · ').slice(-1)[0].replace(/^next/, 'Next')}.`);
    // More than what is left, on a habit that takes extras: the goal is filled and the rest is
    // recorded as an extra, in this one write, with one Undo for both.
    let over = 0;
    const asked = amount;
    if (takesExtra(row, st.rule) && Number.isInteger(amount) && st.left > 0 && amount > st.left) {
      const tooMuch = checkExtraAmount(amount - st.left);
      if (tooMuch) return reject(tooMuch);
      over = amount - st.left;
      amount = st.left;
    }
    const problem = checkLogAmount(st.total, st.rule, amount);
    if (problem) return reject(problem);
    // A checklist row logs one named item, once per period. This check and the save are one
    // write, so two tabs tapping the same item make one log.
    if (st.items) {
      const it = typeof item === 'string' ? st.items.find(i => i.id === item) : null;
      if (item === undefined) return reject('Choose which item to tick.');
      if (!it) return reject(hw('That item is no longer on this row. The board has been refreshed.'));
      if (amount !== 1) return reject('A checklist item counts once.');
      if (it.done) return reject(`${it.name} is already done for this ${st.rule.period === 'once' ? 'row' : st.rule.period}.`);
    } else if (item !== undefined) return reject(hw('This row has no items to tick. The board has been refreshed.'));
    const seq = await this.#nextSeq(kv);
    // The log keeps the numbers of its goal. A checklist's item names stay on the row's goal
    // record (kept for good once it has logs), so each log carries only the item's ID.
    const { items: _names, ...ruleAtLog } = st.rule;
    const event = {
      id: actionId, type: 'log', seq, rowId, revision, amount, unit: st.rule.unit, rule: ruleAtLog,
      at: new Date(now).toISOString(), atMs: now, boardDate: localDate(now, zone), periodKey: st.period.key,
    };
    if (st.items) event.item = item;
    if (over) event.asked = asked;
    evStore.add(event);
    if (over) {
      const xseq = await this.#nextSeq(kv);
      evStore.add({ id: `${actionId}:x`, type: 'extra', seq: xseq, rowId, revision, amount: over, unit: st.rule.unit, rule: ruleAtLog, with: actionId,
        at: event.at, atMs: now, boardDate: event.boardDate, periodKey: st.period.key });
    }
    kv.put({ eventId: event.id, rowId, revision, periodKey: st.period.key }, 'undo');
    // A to-do finished again shows in the Done list again, even if an earlier finish of it
    // was removed from that list (review L3).
    if (row.todo && row.doneHidden) { delete row.doneHidden; t.objectStore('rows').put(row); }
    // Repeat after it's done: the next occurrence is saved with the log, in the same write.
    // Its ID comes from this log, so a replayed tap (stopped above) can never make a second.
    let next = null;
    if (row.todo && st.total + amount >= st.goal) {
      const all = await req(t.objectStore('rows').getAll());
      next = nextOccurrence(row, event, all.reduce((m, r) => Math.max(m, r.order), 0) + 1);
      if (next) t.objectStore('rows').put(next);
    }
    await finished(t);
    return { status: 'committed', event, total: st.total + amount, extra: over, next };
  }

  /**
   * Logs an amount past a reached goal (an "extra"). The goal's own total does not change. The
   * check and the save are one write; actionId is made once per tap, so a replay or a second
   * tab cannot log it twice, and an extra is only accepted while the goal is reached.
   */
  async commitExtra({ actionId, rowId, revision, periodKey, amount }) {
    const t = this.db.transaction(['rows', 'events', 'kv'], 'readwrite');
    const evStore = t.objectStore('events');
    const kv = t.objectStore('kv');
    const existing = await req(evStore.get(actionId));
    const row = await req(t.objectStore('rows').get(rowId));
    const events = await req(evStore.index('rowId').getAll(rowId));
    const zone = await this.#zone(kv);
    const now = this.now();
    const st = row ? rowState(row, events, now, zone) : null;
    const reject = reason => { t.abort(); return finished(t).catch(() => {}).then(() => ({ status: 'rejected', reason, total: st ? st.total : 0, extra: st ? st.extra || 0 : 0 })); };
    if (existing) {
      if (existing.type === 'extra' && existing.rowId === rowId && existing.revision === revision && existing.amount === amount) {
        t.abort(); await finished(t).catch(() => {});
        return { status: 'replay', event: existing, total: st ? st.total : 0, extra: st ? st.extra || 0 : 0 };
      }
      return reject('That action was already used for something else.');
    }
    if (!row) return reject(hw('That row no longer exists.'));
    if (row.archived) return reject(hw('This row is archived. Restore it to log.'));
    if (row.paused) return reject(hw('This row is paused. Resume it to log.'));
    if (!st.started) return reject(hw('This row hasn’t started yet.'));
    if (st.rev.revision !== revision) return reject(hw('This row’s goal changed. The board has been refreshed.'));
    if (periodKey !== undefined && st.period.key !== periodKey) return reject('A new period has started. The board has been refreshed.');
    if (!takesExtra(row, st.rule)) return reject(hw('This row can’t take extras.'));
    if (!st.reached) return reject('The goal isn’t reached yet, so this isn’t an extra. The board has been refreshed.');
    const problem = checkExtraAmount(amount);
    if (problem) return reject(problem);
    const seq = await this.#nextSeq(kv);
    const { items: _names, ...ruleAtLog } = st.rule;
    const event = {
      id: actionId, type: 'extra', seq, rowId, revision, amount, unit: st.rule.unit, rule: ruleAtLog,
      at: new Date(now).toISOString(), atMs: now, boardDate: localDate(now, zone), periodKey: st.period.key,
    };
    evStore.add(event);
    kv.put({ eventId: event.id, rowId, revision, periodKey: st.period.key }, 'undo');
    await finished(t);
    return { status: 'committed', event, total: st.total, extra: (st.extra || 0) + amount };
  }

  /**
   * Reverses the latest committed log, once, while its period and rule are still in force.
   * undoId is created once per Undo tap; a replay of the same undoId has no second effect.
   */
  async commitUndo({ undoId, expectedEventId }) {
    const t = this.db.transaction(['events', 'kv', 'rows'], 'readwrite');
    const evStore = t.objectStore('events');
    const kv = t.objectStore('kv');
    const existing = await req(evStore.get(undoId));
    if (existing) { t.abort(); await finished(t).catch(() => {}); return { status: existing.type === 'undo' ? 'replay' : 'rejected', event: existing }; }
    const undo = await req(kv.get('undo'));
    if (!undo) { t.abort(); await finished(t).catch(() => {}); return { status: 'rejected', reason: 'Nothing to undo.' }; }
    if (expectedEventId && undo.eventId !== expectedEventId) {
      // Another tab logged since this Undo bar was drawn (review F3).
      t.abort(); await finished(t).catch(() => {});
      return { status: 'rejected', reason: 'The board changed. Check Undo again.' };
    }
    const target = await req(evStore.get(undo.eventId));
    const row = await req(t.objectStore('rows').get(undo.rowId));
    const zone = await this.#zone(kv);
    if (!undoStillValid(undo, target, row, this.now(), zone)) {
      kv.delete('undo'); await finished(t);
      return { status: 'rejected', reason: 'Undo works on the day of the log. To change an older one, open History.' };
    }
    const seq = await this.#nextSeq(kv);
    const event = {
      id: undoId, type: 'undo', seq, rowId: target.rowId, revision: target.revision, target: target.id,
      amount: target.amount, at: new Date(this.now()).toISOString(), atMs: this.now(), periodKey: target.periodKey,
    };
    evStore.add(event);
    // A log that also recorded an extra (more than was left) is undone together with it.
    if (target.type === 'log') {
      const paired = await req(evStore.get(`${target.id}:x`));
      const all = paired ? await req(evStore.index('rowId').getAll(target.rowId)) : [];
      if (paired && paired.type === 'extra' && !all.some(e => e.type === 'undo' && e.target === paired.id)) {
        const xseq = await this.#nextSeq(kv);
        evStore.add({ id: `${undoId}:x`, type: 'undo', seq: xseq, rowId: paired.rowId, revision: paired.revision, target: paired.id,
          amount: paired.amount, at: event.at, atMs: event.atMs, periodKey: paired.periodKey });
      }
    }
    kv.delete('undo');
    // An un-finished to-do is open again, so its "removed from the Done list" mark goes (review L3).
    if (row.todo && row.doneHidden) { delete row.doneHidden; t.objectStore('rows').put(row); }
    // Undoing the finish of a repeating to-do removes the next occurrence it scheduled, but
    // only an untouched one: never one that was renamed, re-dated, moved with Tomorrow,
    // removed or logged. A changed one is kept, and the caller says so (review K1).
    let removedNext = null, keptNext = null;
    if (row.todo) {
      const rowsStore = t.objectStore('rows');
      const spawned = await req(rowsStore.get(nextOccurrenceId(target.id)));
      if (spawned && spawned.spawnedBy === target.id) {
        const its = await req(evStore.index('rowId').getAll(spawned.id));
        const untouched = spawned.updatedAt === spawned.createdAt && !spawned.archived && !(Array.isArray(spawned.moves) && spawned.moves.length);
        if (!its.length && untouched) { rowsStore.delete(spawned.id); removedNext = spawned.id; } else keptNext = spawned.id;
      }
    }
    await finished(t);
    return { status: 'committed', event, target, removedNext, keptNext };
  }
}

/** Global Undo lasts while the log's own period and rule revision are still in force. */
export function undoStillValid(undo, target, row, now, zone) {
  if (!undo || !target || !row) return false;
  const rev = revisionAt(row, now);
  if (!rev || rev.revision !== undo.revision) return false;
  // Undo ends with the board day the log was made on, for every habit and task: a weekly
  // habit's Undo does not linger for days (month sim). An older log is changed in History.
  if (localDate(now, zone) !== (target.boardDate || localDate(target.atMs ?? Date.parse(target.at), zone))) return false;
  const period = periodAt(normalizeRule(rev.rule).period, now, zone, rev.revision);
  return period.key === (target.periodKey || 'once:' + target.revision);
}

export { goalOf, unitWord };

// Bead Board M1: on-device storage (IndexedDB). Each write is one transaction, so
// the duplicate check, goal check and commit happen together, even across tabs.
import { goalOf, totalFor, validateRule, validateRowMeta, sameRule, checkLogAmount } from './model.js';

const DB_NAME = 'bead-board';
const DB_VERSION = 1;
export const SCHEMA = 1;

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

export async function openStore(name = DB_NAME) {
  const open = indexedDB.open(name, DB_VERSION);
  open.onupgradeneeded = () => {
    const db = open.result;
    db.createObjectStore('rows', { keyPath: 'id' });
    const ev = db.createObjectStore('events', { keyPath: 'id' });
    ev.createIndex('rowId', 'rowId');
    db.createObjectStore('kv');
  };
  const db = await req(open);
  db.onversionchange = () => db.close();
  return new Store(db);
}

class Store {
  constructor(db) { this.db = db; }

  async loadAll() {
    const t = this.db.transaction(['rows', 'events', 'kv'], 'readonly');
    const [rows, events, keys, values] = await Promise.all([
      req(t.objectStore('rows').getAll()),
      req(t.objectStore('events').getAll()),
      req(t.objectStore('kv').getAllKeys()),
      req(t.objectStore('kv').getAll()),
    ]);
    const kv = Object.fromEntries(keys.map((k, i) => [k, values[i]]));
    events.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    return { rows, events, kv };
  }

  async setKv(key, value) {
    const t = this.db.transaction('kv', 'readwrite');
    t.objectStore('kv').put(value, key);
    await finished(t);
  }

  async #nextSeq(kvStore) {
    const seq = ((await req(kvStore.get('seq'))) || 0) + 1;
    kvStore.put(seq, 'seq');
    return seq;
  }

  /** Adds a new row. Returns the saved row. */
  async addRow({ name, category, subgroup, rule }) {
    const meta = { name: (name || '').trim(), category, subgroup: category === 'Workouts' ? (subgroup || null) : null };
    const problems = [...validateRowMeta(meta), ...validateRule(rule)];
    if (problems.length) throw new Error(problems.join(' '));
    const t = this.db.transaction(['rows', 'kv'], 'readwrite');
    const rows = await req(t.objectStore('rows').getAll());
    const now = new Date().toISOString();
    const row = {
      id: newId(), ...meta, order: rows.reduce((m, r) => Math.max(m, r.order), 0) + 1,
      archived: false, revision: 1, rule: { ...rule },
      revisions: [{ revision: 1, rule: { ...rule }, startedAt: now }], createdAt: now, updatedAt: now,
    };
    t.objectStore('rows').put(row);
    t.objectStore('kv').put(true, 'setupDone');
    await finished(t);
    return row;
  }

  /**
   * Edits a row. Name and grouping change in place. A changed goal or unit on a row that
   * already has logs in its current revision starts a new revision (only with startFresh);
   * earlier logs keep their original rule in history.
   */
  async editRow(rowId, { name, category, subgroup, rule }, { startFresh = false } = {}) {
    const t = this.db.transaction(['rows', 'events', 'kv'], 'readwrite');
    const rowsStore = t.objectStore('rows');
    const row = await req(rowsStore.get(rowId));
    if (!row) { t.abort(); throw new Error('That row no longer exists.'); }
    const meta = { name: (name || '').trim(), category, subgroup: category === 'Workouts' ? (subgroup || null) : null };
    const problems = [...validateRowMeta(meta), ...validateRule(rule)];
    if (problems.length) { t.abort(); throw new Error(problems.join(' ')); }
    const now = new Date().toISOString();
    let outcome = 'updated';
    if (!sameRule(row.rule, rule)) {
      const events = await req(t.objectStore('events').index('rowId').getAll(rowId));
      const hasLogs = totalFor(events, row.id, row.revision) > 0;
      if (hasLogs && !startFresh) { t.abort(); const e = new Error('needs-fresh-start'); e.code = 'needs-fresh-start'; throw e; }
      if (hasLogs) {
        row.revision += 1;
        row.revisions.push({ revision: row.revision, rule: { ...rule }, startedAt: now });
        outcome = 'new-revision';
        const kv = t.objectStore('kv');
        const undo = await req(kv.get('undo'));
        if (undo && undo.rowId === row.id) kv.delete('undo');
      } else {
        row.revisions[row.revisions.length - 1].rule = { ...rule };
      }
      row.rule = { ...rule };
    }
    Object.assign(row, meta, { updatedAt: now });
    rowsStore.put(row);
    await finished(t);
    return { row, outcome };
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
    if (!row) { t.abort(); throw new Error('That row no longer exists.'); }
    row.archived = archived;
    row.updatedAt = new Date().toISOString();
    s.put(row);
    await finished(t);
    return row;
  }

  /**
   * Records one intentional log. actionId is created once per tap; replaying the same
   * actionId with the same input returns the earlier result and changes nothing.
   * Result: {status:'committed'|'replay'|'rejected', event?, reason?, total}
   */
  async commitLog({ actionId, rowId, revision, amount }) {
    const t = this.db.transaction(['rows', 'events', 'kv'], 'readwrite');
    const evStore = t.objectStore('events');
    const existing = await req(evStore.get(actionId));
    const row = await req(t.objectStore('rows').get(rowId));
    const events = await req(evStore.index('rowId').getAll(rowId));
    const totalNow = row ? totalFor(events, row.id, row.revision) : 0;
    const reject = reason => { t.abort(); return finished(t).catch(() => {}).then(() => ({ status: 'rejected', reason, total: totalNow })); };
    if (existing) {
      if (existing.type === 'log' && existing.rowId === rowId && existing.revision === revision && existing.amount === amount) {
        t.abort(); await finished(t).catch(() => {});
        return { status: 'replay', event: existing, total: totalNow };
      }
      return reject('That action was already used for something else.');
    }
    if (!row) return reject('That row no longer exists.');
    if (row.archived) return reject('This row is archived. Restore it to log.');
    if (row.revision !== revision) return reject('This row changed. The board has been refreshed.');
    const problem = checkLogAmount(totalNow, row.rule, amount);
    if (problem) return reject(problem);
    const kv = t.objectStore('kv');
    const seq = await this.#nextSeq(kv);
    const event = {
      id: actionId, type: 'log', seq, rowId, revision, amount, unit: row.rule.unit,
      rule: { ...row.rule }, at: new Date().toISOString(),
    };
    evStore.add(event);
    kv.put({ eventId: event.id, rowId, revision }, 'undo');
    await finished(t);
    return { status: 'committed', event, total: totalNow + amount };
  }

  /**
   * Reverses the latest committed log, once. undoId is created once per Undo tap; a replay
   * of the same undoId has no second effect.
   */
  async commitUndo({ undoId }) {
    const t = this.db.transaction(['events', 'kv', 'rows'], 'readwrite');
    const evStore = t.objectStore('events');
    const kv = t.objectStore('kv');
    const existing = await req(evStore.get(undoId));
    if (existing) { t.abort(); await finished(t).catch(() => {}); return { status: existing.type === 'undo' ? 'replay' : 'rejected', event: existing }; }
    const undo = await req(kv.get('undo'));
    if (!undo) { t.abort(); await finished(t).catch(() => {}); return { status: 'rejected', reason: 'Nothing to undo.' }; }
    const target = await req(evStore.get(undo.eventId));
    const row = await req(t.objectStore('rows').get(undo.rowId));
    if (!target || !row || row.revision !== undo.revision) {
      kv.delete('undo'); await finished(t);
      return { status: 'rejected', reason: 'That log can no longer be undone.' };
    }
    const seq = await this.#nextSeq(kv);
    const event = { id: undoId, type: 'undo', seq, rowId: target.rowId, revision: target.revision, target: target.id, amount: target.amount, at: new Date().toISOString() };
    evStore.add(event);
    kv.delete('undo');
    await finished(t);
    return { status: 'committed', event, target };
  }
}

export { goalOf };

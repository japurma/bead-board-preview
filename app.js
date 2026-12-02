// Bead Board M2: board, Focus and editor UI. Storage is the source of truth; every change
// reloads and re-renders. Times and dates use the board time zone saved on this device.
import {
  UNITS, AMOUNT_UNITS, PERIODS, COUNTING, CATEGORIES, WORKOUT_GROUPS, MAX_BEADS, goalOf, presetLabel,
  explainRule, progressText, checkLogAmount, groupRows, moveRow, unitWord, undoneIds, validateRule, validateRowMeta,
  rowState, focusList, normalizeRule, revisionAt, pendingRevision, MAX_PINS, weekReview, weekStartOf,
  daysSinceLastLog, WELCOME_BACK_DAYS,
} from './model.js';
import { openStore, newId, undoStillValid } from './store.js';
import { deviceZone, localDate, addDays, startOfDate, dateLabel, instantLabel } from './calendar.js';
import { STARTERS, FIRST_STARTER } from './templates.js';
import { makeBackup, readBackup, backupFileName } from './backup.js';

export const APP_VERSION = 'm3-2026-12-02.2';

const $ = id => document.getElementById(id);
let store;
let state = { rows: [], events: [], kv: {}, zone: 'UTC' };
let states = [];
const ui = {
  view: 'focus', exactFor: null, moreFor: null, rowMsg: {}, pop: null, archivedOpen: false, nextChange: Infinity,
  notice: '', reviewWeek: null, pendingImport: null,
  focus: { filter: 'ready', category: '', subgroup: '', period: '', sort: 'board' },
};

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

function announce(text) {
  const s = $('status');
  s.textContent = '';
  requestAnimationFrame(() => { s.textContent = text; });
  s.dataset.last = text;
}

const now = () => store.now();

/**
 * Runs a save. If it fails, nothing pretends to have worked: the row (or the page) says
 * "Not saved. Try again." and the board is redrawn from what is really stored (review F1).
 */
async function guarded(rowId, fn) {
  try { return await fn(); }
  catch (err) {
    const text = store.closed ? 'A newer version is ready. Reloading…' : 'Not saved. Try again.';
    if (rowId) ui.rowMsg[rowId] = { text, error: true }; else ui.notice = text;
    announce(text);
    try { await reload(); } catch { render(); }
    return undefined;
  }
}

async function reload() {
  state = await store.loadAll();
  render();
}

const rowById = id => state.rows.find(r => r.id === id);
const stateOf = id => states.find(s => s.row.id === id);

function ruleSummary(rule) {
  const r = normalizeRule(rule);
  const goal = goalOf(r);
  const amount = r.counting === 'distinct-day' ? `${goal} separate ${unitWord('days', goal)}` : `${goal} ${unitWord(r.unit, goal)}`;
  return r.period === 'once' ? `${amount}, one time` : `${amount} ${PERIODS[r.period].every}`;
}

function periodTitle(key, zone) {
  if (!key || key.startsWith('once')) return 'One-time';
  const [kind, start] = [key[0], key.slice(2)];
  const [y, m] = start.split('-').map(Number);
  if (kind === 'd') return dateLabel(start, zone);
  if (kind === 'w') return 'Week of ' + dateLabel(start, zone);
  if (kind === 'm') return new Date(Date.UTC(y, m - 1, 15)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return `Q${Math.floor((m - 1) / 3) + 1} ${y}`;
}

// ---------- rendering ----------
function render() {
  $('boot').hidden = true;
  const t = now();
  const undone = undoneIds(state.events);
  states = state.rows.map(r => rowState(r, state.events, t, state.zone, undone));
  const hasRows = state.rows.length > 0;
  const showSetup = !hasRows && !state.kv.setupDone;
  $('setup').hidden = !showSetup;
  $('add-row').hidden = showSetup;
  $('tabs').hidden = showSetup;
  if (showSetup && !$('setup-form').childElementCount) renderSetup();
  for (const v of ['focus', 'board', 'review']) $('tab-' + v).setAttribute('aria-pressed', String(ui.view === v));
  $('focus').hidden = showSetup || ui.view !== 'focus';
  $('board-view').hidden = showSetup || ui.view !== 'board';
  $('review').hidden = showSetup || ui.view !== 'review';
  $('notice').hidden = !ui.notice;
  $('notice').textContent = ui.notice;
  if (!$('focus').hidden) renderFocus(); else $('focus-list').replaceChildren();
  if (!$('board-view').hidden) { renderBoard(); renderArchived(); } else { $('board').replaceChildren(); $('archived-list').replaceChildren(); }
  if (!$('review').hidden) renderReview(); else $('review-list').replaceChildren();
  renderUndo();
  renderZone();
  // When the next day, reset or waiting row comes due, refresh by itself.
  const tomorrow = startOfDate(addDays(localDate(t, state.zone), 1), state.zone);
  ui.nextChange = Math.min(tomorrow, ...states.flatMap(s => [s.waitUntil, s.nextReset, s.pending && s.pending.effectiveFrom]
    .filter(x => typeof x === 'number' && isFinite(x) && x > t)));
}

function renderSetup() {
  const starter = STARTERS.find(s => s.key === FIRST_STARTER);
  const form = rowForm({ name: starter.name, category: starter.category, subgroup: starter.subgroup, rule: starter.rule }, 'setup');
  const err = h('p', { class: 'error', role: 'alert', id: 'setup-error' });
  const start = h('button', { class: 'btn btn-big', type: 'submit', id: 'setup-start', text: 'Start with this row' });
  const other = h('button', { class: 'link-btn', type: 'button', id: 'setup-other', text: 'Choose a different starter', onclick: () => openPicker() });
  const f = h('form', { novalidate: true, onsubmit: async e => {
    e.preventDefault();
    const data = readForm(f);
    const problems = [...validateRowMeta(data), ...validateRule(data.rule)];
    if (problems.length) { err.textContent = problems.join(' '); return; }
    try { await store.addRow(data); } catch { err.textContent = 'Not saved. Try again.'; return; }
    announce(`${data.name} added. ${explainRule(data.rule)}`);
    await reload();
  } }, form, err, h('div', { class: 'dialog-actions' }, other, start));
  $('setup-form').append(f);
}

function renderFocus() {
  const o = ui.focus;
  $('f-filter').value = o.filter;
  $('f-category').value = o.category;
  $('f-subgroup-wrap').hidden = o.category !== 'Workouts';
  $('f-subgroup').value = o.subgroup;
  $('f-period').value = o.period;
  $('f-sort').value = o.sort;
  const list = focusList(states, o);
  const box = $('focus-list');
  box.replaceChildren();
  box.dataset.count = String(list.length);
  if (!list.length) {
    const msg = { ready: 'Nothing is ready right now.', unfinished: 'Every row has reached its goal.', today: 'Nothing logged today yet.', reached: 'No goals reached yet in this period.' }[o.filter];
    box.append(h('p', { class: 'muted empty', text: state.rows.some(r => !r.archived) ? msg : 'No active rows. Tap “Add row” to add one.' }));
    if (o.filter === 'ready') {
      const next = states.filter(s => !s.row.archived && !s.reached && s.waitUntil).sort((a, b) => a.waitUntil - b.waitUntil)[0];
      if (next) box.append(h('p', { class: 'muted', id: 'focus-next', text: `Next up: ${next.row.name}, ${whenLabel(next.waitUntil)}.` }));
    }
  }
  for (const s of list) box.append(rowCard(s, null));
}

function renderReview() {
  const today = localDate(now(), state.zone);
  const thisWeek = weekStartOf(today);
  const week = ui.reviewWeek || thisWeek;
  const end = addDays(week, 6);
  $('week-title').textContent = week === thisWeek ? 'This week' : `Week of ${dateLabel(week, state.zone)}`;
  $('week-title').dataset.week = week;
  $('week-next').disabled = week >= thisWeek;
  const list = $('review-list');
  list.replaceChildren();
  const items = weekReview(state.rows, state.events, week, today, state.zone);
  if (!items.length) { list.append(h('p', { class: 'muted', text: 'No rows to review for this week.' })); return; }
  list.append(h('p', { class: 'muted small', text: `${dateLabel(week, state.zone)} – ${dateLabel(end, state.zone)}` }));
  const letters = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  for (const it of items) {
    list.append(h('article', { class: 'review-card', 'data-row': it.row.id, 'data-name': it.row.name, 'data-state': it.state },
      h('p', { class: 'row-name' }, h('span', { text: it.row.name }), it.paused ? h('span', { class: 'row-sched', text: 'Paused' }) : null),
      h('p', { class: 'review-head', text: it.headline }),
      h('div', { class: 'strip' }, it.strip.map((c, i) => h('span', {
        class: 'day' + (c.reached || (c.reached === null && c.amount > 0) ? ' hit' : '') + (c.future || c.before ? ' off' : ''),
        'data-date': c.date, 'data-amount': String(c.amount), title: dateLabel(c.date, state.zone),
      }, h('b', { text: letters[i] }), c.future || c.before ? '–' : c.reached ? '✓' : String(c.amount))))));
  }
}

function whenLabel(t) {
  const today = localDate(now(), state.zone);
  const d = localDate(t, state.zone);
  return d === addDays(today, 1) ? 'tomorrow' : dateLabel(d, state.zone);
}

function renderBoard() {
  const board = $('board');
  board.replaceChildren();
  const collapsed = state.kv.collapsed || {};
  const groups = groupRows(state.rows);
  if (!groups.length && state.kv.setupDone) {
    board.append(h('p', { class: 'muted', text: 'No active rows. Tap “Add row” to add one.' }));
  }
  for (const g of groups) {
    const isOpen = !collapsed[g.category];
    const listId = 'cat-' + g.category.toLowerCase();
    const toggle = h('button', {
      class: 'group-toggle', type: 'button', 'aria-expanded': String(isOpen), 'aria-controls': listId,
      'data-category': g.category, onclick: () => toggleCategory(g.category),
    }, h('span', { text: g.category }));
    const body = h('div', { id: listId, hidden: !isOpen });
    for (const sg of g.subgroups) {
      if (g.category === 'Workouts') body.append(h('h3', { text: sg.subgroup || 'Other' }));
      for (const row of sg.rows) body.append(rowCard(stateOf(row.id), sg.rows));
    }
    board.append(h('section', { class: 'category', 'data-category': g.category }, toggle, body));
  }
}

function rowCard(st, peers) {
  const { row, rule, total } = st;
  const goal = st.goal;
  const distinct = rule.counting === 'distinct-day';
  const beads = h('div', { class: 'beads', 'aria-hidden': 'true' },
    st.fills.map((f, i) => h('span', {
      class: 'bead' + (ui.pop && ui.pop.rowId === row.id && ui.pop.index === i ? ' pop' : ''),
      style: `--fill:${f.toFixed(4)}`, 'data-fill': f.toFixed(4),
    })));
  let label;
  if (st.ready) label = presetLabel(st.preset, rule.unit);
  else if (st.status === 'paused') label = 'Paused';
  else if (st.reached) label = 'Goal reached ✓';
  else if (st.dayUsed) label = 'Counted today ✓';
  else label = 'Not started yet';
  const presetBtn = h('button', {
    class: 'btn btn-big', type: 'button', 'data-action': 'preset', disabled: !st.ready,
    'aria-label': `${row.name}: ${label}`, text: label, onclick: () => logAmount(st, st.preset),
  });
  const exactToggle = distinct ? null : h('button', {
    class: 'btn btn-light', type: 'button', 'data-action': 'exact-toggle', disabled: !st.ready,
    'aria-expanded': String(ui.exactFor === row.id), text: 'Other amount',
    onclick: () => { ui.exactFor = ui.exactFor === row.id ? null : row.id; ui.rowMsg[row.id] = null; render(); if (ui.exactFor) setTimeout(() => document.querySelector(`[data-row="${row.id}"] input[name=amount]`)?.focus(), 0); },
  });
  const moreToggle = h('button', {
    class: 'btn btn-light', type: 'button', 'data-action': 'more', 'aria-expanded': String(ui.moreFor === row.id),
    'aria-label': `More for ${row.name}`, text: 'More',
    onclick: () => { ui.moreFor = ui.moreFor === row.id ? null : row.id; render(); },
  });
  const schedule = rule.period === 'once' ? 'One-time' : PERIODS[rule.period].label + (distinct ? ' · separate days' : '');
  const card = h('article', { class: 'row-card', 'data-row': row.id, 'data-name': row.name, 'data-status': st.status },
    h('div', { class: 'row-head' }, h('p', { class: 'row-name', text: row.name }), h('span', { class: 'row-sched', text: schedule })),
    row.pinned ? h('p', { class: 'pin-tag', 'data-pinned': 'true', text: 'Pinned' }) : null,
    h('p', { class: 'row-progress' + (st.reached ? ' done' : ''), 'data-progress': String(total), text: progressText(total, rule) }),
    st.note ? h('p', { class: 'row-status', 'data-status': st.status, text: st.note }) : null,
    st.pending ? h('p', { class: 'row-pending', text: `New goal from ${dateLabel(localDate(st.pending.effectiveFrom, state.zone), state.zone)}: ${ruleSummary(st.pending.rule)}` }) : null,
    beads,
    h('div', { class: 'row-actions' }, presetBtn, exactToggle, moreToggle));
  if (ui.exactFor === row.id && st.ready && !distinct) {
    const input = h('input', { name: 'amount', type: 'number', inputmode: 'numeric', min: '1', max: String(goal - total), step: '1',
      'aria-label': `Exact amount for ${row.name} in ${UNITS[rule.unit].label}` });
    const form = h('form', { class: 'exact', novalidate: true, onsubmit: e => {
      e.preventDefault();
      const n = Number(input.value);
      const problem = checkLogAmount(total, rule, n);
      if (problem) { ui.rowMsg[row.id] = { text: problem, error: true }; render(); return; }
      logAmount(st, n);
    } }, input, h('span', { text: UNITS[rule.unit].label }), h('button', { class: 'btn', type: 'submit', 'data-action': 'exact-log', text: 'Log' }));
    card.append(form);
  }
  const msg = ui.rowMsg[row.id];
  if (msg) card.append(h('p', { class: 'row-msg' + (msg.error ? ' error' : ' note'), role: msg.error ? 'alert' : null, text: msg.text }));
  if (ui.moreFor === row.id) {
    const idx = peers ? peers.findIndex(r => r.id === row.id) : -1;
    card.append(h('div', { class: 'row-more' },
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'edit', text: 'Edit', onclick: () => openEditor(row) }),
      peers ? h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'up', text: 'Move up', disabled: idx <= 0, onclick: () => move(row, 'up') }) : null,
      peers ? h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'down', text: 'Move down', disabled: idx >= peers.length - 1, onclick: () => move(row, 'down') }) : null,
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'pin', text: row.pinned ? 'Unpin' : 'Pin', onclick: () => pin(row, !row.pinned) }),
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'pause', text: row.paused ? 'Resume' : 'Pause', onclick: () => pause(row, !row.paused) }),
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'history', text: 'History', onclick: () => openHistory(row) }),
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'archive', text: 'Archive', onclick: () => archive(row, true) })));
  }
  return card;
}

function renderArchived() {
  const archived = state.rows.filter(r => r.archived).sort((a, b) => a.order - b.order);
  $('archived').hidden = archived.length === 0;
  $('archived-toggle').textContent = `Archived rows (${archived.length})`;
  $('archived-toggle').setAttribute('aria-expanded', String(ui.archivedOpen));
  const list = $('archived-list');
  list.hidden = !ui.archivedOpen;
  list.replaceChildren(...archived.map(row => {
    const st = stateOf(row.id);
    return h('article', { class: 'row-card', 'data-row': row.id, 'data-archived': 'true', 'data-name': row.name },
      h('p', { class: 'row-name', text: row.name }),
      h('p', { class: 'row-progress', 'data-progress': String(st.total), text: progressText(st.total, st.rule) }),
      h('div', { class: 'row-actions' },
        h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'restore', text: 'Restore', onclick: () => archive(row, false) }),
        h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'history', text: 'History', onclick: () => openHistory(row) })));
  }));
}

function renderUndo() {
  const undo = state.kv.undo;
  const bar = $('undo-bar');
  const target = undo && state.events.find(e => e.id === undo.eventId);
  const row = undo && rowById(undo.rowId);
  if (!undoStillValid(undo, target, row, now(), state.zone)) { bar.hidden = true; return; }
  bar.hidden = false;
  $('undo-text').textContent = `Logged ${target.amount} ${unitWord(target.unit, target.amount)} to ${row.name}.`;
}

function renderZone() {
  const dz = deviceZone();
  $('zone').textContent = `Days follow ${state.zone} · weeks start Monday` + (dz !== state.zone ? ` · this phone is set to ${dz}` : '');
  $('zone').dataset.zone = state.zone;
}

// ---------- actions ----------
async function logAmount(st, amount) {
  const row = st.row;
  ui.rowMsg[row.id] = null;
  ui.notice = '';
  const result = await guarded(row.id, () => store.commitLog({ actionId: newId(), rowId: row.id, revision: st.rev.revision, periodKey: st.period.key, amount }));
  if (!result) return;
  if (result.status === 'committed') {
    ui.exactFor = null;
    feedback();
    const gap = daysSinceLastLog(state.events, result.event.boardDate, state.zone, result.event.id);
    if (gap !== null && gap >= WELCOME_BACK_DAYS) ui.notice = `Welcome back! Your first log in ${gap} days. ${row.name}: ${progressText(result.total, st.rule)}.`;
    const filledAfter = Math.ceil(result.total / st.rule.perBead) - 1;
    ui.pop = { rowId: row.id, index: Math.max(0, filledAfter) };
    setTimeout(() => {
      ui.pop = null;
      document.querySelectorAll('.bead.pop').forEach(b => b.classList.remove('pop'));
    }, 280);
    announce(`Logged ${amount}. ${row.name}: ${progressText(result.total, st.rule)}.`);
  } else if (result.status === 'rejected') {
    ui.rowMsg[row.id] = { text: result.reason, error: true };
    announce(result.reason);
  }
  await reload();
}

async function undoLast() {
  const expectedEventId = state.kv.undo && state.kv.undo.eventId;
  const result = await guarded(null, () => store.commitUndo({ undoId: newId(), expectedEventId }));
  if (!result) return;
  await reload();
  if (result.status === 'committed') {
    const st = stateOf(result.target.rowId);
    announce(`Undone. ${st ? st.row.name + ': ' + progressText(st.total, st.rule) : ''}`);
  } else {
    ui.notice = result.reason || 'Nothing to undo.';
    announce(ui.notice);
    render();
  }
}

async function pin(row, pinned) {
  ui.notice = '';
  try {
    await store.setPinned(row.id, pinned, MAX_PINS);
    ui.moreFor = null;
    announce(pinned ? `${row.name} pinned to the top of Focus.` : `${row.name} unpinned.`);
  } catch (err) {
    ui.rowMsg[row.id] = { text: err.code === 'pin-limit' ? err.message : 'Not saved. Try again.', error: true };
  }
  await reload();
}

async function pause(row, paused) {
  ui.notice = '';
  if (!(await guarded(row.id, () => store.setPaused(row.id, paused)))) return;
  ui.moreFor = null;
  await reload();
  const st = stateOf(row.id);
  const text = paused
    ? `${row.name} is paused. Its goal and logs are kept; it’s off Ready now until you resume it.`
    : `Welcome back to ${row.name}. ${st.started ? progressText(st.total, st.rule) + (st.period && st.period.endDate ? ` this ${({ d: 'day', w: 'week', m: 'month', q: 'quarter' })[st.period.key[0]]}` : '') + '.' : st.note + '.'}`;
  ui.rowMsg[row.id] = { text };
  ui.notice = paused ? '' : text;
  announce(text);
  render();
}

// ---------- sound and buzz (optional; fail quietly where unsupported) ----------
let audio = null;
function feedback() {
  const s = state.kv.settings || {};
  if (s.sound) {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = 'sine'; o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.15, audio.currentTime + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.12);
      o.connect(g).connect(audio.destination);
      o.start(); o.stop(audio.currentTime + 0.13);
    } catch { /* no sound available: stay quiet */ }
  }
  if (s.buzz) {
    try { if (typeof navigator.vibrate === 'function') navigator.vibrate(25); } catch { /* not allowed: stay quiet */ }
  }
}
const canBuzz = () => typeof navigator.vibrate === 'function';

// ---------- settings, export and restore ----------
function openSettings() {
  const s = state.kv.settings || {};
  $('set-sound').checked = !!s.sound;
  $('set-buzz').checked = !!s.buzz;
  $('buzz-note').hidden = canBuzz();
  $('export-msg').textContent = state.kv.lastExport
    ? `Last backup: ${instantLabel(Date.parse(state.kv.lastExport), state.zone)}.`
    : 'No backup saved from this board yet.';
  $('import-result').replaceChildren();
  $('import-file').value = '';
  ui.pendingImport = null;
  $('share-backup').hidden = !(navigator.canShare && navigator.canShare({ files: [new File(['{}'], 'x.json', { type: 'application/json' })] }));
  renderPutBack();
  renderZoneSetting();
  $('zone-msg').textContent = '';
  $('settings-zone').textContent = `Weeks start Monday. ${APP_VERSION}.`;
  $('settings').showModal();
}

function renderZoneSetting() {
  const dz = deviceZone();
  let zones = [];
  try { zones = Intl.supportedValuesOf('timeZone'); } catch { zones = []; }
  zones = [...new Set([state.zone, dz, ...zones])];
  const opt = z => h('option', { value: z, text: z === dz ? `${z} (this phone)` : z, selected: z === state.zone });
  $('set-zone').replaceChildren(...zones.map(opt));
}

async function changeZone() {
  const zone = $('set-zone').value;
  if (zone === state.zone) return;
  if (!confirm(`Make days follow ${zone} from now on? Saved logs keep their dates.`)) { renderZoneSetting(); return; }
  if ((await guarded(null, () => store.setZone(zone).then(() => true))) === undefined) { renderZoneSetting(); return; }
  await reload();
  $('zone-msg').textContent = `Days now follow ${zone}.`;
}

function renderPutBack() {
  const pre = state.kv.preRestore;
  $('put-back').hidden = !pre;
  if (pre) $('put-back-text').textContent = `The board from before your last restore was kept (${pre.data.rows.length} rows, ${pre.data.events.filter(e => e.type === 'log').length} logs, saved ${instantLabel(Date.parse(pre.savedAt), state.zone)}).`;
}

async function saveSettings() {
  const settings = { ...(state.kv.settings || {}), sound: $('set-sound').checked, buzz: $('set-buzz').checked };
  if ((await guarded(null, () => store.setKv('settings', settings).then(() => true))) === undefined) return;
  await reload();
  if (settings.sound || settings.buzz) feedback();
}

function backupBlob() {
  const data = makeBackup(state, now(), APP_VERSION);
  const name = backupFileName(localDate(now(), state.zone));
  const logs = data.events.filter(e => e.type === 'log').length;
  return { name, logs, rows: data.rows.length, blob: new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }) };
}

async function exportBackup() {
  await reload();
  const b = backupBlob();
  const url = URL.createObjectURL(b.blob);
  const a = h('a', { href: url, download: b.name, hidden: true });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
  $('export-msg').textContent = `Backup ready: ${b.name} (${b.rows} rows, ${b.logs} logs). On iPhone, choose where to save it, such as Files.`;
  await store.setKv('lastExport', new Date(now()).toISOString());
}

async function shareBackup() {
  await reload();
  const b = backupBlob();
  try {
    await navigator.share({ files: [new File([b.blob], b.name, { type: 'application/json' })], title: 'Bead Board backup' });
    $('export-msg').textContent = `Backup shared: ${b.name}.`;
    await store.setKv('lastExport', new Date(now()).toISOString());
  } catch (e) {
    if (e && e.name !== 'AbortError') $('export-msg').textContent = 'Sharing didn’t work here. Use “Save a backup file” instead.';
  }
}

async function chooseImport() {
  const file = $('import-file').files[0];
  const box = $('import-result');
  box.replaceChildren();
  ui.pendingImport = null;
  if (!file) return;
  let text = '';
  try { text = await file.text(); } catch { text = ''; }
  const res = readBackup(text);
  if (!res.ok) {
    box.append(h('div', { class: 'import-box bad', 'data-import': 'invalid' },
      h('p', { class: 'error', text: `This file can’t be restored. Nothing was changed.` }),
      h('ul', {}, res.problems.map(p => h('li', { text: p })))));
    return;
  }
  ui.pendingImport = res;
  const curLogs = state.events.filter(e => e.type === 'log').length;
  const s = res.summary;
  const zoneNote = s.zone !== state.zone ? ` Its days follow ${s.zone}.` : '';
  box.append(h('div', { class: 'import-box', 'data-import': 'valid' },
    h('p', { text: `Backup from ${s.exportedAt ? instantLabel(Date.parse(s.exportedAt), state.zone) : 'an unknown date'}: ${s.rows} rows (${s.archived} archived) and ${s.logs} logs.${zoneNote}` }),
    h('p', { class: 'small', text: `Restoring replaces this board (${state.rows.length} rows, ${curLogs} logs). This board is kept, so you can put it back afterwards.` }),
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn', type: 'button', id: 'import-confirm', text: 'Replace with this backup', onclick: confirmImport }),
      h('button', { class: 'btn btn-light', type: 'button', id: 'import-cancel', text: 'Cancel', onclick: () => { ui.pendingImport = null; box.replaceChildren(); $('import-file').value = ''; } }))));
}

async function confirmImport() {
  const res = ui.pendingImport;
  if (!res) return;
  ui.pendingImport = null;
  let counts;
  try { counts = await store.restoreData(res.data); }
  catch {
    $('import-result').replaceChildren(h('p', { class: 'error', 'data-import': 'failed', text: 'Restore didn’t finish, so nothing was changed. Try again.' }));
    await reload().catch(() => {});
    return;
  }
  $('import-file').value = '';
  ui.moreFor = null; ui.exactFor = null; ui.rowMsg = {};
  await reload();
  $('import-result').replaceChildren(h('p', { class: 'note', 'data-import': 'done', text: `Restored ${counts.rows} rows and ${res.summary.logs} logs.` }));
  renderPutBack();
  ui.notice = `Board restored from backup: ${counts.rows} rows and ${res.summary.logs} logs.`;
  render();
}

async function putBack() {
  let counts;
  try { counts = await store.undoRestore(); }
  catch { $('import-result').replaceChildren(h('p', { class: 'error', text: 'Not saved. Try again.' })); return; }
  await reload();
  $('import-result').replaceChildren(h('p', { class: 'note', 'data-import': 'put-back', text: `Put back the earlier board (${counts.rows} rows).` }));
  renderPutBack();
  ui.notice = 'The board from before the restore is back.';
  render();
}

async function toggleCategory(category) {
  const collapsed = { ...(state.kv.collapsed || {}) };
  collapsed[category] = !collapsed[category];
  if ((await guarded(null, () => store.setKv('collapsed', collapsed).then(() => true))) === undefined) return;
  await reload();
}

async function move(row, direction) {
  const updates = moveRow(state.rows, row.id, direction);
  if (!updates.length) return;
  if ((await guarded(row.id, () => store.setOrders(updates).then(() => true))) === undefined) return;
  announce(`${row.name} moved ${direction}.`);
  await reload();
}

async function archive(row, archived) {
  if (!(await guarded(row.id, () => store.setArchived(row.id, archived)))) return;
  ui.moreFor = null;
  announce(archived ? `${row.name} archived. Its history is kept.` : `${row.name} restored.`);
  await reload();
}

// ---------- row form ----------
function rowForm(values, prefix) {
  const id = n => `${prefix}-${n}`;
  const rule = normalizeRule(values.rule);
  const name = h('input', { id: id('name'), name: 'name', type: 'text', maxlength: '60', value: values.name || '', autocomplete: 'off', class: 'full' });
  const category = h('select', { id: id('category'), name: 'category' }, CATEGORIES.map(c => h('option', { value: c, text: c, selected: c === values.category })));
  const subgroup = h('select', { id: id('subgroup'), name: 'subgroup' }, WORKOUT_GROUPS.map(g => h('option', { value: g, text: g, selected: g === values.subgroup })));
  const subWrap = h('div', {}, h('label', { for: id('subgroup'), text: 'Workout group' }), subgroup);
  const period = h('select', { id: id('period'), name: 'period' }, Object.entries(PERIODS).map(([k, p]) => h('option', { value: k, text: p.label, selected: k === rule.period })));
  const counting = h('select', { id: id('counting'), name: 'counting' }, Object.entries(COUNTING).map(([k, t]) => h('option', { value: k, text: t, selected: k === rule.counting })));
  const beads = h('input', { id: id('beads'), name: 'beads', type: 'number', inputmode: 'numeric', min: '1', max: String(MAX_BEADS), step: '1', value: String(rule.beads) });
  const beadsLabel = h('label', { for: id('beads') });
  const perBead = h('input', { id: id('perBead'), name: 'perBead', type: 'number', inputmode: 'numeric', min: '1', step: '1', value: String(rule.perBead) });
  const unit = h('select', { id: id('unit'), name: 'unit' }, AMOUNT_UNITS.map(k => h('option', { value: k, text: UNITS[k].label, selected: k === rule.unit })));
  const amountWrap = h('div', {}, h('label', { for: id('perBead'), text: 'Amount per bead' }), perBead);
  const unitWrap = h('div', {}, h('label', { for: id('unit'), text: 'Unit' }), unit);
  const preview = h('p', { class: 'preview', 'data-preview': '' });
  const wrap = h('div', {},
    h('label', { for: id('name'), text: 'Name' }), name,
    h('div', { class: 'field-row' },
      h('div', {}, h('label', { for: id('category'), text: 'Category' }), category), subWrap),
    h('div', { class: 'field-row' },
      h('div', {}, h('label', { for: id('period'), text: 'Repeats' }), period),
      h('div', {}, h('label', { for: id('counting'), text: 'Counts' }), counting)),
    h('div', { class: 'field-row' }, h('div', {}, beadsLabel, beads), amountWrap, unitWrap),
    preview);
  if (rule.counting === 'distinct-day') { perBead.value = '1'; unit.value = 'times'; }
  const update = () => {
    subWrap.hidden = category.value !== 'Workouts';
    const distinct = counting.value === 'distinct-day';
    amountWrap.hidden = distinct;
    unitWrap.hidden = distinct;
    beadsLabel.textContent = distinct ? `Days (1–${MAX_BEADS}, one bead each)` : `Beads (1–${MAX_BEADS})`;
    const r = readRule(wrap);
    const problems = validateRule(r);
    preview.textContent = problems.length ? problems.join(' ') : explainRule(r);
    preview.classList.toggle('error', problems.length > 0);
  };
  for (const el of [category, period, counting, beads, perBead, unit]) { el.addEventListener('input', update); el.addEventListener('change', update); }
  update();
  return wrap;
}

function readRule(root) {
  const v = n => root.querySelector(`[name=${n}]`).value;
  const counting = v('counting');
  return counting === 'distinct-day'
    ? { beads: Number(v('beads')), perBead: 1, unit: 'days', period: v('period'), counting }
    : { beads: Number(v('beads')), perBead: Number(v('perBead')), unit: v('unit'), period: v('period'), counting };
}

function readForm(root) {
  const v = n => root.querySelector(`[name=${n}]`).value;
  const category = v('category');
  return { name: v('name').trim(), category, subgroup: category === 'Workouts' ? v('subgroup') : null, rule: readRule(root) };
}

let editorTarget = null;
function openEditor(row, starter) {
  editorTarget = row ? { mode: 'edit', rowId: row.id } : { mode: 'add' };
  let values;
  if (row) {
    const t = now();
    const latest = pendingRevision(row, t) || revisionAt(row, t);
    values = { ...row, rule: latest.rule };
  } else {
    values = starter || { name: '', category: 'Workouts', subgroup: 'Upper body', rule: { beads: 10, perBead: 5, unit: 'reps', period: 'day', counting: 'any' } };
  }
  $('editor-title').textContent = row ? `Edit ${row.name}` : 'New row';
  $('editor-save').textContent = row ? 'Save' : 'Add row';
  $('editor-error').textContent = '';
  $('editor-fields').replaceChildren(rowForm(values, 'ed'));
  $('editor').showModal();
}

async function saveEditor(e) {
  e.preventDefault();
  const data = readForm($('editor-fields'));
  const problems = [...validateRowMeta(data), ...validateRule(data.rule)];
  if (problems.length) { $('editor-error').textContent = problems.join(' '); return; }
  try {
    if (editorTarget.mode === 'add') {
      const row = await store.addRow(data);
      const startsLater = row.revisions[0].effectiveFrom > now();
      announce(`${data.name} added. ${explainRule(data.rule)}`);
      if (startsLater) ui.rowMsg[row.id] = { text: `There aren’t enough days left this ${PERIODS[data.rule.period].word} for this goal, so it starts with the next full ${PERIODS[data.rule.period].word}.` };
    } else {
      let result;
      try {
        result = await store.editRow(editorTarget.rowId, data);
      } catch (err) {
        if (err.code !== 'needs-fresh-start') throw err;
        const ok = confirm('This one-time row already has logs. Changing its goal closes that attempt and starts again at 0. The earlier logs stay in its history with their original goal. Continue?');
        if (!ok) return;
        result = await store.editRow(editorTarget.rowId, data, { startFresh: true });
      }
      const text = result.outcome === 'pending'
        ? `Saved. The new goal starts ${result.effectiveLabel}. Until then the current goal stays.`
        : result.outcome === 'new-revision' ? 'Saved. The new goal starts now; earlier logs keep their original goal in History.'
        : result.outcome === 'cancelled' ? 'Change cancelled. The current goal stays.' : 'Saved.';
      ui.rowMsg[editorTarget.rowId] = { text };
      announce(`${data.name}: ${text}`);
    }
    $('editor').close();
    ui.moreFor = null;
    await reload();
  } catch (err) {
    // Validation problems come back as plain sentences; anything else is a failed save.
    $('editor-error').textContent = store.closed ? 'A newer version is ready. Reloading…'
      : err instanceof DOMException || !err.message ? 'Not saved. Try again.' : err.message;
  }
}

function openPicker() {
  const used = new Set(state.rows.filter(r => !r.archived).map(r => r.name.toLowerCase()));
  const list = $('picker-list');
  const items = [h('button', { class: 'pick', type: 'button', 'data-starter': 'custom', onclick: () => { $('picker').close(); openEditor(null); } },
    h('span', { text: 'Custom row' }), h('small', { text: 'Start from blank' }))];
  for (const cat of CATEGORIES) {
    items.push(h('h3', { text: cat }));
    for (const s of STARTERS.filter(s => s.category === cat)) {
      items.push(h('button', { class: 'pick', type: 'button', 'data-starter': s.key, onclick: () => { $('picker').close(); openEditor(null, s); } },
        h('span', { text: s.name + (used.has(s.name.toLowerCase()) ? ' (on board)' : '') }), h('small', { text: ruleSummary(s.rule) })));
    }
  }
  list.replaceChildren(...items);
  $('picker').showModal();
}

function openHistory(row) {
  const undone = undoneIds(state.events);
  const zone = state.zone;
  const t = now();
  const cur = revisionAt(row, t);
  const logs = state.events.filter(e => e.type === 'log' && e.rowId === row.id).sort((a, b) => b.seq - a.seq);
  $('history-title').textContent = `History: ${row.name}`;
  const items = [];
  const revs = [...row.revisions].sort((a, b) => b.effectiveFrom - a.effectiveFrom || b.revision - a.revision);
  for (const rev of revs) {
    const revLogs = logs.filter(e => e.revision === rev.revision);
    const label = rev.effectiveFrom > t ? `Next goal (from ${dateLabel(localDate(rev.effectiveFrom, zone), zone)})`
      : cur && rev.revision === cur.revision ? 'Current goal' : 'Earlier goal';
    const from = rev.effectiveFrom > 0 ? ` · since ${instantLabel(Math.min(rev.effectiveFrom, Date.parse(rev.startedAt) || rev.effectiveFrom), zone)}` : '';
    items.push(h('h3', { 'data-revision': String(rev.revision), text: `${label}: ${ruleSummary(rev.rule)}${rev.effectiveFrom > t ? '' : from}` }));
    if (!revLogs.length) { items.push(h('p', { class: 'muted', text: 'No logs.' })); continue; }
    const periods = [...new Set(revLogs.map(e => e.periodKey || 'once:' + e.revision))];
    for (const pk of periods) {
      const pLogs = revLogs.filter(e => (e.periodKey || 'once:' + e.revision) === pk);
      const live = pLogs.filter(e => !undone.has(e.id)).reduce((s, e) => s + e.amount, 0);
      const r = normalizeRule(rev.rule);
      items.push(h('p', { class: 'history-period', 'data-period': pk, text: `${periodTitle(pk, zone)}: ${progressText(live, r).split(' · ')[0]}` }));
      for (const e of pLogs) {
        const isUndone = undone.has(e.id);
        items.push(h('div', { class: 'history-item' + (isUndone ? ' undone' : ''), 'data-event': e.id },
          h('span', { class: 'amt', text: e.unit === 'days' ? 'Counted a day' : `+${e.amount} ${unitWord(e.unit, e.amount)}` }), ' ',
          h('small', { class: 'muted', text: instantLabel(e.atMs ?? Date.parse(e.at), zone) + (isUndone ? ' · undone' : '') })));
      }
    }
  }
  $('history-list').replaceChildren(...items);
  $('history').showModal();
}

// ---------- Focus controls ----------
function setupFocusControls() {
  const opt = (v, t) => h('option', { value: v, text: t });
  $('f-category').replaceChildren(opt('', 'All categories'), ...CATEGORIES.map(c => opt(c, c)));
  $('f-subgroup').replaceChildren(opt('', 'All groups'), ...WORKOUT_GROUPS.map(g => opt(g, g)));
  $('f-period').replaceChildren(opt('', 'Any reset'), ...Object.entries(PERIODS).map(([k, p]) => opt(k, p.label)));
  const bind = (id, key) => $(id).addEventListener('change', () => {
    ui.focus[key] = $(id).value;
    if (key === 'category' && ui.focus.category !== 'Workouts') ui.focus.subgroup = '';
    render();
  });
  bind('f-filter', 'filter'); bind('f-category', 'category'); bind('f-subgroup', 'subgroup'); bind('f-period', 'period'); bind('f-sort', 'sort');
  for (const v of ['focus', 'board', 'review']) {
    $('tab-' + v).addEventListener('click', () => { ui.view = v; ui.moreFor = null; ui.exactFor = null; ui.notice = ''; ui.reviewWeek = null; render(); });
  }
  const shiftWeek = n => {
    const thisWeek = weekStartOf(localDate(now(), state.zone));
    const next = addDays(ui.reviewWeek || thisWeek, 7 * n);
    ui.reviewWeek = next >= thisWeek ? null : next;
    render();
  };
  $('week-prev').addEventListener('click', () => shiftWeek(-1));
  $('week-next').addEventListener('click', () => shiftWeek(1));
}

// ---------- offline + start ----------
async function registerWorker() {
  if (!('serviceWorker' in navigator)) { $('offline').textContent = '· Offline not supported here'; return; }
  try {
    const hadController = !!navigator.serviceWorker.controller;
    await navigator.serviceWorker.register('sw.js', { scope: './' });
    await navigator.serviceWorker.ready;
    const ok = async () => {
      const cached = await caches.match('./index.html', { ignoreSearch: true });
      $('offline').textContent = navigator.serviceWorker.controller && cached ? '· Works offline ✓' : '· Getting ready for offline…';
      $('offline').dataset.ready = String(!!(navigator.serviceWorker.controller && cached));
    };
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // A newer version took over: reload once so the new files run (nothing open is lost;
      // every log is already saved).
      if (hadController && !document.querySelector('dialog[open]') && !ui.exactFor) location.reload();
      else { if (hadController) ui.reloadWanted = true; ok(); } // retried when the dialog closes (review F1)
    });
    await ok();
  } catch (e) {
    $('offline').textContent = '· Offline setup failed';
  }
}

async function main() {
  $('version').textContent = 'Version ' + APP_VERSION;
  try {
    store = await openStore();
  } catch (e) {
    $('boot').textContent = 'This browser could not open storage on this device, so logs cannot be saved here.';
    return;
  }
  $('add-row').addEventListener('click', openPicker);
  $('undo').addEventListener('click', undoLast);
  $('editor-form').addEventListener('submit', saveEditor);
  $('editor-cancel').addEventListener('click', () => $('editor').close());
  $('picker-cancel').addEventListener('click', () => $('picker').close());
  $('history-close').addEventListener('click', () => $('history').close());
  $('archived-toggle').addEventListener('click', () => { ui.archivedOpen = !ui.archivedOpen; render(); });
  setupFocusControls();
  $('open-settings').addEventListener('click', openSettings);
  $('settings-close').addEventListener('click', () => $('settings').close());
  $('set-sound').addEventListener('change', saveSettings);
  $('set-buzz').addEventListener('change', saveSettings);
  $('export').addEventListener('click', exportBackup);
  $('share-backup').addEventListener('click', shareBackup);
  $('import-file').addEventListener('change', chooseImport);
  $('put-back-btn').addEventListener('click', putBack);
  // Ask the browser to keep this board's storage even when space runs low (quiet if refused).
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch { /* ignore */ }
  // Another tab changed the board, or time passed while hidden: refresh when this one comes back.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reload(); });
  // A day or period ended while the board was open: refresh by itself.
  setInterval(() => {
    const busy = document.querySelector('dialog[open]') || ui.exactFor;
    if (ui.reloadWanted && !busy) { location.reload(); return; }
    if (now() >= ui.nextChange && !document.querySelector('dialog[open]')) reload();
  }, 10000);
  // Another tab opened a newer version of the board: reload so this one runs it too.
  store.onVersionChange = () => {
    ui.notice = 'A newer version is ready. Reloading…';
    try { $('notice').hidden = false; $('notice').textContent = ui.notice; } catch { /* ignore */ }
    setTimeout(() => location.reload(), 800);
  };
  $('set-zone').addEventListener('change', changeZone);
  await reload();
  window.__bb = { store, reload, state: () => state, states: () => states, ui, version: APP_VERSION };
  document.documentElement.dataset.ready = 'true';
  registerWorker();
}

main();

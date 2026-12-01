// Bead Board M1: board UI. Storage is the source of truth; every change reloads and re-renders.
import {
  UNITS, CATEGORIES, WORKOUT_GROUPS, MAX_BEADS, goalOf, totalFor, beadFill, presetAmount, presetLabel,
  explainRule, progressText, checkLogAmount, groupRows, moveRow, unitWord, undoneIds, validateRule, validateRowMeta,
} from './model.js';
import { openStore, newId } from './store.js';
import { STARTERS, FIRST_STARTER } from './templates.js';

export const APP_VERSION = 'm1-2026-12-01.3';

const $ = id => document.getElementById(id);
let store;
let state = { rows: [], events: [], kv: {} };
const ui = { exactFor: null, moreFor: null, rowMsg: {}, pop: null, archivedOpen: false };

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

async function reload() {
  state = await store.loadAll();
  render();
}

const rowById = id => state.rows.find(r => r.id === id);
const totalOf = row => totalFor(state.events, row.id, row.revision);

// ---------- rendering ----------
function render() {
  $('boot').hidden = true;
  const hasRows = state.rows.length > 0;
  const showSetup = !hasRows && !state.kv.setupDone;
  $('setup').hidden = !showSetup;
  $('add-row').hidden = showSetup;
  if (showSetup && !$('setup-form').childElementCount) renderSetup();
  renderBoard();
  renderArchived();
  renderUndo();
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
    await store.addRow(data);
    announce(`${data.name} added. ${explainRule(data.rule)}`);
    await reload();
  } }, form, err, h('div', { class: 'dialog-actions' }, other, start));
  $('setup-form').append(f);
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
      for (const row of sg.rows) body.append(rowCard(row, sg.rows));
    }
    board.append(h('section', { class: 'category', 'data-category': g.category }, toggle, body));
  }
}

function rowCard(row, peers) {
  const total = totalOf(row);
  const rule = row.rule;
  const goal = goalOf(rule);
  const preset = presetAmount(total, rule);
  const fills = beadFill(total, rule);
  const done = total >= goal;
  const filledNow = Math.floor(total / rule.perBead);
  const beads = h('div', { class: 'beads', 'aria-hidden': 'true' },
    fills.map((f, i) => h('span', {
      class: 'bead' + (ui.pop && ui.pop.rowId === row.id && ui.pop.index === i ? ' pop' : ''),
      style: `--fill:${f.toFixed(4)}`, 'data-fill': f.toFixed(4),
    })));
  const presetBtn = h('button', {
    class: 'btn btn-big', type: 'button', 'data-action': 'preset', disabled: done,
    'aria-label': done ? `${row.name}: goal reached` : `${row.name}: ${presetLabel(preset, rule.unit)}`,
    text: done ? 'Goal reached ✓' : presetLabel(preset, rule.unit),
    onclick: () => logAmount(row, preset),
  });
  const exactToggle = h('button', {
    class: 'btn btn-light', type: 'button', 'data-action': 'exact-toggle', disabled: done,
    'aria-expanded': String(ui.exactFor === row.id), text: 'Other amount',
    onclick: () => { ui.exactFor = ui.exactFor === row.id ? null : row.id; ui.rowMsg[row.id] = ''; render(); if (ui.exactFor) setTimeout(() => document.querySelector(`[data-row="${row.id}"] input[name=amount]`)?.focus(), 0); },
  });
  const moreToggle = h('button', {
    class: 'btn btn-light', type: 'button', 'data-action': 'more', 'aria-expanded': String(ui.moreFor === row.id),
    'aria-label': `More for ${row.name}`, text: 'More',
    onclick: () => { ui.moreFor = ui.moreFor === row.id ? null : row.id; render(); },
  });
  const card = h('article', { class: 'row-card', 'data-row': row.id, 'data-name': row.name },
    h('div', { class: 'row-head' }, h('p', { class: 'row-name', text: row.name })),
    h('p', { class: 'row-progress' + (done ? ' done' : ''), 'data-progress': String(total), text: progressText(total, rule) }),
    beads,
    h('div', { class: 'row-actions' }, presetBtn, exactToggle, moreToggle));
  if (ui.exactFor === row.id && !done) {
    const input = h('input', { name: 'amount', type: 'number', inputmode: 'numeric', min: '1', max: String(goal - total), step: '1',
      'aria-label': `Exact amount for ${row.name} in ${UNITS[rule.unit].label}` });
    const form = h('form', { class: 'exact', novalidate: true, onsubmit: e => {
      e.preventDefault();
      const n = Number(input.value);
      const problem = checkLogAmount(total, rule, n);
      if (problem) { ui.rowMsg[row.id] = problem; render(); return; }
      logAmount(row, n);
    } }, input, h('span', { text: UNITS[rule.unit].label }), h('button', { class: 'btn', type: 'submit', 'data-action': 'exact-log', text: 'Log' }));
    card.append(form);
  }
  if (ui.rowMsg[row.id]) card.append(h('p', { class: 'row-msg error', role: 'alert', text: ui.rowMsg[row.id] }));
  if (ui.moreFor === row.id) {
    const idx = peers.findIndex(r => r.id === row.id);
    card.append(h('div', { class: 'row-more' },
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'edit', text: 'Edit', onclick: () => openEditor(row) }),
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'up', text: 'Move up', disabled: idx <= 0, onclick: () => move(row, 'up') }),
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'down', text: 'Move down', disabled: idx >= peers.length - 1, onclick: () => move(row, 'down') }),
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
  list.replaceChildren(...archived.map(row => h('article', { class: 'row-card', 'data-row': row.id, 'data-archived': 'true', 'data-name': row.name },
    h('p', { class: 'row-name', text: row.name }),
    h('p', { class: 'row-progress', 'data-progress': String(totalOf(row)), text: progressText(totalOf(row), row.rule) }),
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'restore', text: 'Restore', onclick: () => archive(row, false) }),
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'history', text: 'History', onclick: () => openHistory(row) })))));
}

function renderUndo() {
  const undo = state.kv.undo;
  const bar = $('undo-bar');
  const target = undo && state.events.find(e => e.id === undo.eventId);
  const row = undo && rowById(undo.rowId);
  if (!target || !row) { bar.hidden = true; return; }
  bar.hidden = false;
  $('undo-text').textContent = `Logged ${target.amount} ${unitWord(target.unit, target.amount)} to ${row.name}.`;
}

// ---------- actions ----------
async function logAmount(row, amount) {
  const actionId = newId();
  ui.rowMsg[row.id] = '';
  const result = await store.commitLog({ actionId, rowId: row.id, revision: row.revision, amount });
  if (result.status === 'committed') {
    ui.exactFor = null;
    const filledAfter = Math.ceil(result.total / row.rule.perBead) - 1;
    ui.pop = { rowId: row.id, index: Math.max(0, filledAfter) };
    setTimeout(() => {
      ui.pop = null;
      document.querySelectorAll('.bead.pop').forEach(b => b.classList.remove('pop'));
    }, 280);
    announce(`Logged ${amount}. ${row.name}: ${progressText(result.total, row.rule)}.`);
  } else if (result.status === 'rejected') {
    ui.rowMsg[row.id] = result.reason;
    announce(result.reason);
  }
  await reload();
}

async function undoLast() {
  const result = await store.commitUndo({ undoId: newId() });
  if (result.status === 'committed') {
    await reload();
    const row = rowById(result.target.rowId);
    announce(`Undone. ${row ? row.name + ': ' + progressText(totalOf(row), row.rule) : ''}`);
  } else {
    announce(result.reason || 'Nothing to undo.');
    await reload();
  }
}

async function toggleCategory(category) {
  const collapsed = { ...(state.kv.collapsed || {}) };
  collapsed[category] = !collapsed[category];
  await store.setKv('collapsed', collapsed);
  await reload();
}

async function move(row, direction) {
  const updates = moveRow(state.rows, row.id, direction);
  if (!updates.length) return;
  await store.setOrders(updates);
  announce(`${row.name} moved ${direction}.`);
  await reload();
}

async function archive(row, archived) {
  await store.setArchived(row.id, archived);
  ui.moreFor = null;
  announce(archived ? `${row.name} archived. Its history is kept.` : `${row.name} restored.`);
  await reload();
}

// ---------- row form ----------
function rowForm(values, prefix) {
  const id = n => `${prefix}-${n}`;
  const name = h('input', { id: id('name'), name: 'name', type: 'text', maxlength: '60', value: values.name || '', autocomplete: 'off', class: 'full' });
  const category = h('select', { id: id('category'), name: 'category' }, CATEGORIES.map(c => h('option', { value: c, text: c, selected: c === values.category })));
  const subgroup = h('select', { id: id('subgroup'), name: 'subgroup' }, WORKOUT_GROUPS.map(g => h('option', { value: g, text: g, selected: g === values.subgroup })));
  const subWrap = h('div', {}, h('label', { for: id('subgroup'), text: 'Workout group' }), subgroup);
  const beads = h('input', { id: id('beads'), name: 'beads', type: 'number', inputmode: 'numeric', min: '1', max: String(MAX_BEADS), step: '1', value: String(values.rule.beads) });
  const perBead = h('input', { id: id('perBead'), name: 'perBead', type: 'number', inputmode: 'numeric', min: '1', step: '1', value: String(values.rule.perBead) });
  const unit = h('select', { id: id('unit'), name: 'unit' }, Object.entries(UNITS).map(([k, u]) => h('option', { value: k, text: u.label, selected: k === values.rule.unit })));
  const preview = h('p', { class: 'preview', 'data-preview': '' });
  const wrap = h('div', {},
    h('label', { for: id('name'), text: 'Name' }), name,
    h('div', { class: 'field-row' },
      h('div', {}, h('label', { for: id('category'), text: 'Category' }), category), subWrap),
    h('div', { class: 'field-row' },
      h('div', {}, h('label', { for: id('beads'), text: `Beads (1–${MAX_BEADS})` }), beads),
      h('div', {}, h('label', { for: id('perBead'), text: 'Amount per bead' }), perBead),
      h('div', {}, h('label', { for: id('unit'), text: 'Unit' }), unit)),
    preview);
  const update = () => {
    subWrap.hidden = category.value !== 'Workouts';
    const rule = { beads: Number(beads.value), perBead: Number(perBead.value), unit: unit.value };
    const problems = validateRule(rule);
    preview.textContent = problems.length ? problems.join(' ') : explainRule(rule);
  };
  for (const el of [category, beads, perBead, unit]) { el.addEventListener('input', update); el.addEventListener('change', update); }
  update();
  return wrap;
}

function readForm(root) {
  const v = n => root.querySelector(`[name=${n}]`).value;
  const category = v('category');
  return {
    name: v('name').trim(), category, subgroup: category === 'Workouts' ? v('subgroup') : null,
    rule: { beads: Number(v('beads')), perBead: Number(v('perBead')), unit: v('unit') },
  };
}

let editorTarget = null;
function openEditor(row, starter) {
  editorTarget = row ? { mode: 'edit', rowId: row.id } : { mode: 'add' };
  const values = row || starter || { name: '', category: 'Workouts', subgroup: 'Upper body', rule: { beads: 10, perBead: 5, unit: 'reps' } };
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
      await store.addRow(data);
      announce(`${data.name} added. ${explainRule(data.rule)}`);
    } else {
      try {
        await store.editRow(editorTarget.rowId, data);
      } catch (err) {
        if (err.code !== 'needs-fresh-start') throw err;
        const ok = confirm('Changing the beads, amount or unit starts this row fresh at 0. Earlier logs stay in its history with their original goal. Continue?');
        if (!ok) return;
        await store.editRow(editorTarget.rowId, data, { startFresh: true });
      }
      announce(`${data.name} saved.`);
    }
    $('editor').close();
    ui.moreFor = null;
    await reload();
  } catch (err) {
    $('editor-error').textContent = err.message;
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
        h('span', { text: s.name + (used.has(s.name.toLowerCase()) ? ' (on board)' : '') }), h('small', { text: explainRule(s.rule) })));
    }
  }
  list.replaceChildren(...items);
  $('picker').showModal();
}

function openHistory(row) {
  const undone = undoneIds(state.events);
  const logs = state.events.filter(e => e.type === 'log' && e.rowId === row.id).sort((a, b) => b.seq - a.seq);
  $('history-title').textContent = `History: ${row.name}`;
  const fmt = iso => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  const items = [];
  for (const rev of [...row.revisions].reverse()) {
    const revLogs = logs.filter(e => e.revision === rev.revision);
    const live = revLogs.filter(e => !undone.has(e.id)).reduce((s, e) => s + e.amount, 0);
    items.push(h('h3', { 'data-revision': String(rev.revision),
      text: `${rev.revision === row.revision ? 'Current goal' : 'Earlier goal'}: ${goalOf(rev.rule)} ${unitWord(rev.rule.unit, goalOf(rev.rule))} (${live} logged, from ${fmt(rev.startedAt)})` }));
    if (!revLogs.length) items.push(h('p', { class: 'muted', text: 'No logs yet.' }));
    for (const e of revLogs) {
      const isUndone = undone.has(e.id);
      items.push(h('div', { class: 'history-item' + (isUndone ? ' undone' : ''), 'data-event': e.id },
        h('span', { class: 'amt', text: `+${e.amount} ${unitWord(e.unit, e.amount)}` }), ' ',
        h('small', { class: 'muted', text: fmt(e.at) + (isUndone ? ' · undone' : '') })));
    }
  }
  $('history-list').replaceChildren(...items);
  $('history').showModal();
}

// ---------- offline + start ----------
async function registerWorker() {
  if (!('serviceWorker' in navigator)) { $('offline').textContent = '· Offline not supported here'; return; }
  try {
    await navigator.serviceWorker.register('sw.js', { scope: './' });
    await navigator.serviceWorker.ready;
    const ok = async () => {
      const cached = await caches.match('./index.html', { ignoreSearch: true });
      $('offline').textContent = navigator.serviceWorker.controller && cached ? '· Works offline ✓' : '· Getting ready for offline…';
      $('offline').dataset.ready = String(!!(navigator.serviceWorker.controller && cached));
    };
    navigator.serviceWorker.addEventListener('controllerchange', ok);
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
  // Another tab changed the board: refresh when this one comes back.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reload(); });
  await reload();
  window.__bb = { store, reload, state: () => state, version: APP_VERSION };
  document.documentElement.dataset.ready = 'true';
  registerWorker();
}

main();

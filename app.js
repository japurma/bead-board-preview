// Bead Board M2: board, Focus and editor UI. Storage is the source of truth; every change
// reloads and re-renders. Times and dates use the board time zone saved on this device.
import {
  UNITS, AMOUNT_UNITS, PERIODS, COUNTING, CATEGORIES, WORKOUT_GROUPS, MAX_BEADS, goalOf, presetLabel,
  explainRule, progressText, checkLogAmount, groupRows, moveRow, unitWord, undoneIds, validateRule, validateRowMeta,
  rowState, focusList, normalizeRule, revisionAt, pendingRevision, MAX_PINS, weekReview, weekStartOf, boardOrder,
  daysSinceLastLog, WELCOME_BACK_DAYS, isWelcomeBack,
} from './model.js';
import { openStore, newId, undoStillValid, safetyStack, boardSummary, SAFETY_COPIES } from './store.js';
import { deviceZone, localDate, addDays, startOfDate, dateLabel, instantLabel } from './calendar.js';
import { STARTERS, FIRST_STARTER } from './templates.js';
import { makeBackup, readBackup, backupFileName } from './backup.js';
import { mostUsed, setsToday, bestDay, chartSeries, routineProgress, MAX_NOTE } from './extras.js';
import {
  FUN_FEATURES, funOn, computeRewards, weeksOnTrack, suggestThree, activeStyle, BEAD_STYLES, JAR_SIZE,
} from './rewards.js';

export const APP_VERSION = 'm3.6-2026-12-02.3';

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
  await ensurePicks();
  render();
}

const settingsOf = () => state.kv.settings || {};
const fun = key => funOn(settingsOf(), key);
let rewards = null;

/** Today's three: chosen once per board date from Ready now, then kept (kv 'picks'). */
async function ensurePicks() {
  if (!fun('three') || !state.rows.length) return;
  const today = localDate(now(), state.zone);
  const picks = state.kv.picks || {};
  if (picks[today]) return;
  const t = now();
  const undone = undoneIds(state.events);
  const ids = suggestThree(state.rows.map(r => rowState(r, state.events, t, state.zone, undone)));
  if (!ids.length) return;
  // Merged inside one write and never pruned (review H2, H6).
  try { state.kv.picks = await store.savePicks(today, ids); } catch { /* not essential */ }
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
/** Row states and rewards for the current data and time (no drawing). */
function derive() {
  const t = now();
  const undone = undoneIds(state.events);
  states = state.rows.map(r => rowState(r, state.events, t, state.zone, undone));
  rewards = computeRewards(state, localDate(t, state.zone), state.zone);
}

function render() {
  $('boot').hidden = true;
  derive();
  const t = now();
  document.documentElement.dataset.beads = fun('styles') ? activeStyle(settingsOf(), rewards) : 'classic';
  applyLook();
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
  if (!$('review').hidden) { renderReview(); renderRewards(); } else { $('review-list').replaceChildren(); $('rewards').replaceChildren(); }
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
  renderQuick();
  renderRoutinePanel();
  renderThree();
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

// ---------- M3.6: look, quick log, routines ----------
function applyLook() {
  const s = settingsOf();
  const root = document.documentElement;
  if (s.theme === 'light' || s.theme === 'dark') root.dataset.theme = s.theme; else delete root.dataset.theme;
  if (['wood', 'slate', 'pastel'].includes(s.look)) root.dataset.look = s.look; else delete root.dataset.look;
}

function renderQuick() {
  const box = $('quick');
  const ids = fun('quick') ? mostUsed(state.rows, state.events, localDate(now(), state.zone)) : [];
  if (!ids.length) { box.hidden = true; box.replaceChildren(); return; }
  box.hidden = false;
  box.replaceChildren(h('h2', { text: 'Quick log' }), ...ids.map(id => {
    const st = stateOf(id);
    const label = st.ready ? `${st.row.name} ${presetLabel(st.preset, st.rule.unit)}` : `${st.row.name} ✓`;
    return h('button', { class: 'btn btn-light', type: 'button', 'data-quick': id, disabled: !st.ready, text: label, onclick: () => logAmount(st, st.preset) });
  }));
}

function renderRoutinePanel() {
  $('routines-bar').hidden = !fun('routines') || !!ui.routineRun;
  const box = $('routine-panel');
  const run = ui.routineRun;
  const routine = run && (state.kv.routines || []).find(r => r.id === run.id);
  if (!fun('routines') || !routine) { box.hidden = true; box.replaceChildren(); if (run && !routine) ui.routineRun = null; return; }
  const prog = routineProgress(routine, states, run.skipped);
  const idx = prog.current ? prog.steps.indexOf(prog.current) + 1 : prog.steps.length;
  box.hidden = false;
  box.className = 'routine';
  box.replaceChildren(
    h('h2', { id: 'routine-title', text: prog.finished ? `${routine.name}: all done!` : `${routine.name} · step ${idx} of ${prog.steps.length}` }),
    h('ol', {}, prog.steps.map(s => h('li', {
      class: s.done ? 'done' : prog.current && s.id === prog.current.id ? 'current' : '', 'data-step': s.id,
      text: `${s.done ? '✓ ' : s.skipped ? '↷ ' : prog.current && s.id === prog.current.id ? '→ ' : ''}${s.name}`,
    }))),
    prog.current ? h('div', { id: 'routine-current' }, rowCard(prog.current.state, null)) : null,
    h('div', { class: 'row-actions' },
      prog.current ? h('button', { class: 'btn btn-light', type: 'button', id: 'routine-skip', text: 'Skip this step', onclick: () => { run.skipped.push(prog.current.id); render(); } }) : null,
      h('button', { class: 'btn btn-light', type: 'button', id: 'routine-end', text: prog.finished ? 'Close routine' : 'End routine', onclick: () => { ui.routineRun = null; render(); } })));
  if (prog.finished && !run.celebrated) { run.celebrated = true; bigCelebration(`${routine.name} done. Nice work!`); }
}

function openRoutines() {
  const list = state.kv.routines || [];
  const items = list.length ? list.map(r => h('div', { class: 'routine-row', 'data-routine': r.id },
    h('span', { text: `${r.name} (${r.rowIds.length} ${r.rowIds.length === 1 ? 'row' : 'rows'})` }),
    h('button', { class: 'btn', type: 'button', 'data-action': 'start', text: 'Start', onclick: () => { ui.routineRun = { id: r.id, skipped: [] }; ui.view = 'focus'; $('routines').close(); render(); } }),
    h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'edit', text: 'Edit', onclick: () => editRoutine(r) })))
    : [h('p', { class: 'muted', text: 'No routines yet.' })];
  $('routines-list').replaceChildren(...items);
  if (!$('routines').open) $('routines').showModal();
}

let routineDraft = null;
function editRoutine(routine) {
  const active = boardOrder(state.rows); // board order, active rows only
  const chosen = routine ? routine.rowIds.filter(id => active.some(r => r.id === id)) : [];
  const rest = active.filter(r => !chosen.includes(r.id)).map(r => r.id);
  routineDraft = { id: routine ? routine.id : newId(), isNew: !routine, order: [...chosen, ...rest], picked: new Set(chosen) };
  $('routine-edit-title').textContent = routine ? `Edit ${routine.name}` : 'New routine';
  $('routine-name').value = routine ? routine.name : '';
  $('routine-error').textContent = '';
  $('routine-delete').hidden = !routine;
  renderRoutineRows();
  $('routine-edit').showModal();
}

function renderRoutineRows() {
  const d = routineDraft;
  $('routine-rows').replaceChildren(...d.order.map((id, i) => {
    const row = rowById(id);
    const box = h('input', { type: 'checkbox', checked: d.picked.has(id), 'aria-label': `Include ${row.name}`, 'data-pick-row': id });
    box.addEventListener('change', () => { if (box.checked) d.picked.add(id); else d.picked.delete(id); });
    const mv = dir => () => { const j = i + dir; if (j < 0 || j >= d.order.length) return; [d.order[i], d.order[j]] = [d.order[j], d.order[i]]; renderRoutineRows(); };
    return h('div', { class: 'routine-row', 'data-row-id': id }, box, h('span', { text: row.name }),
      h('button', { class: 'btn btn-light', type: 'button', 'aria-label': `Move ${row.name} up`, text: '↑', disabled: i === 0, onclick: mv(-1) }),
      h('button', { class: 'btn btn-light', type: 'button', 'aria-label': `Move ${row.name} down`, text: '↓', disabled: i === d.order.length - 1, onclick: mv(1) }));
  }));
}

async function saveRoutine(e) {
  e.preventDefault();
  const d = routineDraft;
  const name = $('routine-name').value.trim();
  const rowIds = d.order.filter(id => d.picked.has(id));
  if (!name) { $('routine-error').textContent = 'Give the routine a name.'; return; }
  if (!rowIds.length) { $('routine-error').textContent = 'Tick at least one row.'; return; }
  const list = [...(state.kv.routines || [])];
  const item = { id: d.id, name, rowIds };
  const i = list.findIndex(r => r.id === d.id);
  if (i >= 0) list[i] = item; else list.push(item);
  try { await store.saveRoutines(list); } catch (err) { $('routine-error').textContent = store.closed ? 'A newer version is ready. Reloading…' : 'Not saved. Try again.'; return; }
  $('routine-edit').close();
  await reload();
  openRoutines();
}

async function deleteRoutine() {
  const d = routineDraft;
  if (!confirm('Delete this routine? Its rows and logs are not affected.')) return;
  const list = (state.kv.routines || []).filter(r => r.id !== d.id);
  try { await store.saveRoutines(list); } catch { $('routine-error').textContent = 'Not saved. Try again.'; return; }
  if (ui.routineRun && ui.routineRun.id === d.id) ui.routineRun = null;
  $('routine-edit').close();
  await reload();
  openRoutines();
}

// ---------- M3.6: rest timer (uses the real elapsed time, not the board clock) ----------
const rest = { timer: null, end: 0 };
function startRest() {
  const s = settingsOf();
  if (!s.rest || !s.rest.on) return;
  const secs = Number(s.rest.seconds) || 60;
  rest.end = performance.now() + secs * 1000;
  clearInterval(rest.timer);
  $('rest-bar').hidden = false;
  $('rest-bar').dataset.state = 'running';
  const tick = () => {
    const left = Math.max(0, Math.ceil((rest.end - performance.now()) / 1000));
    if (left > 0) { $('rest-text').textContent = `Rest ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; return; }
    clearInterval(rest.timer);
    $('rest-text').textContent = 'Rest over. Next set!';
    $('rest-bar').dataset.state = 'done';
    feedback('goal');
    rest.timer = setTimeout(stopRest, 4000);
  };
  tick();
  rest.timer = setInterval(tick, 250);
}
function stopRest() { clearInterval(rest.timer); clearTimeout(rest.timer); $('rest-bar').hidden = true; delete $('rest-bar').dataset.state; }

// ---------- M3.6: notes ----------
let noteTarget = null;
function openNote(eventId) {
  const ev = state.events.find(e => e.id === eventId && e.type === 'log');
  if (!ev) return;
  const row = rowById(ev.rowId);
  noteTarget = eventId;
  $('note-for').textContent = `${row ? row.name : ''}: ${ev.unit === 'days' ? 'counted a day' : `+${ev.amount} ${unitWord(ev.unit, ev.amount)}`}, ${instantLabel(ev.atMs ?? Date.parse(ev.at), state.zone)}`;
  $('note-text').value = ev.note || '';
  $('note-text').maxLength = MAX_NOTE;
  $('note-dialog').showModal();
}
async function saveNote(e) {
  e.preventDefault();
  const id = noteTarget;
  const text = $('note-text').value;
  $('note-dialog').close();
  if ((await guarded(null, () => store.setNote(id, text))) === undefined) return;
  await reload();
  ui.notice = text.trim() ? 'Note saved.' : 'Note removed.';
  render();
  if ($('history').open && historyRow) openHistory(historyRow);
}

function renderThree() {
  const box = $('three');
  const th = rewards && rewards.three;
  if (!fun('three') || !th || !th.ids.length) { box.hidden = true; box.replaceChildren(); return; }
  const names = th.ids.map(id => rowById(id)).filter(Boolean);
  if (!names.length) { box.hidden = true; return; }
  box.hidden = false;
  box.replaceChildren(
    h('h2', { text: 'Today’s three' }),
    h('ul', {}, names.map(r => {
      const done = th.done.includes(r.id);
      return h('li', { class: done ? 'done' : '', 'data-pick': r.id, 'data-done': String(done), text: `${done ? '✓' : '○'} ${r.name}` });
    })),
    h('p', { class: 'muted small', id: 'three-status', text: th.complete ? 'All done today. Bonus bead added to your jar ✓' : `Log each of these today for a bonus bead (${th.done.length} of ${names.length} done).` }));
}

function jarSvg(count, size = 1) {
  const w = 70 * size, hgt = 90 * size;
  const fillH = Math.round((count / JAR_SIZE) * 62 * size);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', w); svg.setAttribute('height', hgt); svg.setAttribute('viewBox', `0 0 ${w} ${hgt}`);
  svg.setAttribute('aria-hidden', 'true');
  const el = (tag, attrs) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  svg.append(
    el('rect', { x: 18 * size, y: 4 * size, width: 34 * size, height: 10 * size, rx: 3 * size, fill: 'var(--muted)' }),
    el('rect', { x: 8 * size, y: 14 * size, width: 54 * size, height: 72 * size, rx: 12 * size, fill: 'var(--bead-empty)', stroke: 'var(--bead-color)', 'stroke-width': 3 }),
    el('rect', { x: 12 * size, y: (82 * size) - fillH, width: 46 * size, height: fillH, rx: 8 * size, fill: 'var(--bead-color)', 'data-fill': String(count) }));
  return svg;
}

function renderRewards() {
  const box = $('rewards');
  box.replaceChildren();
  const today = localDate(now(), state.zone);
  const weeks = (fun('weeks') || fun('badges') || fun('recap')) ? weeksOnTrack(state.rows, state.events, today, state.zone) : null;
  const full = computeRewards(state, today, state.zone, weeks);
  if (fun('recap')) {
    box.append(h('div', { class: 'reward-block' },
      h('button', { class: 'btn', type: 'button', id: 'recap-share', text: 'Share this week’s recap', onclick: () => shareRecap(weeks, full) })));
  }
  if (fun('jar')) {
    const shelf = h('div', { class: 'shelf', id: 'shelf' });
    for (let i = 0; i < Math.min(full.jars, 12); i++) shelf.append(jarSvg(JAR_SIZE, 0.35));
    if (full.jars > 12) shelf.append(h('span', { class: 'muted', text: `+${full.jars - 12}` }));
    box.append(h('section', { class: 'reward-block', id: 'jar', 'data-beads': String(full.beads) },
      h('h3', { text: 'Bead jar' }),
      h('div', { class: 'jar-row' }, h('div', { class: 'jar' }, jarSvg(full.inJar)),
        h('div', {},
          h('p', { id: 'jar-text', text: `${full.inJar} of ${JAR_SIZE} beads in this jar` }),
          h('p', { class: 'muted small', id: 'jar-total', text: `${full.beads} beads in all · ${full.jars} full ${full.jars === 1 ? 'jar' : 'jars'} on the shelf` + (full.bonus ? ` · ${full.bonus} bonus` : '') }))),
      full.jars ? shelf : null));
  }
  if (fun('weeks') && weeks) {
    const tw = weeks.thisWeek;
    box.append(h('section', { class: 'reward-block', id: 'weeks', 'data-total': String(weeks.total) },
      h('h3', { text: `Weeks on track: ${weeks.total}` }),
      tw && tw.n ? h('p', { id: 'weeks-now', text: `This week so far: ${tw.hits} of ${tw.n} weekly goals on track.` }) : null,
      h('p', { class: 'muted small', text: 'A week counts when most goals are hit. Daily goals need 4 good days, so rest days are fine. Rest weeks and missed weeks never reset the count.' })));
  }
  if (fun('styles')) {
    const cur = activeStyle(settingsOf(), full);
    box.append(h('section', { class: 'reward-block', id: 'styles' },
      h('h3', { text: 'Bead styles' }),
      h('div', { class: 'styles' }, full.styles.map(s => h('button', {
        class: 'style-btn', type: 'button', 'data-style': s.key, disabled: !s.unlocked, 'aria-pressed': String(cur === s.key),
        onclick: () => chooseStyle(s.key),
      }, h('span', { class: 'style-dot', style: `background:${({ classic: 'var(--accent)', sunrise: '#d4622a', ocean: '#127a88', forest: '#2f6e2d', galaxy: '#6a46b8' })[s.key]}` }),
        h('span', { text: s.unlocked ? s.name : `${s.name} · at ${s.need} beads` }))))));
  }
  if (fun('badges')) {
    box.append(h('section', { class: 'reward-block', id: 'badges' },
      h('h3', { text: `Badges · ${full.badges.filter(b => b.earned).length} of ${full.badges.length}` }),
      h('div', { class: 'badges' }, full.badges.map(b => h('div', { class: 'badge ' + (b.earned ? 'earned' : 'locked'), 'data-badge': b.key, 'data-earned': String(b.earned) },
        h('strong', { text: (b.earned ? '★ ' : '☆ ') + b.name }), h('small', { text: b.desc }))))));
  }
}

async function chooseStyle(key) {
  const settings = { ...settingsOf(), beadStyle: key };
  if ((await guarded(null, () => store.setKv('settings', settings).then(() => true))) === undefined) return;
  await reload();
}

// ---------- weekly recap card (drawn on a canvas) ----------
function drawRecap(weeks, full) {
  const c = document.createElement('canvas');
  c.width = 1080; c.height = 1350;
  const g = c.getContext('2d');
  const today = localDate(now(), state.zone);
  const week = ui.reviewWeek || weekStartOf(today);
  const items = weekReview(state.rows, state.events, week, today, state.zone).slice(0, 8);
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--bead-color').trim() || '#0a5279';
  g.fillStyle = '#f6f1e8'; g.fillRect(0, 0, 1080, 1350);
  g.fillStyle = accent; g.fillRect(0, 0, 1080, 190);
  g.fillStyle = '#ffffff'; g.font = 'bold 72px system-ui, sans-serif'; g.fillText('Bead Board', 60, 110);
  g.font = '38px system-ui, sans-serif'; g.fillText(`Week of ${dateLabel(week, state.zone)}`, 60, 165);
  let y = 270;
  g.textBaseline = 'alphabetic';
  for (const it of items) {
    g.fillStyle = '#1d1d1b'; g.font = 'bold 40px system-ui, sans-serif'; g.fillText(it.row.name.slice(0, 28), 60, y);
    g.fillStyle = '#5d5850'; g.font = '32px system-ui, sans-serif'; g.fillText(it.headline.slice(0, 56), 60, y + 44);
    it.strip.forEach((d, i) => {
      g.beginPath(); g.arc(700 + i * 48, y - 12, 17, 0, Math.PI * 2);
      g.fillStyle = d.reached || (d.reached === null && d.amount > 0) ? accent : '#ffffff'; g.fill();
      g.lineWidth = 3; g.strokeStyle = accent; g.stroke();
    });
    y += 120;
  }
  g.fillStyle = '#1d1d1b'; g.font = 'bold 40px system-ui, sans-serif';
  const foot = [];
  if (fun('jar')) foot.push(`${full.beads} beads in the jar`);
  if (fun('weeks') && weeks) foot.push(`${weeks.total} weeks on track`);
  g.fillText(foot.join(' · ') || 'Small steps add up.', 60, 1270);
  return c;
}

async function shareRecap(weeks, full) {
  const canvas = drawRecap(weeks, full);
  const blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
  const name = `bead-board-week-${ui.reviewWeek || weekStartOf(localDate(now(), state.zone))}.png`;
  const file = new File([blob], name, { type: 'image/png' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] }) && !window.__bbNoShare) {
      await navigator.share({ files: [file], title: 'My week on Bead Board' });
      return;
    }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name, hidden: true });
  document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
  ui.notice = 'Recap image saved.';
  render();
}

// ---------- celebrations ----------
function burst(container, count = 14) {
  if (!fun('celebrate') || matchMedia('(prefers-reduced-motion: reduce)').matches || !container) return;
  const colors = ['var(--bead-color)', '#e0a100', '#d4622a', '#127a88', '#6a46b8', '#2f6e2d'];
  const b = h('span', { class: 'burst', 'aria-hidden': 'true' });
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2, r = 50 + (i % 3) * 25;
    b.append(h('i', { style: `--c:${colors[i % colors.length]};--dx:${Math.round(Math.cos(a) * r)}px;--dy:${Math.round(Math.sin(a) * r)}px` }));
  }
  container.append(b);
  setTimeout(() => b.remove(), 1500);
}

function bigCelebration(text) {
  if (!fun('celebrate')) return;
  $('celebrate-text').textContent = text;
  $('celebrate').hidden = false;
  burst($('celebrate').querySelector('.celebrate-box'), 28);
  clearTimeout(bigCelebration.t);
  bigCelebration.t = setTimeout(() => { $('celebrate').hidden = true; }, 2800);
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
      h('p', { class: 'row-name' }, h('span', { text: it.row.name }), it.archived ? h('span', { class: 'row-sched', text: 'Archived' }) : it.paused ? h('span', { class: 'row-sched', text: 'Paused' }) : null),
      h('p', { class: 'review-head', text: it.headline }),
      h('div', { class: 'strip' }, it.strip.map((c, i) => h('span', {
        class: 'day' + (c.reached || (c.reached === null && c.amount > 0) ? ' hit' : '') + (c.future || c.before || c.paused ? ' off' : ''), 'data-paused': c.paused ? 'true' : null,
        'data-date': c.date, 'data-amount': String(c.amount), title: dateLabel(c.date, state.zone) + (c.paused ? ' (paused)' : ''),
      }, h('b', { text: letters[i] }), c.future || c.before || c.paused ? '–' : c.reached ? '✓' : String(c.amount))))));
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
    row.category === 'Workouts' ? (() => {
      const n = setsToday(state.events, row.id, localDate(now(), state.zone));
      return n ? h('p', { class: 'row-sets', 'data-sets': String(n), text: `${n} ${n === 1 ? 'set' : 'sets'} today` }) : null;
    })() : null,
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
    const before = { ready: states.filter(s => s.ready).length, reached: st.reached, rewards,
      best: bestDay(row, state.events, result.event.boardDate, now()) };
    const gap = daysSinceLastLog([...state.events, result.event], result.event.boardDate, state.zone, result.event.id);
    const notes = [];
    if (isWelcomeBack(gap)) {
      notes.push(`Welcome back! Your first log in ${gap} days.` + (fun('welcome') ? ' A bonus bead went into your jar.' : '') + ` ${row.name}: ${progressText(result.total, st.rule)}.`);
    }
    announce(`Logged ${amount}. ${row.name}: ${progressText(result.total, st.rule)}.`);
    // Load and work out the rewards first, then draw once, so a quick next tap is never
    // lost to a second redraw.
    state = await store.loadAll();
    await ensurePicks();
    derive();
    const after = stateOf(row.id);
    const goalNow = after && !before.reached && after.reached;
    const allDone = before.ready > 0 && states.filter(s => s.ready).length === 0;
    if (goalNow) notes.push(`Goal reached: ${row.name}!`);
    let newBest = false;
    if (fun('bests')) {
      const prev = before.best.previous;
      const nowBest = bestDay(after.row, state.events, result.event.boardDate, now());
      if (prev && prev.amount > 0 && before.best.today <= prev.amount && nowBest.today > prev.amount) {
        newBest = true;
        notes.push(`New personal best for ${row.name}: ${nowBest.today} ${unitWord(nowBest.unit, nowBest.today)} in a day!`);
      }
    }
    if (before.rewards && rewards) {
      const newBadges = rewards.badges.filter(b => b.earned && !before.rewards.badges.find(x => x.key === b.key && x.earned));
      const newStyles = rewards.styles.filter(s => s.unlocked && !before.rewards.styles.find(x => x.key === s.key && x.unlocked));
      if (fun('three') && rewards.three.complete && !before.rewards.three.complete) notes.push('Today’s three are done! A bonus bead went into your jar.');
      if (fun('jar') && rewards.jars > before.rewards.jars) notes.push('Your bead jar is full! It moved to the shelf and a new jar started.');
      if (fun('styles')) for (const s of newStyles) notes.push(`New bead style unlocked: ${s.name}. Pick it in Review.`);
      if (fun('badges')) for (const b of newBadges) notes.push(`New badge: ${b.name}!`);
    }
    ui.notice = notes.join(' ');
    if (fun('celebrate')) {
      // The newest bead bounces once; the bounce starts with this single redraw.
      const filledAfter = Math.ceil(result.total / st.rule.perBead) - 1;
      ui.pop = { rowId: row.id, index: Math.max(0, filledAfter) };
      setTimeout(() => { ui.pop = null; document.querySelectorAll('.bead.pop').forEach(b => b.classList.remove('pop')); }, 380);
    }
    render();
    feedback(allDone ? 'all' : goalNow ? 'goal' : 'drop');
    if (allDone) bigCelebration('Everything ready is done for now!');
    else if (goalNow || newBest) burst(document.querySelector(`[data-row="${row.id}"]`) || $('notice'));
    if (row.category === 'Workouts') startRest();
    return;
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
/** Short sounds made in code: a bead drop, a goal chime, and a bigger all-done chime. */
function tone(freqs, step = 0.09, len = 0.16, type = 'triangle') {
  audio = audio || new (window.AudioContext || window.webkitAudioContext)();
  if (audio.state === 'suspended') audio.resume();
  freqs.forEach((f, i) => {
    const t0 = audio.currentTime + i * step;
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = type;
    o.frequency.setValueAtTime(Array.isArray(f) ? f[0] : f, t0);
    if (Array.isArray(f)) o.frequency.exponentialRampToValueAtTime(f[1], t0 + len * 0.8);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
    o.connect(g).connect(audio.destination);
    o.start(t0); o.stop(t0 + len + 0.02);
  });
}
function feedback(kind = 'drop') {
  const s = state.kv.settings || {};
  if (s.sound) {
    try {
      if (kind === 'all') tone([523, 659, 784, 1047, 1319], 0.08, 0.22);
      else if (kind === 'goal') tone([659, 784, 1047], 0.09, 0.2);
      else tone([[1400, 700]], 0, 0.12, 'sine');
    } catch { /* no sound available: stay quiet */ }
  }
  if (s.buzz) {
    try { if (typeof navigator.vibrate === 'function') navigator.vibrate(kind === 'drop' ? 25 : [30, 40, 30]); } catch { /* not allowed: stay quiet */ }
  }
}
const canBuzz = () => typeof navigator.vibrate === 'function';

// ---------- settings, export and restore ----------
function openSettings() {
  const s = state.kv.settings || {};
  $('set-sound').checked = !!s.sound;
  $('set-buzz').checked = !!s.buzz;
  $('buzz-note').hidden = canBuzz();
  $('set-theme').value = s.theme === 'light' || s.theme === 'dark' ? s.theme : 'auto';
  $('set-look').value = ['wood', 'slate', 'pastel'].includes(s.look) ? s.look : 'plain';
  $('set-rest').checked = !!(s.rest && s.rest.on);
  $('set-rest-sec').value = String((s.rest && s.rest.seconds) || 60);
  $('fun-toggles').replaceChildren(...Object.entries(FUN_FEATURES).map(([key, label]) => {
    const box = h('input', { type: 'checkbox', id: 'fun-' + key, checked: funOn(s, key) });
    box.addEventListener('change', () => saveFun(key, box.checked));
    return h('label', { class: 'check' }, box, ' ' + label);
  }));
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

const copyWhy = { 'before-restore': 'before a restore', 'before-put-back': 'before a put-back' };
const describeBoard = s => `${s.rows} ${s.rows === 1 ? 'row' : 'rows'}, ${s.logs} ${s.logs === 1 ? 'log' : 'logs'}${s.lastLog ? `, last log ${instantLabel(Date.parse(s.lastLog), state.zone)}` : ''}`;

/** Saved boards (safety copies), each with a guarded put-back (review G1/G2). */
async function renderPutBack() {
  // Read only here, when Settings needs them (review H3).
  try { ui.safety = await store.loadSafety(); } catch { ui.safety = []; }
  const stack = ui.safety;
  $('put-back').hidden = !stack.length;
  if (!stack.length) { $('put-back-list').replaceChildren(); return; }
  $('put-back-text').textContent = `Saved boards (kept automatically, newest first, up to ${SAFETY_COPIES}). Putting one back swaps it with your current board, which is saved first.`;
  $('put-back-list').replaceChildren(...stack.map(c => h('div', { class: 'import-box', 'data-copy': c.id },
    h('p', { class: 'small', text: `Saved ${instantLabel(Date.parse(c.savedAt), state.zone)} (${copyWhy[c.reason] || 'safety copy'}): ${describeBoard(c.summary)}.` }),
    h('button', { class: 'btn btn-light', type: 'button', 'data-put-back': c.id, text: 'Put back this board', onclick: () => putBack(c) }))));
}

async function saveSettings() {
  const settings = { ...(state.kv.settings || {}), sound: $('set-sound').checked, buzz: $('set-buzz').checked };
  if ((await guarded(null, () => store.setKv('settings', settings).then(() => true))) === undefined) return;
  await reload();
  if (settings.sound || settings.buzz) feedback();
}

async function saveFun(key, on) {
  const s = settingsOf();
  // Turning a bonus off stops new ones from that day; beads already earned stay (review H4).
  const funOff = { ...(s.funOff || {}) };
  if (on) delete funOff[key]; else funOff[key] = localDate(now(), state.zone);
  const settings = { ...s, fun: { ...(s.fun || {}), [key]: on }, funOff };
  if ((await guarded(null, () => store.setKv('settings', settings).then(() => true))) === undefined) return;
  await reload();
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
    h('p', { class: 'small', text: `Restoring replaces this board (${state.rows.length} rows, ${curLogs} logs). This board is kept first as a safety copy, so you can put it back afterwards.` + ((ui.safety || []).length >= SAFETY_COPIES ? ` Your oldest saved board (${instantLabel(Date.parse(ui.safety[SAFETY_COPIES - 1].savedAt), state.zone)}) will be dropped to make room.` : '') }),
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
  await renderPutBack();
  ui.notice = `Board restored from backup: ${counts.rows} rows and ${res.summary.logs} logs.`;
  render();
}

async function putBack(copy) {
  const curLogs = state.events.filter(e => e.type === 'log');
  const cur = boardSummary(state.rows, state.events);
  // Logs on the current board that the saved board doesn't have.
  const savedIds = new Set((copy.data.events || []).map(e => e.id));
  const newer = curLogs.filter(e => !savedIds.has(e.id)).length;
  const text = `Replace your current board (${describeBoard(cur)}) with the board saved ${instantLabel(Date.parse(copy.savedAt), state.zone)} (${describeBoard(copy.summary)})?`
    + (newer ? `\n\nYour current board has ${newer} ${newer === 1 ? 'log' : 'logs'} that the saved board doesn’t.` : '')
    + '\n\nYour current board is saved first as a safety copy, so you can switch back.';
  if (!confirm(text)) return;
  let counts;
  try { counts = await store.putBack(copy.id); }
  catch { $('import-result').replaceChildren(h('p', { class: 'error', text: 'Nothing was changed. Try again.' })); await reload().catch(() => {}); return; }
  ui.moreFor = null; ui.exactFor = null; ui.rowMsg = {};
  await reload();
  $('import-result').replaceChildren(h('p', { class: 'note', 'data-import': 'put-back', text: `Put back the board from ${instantLabel(Date.parse(copy.savedAt), state.zone)} (${counts.rows} rows). Your previous board is saved above.` }));
  await renderPutBack();
  ui.notice = 'The saved board is back. Your previous board was kept as a safety copy.';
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
          h('small', { class: 'muted', text: instantLabel(e.atMs ?? Date.parse(e.at), zone) + (isUndone ? ' · undone' : '') }),
          isUndone ? null : h('button', { class: 'link-btn note-btn', type: 'button', 'data-action': 'note', 'aria-label': e.note ? 'Edit note' : 'Add note', text: e.note ? '✎ Edit note' : '✎ Note', onclick: () => openNote(e.id) }),
          e.note ? h('span', { class: 'note-text', 'data-note': '', text: e.note }) : null));
      }
    }
  }
  historyRow = row;
  $('history-list').replaceChildren(...items);
  renderHistoryExtra(row);
  if (!$('history').open) $('history').showModal();
}

let historyRow = null;
let chartMode = 'week';
function renderHistoryExtra(row) {
  const box = $('history-extra');
  box.replaceChildren();
  const today = localDate(now(), state.zone);
  if (fun('bests')) {
    const b = bestDay(row, state.events, today, now());
    if (b.best) box.append(h('p', { class: 'history-period', id: 'best-day', text: `Best day: ${b.best.amount} ${unitWord(b.unit, b.best.amount)} (${dateLabel(b.best.date, state.zone)})` }));
  }
  if (!fun('charts')) return;
  const series = chartSeries(row, state.events, today, chartMode, 12);
  const max = Math.max(1, ...series.points.map(p => p.value));
  const W = 320, H = 150, bw = W / series.points.length;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H + 18}`);
  svg.setAttribute('class', 'chart');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${row.name} per ${chartMode}: ` + series.points.map(p => p.value).join(', '));
  const el = (tag, attrs, text) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; return e; };
  svg.append(el('line', { x1: 0, y1: H, x2: W, y2: H, stroke: 'var(--line)', 'stroke-width': 2 }));
  series.points.forEach((p, i) => {
    const bh = Math.round((p.value / max) * (H - 16));
    svg.append(el('rect', { x: i * bw + 3, y: H - bh, width: bw - 6, height: bh, rx: 3, fill: 'var(--bead-color)', 'data-value': String(p.value), 'data-start': p.start }));
    if (i % 3 === 2 || i === series.points.length - 1) {
      const lbl = chartMode === 'week' ? dateLabel(p.start, state.zone).replace(/^\w+, /, '') : new Date(p.start + 'T12:00:00Z').toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
      const last = i === series.points.length - 1;
      svg.append(el('text', { x: last ? W - 1 : i * bw + bw / 2, y: H + 14, 'text-anchor': last ? 'end' : 'middle', 'font-size': 10, fill: 'var(--muted)' }, lbl));
    }
  });
  const tab = (mode, text) => h('button', { class: 'btn btn-light', type: 'button', 'data-chart': mode, 'aria-pressed': String(chartMode === mode), text,
    onclick: () => { chartMode = mode; renderHistoryExtra(row); } });
  box.append(h('div', { class: 'chart-tabs' }, tab('week', 'By week'), tab('month', 'By month')),
    h('p', { class: 'muted small', id: 'chart-caption', text: `${series.unit === 'beads' ? 'Beads' : UNITS[series.unit] ? UNITS[series.unit].label[0].toUpperCase() + UNITS[series.unit].label.slice(1) : 'Total'} per ${chartMode}, last 12` }), svg);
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
  // M3.6 controls.
  $('open-routines').addEventListener('click', openRoutines);
  $('routines-close').addEventListener('click', () => $('routines').close());
  $('routine-new').addEventListener('click', () => editRoutine(null));
  $('routine-form').addEventListener('submit', saveRoutine);
  $('routine-cancel').addEventListener('click', () => $('routine-edit').close());
  $('routine-delete').addEventListener('click', deleteRoutine);
  $('note-form').addEventListener('submit', saveNote);
  $('note-cancel').addEventListener('click', () => $('note-dialog').close());
  $('undo-note').addEventListener('click', () => { if (state.kv.undo) openNote(state.kv.undo.eventId); });
  $('rest-skip').addEventListener('click', stopRest);
  const saveLook = async () => {
    const restOn = $('set-rest').checked;
    const settings = { ...settingsOf(), theme: $('set-theme').value, look: $('set-look').value,
      rest: { on: restOn, seconds: Number($('set-rest-sec').value) } };
    if ((await guarded(null, () => store.setKv('settings', settings).then(() => true))) === undefined) return;
    await reload();
  };
  for (const id of ['set-theme', 'set-look', 'set-rest', 'set-rest-sec']) $(id).addEventListener('change', saveLook);
  // Home Screen shortcuts: ?view=review opens the review; ?quick=1 shows the quick-log strip.
  const params = new URLSearchParams(location.search);
  if (params.get('view') === 'review') ui.view = 'review';
  await reload();
  if (params.get('quick') === '1') {
    const q = $('quick');
    if (!q.hidden) { q.classList.add('flash'); q.scrollIntoView({ block: 'start' }); setTimeout(() => q.classList.remove('flash'), 3000); }
  }
  window.__bb = { store, reload, state: () => state, states: () => states, rewards: () => rewards, ui, version: APP_VERSION };
  document.documentElement.dataset.ready = 'true';
  registerWorker();
}

main();

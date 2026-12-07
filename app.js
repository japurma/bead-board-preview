// Bead Board M2: board, Focus and editor UI. Storage is the source of truth; every change
// reloads and re-renders. Times and dates use the board time zone saved on this device.
import {
  UNITS, AMOUNT_UNITS, PERIODS, COUNTING, CATEGORIES, WORKOUT_GROUPS, MAX_BEADS, goalOf, presetLabel, effortFirst,
  explainRule, progressText, checkLogAmount, checkExtraAmount, takesExtra, groupRows, moveRow, unitWord, undoneIds, liveLogs, liveEntries, validateRule, validateRowMeta,
  rowState, focusList, normalizeRule, revisionAt, pendingRevision, MAX_PINS, weekReview, weekSummary, weekStartOf, boardOrder,
  daysSinceLastLog, WELCOME_BACK_DAYS, isWelcomeBack, isChecklist, checklistRule, MAX_ITEM_NAME, FOCUS_FILTERS, FOCUS_SORTS,
  TODOS_LABEL, MAX_TODO_TITLE, validateDue, dueInstant, dueLabel, doneTodos,
  TIMES_OF_DAY, MAX_GROUP, customGroup, splitByTime, rowMeta, EVENING_FIRST_FROM,
} from './model.js';
import { openStore, newId, undoStillValid, safetyStack, boardSummary, SAFETY_COPIES } from './store.js';
import { deviceZone, localDate, addDays, daysBetween, startOfDate, dateLabel, instantLabel, isDateKey, isClockTime, zonedTime, partsIn } from './calendar.js';
import { buildIcs, buildAllDayIcs, icsFileName } from './ics.js';
import { IS_PREVIEW, CACHE_PREFIX, CHANNEL, DB_NAME } from './channel.js';
import { APP_TITLE, W, gw, hw, CLASSIC } from './words.js';
import { buildSample } from './sample.js';
import { PACKS, LEVELS, DEFAULT_LEVEL, itemLine, onBoard, isOnBoard, whereOnBoard, hasSeparate, packSelection, routinesOffNote, buildChoices, bookName, packByKey, MAX_TICKED, suggestedDate, goesWith, packNudge, namedTitle, MAX_WHO, namedItem, anotherTitle, MAX_WHICH, nameKey, dueDayItemFor, isBillTask, ownRow, ownName, ownHint, plainAmount, MAX_OWN } from './packs.js';
import {
  readyTodos, comingUp, todoReady, showDate, whenText, repeatText, repeatLine, validateRepeat, taskMessage, readTaskLink, tonightTime,
  DEFAULT_SHOW_DAYS, SHOW_CHOICES, REPEAT_UNITS, REPEAT_MAX, MAX_REPEAT, everyText, repeatFrom, cleanTitle,
  farLabel, countsFromDone, MAX_NOTE as MAX_TASK_NOTE, MONTH_UNITS, validNth,
} from './todos.js';
import { ruleOf, slimLine, datesToday, headsUpDue, datesBySoonest, prepTask, prunePast, daysWords, nextOccurrence as dateNext, DATE_CHIPS, ruleWords, holidayCard, holidaysOn, HOLIDAYS, holidayDate } from './dates.js';
import { MAX_DATE_TITLE, MAX_DATES, freshWeekPlan } from './boardkeys.js';
/** Build M: the date's weekday-of-month ("second Sunday"), as stored on a task's repeat and in words. */
const nthOf = key => { const r = ruleOf(key); return { nth: { nth: r.nth, weekday: r.weekday }, words: ruleWords(r).replace(/ in \w+$/, '').replace(/^\w/, c => c.toLowerCase()) }; };
const ordinalDay = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
import { STARTERS, FIRST_STARTER } from './templates.js';
import { makeBackup, readBackup, backupFileName } from './backup.js';
import { newItemCounts } from './boardkeys.js';
import { setsToday, bestDay, chartSeries, routineProgress, MAX_NOTE } from './extras.js';
import {
  FUN_FEATURES, funOn, computeRewards, gemsBetween, weeksOnTrack, suggestThree, activeStyle, BEAD_STYLES, JAR_SIZE, stampFunOff, pictureProgress, pictureIndex, pictureWalk,
} from './rewards.js';
import { PICTURES, PICTURE_PALETTE, PICTURE_SIZE } from './pictures.js';
import { LIST_STARTERS, PRIVACY_LINE, newList, addItem, tickItem, editItem, removeItem, startOver, clearTicked, moveItem, openItems, tickedItems, leftCount, listsByUse, listText, canAddList, listFor, MAX_LISTS, MAX_LIST_ITEM, MAX_LIST_NAME } from './lists.js';
import { weekDays, weekBlocks, fitChips, addMark, removeMark, plannedToday } from './weekahead.js';
import { GOAL_TEMPLATES, templateByKey, suggestedAim, goalPlan, cantStart, goalProgress, barWords, weeksWords, goalTags, addStep, removeStep } from './goals.js';
import { goalActive, MAX_ACTIVE_GOALS, MAX_GOAL_TITLE, MAX_GOAL_STEPS } from './boardkeys.js';
// Money plan item 3: picture-sets.js keeps the pictures as data sets for later; the app reads pictures.js directly for now.
// Importing picture-sets.js and plus.js here made the e2e-look "big first" check fail about half the time (m4.18, 2026-12-04).
const pictureByKey = k => PICTURES.find(p => p.key === k) || null;
import { FIRST_PICTURE, SMALL_PICTURES } from './first-picture.js';
import { PACES, planTakes, planDecision, planStatus, newPlan, defaultStep, validatePlan, PLAN_NEED, PLAN_OF } from './plan.js';
import { coveSvg, jarBack, jarFront, smallJar, celebrationArt } from './tide.js';

export const APP_VERSION = 'm4.38-2026-12-07.1';

const $ = id => document.getElementById(id);
let store;
let state = { rows: [], events: [], kv: {}, zone: 'UTC' };
let states = [];
const ui = {
  view: 'focus', pane: 'habits', exactFor: null, moreFor: null, rowMsg: {}, pop: null, archivedOpen: false, nextChange: Infinity,
  notice: '', reviewWeek: null, pendingImport: null,
  focus: { filter: 'ready', category: '', subgroup: '', period: '', sort: 'board' },
};

/** Puts the page's own fixed text (index.html) into the current wording. Run once at start, before any user text is drawn. */
function wordPage() {
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) { const v = gw(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; }
  for (const el of document.querySelectorAll('[aria-label], [placeholder], [title]')) for (const a of ['aria-label', 'placeholder', 'title']) if (el.hasAttribute(a)) el.setAttribute(a, gw(el.getAttribute(a)));
}

// Review m4.6 M1 sweep: append, prepend and replaceChildren never print a null or undefined as the
// words "null"/"undefined" anywhere in the app (h() already drops them; this covers every direct call).
for (const P of [Element.prototype, DocumentFragment.prototype]) {
  for (const m of ['append', 'prepend', 'replaceChildren']) {
    const orig = P[m];
    if (orig && !orig.__bbSafe) {
      const safe = function (...kids) { return orig.apply(this, kids.filter(c => c !== null && c !== undefined)); };
      safe.__bbSafe = true;
      P[m] = safe;
    }
  }
}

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

// m4.24: the painted spots and date icons (AI-made, Tidepool batch 2). Each keeps its old stand-in as the
// fallback: if a picture can't load, the blank spot, the emoji, the ★ or nothing shows, as before.
function artPic(name, px, fallback, cls) {
  const img = h('img', { class: 'art-pic' + (cls ? ' ' + cls : ''), src: `art/${name}.webp`, alt: '', width: String(px), height: String(px), 'aria-hidden': 'true', 'data-art': name });
  img.addEventListener('error', () => {
    if (fallback && fallback.startsWith('art/')) { if (img.dataset.fell) return; img.dataset.fell = '1'; img.src = fallback; }
    else img.replaceWith(h('span', { class: 'art-fallback' + (cls ? ' ' + cls : ''), 'aria-hidden': 'true', text: fallback || '' }));
  });
  return img;
}
const DATE_ICONS = { birthday: 'icon-birthday', anniversary: 'icon-anniversary', countdown: 'icon-trip', other: 'icon-event' };
const HOLIDAY_ICONS = ['newyear', 'valentines', 'mothers', 'fathers', 'july4', 'halloween', 'thanksgiving', 'christmas'];
const dateIcon = d => (d && d.kind === 'holiday' && HOLIDAY_ICONS.includes(d.holiday) ? `icon-${d.holiday}` : DATE_ICONS[d && d.kind] || 'icon-event');
const PACK_ART = { health: 'spot-healthbasics', sleep: 'spot-sleep', movement: 'spot-moving', stronger: 'spot-strength', skincare: 'spot-skincare', eat: 'spot-eat',
  mind: 'spot-calm', people: 'spot-people', household: 'spot-household', phone: 'spot-lessphone', plan: 'spot-planweek', bills: 'spot-bills', appointments: 'spot-checkups',
  'home-house': 'spot-house', 'home-apartment': 'spot-apartment', weekly: 'spot-weekly', seasonal: 'spot-seasonal', car: 'spot-car', pets: 'spot-pets', kids: 'spot-kids',
  paperwork: 'spot-paperwork', dates: 'spot-dates', filters: 'spot-filters',
  // m4.28: the new packs reuse the closest AI-made spot (no new art): the pill bottle, the coin jar, the book, the cup, the leaf.
  medication: 'spot-healthbasics', money: 'spot-bills', study: 'spot-paperwork', cutback: 'spot-calm', yard: 'spot-seasonal',
  // m4.31: Errands and returns reuses the to-do spot (AI-made; no new art).
  errands: 'spot-todos' };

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
  // m4.17: one-time Dates that passed over 30 days ago, and past days' pencil marks, are cleared as the board loads.
  if (!CLASSIC) {
    const today = localDate(now(), state.zone);
    try {
      if (Array.isArray(state.kv.dates) && prunePast(state.kv.dates, today).length !== state.kv.dates.length) { await store.saveBoardKey('dates', prunePast(state.kv.dates, today)); state.kv.dates = prunePast(state.kv.dates, today); }
      if (Array.isArray(state.kv.weekPlan) && freshWeekPlan(state.kv.weekPlan, today).length !== state.kv.weekPlan.length) { await store.saveBoardKey('weekPlan', freshWeekPlan(state.kv.weekPlan, today)); state.kv.weekPlan = freshWeekPlan(state.kv.weekPlan, today); }
    } catch { /* tidy again next time */ }
  }
  // Build-up plans: at the first look in a new day (or week), each plan decides once whether its
  // goal steps up or holds. The store makes the decision in one write; here it is only shown.
  if (state.rows.some(r => r.plan && planDecision(r, state.events, now(), state.zone).action !== 'none')) {
    try {
      const steps = await store.advancePlans();
      // The board in memory then knows the day is decided (a hold too), so it is not asked again.
      state = await store.loadAll();
      if (steps.length) {
        ui.notice = steps.map(s => (s.reached ? `${s.name}: you reached your target of ${s.to}.` : `${s.name}: today’s goal is ${s.to}, up from ${s.from}. Go at your own pace.`)).join(' ');
        // The first target ever reached earns a badge, said here because no log brings it.
        const firstTarget = steps.some(s => s.reached) && fun('badges') && state.rows.reduce((n, r) => n + ((r.plan && r.plan.reachedCount) || 0), 0) === steps.filter(s => s.reached).length;
        if (firstTarget) ui.notice += ' New badge: Target reached!';
        announce(ui.notice);
        ui.planCheer = steps.find(s => s.reached) || null;
      }
    } catch { /* decided at the next look */ }
  }
  // A bonus switched off before switch-off dates were kept gets today's date once (review J1).
  const today = localDate(now(), state.zone);
  if (stampFunOff(state.kv.settings, today)) {
    try { state.kv.settings = await store.stampFunOff(today); } catch { /* tried again next time */ }
  }
  await ensurePicks();
  pruneAlerts();
  prepareHello();
  render();
  preloadMoments();
  // The first lantern comes when a week ends, not with a log, so it is shown at the next look.
  const lantern = rewards && rewards.badges.find(b => b.key === 'week-1');
  if (lantern && lantern.earned && rewards.metrics.weeksOnTrack === 1 && !(state.kv.moments || {})['week-1']) await milestone(['week-1']);
  // A moment that could not show in an earlier visit shows now, one per visit.
  else if (!CLASSIC && loud() && !ui.momentShown && Array.isArray(state.kv.momentsDue) && state.kv.momentsDue.length) await milestone([]);
  // Deep demo fix 6: a break with a return date ends by itself on that day.
  await breakDue();
  // m4.21: a goal just reached gets its one celebration.
  await goalCheer();
}

const settingsOf = () => state.kv.settings || {};
const fun = key => funOn(settingsOf(), key);
let rewards = null;

/** Today's three: chosen once per board date from Ready now, then kept (kv 'picks'). */
async function ensurePicks() {
  if (!fun('three') || !state.rows.length) return;
  const today = localDate(now(), state.zone);
  const picks = state.kv.picks || {};
  if (picks[today] && CLASSIC) return;
  const t = now();
  const undone = undoneIds(state.events);
  if (picks[today]) {
    // Codex demo 3 (m4.11): a pick that was paused or archived after it was chosen is swapped for another
    // habit that can be logged; one already logged today stays. During a whole-board break nothing is required.
    const cur = picks[today];
    const loggedToday = id => state.events.some(e => e.rowId === id && e.boardDate === today && (e.type === 'log' || e.type === 'extra') && !undone.has(e.id));
    const can = id => { const r = rowById(id); return !!r && !r.archived && !r.paused && !r.todo; };
    const keep = cur.filter(id => loggedToday(id) || can(id));
    const fresh = suggestThree(state.rows.map(r => rowState(r, state.events, t, state.zone, undone)), 12).filter(id => !keep.includes(id));
    const next = [...keep, ...fresh].slice(0, 3);
    if (keep.length === cur.length && (next.length === cur.length || keep.some(loggedToday))) return;   // nothing to swap (a started day keeps its picks)
    if (JSON.stringify(next) === JSON.stringify(cur)) return;
    try { state.kv.picks = await store.replacePicks(today, cur, next); } catch { /* not essential */ }
    return;
  }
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
  // A checklist is described by its own list, so History keeps each earlier list readable.
  const amount = r.items ? `checklist (${r.items.map(i => i.name).join(', ')})`
    : r.counting === 'distinct-day' ? `${goal} separate ${unitWord('days', goal)}` : `${goal} ${unitWord(r.unit, goal)}`;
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
  // Weeks on track are part of the rewards everywhere, so a badge for a good week is announced when it is earned.
  const day = localDate(t, state.zone);
  rewards = computeRewards(state, day, state.zone, fun('weeks') || fun('badges') || fun('recap') ? weeksNow(day) : null);
}

// Worked out once for each loaded board and day, not on every redraw.
let weeksMemo = null;
function weeksNow(day) {
  if (!weeksMemo || weeksMemo.state !== state || weeksMemo.day !== day) weeksMemo = { state, day, weeks: weeksOnTrack(state.rows, state.events, day, state.zone) };
  return weeksMemo.weeks;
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
  // In the compact look Add is a small secondary button, and Review has none: the log buttons are the loud ones.
  $('add-row').hidden = showSetup || (isCozy() && ui.view === 'review');
  $('add-row').textContent = isCozy() ? '+ Add' : hw('Add row');
  $('add-row').setAttribute('aria-label', hw('Add row'));
  $('add-row').classList.toggle('btn-light', isCozy());
  $('tabs').hidden = showSetup;
  if (showSetup && !$('setup-form').childElementCount) renderSetup();
  for (const v of ['focus', 'board', 'review']) $('tab-' + v).setAttribute('aria-pressed', String(ui.view === v));
  renderNav(showSetup);
  requestAnimationFrame(stackTightCards);
  if (ui.planCheer) { const c = ui.planCheer; ui.planCheer = null; bigCelebration(`${c.name}: target reached!`); }
  renderHead(showSetup);
  // The preview copy says what it is until it has a board; after that the footer mark and Settings do.
  $('preview-box').hidden = !IS_PREVIEW || hasRows;
  $('focus').hidden = showSetup || ui.view !== 'focus';
  $('board-view').hidden = showSetup || ui.view !== 'board';
  $('review').hidden = showSetup || ui.view !== 'review';
  $('notice').hidden = !ui.notice;
  $('notice').textContent = ui.notice;
  noticeToast();
  renderPackNudge(showSetup);
  renderHomeBox(showSetup);
  if (!$('focus').hidden) renderFocus();
  else for (const id of ['focus-list', 'todo-list', 'coming-list', 'done-box']) $(id).replaceChildren(); // nothing stale (or doubled) while another tab shows
  if (!$('board-view').hidden) { renderBoard(); renderArchived(); } else { $('board').replaceChildren(); $('archived-list').replaceChildren(); }
  if (!$('review').hidden) { renderReview(); renderRewards(); } else { $('review-list').replaceChildren(); $('rewards').replaceChildren(); }
  renderUndo();
  renderZone();
  // When the next day, reset or waiting row comes due, refresh by itself.
  const tomorrow = startOfDate(addDays(localDate(t, state.zone), 1), state.zone);
  ui.nextChange = Math.min(tomorrow, ...states.flatMap(s => [s.waitUntil, s.nextReset, s.pending && s.pending.effectiveFrom]
    .filter(x => typeof x === 'number' && isFinite(x) && x > t)));
}

// The first screen in the compact look: what do you want help with? Each choice opens a
// starter pack (nothing is added until Add is tapped there), a plain to-do list, or the
// one-row form.
const OLD_FIRST_CHOICES = [
  { key: 'stronger', title: 'Get stronger', sub: 'Push-ups, squats and friends', art: 'strength' },
  { key: 'movement', title: 'Move more', sub: 'Walking, stretching, steps', art: 'moving' },
  { key: 'skincare', title: 'Skincare routine', sub: 'Morning and evening checklists', art: 'skincare' },
  { key: 'household', title: 'Home jobs', sub: 'Laundry, cleaning, the weekly round', art: 'household' },
  { key: 'appointments', title: 'Appointments', sub: 'Haircut, oil change and other visits', art: 'appointments' },
  { key: 'todos', title: 'Just a to-do list', sub: 'Quick things to remember', art: 'todos' },
];
// Starter packs (m4.13, build D): the first screen leads with what people most often forget, then
// the daily basics. "Home upkeep" asks house or apartment first. Pictures are the AI-made spot art.
const CHOICE = {
  bills: { key: 'bills', title: 'Bills and money', sub: 'Rent, cards, utilities, taxes', art: 'bills', side: 'task' },
  appointments: { key: 'appointments', title: 'Appointments and checkups', sub: 'Dentist, checkups, haircut', art: 'checkups', side: 'task' },
  home: { key: 'home', title: 'Home upkeep', sub: 'Filters, alarms, the yearly jobs', art: 'home', side: 'task' },
  filters: { key: 'filters', title: 'Appliances', sub: 'Filters and cleaning cycles', art: 'filters', side: 'task' },
  health: { key: 'health', title: 'Daily basics', sub: 'Water, vitamins, brushing', art: 'healthbasics', side: 'habit' },
  movement: { key: 'movement', title: 'Move more', sub: 'Walking, stretching, yoga', art: 'moving', side: 'habit' },
  stronger: { key: 'stronger', title: 'Get stronger', sub: 'Push-ups, squats and friends', art: 'strength', side: 'habit' },
  skincare: { key: 'skincare', title: 'Skincare', sub: 'Morning and evening checklists', art: 'skincare', side: 'habit' },
  household: { key: 'household', title: 'Tidy home', sub: 'A little cleaning each day', art: 'household', side: 'habit' },
  mind: { key: 'mind', title: 'Mind and calm', sub: 'Reading, quiet minutes', art: 'calm', side: 'habit' },
  todos: { key: 'todos', title: 'Just a to-do list', sub: 'Quick things to remember', art: 'todos', side: 'task' },
};
const FIRST_CHOICES = CLASSIC ? OLD_FIRST_CHOICES : ['bills', 'appointments', 'home', 'health', 'movement', 'todos'].map(k => CHOICE[k]);
/** The picture choices offered when adding on one side: habits, or tasks. */
const SIDE_CHOICES = {
  habit: ['health', 'movement', 'stronger', 'skincare', 'household', 'mind'].map(k => CHOICE[k]),
  task: ['bills', 'appointments', 'home', 'filters'].map(k => CHOICE[k]),
};

function showOwnRow(show) {
  $('setup-own').hidden = !show;
  $('setup-choices').hidden = show;
  $('setup-title').textContent = show ? hw('Your first row') : 'What do you want help with?';
  $('setup-lead').textContent = show ? hw('Start with one row. You can change it now or later, and add more any time.') : 'Pick one to start. You can add more, change anything or remove it later.';
  if (show) $('setup-own').querySelector('input')?.focus();
}

async function chooseFirst(c) {
  if (c.key === 'todos') {
    // A board with only to-dos: the first screen is done, and the to-do box is ready to type in.
    if ((await guarded(null, () => store.setKv('setupDone', true).then(() => true))) === undefined) return;
    ui.view = 'focus'; ui.pane = 'tasks'; saveTab();
    await reload();
    $('todo-title')?.focus();
    return;
  }
  // Home upkeep: house or apartment first (the two packs, side by side).
  if (c.key === 'home') { openPacks({ group: 'home' }); return; }
  openPacks();
  choosePack(packByKey(c.key));
}

function renderSetup() {
  const starter = STARTERS.find(s => s.key === FIRST_STARTER);
  // m4.25 (pack sweep F33): the first-run Push-ups starts at 10 a day (2 beads of 5), like Get stronger's Just starting.
  // m4.31 (Codex fresh eyes 5, PM): "Start with one habit of my own" is the same blank form as + Add › A habit
  // of my own (a name, once a day); sets and reps come only when Workouts is chosen. The older wording keeps Push-ups.
  const form = rowForm(CLASSIC ? { name: starter.name, category: starter.category, subgroup: starter.subgroup, rule: starter.rule }
    : { name: '', category: 'Habits', subgroup: null, rule: { beads: 1, perBead: 1, unit: 'times', period: 'day', counting: 'any' } }, 'setup');
  const err = h('p', { class: 'error', role: 'alert', id: 'setup-error' });
  const start = h('button', { class: 'btn btn-big', type: 'submit', id: 'setup-start', text: hw('Start with this row') });
  const other = h('button', { class: 'link-btn', type: 'button', id: 'setup-other', text: 'Choose a different starter', onclick: () => openPicker() });
  const f = h('form', { novalidate: true, onsubmit: async e => {
    e.preventDefault();
    const data = readForm(f);
    const problems = [...validateRowMeta(rowMeta(data)), ...groupClash(data), ...validateRule(data.rule)];
    if (problems.length) { err.textContent = problems.join(' '); return; }
    try { await store.addRow(data); } catch { err.textContent = 'Not saved. Try again.'; return; }
    announce(`${data.name} added. ${explainRule(data.rule)}`);
    await reload();
  } }, form, err, h('div', { class: 'dialog-actions' }, other, start),
    h('p', { class: 'muted small' }, 'Or start with a ready-made set: ',
      h('button', { class: 'link-btn', type: 'button', id: 'setup-packs', text: 'Browse starter packs', onclick: () => openPacks() })));
  const choices = h('div', { id: 'setup-choices', class: 'choices' },
    h('img', { class: 'choices-hero', src: 'art/empty-board.webp', alt: '', width: '360', height: '270' }),
    h('div', { class: 'choice-grid' }, FIRST_CHOICES.map(c => h('button', { class: 'choice', type: 'button', 'data-choice': c.key, onclick: () => chooseFirst(c) },
      h('img', { src: `art/spot-${c.art}.webp`, alt: '', width: '112', height: '112', onerror: blankSpot }),
      h('strong', { text: c.title }), h('small', { text: c.sub })))),
    h('div', { class: 'choice-more' },
      h('button', { class: 'btn btn-light', type: 'button', id: 'setup-all', text: 'See all starter packs', onclick: () => openPacks() }),
      h('button', { class: 'btn btn-light', type: 'button', id: 'setup-blank', text: hw('Start with one row of my own'), onclick: () => showOwnRow(true) })));
  const back = h('button', { class: 'link-btn', type: 'button', id: 'setup-back', text: '‹ Back to the choices', onclick: () => showOwnRow(false) });
  $('setup-form').append(choices, h('div', { id: 'setup-own' }, isCozy() ? back : null, f));
  // The other looks keep the one-row form as the first screen.
  if (isCozy()) showOwnRow(false); else choices.hidden = true;
}

/**
 * John (2026-12-03): Habits is ONE list in collapsible sections, grouped by when habits are due.
 * Today (open): daily habits, weekly ones not yet met and not logged today, monthly and quarterly ones in
 * their last week, and pinned ones; split by time of day when that is used. This week, This month,
 * This quarter: the rest, folded. Done today (folded, with the extra button) and Paused (folded, last).
 * Each section remembers whether it is open (kv.collapsed "sec:<key>": true = open, false = closed).
 */
const HABIT_SECTIONS = [['today', 'Today', true], ['week', 'This week', false], ['month', 'This month', false], ['quarter', 'This quarter', false], ['done', 'Done today', false], ['paused', 'Paused', false]];
function habitSection(s) {
  if (s.status === 'paused' || s.row.paused) return 'paused';
  const p = s.rule.period;
  if (s.reached) return s.countedToday || p === 'day' || p === 'once' ? 'done' : p;
  if (s.row.pinned || p === 'day' || p === 'once') return 'today';
  if (p === 'week') return s.countedToday || s.status === 'waiting' ? 'week' : 'today';
  return notTodayYet(s) ? p : 'today';
}
const sectionOpen = (key, def) => { const v = (state.kv.collapsed || {})['sec:' + key]; return v === undefined ? def : !!v; };
async function toggleSection(key, def) {
  const collapsed = { ...(state.kv.collapsed || {}), ['sec:' + key]: !sectionOpen(key, def) };
  state.kv.collapsed = collapsed;
  render();
  try { await store.setKv('collapsed', collapsed); } catch { /* kept for this visit */ }
}
function renderHabitSections() {
  const box = $('focus-list');
  box.replaceChildren();
  box.classList.remove('line-list');
  $('done-today').replaceChildren();
  $('reset-caption').hidden = true;
  const habits = states.filter(s => !s.row.archived && !s.row.todo);
  const lingering = ui.justDone && performance.now() < ui.justDone.until ? stateOf(ui.justDone.rowId) : null;
  // While a routine runs, its current step is shown once, in the routine card, not again in the list.
  let skip = null;
  if (ui.routineRun) {
    const r = (state.kv.routines || []).find(x => x.id === ui.routineRun.id);
    const cur = r ? routineProgress(r, states, ui.routineRun.skipped).current : null;
    skip = cur ? cur.id : null;
  }
  const order = new Map(boardOrder(state.rows).map((r, i) => [r.id, i]));
  const byOrder = (a, b) => (b.row.pinned ? 1 : 0) - (a.row.pinned ? 1 : 0) || order.get(a.row.id) - order.get(b.row.id);
  const groups = Object.fromEntries(HABIT_SECTIONS.map(([k]) => [k, []]));
  for (const s of habits) {
    if (s.row.id === skip) continue;
    // A habit that has just reached its goal stays where it was for a few seconds, saying so.
    const k = lingering && s.row.id === lingering.row.id ? 'today' : habitSection(s);
    groups[k].push(s);
  }
  for (const k of Object.keys(groups)) groups[k].sort(byOrder);
  box.dataset.count = String(groups.today.length);
  box.append(...datesOnHabits());
  if (!habits.length) { box.append(h('p', { class: 'muted empty', text: 'No habits yet. Tap “+ Add” for a ready-made habit pack, or add one of your own.' })); return; }
  // Deep demo fix 3: a long Today uses the short rows (above 8 habits); the folded sections always do.
  const set = settingsOf().compactToday;
  const short = set === true || set === false ? set : groups.today.length > SHORT_FROM;
  for (const [key, title, def] of HABIT_SECTIONS) {
    const list = groups[key];
    if (!list.length && key !== 'today') continue;
    const open = sectionOpen(key, def);
    // m4.33 (first-week demo 4): a habit that hasn't started yet ("Starts Mon") isn't counted as left.
    const left = list.filter(s => !s.reached && !(!CLASSIC && s.status === 'not-started')).length;
    const count = key === 'done' || key === 'paused' ? String(list.length) : left ? `${left} left` : list.length ? 'all done' : '';
    const id = 'sec-' + key;
    const head = h('button', { class: 'sec-toggle group-toggle', type: 'button', 'data-section': key, 'aria-expanded': String(open), 'aria-controls': id, onclick: () => toggleSection(key, def) },
      h('span', { class: 'sec-name', text: title }), h('span', { class: 'sec-count', text: count }), h('span', { class: 'sec-chev', 'aria-hidden': 'true', text: open ? '▾' : '▸' }));
    const body = h('div', { class: 'sec-body' + (key !== 'today' || short ? ' line-list' : ''), id, hidden: !open });
    if (open) {
      if (key === 'today') {
        if (!list.length) {
          const doneSome = groups.done.length > 0;
          body.append(doneSome && isCozy() ? h('div', { class: 'alldone', id: 'alldone' }, (isTide() ? tideArt('empty-alldone.webp', 'art/empty-alldone.webp', { alt: '', width: '360', height: '270' }) : h('img', { src: 'art/empty-alldone.webp', alt: '', width: '360', height: '270' })), h('p', { class: 'empty', text: 'Everything for today is done.' }))
            : h('p', { class: 'muted empty', text: 'Nothing due today.' }));
        } else {
          const make = s => (short ? rowLine(s, null) : rowCard(s, null));
          if (list.some(s => s.row.when)) renderByTime(body, list, make);
          else for (const s of list) body.append(make(s));
        }
      } else if (key === 'done') for (const s of list) body.append(rowCard(s, null));
      else for (const s of list) body.append(rowLine(s, null));
    }
    box.append(h('section', { class: 'habit-sec', 'data-sec': key, 'data-count': String(list.length) }, head, body));
  }
}

/**
 * Codex demo 3 (m4.11): a picture finished in the middle of a routine or a checklist waits. A small line
 * offers it ("Picture finished · View"), and it opens by itself once the routine and the checklist are done.
 */
function renderPictureQueued() {
  let el = $('picture-queued');
  const q = ui.pictureQueued;
  const st = q && stateOf(q.rowId);
  const busy = !!q && (!!ui.routineRun || !!(st && st.items && st.nextItem && !st.reached));
  if (q && !busy) {
    ui.pictureQueued = null;
    if (el) el.remove();
    if (loud()) setTimeout(() => { if (!document.querySelector('dialog[open]')) openPicture({ slot: q.slot, fresh: true }); }, 600);
    return;
  }
  if (!q) { if (el) el.remove(); return; }
  if (!el) { el = h('p', { class: 'picture-queued notice', id: 'picture-queued' }); $('focus-list').before(el); }
  el.replaceChildren(h('span', { text: 'Picture finished · ' }),
    h('button', { class: 'link-btn', type: 'button', id: 'picture-queued-view', text: 'View', onclick: () => { ui.pictureQueued = null; render(); openPicture({ slot: q.slot, fresh: true }); } }));
}

function renderFocus() {
  if (!CLASSIC) {
    renderTodos();
    renderRoutinePanel();
    renderThree();
    renderHabitSections();
    renderPictureQueued();
    return;
  }
  const o = ui.focus;
  $('f-filter').value = o.filter;
  $('f-category').value = o.category;
  $('f-subgroup-wrap').hidden = o.category !== 'Workouts';
  $('f-subgroup').value = o.subgroup;
  $('f-period').value = o.period;
  $('f-sort').value = o.sort;
  renderFilterBar();
  renderTodos();
  renderRoutinePanel();
  renderThree();
  let list = focusList(states, o);
  // Deep demo fix 3: a monthly or quarterly habit shows on Today only in its last week, when it is
  // pinned, or when it is due (a days-count goal that can't wait); otherwise it lives in All.
  const resting = CLASSIC ? [] : list.filter(s => notTodayYet(s));
  if (resting.length) list = list.filter(s => !resting.includes(s));
  // While a routine runs, its current step is shown once, in the routine card, not again in the list.
  if (!CLASSIC && ui.routineRun) {
    const r = (state.kv.routines || []).find(x => x.id === ui.routineRun.id);
    const cur = r ? routineProgress(r, states, ui.routineRun.skipped).current : null;
    const i = cur ? list.findIndex(s => s.row.id === cur.id) : -1;
    if (i >= 0) list.splice(i, 1);
  }
  // A row that has just reached its goal does not vanish from Ready now: it stays where it
  // was for a few seconds, saying so, and then moves to "Done today" at the bottom.
  const lingering = o.filter === 'ready' && ui.justDone && performance.now() < ui.justDone.until ? stateOf(ui.justDone.rowId) : null;
  if (lingering && !list.includes(lingering) && !lingering.row.archived && !lingering.row.todo) {
    const order = boardOrder(state.rows).map(r => r.id);
    const at = list.findIndex(s => order.indexOf(s.row.id) > order.indexOf(lingering.row.id));
    list.splice(at < 0 ? list.length : at, 0, lingering);
  }
  const box = $('focus-list');
  box.replaceChildren();
  box.dataset.count = String(list.length);
  const hasRows = state.rows.some(r => !r.archived && !r.todo);
  if (!list.length) {
    const msg = { ready: 'Nothing is ready right now.', unfinished: hw('Every row has reached its goal.'), today: 'Nothing logged today yet.', reached: 'No goals reached yet in this period.' }[o.filter];
    // A board with only to-dos gets no talk about rows.
    // In the compact look, "nothing left to do" gets its own small picture.
    if (isCozy() && hasRows && o.filter === 'ready' && states.some(s => !s.row.archived && !s.row.todo && s.reached)) {
      box.append(h('div', { class: 'alldone', id: 'alldone' }, (isTide() ? tideArt('empty-alldone.webp', 'art/empty-alldone.webp', { alt: '', width: '360', height: '270' }) : h('img', { src: 'art/empty-alldone.webp', alt: '', width: '360', height: '270' })), h('p', { class: 'empty', text: 'Everything ready is done for now.' })));
    } else if (hasRows || !state.rows.some(r => r.todo && !r.archived) || !CLASSIC) box.append(h('p', { class: 'muted empty', text: hasRows ? msg : CLASSIC ? hw('No active rows. Tap “Add row” to add one.') : 'No habits yet. Tap “+ Add” for a ready-made habit pack, or add one of your own.' }));
    if (o.filter === 'ready') {
      const next = states.filter(s => !s.row.archived && !s.row.todo && !s.reached && s.waitUntil).sort((a, b) => a.waitUntil - b.waitUntil)[0];
      if (next) box.append(h('p', { class: 'muted', id: 'focus-next', text: `Next up: ${next.row.name}, ${whenLabel(next.waitUntil)}.` }));
    }
  }
  // Deep demo fix 3: the short list on Today too; it switches on by itself above 8 habits.
  const short = todayShort();
  const make = s => (short ? rowLine(s, null) : rowCard(s, null));
  box.classList.toggle('line-list', short);
  renderTodaySwitch(short);
  if (!CLASSIC && list.some(s => s.row.when)) renderByTime(box, list, make);
  else for (const s of list) box.append(make(s));
  if (resting.length) {
    const words = resting.every(s => s.rule.period === 'month') ? 'monthly' : resting.every(s => s.rule.period === 'quarter') ? 'quarterly' : 'monthly and quarterly';
    box.append(h('p', { class: 'muted small', id: 'focus-resting', 'data-count': String(resting.length),
      text: `${resting.length} ${words} ${resting.length === 1 ? 'habit is' : 'habits are'} in All until ${resting.length === 1 ? 'its' : 'their'} last week.` }));
  }
  // Compact look: when each kind of row resets is said once here, not on every card.
  const words = { day: hw('Daily rows'), week: hw('Weekly rows'), month: hw('Monthly rows'), quarter: hw('Quarterly rows') };
  const resets = isCozy() ? Object.keys(words).map(p => {
    const s = list.find(x => x.rule.period === p && x.status === 'ready' && /^Resets /.test(x.note || ''));
    return s ? `${words[p]}: ${s.note.charAt(0).toLowerCase()}${s.note.slice(1)}` : null;
  }).filter(Boolean) : [];
  // The reset times sit with the filters, not on the main screen.
  $('reset-caption').hidden = !resets.length || !ui.filtersOpen;
  $('reset-caption').textContent = resets.join(' · ');
  renderDoneToday(lingering);
}

/** Deep demo fix 3: a monthly or quarterly habit that can wait in All for now. */
const LAST_WEEK_DAYS = 7;
function notTodayYet(s) {
  if (!s || s.row.todo || s.row.pinned || (s.rule.period !== 'month' && s.rule.period !== 'quarter')) return false;
  if (!s.period || !s.period.endDate || s.status !== 'ready') return false;
  const left = daysBetween(todayKey(), s.period.endDate);
  if (left <= LAST_WEEK_DAYS) return false;
  // A days-count goal that needs every day left is due now.
  if (s.rule.counting === 'distinct-day' && left <= s.left + LAST_WEEK_DAYS) return false;
  return true;
}
/** Short rows on Today: chosen with the switch, or by themselves above 8 habits. */
const SHORT_FROM = 8;
function todayShort() {
  if (CLASSIC) return false;
  const set = settingsOf().compactToday;
  if (set === true || set === false) return set;
  return state.rows.filter(r => !r.archived && !r.todo).length > SHORT_FROM;
}
function renderTodaySwitch(short) {
  const bar = $('f-bar');
  let b = $('today-compact');
  if (CLASSIC) { if (b) b.remove(); return; }
  if (!b) {
    b = h('button', { class: 'chip', type: 'button', id: 'today-compact', onclick: () => saveCompactToday(!todayShort()) });
    bar.append(b);
  }
  b.textContent = short ? 'Full cards' : 'Short list';
  b.setAttribute('aria-pressed', String(short));
  b.setAttribute('aria-label', short ? 'Show full cards on Today' : 'Show Today as a short list');
}
async function saveCompactToday(on) {
  const settings = { ...(state.kv.settings || {}), compactToday: on };
  if (!on) ui.openLine = null;
  if ((await guarded(null, () => store.setKv('settings', settings).then(() => true))) === undefined) return;
  await reload();
}

/**
 * R2e: the list in time-of-day groups: Morning, Any time, Evening (from 5 PM: Evening, Any time, Morning). Before noon (board time)
 * the evening items wait, folded, under "This evening" at the end. A heading shows only when
 * more than one group has something in it.
 */
function renderByTime(box, list, make = s => rowCard(s, null)) {
  const hour = partsIn(now(), state.zone).H % 24;
  const parts = splitByTime(list, hour);
  // Pre-wife audit: in the evening the evening items come first and the morning ones last.
  const order = [['morning', 'Morning'], ['any', 'Any time'], ['evening', 'Evening']];
  if (hour >= EVENING_FIRST_FROM) order.reverse();
  const shown = order.filter(([k]) => parts[k].length);
  for (const [k, title] of shown) {
    const sec = h('section', { class: 'time-group', 'data-time': k });
    if (shown.length > 1 || parts.later.length) sec.append(h('h3', { class: 'time-head', text: title }));
    for (const s of parts[k]) sec.append(make(s));
    box.append(sec);
  }
  if (parts.later.length) {
    const d = h('details', { class: 'time-later', id: 'time-later', 'data-time': 'later', open: !!ui.laterOpen },
      h('summary', { text: `This evening (${parts.later.length})` }),
      ...parts.later.map(s => make(s)));
    d.addEventListener('toggle', () => { ui.laterOpen = d.open; });
    box.append(d);
  }
}

/** One Filter button for Show, Sort, Category and Resets, with what is active said beside it. */
function renderFilterBar() {
  const o = ui.focus;
  const hasRows = state.rows.some(r => !r.archived && !r.todo);
  $('f-bar').hidden = !hasRows;
  if (!hasRows) ui.filtersOpen = false;
  $('f-controls').hidden = !ui.filtersOpen;
  $('f-toggle').setAttribute('aria-expanded', String(!!ui.filtersOpen));
  const parts = [FOCUS_FILTERS[o.filter], o.category && (o.subgroup && o.category === 'Workouts' ? `${o.category} · ${o.subgroup}` : o.category),
    o.period && PERIODS[o.period].label, o.sort !== 'board' && FOCUS_SORTS[o.sort]].filter(Boolean);
  $('f-active').textContent = parts.join(' · ');
  $('f-active').dataset.filter = o.filter;
}

/**
 * "Done today (n)": rows whose goal is reached and that were logged today, collapsed at the
 * bottom of Ready now, so a finished row is still there to open (history, corrections).
 */
function renderDoneToday(lingering) {
  const box = $('done-today');
  const done = ui.focus.filter === 'ready'
    // Everything whose goal is reached for its current period stays here until the period ends,
    // so its "extra" button is always within reach (not only what was finished today).
    ? focusList(states, { ...ui.focus, filter: 'reached' }).filter(s => (CLASSIC ? s.countedToday : s.rule.period !== 'once') && s !== lingering)
    : [];
  if (!done.length) { box.replaceChildren(); return; }
  // Open unless it was closed by hand: a finished habit and its extra button stay in sight.
  const doneOpen = ui.doneTodayOpen === undefined ? !CLASSIC : !!ui.doneTodayOpen;
  box.replaceChildren(
    h('button', { class: 'group-toggle', type: 'button', id: 'done-today-toggle', 'aria-expanded': String(doneOpen), 'aria-controls': 'done-today-list',
      onclick: () => { ui.doneTodayOpen = !doneOpen; render(); } }, h('span', { text: `${done.every(s => s.countedToday) ? 'Done today' : 'Done'} (${done.length})` })),
    h('div', { id: 'done-today-list', hidden: !doneOpen }, doneOpen ? done.map(s => rowCard(s, null)) : []));
}

// ---------- quick tasks (to-dos) ----------
// A to-do is added from just a title, finished with one tap, and then leaves the list by
// itself. Its log stays in History and the weekly review, and Undo brings it back. A to-do
// with a date waits in Coming up and enters the To-dos list on its day (or some days before).
const COMING_LABEL = 'Coming up';
const todayKey = () => localDate(now(), state.zone);
/** Rows that can be logged now, leaving out to-dos still waiting in Coming up. */
const readyCount = () => { const today = todayKey(); return states.filter(s => s.ready && (!s.row.todo || todoReady(s.row, today))).length; };

/** A task with a time whose day has passed: an appointment that asks "Did you go?" (deep demo fix 2). */
const pastAppointment = row => !!(row.due && row.due.time && !validateDue(row.due).length && row.due.date < todayKey());
/**
 * Codex demo 3 (m4.11): "Did you go?" is for a visit or appointment; any other timed task asks "Did you finish it?".
 * Told by its name (the starter visits and the usual words), so no new stored field is needed.
 */
const VISIT_WORDS = /\b(dentist|doctor|dr\.?|appointment|appt|visit|check-?up|exam|haircut|hair|barber|salon|vet|clinic|hospital|therapy|therapist|physio|consult\w*|interview|meeting|class|lesson|inspection|registration|oil change|estimate|service)\b/i;
const isVisit = row => VISIT_WORDS.test(row.name || '');
const isOverdue = row => !!(row.due && !validateDue(row.due).length && row.due.date < todayKey());
// Deep demo fixes 2 and 9: a "Catch up" card from 5 overdue tasks; search from more than 15 tasks;
// Coming up shows its first 5; the Done list its newest 10.
// Tasks deep dive 5 and B6 (m4.12): Catch up and the folded Overdue from 3 old tasks; search from 10 tasks.
const CATCH_UP_FROM = 3;
const FOLD_FROM = 3;
const SEARCH_FROM = 10;
const JUMP_FROM = 8;
const COMING_SHOWN = 5;
const DONE_SHOWN = 10;
const TASK_SECTIONS_ON = true;
// Codex demo 3 (m4.11): "Next 7 days" (a rolling week, not the Monday week of Progress), the same name in every receipt.
const TASK_SECTIONS = [['overdue', 'Overdue', true], ['today', 'Today', true], ['week', 'Next 7 days', true], ['later', 'Later', true], ['anytime', 'Anytime', true]];
const taskSectionName = k => (TASK_SECTIONS.find(s => s[0] === k) || [k, k])[1];
/** On a task's advance-notice day ("Put it on my To-do list 7 days before"), it sits in Today as "Prepare today", keeping its date. */
const preparing = (row, today) => !!(row.due && !validateDue(row.due).length && row.due.date > today && Number.isInteger(row.showDays) && row.showDays >= 2 && todoReady(row, today));
/** The Tasks section a task is in now (the name the receipts use). */
function taskSectionOf(row, today) {
  // m4.33 (first-week demo 2): a task on its advance-notice days keeps its "Prepare today" label but sits
  // with its own date (Next 7 days or Later), so Today holds only what is due today or overdue.
  if (preparing(row, today)) return CLASSIC ? 'today' : todoSection(row, today);
  if (!todoReady(row, today) && !(row.due && !validateDue(row.due).length)) { const d = showDate(row); return d && daysBetween(today, d) < 7 ? 'week' : 'later'; }
  return todoSection(row, today);
}
const TODO_SECTIONS = [['overdue', 'Overdue'], ['today', 'Today'], ['week', 'This week'], ['later', 'Later'], ['anytime', 'Anytime']];
function todoSection(row, today) {
  if (!row.due || validateDue(row.due).length) return 'anytime';
  if (row.due.date < today) return 'overdue';
  if (row.due.date === today) return 'today';
  return daysBetween(today, row.due.date) < 7 ? 'week' : 'later';
}
const matches = (row, q) => !q || row.name.toLowerCase().includes(q);

// m4.19: Tasks holds a two-way switch, To do · Lists. Lists earn nothing and show no count on the tab.
const searchOffered = () => { const t = todayKey(); return readyTodos(states, t).length + comingUp(states, t).length >= SEARCH_FROM; };
const TODO_PARTS = ['todo-add', 'todo-error', 'todo-moved', 'todo-tools', 'todos-title', 'todo-list', 'coming', 'done-box', 'todo-removed'];
function renderTaskSwitch() {
  const sw = $('task-switch');
  if (!sw) return false;
  sw.hidden = CLASSIC;
  const lists = !CLASSIC && ui.taskMode === 'lists';
  if (!CLASSIC) sw.replaceChildren(...[['todo', 'To do'], ['lists', 'Lists']].map(([k, t]) => h('button', { class: 'chip', type: 'button', 'data-mode': k, 'aria-pressed': String((ui.taskMode || 'todo') === k), text: t,
    onclick: () => { if (k === 'lists' && ui.taskMode !== 'lists') ui.listOpen = ui.listOpen || (listsByUse(listsOf())[0] || {}).id || null; ui.taskMode = k; ui.listMore = null; render(); window.scrollTo(0, 0); } })),
    // m4.20: Week ahead, the next 7 days on one page.
    h('button', { class: 'link-btn wa-link', type: 'button', id: 'wa-open', text: 'Week ahead ›', onclick: () => openWeek() }),
    // Final demo (m4.23): Search is a small button on this row, not a row of its own; the box opens when tapped.
    !lists && searchOffered() ? h('button', { class: 'link-btn search-link', type: 'button', id: 'todo-search-open', 'aria-expanded': String(!!(ui.searchOpen || ui.todoSearch)), 'aria-controls': 'todo-tools', text: ui.searchOpen || ui.todoSearch ? 'Close search' : 'Search',
      onclick: () => { const opening = !(ui.searchOpen || ui.todoSearch); ui.searchOpen = opening; if (!opening) ui.todoSearch = ''; render(); if (opening) $('todo-search')?.focus(); } }) : null);
  $('lists-box').hidden = !lists;
  if (lists) { for (const id of TODO_PARTS) { const el = $(id); if (el) el.hidden = true; } renderLists(); }
  else { $('lists-box').replaceChildren(); for (const id of ['todo-add', 'todo-error', 'todo-list', 'done-box', 'todo-removed', 'todo-tools']) { const el = $(id); if (el) el.hidden = false; } }
  return lists;
}

function renderTodos() {
  if (renderTaskSwitch()) return;
  const today = todayKey();
  const q = !CLASSIC && ui.todoSearch ? ui.todoSearch.trim().toLowerCase() : '';
  const allList = readyTodos(states, today);
  const allComing = comingUp(states, today);
  const list = allList.filter(s => matches(s.row, q));
  const coming = allComing.filter(s => matches(s.row, q));
  $('todos-title').hidden = !list.length || !CLASSIC;
  $('todos-title').textContent = `${TODOS_LABEL} (${list.length})`;
  $('todo-list').dataset.count = String(list.length);
  if (CLASSIC) $('todo-list').replaceChildren(...list.map(s => todoCard(s, false)));
  else if (TASK_SECTIONS_ON) {
    // John (2026-12-03): Tasks in collapsible sections by date, like Habits; Coming up joins them by date.
    const items = [...list.map(s => [s, false]), ...coming.map(s => [s, true])];
    const keyOf = ([s]) => taskSectionOf(s.row, today);
    const parts = [];
    // Tasks deep dive 5 (m4.12): after time away (3 or more overdue), Today comes first and the old ones
    // fold into one closed Overdue section, offered by the Catch up line at the top.
    const folded = !q && items.filter(x => keyOf(x) === 'overdue').length >= FOLD_FROM;
    const order = folded ? [TASK_SECTIONS[1], [...TASK_SECTIONS[0].slice(0, 2), false], ...TASK_SECTIONS.slice(2)] : TASK_SECTIONS;
    const focusId = ui.focusTask && performance.now() < ui.focusTask.until ? ui.focusTask.rowId : null;
    const isWorking = id => id === ui.remindFor || id === ui.justAdded || id === focusId;
    for (const [k, title, def] of order) {
      const these = items.filter(x => keyOf(x) === k);
      if (!these.length) continue;
      // m4.33 (first-week demo 2): Next 7 days and Later go by date (then time), so a "Prepare today" card
      // and a plain one due the same day sit together, the earlier one first.
      if (!CLASSIC && (k === 'week' || k === 'later')) {
        const at = ([s]) => (s.row.due && !validateDue(s.row.due).length ? s.row.due.date + 'T' + (s.row.due.time || '') : (showDate(s.row) || '9999-12-31') + 'T~');
        these.sort((a, b) => (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0));
      }
      // A task being dated (its panel open), just added or just saved is never folded away or behind "Show more";
      // m4.33: nor is one on its "Prepare today" days.
      const keep = id => isWorking(id) || (!CLASSIC && preparing(rowById(id) || {}, today));
      const working = these.some(([s]) => isWorking(s.row.id));
      const secKey = folded && k === 'overdue' ? 'task-overdue-folded' : 'task-' + k;
      const open = q || working ? true : sectionOpen(secKey, def);
      const all = ui.secAll && ui.secAll[k];
      let shown = (k === 'week' || k === 'later') && !all && !q ? these.slice(0, COMING_SHOWN) : these;
      if (shown !== these) { const w = these.filter(x => keep(x[0].row.id) && !shown.includes(x)); if (w.length) shown = these.filter(x => shown.includes(x) || w.includes(x)); }
      const id = 'tsec-' + k;
      parts.push(h('section', { class: 'task-sec', 'data-sec': k, 'data-count': String(these.length) },
        h('button', { class: 'sec-toggle group-toggle', type: 'button', 'data-section': k, 'aria-expanded': String(open), 'aria-controls': id, onclick: () => toggleSection(secKey, def) },
          h('span', { class: 'sec-name', text: title }), h('span', { class: 'sec-count', text: String(these.length) }), h('span', { class: 'sec-chev', 'aria-hidden': 'true', text: open ? '▾' : '▸' })),
        h('div', { class: 'sec-body', id, hidden: !open }, ...(open ? [...shown.map(([s, c]) => { const el = todoCard(s, c); el.dataset.section = k;
            if (preparing(s.row, today)) { el.dataset.prepare = 'true'; const t = el.querySelector('.todo-text'); if (t) t.prepend(h('p', { class: 'todo-prepare', text: 'Prepare today' })); }
            return el; }),
          shown.length < these.length ? h('button', { class: 'link-btn show-more', type: 'button', 'data-more': k, text: `Show ${these.length - shown.length} more`, onclick: () => { ui.secAll = { ...(ui.secAll || {}), [k]: true }; render(); } }) : null].filter(Boolean) : []))));
    }
    // Final demo (m4.23): Overdue and Today come first; the Prepare cards follow them. Two or more fold
    // into one "Prepare (2)" line, closed until tapped, so a return day isn't a wall of cards.
    const preps = datePrepCards(today);
    if (preps.length && !q) {
      const after = parts.findIndex(p => p.dataset.sec === 'today') + 1 || parts.findIndex(p => p.dataset.sec === 'overdue') + 1;
      let box;
      if (preps.length === 1) box = h('div', { class: 'date-prep-box', id: 'date-prep' }, ...preps);
      else {
        const open = sectionOpen('task-prepare', false);
        box = h('section', { class: 'task-sec date-prep-box', id: 'date-prep', 'data-sec': 'prepare', 'data-count': String(preps.length) },
          h('button', { class: 'sec-toggle group-toggle', type: 'button', 'data-section': 'prepare', 'aria-expanded': String(open), 'aria-controls': 'tsec-prepare', onclick: () => toggleSection('task-prepare', false) },
            h('span', { class: 'sec-name', text: 'Prepare' }), h('span', { class: 'sec-count', text: String(preps.length) }), h('span', { class: 'sec-chev', 'aria-hidden': 'true', text: open ? '▾' : '▸' })),
          h('div', { class: 'sec-body', id: 'tsec-prepare', hidden: !open }, ...(open ? preps : [])));
      }
      parts.splice(after, 0, box);
    }
    $('todo-list').replaceChildren(...parts);
    $('todo-list').dataset.count = String(items.length);
    $('todo-list').dataset.folded = folded ? 'true' : 'false';
  } else {
    // Small headings once the list holds more than one kind: Overdue, Today, This week, Anytime.
    const groups = TODO_SECTIONS.map(([k, t]) => [k, t, list.filter(s => todoSection(s.row, today) === k)]).filter(g => g[2].length);
    const heads = groups.length > 1;
    $('todo-list').replaceChildren(...groups.flatMap(([k, t, items]) => [
      heads ? h('h3', { class: 'todo-head', 'data-section': k, text: `${t} (${items.length})` }) : null,
      ...items.map(s => { const c = todoCard(s, false); c.dataset.section = k; return c; })].filter(Boolean)));
  }
  renderTodoTools(allList, allComing, q);
  const moved = ui.moved && rowById(ui.moved.rowId) ? ui.moved : null;
  // B4 (m4.12): in the current look the Undo for a task action is the bottom pill, never a copy at the top.
  $('todo-moved').hidden = !moved || !CLASSIC;
  if (moved) $('todo-moved-text').textContent = moved.text;
  const open = !(state.kv.collapsed || {})[COMING_LABEL];
  $('coming').hidden = !coming.length || (!CLASSIC && TASK_SECTIONS_ON);
  $('coming-toggle').setAttribute('aria-expanded', String(open));
  $('coming-title').textContent = `${COMING_LABEL} (${coming.length})`;
  $('coming-list').hidden = !open;
  $('coming-list').dataset.count = String(coming.length);
  const comingShown = CLASSIC || ui.comingAll || q ? coming : coming.slice(0, COMING_SHOWN);
  $('coming-list').replaceChildren(...(open && (CLASSIC || !TASK_SECTIONS_ON) ? [...comingShown.map(s => todoCard(s, true)),
    comingShown.length < coming.length ? h('button', { class: 'link-btn show-more', type: 'button', id: 'coming-more', text: `Show ${coming.length - comingShown.length} more`, onclick: () => { ui.comingAll = true; render(); } }) : null].filter(Boolean) : []));
  // B6 (m4.12): while searching, Done and Removed are searched in the tools above, and their own lists step aside.
  $('done-box').replaceChildren(...(q ? [] : doneSection()));
  if (q) { const rb = $('todo-removed'); if (rb) rb.replaceChildren(); } else renderRemovedTodos();
  renderJustAdded();
  scrollToFocusTask();
}

/** Search (from more than 15 tasks) and the Catch up card (from 5 overdue), above the list. */
function renderTodoTools(list, coming, q) {
  const box = $('todo-tools');
  if (!box) return;
  if (CLASSIC) { box.replaceChildren(); return; }
  const parts = [];
  // Codex demo 3 (m4.11): on a long list, "Overdue 5 · Today 5" jump straight to their sections, and the
  // next timed task today is named, so nothing due soon is missed below the fold.
  const today = todayKey();
  if (!q && list.length + coming.length >= JUMP_FROM) {
    const nOver = list.filter(s => taskSectionOf(s.row, today) === 'overdue').length;
    const nToday = list.filter(s => taskSectionOf(s.row, today) === 'today').length;
    const jump = k => async () => {
      if (!sectionOpen('task-' + k, true)) await toggleSection('task-' + k, true);
      document.querySelector(`#todo-list [data-sec="${k}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    };
    const clock = wallClock();
    const next = list.map(s => s.row).filter(r => r.due && !validateDue(r.due).length && r.due.date === today && r.due.time && r.due.time >= clock)
      .sort((a, b) => (a.due.time < b.due.time ? -1 : 1))[0];
    // Final demo (m4.23): with every task in one section, the chip would only repeat that section's own heading.
    const secs = new Set([...list, ...coming].map(s => taskSectionOf(s.row, today)));
    const chips = secs.size > 1;
    if ((chips && (nOver || nToday)) || next) {
      parts.push(h('div', { class: 'task-jumps', id: 'task-jumps' },
        nOver && chips ? h('button', { class: 'chip jump-chip', type: 'button', 'data-jump': 'overdue', text: `Overdue ${nOver}`, onclick: jump('overdue') }) : null,
        nToday && chips ? h('button', { class: 'chip jump-chip', type: 'button', 'data-jump': 'today', text: `Today ${nToday}`, onclick: jump('today') }) : null,
        next ? h('p', { class: 'task-next', id: 'task-next', text: `Next: ${next.name} at ${clockLabel(next.due.time)}` }) : null));
    }
  }
  if ((list.length + coming.length >= SEARCH_FROM && ui.searchOpen) || q) {
    const input = h('input', { type: 'search', id: 'todo-search', placeholder: 'Search tasks', value: ui.todoSearch || '', autocomplete: 'off', 'aria-label': 'Search tasks' });
    input.addEventListener('input', () => { ui.todoSearch = input.value; render(); const f = $('todo-search'); if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); } });
    parts.push(h('div', { class: 'todo-search' }, input));
    if (q) parts.push(...searchResults(list, coming, q));
  }
  const overdue = list.filter(s => isOverdue(s.row));
  const run = ui.catchUp;
  if (run) {
    const left = overdue.filter(s => !run.skipped.includes(s.row.id));
    if (!left.length) {
      parts.push(h('section', { class: 'catch-up', id: 'catch-up', 'data-step': 'done' },
        h('p', { class: 'catch-title', text: run.handled ? `All caught up: ${run.handled} sorted.` : 'All caught up.' }),
        h('div', { class: 'row-actions' }, h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'catch-close', text: 'Close', onclick: () => { ui.catchUp = null; render(); } }))));
    } else parts.push(catchUpCard(left[0], run, left.length));
  } else if (overdue.length >= CATCH_UP_FROM) {
    // Tasks deep dive 5 (m4.12): one line for the old ones; Today is right below it.
    parts.push(h('section', { class: 'catch-up', id: 'catch-up', 'data-step': 'offer' },
      h('p', { class: 'catch-title', text: `${overdue.length} older tasks — sort them one at a time?` }),
      h('div', { class: 'row-actions' },
        h('button', { class: 'btn', type: 'button', 'data-action': 'catch-start', text: 'Catch up', onclick: () => { ui.catchUp = { skipped: [], handled: 0, total: overdue.length }; render(); } }),
        h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'catch-show', text: 'Show them', onclick: async () => {
          if (!sectionOpen('task-overdue-folded', false)) await toggleSection('task-overdue-folded', false);
          document.querySelector('#todo-list [data-sec="overdue"]')?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
        } }))));
  }
  box.replaceChildren(...parts);
}

/**
 * B6 (m4.12): search also looks in Done and Removed, and says plainly when nothing open matches.
 * Finished ones can come back from here (Bring back, Restore).
 */
function searchResults(list, coming, q) {
  const open = list.length + coming.length;
  const openHits = [...list, ...coming].filter(s => matches(s.row, q)).length;
  const done = doneTodos(states, state.events).filter(d => matches(d.state.row, q));
  const removed = state.rows.filter(r => r.todo && r.archived && matches(r, q));
  const old = done.length + removed.length;
  const out = [];
  if (!openHits) out.push(h('p', { class: 'muted small', id: 'todo-nomatch', role: 'status',
    text: `No open task matches “${ui.todoSearch.trim()}”.` + (old ? ` ${old} finished or removed ${old === 1 ? 'task matches' : 'tasks match'}:` : '') }));
  else if (old) out.push(h('p', { class: 'muted small', id: 'todo-oldmatch', text: `Also ${old} finished or removed:` }));
  if (!open && !old && !openHits) return out;
  const cards = [
    ...done.slice(0, 10).map(({ state: s, log }) => h('article', { class: 'row-card todo-done-row', 'data-found': 'done', 'data-name': s.row.name },
      h('p', { class: 'row-name', text: s.row.name }),
      h('p', { class: 'row-progress done', text: log ? `Done ${farLabel(log.boardDate || localDate(log.atMs ?? Date.parse(log.at), state.zone), todayKey(), state.zone)}` : 'Done' }),
      s.row.repeat ? null : h('div', { class: 'row-actions' }, h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'bring-back', 'aria-label': `Bring back ${s.row.name}`, text: 'Bring back',
        onclick: async () => { const res = await guarded(null, () => store.bringBack(s.row.id)); if (!res) return; ui.todoSearch = ''; ui.notice = res.already ? `${s.row.name} is already on your tasks.` : `${s.row.name} is back on your tasks.`; announce(ui.notice); await reload(); } })))),
    ...removed.slice(0, 10).map(row => h('article', { class: 'row-card todo-removed-row', 'data-found': 'removed', 'data-name': row.name },
      h('p', { class: 'row-name', text: row.name }),
      h('p', { class: 'row-progress', text: 'Removed' }),
      h('div', { class: 'row-actions' }, h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'restore', 'aria-label': `Restore ${row.name}`, text: 'Restore', onclick: () => { ui.todoSearch = ''; archive(row, false); } })))),
  ];
  if (cards.length) out.push(h('div', { class: 'todo-found', id: 'todo-found' }, ...cards));
  return out;
}

/** One older task at a time: Done, Tomorrow, Pick a date, or Let it go. */
function catchUpCard(st, run, left) {
  const row = st.row;
  const step = run.handled + run.skipped.length + 1;
  run.total = Math.max(run.total, run.handled + run.skipped.length + left);
  const next = () => { run.handled++; };
  const dateBox = run.picking === row.id ? (() => {
    const input = h('input', { type: 'date', id: 'catch-date', min: todayKey(), value: run.date || addDays(todayKey(), 1) });
    input.addEventListener('change', () => { run.date = input.value; });
    input.addEventListener('input', () => { run.date = input.value; });
    return h('div', { class: 'catch-date' },
      h('label', { for: 'catch-date', text: 'New date' }), input,
      h('div', { class: 'row-actions' },
        h('button', { class: 'btn', type: 'button', 'data-action': 'catch-date-save', text: 'Save date', onclick: async () => {
          const d = run.date || input.value;
          if (!isDateKey(d) || d < todayKey()) { ui.notice = 'Pick a date from today on.'; announce(ui.notice); render(); return; }
          if (!(await guarded(row.id, () => store.setTodo(row.id, { due: { date: d, time: row.due.time || null } }, { keepRepeatDate: true })))) return;
          run.picking = null; run.date = null; next();
          announce(`${row.name}: ${dateLabel(d, state.zone)}.`);
          await reload();
        } }),
        h('button', { class: 'btn btn-light', type: 'button', text: 'Back', onclick: () => { run.picking = null; render(); } })));
  })() : null;
  // Tasks deep dive B1 (m4.12): a repeating task says so, and "not this time" skips one date; ending the
  // chore is its own, plainly named choice.
  const repeats = !!(row.repeat && !validateRepeat(row.repeat).length);
  const again = repeats ? repeatLine(row, state.zone, todayKey()) : '';
  return h('section', { class: 'catch-up', id: 'catch-up', 'data-step': 'item', 'data-todo-catch': row.id },
    h('p', { class: 'catch-count muted small', text: `Catch up · ${step} of ${run.total}` }),
    h('p', { class: 'catch-title row-name', text: row.name }),
    h('p', { class: 'muted small', text: whenText(row, todayKey(), state.zone) + (pastAppointment(row) ? (isVisit(row) ? ' · Did you go?' : ' · Did you finish it?') : '') }),
    again ? h('p', { class: 'muted small', 'data-catch-repeat': '', text: again }) : null,
    dateBox || h('div', { class: 'row-actions catch-actions' },
      h('button', { class: 'btn', type: 'button', 'data-action': 'catch-done', text: 'Done', onclick: () => { next(); logAmount(st, 1); } }),
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'catch-tomorrow', text: 'Tomorrow', onclick: () => { next(); tomorrow(row); } }),
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'catch-date', text: 'Pick a date', onclick: () => { run.picking = row.id; render(); } }),
      repeats
        ? h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'catch-skip-once', text: 'Skip this time', onclick: () => { if (!skipOk(row)) return; next(); skipTask(row, true); } })
        : h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'catch-drop', text: 'Let it go', onclick: () => { next(); archive(row, true); } }),
      repeats ? h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'catch-stop-repeat', text: 'Stop repeating', onclick: () => { next(); stopRepeating(row); } }) : null),
    h('div', { class: 'row-actions' },
      h('button', { class: 'link-btn', type: 'button', 'data-action': 'catch-skip', text: 'Skip for now', onclick: () => { run.skipped.push(row.id); render(); } }),
      h('button', { class: 'link-btn', type: 'button', 'data-action': 'catch-stop', text: repeats ? 'Finish later' : 'Stop', onclick: () => { ui.catchUp = null; render(); } })));
}

/**
 * m4.31 (Recheck 4, H), m4.33 (first-week demo 1): skipping a bill always asks first, from every Skip path
 * (More, Catch up) and whether or not it is overdue, so one mis-tap can't hide this month's bill.
 * Other tasks keep one-tap Skip.
 */
function skipOk(row) {
  if (CLASSIC || !isBillTask(row.name)) return true;
  return confirm('Skip this payment? It moves to next time.');
}
/** Tasks deep dive B1 (m4.12): "Skip this time": the next scheduled date, nothing marked done, with the bottom Undo. */
async function skipTask(row, asked = false) {
  if (!asked && !skipOk(row)) return;
  const res = await guarded(row.id, () => store.skipTodo(row.id));
  if (res === undefined) return;
  if (!res) { todoNote(row.id, 'Only a repeating task with a date can be skipped.'); render(); return; }
  const today = todayKey();
  const text = `Skipped this time. ${row.name} is next due ${farLabel(res.row.due.date, today, state.zone)}, under ${taskSectionName(taskSectionOf(res.row, today))}.`;
  // m4.31 (Recheck 4): the words stay up at least 8 seconds (the Undo pill itself stays as before).
  setTaskUndo({ rowId: row.id, kind: 'put-back', before: res.before, after: res.row.updatedAt, text, pill: `skipped ${row.name}`, holdMs: SKIP_SAY_MS });
  ui.todoMore = null; ui.remindFor = null; ui.remindDraft = null; ui.rowMsg[row.id] = null;
  announce(text);
  await reload();
}
/** "Stop repeating": the chore ends and goes to Removed tasks (Restore and Undo bring it back). */
async function stopRepeating(row) {
  if (!(await guarded(row.id, () => store.setArchived(row.id, true)))) return;
  const text = `${row.name} won’t come back. It’s under Removed tasks, where Restore brings it back.` + (row.cal ? ' Calendar still repeats it: delete the event there.' : '');
  setTaskUndo({ rowId: row.id, kind: 'remove', text, pill: `stopped ${row.name}` });
  ui.todoMore = null; ui.remindFor = null; ui.remindDraft = null; ui.rowMsg[row.id] = null;
  announce(text);
  await reload();
}
/**
 * Tasks deep dive B4 (m4.12): every task action (Tomorrow, Remove, Skip, a new date) has its Undo in the one
 * bottom pill, which names it, so the Undo in reach is always for the last thing done. Its words show above it.
 */
const SKIP_SAY_MS = 8000;
function setTaskUndo(m) {
  if (!CLASSIC) { putUndoAway(); ui.notice = m.text; ui.noticeHold = m.holdMs || 0; }
  ui.moved = { ...m, at: performance.now() };
}

/** Deep demo fix 10: removed tasks wait at the bottom of Tasks (not among archived habits), with Restore. */
function renderRemovedTodos() {
  const box = $('todo-removed');
  if (!box) return;
  const removed = CLASSIC ? [] : state.rows.filter(r => r.todo && r.archived).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  if (!removed.length) { box.replaceChildren(); return; }
  const open = !!ui.removedOpen;
  box.replaceChildren(
    h('button', { class: 'group-toggle', type: 'button', id: 'todos-removed-toggle', 'aria-expanded': String(open), 'aria-controls': 'todos-removed-list',
      onclick: () => { ui.removedOpen = !open; render(); } }, h('span', { text: `Removed tasks (${removed.length})` })),
    h('div', { id: 'todos-removed-list', hidden: !open }, open ? removed.slice(0, 30).map(row => h('article', { class: 'row-card todo-removed-row', 'data-todo-removed': row.id, 'data-name': row.name },
      h('p', { class: 'row-name', text: row.name }),
      h('div', { class: 'row-actions' },
        h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'restore', 'aria-label': `Restore ${row.name}`, text: 'Restore', onclick: () => archive(row, false) })))) : []));
}

// ---------- Tasks deep dive (m4.12): Calendar marks and notes ----------
/** The repeat a Calendar file can carry: none when it counts from when it is finished (Calendar can't follow that). */
const calRepeatOf = r => (r && !validateRepeat(r).length && !countsFromDone(r) ? { every: r.every, unit: r.unit, ...(Number.isInteger(r.day) ? { day: r.day } : {}) } : null);
/** What a fresh Calendar file for this task holds, as remembered on the task. */
function calSnapshot(row) {
  return { name: row.name, date: row.due.date, time: row.due.time || null, repeat: calRepeatOf(row.repeat), allDay: !row.due.time, at: new Date(now()).toISOString() };
}
/** True when `date` is one of the dates of a Calendar repeat that starts on `start`. */
function onSchedule(start, r, date) {
  if (date < start) return false;
  let d = start;
  const rr = (r.unit === 'months' || r.unit === 'years') ? { ...r, day: Number.isInteger(r.day) ? r.day : Number(start.slice(8, 10)) } : r;
  for (let i = 0; d < date && i < 3000; i++) d = repeatFrom(d, rr);
  return d === date;
}
/** B5: what Calendar still has that the task no longer matches, in words ("the old time, 9:00 AM"); null when in step. */
function calStale(row) {
  const c = row.cal;
  if (!c) return null;
  const due = row.due && !validateDue(row.due).length ? row.due : null;
  const when = `${dateLabel(c.date, state.zone)}${c.time ? ', ' + clockLabel(c.time) : ''}`;
  if (!due) return `its reminder for ${when}`;
  if (c.name !== row.name) return `the old name, “${c.name}”`;
  if ((c.time || null) !== (due.time || null)) return c.time ? `the old time, ${clockLabel(c.time)}` : 'it as an all-day reminder';
  const r = calRepeatOf(row.repeat);
  if (JSON.stringify(c.repeat ? [c.repeat.every, c.repeat.unit] : null) !== JSON.stringify(r ? [r.every, r.unit] : null)) return c.repeat ? 'the old repeat' : 'it without a repeat';
  if (c.repeat ? !onSchedule(c.date, c.repeat, due.date) : c.date !== due.date) return `the old date, ${dateLabel(c.date, state.zone)}`;
  return null;
}
async function calFixedByHand(row) {
  const cur = rowById(row.id) || row;
  const fresh = cur.due && !validateDue(cur.due).length ? calSnapshot(cur) : null;
  if ((await guarded(row.id, () => store.setTodoCal(row.id, fresh))) === undefined) return;
  todoNote(row.id, fresh ? 'OK. Change the event in Calendar to match.' : 'OK. The Calendar mark is gone.');
  await reload();
}
/** A note with its web links and phone numbers tappable; everything else stays plain text. */
function linkified(text) {
  const out = [];
  const re = /(https?:\/\/[^\s<>"]+)|(\+?\d[\d ().-]{5,}\d)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(document.createTextNode(text.slice(last, m.index)));
    if (m[1]) out.push(h('a', { href: m[1], target: '_blank', rel: 'noopener noreferrer', text: m[1] }));
    else {
      const digits = m[2].replace(/[^\d+]/g, '');
      out.push(digits.replace('+', '').length >= 7 ? h('a', { href: 'tel:' + digits, text: m[2] }) : document.createTextNode(m[2]));
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(document.createTextNode(text.slice(last)));
  return out;
}

/**
 * m4.31 (Recheck 3): a bill or pickup day added with "Not sure yet" says plainly what happens until its day
 * is set, with a small "Set the day" chip that opens the usual date panel. Nothing new is stored.
 */
function setDayChip(row, due, toggle) {
  if (CLASSIC || due || !row.repeat || validateRepeat(row.repeat).length) return null;
  const f = dueDayItemFor(row.name);
  if (!f) return null;
  const day = f.item.dueDay.toLowerCase();
  return h('p', { class: 'todo-setday small', 'data-setday': '' },
    h('span', { text: `No ${day} yet, so for now it comes back counted from when it’s done. ` }),
    h('button', { class: 'link-btn setday-chip', type: 'button', 'data-action': 'set-day', 'aria-label': `Set the ${day} for ${row.name}`, text: 'Set the day', onclick: toggle('remindFor', row.id) }));
}

function todoCard(st, coming) {
  const row = st.row;
  const due = row.due && !validateDue(row.due).length ? row.due : null;
  // Codex demo 3 (m4.11): a time earlier today reads differently from one still ahead.
  const passed = !CLASSIC && !!(due && due.time && due.date === todayKey() && due.time < wallClock());
  const when = whenText(row, todayKey(), state.zone) + (passed ? ' · time passed' : '');
  const again = CLASSIC ? repeatText(row.repeat) : repeatLine(row, state.zone, todayKey());
  const toggle = (key, id) => () => {
    const open = ui[key] === id;
    ui.todoMore = null; ui.remindFor = null; ui.remindDraft = null; ui.rowMsg[id] = null; ui.calOffer = null; ui.renameFor = null;
    if (!open) ui[key] = id;
    render();
  };
  const card = h('article', { class: 'todo-card', 'data-todo': row.id, 'data-name': row.name, 'data-coming': coming ? 'true' : null, 'data-passed': passed ? 'true' : null },
    h('div', { class: 'todo-main' },
      // A to-do dated later is easy to tick by mistake: its button is smaller and asks first.
      due && due.date > todayKey()
        ? h('button', { class: 'btn btn-light todo-done todo-done-early', type: 'button', 'data-action': 'done', 'data-early': 'true', 'aria-label': `Done early: ${row.name}, due ${dateLabel(due.date, state.zone)}`, text: 'Done early',
          onclick: () => { if (confirm(`${row.name} is due ${farLabel(due.date, todayKey(), state.zone)}. Mark it done now?` + (row.repeat ? ` The next one is counted from ${farLabel(todayKey() <= (row.repeatBase || due.date) ? (row.repeatBase || due.date) : todayKey(), todayKey(), state.zone)}.` : ''))) logAmount(st, 1); } })
        : h('button', { class: 'btn todo-done', type: 'button', 'data-action': 'done', 'aria-label': `Done: ${row.name}`, text: 'Done', onclick: () => logAmount(st, 1) }),
      h('div', { class: 'todo-text' },
        h('p', { class: 'row-name', role: CLASSIC ? null : 'heading', 'aria-level': CLASSIC ? null : '3', text: row.name }),   // m4.34 (A7)
        // The date and time change in one tap: the line opens the date panel.
        when && due && !CLASSIC ? h('button', { class: 'todo-due link-btn', type: 'button', 'data-due': `${due.date}T${due.time || ''}`, 'aria-label': `${when}. Change the date or time`, text: when, onclick: toggle('remindFor', row.id) })
          : when ? h('p', { class: 'todo-due', 'data-due': due ? `${due.date}T${due.time || ''}` : '', text: when }) : null,
        again ? h('p', { class: 'todo-due', 'data-repeat': '', text: again }) : null,
        setDayChip(row, due, toggle),
        !CLASSIC && row.note ? h('p', { class: 'todo-note-text small', 'data-note': '' }, ...linkified(row.note)) : null,
        !CLASSIC && row.cal && !calStale(row) ? h('p', { class: 'todo-cal small', 'data-cal': 'in', text: '🔔 In Calendar' }) : null)),
    h('div', { class: 'todo-links' },
      // m4.19: a task with a linked list opens it in one tap.
      (() => { const l = CLASSIC ? null : listFor(listsOf(), 'task', seriesRoot(row.id)); return l ? h('button', { class: 'link-btn', type: 'button', 'data-action': 'open-list', text: `Open ${l.name}${leftCount(l) ? ` (${leftCount(l)})` : ''}`, onclick: () => openListById(l.id) }) : null; })(),
      // In the current layout a task is one compact line: Done, its text, and More (which holds the rest).
      coming || !CLASSIC ? null : h('button', { class: 'link-btn', type: 'button', 'data-action': 'tomorrow', 'aria-label': `Move ${row.name} to tomorrow`, text: 'Tomorrow', onclick: () => tomorrow(row) }),
      !CLASSIC ? null : h('button', { class: 'link-btn', type: 'button', 'data-action': 'remind', 'aria-expanded': String(ui.remindFor === row.id),
        'aria-label': `Date and reminder for ${row.name}`, text: 'Date & reminder…', onclick: toggle('remindFor', row.id) }),
      h('button', { class: 'link-btn', type: 'button', 'data-action': 'todo-more', 'aria-expanded': String(ui.todoMore === row.id),
        'aria-label': `More for ${row.name}`, text: 'More', onclick: toggle('todoMore', row.id) })));
  // Deep demo fix 2: a timed task whose day has passed asks "Did you go?" (Done, or Reschedule), so a
  // missed appointment does not sit there as "Was due" for ever.
  if (!CLASSIC && !coming && pastAppointment(row)) {
    card.dataset.past = 'true';
    const visit = isVisit(row);
    card.append(h('div', { class: 'did-you-go', 'data-ask': visit ? 'went' : 'finished' },
      h('span', { text: visit ? 'Did you go?' : 'Did you finish it?' }),
      h('button', { class: 'link-btn', type: 'button', 'data-action': 'went', 'aria-label': visit ? `Yes, I went: ${row.name}` : `Yes, I finished: ${row.name}`, text: 'Yes, done', onclick: () => logAmount(st, 1) }),
      h('button', { class: 'link-btn', type: 'button', 'data-action': 'reschedule', 'aria-label': `Reschedule ${row.name}`, text: 'Reschedule', onclick: toggle('remindFor', row.id) })));
  }
  // B5 (m4.12): once the task and its Calendar event differ, a line stays until it is dealt with.
  const stale = !CLASSIC && row.cal ? calStale(row) : null;
  if (stale) {
    card.dataset.calStale = 'true';
    card.append(h('div', { class: 'cal-stale', 'data-cal': 'stale', role: 'status' },
      h('span', { text: `Calendar is out of date: it still has ${stale}.` }),
      due ? h('button', { class: 'link-btn', type: 'button', 'data-action': 'cal-update', text: 'Update it', onclick: () => saveReminder(rowById(row.id) || row, 'save', true) }) : null,
      h('button', { class: 'link-btn', type: 'button', 'data-action': 'cal-fixed', text: due ? 'I’ll fix it there' : 'I deleted it there', onclick: () => calFixedByHand(row) })));
  }
  const msg = ui.rowMsg[row.id] && !(ui.rowMsg[row.id].until && performance.now() >= ui.rowMsg[row.id].until) ? ui.rowMsg[row.id] : null;
  if (msg) card.append(h('p', { class: 'row-msg' + (msg.error ? ' error' : ' note'), role: msg.error ? 'alert' : null, text: msg.text }));
  // Fix 1: after Save, a task with a time is offered its Calendar file in the same step.
  // m4.14 (C): tasks just added from a pack with a Calendar choice each keep their offer until used or dismissed.
  if (!CLASSIC && (ui.calOffer === row.id || (ui.calOffers || []).includes(row.id)) && due && ui.remindFor !== row.id && !(row.cal && !calStale(row))) {
    card.append(h('div', { class: 'cal-offer', 'data-offer': 'calendar' },
      h('p', { class: 'small', text: gw('Calendar holds the alert (Bead Board can’t alert you by itself).') + (calRepeatOf(row.repeat) ? ' It repeats there by itself.' : '') }),
      h('div', { class: 'row-actions' },
        h('button', { class: 'btn', type: 'button', 'data-action': 'cal-offer', text: due.time ? `Add to Calendar (alert: ${alertWords(alertFor(row.id))})` : `Add to Calendar (${dayAlertWords(dayAlertFor(row.id))})`, onclick: () => saveReminder(rowById(row.id) || row, 'save', true) }),
        h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'cal-offer-no', text: 'Not now', onclick: () => { ui.calOffer = null; ui.calOffers = (ui.calOffers || []).filter(x => x !== row.id); render(); } }))));
  }
  if (!CLASSIC && ui.habitOffer === row.id && row.repeat && row.repeat.unit === 'days' && row.repeat.every <= 3) {
    card.append(h('div', { class: 'cal-offer habit-offer', 'data-offer': 'habit' },
      h('p', { class: 'small', text: gw('This comes back every day or two. As a habit it earns gems and counts your good weeks. Make it a habit?') }),
      h('div', { class: 'row-actions' },
        h('button', { class: 'btn', type: 'button', 'data-action': 'habit-offer', text: 'Make it a habit', onclick: () => makeItAHabit(rowById(row.id) || row) }),
        h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'habit-offer-no', text: 'Keep as a task', onclick: () => { ui.habitOffer = null; render(); } }))));
  }
  if (!CLASSIC && ui.renameFor === row.id) card.append(renameBox(row));
  if (ui.remindFor === row.id) card.append(whenPanel(row, due));
  if (ui.todoMore === row.id) {
    card.append(h('div', { class: 'todo-panel row-more', 'data-panel': 'more' },
      CLASSIC || coming || !tonightAt() ? null : h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'tonight', 'aria-label': `Do ${row.name} tonight, at ${clockLabel(tonightAt())}`, text: 'Tonight', onclick: () => tonight(row) }),
      CLASSIC || coming ? null : h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'tomorrow', 'aria-label': `Move ${row.name} to tomorrow`, text: 'Tomorrow', onclick: () => { ui.todoMore = null; tomorrow(row); } }),
      CLASSIC ? null : h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'remind', 'aria-label': `Date and reminder for ${row.name}`, text: 'Date & reminder…', onclick: toggle('remindFor', row.id) }),
      !CLASSIC && due && row.repeat && !validateRepeat(row.repeat).length ? h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'skip-once', 'aria-label': `Skip ${row.name} this time`, text: 'Skip this time', onclick: () => skipTask(row) }) : null,
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'send', text: 'Send to someone', onclick: () => sendTask(row) }),
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'rename', text: 'Rename', onclick: () => renameTodo(row) }),
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'history', text: 'History', onclick: () => openHistory(row) }),
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'remove', text: 'Remove', onclick: () => { ui.todoMore = null; archive(row, true); } })));
  }
  return card;
}

const REMIND_HONEST = gw('Bead Board can’t alert you by itself. “Get Calendar file” makes a file for the date and time above: open it and tap “Add to Calendar”. After adding it, check the “Alert” line on the event in Calendar. The reminder then lives in Calendar, so change or delete it there.');
const REMIND_HONEST_NOW = gw('Bead Board can’t alert you by itself. “Add to Calendar” makes a file for the date and time above: open it and tap “Add to Calendar”, then check the “Alert” line on the event. The reminder then lives in Calendar, so change or delete it there.');
// Tasks deep dive 3 (m4.12): "3 days before" and "1 week before" too; a task with a date and no time
// gets an all-day Calendar event with its alert at 9 AM (on the day, or days before).
const ALERTS = [[0, 'At that time'], [15, '15 minutes before'], [60, '1 hour before'], [1440, '1 day before'], [4320, '3 days before'], [10080, '1 week before']];
const DAY_ALERTS = [[0, '9 AM on the day'], [1, '9 AM, 1 day before'], [3, '9 AM, 3 days before'], [7, '9 AM, 1 week before']];
const DEFAULT_DAY_ALERT = 0;
const dayAlertWords = days => (DAY_ALERTS.find(([n]) => n === days) || DAY_ALERTS[0])[1];
function dayAlertFor(rowId) {
  const m = alertMap();
  let id = rowId;
  for (let i = 0; i < 50 && id; i++) {
    if (DAY_ALERTS.some(([n]) => n === m['day:' + id])) return m['day:' + id];
    const row = state.rows.find(r => r.id === id);
    const from = row && row.spawnedBy ? state.events.find(e => e.id === row.spawnedBy) : null;
    id = from ? from.rowId : null;
  }
  return DEFAULT_DAY_ALERT;
}
function rememberDayAlert(rowId, days) {
  if (!DAY_ALERTS.some(([n]) => n === days)) return;
  try { const m = alertMap(); m['day:' + rowId] = days; localStorage.setItem(ALERT_KEY, JSON.stringify(m)); } catch { /* private mode */ }
}
// On an iPhone, a "15 minutes before" alert from this file was kept; an at-the-time alert was
// not seen to be (it may have been missed by hand), so "before" is the default.
const DEFAULT_ALERT = 15;
// A3: the alert chosen for a to-do is remembered on this device (not in the board or its
// backups), so the panel shows it again after Save, after a Calendar file, and after a reload.
// Each channel has its own key: the preview copy shares the web address with the real app
// and must never read or write the real app's remembered alerts.
const ALERT_KEY = DB_NAME + '-alerts';
const alertMap = () => { try { const m = JSON.parse(localStorage.getItem(ALERT_KEY) || '{}'); return m && typeof m === 'object' && !Array.isArray(m) ? m : {}; } catch { return {}; } };
function alertFor(rowId) {
  const m = alertMap();
  // A repeating to-do's next occurrence starts with the alert chosen for the one it came from.
  let id = rowId;
  for (let i = 0; i < 50 && id; i++) {
    if (ALERTS.some(([n]) => n === m[id])) return m[id];
    const row = state.rows.find(r => r.id === id);
    const from = row && row.spawnedBy ? state.events.find(e => e.id === row.spawnedBy) : null;
    id = from ? from.rowId : null;
  }
  return DEFAULT_ALERT;
}
const alertKept = id => { const k = String(id).replace(/^day:/, ''); return state.rows.some(r => r.id === k && r.todo && !r.archived); };
function rememberAlert(rowId, minutes) {
  if (!ALERTS.some(([n]) => n === minutes)) return;
  try {
    const m = alertMap();
    for (const id of Object.keys(m)) if (!alertKept(id)) delete m[id];
    m[rowId] = minutes;
    localStorage.setItem(ALERT_KEY, JSON.stringify(m));
  } catch { /* private mode: the choice then lasts until the panel closes */ }
}
/** Drops the remembered alert of every to-do that is no longer on the board. */
function pruneAlerts() {
  try {
    const m = alertMap();
    const gone = Object.keys(m).filter(id => !alertKept(id));
    if (!gone.length) return;
    for (const id of gone) delete m[id];
    if (Object.keys(m).length) localStorage.setItem(ALERT_KEY, JSON.stringify(m)); else localStorage.removeItem(ALERT_KEY);
  } catch { /* nothing to clean */ }
}
/** The alert a Calendar file really holds, in minutes before the event (read from the file). */
function alertInFile(text) {
  const m = /^TRIGGER:(?:-PT(\d+)M|PT0S)\s*$/m.exec(text);
  return m ? Number(m[1] || 0) : null;
}
const alertWords = minutes => { const t = (ALERTS.find(([n]) => n === minutes) || ALERTS[0])[1]; return t.charAt(0).toLowerCase() + t.slice(1); };
const canShareIcs = () => {
  try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.ics', { type: 'text/calendar' })] })); } catch { return false; }
};

/**
 * Deep demo fix 8: the date panel in the current look. Date, time, repeat and the Calendar alert; Save
 * is the main button and "Add to Calendar" the second one; the rest is under "More options".
 */
const REPEAT_PICKS = [['', 'No repeat'], ['1:days', 'Every day'], ['1:weeks', 'Every week'], ['1:months', 'Every month'], ['1:years', 'Every year'], ['custom', 'Other…']];
function repeatPickOf(draft) {
  if (String(draft.every || '').trim() === '') return '';
  const k = `${Number(draft.every)}:${draft.unit}`;
  return REPEAT_PICKS.some(([v]) => v === k) ? k : 'custom';
}
function whenPanelNow(row, due) {
  const today = todayKey();
  const draft = ui.remindDraft || (ui.remindDraft = {
    date: due ? due.date : '', time: (due && due.time) || '',
    showDays: Number.isInteger(row.showDays) ? row.showDays : DEFAULT_SHOW_DAYS,
    every: row.repeat ? String(row.repeat.every) : '', unit: row.repeat ? row.repeat.unit : 'days', alert: alertFor(row.id),
    after: countsFromDone(row.repeat), dayAlert: dayAlertFor(row.id), note: row.note || '', nth: !!(row.repeat && validNth(row.repeat.nth)),
  });
  if (draft.pick === undefined) draft.pick = repeatPickOf(draft);
  if (draft.dayAlert === undefined) draft.dayAlert = dayAlertFor(row.id);
  if (draft.note === undefined) draft.note = row.note || '';
  const bind = (el, key, num) => { const set = () => { draft[key] = num ? Number(el.value) : el.value; }; el.addEventListener('input', set); el.addEventListener('change', set); return el; };
  const date = bind(h('input', { type: 'date', id: 'remind-date', value: draft.date }), 'date');
  const time = bind(h('input', { type: 'time', id: 'remind-time', value: draft.time }), 'time');
  const pick = h('select', { id: 'repeat-pick' }, REPEAT_PICKS.map(([v, t]) => h('option', { value: v, selected: v === draft.pick, text: t })));
  const every = bind(h('input', { type: 'number', id: 'repeat-every', inputmode: 'numeric', min: '1', max: String(MAX_REPEAT), step: '1', value: draft.every, placeholder: 'How many' }), 'every');
  const unit = bind(h('select', { id: 'repeat-unit' }, Object.keys(REPEAT_MAX).map(u => h('option', { value: u, selected: u === draft.unit, text: u }))), 'unit');
  const custom = h('div', { class: 'field-row', id: 'repeat-custom', hidden: draft.pick !== 'custom' }, h('div', {}, h('label', { for: 'repeat-every', class: 'visually-hidden', text: 'Repeat every' }), every), h('div', {}, unit));
  const preview = h('p', { class: 'muted small', id: 'repeat-preview', 'aria-live': 'polite' });
  // Tasks deep dive B2 (m4.12): days and weeks keep their schedule unless this is ticked.
  const afterBox = h('input', { type: 'checkbox', id: 'repeat-after', checked: !!draft.after });
  afterBox.addEventListener('change', () => { draft.after = afterBox.checked; });
  const afterRow = h('label', { class: 'check-row small', for: 'repeat-after', id: 'repeat-after-row' }, afterBox, h('span', { text: ' Count from when I finish it (a haircut, a filter)' }));
  // Build M (m4.17): months and years may keep the weekday ("the second Sunday") instead of the day number.
  const nthBox = h('input', { type: 'checkbox', id: 'repeat-nth', checked: !!draft.nth });
  nthBox.addEventListener('change', () => { draft.nth = nthBox.checked; });
  const nthText = h('span');
  const nthRow = h('label', { class: 'check-row small', for: 'repeat-nth', id: 'repeat-nth-row' }, nthBox, nthText);
  const alert = bind(h('select', { id: 'remind-alert' }, ALERTS.map(([n, t]) => h('option', { value: String(n), selected: n === draft.alert, text: t }))), 'alert', true);
  alert.addEventListener('change', () => rememberAlert(row.id, Number(alert.value)));
  const dayAlert = bind(h('select', { id: 'remind-day-alert' }, DAY_ALERTS.map(([n, t]) => h('option', { value: String(n), selected: n === draft.dayAlert, text: t }))), 'dayAlert', true);
  dayAlert.addEventListener('change', () => rememberDayAlert(row.id, Number(dayAlert.value)));
  const alertLabel = h('label', { for: 'remind-alert', id: 'remind-alert-label', text: 'Alert in Calendar' });
  const dayAlertLabel = h('label', { for: 'remind-day-alert', id: 'remind-day-alert-label', text: 'Remind me in Calendar' });
  const honest = h('p', { class: 'muted small', id: 'remind-honest' });
  const cal = h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'remind-save', onclick: () => saveReminder(row, 'save') });
  const refresh = () => {
    const r = { every: Number(draft.every), unit: draft.unit };
    const ok = String(draft.every || '').trim() !== '' && !validateRepeat(r).length;
    const dayWeek = ok && (r.unit === 'days' || r.unit === 'weeks');
    afterRow.hidden = !dayWeek;
    const after = dayWeek && !!draft.after;
    const dated = !!draft.date && isDateKey(draft.date);
    const monthYear = ok && !!MONTH_UNITS[r.unit] && dated;
    nthRow.hidden = !monthYear;
    if (monthYear) { const w = nthOf(draft.date); nthText.textContent = ` On the ${w.words} each time, not the ${ordinalDay(Number(draft.date.slice(8)))}`; if (draft.nth) r.nth = w.nth; }
    const from = dated && (today <= draft.date || !after) ? draft.date : today;
    // Codex demo 3 (m4.11) and B2 (m4.12): a repeat keeps the task's own date, so the words say which day and the next date.
    preview.textContent = !ok ? '' : !after && dated
      ? repeatLine({ repeat: r, due: { date: draft.date, time: null } }, state.zone, today).replace(' · after this one:', ', even when done late. After this one:') + '.'
      : `${everyText(r).replace(/^e/, 'E')} after it’s done. If done ${from === today ? 'today' : 'on ' + dateLabel(from, state.zone)}, the next one is due ${farLabel(repeatFrom(from, r), today, state.zone)}.`
        + (after && dated ? ' Calendar can’t follow this, so its event won’t repeat: add the next one after each.' : '');
    preview.hidden = !ok;
    const timed = dated && !!draft.time;
    alert.hidden = alertLabel.hidden = !timed;
    dayAlert.hidden = dayAlertLabel.hidden = timed;
    cal.textContent = timed ? `Add to Calendar (alert: ${alertWords(Number(draft.alert) || 0)})` : `Add to Calendar (${dayAlertWords(Number(draft.dayAlert) || 0)})`;
    cal.disabled = !dated;
    honest.textContent = gw('Bead Board can’t alert you by itself. Calendar holds the alert: ') + (dated
      ? 'Save, then tap “Add to Calendar” once and add the event there.' + (ok && !after ? ' Calendar repeats it, and its alert, by itself.' : '') + (timed ? '' : ' With no time it is an all-day event.')
      : 'give it a date to add it to Calendar.');
  };
  afterBox.addEventListener('change', refresh);
  nthBox.addEventListener('change', refresh);
  const note = h('input', { type: 'text', id: 'todo-note', maxlength: String(MAX_TASK_NOTE), value: draft.note || '', placeholder: 'Account number, phone, address, code…', autocomplete: 'off' });
  note.addEventListener('input', () => { draft.note = note.value; });
  pick.addEventListener('change', () => {
    draft.pick = pick.value;
    if (pick.value === '') draft.every = '';
    else if (pick.value !== 'custom') { const [n, u] = pick.value.split(':'); draft.every = n; draft.unit = u; every.value = n; unit.value = u; }
    else if (String(draft.every || '').trim() === '') { draft.every = '2'; every.value = '2'; }
    custom.hidden = pick.value !== 'custom';
    refresh();
  });
  for (const el of [every, unit, date, time, alert, dayAlert]) { el.addEventListener('input', refresh); el.addEventListener('change', refresh); }
  refresh();
  const shows = [...new Set([...SHOW_CHOICES, draft.showDays])].sort((a, b) => a - b);
  const show = bind(h('select', { id: 'todo-show' }, shows.map(n => h('option', { value: String(n), selected: n === draft.showDays, text: n === 0 ? 'On the day' : n === 1 ? '1 day before' : `${n} days before` }))), 'showDays', true);
  const close = () => { ui.remindFor = null; ui.remindDraft = null; ui.rowMsg[row.id] = null; render(); };
  const share = canShareIcs() ? h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'remind-share', text: 'Share Calendar file…', onclick: () => saveReminder(row, 'share') }) : null;
  const more = h('details', { class: 'when-more', id: 'when-more', open: !!ui.whenMoreOpen },
    h('summary', { text: 'More options' }),
    h('label', { for: 'todo-show', text: 'Put it on my To-do list' }), show,
    h('p', { class: 'muted small', text: CLASSIC ? 'With 2 days or more, from that day it shows under Today as “Prepare today”, still with its own date.' : 'With 2 days or more, from that day it’s marked “Prepare today”, still under its own date.' }),
    h('div', { class: 'row-actions' }, share,
      due ? h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'remind-clear', text: 'Remove date', onclick: () => clearReminder(row) }) : null));
  more.addEventListener('toggle', () => { ui.whenMoreOpen = more.open; });
  return h('div', { class: 'todo-panel when-now', 'data-panel': 'remind' },
    h('div', { class: 'field-row' },
      h('div', {}, h('label', { for: 'remind-date', text: 'Date' }), date),
      h('div', {}, h('label', { for: 'remind-time', text: 'Time (optional)' }), time)),
    h('label', { for: 'repeat-pick', text: 'Repeat' }), pick, custom, afterRow, nthRow, preview,
    alertLabel, alert, dayAlertLabel, dayAlert,
    honest,
    h('label', { for: 'todo-note', text: 'Note (optional)' }), note,
    h('div', { class: 'row-actions when-actions' },
      h('button', { class: 'btn', type: 'button', 'data-action': 'when-save', text: 'Save', onclick: () => saveWhen(row) }),
      cal,
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'remind-close', text: 'Close', onclick: close })),
    more);
}

/** Date, time, when it shows, repeat, and the Calendar reminder for one to-do. */
function whenPanel(row, due) {
  if (!CLASSIC) return whenPanelNow(row, due);
  const today = todayKey();
  const draft = ui.remindDraft || (ui.remindDraft = {
    date: due ? due.date : '', time: (due && due.time) || '',
    showDays: Number.isInteger(row.showDays) ? row.showDays : DEFAULT_SHOW_DAYS,
    every: row.repeat ? String(row.repeat.every) : '', unit: row.repeat ? row.repeat.unit : 'days', alert: alertFor(row.id),
  });
  const bind = (el, key, num) => { el.addEventListener('input', () => { draft[key] = num ? Number(el.value) : el.value; }); el.addEventListener('change', () => { draft[key] = num ? Number(el.value) : el.value; }); return el; };
  const date = bind(h('input', { type: 'date', id: 'remind-date', value: draft.date }), 'date');
  const time = bind(h('input', { type: 'time', id: 'remind-time', value: draft.time }), 'time');
  const shows = [...new Set([...SHOW_CHOICES, draft.showDays])].sort((a, b) => a - b);
  const show = bind(h('select', { id: 'todo-show' }, shows.map(n => h('option', { value: String(n), selected: n === draft.showDays, text: n === 0 ? 'On the day' : n === 1 ? '1 day before' : `${n} days before` }))), 'showDays', true);
  const every = bind(h('input', { type: 'number', id: 'repeat-every', inputmode: 'numeric', min: '1', max: String(MAX_REPEAT), step: '1', value: draft.every, placeholder: 'No repeat' }), 'every');
  const unit = bind(h('select', { id: 'repeat-unit' }, Object.keys(REPEAT_MAX).map(u => h('option', { value: u, selected: u === draft.unit, text: u }))), 'unit');
  // "If done today, next due Mar 2": the repeat said as a date, updated while typing.
  const preview = h('p', { class: 'muted small', id: 'repeat-preview', 'aria-live': 'polite' });
  const showPreview = () => {
    const r = { every: Number(draft.every), unit: draft.unit };
    const ok = String(draft.every || '').trim() !== '' && !validateRepeat(r).length;
    // Months and years count from the task's own date, also when it is past (review m4.9 L3).
    const from = draft.date && isDateKey(draft.date) && (today <= draft.date || r.unit === 'months' || r.unit === 'years') ? draft.date : today;
    preview.textContent = ok ? `${everyText(r).replace(/^e/, 'E')} after it’s done. If done ${from === today ? 'today' : 'on ' + dateLabel(from, state.zone)}, the next one is due ${dateLabel(repeatFrom(from, r), state.zone)}.` : '';
    preview.hidden = !ok;
  };
  for (const el of [every, unit, date]) { el.addEventListener('input', showPreview); el.addEventListener('change', showPreview); }
  showPreview();
  const alert = bind(h('select', { id: 'remind-alert' }, ALERTS.map(([n, t]) => h('option', { value: String(n), selected: n === draft.alert, text: t }))), 'alert', true);
  alert.addEventListener('change', () => rememberAlert(row.id, Number(alert.value)));
  const close = () => { ui.remindFor = null; ui.remindDraft = null; ui.rowMsg[row.id] = null; render(); };
  // One clear step: the Calendar alert sits right under the date and time, and its button says
  // which alert it adds. It stands out once there is a date and a time (and after Save).
  const calText = () => (CLASSIC ? 'Get Calendar file' : `Add to Calendar (alert: ${alertWords(Number(draft.alert) || 0)})`);
  const cal = h('button', { class: 'btn', type: 'button', 'data-action': 'remind-save', text: calText(), onclick: () => saveReminder(row, 'save') });
  const calReady = () => { const on = !CLASSIC && !!draft.date && !!draft.time; cal.classList.toggle('btn-glow', on); cal.dataset.ready = String(on); cal.textContent = calText(); };
  for (const el of [date, time, alert]) { el.addEventListener('input', calReady); el.addEventListener('change', calReady); }
  calReady();
  const share = canShareIcs() ? h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'remind-share', text: 'Share Calendar file…', onclick: () => saveReminder(row, 'share') }) : null;
  const calendar = [
    h('label', { for: 'remind-alert', text: CLASSIC ? 'Alert' : 'Alert in Calendar' }), alert,
    h('div', { class: 'row-actions todo-remind-actions' }, cal, share),
  ];
  return h('div', { class: 'todo-panel', 'data-panel': 'remind' },
    h('div', { class: 'field-row' },
      h('div', {}, h('label', { for: 'remind-date', text: 'Date (optional)' }), date),
      h('div', {}, h('label', { for: 'remind-time', text: 'Time (optional)' }), time)),
    ...(CLASSIC ? [] : calendar),
    h('label', { for: 'todo-show', text: CLASSIC ? 'Show it in To-dos' : 'Put it on my To-do list' }), show,
    h('p', { class: 'muted small', text: 'Until then a dated to-do waits in Coming up.' }),
    h('label', { for: 'repeat-every', text: 'Repeat after it’s done: again…' }),
    h('div', { class: 'field-row' }, h('div', {}, every), h('div', {}, unit)),
    h('p', { class: 'muted small', text: '…after I finish it. Leave empty for no repeat.' }),
    preview,
    h('div', { class: 'row-actions' },
      h('button', { class: CLASSIC ? 'btn' : 'btn btn-light', type: 'button', 'data-action': 'when-save', text: 'Save', onclick: () => saveWhen(row) }),
      due ? h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'remind-clear', text: 'Remove date', onclick: () => clearReminder(row) }) : null,
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'remind-close', text: 'Close', onclick: close })),
    CLASSIC ? h('h3', { text: 'Remind me at…' }) : null,
    h('p', { class: 'muted small', id: 'remind-honest', text: CLASSIC ? REMIND_HONEST : REMIND_HONEST_NOW }),
    ...(CLASSIC ? calendar : []));
}

/** Reads the panel. Returns {due, showDays, repeat} or {error}. */
function readWhen() {
  const d = ui.remindDraft || {};
  if (d.date && !isDateKey(d.date)) return { error: 'Pick a date.' };
  if (d.time && !isClockTime(d.time)) return { error: 'Pick a time.' };
  if (d.time && !d.date) return { error: 'Pick a date to go with the time.' };
  let repeat = null;
  if (String(d.every || '').trim() !== '') {
    repeat = { every: Number(d.every), unit: d.unit, ...(!CLASSIC && d.after && REPEAT_UNITS[d.unit] ? { after: true } : {}),
      ...(!CLASSIC && d.nth && MONTH_UNITS[d.unit] && isDateKey(d.date) ? { nth: nthOf(d.date).nth } : {}) };
    if (validateRepeat(repeat).length) return { error: validateRepeat(repeat)[0] };
  }
  if (typeof d.note === 'string' && d.note.trim().length > MAX_TASK_NOTE) return { error: `Keep the note to ${MAX_TASK_NOTE} characters.` };
  return { due: d.date ? { date: d.date, time: d.time || null } : null, showDays: Number.isInteger(d.showDays) ? d.showDays : DEFAULT_SHOW_DAYS, repeat,
    ...(!CLASSIC && typeof d.note === 'string' ? { note: d.note } : {}) };
}

const whereNow = row => {
  const today = todayKey();
  if (!CLASSIC) {
    // Codex demo 3 (m4.11): the receipt names the section it is really in, as the list shows it.
    const k = taskSectionOf(row, today);
    const lead = row.due && !validateDue(row.due).length && Number.isInteger(row.showDays) && row.showDays >= 2 && !preparing(row, today) && row.due.date > today ? showDate(row) : null;
    // m4.33: a task on its advance-notice days stays under its own date, marked "Prepare today".
    return ` It’s under ${taskSectionName(k)} in Tasks${preparing(row, today) ? ', marked “Prepare today”' : ''}.` + (lead ? ` From ${dateLabel(lead, state.zone)} it’s marked “Prepare today”.` : '');
  }
  if (todoReady(row, today)) return '';
  const d = showDate(row);
  return ` It waits in Coming up and shows in To-dos ${d === addDays(today, 1) ? 'tomorrow' : 'on ' + dateLabel(d, state.zone)}.`;
};

async function saveWhen(row) {
  const v = readWhen();
  if (v.error) { ui.rowMsg[row.id] = { text: v.error, error: true }; announce(v.error); render(); return; }
  const saved = await guarded(row.id, () => store.setTodo(row.id, v));
  if (!saved) return;
  ui.remindDraft = null;
  // With a date and a time the panel stays open on the Calendar button: saving alone sets no alert.
  const timed = !CLASSIC && saved.due && saved.due.time;
  if (CLASSIC) {
    ui.remindFor = null;
    const text = 'Saved.' + whereNow(saved);
    ui.rowMsg[row.id] = { text };
    announce(text);
    await reload();
    return;
  }
  // Deep demo fixes 1 and 8: Save closes the panel. A task with a time is offered its Calendar file
  // in the same step (Calendar holds the alert); the short "Saved." goes by itself.
  ui.remindFor = null;
  // m4.12: a date with no time is offered an all-day Calendar reminder too (deep dive 3), unless Calendar already has it.
  const future = saved.due && (timed ? zonedTime(saved.due.date, saved.due.time, state.zone) > now() : saved.due.date >= todayKey());
  if (future && !(saved.cal && !calStale(saved))) ui.calOffer = row.id;
  const text = 'Saved.' + whereNow(saved);
  todoNote(row.id, text, 8000);
  // B3 (m4.12): the task stays in view after Save, wherever it went, with its "Saved." note.
  focusTask(row.id);
  // B4: a new date has the bottom Undo too.
  const before = rowById(row.id);
  if (before && JSON.stringify([before.due, before.repeat, before.showDays, before.note]) !== JSON.stringify([saved.due, saved.repeat, saved.showDays, saved.note]))
    setTaskUndo({ rowId: row.id, kind: 'put-back', before, after: saved.updatedAt, text, pill: `changed ${row.name}` });
  // m4.14 (F): a task newly set to come back every day or two, with no time, is offered as a habit.
  // A time (a daily pill alarm in Calendar) is a good reason to keep a task, so then nothing is asked.
  if (before && !before.repeat && saved.repeat && saved.repeat.unit === 'days' && saved.repeat.every <= 3 && !(saved.due && saved.due.time)) { ui.habitOffer = row.id; ui.calOffer = null; }
  announce(text + (ui.calOffer === row.id ? ' Calendar holds the alert: tap “Add to Calendar” to add it.' : '') + (ui.habitOffer === row.id ? ' This comes back every day or two: it can be a habit instead.' : ''));
  await reload();
}
/**
 * m4.14 (F): the task becomes an ordinary habit of the same name (once a day, or 3 separate days a week
 * for every 2–3 days); the task is removed, so it waits under Removed tasks and can be brought back.
 */
async function makeItAHabit(row) {
  const every = row.repeat ? row.repeat.every : 1;
  const rule = every === 1 ? { beads: 1, perBead: 1, unit: 'times', period: 'day', counting: 'any' } : { beads: 3, perBead: 1, unit: 'days', period: 'week', counting: 'distinct-day' };
  const ok = await guarded(row.id, async () => { const r = await store.addRow({ name: row.name, category: 'Habits', subgroup: null, rule }); await store.setArchived(row.id, true); return r; });
  if (!ok) return;
  ui.habitOffer = null; ui.calOffer = null;
  ui.view = 'focus'; ui.pane = 'habits'; saveTab();
  ui.notice = `${row.name} is a habit now: ${explainRule(rule)} The task waits under Removed tasks.`;
  announce(ui.notice);
  await reload();
  window.scrollTo(0, 0);
}

/** B3 (m4.12): keeps one task open, past "Show more", and scrolls it into view with a short highlight. */
function focusTask(rowId) {
  ui.focusTask = { rowId, until: performance.now() + 6000, scrolled: false };
}
function scrollToFocusTask() {
  const f = ui.focusTask;
  if (!f || f.scrolled) return;
  const el = document.querySelector(`#todo-list [data-todo="${CSS.escape(f.rowId)}"]`);
  if (!el || !el.checkVisibility()) return;
  f.scrolled = true;
  el.dataset.flash = 'true';
  const r = el.getBoundingClientRect();
  if (r.top < 60 || r.bottom > innerHeight - 140) el.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
  setTimeout(() => { if (ui.focusTask === f) ui.focusTask = null; const e = document.querySelector(`#todo-list [data-todo="${CSS.escape(f.rowId)}"]`); if (e) delete e.dataset.flash; }, 2500);
}

/** A short note on a task card that goes by itself (deep demo fix 8: no lingering "Saved." lines). */
const TODO_NOTE_MS = 5000;
function todoNote(rowId, text, ms = TODO_NOTE_MS) {
  ui.rowMsg[rowId] = { text, until: performance.now() + ms };
  setTimeout(() => { const m = ui.rowMsg[rowId]; if (m && m.until && performance.now() >= m.until) { ui.rowMsg[rowId] = null; render(); } }, ms + 40);
}
/** The first to-do of a repeating series: its Calendar event keeps one ID for every later date. */
function seriesRoot(rowId) {
  let id = rowId;
  for (let i = 0; i < 200; i++) {
    const row = state.rows.find(r => r.id === id);
    const from = row && row.spawnedBy ? state.events.find(e => e.id === row.spawnedBy) : null;
    if (!from) return id;
    id = from.rowId;
  }
  return id;
}

/**
 * Makes the Calendar file for the chosen date and time, hands it over (a download, or the
 * share sheet), then saves the panel on the to-do. The file goes first so the phone still
 * treats it as part of the tap.
 */
async function saveReminder(row, how, fromRow = false) {
  ui.calOffer = null;
  ui.calOffers = (ui.calOffers || []).filter(x => x !== row.id);
  // The offer after Save makes the file from the saved task itself (fix 1).
  const v = fromRow ? { due: row.due && !validateDue(row.due).length ? { date: row.due.date, time: row.due.time || null } : null, showDays: Number.isInteger(row.showDays) ? row.showDays : DEFAULT_SHOW_DAYS, repeat: row.repeat || null } : readWhen();
  if (fromRow) ui.remindDraft = { alert: alertFor(row.id), dayAlert: dayAlertFor(row.id) };
  const bad = text => { ui.rowMsg[row.id] = { text, error: true }; announce(text); render(); };
  if (v.error) return bad(v.error);
  if (!CLASSIC && v.due && !v.due.time) return saveAllDay(row, v, how);
  if (!v.due || !v.due.time) return bad('Pick a date and a time for the reminder.');
  if (zonedTime(v.due.date, v.due.time, state.zone) <= now()) return bad('Pick a time that hasn’t passed yet.');
  const prev = row.due && !validateDue(row.due).length ? row.due : null;
  // A time the clocks skip moves forward; the to-do and the file then show the same real time.
  const probe = buildIcs({ uid: 'x', title: row.name, date: v.due.date, time: v.due.time, zone: state.zone, now: now() });
  const next = { date: probe.wallDate, time: probe.wallTime };
  const sequence = prev ? (prev.seq || 0) + (prev.date === next.date && prev.time === next.time ? 0 : 1) : 0;
  const alertMinutes = Number((ui.remindDraft || {}).alert) || 0;
  // Fix 1: a repeating task writes its repeat into the file, so Calendar repeats the event and its alert.
  // The day of the month comes from the task's own repeat when it has one.
  // B2 (m4.12): a repeat counted from when it is finished can't be followed by Calendar, so the file holds this date only.
  const repeat = v.repeat && !countsFromDone(v.repeat) ? { every: v.repeat.every, unit: v.repeat.unit, ...(row.repeat && row.repeat.unit === v.repeat.unit && Number.isInteger(row.repeat.day) ? { day: row.repeat.day } : {}), ...(validNth(v.repeat.nth) ? { nth: v.repeat.nth } : {}) } : null;
  // Every date of a repeating series is one Calendar event, so adding a later one updates it.
  const uid = `${CLASSIC || !repeat ? row.id : seriesRoot(row.id)}@bead-board`;
  const noteText = !CLASSIC ? (typeof v.note === 'string' ? v.note.trim() : row.note || '') : '';
  const ics = buildIcs({ uid, title: row.name, date: next.date, time: next.time, zone: state.zone, now: now(), sequence, alertMinutes, repeat: CLASSIC ? null : repeat, note: noteText });
  const name = icsFileName(row.name);
  const blob = new Blob([ics.text], { type: 'text/calendar;charset=utf-8' });
  // The wording never promises an alert: it asks the user to check the event in Calendar.
  const checkAlert = ' Then check the “Alert” line on the event in Calendar.';
  let handed = `Open ${name} and tap “Add to Calendar”.` + checkAlert;
  let made = true;
  rememberAlert(row.id, alertMinutes);
  if (how === 'share') {
    try { await navigator.share({ files: [new File([blob], name, { type: 'text/calendar' })], title: row.name }); handed = 'Choose Calendar, or open the file and tap “Add to Calendar”.' + checkAlert; }
    catch (e) { made = false; handed = e && e.name === 'AbortError' ? 'The Calendar file wasn’t shared, so there is no alert yet.' : (CLASSIC ? 'Sharing didn’t work here. Use “Get Calendar file” instead.' : 'Sharing didn’t work here. Use “Add to Calendar” instead.'); }
  } else {
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: name, hidden: true });
    document.body.append(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
  }
  const saved = await guarded(row.id, () => store.setTodo(row.id, { ...v, due: next }));
  if (!saved) return;
  // B5 (m4.12): the task remembers what Calendar was given, so the card can say "In Calendar" and see when it is out of date.
  if (!CLASSIC && made) { await guarded(row.id, () => store.setTodoCal(row.id, calSnapshot(saved))); }
  // A7: a receipt that repeats what the file holds: the to-do, its date and time, and the alert.
  const repeats = !CLASSIC && repeat && /^RRULE:/m.test(ics.text) ? ` · repeats ${everyText(repeat)}` : '';
  // Tasks deep dive (m4.12, simplify): the Calendar receipt is one short line in the current look.
  const text = CLASSIC
    ? (made ? `Calendar file created · ${row.name} · ${dueLabel(saved.due, state.zone)} · alert ${alertWords(alertInFile(ics.text) ?? alertMinutes)}${repeats}. ` : `Due ${dueLabel(saved.due, state.zone)}. `) + gw`${handed} Bead Board itself won’t alert you.` + whereNow(saved)
    : made ? `Calendar file created · ${row.name} · ${dueLabel(saved.due, state.zone)} · alert ${alertWords(alertInFile(ics.text) ?? alertMinutes)}${repeats}. ${how === 'share' ? 'Choose Calendar, then check its Alert line.' : 'Open it and tap “Add to Calendar”, then check its Alert line.'}`
      : `${handed}`;
  ui.remindDraft = null;
  if (!CLASSIC) ui.remindFor = null;
  if (CLASSIC) ui.rowMsg[row.id] = { text }; else { todoNote(row.id, text, made ? 12000 : 8000); focusTask(row.id); }
  announce(text);
  await reload();
}

/** Tasks deep dive 3 (m4.12): a dated task with no time becomes an all-day Calendar event, its alert at 9 AM. */
async function saveAllDay(row, v, how) {
  const bad = text => { ui.rowMsg[row.id] = { text, error: true }; announce(text); render(); };
  if (v.due.date < todayKey()) return bad('Pick a date from today on.');
  const prev = row.due && !validateDue(row.due).length ? row.due : null;
  const sequence = prev ? (prev.seq || 0) + (prev.date === v.due.date && !prev.time ? 0 : 1) : 0;
  const days = Number((ui.remindDraft || {}).dayAlert) || 0;
  const repeat = v.repeat && !countsFromDone(v.repeat) ? { every: v.repeat.every, unit: v.repeat.unit, ...(row.repeat && row.repeat.unit === v.repeat.unit && Number.isInteger(row.repeat.day) ? { day: row.repeat.day } : {}), ...(validNth(v.repeat.nth) ? { nth: v.repeat.nth } : {}) } : null;
  const uid = `${!repeat ? row.id : seriesRoot(row.id)}@bead-board`;
  const noteText = typeof v.note === 'string' ? v.note.trim() : row.note || '';
  const ics = buildAllDayIcs({ uid, title: row.name, date: v.due.date, now: now(), sequence, alertDays: days, repeat, note: noteText });
  const name = icsFileName(row.name);
  const blob = new Blob([ics.text], { type: 'text/calendar;charset=utf-8' });
  rememberDayAlert(row.id, days);
  let made = true, handed = '';
  if (how === 'share') {
    try { await navigator.share({ files: [new File([blob], name, { type: 'text/calendar' })], title: row.name }); }
    catch (e) { made = false; handed = e && e.name === 'AbortError' ? 'The Calendar file wasn’t shared, so there is no alert yet.' : 'Sharing didn’t work here. Use “Add to Calendar” instead.'; }
  } else {
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: name, hidden: true });
    document.body.append(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
  }
  ui.calOffer = null;
  const saved = await guarded(row.id, () => store.setTodo(row.id, { ...v, due: { date: v.due.date, time: null } }));
  if (!saved) return;
  if (made) await guarded(row.id, () => store.setTodoCal(row.id, calSnapshot(saved)));
  const repeats = repeat ? ` · repeats ${everyText(repeat)}` : '';
  const text = made ? `Calendar file created · ${row.name} · ${farLabel(saved.due.date, todayKey(), state.zone)}, all day · ${dayAlertWords(days)}${repeats}. ${how === 'share' ? 'Choose Calendar, then check its Alert line.' : 'Open it and tap “Add to Calendar”, then check its Alert line.'}` : handed;
  ui.remindDraft = null; ui.remindFor = null;
  todoNote(row.id, text, made ? 12000 : 8000);
  focusTask(row.id);
  announce(text);
  await reload();
}

async function clearReminder(row) {
  if (!(await guarded(row.id, () => store.setTodo(row.id, { due: null })))) return;
  ui.remindFor = null; ui.remindDraft = null; ui.calOffer = null;
  todoNote(row.id, 'Date removed. If you added it to Calendar, delete it there too.', 8000);
  await reload();
}

/** "Tomorrow": out of the list until tomorrow, with an Undo. No count, no mark against it. */
const wallClock = () => { const p = partsIn(now(), state.zone); return `${String(p.H).padStart(2, '0')}:${String(p.M).padStart(2, '0')}`; };
/** The time "Tonight" would set now, or null after the evening cut-off. */
const tonightAt = () => tonightTime(wallClock());
const clockLabel = hhmm => { const [H, M] = hhmm.split(':').map(Number); return `${(H % 12) || 12}:${String(M).padStart(2, '0')} ${H < 12 ? 'AM' : 'PM'}`; };

/** Gives a task today's date and this evening's time; the time shows on the task and changes with one tap. */
async function tonight(row) {
  const time = tonightAt();
  if (!time) {
    // Review m4.6 N3: opened before 8:30 PM and tapped after it: say why nothing changed.
    ui.rowMsg[row.id] = { text: 'Too late for tonight — use Tomorrow.' };
    announce(ui.rowMsg[row.id].text);
    render();
    return;
  }
  if (!(await guarded(row.id, () => store.setTodo(row.id, { due: { date: todayKey(), time } }, { keepRepeatDate: true })))) return;
  const text = `${row.name}: tonight at ${clockLabel(time)}. Tap the time to change it.` + (row.due && row.due.time ? ' A Calendar reminder you added keeps its old time.' : '');
  ui.todoMore = null; ui.remindFor = null; ui.remindDraft = null; ui.moved = null;
  if (CLASSIC) ui.rowMsg[row.id] = { text }; else todoNote(row.id, text, 8000);
  announce(text);
  await reload();
}

async function tomorrow(row) {
  const res = await guarded(row.id, () => store.moveTomorrow(row.id));
  if (!res) return;
  const dateMoved = res.row.due && (!row.due || row.due.date !== res.row.due.date);
  // Codex demo 3 (m4.11): the receipt names the new date; an undated task now gets tomorrow's date too.
  const text = CLASSIC ? `${row.name} moved to tomorrow.` + (dateMoved ? ' Its date is now tomorrow too.' + (res.row.due.time ? ' A Calendar reminder you added stays where it was.' : '') : '')
    : dateMoved ? `${row.name} moved to tomorrow, ${dateLabel(res.move.to, state.zone)}. It will be under Today then.` + (row.due && res.row.due.time ? ' A Calendar reminder you added stays where it was.' : '')
    : `${row.name} is out of the list until tomorrow. It stays due ${dateLabel(res.row.due.date, state.zone)}.`;
  ui.todoMore = null; ui.remindFor = null; ui.remindDraft = null; ui.rowMsg[row.id] = null; ui.notice = '';
  setTaskUndo({ rowId: row.id, kind: 'tomorrow', moveId: res.move.id, text, pill: `moved ${row.name}` });
  announce(text);
  await reload();
}

async function undoTomorrow() {
  const m = ui.moved;
  ui.moved = null;
  if (!m) return;
  if (m.kind === 'remove') { const row = rowById(m.rowId); if (row && row.archived) await archive(row, false); else render(); return; }
  if (m.kind === 'put-back') {
    const back = await guarded(null, () => store.putTodoBack(m.before, m.after).then(r => r || false));
    if (back === undefined) return;
    ui.notice = back ? `${back.name} is back as it was.` : 'That change can no longer be undone.';
    announce(ui.notice);
    await reload();
    return;
  }
  const back = await guarded(null, () => store.undoMove(m.rowId, m.moveId).then(r => r || false));
  if (back === undefined) return;
  ui.notice = back ? `${back.name} is back in today’s to-dos.` : 'That move can no longer be undone.';
  announce(ui.notice);
  await reload();
}

/** Send a to-do to someone as plain text with a link. One-way: nothing is synced back. */
async function sendTask(row) {
  const text = taskMessage(location.origin + location.pathname, row, state.zone);
  let msg = '';
  let shared = false;
  if (typeof navigator.share === 'function' && !window.__bbNoShare) {
    try { await navigator.share({ text }); shared = true; msg = 'Handed to the share sheet. Your to-do stays as it is; later changes aren’t shared.'; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  if (!shared) {
    try { await navigator.clipboard.writeText(text); msg = 'Copied. Paste it into a message. Your to-do stays as it is; later changes aren’t shared.'; }
    catch { prompt('Copy this and send it:', text); }
  }
  if (msg) { if (CLASSIC) ui.rowMsg[row.id] = { text: msg }; else todoNote(row.id, msg, 8000); announce(msg); render(); }
}

// A task someone sent arrives in the link after "#". It is shown as plain text and added
// only when Add is tapped.
let incomingTask = null;
function checkIncoming(text, fromLink) {
  const res = readTaskLink(text);
  if (!res) return false;
  if (fromLink) { try { history.replaceState(null, '', location.pathname + location.search); } catch { /* keep going */ } }
  if (!res.ok) {
    ui.notice = 'That link doesn’t hold a task this app can read. Nothing was added.';
    announce(ui.notice);
    render();
    return true;
  }
  // Something else is open: keep the task and ask as soon as it closes (review K3).
  if (document.querySelector('dialog[open]')) { waitingTask = res.task; return true; }
  askIncoming(res.task);
  return true;
}
let waitingTask = null;
function askIncoming(task) {
  incomingTask = task;
  $('incoming-name').textContent = task.title;
  $('incoming-when').textContent = task.due ? `Due ${dueLabel(task.due, state.zone)}` : 'No date';
  $('incoming').showModal();
}
/** Called whenever a dialog closes: ask about a task that arrived while it was open. */
function askWaiting() {
  if (!waitingTask || document.querySelector('dialog[open]')) return;
  const task = waitingTask;
  waitingTask = null;
  askIncoming(task);
}

async function addIncoming() {
  const task = incomingTask;
  incomingTask = null;
  $('incoming').close();
  if (!task) return;
  let row;
  try { row = await store.addTodo(task.title, { due: task.due }); }
  catch { ui.notice = store.closed ? 'A newer version is ready. Reloading…' : 'Not saved. Try again.'; render(); return; }
  ui.view = 'focus'; ui.pane = 'tasks';
  await reload();
  ui.notice = `Added: ${row.name}.` + (CLASSIC ? (todoReady(row, todayKey()) ? '' : ' It’s in Coming up.') : whereNow(row));
  announce(ui.notice);
  render();
}

async function renameTodo(row, typed) {
  // Deep demo fix 8: the current look renames in a field on the card, not a browser pop-up.
  ui.renameDraft = null;
  if (!CLASSIC && typed === undefined) { ui.todoMore = null; ui.renameFor = row.id; ui.rowMsg[row.id] = null; render(); const f = $('rename-input'); if (f) { f.focus(); f.select(); } return; }
  const name = typed !== undefined ? typed : prompt('Rename this to-do', row.name);
  if (name === null || name.trim() === row.name) { ui.renameFor = null; render(); return; }
  if (!name.trim() || name.trim().length > MAX_TODO_TITLE) {
    ui.rowMsg[row.id] = { text: `Give it a title of ${MAX_TODO_TITLE} characters or fewer.`, error: true };
    render();
    return;
  }
  if (!(await guarded(row.id, () => store.setTodo(row.id, { name })))) return;
  ui.todoMore = null; ui.renameFor = null;
  const text = 'Renamed.' + (row.due ? ' A Calendar reminder you already added keeps its old name.' : '');
  if (CLASSIC) ui.rowMsg[row.id] = { text }; else todoNote(row.id, text, row.due ? 8000 : TODO_NOTE_MS);
  await reload();
}
/** The rename field on a task card. */
function renameBox(row) {
  const input = h('input', { type: 'text', id: 'rename-input', maxlength: String(MAX_TODO_TITLE), value: ui.renameDraft !== undefined && ui.renameDraft !== null ? ui.renameDraft : row.name, autocomplete: 'off', 'aria-label': `New name for ${row.name}` });
  // A redraw while typing keeps what was typed, and the place in it.
  input.addEventListener('input', () => { ui.renameDraft = input.value; });
  if (ui.renameDraft !== undefined && ui.renameDraft !== null) setTimeout(() => { if (document.activeElement === document.body) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); } }, 0);
  const form = h('form', { class: 'todo-panel rename-box', 'data-panel': 'rename', novalidate: true },
    input,
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn', type: 'submit', 'data-action': 'rename-save', text: 'Save name' }),
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'rename-cancel', text: 'Cancel', onclick: () => { ui.renameFor = null; ui.rowMsg[row.id] = null; render(); } })));
  form.addEventListener('submit', e => { e.preventDefault(); renameTodo(row, input.value); });
  return form;
}

let addingTodo = false;
async function addTodo(e) {
  e.preventDefault();
  if (addingTodo) return;
  const input = $('todo-title');
  const err = $('todo-error');
  err.textContent = '';
  // A pasted task link (or a whole pasted message holding one) asks before adding.
  if (checkIncoming(input.value, false)) { input.value = ''; return; }
  const title = input.value.trim();
  if (!title) { err.textContent = 'Type what needs doing first.'; input.focus(); return; }
  addingTodo = true;
  let row;
  try { row = await store.addTodo(title); }
  catch (ex) { err.textContent = ex.code === 'invalid' ? ex.message : store.closed ? 'A newer version is ready. Reloading…' : 'Not saved. Try again.'; return; }
  finally { addingTodo = false; }
  input.value = '';
  ui.notice = '';
  // Codex demo 3 (m4.11): the new task's date choices sit right by the add box, so it needn't be found again.
  if (!CLASSIC) ui.justAdded = row.id;
  announce(`Added to your to-dos: ${row.name}.`);
  await reload();
}

/** Codex demo 3 (m4.11): "Added: X · Set date · Tonight · Tomorrow", under the add box, for the task just added. */
function renderJustAdded() {
  let el = $('todo-added');
  const row = ui.justAdded && rowById(ui.justAdded);
  const st = row && stateOf(row.id);
  if (CLASSIC || !row || row.archived || !st || st.reached || ui.remindFor === row.id) { if (el) el.remove(); if (!row || row.archived || (st && st.reached)) ui.justAdded = null; return; }
  if (!el) { el = h('div', { class: 'todo-added', id: 'todo-added', role: 'group', 'aria-label': `Date for ${row.name}` }); $('todo-add').after(el); }
  const done = () => { ui.justAdded = null; };
  el.replaceChildren(
    h('span', { class: 'todo-added-name', text: `Added: ${row.name}` + (row.due && !validateDue(row.due).length ? ` · ${whenText(row, todayKey(), state.zone)}` : '') }),
    h('span', { class: 'todo-added-actions' },
      h('button', { class: 'link-btn', type: 'button', 'data-action': 'added-date', text: 'Set date', onclick: () => { done(); ui.todoMore = null; ui.remindDraft = null; ui.remindFor = row.id; render(); document.querySelector(`[data-todo="${row.id}"]`)?.scrollIntoView({ block: 'center' }); } }),
      tonightAt() ? h('button', { class: 'link-btn', type: 'button', 'data-action': 'added-tonight', text: 'Tonight', onclick: () => { done(); tonight(row); } }) : null,
      h('button', { class: 'link-btn', type: 'button', 'data-action': 'added-tomorrow', text: 'Tomorrow', onclick: () => { done(); tomorrow(row); } }),
      h('button', { class: 'link-btn', type: 'button', 'data-action': 'added-close', 'aria-label': 'Close', text: '✕', onclick: () => { done(); render(); } })));
}

const BEADS_STAY = gw('Your beads and history stay. Only this list gets shorter.');

/**
 * The Done list: finished to-dos, newest first, collapsed until opened. "Remove" and "Clear
 * all done" only take entries off this list (a mark on the to-do); logs, beads, badges and
 * history are not touched. "Bring back" puts a fresh copy on the to-do list.
 */
function doneSection(done = doneTodos(states, state.events)) {
  if (!done.length) return [];
  // Deep demo fix 9: the newest 10, then "Show more" (10 at a time).
  const shown = done.slice(0, CLASSIC ? 30 : ui.doneShown || DONE_SHOWN);
  const hide = async (ids, question, said) => {
    if (!confirm(`${question}\n\n${BEADS_STAY}`)) return;
    if ((await guarded(null, () => store.hideDone(ids))) === undefined) return;
    ui.notice = said;
    announce(said);
    await reload();
  };
  const back = async row => {
    const res = await guarded(null, () => store.bringBack(row.id));
    if (!res) return;
    ui.notice = res.already ? `${row.name} is already on your to-dos.` : gw`${row.name} is back on your to-dos. The finished one stays done, and your beads stay.`;
    announce(ui.notice);
    await reload();
  };
  return [
    h('button', { class: 'group-toggle', type: 'button', id: 'todos-done-toggle', 'aria-expanded': String(!!ui.todosDoneOpen), 'aria-controls': 'todos-done-list',
      onclick: () => { ui.todosDoneOpen = !ui.todosDoneOpen; render(); } }, h('span', { text: CLASSIC ? `Done to-dos (${done.length})` : `Done (${done.length})` })),
    h('div', { id: 'todos-done-list', hidden: !ui.todosDoneOpen }, shown.map(({ state: s, log }) =>
      h('article', { class: 'row-card todo-done-row', 'data-todo-done': s.row.id, 'data-name': s.row.name },
        h('p', { class: 'row-name', text: s.row.name }),
        h('p', { class: 'row-progress done', text: log ? `Done ${instantLabel(log.atMs ?? Date.parse(log.at), state.zone)}` : 'Done' }),
        h('div', { class: 'row-actions' },
          // A repeating to-do has already scheduled its next one, so there is nothing to bring back.
          s.row.repeat ? null : h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'bring-back', 'aria-label': `Bring back ${s.row.name}`, text: 'Bring back', onclick: () => back(s.row) }),
          h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'history', text: 'History', onclick: () => openHistory(s.row) }),
          h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'done-remove', 'aria-label': `Remove ${s.row.name} from the Done list`, text: 'Remove',
            onclick: () => hide([s.row.id], `Remove “${s.row.name}” from the Done list?`, gw`${s.row.name} removed from the Done list. Your beads stay.`) })))),
      done.length > shown.length ? (CLASSIC ? h('p', { class: 'muted small', text: `Showing the newest ${shown.length} of ${done.length}.` })
        : h('button', { class: 'link-btn show-more', type: 'button', id: 'todos-done-more', text: `Show more (${shown.length} of ${done.length} shown)`, onclick: () => { ui.doneShown = shown.length + DONE_SHOWN; render(); } })) : null,
      h('div', { class: 'row-actions' }, h('button', { class: 'btn btn-light', type: 'button', id: 'todos-done-clear', text: 'Clear all done',
        onclick: () => hide(done.map(d => d.state.row.id), `Clear all ${done.length} done ${done.length === 1 ? 'to-do' : 'to-dos'} from this list?`, gw('Done list cleared. Your beads stay.')) }))),
  ];
}

// ---------- corrections on a row ----------
const PERIOD_NOW = { day: ' today', week: ' this week', month: ' this month', quarter: ' this quarter', once: '' };

/**
 * "Remove last log" and "Reset to zero" for the row's current period. The confirm states the
 * change ("Push-ups today: 35 → 30 reps"). Nothing is deleted: the store records a reversal
 * for each log, so History shows it and the rewards follow.
 */
async function correctRow(st, kind) {
  const row = st.row, rule = st.rule;
  if (!st.started) return;
  const logs = liveEntries(state.events, row.id, st.rev.revision, st.period.key);
  if (!logs.length) return;
  const last = logs[logs.length - 1];
  // What is shown counts the extras too; an extra is the last thing logged, so it goes first.
  const shown = st.total + (st.extra || 0);
  const after = kind === 'reset' ? 0 : shown - last.amount;
  const what = `${row.name}${PERIOD_NOW[rule.period]}: ${shown} → ${after} ${st.items ? 'done' : unitWord(rule.unit, after)}`;
  const lastText = last.type === 'extra' ? `+${last.amount} ${unitWord(last.unit, last.amount)} extra` : last.item !== undefined ? `the tick on ${itemNameOf(last, row)}` : last.unit === 'days' ? 'the day counted' : `+${last.amount} ${unitWord(last.unit, last.amount)}`;
  const text = kind === 'reset'
    ? `Reset to zero?\n\n${what}\n\nThis takes back ${logs.length} ${logs.length === 1 ? 'log' : 'logs'} from this period only. Earlier periods are not touched, and History keeps a record.`
    : `Remove the last log?\n\n${what}\n\nThis takes back ${lastText} from ${instantLabel(last.atMs ?? Date.parse(last.at), state.zone)}. History keeps a record.`;
  if (!confirm(text)) return;
  const res = await guarded(row.id, () => store.correct(row.id, { actionId: newId(), kind, expectedTotal: st.total, expectedLast: last.id, expectedLogs: logs.length }));
  if (!res) return;
  ui.moreFor = null;
  ui.notice = '';
  if (res.status === 'committed') {
    const said = `${kind === 'reset' ? 'Reset' : 'Removed'}. ${row.name}${PERIOD_NOW[rule.period]}: ${progressText(res.after, rule, res.extraAfter || 0)}.`;
    ui.rowMsg[row.id] = { text: said };
    announce(said);
  } else {
    ui.rowMsg[row.id] = { text: res.reason || 'Nothing was changed.', error: true };
    announce(ui.rowMsg[row.id].text);
  }
  await reload();
}

/** The To-dos group on the Board: open to-dos, Coming up, then the finished ones (kept for their history). */
function boardTodos() {
  const today = todayKey();
  const open = readyTodos(states, today);
  const coming = comingUp(states, today);
  const done = doneTodos(states, state.events);
  if (!open.length && !coming.length && !done.length) return null;
  const isOpen = !(state.kv.collapsed || {})[TODOS_LABEL];
  const body = h('div', { id: 'cat-todos', hidden: !isOpen }, open.map(s => todoCard(s, false)),
    !open.length && !coming.length ? h('p', { class: 'muted', text: 'No open to-dos. Add one from Focus.' }) : null,
    coming.length ? h('h3', { id: 'board-coming-title', text: `${COMING_LABEL} (${coming.length})` }) : null,
    coming.map(s => todoCard(s, true)));
  body.append(...doneSection(done));
  return h('section', { class: 'category', 'data-category': TODOS_LABEL },
    h('button', { class: 'group-toggle', type: 'button', 'aria-expanded': String(isOpen), 'aria-controls': 'cat-todos', 'data-category': TODOS_LABEL,
      onclick: () => toggleCategory(TODOS_LABEL) }, h('span', { text: `${TODOS_LABEL} (${open.length + coming.length})` })),
    body);
}

// ---------- starter packs ----------
// A pack is a list of suggestions. The preview shows every row, to-do and routine with a
// tick box; nothing is added until "Add" is tapped, and names already on the board are
// flagged and left alone. What is added is ordinary rows, to-dos and routines.
let packView = null; // null = the list of packs; else {pack, level, ticked:Set, dates:{}}
let packStack = [];   // m4.31: the packs a "Goes well with" link was followed from (memory only)
let packListTop = 0;  // m4.31: where the list of packs was scrolled to, for Back
// Which packs the list shows (m4.13, build D): all, one side ('habit' or 'task'), or one group ('home').
let packFilter = {};
const itemKey = it => `${it.kind}:${it.name}`;

function openPacks(filter = {}) {
  packView = null;
  packStack = []; packListTop = 0;
  packFilter = CLASSIC ? {} : filter;
  renderPacks();
  if (!$('packs').open) $('packs').showModal();
}

function choosePack(pack, only = null, from = null) {
  if (!pack) return;
  const have = onBoard(state.rows, state.events, state.kv.routines, CLASSIC ? [] : datesOf());
  // m4.27 (fresh-eyes 3, 9): the visits that matter most are ticked too (Dentist and Annual checkup, Vet checkup,
  // Well-child checkup); without a date one is added as "Book …", as the sheet says.
  let on = pack.items.filter(it => it.on && !isOnBoard(it, have) && !hasSeparate(it, have));
  // Build E (m4.13): at most three are ticked for you, so a new board starts small.
  if (!CLASSIC) on = on.slice(0, MAX_TICKED);
  // m4.14 (G): from a nudge, only the item it named is ticked.
  if (only) on = pack.items.filter(it => it.name === only && !isOnBoard(it, have));
  // m4.31 (Codex fresh eyes 3, PM): a medicine check-off already on the board ("Vitamins or medicine") is said
  // in Medication, and Morning medicine is not ticked for you, so the same dose is never logged twice.
  const med = !CLASSIC && pack.key === 'medication' ? state.rows.find(r => !r.archived && !r.todo && /medic/i.test(r.name) && !pack.items.some(it => nameKey(it.name) === nameKey(r.name))) : null;
  if (med) on = on.filter(it => it.name !== 'Morning medicine');
  // m4.14 (J): a seasonal job (or the tax papers) starts with its suggested date in the box; change or clear it.
  const dates = {};
  if (!CLASSIC) for (const it of pack.items) { const d = suggestedDate(it, todayKey()); if (d && !isOnBoard(it, have)) dates[it.name] = d; }
  // m4.31 (Codex fresh eyes 6, PM): "Goes well with" keeps the pack it came from (ticks, dates, typing) in
  // memory only, so Back returns to it. Opening a pack from the list starts afresh. Nothing is saved.
  if (from) packStack.push(from); else packStack = [];
  // m4.31 (Codex fresh eyes 1, PM): the list's place is kept for Back; the pack itself opens at its top.
  if (!packView) packListTop = sheetTop();
  packView = { pack, level: DEFAULT_LEVEL, dates, times: {}, builds: {}, ticked: new Set(on.map(itemKey)), medHave: med ? med.name : null };
  renderPacks();
  setSheetTop(0);
}
// The pack sheet scrolls inside the dialog (and, on some phones, its body); both are read and set.
const sheetTop = () => Math.max($('packs').scrollTop || 0, $('packs-body').scrollTop || 0);
const setSheetTop = y => { $('packs').scrollTop = y; $('packs-body').scrollTop = y; };

/** m4.14 (G): the one follow-up after a pack is added, such as "Also keep track of refills?". */
function renderPackNudge(showSetup) {
  let box = $('pack-nudge');
  if (!box) { box = h('div', { id: 'pack-nudge', class: 'pack-nudge', role: 'status', hidden: true }); $('notice').after(box); }
  const n = ui.packNudge;
  box.hidden = CLASSIC || showSetup || !n || ui.view !== 'focus';
  if (box.hidden) { box.replaceChildren(); return; }
  const pack = packByKey(n.pack);
  box.replaceChildren(h('p', { class: 'small', text: n.ask }),
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'nudge-add', text: `Add “${n.item}” as a task`, onclick: () => { ui.packNudge = null; render(); openPacks(); choosePack(pack, n.item); } }),
      h('button', { class: 'link-btn', type: 'button', 'data-action': 'nudge-no', text: 'No thanks', onclick: () => { ui.packNudge = null; render(); } })));
}

const PACK_SIDES = [['habit', 'Habits: things you do often'], ['task', 'Tasks: things you must not forget']];
const packButton = p => (CLASSIC ? h('button', { class: 'pick', type: 'button', 'data-pack': p.key, onclick: () => choosePack(p) },
  h('span', { text: p.name }), h('small', { text: p.about }))
  : h('button', { class: 'pick pick-art', type: 'button', 'data-pack': p.key, onclick: () => choosePack(p) },
    h('span', { text: p.name }), h('small', { text: p.good || p.about }), PACK_ART[p.key] ? artPic(PACK_ART[p.key], 112, '', 'pack-pic') : null));
/** The list of packs: in the new look, habits and tasks in two groups (or the one side or group asked for). */
function packList() {
  if (CLASSIC) return PACKS.map(packButton);
  const f = packFilter;
  const shown = PACKS.filter(p => (!f.side || p.side === f.side) && (!f.group || p.group === f.group));
  const kids = [];
  for (const [side, title] of PACK_SIDES) {
    const list = shown.filter(p => p.side === side);
    if (!list.length) continue;
    if (!f.side && !f.group) kids.push(h('h3', { class: 'pack-side', 'data-side': side, text: title }));
    kids.push(...list.map(packButton));
  }
  if (f.side || f.group) kids.push(h('button', { class: 'link-btn', type: 'button', id: 'packs-all', text: 'See all starter packs', onclick: () => openPacks() }));
  return kids;
}

/** What "Add" would add right now: {sel, counts, have}. */
function packPlan() {
  const v = packView;
  // m4.25 (F06): titles in Dates count too, so a birthday already there says so.
  const have = onBoard(state.rows, state.events, state.kv.routines, CLASSIC ? [] : datesOf());
  const sel = packSelection(v.pack, v.level, v.ticked, v.dates, have, CLASSIC ? {} : v.builds, CLASSIC ? {} : v.times || {}, { today: todayKey(), who: v.who || '', unsure: v.unsure || {} });
  // m4.27: why Add can't go yet, in the order shown (the button says the first one).
  const wait = [];
  if (!CLASSIC) for (const it of v.pack.items) {
    if (it.kind === 'todo' && it.dueDay && v.ticked.has(itemKey(it)) && !isOnBoard(it, have) && !v.dates[it.name] && !(v.unsure || {})[it.name]) wait.push(`Pick a ${it.dueDay.toLowerCase()} for “${it.name}”`);
    // m4.31 (Codex fresh eyes 2): a renewal needs its expiry date or "Not sure yet"; a return needs its last day.
    if (it.kind === 'todo' && it.expires && it.find && v.ticked.has(itemKey(it)) && !isOnBoard(namedItem(it, v.pack.askName ? v.who || '' : ''), have) && !v.dates[it.name] && !(v.unsure || {})[it.name]) wait.push(`Pick when “${it.name}” expires, or Not sure yet`);
    if (it.kind === 'todo' && it.needBy && v.ticked.has(itemKey(it)) && !isOnBoard(it, have) && !v.dates[it.name]) wait.push(`Pick the last day for “${it.name}”`);
  }
  // m4.26 (pack sweep P2, Bills): "Add another" adds the same bill under its own name ("Credit card (Visa)").
  // m4.27 (fresh-eyes 1): it needs its due day too.
  if (!CLASSIC) for (const [name, m] of Object.entries(v.more || {})) {
    const it = v.pack.items.find(x => x.kind === 'todo' && x.another && x.name === name);
    const title = it && anotherTitle(it, m.which);
    if (!title || sel.todos.some(t => nameKey(t.name) === nameKey(title)) || have.todos.has(nameKey(title))) continue;
    if (!m.date) { wait.push(`Pick a due day for “${title}”`); continue; }
    sel.todos.push(...packSelection({ ...v.pack, askName: null, items: [{ ...it, name: title, aka: undefined, on: true }] }, v.level, new Set([`todo:${title}`]),
      { [title]: m.date }, have, {}, {}, { today: todayKey() }).todos);
  }
  // m4.27 (fresh-eyes 3): Appointments' "Something else" is added by the same Add button as the ticked ones.
  const typed = !CLASSIC && v.pack.key === 'appointments' ? typedAppointment(v, have, sel) : null;
  if (typed && typed.wait) wait.push(typed.wait);
  else if (typed && typed.todo) sel.todos.push(typed.todo);
  // R3-G2 W1: Cutting back's "Your own" habit is added by the same button too.
  const own = CLASSIC ? null : ownRow(v.pack, v.own || '', have, sel);
  if (own && own.wait) wait.push(own.wait);
  else if (own && own.row) sel.rows.push(own.row);
  // A routine needs at least one of its rows on the board (already there, or ticked now).
  const coming = new Set([...have.rows.keys(), ...sel.rows.map(r => nameKey(r.name))]);
  const stepNames = it => it.rowNames.filter(n => coming.has(nameKey(n)));
  const steps = it => stepNames(it).length;
  sel.routines = sel.routines.filter(r => steps(r) > 0);
  return { sel, have, steps, stepNames, wait };
}
/** m4.27: the typed appointment as a task to add ({todo}), what it still needs ({wait}), or null when nothing is typed. */
function typedAppointment(v, have, sel) {
  const a = v.appt || {};
  const name = cleanTitle(a.name || '');
  if (!name && !a.date && !a.time && !a.repeat) return null;
  if (!name) return { wait: 'Type what the appointment is' };
  if (!isDateKey(a.date || '')) return { wait: `Pick a date for “${name}”` };
  if (a.time && !isClockTime(a.time)) return { wait: 'Pick a time, or leave it empty' };
  if (have.todos.has(nameKey(name)) || sel.todos.some(t => nameKey(t.name) === nameKey(name))) return { wait: `“${name}” is already on your board` };
  const [every, unit] = a.repeat ? a.repeat.split(':') : [];
  return { todo: { name, repeat: a.repeat ? { every: Number(every), unit } : null, due: { date: a.date, time: a.time || null } } };
}

const countWords = (n, one, many) => `${n} ${n === 1 ? one : many}`;
function planWords(sel, asDates = false) {
  const parts = [];
  if (sel.rows.length) parts.push(countWords(sel.rows.length, hw('row'), hw('rows')));
  // m4.25 (pack sweep P3): they are called tasks everywhere else; the Birthdays pack adds Dates.
  if (sel.todos.length) parts.push(CLASSIC ? countWords(sel.todos.length, 'to-do', 'to-dos') : asDates ? countWords(sel.todos.length, 'date', 'dates') : countWords(sel.todos.length, 'task', 'tasks'));
  if (sel.routines.length) parts.push(countWords(sel.routines.length, 'routine', 'routines'));
  return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0] || '';
}

function renderPacks() {
  const body = $('packs-body');
  $('packs-error').textContent = '';
  if (!packView) {
    $('packs-title').textContent = CLASSIC ? 'Starter packs' : packFilter.group === 'home' ? 'Home upkeep' : packFilter.side === 'habit' ? 'Habit packs' : packFilter.side === 'task' ? 'Task packs' : 'Starter packs';
    $('packs-about').textContent = CLASSIC ? 'Pick a pack to see what’s in it. Nothing is added until you choose and tap Add.'
      : packFilter.group === 'home' ? 'Do you live in a house or an apartment? Nothing is added until you choose and tap Add.'
      : 'Pick a pack to see what’s in it. Start with two or three things; you can add more later. Nothing is added until you tap Add.';
    $('packs-back').hidden = true;
    $('packs-add').hidden = true;
    $('packs-adds').hidden = true;
    body.replaceChildren(...packList());
    return;
  }
  const v = packView;
  const { sel, have, steps, stepNames } = packPlan();
  const today = todayKey();
  $('packs-title').textContent = v.pack.name;
  // m4.27 (fresh-eyes 4): "Start with two or three…" is said once, on the list of packs, not in every pack.
  $('packs-about').textContent = CLASSIC ? `${v.pack.about} Tick what you want. You can change or remove anything afterwards.` : v.pack.about;
  $('packs-back').hidden = false;
  const kids = [];
  if (!CLASSIC && v.medHave) kids.push(h('p', { class: 'muted small', id: 'pack-med-note', text: `You already check off “${v.medHave}”. Morning medicine isn’t ticked, so the same dose isn’t logged twice. Tick it if it’s a different medicine.` }));
  if (v.pack.levels) {
    const level = h('select', { id: 'pack-level' }, LEVELS.map(([k, t]) => h('option', { value: k, text: t, selected: k === v.level })));
    level.addEventListener('change', () => { v.level = level.value; renderPacks(); });
    kids.push(h('label', { for: 'pack-level', text: 'Level (sets the starting numbers)' }), level);
  }
  // m4.26 (pack sweep P1): Birthdays and dates is "Whose birthday?": one chip per person, then its date.
  // m4.27 (fresh-eyes 3): one Add path: the footer button adds it.
  if (!CLASSIC && v.pack.oneDate) {
    kids.push(whoseBirthday(v), h('p', { class: 'muted small', text: 'Each one goes in your Dates: it counts down on Habits and comes back every year.' }));
    body.replaceChildren(...kids);
    refreshPackAdd();
    return;
  }
  // m4.15 (I): a pet's or child's name goes into each title ("Vet checkup for Biscuit").
  // m4.26 (P2): Appointments and Paperwork ask who it is for, and Car which car; empty means yours.
  if (!CLASSIC && v.pack.askName) {
    const ask = ASK_NAME[v.pack.askName] || ASK_NAME.child;
    const who = h('input', { type: 'text', id: 'pack-who', maxlength: String(MAX_WHO), autocomplete: 'off', value: v.who || '', placeholder: ask.placeholder });
    who.addEventListener('input', () => { v.who = who.value; });
    who.addEventListener('change', () => { v.who = who.value; renderPacks(); });
    kids.push(h('div', { class: 'pack-who' }, h('label', { for: 'pack-who', text: ask.label }), who));
  }
  const kinds = new Set(v.pack.items.map(it => it.kind));
  const heading = { row: hw('Rows'), todo: CLASSIC ? 'To-dos (each comes back after it’s done)' : 'Tasks', routine: 'Routines' };
  let lastKind = null;
  for (const it of v.pack.items) {
    if (kinds.size > 1 && it.kind !== lastKind) kids.push(h('h3', { text: heading[it.kind] }));
    lastKind = it.kind;
    const k = itemKey(it);
    // m4.26 (P2): with a name typed, the board is checked for the named task ("Dentist for Sam"), not yours.
    const shown = CLASSIC ? it : namedItem(it, v.pack.askName ? v.who || '' : '');
    const where = whereOnBoard(shown, have);
    const exists = where !== null;
    const nSteps = it.kind === 'routine' ? steps(it) : 0;
    const blocked = it.kind === 'routine' && !exists && nSteps === 0;
    const box = h('input', { type: 'checkbox', 'data-tick': k, checked: v.ticked.has(k) && !exists && !blocked, disabled: exists || blocked });
    box.addEventListener('change', () => { if (box.checked) v.ticked.add(k); else v.ticked.delete(k); renderPacks(); });
    // Build B (m4.13): a job kept on the other side says which, so nobody adds it twice.
    const line = where === 'habit' ? 'Already on your board as a habit' : where === 'task' ? 'Already on your board as a task' : where === 'date' ? 'Already in your Dates'
      : exists ? 'Already on your board' : blocked ? hw('Tick at least one of its rows first')
      : ((it.dueDay || it.expires) && !CLASSIC && (v.unsure || {})[it.name] ? unsureLine(shown) : itemLine(it, v.level, nSteps, it.kind === 'routine' ? stepNames(it) : null))
        + (hasSeparate(shown, have) ? hw(' · You already have these as separate rows.') : '');
    // m4.26 (P2, Bills): a bill already there can be added again under its own name.
    const another = !CLASSIC && it.another && where === 'same';
    const item = h('div', { class: 'pack-item', 'data-item': k, 'data-have': exists ? (where === 'same' ? 'true' : where) : null },
      h('label', { class: 'check' }, box, h('span', { class: 'pack-text' }, h('strong', { text: it.name }), h('small', { 'data-line': '', text: line }))));
    if (another) item.append(anotherBill(v, it, have));
    // Stable list: an item's extra fields keep their place whether it is ticked or not (greyed out
    // until ticked), so ticking or unticking one never moves the items below it.
    const on = v.ticked.has(k);
    const builds = CLASSIC || exists ? [] : buildChoices(it, v.level);
    if (builds.length) {
      // Optional: grow the goal over time, one small earned step at a time.
      const id = 'pack-build-' + v.pack.items.indexOf(it);
      const pick = h('select', { id, 'data-build': it.name, disabled: !on },
        h('option', { value: '', text: 'No, keep this goal' }),
        ...builds.map(b => h('option', { value: String(b.target), text: `Build up to ${b.label}`, selected: v.builds[it.name] === b.target })));
      pick.addEventListener('change', () => { if (pick.value) v.builds[it.name] = Number(pick.value); else delete v.builds[it.name]; renderPacks(); });
      item.append(h('div', { class: 'pack-date pack-build', 'data-off': on ? null : 'true' }, h('label', { for: id, text: 'Build up over time?' }), pick));
    }
    if (it.kind === 'todo' && it.askDate && !exists && (on || !CLASSIC)) {
      const id = 'pack-date-' + v.pack.items.indexOf(it);
      // m4.15 (H): an expiry date is asked for as itself; an install date is in the past, so neither has a lower limit.
      const date = h('input', { type: 'date', id, 'data-date': it.name, value: v.dates[it.name] || '', min: !CLASSIC && (it.expires || it.since || it.mustDate) ? null : today });
      // Picking a date ticks the item (a date means you want it); for a bill it also ends "Not sure yet".
      const set = () => { v.dates[it.name] = date.value; if (date.value && !CLASSIC) { v.ticked.add(k); if (v.unsure) delete v.unsure[it.name]; } };
      // The Add button counts this to-do once it has a date, so the sheet is redrawn when one is picked.
      date.addEventListener('input', () => { set(); refreshPackAdd(); }); date.addEventListener('change', () => { set(); renderPacks(); });
      item.append(h('div', { class: 'pack-date', 'data-off': on ? null : 'true' }, h('label', { for: id, text: !CLASSIC && it.expires ? 'When does it expire?' : !CLASSIC && it.since ? 'When were they put in?' : !CLASSIC && it.mustDate ? 'Date (needed to add it)'
        : !CLASSIC && it.dueDay ? it.dueDay
        : !CLASSIC && it.by ? it.by
        : !it.needDate ? (it.suggest && !CLASSIC ? 'Next date (suggested; change it)' : 'Next date (optional)') : CLASSIC ? (v.dates[it.name] ? 'Next date' : on ? 'Next date: pick one to add this' : 'Next date')
        : `Next date, or none for “${bookName(it.name)}”` }), date));   // the same words ticked or not, so nothing moves
      // m4.27 (fresh-eyes 1): a bill needs its due day; "Not sure yet" is a plain choice that says what it does.
      if ((it.dueDay || (it.expires && it.find)) && !CLASSIC) {
        const uid = 'pack-unsure-' + v.pack.items.indexOf(it);
        const unsure = h('input', { type: 'checkbox', id: uid, 'data-unsure': it.name, checked: !!(v.unsure || {})[it.name] && !v.dates[it.name], disabled: !!v.dates[it.name] });
        unsure.addEventListener('change', () => { const u = v.unsure || (v.unsure = {}); if (unsure.checked) { u[it.name] = true; v.ticked.add(k); } else delete u[it.name]; renderPacks(); });
        item.append(h('div', { class: 'pack-date pack-unsure', 'data-off': on ? null : 'true' }, h('label', { class: 'check-row small', for: uid }, unsure, h('span', { text: ' Not sure yet' }))));
      }
      // m4.14 (C): a pickup day may have a time; with one, Calendar can alert.
      if (it.askTime && !CLASSIC) {
        const tid = 'pack-time-' + v.pack.items.indexOf(it);
        const time = h('input', { type: 'time', id: tid, 'data-time': it.name, value: (v.times || {})[it.name] || '' });
        const setT = () => { (v.times || (v.times = {}))[it.name] = time.value; };
        time.addEventListener('input', setT); time.addEventListener('change', setT);
        item.append(h('div', { class: 'pack-date', 'data-off': on ? null : 'true' }, h('label', { for: tid, text: 'Time (optional, for a Calendar alert)' }), time));
      }
    }
    kids.push(item);
  }
  // m4.27 (fresh-eyes 3): Appointments' own "Something else" comes after the usual ones, added by the same button.
  if (!CLASSIC && v.pack.key === 'appointments') kids.push(oneAppointment(v));
  if (!CLASSIC && v.pack.own) kids.push(ownHabit(v));
  // m4.27 (fresh-eyes 5): the "Book …" note only where there are visits; each task's own line says the rest.
  if (kinds.has('todo') && (CLASSIC || v.pack.items.some(it => it.needDate))) kids.push(h('p', { class: 'muted small', id: 'pack-visit-note', text: CLASSIC ? 'With a date, a to-do waits in Coming up. Without one, it goes straight into To-dos.'
    : 'Without a date, a visit is added as “Book …” under Anytime: give it its date once it’s booked.' }));
  // m4.14 (G): one quiet line naming the partner pack on the other side; tapping it opens that pack.
  const partners = goesWith(v.pack, have);
  if (partners.length) kids.push(h('p', { class: 'muted small pack-goes', id: 'pack-goes' }, 'Goes well with: ',
    ...partners.flatMap((p, i) => [i ? ', ' : '', h('button', { class: 'link-btn', type: 'button', 'data-goes': p.key, text: p.name, onclick: () => choosePack(p, null, CLASSIC ? null : v) }), ` (${p.side === 'task' ? 'tasks' : 'habits'})`])));
  body.replaceChildren(...kids);
  refreshPackAdd();
}
/** m4.27: "Not sure yet" says honestly what happens to a bill without its due day. */
function unsureLine(it) {
  // m4.31 (Codex fresh eyes 2): a renewal without its date adds a task to find it, dated a week from today.
  if (it.expires && it.find) return `Not sure yet: adds “${it.find}” for next week instead. Add the renewal once you know the date.`;
  const { every, unit } = it.repeat;
  const gap = every === 1 ? `a ${unit.replace(/s$/, '')}` : `${every} ${unit}`;
  return `Not sure yet: it goes under Anytime and comes back ${gap} after you mark it done. Add its ${it.dueDay.toLowerCase()} later to keep it on that day.`;
}
/**
 * The footer Add button: what it would add, or the first thing it still needs. Redrawn on its own while
 * typing (m4.27), so a name or date being typed never loses its place.
 */
function refreshPackAdd() {
  const v = packView;
  const btn = $('packs-add');
  if (!v) return;
  btn.hidden = false;
  const say = (text, ok) => { btn.textContent = text; btn.disabled = !ok; };
  const adds = $('packs-adds');
  if (adds) { adds.hidden = true; adds.textContent = ''; }
  if (!CLASSIC && v.pack.oneDate) { const b = birthdayPlan(v); return say(b.text, b.ok); }
  const { sel, have, wait } = packPlan();
  // m4.31 (Codex fresh eyes 7, PM): one Add button, with the name of everything it adds right above it.
  const names = [...sel.rows, ...sel.todos, ...sel.routines].map(x => x.name);
  if (adds && !CLASSIC && names.length > 1) { adds.textContent = `Adds: ${names.join(', ')}`; adds.hidden = false; }
  const words = planWords(sel, !CLASSIC && !!v.pack.oneDate);
  if (!CLASSIC && wait && wait.length) return say(wait[0], false);
  // One thing to add is named on the button (m4.27: in quotes, Add “In bed on time”).
  const only = !CLASSIC && sel.rows.length + sel.todos.length + sel.routines.length === 1 ? (sel.rows[0] || sel.todos[0] || sel.routines[0]).name : null;
  // m4.25: a pack with nothing ticked for you (Seasonal, Birthdays) says what to do, not "Nothing to add".
  say(only ? `Add “${only}”` : words ? `Add ${words}` : CLASSIC ? 'Nothing to add'
    : v.pack.own ? 'Tick one, or type your own'
    : !v.pack.items.some(it => !isOnBoard(it, have)) ? 'Nothing to add' : 'Tick one to add it', !!words);
}

// ---------- "Add one appointment": a name, a date, an optional time and an explicit repeat ----------
const APPT_REPEATS = [['', 'No repeat (just this once)'], ['6:weeks', 'Every 6 weeks'], ['3:months', 'Every 3 months'], ['6:months', 'Every 6 months'], ['1:years', 'Every year']];
function oneAppointment(v) {
  const a = v.appt || (v.appt = { name: '', date: '', time: '', repeat: '' });
  // m4.27 (fresh-eyes 3): typing updates the Add button below; the sheet itself is not redrawn, so nothing jumps.
  const keep = (el, key) => { el.addEventListener('input', () => { a[key] = el.value; refreshPackAdd(); }); el.addEventListener('change', () => { a[key] = el.value; refreshPackAdd(); }); return el; };
  const name = keep(h('input', { type: 'text', id: 'appt-name', maxlength: String(MAX_TODO_TITLE), placeholder: 'Physio, a meeting, a vaccine…', value: a.name, autocomplete: 'off' }), 'name');
  const date = keep(h('input', { type: 'date', id: 'appt-date', value: a.date, min: todayKey() }), 'date');
  const time = keep(h('input', { type: 'time', id: 'appt-time', value: a.time }), 'time');
  const repeat = keep(h('select', { id: 'appt-repeat' }, APPT_REPEATS.map(([val, t]) => h('option', { value: val, text: t, selected: val === a.repeat }))), 'repeat');
  return h('section', { class: 'one-appt', id: 'one-appt' },
    h('h3', { text: 'Something else' }),
    h('label', { for: 'appt-name', text: 'What is it? (optional)' }), name,
    h('div', { class: 'field-row' },
      h('div', {}, h('label', { for: 'appt-date', text: 'Date' }), date),
      h('div', {}, h('label', { for: 'appt-time', text: 'Time (optional)' }), time)),
    h('label', { for: 'appt-repeat', text: 'Repeat' }), repeat,
    h('p', { class: 'muted small', text: 'Added with the ticked ones when you tap Add below.' }));
}

/**
 * R3-G2 W1 (John, 2026-12-07): Cutting back's "Your own": the person types what they are cutting back ("soda"),
 * and it is added as a habit ("Less soda") with the ticked ones. Typing updates the line and the Add button only.
 */
function ownHabit(v) {
  const own = v.pack.own;
  const line = h('small', { id: 'pack-own-line', 'data-line': '' });
  // Reviewer g437 L-1: "less" alone names nothing, so the line gives the hint instead of 'Adds “Less”'.
  const say = () => { const n = ownName(v.own || ''); line.textContent = ownHint(v.own || '') || (n ? `Adds “${n}” · ${plainAmount(own.rule)}` : `${plainAmount(own.rule)} · change it any time`); };
  const box = h('input', { type: 'text', id: 'pack-own', maxlength: String(MAX_OWN - 5), autocomplete: 'off', value: v.own || '', placeholder: own.placeholder });
  const keep = () => { v.own = box.value; say(); refreshPackAdd(); };
  box.addEventListener('input', keep); box.addEventListener('change', keep);
  say();
  return h('div', { class: 'pack-item pack-own', id: 'pack-own-item', 'data-item': 'own' },
    h('label', { for: 'pack-own', class: 'pack-text' }, h('strong', { text: own.label })), box, line);
}

/** m4.15 (K): "Add one date": a name and a date; it comes back every year, shows a week early, and is offered to Calendar all day. */
function oneDate(v) {
  const a = v.oneDate || (v.oneDate = { name: '', date: '' });
  const keep = (el, key) => { el.addEventListener('input', () => { a[key] = el.value; refreshPackAdd(); }); el.addEventListener('change', () => { a[key] = el.value; refreshPackAdd(); }); return el; };
  const name = keep(h('input', { type: 'text', id: 'date-name', maxlength: String(MAX_TODO_TITLE), placeholder: 'Grandma’s birthday, a wedding day…', value: a.name, autocomplete: 'off' }), 'name');
  const date = keep(h('input', { type: 'date', id: 'date-date', value: a.date }), 'date');
  // m4.26: it sits under the "Other" chip of "Whose birthday?".
  return h('div', { id: 'one-date' },
    h('label', { for: 'date-name', text: 'Whose birthday, or what date?' }), name,
    h('label', { for: 'date-date', text: 'Date' }), date,
    h('p', { class: 'muted small', text: `Every year. ${reminderWords(7)}` }),
    h('p', { class: 'muted small', id: 'date-msg', role: 'status' }));
}

// ---------- m4.26 (pack sweep P1, P2): "Whose birthday?", a name on Appointments, Car and Paperwork, "Add another" on Bills ----------
const ASK_NAME = {
  pet: { label: 'Your pet’s name (optional)', placeholder: 'Biscuit' },
  child: { label: 'Your child’s name (optional)', placeholder: 'Sam' },
  who: { label: 'Who is it for? (optional; empty means you)', placeholder: 'Sam' },
  car: { label: 'Which car? (optional)', placeholder: 'the Honda' },
};
/**
 * One chip per person. Me, Mom, Dad and Our anniversary need no typing; Partner, Child and Friend
 * take an optional name; Other is "Add one date". Each saves the same yearly Date as before (no new
 * field). Reminders: none for your own, 2 weeks for a child's (time to plan a party), a week otherwise.
 */
const BDAY_CHIPS = [
  { key: 'me', label: 'Me', title: () => 'My birthday', headsUp: 0 },
  { key: 'partner', label: 'Partner', title: n => n ? `${n}’s birthday` : 'Partner’s birthday', headsUp: 7, name: true },
  { key: 'mom', label: 'Mom', title: () => 'Mom’s birthday', headsUp: 7 },
  { key: 'dad', label: 'Dad', title: () => 'Dad’s birthday', headsUp: 7 },
  { key: 'child', label: 'Child', title: n => n ? `${n}’s birthday` : 'Child’s birthday', headsUp: 14, name: true },
  { key: 'friend', label: 'Friend', title: n => n ? `${n}’s birthday` : 'Friend’s birthday', headsUp: 7, name: true },
  { key: 'anniversary', label: 'Our anniversary', title: () => 'Our anniversary', headsUp: 7, also: ['Anniversary'] },
  { key: 'other', label: 'Other', headsUp: 7 },
];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** m4.31: the next date (today or later) with this month and day, as a date key; '' when not picked or not a real day. Feb 29 waits for a leap year. */
function nextMonthDay(mm, dd) {
  if (!/^\d{2}$/.test(mm || '') || !/^\d{2}$/.test(dd || '')) return '';
  const today = todayKey(), y = Number(today.slice(0, 4));
  for (let k = 0; k <= 8; k++) { const d = `${y + k}-${mm}-${dd}`; if (isDateKey(d) && d >= today) return d; }
  return '';
}
const reminderWords = n => (n > 0 ? `Reminder ${n === 7 ? 'a week' : n === 14 ? '2 weeks' : `${n} days`} before, on Tasks.` : 'No reminder.');
function whoseBirthday(v) {
  const titles = new Set(datesOf().map(d => nameKey(d.title)));
  const has = c => !c.name && c.title && [c.title(''), ...(c.also || [])].some(t => titles.has(nameKey(t)));
  const pick = BDAY_CHIPS.find(c => c.key === v.bday);
  const kids = [h('h3', { text: 'Whose birthday?' }),
    h('div', { class: 'chip-row', id: 'bday-chips' }, BDAY_CHIPS.map(c => h('button', { class: 'chip', type: 'button', 'data-bday': c.key, 'aria-pressed': String(v.bday === c.key),
      'data-have': has(c) ? 'true' : null, text: has(c) ? `✓ ${c.label}` : c.label, onclick: () => { v.bday = v.bday === c.key ? null : c.key; renderPacks(); } })))];
  if (!pick) {
    kids.push(h('p', { class: 'muted small', id: 'bday-hint', text: 'Tap one. Nothing is added until you give it a date.' }));
    return h('section', { class: 'one-appt', id: 'whose-bday' }, ...kids);
  }
  // "Other" is the earlier "Add one date": a name of any day you want to remember.
  if (pick.key === 'other') { kids.push(oneDate(v)); return h('section', { class: 'one-appt', id: 'whose-bday' }, ...kids); }
  if (has(pick)) {
    kids.push(h('p', { class: 'muted small', id: 'bday-msg', role: 'status', text: `${pick.title('')} is already in your Dates.` }));
    return h('section', { class: 'one-appt', id: 'whose-bday' }, ...kids);
  }
  const a = v.bdayForm || (v.bdayForm = { name: '', date: '' });
  const keep = (el, k) => { el.addEventListener('input', () => { a[k] = el.value; refreshPackAdd(); }); el.addEventListener('change', () => { a[k] = el.value; refreshPackAdd(); }); return el; };
  if (pick.name) kids.push(h('label', { for: 'bday-name', text: 'Name (optional)' }),
    keep(h('input', { type: 'text', id: 'bday-name', maxlength: String(MAX_WHO), autocomplete: 'off', value: a.name, placeholder: 'Sam' }), 'name'));
  // m4.31 (Codex fresh eyes 4, PM): month and day are enough; no year is asked. The Date keeps its next
  // occurrence, exactly as before (a typed birth year was never stored), so nothing new is saved.
  const month = h('select', { id: 'bday-month', 'aria-label': 'Month' }, h('option', { value: '', text: 'Month' }),
    MONTH_NAMES.map((m, i) => { const mm = String(i + 1).padStart(2, '0'); return h('option', { value: mm, text: m, selected: a.month === mm }); }));
  const most = a.month ? new Date(Date.UTC(2028, Number(a.month), 0)).getUTCDate() : 31;   // 2028: Feb has 29
  if (a.day && Number(a.day) > most) a.day = '';
  const day = h('select', { id: 'bday-day', 'aria-label': 'Day' }, h('option', { value: '', text: 'Day' }),
    Array.from({ length: most }, (_, i) => { const dd = String(i + 1).padStart(2, '0'); return h('option', { value: dd, text: String(i + 1), selected: a.day === dd }); }));
  const md = () => { a.month = month.value; a.day = day.value; a.date = nextMonthDay(a.month, a.day); };
  month.addEventListener('change', () => { md(); renderPacks(); });
  day.addEventListener('change', () => { md(); refreshPackAdd(); });
  kids.push(h('p', { class: 'field-label', id: 'bday-date-label', text: pick.key === 'anniversary' ? 'Date (month and day)' : 'Birthday (month and day; no year needed)' }),
    h('div', { class: 'field-row', id: 'bday-date' }, month, day),
    h('p', { class: 'muted small', id: 'bday-reminder', text: `Every year. ${reminderWords(pick.headsUp)}` }),
    h('p', { class: 'muted small', id: 'bday-msg', role: 'status' }));
  return h('section', { class: 'one-appt', id: 'whose-bday' }, ...kids);
}
/**
 * m4.27 (fresh-eyes 3): what the footer Add button says on Birthdays and dates, and what it does:
 * {ok, text, run}. Nothing is picked for you, on purpose.
 */
function birthdayPlan(v) {
  const pick = BDAY_CHIPS.find(c => c.key === v.bday);
  if (!pick) return { ok: false, text: 'Tap whose birthday' };
  if (pick.key === 'other') {
    const a = v.oneDate || {};
    const name = cleanTitle(a.name || '');
    if (!name) return { ok: false, text: 'Type whose birthday, or what date' };
    if (!isDateKey(a.date || '')) return { ok: false, text: `Pick a date for “${name}”` };
    if (datesOf().some(d => nameKey(d.title) === nameKey(name))) return { ok: false, text: `“${name}” is already in your Dates` };
    return { ok: true, text: `Add “${name}”`, run: () => addOneDate(v) };
  }
  const a = v.bdayForm || {};
  const title = pick.title(cleanTitle(a.name || '')).slice(0, MAX_DATE_TITLE);
  const msg = $('bday-msg');
  if (msg && pick.name && msg.dataset.hint) { msg.textContent = ''; delete msg.dataset.hint; }
  if (datesOf().some(d => [title, ...(pick.name || a.name ? [] : pick.also || [])].some(t => nameKey(d.title) === nameKey(t)))) {
    if (msg && pick.name) { msg.textContent = 'Type a name to add another.'; msg.dataset.hint = '1'; }
    return { ok: false, text: `“${title}” is already in your Dates` };
  }
  if (!isDateKey(a.date || '')) return { ok: false, text: `Pick the date for “${title}”` };
  return { ok: true, text: `Add “${title}”`, run: () => addBirthday(v, pick) };
}
async function addBirthday(v, chip) {
  const a = v.bdayForm || { name: '', date: '' };
  const say = text => { $('bday-msg').textContent = text; announce(text); };
  const name = cleanTitle(a.name || '');
  const title = chip.title(name).slice(0, MAX_DATE_TITLE);
  if (!isDateKey(a.date)) return say('Pick its date.');
  // The same title twice is refused; for Partner, Child or Friend, a name tells them apart.
  if (datesOf().some(d => nameKey(d.title) === nameKey(title))) return say(chip.name ? `${title} is already in your Dates. Type a name to add another.` : `${title} is already in your Dates.`);
  v.bdayForm = null;
  return addPackDates([{ title, date: a.date, headsUp: chip.headsUp }], say);
}
/** m4.26 (P2, Bills): "Add another" under a bill already on the board, then "Which one?" and its date. */
const WHICH_HINT = { 'Rent or mortgage': 'Second home', 'Credit card': 'Visa', 'Utilities (power, water, gas)': 'Water', 'Phone and internet': 'Internet', 'Car loan': 'Second car', 'Student loan': 'Grad school' };
function anotherBill(v, it, have) {
  const more = v.more || (v.more = {});
  const m = more[it.name];
  const i = v.pack.items.indexOf(it);
  if (!m) return h('div', { class: 'pack-another' }, h('button', { class: 'link-btn', type: 'button', id: 'pack-another-' + i, 'data-another': it.name, text: 'Add another',
    onclick: () => { more[it.name] = { which: '', date: '' }; renderPacks(); const el = $('pack-which-' + i); if (el) el.focus(); } }));
  const which = h('input', { type: 'text', id: 'pack-which-' + i, 'data-which': it.name, maxlength: String(MAX_WHICH), autocomplete: 'off', value: m.which, placeholder: WHICH_HINT[it.name] || '' });
  which.addEventListener('input', () => { m.which = which.value; refreshPackAdd(); });
  which.addEventListener('change', () => { m.which = which.value; renderPacks(); });
  const date = h('input', { type: 'date', id: 'pack-another-date-' + i, 'data-another-date': it.name, value: m.date, min: todayKey() });
  date.addEventListener('input', () => { m.date = date.value; refreshPackAdd(); });
  date.addEventListener('change', () => { m.date = date.value; renderPacks(); });
  const title = anotherTitle(it, m.which);
  const there = title && have.todos.has(nameKey(title));
  return h('div', { class: 'pack-another' },
    h('div', { class: 'pack-date' }, h('label', { for: 'pack-which-' + i, text: 'Which one?' }), which),
    h('div', { class: 'pack-date' }, h('label', { for: 'pack-another-date-' + i, text: it.by ? it.by.replace(' (optional)', '') : 'Due day' }), date),
    h('p', { class: 'muted small', 'data-another-line': it.name, text: there ? `“${title}” is already on your board.` : title ? `Adds “${title}”.` : 'Type which one, such as the card’s name.' }));
}

async function addOneDate(v) {
  const a = v.oneDate;
  const say = text => { $('date-msg').textContent = text; announce(text); };
  if (!cleanTitle(a.name)) return say('Type whose birthday it is, or what the date is.');
  if (!isDateKey(a.date)) return say('Pick its date.');
  // m4.17: the Birthdays and dates pack adds Dates, which count down and are never overdue.
  if (!CLASSIC) return addPackDates([{ title: cleanTitle(a.name), date: a.date, headsUp: 7 }], say);
  // The next one from today: a birthday typed with its birth year moves on to this year's (or next year's) date.
  const today = todayKey();
  let date = a.date;
  if (date < today) { date = `${today.slice(0, 4)}${a.date.slice(4)}`; if (date < today) date = `${Number(today.slice(0, 4)) + 1}${a.date.slice(4)}`; }
  if (!isDateKey(date)) date = `${date.slice(0, 8)}28`;   // Feb 29 in a year without one
  const row = await guarded(null, async () => {
    const t = await store.addTodo(cleanTitle(a.name));
    return store.setTodo(t.id, { due: { date, time: null }, repeat: { every: 1, unit: 'years' }, showDays: 7 });
  });
  if (!row) return;
  $('packs').close();
  packView = null;
  ui.view = 'focus'; ui.pane = 'tasks'; saveTab();
  ui.calOffer = row.id;
  const added = `Added ${row.name} for ${farLabel(row.due.date, today, state.zone)}, every year.` + whereNow(row);
  todoNote(row.id, added, 8000);
  announce(added + ' For a reminder, tap “Add to Calendar”.');
  await reload();
  const card = document.querySelector(`[data-todo="${row.id}"]`);
  if (card) card.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
}

let packSaving = false;
async function addPackNow() {
  const v = packView;
  // One save per tap: a second tap while the first is saving does nothing (review L2).
  if (!v || packSaving) return;
  // m4.27 (fresh-eyes 3): Birthdays and dates adds the picked one with this same button.
  if (!CLASSIC && v.pack.oneDate) { const b = birthdayPlan(v); if (b.ok && b.run) await b.run(); return; }
  const { sel, wait } = packPlan();
  if (!CLASSIC && wait.length) { $('packs-error').textContent = wait[0] + '.'; return; }
  for (const t of sel.todos) if (t.due && !isDateKey(t.due.date)) { $('packs-error').textContent = `Pick a date for ${t.name}, or clear it.`; return; }
  if (!planWords(sel)) return;
  if (!CLASSIC && v.pack.key === 'dates') {
    // m4.25: each item's own reminder (My birthday none, Child’s birthday 2 weeks, others a week).
    const show = name => { const s = (v.pack.items.find(it => it.kind === 'todo' && (it.name === name || namedTitle(it, v.who || '') === name)) || {}).show; return Number.isInteger(s) && s >= 0 ? s : 7; };
    return addPackDates(sel.todos.filter(t => t.due).map(t => ({ title: t.name, date: t.due.date, headsUp: show(t.name) })), text => { $('packs-error').textContent = text; });
  }
  let res;
  packSaving = true;
  $('packs-add').disabled = true;
  try { res = await store.addPack(sel); }
  catch (err) { $('packs-add').disabled = false; $('packs-error').textContent = store.closed ? 'A newer version is ready. Reloading…' : err.code === 'invalid' ? err.message : 'Not saved. Try again.'; return; }
  finally { packSaving = false; }
  $('packs').close();
  packView = null;
  // m4.14 (C): a dated bill (all-day) or a booked visit or pickup with a time is offered its Calendar file on its card.
  if (!CLASSIC) {
    // m4.26: "Credit card (Visa)" is a Credit card too.
    // m4.27: the typed "Something else" appointment is a booked visit too (a time gets the Calendar offer, as before).
    const typedName = v.pack.key === 'appointments' && v.appt ? cleanTitle(v.appt.name || '') : '';
    const calOf = name => (typedName && name === typedName ? 'booked'
      : (v.pack.items.find(it => it.kind === 'todo' && (it.name === name || namedTitle(it, v.who || '') === name || (it.another && name.startsWith(`${it.name} (`)))) || {}).cal);
    ui.calOffers = res.todos.filter(r => r.due && (calOf(r.name) === 'allday' ? !r.due.time : calOf(r.name) === 'booked' && !!r.due.time)).map(r => r.id);
    const have = onBoard([...state.rows, ...res.rows, ...res.todos], state.events, state.kv.routines);
    const n = packNudge(v.pack, res.rows.map(r => r.name), have);
    ui.packNudge = n ? { ask: n.ask, pack: n.pack.key, item: n.item.name } : null;
  }
  const added = planWords({ rows: res.rows, todos: res.todos, routines: res.routines });
  ui.notice = (added ? `Added from ${v.pack.name}: ${added}.` : 'Nothing was added.')
    // Build B (m4.13): a job kept on the other side says which side.
    + (res.skipped.length ? ` Left alone, already on your board: ${res.skipped.map(n => { const e = (res.elsewhere || []).find(x => x.name === n); return e ? `${n} (as a ${e.as})` : n; }).join(', ')}.` : '')
    // A routine whose rows aren't on the board, and routines added while the Routines
    // feature is switched off, each get their own plain line (review N1).
    + ((res.noRows || []).length ? hw` Not added, because none of its rows are on your board: ${res.noRows.join(', ')}.` : '')
    + (fun('routines') ? '' : routinesOffNote(res.routines.length))
    + (res.rows.some(r => r.plan) ? ` Building up: ${res.rows.filter(r => r.plan).map(r => `${r.name} to ${r.plan.target}`).join(', ')}, one small step at a time.` : '')
    + (!CLASSIC && (ui.calOffers || []).length ? ` For an alert, tap “Add to Calendar” on ${ui.calOffers.length === 1 ? 'its card' : 'each card'}.` : '')
    + (added ? ' Change or remove any of them whenever you like.' : '');
  setShort(added && !res.skipped.length && !(res.noRows || []).length && fun('routines') && !res.rows.some(r => r.plan) && !(ui.calOffers || []).length ?`Added from ${v.pack.name}: ${added}.` : null);
  announce(ui.notice);
  // Land at the top of the tab that holds what was added: habits and routines, or tasks.
  ui.view = 'focus';
  ui.pane = res.rows.length || res.routines.length || !res.todos.length ? 'habits' : 'tasks';
  // m4.31 (Codex fresh eyes 8, PM): new tasks are shown on To do with their cards, never on a list page.
  if (!CLASSIC && ui.pane === 'tasks') { ui.taskMode = 'todo'; ui.listOpen = null; }
  saveTab();
  await reload();
  window.scrollTo(0, 0);
}

// ---------- Lists (m4.19) ----------
const listsOf = () => (Array.isArray(state.kv.lists) ? state.kv.lists : []);
async function saveLists(lists, undo = null) {
  const before = listsOf();
  try { await store.saveBoardKey('lists', lists); }
  catch (e) { const t = store.closed ? 'A newer version is ready. Reloading…' : e.code === 'invalid' ? e.message : 'Not saved. Try again.'; ui.listMsg = t; announce(t); render(); return false; }
  ui.listUndo = undo ? { lists: before, text: undo } : null;
  if (undo) announce(`${undo} Undo is offered.`);
  await reload();
  return true;
}
const putList = l => listsOf().map(x => (x.id === l.id ? l : x));

function renderLists() {
  const box = $('lists-box');
  const lists = listsOf();
  const open = ui.listOpen ? lists.find(l => l.id === ui.listOpen) : null;
  const undo = ui.listUndo ? h('p', { class: 'note list-undo', id: 'list-undo' }, `${ui.listUndo.text} `,
    h('button', { class: 'link-btn', type: 'button', 'data-action': 'list-undo', text: 'Undo', onclick: async () => { const u = ui.listUndo; ui.listUndo = null; if (await saveLists(u.lists)) announce('Undone.'); } })) : '';
  const msg = ui.listMsg ? h('p', { class: 'error small', id: 'list-msg', role: 'alert', text: ui.listMsg }) : '';
  if (!open) {
    ui.listOpen = null;
    const starters = ui.listNew ? h('div', { class: 'list-starters', id: 'list-starters' }, h('h3', { class: 'art-head' }, lists.length ? artPic('spot-lists', 112, '', 'head-pic') : null, 'Start from'),
      ...LIST_STARTERS.map(s => h('button', { class: 'pick', type: 'button', 'data-list-starter': s.key, onclick: () => newListNow(s.key) },
        h('span', { text: s.key === 'blank' ? 'Blank' : s.name }), h('small', { text: s.items.length ? s.items.join(', ') : s.key === 'gifts' ? 'For birthdays and holidays' : s.key === 'doctor' ? 'Write them down before the visit' : 'Name it yourself' }))),
      h('button', { class: 'btn btn-light', type: 'button', text: 'Cancel', onclick: () => { ui.listNew = false; render(); } })) : '';
    box.replaceChildren(undo, msg,
      lists.length ? h('div', { class: 'list-cards', id: 'list-cards' }, listsByUse(lists).map(l => h('button', { class: 'list-card', type: 'button', 'data-list-id': l.id, onclick: () => { ui.listOpen = l.id; ui.listMore = null; ui.listMsg = null; render(); } },
        h('strong', { text: l.name }), h('small', { text: leftCount(l) ? `${leftCount(l)} left` : l.items.length ? 'All got' : 'Empty' }))))
        : h('div', { class: 'art-row' }, artPic('spot-lists', 112, '', 'spot-pic'), h('p', { class: 'muted', id: 'lists-empty', text: 'Lists are for things with no date: groceries, packing, gift ideas, questions for the doctor.' })),
      ui.listNew ? starters : canAddList(lists) ? h('div', { class: 'row-actions' }, h('button', { class: 'btn', type: 'button', id: 'list-new', text: '+ New list', onclick: () => { ui.listNew = true; render(); } }))
        : h('p', { class: 'muted small', text: `You can keep up to ${MAX_LISTS} lists. Remove one to start another.` }));
    return;
  }
  const hintOf = (LIST_STARTERS.find(s => s.key === open.starter) || {}).hint;
  const input = h('input', { type: 'text', id: 'list-item', maxlength: String(MAX_LIST_ITEM), autocomplete: 'off', enterkeyhint: 'enter', placeholder: hintOf && !open.items.length ? `Add an item, like: ${hintOf}` : 'Add an item' });
  const form = h('form', { class: 'todo-add', id: 'list-add', novalidate: true }, h('label', { for: 'list-item', class: 'visually-hidden', text: 'Add an item' }), input, h('button', { class: 'btn', type: 'submit', text: 'Add' }));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const r = addItem(open, input.value, newId, now());
    if (r.error) { ui.listMsg = r.error; announce(r.error); render(); return; }
    ui.listMsg = null; ui.listFocus = true;
    await saveLists(putList(r.list));
  });
  const item = it => {
    const more = ui.listMore === it.id;
    return h('div', { class: 'list-item', 'data-item-id': it.id, 'data-ticked': it.ticked ? 'true' : null },
      h('button', { class: 'list-tick', type: 'button', 'aria-pressed': String(it.ticked), 'aria-label': it.ticked ? `Untick ${it.text}` : `Got ${it.text}`, text: it.ticked ? '✓' : '',
        onclick: () => saveLists(putList(tickItem(open, it.id, !it.ticked, now()))) }),
      h('span', { class: 'list-text', text: it.text }),
      h('button', { class: 'link-btn', type: 'button', 'data-action': 'item-more', 'aria-label': `More for ${it.text}`, 'aria-expanded': String(more), text: '⋯', onclick: () => { ui.listMore = more ? null : it.id; render(); } }),
      more ? h('div', { class: 'list-item-more row-actions' },
        h('button', { class: 'link-btn', type: 'button', 'data-action': 'item-edit', text: 'Edit', onclick: () => { const t = prompt('Change the item', it.text); if (t !== null) { ui.listMore = null; saveLists(putList(editItem(open, it.id, t))); } } }),
        it.ticked ? '' : h('button', { class: 'link-btn', type: 'button', 'data-action': 'item-up', text: 'Move up', onclick: () => saveLists(putList(moveItem(open, it.id, -1))) }),
        it.ticked ? '' : h('button', { class: 'link-btn', type: 'button', 'data-action': 'item-down', text: 'Move down', onclick: () => saveLists(putList(moveItem(open, it.id, 1))) }),
        h('button', { class: 'link-btn', type: 'button', 'data-action': 'item-remove', text: 'Remove', onclick: () => { ui.listMore = null; saveLists(putList(removeItem(open, it.id)), `Removed ${it.text}.`); } })) : '');
  };
  const got = tickedItems(open);
  const starter = LIST_STARTERS.find(s => s.key === open.starter);
  box.replaceChildren(
    h('div', { class: 'list-head' },
      h('button', { class: 'link-btn', type: 'button', id: 'list-back', text: '‹ Lists', onclick: () => { ui.listOpen = null; ui.listUndo = null; ui.listMsg = null; ui.listNew = false; render(); } }),
      h('h2', { class: 'list-name', id: 'list-name', text: open.name })),
    undo, form, msg,
    h('div', { class: 'list-items', id: 'list-open' }, openItems(open).map(item)),
    !openItems(open).length && open.items.length ? h('p', { class: 'muted small', text: 'All got.' }) : '',
    got.length ? h('details', { class: 'list-got', id: 'list-got' }, h('summary', { text: `Got it (${got.length})` }), h('div', { class: 'list-items' }, got.map(item))) : '',
    h('div', { class: 'row-actions list-actions' },
      got.length ? h('button', { class: 'btn btn-light', type: 'button', id: 'list-reset', text: 'Untick all', onclick: () => saveLists(putList(startOver(open, now())), `${open.name}: everything unticked.`) }) : '',
      got.length ? h('button', { class: 'btn btn-light', type: 'button', id: 'list-clear', text: 'Clear ticked', onclick: () => saveLists(putList(clearTicked(open)), `Cleared ${got.length} ticked ${got.length === 1 ? 'item' : 'items'}.`) }) : '',
      open.items.length ? h('button', { class: 'btn btn-light', type: 'button', id: 'list-copy', text: 'Copy list', onclick: () => copyList(open) }) : ''),
    listLinkBox(open),
    h('div', { class: 'row-actions' },
      h('button', { class: 'link-btn', type: 'button', id: 'list-rename', text: 'Rename list', onclick: () => { const t = prompt('List name', open.name); const name = t === null ? '' : cleanTitle(t).slice(0, MAX_LIST_NAME); if (name) saveLists(putList({ ...open, name })); } }),
      h('button', { class: 'link-btn', type: 'button', id: 'list-remove', text: 'Remove list', onclick: () => { ui.listOpen = null; saveLists(listsOf().filter(l => l.id !== open.id), `Removed the list ${open.name}.`); } })),
    starter && starter.privacy ? h('p', { class: 'muted small', id: 'list-privacy', text: PRIVACY_LINE }) : '');
  if (ui.listFocus) { ui.listFocus = false; input.focus(); }
}

/** A list can be linked to one task (by its series, so a repeating task keeps it) or one Date. */
function listLinkBox(open) {
  const tasks = state.rows.filter(r => r.todo && !r.archived && !state.events.some(e => e.type === 'log' && e.rowId === r.id)).map(r => [seriesRoot(r.id), r.name]);
  const seen = new Set();
  const opts = [['', 'Not linked'], ...tasks.filter(([id]) => !seen.has(id) && seen.add(id)).map(([id, name]) => [`task:${id}`, `Task: ${name}`]), ...datesOf().map(d => [`date:${d.id}`, `Date: ${d.title}`])];
  const cur = open.link ? `${open.link.kind}:${open.link.id}` : '';
  if (cur && !opts.some(([v]) => v === cur)) opts.push([cur, 'Linked item (removed)']);
  const sel = h('select', { id: 'list-link' }, opts.map(([v, t]) => h('option', { value: v, selected: v === cur, text: t })));
  sel.addEventListener('change', () => { const [kind, ...rest] = sel.value.split(':'); saveLists(putList({ ...open, link: sel.value ? { kind, id: rest.join(':') } : null })); });
  return h('div', { class: 'list-link' }, h('label', { for: 'list-link', text: 'Open it from a task or a date' }), sel);
}

async function newListNow(key) {
  if (!canAddList(listsOf())) return;
  const l = newList(key, newId, now());
  ui.listNew = false;
  if (await saveLists([...listsOf(), l])) { ui.listOpen = l.id; ui.listFocus = true; render(); }
}

async function copyList(l) {
  const text = listText(l);
  let said = 'Copied. Paste it into a message.';
  try {
    if (navigator.share) { await navigator.share({ title: l.name, text }); said = 'Shared as text.'; }
    else await navigator.clipboard.writeText(text);
  } catch (e) { said = e && e.name === 'AbortError' ? 'Not shared.' : 'Copying didn’t work here.'; }
  ui.listMsg = null;
  announce(said);
  ui.notice = said; render();
}

/** "Open list" on a linked task card or Date: Tasks switches to that list. */
function openListById(id) { ui.view = 'focus'; ui.pane = 'tasks'; ui.taskMode = 'lists'; ui.listOpen = id; ui.listMore = null; saveTab(); if ($('dates').open) $('dates').close(); render(); window.scrollTo(0, 0); }

// ---------- Countdowns and Dates (m4.17) ----------
/** The Birthdays and dates pack: each one becomes a yearly Date (a name already among the Dates is left alone). */
const dateKindOf = title => (/anniversar/i.test(title) ? 'anniversary' : /birthday|bday/i.test(title) ? 'birthday' : 'other');
async function addPackDates(want, say) {
  const list = [...datesOf()];
  const have = new Set(list.map(d => nameKey(d.title)));   // m4.26: ' and ’ alike (Reviewer m4.25 finding 3)
  const added = [], skipped = [];
  for (const w of want) {
    if (have.has(nameKey(w.title))) { skipped.push(w.title); continue; }
    if (list.length >= MAX_DATES) break;
    const d = { id: newId(), title: w.title.slice(0, MAX_DATE_TITLE), kind: dateKindOf(w.title), date: w.date, repeat: 'yearly', headsUp: w.headsUp, pinned: false, createdAt: now() };
    d.date = dateNext(d, todayKey());
    list.push(d); have.add(nameKey(w.title)); added.push(d);
  }
  if (!added.length) return say(skipped.length ? `Already in your Dates: ${skipped.join(', ')}.` : 'Give at least one of them its date.');
  try { await store.saveBoardKey('dates', list); }
  catch (e) { return say(store.closed ? 'A newer version is ready. Reloading…' : e.code === 'invalid' ? e.message : 'Not saved. Try again.'); }
  $('packs').close();
  packView = null;
  ui.view = 'focus'; ui.pane = 'habits'; saveTab();
  await reload();
  // m4.25: reminders differ (none for My birthday, 2 weeks for a child's), so the notice doesn't promise "a week before".
  const early = [...new Set(added.map(d => d.headsUp).filter(n => n > 0))];
  ui.notice = `Added to your Dates: ${added.map(d => d.title).join(', ')}. Each comes back every year and counts down on Habits.`
    + (early.length === 1 ? ` Tasks shows “Prepare” ${early[0] === 7 ? 'a week' : early[0] === 14 ? '2 weeks' : `${early[0]} days`} before.` : early.length ? ' Tasks shows “Prepare” before each one with a reminder.' : '')
    + (skipped.length ? ` Already there: ${skipped.join(', ')}.` : '');
  announce(ui.notice);
  render();
  if (added.length === 1) openDates({ mode: 'saved', id: added[0].id });
}
// A Date is a day worth remembering: a birthday, an anniversary, a trip. It counts down, shows on its
// day, and a yearly one rolls on by itself. It is never done, never overdue, and earns nothing.
const datesOf = () => (Array.isArray(state.kv.dates) ? state.kv.dates : []);
let dateView = null;   // {mode: 'list'} or {mode: 'form', id, draft} or {mode: 'saved', id}
const HEADS_UP_WORDS = [[0, 'None'], [7, '1 week before'], [14, '2 weeks before']];
const dateKindWords = d => (d.repeat === 'yearly' ? (d.rule ? ruleWords(d.rule) : 'Every year') : 'Once');
const dateYearlyRepeat = d => (d.repeat === 'yearly' ? { every: 1, unit: 'years', ...(d.rule ? { nth: { nth: d.rule.nth, weekday: d.rule.weekday } } : {}) } : null);

function openDates(view = { mode: 'list' }) {
  dateView = view;
  $('dates-error').textContent = '';
  renderDates();
  if (!$('dates').open) $('dates').showModal();
}
function openDateForm(id = null, chip = null) {
  const d = id ? datesOf().find(x => x.id === id) : null;
  const c = DATE_CHIPS.find(x => x.kind === chip) || DATE_CHIPS[0];
  const draft = d ? { kind: d.kind, title: d.title, date: dateNext(d, todayKey()), yearly: d.repeat === 'yearly', headsUp: d.headsUp, pinned: !!d.pinned }
    : { kind: c.kind, title: '', date: '', yearly: c.repeat === 'yearly', headsUp: c.headsUp, pinned: false };
  openDates({ mode: 'form', id, draft, back: dateView && $('dates').open ? dateView.mode : null });
}

function renderDates() {
  const v = dateView;
  const body = $('dates-body');
  const today = todayKey();
  $('dates-save').hidden = v.mode !== 'form';
  $('dates-back').hidden = !(v.mode === 'form' && v.back === 'list');
  if (v.mode === 'list') {
    $('dates-title').textContent = 'Dates';
    const { coming, past } = datesBySoonest(datesOf(), today);
    const item = x => h('button', { class: CLASSIC ? 'date-item' : 'date-item has-pic', type: 'button', 'data-date-id': x.d.id, onclick: () => openDateForm(x.d.id) },
      CLASSIC ? null : artPic(dateIcon(x.d), 96, '', 'date-pic'),
      h('span', { class: 'date-days', text: x.days === 0 ? 'Today' : x.days < 0 ? '' : String(x.days) }), h('span', { class: 'date-unit', text: x.days > 0 ? (x.days === 1 ? 'day' : 'days') : '' }),
      h('span', { class: 'date-text' }, h('strong', { text: x.d.title }), h('small', { text: `${farLabel(x.on, today, state.zone)} · ${dateKindWords(x.d)}` })));
    body.replaceChildren(
      ui.dateUndo ? h('p', { class: 'note', id: 'dates-undo' }, `Removed ${ui.dateUndo.d.title}. `, h('button', { class: 'link-btn', type: 'button', 'data-action': 'date-undo', text: 'Undo', onclick: undoDateRemove })) : '',
      coming.length ? h('div', { class: 'date-list', id: 'dates-list' }, coming.map(item)) : h('p', { class: 'muted', id: 'dates-empty', text: 'No dates yet. Add a birthday, an anniversary or a trip to count down to.' }),
      past.length ? h('details', { id: 'dates-past' }, h('summary', { text: `Past (${past.length})` }), h('div', { class: 'date-list' }, past.map(item)),
        h('p', { class: 'muted small', text: 'One-time dates go away 30 days after they pass.' })) : '',
      h('div', { class: 'row-actions' }, h('button', { class: 'btn', type: 'button', id: 'dates-add', text: '+ Add a date', onclick: () => openDateForm() })),
      CLASSIC ? '' : holidayPicks(today),
      h('p', { class: 'muted small', text: 'Dates stay on this phone. They count down on Habits and earn no gems.' }));
    return;
  }
  if (v.mode === 'saved') {
    const d = datesOf().find(x => x.id === v.id);
    if (!d) { dateView = { mode: 'list' }; renderDates(); return; }
    $('dates-title').textContent = 'Date saved';
    const on = dateNext(d, today);
    body.replaceChildren(
      h('p', { id: 'dates-saved', text: `${d.title}: ${farLabel(on, today, state.zone)}${d.repeat === 'yearly' ? ', every year' : ''}. ${daysTo1(on, today)}` }),
      h('p', { class: 'muted small', text: 'Add it to Calendar? It goes in all day, with an alert at 9 AM. Calendar holds the alert: Gemlet can’t alert you by itself.' }),
      h('p', { class: 'muted small', id: 'dates-msg', role: 'status' }),
      h('div', { class: 'row-actions' },
        h('button', { class: 'btn', type: 'button', id: 'dates-cal', text: 'Add to Calendar (all day, alert 9 AM)', onclick: () => dateToCalendar(d) }),
        h('button', { class: 'btn btn-light', type: 'button', id: 'dates-done', text: 'Not now', onclick: () => { $('dates').close(); dateView = null; } })));
    return;
  }
  // The form: a kind, a name, a day, every year or once, a heads-up.
  const dr = v.draft;
  $('dates-title').textContent = v.id ? 'Change date' : 'A date to look forward to';
  const name = h('input', { type: 'text', id: 'dt-name', maxlength: String(MAX_DATE_TITLE), autocomplete: 'off', value: dr.title, placeholder: (DATE_CHIPS.find(c => c.kind === dr.kind) || DATE_CHIPS[0]).placeholder });
  name.addEventListener('input', () => { dr.title = name.value; });
  const date = h('input', { type: 'date', id: 'dt-date', value: dr.date });
  const setDate = () => { dr.date = date.value; };
  date.addEventListener('input', setDate); date.addEventListener('change', setDate);
  const yearly = h('input', { type: 'checkbox', id: 'dt-yearly', checked: dr.yearly });
  yearly.addEventListener('change', () => { dr.yearly = yearly.checked; if (!dr.yearly) dr.pinned = dr.pinned || false; renderDates(); });
  const heads = h('select', { id: 'dt-heads' }, HEADS_UP_WORDS.map(([n, t]) => h('option', { value: String(n), selected: n === dr.headsUp, text: t })));
  heads.addEventListener('change', () => { dr.headsUp = Number(heads.value); });
  const pin = h('input', { type: 'checkbox', id: 'dt-pin', checked: dr.pinned });
  pin.addEventListener('change', () => { dr.pinned = pin.checked; });
  const d = v.id ? datesOf().find(x => x.id === v.id) : null;
  body.replaceChildren(
    v.id ? '' : h('div', { class: 'chip-row', id: 'dt-chips' }, DATE_CHIPS.map(c => h('button', { class: 'chip', type: 'button', 'data-chip': c.kind, 'aria-pressed': String(dr.kind === c.kind),
      text: c.label, onclick: () => { Object.assign(dr, { kind: c.kind, yearly: c.repeat === 'yearly', headsUp: c.headsUp }); renderDates(); } }))),
    h('label', { for: 'dt-name', text: 'Name' }), name,
    h('label', { for: 'dt-date', text: d && d.rule ? `Date (${ruleWords(d.rule)})` : 'Date' }), date,
    h('label', { class: 'check-row small', for: 'dt-yearly' }, yearly, h('span', { text: ' Every year' })),
    dr.kind === 'birthday' ? h('p', { class: 'muted small', text: 'No birth year needed, and no age is shown.' }) : '',
    h('label', { for: 'dt-heads', text: 'Heads-up on Tasks' }), heads,
    h('p', { class: 'muted small', text: 'On that day, Tasks shows “Prepare: …” so there is time for a gift or a plan.' }),
    dr.yearly ? '' : h('label', { class: 'check-row small', for: 'dt-pin' }, pin, h('span', { text: ' Count down on Habits from today, even if it is months away' })),
    v.id ? h('div', { class: 'row-actions' }, h('button', { class: 'btn btn-light', type: 'button', id: 'dt-remove', text: 'Remove this date', onclick: () => removeDate(v.id) })) : '');
}
const daysTo1 = (on, today) => { const n = daysBetween(today, on); return n === 0 ? 'It’s today.' : n === 1 ? 'It’s tomorrow.' : `${n} days to go.`; };

async function saveDate() {
  const v = dateView;
  if (!v || v.mode !== 'form') return;
  const dr = v.draft;
  const err = t => { $('dates-error').textContent = t; announce(t); };
  const title = cleanTitle(dr.title || '');
  const today = todayKey();
  if (!title) return err('Give it a name.');
  if (title.length > MAX_DATE_TITLE) return err(`Keep the name to ${MAX_DATE_TITLE} characters.`);
  if (!isDateKey(dr.date)) return err('Pick its date.');
  if (!dr.yearly && dr.date < today) return err('Pick a date from today on.');
  const list = [...datesOf()];
  const was = v.id ? list.find(x => x.id === v.id) : null;
  if (!was && list.length >= MAX_DATES) return err(`You can keep up to ${MAX_DATES} dates. Remove one first.`);
  const d = { ...(was || { id: newId(), createdAt: now() }), title, kind: dr.kind, date: dr.date, repeat: dr.yearly ? 'yearly' : 'once', headsUp: dr.headsUp, pinned: !dr.yearly && !!dr.pinned };
  // A rule ("second Sunday in May") stays only while the date still matches it; a changed day is handled again.
  if (was && was.rule && dateNext(was, today) !== dr.date) delete d.rule;
  if (was && dateNext(was, today) !== dr.date) delete d.headsUpYear;
  if (was) list[list.indexOf(was)] = d; else list.push(d);
  try { await store.saveBoardKey('dates', list); }
  catch (e) { return err(store.closed ? 'A newer version is ready. Reloading…' : e.code === 'invalid' ? e.message : 'Not saved. Try again.'); }
  await reload();
  const text = `${was ? 'Saved' : 'Added'} ${d.title}.`;
  announce(text);
  if (was) { dateView = { mode: 'list' }; renderDates(); return; }
  dateView = { mode: 'saved', id: d.id };
  renderDates();
}

async function removeDate(id) {
  const list = datesOf();
  const d = list.find(x => x.id === id);
  if (!d) return;
  try { await store.saveBoardKey('dates', list.filter(x => x !== d)); } catch { $('dates-error').textContent = 'Not saved. Try again.'; return; }
  ui.dateUndo = { d, at: list.indexOf(d) };
  await reload();
  dateView = { mode: 'list' };
  renderDates();
  announce(`Removed ${d.title}. Undo is offered.`);
}
async function undoDateRemove() {
  const u = ui.dateUndo;
  if (!u) return;
  const list = [...datesOf()];
  if (!list.some(x => x.id === u.d.id)) list.splice(Math.min(u.at, list.length), 0, u.d);
  try { await store.saveBoardKey('dates', list); } catch { $('dates-error').textContent = 'Not saved. Try again.'; return; }
  ui.dateUndo = null;
  await reload();
  renderDates();
  announce(`${u.d.title} is back.`);
}

/** The Calendar file for a Date: all day, alert at 9 AM, and a yearly one repeats (with its exact rule). */
function dateToCalendar(d) {
  const on = dateNext(d, todayKey());
  const ics = buildAllDayIcs({ uid: `${d.id}@bead-board`, title: d.title, date: on, now: now(), sequence: 0, alertDays: 0, repeat: dateYearlyRepeat(d), note: '' });
  const name = icsFileName(d.title);
  const blob = new Blob([ics.text], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name, hidden: true });
  document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
  const text = `Calendar file created · ${d.title} · ${farLabel(on, todayKey(), state.zone)}, all day · alert 9 AM${d.repeat === 'yearly' ? ' · repeats every year' : ''}. Open it and tap “Add to Calendar”. Your phone may sync its Calendar to iCloud or Google.`;
  const m = $('dates-msg'); if (m) m.textContent = text;
  announce(text);
}

// m4.21 Goals: a few tasks and habits with one bar, at the top of Progress. Progress is worked out
// from the logs every time (it follows Undo); goals add no gems; finishing one gives one celebration.
const goalsOf = () => (Array.isArray(state.kv.goals) ? state.kv.goals : []);
const goalCtx = () => ({ rows: state.rows, events: state.events, today: todayKey(), zone: state.zone });
const GOAL_ICONS = { '5k': '🏃', winter: '🏠', vacation: '🧳', save: '💰', card: '💳', books: '📚', own: '⭐' };
const goalIcon = g => GOAL_ICONS[g.template] || '⭐';
// m4.24: Run a 5K and Winter-ready house reuse their spots, Plan the vacation the trip icon, My own the flag.
// m4.28: Save for something the coin jar, Read 12 books the book; Pay off a card keeps the flag.
const GOAL_ART = { '5k': 'spot-moving', winter: 'spot-house', vacation: 'icon-trip', save: 'spot-bills', books: 'spot-paperwork', own: 'spot-goals' };
const goalPic = (key, cls = 'goal-pic') => artPic(GOAL_ART[key] || 'spot-goals', GOAL_ART[key] && GOAL_ART[key].startsWith('icon-') ? 96 : 112, GOAL_ICONS[key] || '⭐', cls);
const goalBoard = () => ({ tasks: openTasks().map(r => ({ id: r.id, name: r.name })), habits: state.rows.filter(r => !r.archived && !r.todo).map(r => ({ id: r.id, name: r.name })) });
let goalView = null;   // {mode: 'pick'} | {mode: 'setup', key, answers, off: Set} | {mode: 'goal', id, adding}

/** The Goals part of Progress: up to 3 active goal cards, a reached list, or one quiet line with no goals. */
function goalsBlock() {
  if (CLASSIC) return null;
  const goals = goalsOf();
  if (!goals.length) return null;
  const ctx = goalCtx();
  const active = goals.filter(goalActive);
  const away = goals.filter(g => !goalActive(g));
  const card = g => {
    const p = goalProgress(g, ctx);
    return h('button', { class: 'goal-card', type: 'button', 'data-goal-id': g.id, 'data-reached': String(p.reached), onclick: () => openGoals({ mode: 'goal', id: g.id }) },
      h('span', { class: 'goal-icon', 'aria-hidden': 'true' }, goalPic(g.template)),
      h('span', { class: 'goal-text' }, h('strong', { text: g.title }),
        h('span', { class: 'goal-bar', role: 'img', 'aria-label': barWords(p) }, h('span', { class: 'goal-fill', style: `width:${p.total ? Math.round(100 * p.done / p.total) : p.reached ? 100 : 0}%` })),
        h('small', { class: 'goal-words', text: p.reached ? 'Goal reached ✓' : `${barWords(p)}${p.next ? ` · Next: ${p.next.name}` : ''}` })));
  };
  return h('section', { class: 'reward-block goals-block', id: 'goals-block' },
    h('h3', { text: 'Goals' }),
    active.length ? h('div', { class: 'goal-cards', id: 'goal-cards' }, active.map(card)) : null,
    active.length < MAX_ACTIVE_GOALS ? h('button', { class: 'link-btn', type: 'button', id: 'goal-start', text: '+ Start a goal', onclick: () => openGoals({ mode: 'pick' }) }) : null,
    away.length ? h('details', { id: 'goals-away' }, h('summary', { text: `Reached and put away (${away.length})` }),
      h('div', { class: 'goal-cards' }, away.map(g => h('button', { class: 'link-btn', type: 'button', 'data-goal-id': g.id, onclick: () => openGoals({ mode: 'goal', id: g.id }) }, goalPic(g.template, 'goal-pic-sm'), g.title)))) : null);
}
/** Before any goal: one quiet line, right after the jar on Progress (m4.23). */
const goalsLine = () => (CLASSIC || goalsOf().length ? null : h('p', { class: 'muted small goals-line', id: 'goals-line' }, 'Working toward something? ',
  h('button', { class: 'link-btn', type: 'button', id: 'goal-start', text: 'Start a goal', onclick: () => openGoals({ mode: 'pick' }) })));

function openGoals(view) {
  goalView = view;
  $('goals-error').textContent = '';
  renderGoals();
  if (!$('goals').open) $('goals').showModal();
}
function renderGoals() {
  const v = goalView;
  if (!v) return;
  const body = $('goals-body');
  const today = todayKey();
  $('goals-save').hidden = v.mode !== 'setup';
  $('goals-back').hidden = v.mode !== 'setup';
  if (v.mode === 'pick') {
    $('goals-title').textContent = 'Start a goal';
    body.replaceChildren(
      h('div', { class: 'goal-templates', id: 'goal-templates' }, GOAL_TEMPLATES.map(t => h('button', { class: 'goal-card', type: 'button', 'data-goal-template': t.key,
        onclick: () => { goalView = { mode: 'setup', key: t.key, answers: { aim: suggestedAim(t, today), abroad: false, trip: '', name: t.nameStart || '' }, off: new Set() }; renderGoals(); } },
        h('span', { class: 'goal-icon', 'aria-hidden': 'true' }, goalPic(t.key)), h('span', { class: 'goal-text' }, h('strong', { text: t.title }), h('small', { text: t.about }))))),
      h('p', { class: 'muted small', text: `Up to ${MAX_ACTIVE_GOALS} goals at a time. Goals add no gems: each step already earns its own.` }));
    return;
  }
  if (v.mode === 'setup') {
    const t = templateByKey(v.key);
    $('goals-title').textContent = t.title;
    $('goals-save').textContent = 'Start';
    const a = v.answers;
    const q = [];
    if (t.ask === 'trip') {
      const trip = h('input', { type: 'date', id: 'goal-trip', value: a.trip, min: today });
      const set = () => { a.trip = trip.value; renderGoals(); };
      trip.addEventListener('change', set);
      const abroad = h('input', { type: 'checkbox', id: 'goal-abroad', checked: !!a.abroad });
      abroad.addEventListener('change', () => { a.abroad = abroad.checked; renderGoals(); });
      // m4.23: the trip's own name goes on its countdown ("98 days to Beach trip"), not just "Trip".
      const tname = h('input', { type: 'text', id: 'goal-trip-name', maxlength: String(MAX_DATE_TITLE), autocomplete: 'off', value: a.tripName || '', placeholder: 'Beach trip' });
      tname.addEventListener('input', () => { a.tripName = tname.value; });
      tname.addEventListener('change', () => { a.tripName = tname.value; renderGoals(); });
      q.push(h('label', { for: 'goal-trip-name', text: 'What is the trip called?' }), tname,
        h('label', { for: 'goal-trip', text: 'When is the trip?' }), trip, h('label', { class: 'check-row small', for: 'goal-abroad' }, abroad, h('span', { text: ' Travelling abroad (adds “Check passports and IDs”, 3 months before)' })));
    } else if (t.ask === 'name') {
      // m4.28: Save for something starts its name for her ("Save for "), so the goal reads "Save for a new couch".
      const name = h('input', { type: 'text', id: 'goal-name', maxlength: String(MAX_GOAL_TITLE), autocomplete: 'off', value: a.name, placeholder: t.namePlaceholder || 'Learn to bake bread' });
      name.addEventListener('input', () => { a.name = name.value; });
      q.push(h('label', { for: 'goal-name', text: t.nameLabel || 'What is it?' }), name);
    }
    if (t.ask === 'aim' || t.aimToo) {
      const aim = h('input', { type: 'date', id: 'goal-aim-new', value: a.aim || '', min: today });
      aim.addEventListener('change', () => { a.aim = aim.value || null; });
      q.push(h('label', { for: 'goal-aim-new', text: 'Aim for (optional)' }), aim);
    }
    const plan = goalPlan(t, a, goalBoard(), today);
    const item = it => {
      const box = h('input', { type: 'checkbox', 'data-goal-item': it.key, checked: !v.off.has(it.key) });
      box.addEventListener('change', () => { if (box.checked) v.off.delete(it.key); else v.off.add(it.key); });
      return h('label', { class: 'check-row goal-item' }, box,
        h('span', { text: ` ${it.name}` }), h('small', { class: 'muted', text: it.existing ? ' · already on your board' : it.kind === 'habit' ? ` · habit, ${it.weeks} weeks on track` : it.due ? ` · ${farLabel(it.due, today, state.zone)}` : ' · task' }));
    };
    body.replaceChildren(
      h('p', { class: 'muted small', text: t.about }), ...q,
      plan.items.length ? h('div', { class: 'goal-items', id: 'goal-items' }, h('p', { class: 'small', text: 'Steps:' }), plan.items.map(item)) : h('p', { class: 'muted small', text: 'You add its steps next: your own tasks and habits, or new tasks.' }),
      plan.date ? h('p', { class: 'muted small', text: `Adds a countdown: ${plan.date.title}, ${farLabel(plan.date.date, today, state.zone)}.` }) : '',
      plan.list ? h('p', { class: 'muted small', text: 'Adds a Packing list (in Tasks, Lists).' }) : '');
    return;
  }
  // The goal page.
  const g = goalsOf().find(x => x.id === v.id);
  if (!g) { $('goals').close(); return; }
  const p = goalProgress(g, goalCtx());
  $('goals-title').replaceChildren(goalPic(g.template, 'goal-pic-sm'), g.title);
  const stepEl = s => h('div', { class: 'goal-step', 'data-step-id': s.id, 'data-step-kind': s.kind, 'data-done': String(s.done), 'data-removed': String(s.removed) },
    h('span', { class: 'goal-mark', 'aria-hidden': 'true', text: s.removed ? '–' : s.done ? '✓' : '○' }),
    h('span', { class: 'goal-text' }, h('span', { text: s.name || 'A step' }),
      h('small', { class: 'muted', text: s.removed ? 'removed' : s.kind === 'habit' ? weeksWords(s) : s.done ? 'Done' : (() => { const r = rowById(s.rowId); return r && r.due ? farLabel(r.due.date, today, state.zone) : 'Task'; })() })),
    h('button', { class: 'link-btn', type: 'button', 'data-action': 'step-off', 'aria-label': `Take ${s.name || 'this step'} off the goal`, text: '✕', onclick: () => goalStepOff(g, s) }));
  const dt = g.dateId ? datesOf().find(d => d.id === g.dateId) : null;
  const ls = g.listId ? listsOf().find(l => l.id === g.listId) : null;
  const aim = h('input', { type: 'date', id: 'goal-aim', value: g.aim || '' });
  aim.addEventListener('change', () => saveGoal({ ...g, aim: aim.value || null }));
  body.replaceChildren(
    h('p', { class: 'goal-words', id: 'goal-bar-words', text: barWords(p) }),
    h('span', { class: 'goal-bar', 'aria-hidden': 'true' }, h('span', { class: 'goal-fill', style: `width:${p.total ? Math.round(100 * p.done / p.total) : p.reached ? 100 : 0}%` })),
    h('div', { class: 'goal-steps', id: 'goal-steps' }, p.steps.map(stepEl)),
    v.adding ? goalAddForm(g) : h('button', { class: 'link-btn', type: 'button', id: 'goal-add', text: '+ Add a step', onclick: () => { v.adding = true; renderGoals(); } }),
    dt || ls ? h('div', { class: 'row-actions' },
      dt ? h('button', { class: 'btn btn-light', type: 'button', id: 'goal-date', text: `${dt.title}: ${farLabel(dateNext(dt, today), today, state.zone)}`, onclick: () => { $('goals').close(); openDateForm(dt.id); } }) : null,
      ls ? h('button', { class: 'btn btn-light', type: 'button', id: 'goal-list', text: `Open ${ls.name}`, onclick: () => { $('goals').close(); openListById(ls.id); } }) : null) : '',
    // m4.23: a goal with its own date (the trip) shows that date above, so no second "Aim for" date.
    dt ? '' : h('label', { for: 'goal-aim', text: 'Aim for (optional)' }), dt ? '' : aim,
    h('div', { class: 'row-actions' },
      goalActive(g) && p.reached ? h('button', { class: 'btn', type: 'button', id: 'goal-away', text: 'Put it away', onclick: () => saveGoal({ ...g, archived: true }, true) }) : null,
      goalActive(g) && !p.reached ? h('button', { class: 'btn btn-light', type: 'button', id: 'goal-finish', text: 'Mark goal done', onclick: () => { if (confirm(`Mark ${g.title} as done, even with steps left? Its tasks and habits stay on your board.`)) saveGoal({ ...g, finishedAt: now() }, true); } }) : null,
      h('button', { class: 'btn btn-light', type: 'button', id: 'goal-remove', text: 'Remove goal', onclick: () => { if (confirm(`Remove ${g.title}? Its tasks and habits stay on your board.`)) removeGoal(g); } })),
    h('p', { class: 'muted small', text: 'A missed week never resets a goal. Goals add no gems: each step already earns its own.' }));
}
/** + Add a step: one of her tasks or habits, or a new task by name. */
function goalAddForm(g) {
  const inGoal = new Set((g.steps || []).map(s => `${s.kind}:${s.id}`));
  const b = goalBoard();
  const pick = h('select', { id: 'goal-add-pick' }, h('option', { value: '', text: 'Pick a task or habit…' }),
    b.tasks.length ? h('optgroup', { label: 'Tasks' }, b.tasks.filter(t => !inGoal.has(`task:${t.id}`)).map(t => h('option', { value: `task:${t.id}`, text: t.name }))) : null,
    b.habits.length ? h('optgroup', { label: 'Habits' }, b.habits.filter(x => !inGoal.has(`habit:${x.id}`)).map(x => h('option', { value: `habit:${x.id}`, text: x.name }))) : null);
  const weeks = h('input', { type: 'number', id: 'goal-add-weeks', min: '1', max: '52', step: '1', value: '4', inputmode: 'numeric' });
  const fresh = h('input', { type: 'text', id: 'goal-add-new', maxlength: String(MAX_TODO_TITLE), autocomplete: 'off', placeholder: 'Or type a new task' });
  return h('div', { class: 'goal-add', id: 'goal-add-box' },
    h('label', { for: 'goal-add-pick', text: 'Add a step' }), pick,
    h('label', { for: 'goal-add-weeks', class: 'small', text: 'For a habit: weeks on track' }), weeks,
    fresh,
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn', type: 'button', id: 'goal-add-save', text: 'Add', onclick: () => goalAddStep(g, pick.value, Number(weeks.value), fresh.value) }),
      h('button', { class: 'btn btn-light', type: 'button', id: 'goal-add-cancel', text: 'Cancel', onclick: () => { goalView.adding = false; renderGoals(); } })));
}
async function goalAddStep(g, picked, weeks, freshName) {
  const err = t => { $('goals-error').textContent = t; announce(t); };
  let step = null;
  const name = cleanTitle(freshName || '');
  if (name) {
    if (name.length > MAX_TODO_TITLE) return err(`Keep the name to ${MAX_TODO_TITLE} characters.`);
    const t = await guarded(null, () => store.addTodo(name));
    if (!t) return;
    step = { kind: 'task', id: t.id };
  } else if (picked) {
    const [kind, id] = [picked.slice(0, picked.indexOf(':')), picked.slice(picked.indexOf(':') + 1)];
    if (kind === 'habit' && !(Number.isInteger(weeks) && weeks >= 1 && weeks <= 52)) return err('Pick 1 to 52 weeks.');
    step = { kind, id, weeks };
  } else return err('Pick a task or habit, or type a new task.');
  const next = addStep(goalsOf().find(x => x.id === g.id) || g, step);
  if (!next) return err(`That step is already there, or the goal holds ${MAX_GOAL_STEPS} steps.`);
  goalView.adding = false;
  await saveGoal(next);
}
async function goalStepOff(g, s) {
  await saveGoal(removeStep(g, s.kind, s.id));
}
async function saveGoal(goal, close = false) {
  const list = goalsOf().map(x => (x.id === goal.id ? goal : x));
  try { await store.saveBoardKey('goals', list); }
  catch (e) { $('goals-error').textContent = store.closed ? 'A newer version is ready. Reloading…' : e.code === 'invalid' ? e.message : 'Not saved. Try again.'; return; }
  await reload();
  if (close) { $('goals').close(); goalView = null; announce(goal.archived ? `${goal.title} put away.` : `${goal.title} finished.`); return; }
  renderGoals();
}
async function removeGoal(g) {
  try { await store.saveBoardKey('goals', goalsOf().filter(x => x.id !== g.id)); } catch { $('goals-error').textContent = 'Not saved. Try again.'; return; }
  $('goals').close(); goalView = null;
  await reload();
  ui.notice = `Removed the goal ${g.title}. Its tasks and habits are still on your board.`;
  announce(ui.notice);
  render();
}
async function startGoal() {
  const v = goalView;
  if (!v || v.mode !== 'setup') return;
  const t = templateByKey(v.key);
  const today = todayKey();
  const err = x => { $('goals-error').textContent = x; announce(x); };
  if (t.ask === 'trip' && !isDateKey(v.answers.trip)) return err('Pick the trip date.');
  if (t.ask === 'trip' && v.answers.trip < today) return err('Pick a date from today on.');
  const plan = goalPlan(t, v.answers, goalBoard(), today);
  plan.items = plan.items.filter(i => !v.off.has(i.key));
  const bad = cantStart(goalsOf(), plan, today);
  if (bad) return err(bad);
  const rows = plan.items.filter(i => !i.existing && i.kind === 'habit').map(i => ({ name: i.name, category: 'Habits', rule: i.rule }));
  const todos = plan.items.filter(i => !i.existing && i.kind === 'task').map(i => ({ name: i.name, due: i.due ? { date: i.due, time: null } : null, ...(i.note ? { note: i.note } : {}) }));
  const made = await guarded(null, async () => {
    const r = rows.length || todos.length ? await store.addPack({ rows, todos }) : { rows: [], todos: [] };
    let dateId = null, listId = null;
    if (plan.date) {
      const d = { id: newId(), createdAt: now(), title: plan.date.title, kind: plan.date.kind, date: plan.date.date, repeat: 'once', headsUp: 7, pinned: false };
      await store.saveBoardKey('dates', [...datesOf(), d]);
      dateId = d.id;
    }
    if (plan.list && canAddList(listsOf())) {
      const l = { ...newList(plan.list, newId, now(), 'Packing'), link: dateId ? { kind: 'date', id: dateId } : null };
      await store.saveBoardKey('lists', [...listsOf(), l]);
      listId = l.id;
    }
    return { r, dateId, listId };
  });
  if (!made) return;
  await reload();
  // Each step is the item already on the board, or the one just added (found by name if the store kept an older one).
  const key = n => String(n).trim().toLowerCase();
  const find = i => i.existing || (i.kind === 'habit' ? made.r.rows : made.r.todos).find(x => key(x.name) === key(i.name))?.id
    || (i.kind === 'habit' ? state.rows.filter(x => !x.archived && !x.todo) : openTasks()).find(x => key(x.name) === key(i.name))?.id || null;
  const steps = plan.items.map(i => ({ kind: i.kind, id: find(i), ...(i.kind === 'habit' ? { weeks: i.weeks } : {}) })).filter(s => s.id);
  const goal = { id: newId(), title: plan.title, template: plan.template, start: today, aim: plan.aim, steps, listId: made.listId, dateId: made.dateId };
  try { await store.saveBoardKey('goals', [...goalsOf(), goal]); }
  catch (e) { return err(e.code === 'invalid' ? e.message : 'Not saved. Try again.'); }
  await reload();
  announce(`Started ${goal.title}: ${steps.length} ${steps.length === 1 ? 'step' : 'steps'}.`);
  openGoals({ mode: 'goal', id: goal.id, adding: !steps.length });
}
/**
 * One celebration when a goal is reached, said once (kept in the settings). It waits while a checklist
 * is part-way done, so it never cuts into one.
 */
async function goalCheer() {
  if (CLASSIC) return;
  const s = settingsOf();
  const cheered = s.goalsCheered || {};
  const ctx = goalCtx();
  const fresh = goalsOf().filter(g => goalActive(g) && !cheered[g.id] && goalProgress(g, ctx).reached);
  if (!fresh.length) return;
  if (states.some(st => st.items && st.total > 0 && !st.reached && st.status !== 'paused')) return;
  const g = fresh[0];
  try { await store.setKv('settings', { ...(state.kv.settings || {}), goalsCheered: { ...cheered, [g.id]: todayKey() } }); state.kv.settings = { ...(state.kv.settings || {}), goalsCheered: { ...cheered, [g.id]: todayKey() } }; } catch { return; }
  ui.goalCheer = { id: g.id, title: g.title, icon: goalIcon(g), template: g.template };
  ui.notice = `Goal reached: ${g.title}! Every step is done.`;
  announce(ui.notice);
  render();
}

// m4.20 Week ahead: the next 7 days on one page. Pencil marks ("Walking (planned)") earn nothing and a
// past day's marks go away by themselves. Opened from the Tasks header or the Plan the week habit.
let weekView = null;   // {offset: 0|7, pick: null | {kind: 'mark', habitId} | {kind: 'task', id}, fromRow}
const marksOf = () => (Array.isArray(state.kv.weekPlan) ? state.kv.weekPlan : []);
const openTasks = () => [...readyTodos(states, todayKey()), ...comingUp(states, todayKey())].map(s => s.row);
function openWeek(fromRow = null) {
  weekView = { offset: 0, pick: null, fromRow };
  $('wa-error').textContent = '';
  renderWeek();
  if (!$('wa').open) $('wa').showModal();
}
function renderWeek() {
  const v = weekView;
  if (!v) return;
  const today = todayKey();
  const days = weekDays(today, v.offset);
  $('wa-title').replaceChildren(artPic('spot-weekahead', 112, '', 'title-pic'), `Week ahead · ${dateLabel(days[0], state.zone)} – ${dateLabel(days[6], state.zone)}`);
  const habitName = id => { const r = rowById(id); return r && !r.archived && !r.todo ? r.name : null; };
  const tasks = openTasks();
  const preps = CLASSIC ? [] : headsUpDue(datesOf(), today).map(x => ({ id: x.d.id, title: x.d.title }));
  const blocks = weekBlocks({ days, tasks, dates: datesOf(), marks: marksOf(), habitName, ...(CLASSIC ? {} : { today, preps }) });
  const chips = fitChips(states);
  // m4.21: a step of a goal shows the goal's name as a small tag.
  const tags = CLASSIC ? new Map() : goalTags(goalsOf(), state.rows, state.events);
  const tagOf = id => (tags.get(id) ? h('small', { class: 'wa-goal', 'data-goal-tag': tags.get(id)[0], text: ` · ${tags.get(id).join(', ')}` }) : null);
  const undated = tasks.filter(t => !t.due);
  const picking = v.pick;
  const pickName = picking ? (picking.kind === 'mark' ? habitName(picking.habitId) : (rowById(picking.id) || {}).name) : '';
  const itemEl = (it, day) => it.kind === 'prep'
    ? h('p', { class: 'wa-item wa-prep', 'data-week-prep': it.id, text: `Prepare: ${it.title}` })
    : it.overdue
      ? h('button', { class: 'link-btn wa-item wa-task wa-overdue', type: 'button', 'data-week-task': it.id, 'data-overdue': 'true', onclick: () => weekOpenTask(it.id) }, `Overdue · ${it.title}`, tagOf(it.id))
    : it.kind === 'date'
    ? h('p', { class: 'wa-item wa-date', 'data-week-date': it.id }, artPic(dateIcon(datesOf().find(d => d.id === it.id) || { kind: it.holiday ? 'holiday' : 'other', holiday: it.holiday }), 96, '★ ', 'wa-pic'), it.title)
    : it.kind === 'task'
      ? h('button', { class: 'link-btn wa-item wa-task', type: 'button', 'data-week-task': it.id, onclick: () => weekOpenTask(it.id) }, `${it.time ? clockLabel(it.time) + ' · ' : ''}${it.title}`, tagOf(it.id))
      : h('button', { class: 'link-btn wa-item wa-mark', type: 'button', 'data-week-mark': it.id, 'aria-label': `Remove the pencil mark: ${it.title}`, onclick: () => weekMark(it.id, day, true) }, `${it.title} (planned) ✕`, tagOf(it.id));
  const dayEl = b => h('section', { class: 'wa-day' + (b.day === today ? ' is-today' : ''), 'data-day': b.day },
    h('button', { class: 'wa-day-head', type: 'button', 'data-action': 'wa-day', disabled: !picking, 'aria-label': picking ? `Put ${pickName} on ${dateLabel(b.day, state.zone)}` : dateLabel(b.day, state.zone),
      onclick: () => weekPlace(b.day) },
      h('strong', { text: b.day === today ? 'Today' : dateLabel(b.day, state.zone) }), picking ? h('span', { class: 'wa-put', text: ' + here' }) : null),
    b.items.length ? h('div', { class: 'wa-items' }, b.items.map(it => itemEl(it, b.day))) : h('p', { class: 'muted small wa-free', text: 'Free' }));
  $('wa-body').replaceChildren(
    picking ? h('p', { class: 'note', id: 'wa-picking', role: 'status' }, `Tap a day for ${pickName}. `, h('button', { class: 'link-btn', type: 'button', 'data-action': 'wa-cancel', text: 'Cancel', onclick: () => { v.pick = null; renderWeek(); } })) : '',
    chips.length ? h('div', { class: 'wa-fit', id: 'wa-fit' }, h('p', { class: 'small', text: 'Fit these in (optional):' }),
      h('div', { class: 'chip-row' }, chips.map(c => h('button', { class: 'chip', type: 'button', 'data-fit': c.id, 'aria-pressed': String(!!picking && picking.habitId === c.id),
        text: `${c.name} · ${c.left} to go`, onclick: () => { v.pick = { kind: 'mark', habitId: c.id }; renderWeek(); } })))) : '',
    h('div', { class: 'wa-days', id: 'wa-days' }, blocks.map(dayEl)),
    h('div', { class: 'row-actions' },
      v.offset ? h('button', { class: 'link-btn', type: 'button', id: 'wa-prev', text: '‹ This week', onclick: () => { v.offset = 0; v.pick = null; renderWeek(); } })
        : h('button', { class: 'link-btn', type: 'button', id: 'wa-next', text: 'Next 7 days ›', onclick: () => { v.offset = 7; v.pick = null; renderWeek(); } })),
    undated.length ? h('details', { id: 'wa-undated', open: !!(picking && picking.kind === 'task') }, h('summary', { text: `No date yet (${undated.length})` }),
      h('p', { class: 'muted small', text: 'Tap one, then a day, to give it that date.' }),
      h('div', { class: 'wa-items' }, undated.map(t => h('button', { class: 'link-btn wa-item', type: 'button', 'data-week-undated': t.id, 'aria-pressed': String(!!picking && picking.id === t.id), text: t.name,
        onclick: () => { v.pick = { kind: 'task', id: t.id }; renderWeek(); } })))) : '',
    v.fromRow ? weekTickOffer(v.fromRow) : '',
    h('p', { class: 'muted small', text: 'Pencil marks are only a plan: they earn nothing, and past ones go away.' }));
}
/** From the Plan the week habit, Done offers to tick its "Look at next week" item. */
function weekTickOffer(rowId) {
  const st = states.find(s => s.row.id === rowId);
  const it = st && st.items && st.ready ? st.items.find(x => !x.done && /^Look at next week/.test(x.name)) : null;
  if (!it) return '';
  return h('div', { class: 'row-actions' }, h('button', { class: 'btn btn-light', type: 'button', id: 'wa-tick', text: `Tick “${it.name}”`,
    onclick: async () => { $('wa').close(); weekView = null; await logAmount(st, 1, it.id); } }));
}
async function weekPlace(day) {
  const v = weekView;
  if (!v || !v.pick) return;
  const p = v.pick;
  if (p.kind === 'mark') return weekMark(p.habitId, day);
  const row = rowById(p.id);
  if (!row) { v.pick = null; renderWeek(); return; }
  if (!(await guarded(null, () => store.setTodo(row.id, { due: { date: day, time: null } })))) return;
  v.pick = null;
  await reload();
  renderWeek();
  announce(`${row.name}: ${dateLabel(day, state.zone)}.`);
}
async function weekMark(habitId, day, remove = false) {
  const v = weekView;
  const marks = marksOf();
  const next = remove ? removeMark(marks, habitId, day) : addMark(marks, habitId, day);
  if (next === null) { $('wa-error').textContent = 'That’s a lot of plans already. Remove one first.'; return; }
  try { await store.saveBoardKey('weekPlan', next); } catch { $('wa-error').textContent = 'Not saved. Try again.'; return; }
  if (v) v.pick = null;
  await reload();
  renderWeek();
}
function weekOpenTask(id) {
  const row = rowById(id);
  if (!row) return;
  $('wa').close(); weekView = null;
  ui.view = 'focus'; ui.pane = 'tasks'; ui.taskMode = 'todo'; saveTab();
  ui.remindFor = row.id; ui.remindDraft = null;
  render();
  document.querySelector(`[data-todo="${row.id}"]`)?.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
}

/** The slim countdown line and today's card at the top of Habits. */
function datesOnHabits() {
  if (CLASSIC) return [];
  const today = todayKey();
  const out = [];
  for (const x of datesToday(datesOf(), today)) {
    if ((ui.dateTodayClosed || []).includes(`${x.d.id}|${today}`)) continue;
    out.push(h('div', { class: 'date-today', 'data-date-today': x.d.id, role: 'status' },
      h('p', { class: 'pic-line' }, artPic(dateIcon(x.d), 96, '', 'inline-pic'), `Today: ${x.d.title}`),
      h('button', { class: 'link-btn', type: 'button', 'data-action': 'date-today-close', 'aria-label': 'Close', text: '✕', onclick: () => { ui.dateTodayClosed = [...(ui.dateTodayClosed || []), `${x.d.id}|${today}`]; render(); } })));
  }
  // Final demo (m4.23): at most one card above the habits. The welcome back (with last week's recap)
  // comes first, then the holiday card; the others wait for a later open. The countdown line always stays.
  const helloUp = !!ui.hello;
  // The holiday's day is noted on load as before (holidayToday saves it), so a reload or Put back saves nothing new;
  // the card itself waits until the welcome back is closed.
  const due = holidayToday(today);
  const card = helloUp ? null : due;
  // A board already in use hears about Dates once, in one line it can close; a new board doesn't.
  const settled = state.events.some(e => e.type === 'log' && e.boardDate && daysBetween(e.boardDate, today) >= 7);
  if (!helloUp && !card && !datesOf().length && settled && !settingsOf().datesHello) {
    out.push(h('div', { class: 'date-today date-new', id: 'dates-new' },
      h('p', { class: 'small', text: 'New: count down to birthdays, trips and holidays. Tap “+ Add”, then “A date to look forward to”.' }),
      h('button', { class: 'link-btn', type: 'button', 'data-action': 'dates-new-close', 'aria-label': 'Close', text: '✕', onclick: async () => { await guarded(null, () => store.setKv('settings', { ...(state.kv.settings || {}), datesHello: true }).then(() => true)); await reload(); } })));
  }
  const s = slimLine(datesOf(), today);
  if (s && s.days > 0) {
    out.push(h('button', { class: 'countdown-line', type: 'button', id: 'countdown-line', onclick: () => openDates() },
      artPic(dateIcon(s.d), 96, '', 'line-pic'),
      h('strong', { text: s.days === 1 ? 'Tomorrow' : `${s.days} days` }), `${s.days === 1 ? ':' : ' to'} ${s.d.title}${s.more ? ` · ${s.more} more` : ''} ›`));
  } else if (datesOf().length) {
    out.push(h('button', { class: 'link-btn countdown-line', type: 'button', id: 'countdown-line', onclick: () => openDates(), text: 'Dates ›' }));
  }
  // m4.18: at most one holiday card a day, under the line.
  if (card) {
    out.push(h('div', { class: 'date-today holiday-card', id: 'holiday-card', 'data-holiday': card.hol.key },
      h('p', { class: 'pic-line' }, artPic(dateIcon({ kind: 'holiday', holiday: card.hol.key }), 96, '', 'inline-pic'), `${card.hol.title} is coming. Add a countdown?`),
      h('div', { class: 'row-actions' },
        h('button', { class: 'btn', type: 'button', 'data-action': 'holiday-add', text: 'Add', onclick: () => answerHoliday(card, true) }),
        h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'holiday-no', text: 'Not this year', onclick: () => answerHoliday(card, false) }))));
  }
  return out;
}

/**
 * m4.26 (pack sweep F17): the "Holidays" list inside Dates, opened by the user. One tap adds the same
 * Date a holiday card adds. It reads and writes nothing else: no "Not this year", no card counts.
 */
function holidayPicks(today) {
  const have = new Set(datesOf().map(d => d.holiday).filter(Boolean));
  const list = HOLIDAYS.map(hol => ({ hol, d: holidayDate(hol, today) })).sort((a, b) => (a.d.date < b.d.date ? -1 : a.d.date > b.d.date ? 1 : 0));
  // m4.31 (Recheck 5): the folded list shows how many it holds and an arrow, so it doesn't look empty.
  return h('details', { id: 'dates-holidays', class: 'holidays-fold', open: ui.holidaysOpen || null, ontoggle: e => { ui.holidaysOpen = e.target.open; } },
    h('summary', { 'aria-label': `Holidays, ${list.length}` }, h('span', { text: `Holidays (${list.length}) ` }), h('span', { class: 'fold-arrow', 'aria-hidden': 'true', text: '›' })),
    h('div', { class: 'date-list' }, list.map(x => h('div', { class: 'date-item has-pic hol-pick', 'data-hol': x.hol.key },
      artPic(dateIcon(x.d), 96, '', 'date-pic'),
      h('span', { class: 'date-text' }, h('strong', { text: x.hol.title }), h('small', { text: farLabel(x.d.date, today, state.zone) })),
      have.has(x.hol.key) ? h('small', { class: 'muted hol-have', text: 'In your Dates' })
        : h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'hol-add', text: 'Add', onclick: () => addHolidayPick(x.hol.key) })))),
    h('p', { class: 'muted small', text: 'Tap Add to count down to one. It comes back every year.' }));
}
async function addHolidayPick(key) {
  const hol = HOLIDAYS.find(x => x.key === key);
  if (!hol || datesOf().some(d => d.holiday === key)) return;
  const d = { ...holidayDate(hol, todayKey()), id: newId(), createdAt: now() };
  const ok = await guarded(null, async () => { await store.saveBoardKey('dates', [...datesOf(), d]); return true; });
  if (!ok) return;
  await reload();
  const n = daysBetween(todayKey(), d.date);
  announce(`Added ${hol.title}: ${n === 1 ? 'tomorrow' : `${n} days to go`}.`);
  if ($('dates').open && dateView && dateView.mode === 'list') renderDates();
}

/** The board's first day: the earliest row made or log written (a date key), or undefined on an empty board. */
function firstUseDay() {
  return [...state.rows.map(r => r.createdAt && localDate(Date.parse(r.createdAt), state.zone)), ...state.events.map(e => e.boardDate)].filter(isDateKey).sort()[0];
}

/** The holiday card due today (m4.18). Showing it counts as one of its 3 showings, once a day. */
function holidayToday(today) {
  const s = settingsOf();
  const card = holidayCard({ dates: datesOf(), holidayNo: state.kv.holidayNo, shows: s.holidayShows, answeredOn: s.holidayAnswered, today, since: firstUseDay(), on: holidaysOn(s, state.zone) });
  if (!card) return null;
  const k = `${card.hol.key}:${card.year}`;
  const seen = (s.holidayShows || {})[k];
  if ((!seen || seen.last !== today) && ui.holidayCounted !== `${k}|${today}`) {
    ui.holidayCounted = `${k}|${today}`;
    // Only this year's entries are kept, so the record never grows.
    const shows = Object.fromEntries(Object.entries(s.holidayShows || {}).filter(([x]) => Number(x.split(':')[1]) >= Number(today.slice(0, 4))));
    shows[k] = { n: (seen ? seen.n : 0) + 1, last: today };
    store.setKv('settings', { ...(state.kv.settings || {}), holidayShows: shows }).then(() => { state.kv.settings = { ...(state.kv.settings || {}), holidayShows: shows }; }).catch(() => {});
  }
  return card;
}
async function answerHoliday(card, add) {
  const today = todayKey();
  const ok = await guarded(null, async () => {
    if (add) await store.saveBoardKey('dates', [...datesOf(), { ...card.d, id: newId(), createdAt: now() }]);
    else await store.saveBoardKey('holidayNo', { ...(state.kv.holidayNo || {}), [card.hol.key]: card.year });
    await store.setKv('settings', { ...(state.kv.settings || {}), holidayAnswered: today });
    return true;
  });
  if (!ok) return;
  // The holiday card's Add offers no Calendar: phones already show holidays.
  ui.notice = add ? `Added ${card.hol.title}: ${daysWords(card.days).toLowerCase() === 'tomorrow' ? 'tomorrow' : `${card.days} days to go`}. Change it or remove it from the Dates list.` : `No ${card.hol.title} countdown this year.`;
  announce(ui.notice);
  await reload();
}

/** Heads-up day: "Prepare: Mom’s birthday is Sun, Dec 13 (in 7 days)" on Tasks, with Make it a task and Got it. */
function datePrepCards(today) {
  if (CLASSIC) return [];
  return headsUpDue(datesOf(), today).map(x => h('article', { class: 'todo-card date-prep', 'data-prep': x.d.id },
    h('div', { class: 'todo-text' }, h('p', { class: 'todo-prepare', text: 'Prepare' }),
      h('p', { class: 'todo-name', text: `${x.d.title} is ${dateLabel(x.on, state.zone)} (in ${x.days} ${x.days === 1 ? 'day' : 'days'})` })),
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn', type: 'button', 'data-action': 'prep-task', text: 'Make it a task', onclick: () => prepToTask(x.d.id) }),
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'prep-ok', text: 'Got it', onclick: () => prepHandled(x.d.id) }),
      (() => { const l = listFor(listsOf(), 'date', x.d.id); return l ? h('button', { class: 'link-btn', type: 'button', 'data-action': 'open-list', text: `Open ${l.name}`, onclick: () => openListById(l.id) }) : null; })())));
}
async function markHeadsUp(id) {
  const today = todayKey();
  const list = datesOf().map(d => (d.id === id ? { ...d, headsUpYear: Number(dateNext(d, today).slice(0, 4)) } : d));
  await store.saveBoardKey('dates', list);
}
async function prepHandled(id) {
  if ((await guarded(null, () => markHeadsUp(id).then(() => true))) === undefined) return;
  await reload();
}
async function prepToTask(id) {
  const d = datesOf().find(x => x.id === id);
  if (!d) return;
  const p = prepTask(d, todayKey());
  const row = await guarded(null, async () => {
    const t = await store.addTodo(p.name);
    const r = await store.setTodo(t.id, { due: { date: p.due, time: null } });
    await markHeadsUp(id);
    return r;
  });
  if (!row) return;
  const text = `Added ${row.name} for ${dateLabel(p.due, state.zone)}. Change its name or date whenever you like.`;
  todoNote(row.id, text, 8000);
  announce(text);
  focusTask(row.id);
  await reload();
}

// ---------- preview copy: a sample board ----------
/**
 * Fills the preview copy with a made-up board, so the look can be seen full of life. Only
 * the preview channel shows the button. The board that was there is kept as a saved board,
 * like any restore.
 */
async function loadSample() {
  if (!IS_PREVIEW) return;
  if (state.rows.length && !confirm('Replace this preview board with the sample board? The current one is kept as a saved board in Settings.')) return;
  const data = buildSample(now(), state.zone);
  try { await store.restoreData(data, { reason: 'before-restore' }); }
  catch { ui.notice = 'The sample board could not be loaded. Nothing was changed.'; render(); return; }
  ui.view = 'focus'; ui.pane = 'habits'; ui.moreFor = null; ui.exactFor = null; ui.rowMsg = {};
  await reload();
  ui.notice = 'Sample board loaded. It is made-up data for trying the look.';
  render();
}

// ---------- M3.6: look and routines (Quick log removed in m4.10.3) ----------
// The look. "Cozy" is the app's main look (an evening room in dark mode, soft lilac in light
// mode); the earlier board looks stay selectable. `data-mode` is the light or dark actually
// in use, worked out here once so the styles don't have to repeat every rule three times.
const OLD_LOOKS = ['plain', 'wood', 'slate', 'pastel'];
// Tidepool (John, 2026-12-03) is the main look now. It is the Cozy layout with its own colours and art: the page carries
// data-look="cozy" and data-skin="tide", so every Cozy rule still applies and tide.css repaints it.
const lookOf = s => (OLD_LOOKS.includes(s.look) || s.look === 'cozy' ? s.look : 'tide');
const isTide = () => document.documentElement.dataset.skin === 'tide';
const darkQuery = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
/**
 * The first time this version opens a board, the look is set to Cozy once, whatever was saved
 * before, and a board that already has something on it gets a short note. It is recorded in
 * the settings (one flag), so it never happens a second time; every look stays selectable.
 */
const LOOK_SWITCH = 'gemletLook', TIDE_SWITCH = 'tideLook';
async function switchLookOnce() {
  const s = settingsOf();
  // Once for Gemlet's look, and once more for Tidepool: each board is switched one time, with a note.
  if (s[LOOK_SWITCH] && s[TIDE_SWITCH]) return;
  const hadBoard = state.rows.length > 0 || !!state.kv.setupDone;
  // John, 2026-12-04: a brand-new board (first open ever: no rows, no setup, never switched, no colour chosen)
  // starts in Dark (dusk on Tidepool). Settings › Colors still offers Light and Match this phone.
  // A board that already exists keeps whatever it had, including "Match this phone".
  const fresh = !hadBoard && !s[LOOK_SWITCH] && !s[TIDE_SWITCH] && s.theme === undefined;
  try { await store.setKv('settings', { ...s, look: 'tide', [LOOK_SWITCH]: s[LOOK_SWITCH] || 1, [TIDE_SWITCH]: 1, ...(fresh ? { theme: 'dark' } : {}) }); } catch { return; }   // tried again next time
  // One message per open (PM, 2026-12-03): with the look note, the hello card (welcome back, Monday recap) waits for the next open.
  // The recap is marked seen only when it is shown, so it still shows once.
  if (hadBoard) { ui.notice = 'You’re on the new Tidepool look. You can change it in Settings.'; ui.helloReady = true; ui.hello = null; }
  await reload();
}

function applyLook() {
  const s = settingsOf();
  const root = document.documentElement;
  if (s.theme === 'light' || s.theme === 'dark') root.dataset.theme = s.theme; else delete root.dataset.theme;
  const look = lookOf(s);
  if (look === 'plain') delete root.dataset.look; else root.dataset.look = look === 'tide' ? 'cozy' : look;
  if (look === 'tide') root.dataset.skin = 'tide'; else delete root.dataset.skin;
  const dark = s.theme === 'dark' || (s.theme !== 'light' && !!darkQuery && darkQuery.matches);
  root.dataset.mode = dark ? 'dark' : 'light';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = look === 'tide' ? (dark ? '#142c31' : '#cfe6dc') : look === 'cozy' ? (dark ? '#1b1442' : '#b9a0ec') : '#0a5279';
}
const isCozy = () => document.documentElement.dataset.look === 'cozy';

/** The heading for the cozy look: the screen's own title and a line under it. */
// ---------- the bottom bar: Tasks | Habits | Progress | Settings ----------
// Tasks holds everything one-off or dated; Habits holds everything repeating that is logged,
// as Today (what is ready now) or All (every habit, grouped). The tab last used is remembered
// on this device only.
const TAB_KEY = DB_NAME + '-tab';
function saveTab() {
  if (CLASSIC) return;
  // Pre-wife audit: only Habits (Today or All) and Tasks are remembered; Progress keeps the one before it.
  if (ui.view === 'review') return;
  try { localStorage.setItem(TAB_KEY, ui.view === 'board' ? 'all' : ui.pane); } catch { /* not remembered */ }
}
function loadTab() {
  let v = null;
  try { v = localStorage.getItem(TAB_KEY); } catch { /* default below */ }
  if (v === 'tasks') { ui.view = 'focus'; ui.pane = 'tasks'; }
  else if (v === 'all') { ui.view = 'board'; ui.pane = 'habits'; }
  else { ui.view = 'focus'; ui.pane = 'habits'; }
}
function go(view, pane) {
  if (ui.view !== view || ui.pane !== pane) putUndoAway();
  ui.view = view; ui.pane = pane;
  ui.moved = null; ui.moreFor = null; ui.exactFor = null; ui.notice = ''; ui.reviewWeek = null; ui.packNudge = null;
  saveTab();
  render();
  window.scrollTo(0, 0);
}
// ---------- hello on open: "welcome back" after quiet days, and last week's recap on a new week ----------
/**
 * Worked out once a visit, at the first look. The greeting comes before any log is needed; the
 * recap shows on the first open of a new week, when last week had any effort, and only kind words.
 */
const HELLO_KEY = DB_NAME + '-hello-ok';
function prepareHello() {
  if (CLASSIC || ui.helloReady || !state.kv.setupDone) return;
  ui.helloReady = true;
  // One message per open: an open that will show the Tidepool look note (switchLookOnce) shows no hello card.
  // Nothing is marked seen, so the card shows on the next open.
  if (!settingsOf()[TIDE_SWITCH]) return;
  const today = todayKey();
  if (!state.rows.some(r => !r.archived && !r.todo)) return;
  const hello = {};
  const gap = daysSinceLastLog(state.events, today, state.zone);
  let okToday = false;
  try { okToday = localStorage.getItem(HELLO_KEY) === today; } catch { /* no storage */ }
  if (isWelcomeBack(gap) && !okToday) {
    hello.greet = `Welcome back! It’s been ${gap} days. Pick one small thing to start`
      + (fun('welcome') ? gw('; your first log today adds a bonus bead to your jar.') : '.');
  }
  const thisWeek = weekStartOf(today), last = addDays(thisWeek, -7);
  // m4.33 (first-week demo 5): no "Last week" card until the board has been in use for at least 7 days.
  const first = firstUseDay();
  const weekOld = !!first && daysBetween(first, today) >= 7;
  if (fun('recap') && weekOld && state.kv.recapSeen !== thisWeek) {
    const recap = lastWeekRecap(last);
    // Marked seen only when it is actually shown on Habits › Today (renderHello), review m4.6 L1.
    if (recap) { hello.recap = recap; hello.seenKey = thisWeek; }
  }
  ui.hello = hello.greet || hello.recap ? hello : null;
}

/** Last week's effort, row by row ("Walking: 2 days"), with one kind line; null when nothing was logged. */
function lastWeekRecap(week) {
  const end = addDays(week, 6);
  const lines = [];
  let effortDays = 0;
  for (const rv of weekReview(state.rows, state.events, week, end, state.zone)) {
    if (rv.row.todo) continue;
    const days = rv.strip.filter(c => c.amount > 0).length;
    if (!days) continue;
    effortDays += days;
    const sum = rv.strip.reduce((s, c) => s + c.amount, 0);
    const byAmount = rv.rule.period !== 'day' && rv.rule.counting !== 'distinct-day' && !isChecklist(rv.rule);
    lines.push({ days, text: byAmount ? `${rv.row.name}: ${sum} ${unitWord(rv.rule.unit, sum)}` : `${rv.row.name}: ${days} ${days === 1 ? 'day' : 'days'}` });
  }
  if (!lines.length) return null;
  lines.sort((a, b) => b.days - a.days);
  const shown = lines.slice(0, 4).map(l => l.text);
  if (lines.length > 4) shown.push(`and ${lines.length - 4} more`);
  const onTrack = fun('weeks') && (weeksNow(todayKey()).weeks.find(w => w.week === week) || {}).onTrack;
  const kind = onTrack ? 'That week was on track. Lovely and steady.' : effortDays >= 3 ? 'Steady effort. Every bit counts.' : 'A start is a start, and this week is fresh.';
  return { week, lines: shown, kind };
}

function renderHello(show) {
  const box = $('hello');
  const v = show && ui.hello;
  box.hidden = !v;
  if (!v) { box.replaceChildren(); return; }
  // Once a week: the recap counts as seen the first time it is on screen. If this is not saved, it shows again next time.
  if (v.recap && !v.recapShown) {
    v.recapShown = true;
    store.setKv('recapSeen', v.seenKey).then(() => { state.kv.recapSeen = v.seenKey; }).catch(() => {});
  }
  // Final demo (m4.23): with a welcome back, last week's recap shrinks to one line inside the same card.
  box.classList.toggle('hello-compact', !!(v.greet && v.recap));
  // Review m4.6 M1: only real elements go in (replaceChildren would print a null as the word "null").
  box.replaceChildren(...[
    v.greet ? h('p', { class: 'hello-greet', id: 'hello-greet', text: v.greet }) : null,
    v.recap ? h('div', { class: 'hello-recap', id: 'hello-recap', 'data-week': v.recap.week },
      h('p', { class: 'hello-title', text: `Last week (from ${dateLabel(v.recap.week, state.zone)})` }),
      h('ul', { class: 'hello-lines' }, v.recap.lines.map(t => h('li', { text: t }))),
      h('p', { class: 'hello-kind', text: v.recap.kind })) : null,
    h('div', { class: 'row-actions' }, h('button', { class: 'btn btn-light', type: 'button', id: 'hello-ok', text: 'OK', onclick: () => {
      // Codex demo 3 (m4.11): OK on "Welcome back" holds for the rest of the day (this device), so it isn't said again.
      if (v.greet) try { localStorage.setItem(HELLO_KEY, todayKey()); } catch { /* private mode: shown again next open */ }
      ui.hello = null; render(); } })),
  ].filter(Boolean));
}

// ---------- m4.30: keeping the board safe on iPhone (Audits data-safety D1 and D2) ----------
/**
 * D1: a board started in a Safari tab is not in the Home Screen app (iPhone keeps them apart), and
 * Safari can delete a tab's data after 7 days without a visit. Display only: nothing is saved.
 */
function renderHomeBox(showSetup) {
  const box = $('home-box');
  const show = inSafariTab();
  box.hidden = !show;
  if (!show) { box.replaceChildren(); return; }
  box.classList.toggle('home-strip', !showSetup);
  if (showSetup) {
    box.replaceChildren(
      h('p', { class: 'hello-greet', id: 'home-first' }, h('strong', { text: 'Add Gemlet to your Home Screen first.' }), ' Your board is kept there, not in this Safari tab.'),
      h('ol', { class: 'home-steps' },
        h('li', { text: 'Tap the Share button (the square with an arrow) in Safari.' }),
        h('li', { text: 'Tap Add to Home Screen (scroll down if you don’t see it), then Add.' }),
        h('li', { text: 'Open Gemlet from the new icon on your Home Screen, and start there.' })));
    return;
  }
  box.replaceChildren(
    h('p', { class: 'hello-greet', id: 'home-strip' }, h('strong', { text: 'This board is in Safari.' }), ' Safari can delete it after a week without a visit. To keep it: back up, then restore the backup in the Home Screen app.'),
    h('div', { class: 'row-actions' }, h('button', { class: 'btn btn-light', type: 'button', id: 'home-backup', text: 'Back up…', onclick: openSettings })));
}

/**
 * D2: a gentle backup reminder once the board has been used on an earlier day and the last backup
 * is missing or 7+ days old. "Later" is kept on this device only (localStorage, like the hello
 * card), never in the board or its backups, and hides the card for 3 days.
 */
const BACKUP_LATER_KEY = DB_NAME + '-backup-later';
const BACKUP_EVERY_DAYS = 7, BACKUP_LATER_DAYS = 3;
function backupDue() {
  if (CLASSIC || !state.kv.setupDone) return null;
  const today = todayKey();
  const dayStart = startOfDate(today, state.zone);
  if (!state.events.some(e => e && e.at && Date.parse(e.at) < dayStart)) return null;
  const last = state.kv.lastExport ? Date.parse(state.kv.lastExport) : NaN;
  const ago = isFinite(last) ? Math.floor((now() - last) / 86400000) : null;
  if (ago !== null && ago < BACKUP_EVERY_DAYS) return null;
  let later = null;
  try { later = localStorage.getItem(BACKUP_LATER_KEY); } catch { /* no storage: the card can show */ }
  if (later && /^\d{4}-\d{2}-\d{2}$/.test(later) && addDays(later, BACKUP_LATER_DAYS) > today) return null;
  return { ago };
}
function renderBackupNudge(showSetup) {
  const box = $('backup-nudge');
  const due = !showSetup && ui.view === 'focus' && !ui.hello && !inSafariTab() && backupDue();
  box.hidden = !due;
  if (!due) { box.replaceChildren(); return; }
  const when = due.ago === null ? 'This board has no backup yet.' : `Your last backup was ${due.ago} days ago.`;
  const share = shareFirst();
  const save = async () => { if (share) await shareBackup(); else await exportBackup(); await reload(); };
  box.replaceChildren(
    h('p', { class: 'hello-title', text: 'Time for a backup' }),
    h('p', { class: 'hello-greet', id: 'backup-when', text: `${when} A backup file is the only copy kept outside the app${onIos() ? '. Choose Save to Files.' : '.'}` }),
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn', type: 'button', id: 'backup-now', text: share ? 'Share backup…' : 'Save a backup file', onclick: save }),
      h('button', { class: 'btn btn-light', type: 'button', id: 'backup-later', text: 'Later', onclick: () => {
        try { localStorage.setItem(BACKUP_LATER_KEY, todayKey()); } catch { /* private mode: shown again next open */ }
        render(); } })));
}

function renderNav(showSetup) {
  if (CLASSIC) return;
  const tasks = ui.view === 'focus' && ui.pane === 'tasks';
  const today = ui.view === 'focus' && ui.pane === 'habits';
  const habits = today || ui.view === 'board';
  $('tab-tasks').hidden = false;
  $('tab-board').hidden = true;
  $('tab-tasks').setAttribute('aria-pressed', String(tasks));
  $('tab-focus').setAttribute('aria-pressed', String(habits));
  $('focus').dataset.pane = ui.pane;
  // The small Undo band sits exactly on top of the tab bar, whatever its height (large text, safe area).
  if ($('tabs').offsetHeight) document.documentElement.style.setProperty('--tabs-h', $('tabs').offsetHeight + 'px');
  $('habits-row').hidden = showSetup || !habits;
  $('habits-row').dataset.view = ui.view === 'board' ? 'all' : 'today';
  // John (2026-12-03): no Today / All switch and no Filter. Habits is one list in sections; the full
  // grouped list (for editing, reordering and own groups) opens from one "Edit habits" button.
  $('f-bar').hidden = true;
  $('f-controls').hidden = true;
  $('totals-pointer').hidden = showSetup || ui.view !== 'review';
  if (!CLASSIC) $('totals-pointer').textContent = ui.reviewWeek ? `Totals for the week of ${dateLabel(ui.reviewWeek, state.zone).replace(/^\w+, /, '')} ›` : 'This week’s totals ›';
  $('habits-switch').classList.add('edit-switch');
  // PM (m4.10.2): "Edit habits" is a small text button beside "+ Add" in the header, so Today starts higher.
  const sw = $('habits-switch'), top = document.querySelector('header.top');
  if (top && sw.parentElement !== top) top.insertBefore(sw, $('add-row'));
  sw.hidden = showSetup || !habits;
  $('habits-row').hidden = true;
  $('habits-today').hidden = today;
  $('habits-today').textContent = '‹ Done editing';
  $('habits-today').setAttribute('aria-label', 'Done editing: back to Habits');
  $('habits-all').hidden = !today;
  $('habits-all').textContent = 'Edit habits';
  $('habits-today').setAttribute('aria-pressed', String(today));
  $('habits-all').setAttribute('aria-pressed', String(ui.view === 'board'));
  const day = todayKey();
  const open = states.filter(s => s.row.todo && !s.row.archived && !s.reached && todoReady(s.row, day));
  const due = open.filter(s => s.row.due && s.row.due.date <= day).length;
  const left = states.filter(s => !s.row.todo && !s.row.archived && s.ready).length;
  // A small, calm count on the Tasks tab when something is due today or overdue.
  $('tasks-badge').hidden = !due;
  $('tasks-badge').textContent = due ? String(due) : '';
  $('tab-tasks').setAttribute('aria-label', due ? `Tasks, ${due} due` : 'Tasks');
  $('add-row').setAttribute('aria-label', tasks ? 'Add a task' : 'Add a habit');
  const hp = $('habits-pointer'), tp = $('tasks-pointer');
  hp.hidden = showSetup || !tasks || !left;
  // "Ready", not "left today": a weekly or quarterly habit is ready to log, not due today.
  hp.textContent = `${left} ${left === 1 ? 'habit' : 'habits'} ready ›`;
  const n = due || open.length;
  tp.hidden = showSetup || !today || !n;
  // "Due" covers today and anything overdue.
  tp.textContent = due ? `${due} ${due === 1 ? 'task' : 'tasks'} due ›` : `${n} open ${n === 1 ? 'task' : 'tasks'} ›`;
  renderHello(!showSetup && today);
  renderBackupNudge(showSetup);
}

/** A short card keeps its gems and buttons side by side only while both fit; otherwise the buttons go underneath (large text, narrow phones). */
function stackTightCards() {
  for (const card of document.querySelectorAll('.row-card[data-few]')) {
    card.removeAttribute('data-stack');
    const beads = card.querySelector(':scope > .beads'), acts = card.querySelector(':scope > .row-actions');
    if (!beads || !acts) continue;
    const b = beads.getBoundingClientRect(), a = acts.getBoundingClientRect();
    const overlap = b.right > a.left + 1 && b.bottom > a.top + 1 && a.bottom > b.top + 1;
    if (overlap || beads.scrollWidth > beads.clientWidth + 1 || a.height > 70) card.setAttribute('data-stack', 'true');
  }
}

function renderHead(showSetup) {
  const cozy = isCozy() && !showSetup;
  const t = now();
  let title = APP_TITLE, sub = '';
  if (cozy) {
    if (ui.view === 'focus') {
      const p = partsIn(t, state.zone);
      const part = p.H < 12 ? 'morning' : p.H < 17 ? 'afternoon' : 'evening';
      const day = new Intl.DateTimeFormat('en-US', { timeZone: state.zone, weekday: 'long' }).format(t);
      const md = new Intl.DateTimeFormat('en-US', { timeZone: state.zone, month: 'short', day: 'numeric' }).format(t);
      title = CLASSIC ? FOCUS_FILTERS[ui.focus.filter] || 'Ready now' : ui.pane === 'tasks' ? 'Tasks' : 'Habits';
      sub = `${day} ${part}, ${md}`;
    } else if (ui.view === 'board') {
      const groups = groupRows(state.rows);
      const n = groups.reduce((a, g) => a + g.subgroups.reduce((b, s) => b + s.rows.length, 0), 0);
      title = CLASSIC ? 'Board' : 'All habits';
      sub = `${n} ${CLASSIC ? (n === 1 ? 'row' : 'rows') : (n === 1 ? 'habit' : 'habits')} in ${groups.length} ${groups.length === 1 ? 'group' : 'groups'}`;
    } else {
      const today = localDate(t, state.zone), week = ui.reviewWeek || weekStartOf(today);
      title = CLASSIC ? (week === weekStartOf(today) ? 'Your week' : 'An earlier week') : 'Progress';
      // The week's dates show once, with the Earlier / Later buttons.
      sub = CLASSIC ? `${dateLabel(week, state.zone)} – ${dateLabel(addDays(week, 6), state.zone)}` : '';
    }
  }
  $('app-title').textContent = title;
  $('head-sub').hidden = !sub;
  $('head-sub').textContent = sub;
  // The moon shows today's three at a glance.
  const th = rewards && rewards.three;
  // John (2026-12-03): no header widgets in the current look; just the title and "+ Add".
  const moon = CLASSIC && cozy && ui.view === 'focus' && fun('three') && th && th.ids.length;
  $('moon').hidden = !moon;
  if (moon) {
    // It counts the day's bonus picks that have been logged (not chores finished); a tap goes to them.
    // Tidepool audit fix 5: the circle says what it is.
    $('moon').replaceChildren(...(CLASSIC ? [`${th.done.length} of ${th.ids.length}`, h('br'), 'today'] : ['Bonus', h('br'), 'picks', h('br'), `${th.done.length}/${th.ids.length}`]));
    $('moon').setAttribute('aria-label', CLASSIC ? `Today’s three: ${th.done.length} of ${th.ids.length} done` : `Today’s three bonus picks: ${th.done.length} of ${th.ids.length} logged. Show them.`);
    $('moon').setAttribute('role', 'button');
    $('moon').tabIndex = 0;
  }
  // Tidepool: the jar lives on Progress. The home tabs show one slim chip with its count; a tap opens Progress.
  // John (2026-12-03): the gems and the jar live only on Progress; the gem flies to the Progress tab.
  const chip = false;
  $('gem-chip').hidden = !chip;
  if (chip) {
    // Tidepool audit fix 3: while the full-jar card is up the chip says the jar is full, not 0.
    if (ui.jarHold) {
      $('gem-chip').replaceChildren(h('span', { class: 'gem-chip-icon', 'aria-hidden': 'true' }), h('b', { text: 'Jar full' }), ' ✓');
      $('gem-chip').setAttribute('aria-label', 'Gem jar: full! A new jar has started. Open Progress.');
      $('gem-chip').dataset.full = 'true';
    } else {
      delete $('gem-chip').dataset.full;
      $('gem-chip').replaceChildren(h('span', { class: 'gem-chip-icon', 'aria-hidden': 'true' }), h('b', { text: String(rewards.inJar) }), ` of ${JAR_SIZE}`, h('span', { class: 'gem-chip-word', text: ' gems' }));
      $('gem-chip').setAttribute('aria-label', `Gem jar: ${rewards.inJar} of ${JAR_SIZE} gems, ${JAR_SIZE - rewards.inJar} to go. Open Progress.`);
    }
  }
}

// Extras that only earn their space once a board has a few rows.
const EXTRAS_FROM = 3;
const rowsOnBoard = () => state.rows.filter(r => !r.archived && !r.todo).length;

function renderRoutinePanel() {
  // The Routines button shows once there is a routine, or enough rows to make one worth it.
  $('routines-bar').hidden = !fun('routines') || !!ui.routineRun || !((state.kv.routines || []).length || rowsOnBoard() >= EXTRAS_FROM);
  const box = $('routine-panel');
  const run = ui.routineRun;
  const routine = run && (state.kv.routines || []).find(r => r.id === run.id);
  if (!fun('routines') || !routine) { box.hidden = true; box.replaceChildren(); if (run && !routine) ui.routineRun = null; return; }
  const prog = routineProgress(routine, states, run.skipped);
  const idx = prog.current ? prog.steps.indexOf(prog.current) + 1 : prog.steps.length;
  box.hidden = false;
  box.className = 'routine';
  // A1: only real elements go in (replaceChildren would print an empty slot as the word "null").
  box.replaceChildren(...[
    h('h2', { id: 'routine-title', text: prog.finished ? `${routine.name}: all done!` : `${routine.name} · step ${idx} of ${prog.steps.length}` }),
    h('ol', {}, prog.steps.map(s => h('li', {
      class: s.done ? 'done' : prog.current && s.id === prog.current.id ? 'current' : '', 'data-step': s.id,
      'data-state': s.done ? (s.state.reached ? 'reached' : 'logged') : s.skipped ? 'skipped' : 'open',
      // Logged today but the goal (a weekly one, say) is still open: the step says so, so a tick is never mistaken for "goal reached".
      text: `${s.done ? '✓ ' : s.skipped ? '↷ ' : prog.current && s.id === prog.current.id ? '→ ' : ''}${s.name}` + (CLASSIC ? '' : s.done && !s.state.reached ? ' · logged today' : s.done ? ' · goal reached' : s.skipped ? ' · skipped' : ''),
    }))),
    prog.current ? h('div', { id: 'routine-current' }, rowCard(prog.current.state, null)) : null,
    h('div', { class: 'row-actions' },
      prog.current ? h('button', { class: 'btn btn-light', type: 'button', id: 'routine-skip', text: 'Skip this step', onclick: () => { run.skipped.push(prog.current.id); render(); } }) : null,
      h('button', { class: 'btn btn-light', type: 'button', id: 'routine-end', text: prog.finished ? 'Close routine' : 'End routine', onclick: () => { ui.routineRun = null; render(); } })),
  ].filter(Boolean));
  // A4: a routine that was just started is brought into view.
  if (run.justStarted) { run.justStarted = false; box.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
  if (prog.finished && !run.celebrated) { run.celebrated = true; bigCelebration(`${routine.name} done. Nice work!`); }
}

function openRoutines() {
  const list = state.kv.routines || [];
  // R2e: morning routines first, then any time, then evening ones.
  const rank = r => (r.when === 'morning' ? 0 : r.when === 'evening' ? 2 : 1);
  const ordered = CLASSIC ? list : list.map((r, i) => [r, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(x => x[0]);
  const items = list.length ? ordered.map(r => h('div', { class: 'routine-row', 'data-routine': r.id, 'data-when': r.when || null },
    h('span', { text: `${r.name} (${r.rowIds.length} ${hw(r.rowIds.length === 1 ? 'row' : 'rows')})${!CLASSIC && r.when ? ` · ${TIMES_OF_DAY[r.when]}` : ''}` }),
    h('button', { class: 'btn', type: 'button', 'data-action': 'start', text: 'Start', onclick: () => { ui.routineRun = { id: r.id, skipped: [], justStarted: true }; ui.view = 'focus'; ui.pane = 'habits'; $('routines').close(); render(); } }),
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
  $('routine-when-wrap').hidden = CLASSIC;
  $('routine-when').value = (routine && routine.when) || '';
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
  if (!rowIds.length) { $('routine-error').textContent = hw('Tick at least one row.'); return; }
  const list = [...(state.kv.routines || [])];
  const item = { id: d.id, name, rowIds };
  const old = list.find(r => r.id === d.id);
  const when = CLASSIC ? old && old.when : $('routine-when').value;
  if (when) item.when = when;
  const i = list.findIndex(r => r.id === d.id);
  if (i >= 0) list[i] = item; else list.push(item);
  try { await store.saveRoutines(list); } catch (err) { $('routine-error').textContent = store.closed ? 'A newer version is ready. Reloading…' : 'Not saved. Try again.'; return; }
  $('routine-edit').close();
  await reload();
  openRoutines();
}

async function deleteRoutine() {
  const d = routineDraft;
  if (!confirm(hw('Delete this routine? Its rows and logs are not affected.'))) return;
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

/** The daily-bonus message, worded for how many picks there were (a small board has fewer than three). */
function bonusNote(picks) {
  const what = picks >= 3 ? 'Today’s three are all logged' : picks === 2 ? 'both of today’s picks are logged' : 'today’s pick is logged';
  return gw`Daily bonus earned: ${what}. A bonus bead went into your jar.`;
}

// The colour of each bead style's dot in Review (the seasonal ones included).
const STYLE_DOTS = { classic: 'var(--accent)', sunrise: '#d4622a', ocean: '#127a88', forest: '#2f6e2d', galaxy: '#6a46b8', winter: '#4f86c6', spring: '#4f9a54', summer: '#d79a1f', autumn: '#b4542a' };

/** A2: a bead style's name, with how to get it while it is locked (a bead count, or its season). */
function styleLabel(s) {
  if (s.unlocked) return s.name;
  if (Number.isFinite(s.need)) return gw`${s.name} · at ${s.need} beads`;
  return s.season ? `${s.name} · log in ${s.season}` : s.name;
}

/**
 * In the compact look a message (a reward, "Added…") shows in one fixed place over the top of
 * the page for a few seconds, so it never pushes the rows and their buttons down. Taps pass
 * through it. The other looks keep the message in the page.
 */
function noticeToast() {
  const n = $('notice');
  clearTimeout(noticeToast.timer);
  if (!isCozy() || !ui.notice) { n.classList.remove('toast-gone'); ui.noticeShown = ui.notice || ''; sayInBar(false); return; }
  // A message knows which log it came with, so the Undo bar of a later log never repeats it.
  if (ui.noticeShown !== ui.notice) { ui.noticeShown = ui.notice; ui.noticeFor = ui.ownLog || null; ui.noticeUntil = performance.now() + Math.max(ui.noticeHold || 0, Math.min(6000, 2500 + ui.notice.length * 30)); ui.noticeHold = 0; }
  const left = ui.noticeUntil - performance.now();
  // One message at a time: while the big celebration is up, it says it all.
  n.classList.toggle('toast-gone', left <= 0 || !$('celebrate').hidden);
  // It sits at the bottom with the Undo bar, as one group: just above the bar while the bar is up.
  const bar = $('undo-bar');
  n.dataset.above = !bar.hidden && !bar.classList.contains('mini') ? 'bar' : !bar.hidden ? 'pill' : 'none';
  // While the full Undo bar is up, the message is said inside it: one box, never two stacked over the cards.
  // Only a message that came with this bar's own log is said in it; an older one simply ends.
  const full = !CLASSIC && n.dataset.above === 'bar';
  const merge = full && left > 0 && !!ui.noticeFor && ui.noticeFor === ui.undoFor;
  if (full) n.classList.add('toast-gone');
  sayInBar(merge);
  if (left > 0) noticeToast.timer = setTimeout(noticeToast, left + 30);
}

/**
 * Tidepool audit fix 4: the Undo bar says one short idea (the card has already said the rest), so it
 * stays one or two lines and does not bury the next card. The full message is still read out, and shows
 * in full where it stands alone.
 */
function setShort(text) { ui.noticeShort = isTide() && text ? text : null; ui.noticeShortFor = ui.notice; }
const shownNotice = () => (ui.noticeShort && ui.noticeShortFor === ui.notice ? ui.noticeShort : ui.notice || '');
const pickShort = list => (list.length ? list.slice().sort((a, b) => a[0] - b[0])[0][1] : null);

/** The Undo bar's words: the message that came with its log while it lasts, otherwise what the log was. */
function sayInBar(on) {
  const ut = $('undo-text');
  if (on) { ut.textContent = shownNotice(); ut.dataset.notice = 'true'; }
  else if (ut.dataset.notice) { delete ut.dataset.notice; ut.textContent = ut.dataset.log || ut.textContent; }
}

const THREE_ON_TOP_FROM = 6;
/** m4.33: a pick's target for today is met: its goal is reached, or a one-day-a-time habit is counted today. */
const metToday = st => !!(st && (st.reached || st.dayUsed));
/** Codex demo 3 (m4.11): the picks are named by their real number: "Today’s three", "Today’s two", "Today’s pick". */
const picksWord = n => (n >= 3 ? 'Today’s three' : n === 2 ? 'Today’s two' : 'Today’s pick');
function renderThree() {
  const box = $('three');
  const th = rewards && rewards.three;
  // Codex demo 3 (m4.11): no bonus challenge during a whole-board break.
  if (!fun('three') || !th || !th.ids.length || rowsOnBoard() < EXTRAS_FROM || (!CLASSIC && breakOf())) { box.hidden = true; box.replaceChildren(); return; }
  const names = th.ids.map(id => rowById(id)).filter(Boolean);
  if (!names.length) { box.hidden = true; return; }
  box.hidden = false;
  // John (2026-12-03): no header circle. Today's three is one quiet line at the top of Habits, its
  // picks named (a tick when logged today); the habits themselves are logged from the list.
  if (!CLASSIC) {
    box.classList.remove('three-slim');
    box.classList.add('three-line');
    box.dataset.place = 'top';
    const list = $('focus-list');
    if (box.nextElementSibling !== list) list.before(box);
    // m4.33: the bonus rule is unchanged (a log on each pick earns it); the words say "logged" so they don't promise goals met.
    const allMet = names.every(r => metToday(stateOf(r.id)));
    box.replaceChildren(h('p', { class: 'three-quiet', id: 'three-status' },
      h('span', { class: 'three-label', text: th.complete ? `${picksWord(names.length)} ${allMet ? 'done' : 'logged'} · bonus gem earned ✓` : `${picksWord(names.length)} for a bonus gem (${th.done.length} of ${names.length} logged): ` }),
      // m4.33 (first-week demo 3): a tick means the day's goal is met; a pick logged short of it shows its progress ("Water (3/6)").
      ...(th.complete ? [] : names.flatMap((r, i) => { const st = stateOf(r.id), done = th.done.includes(r.id), met = metToday(st);
        return [i ? ' · ' : '', h('span', { class: 'pick-name' + (done ? ' done' : ''), 'data-pick': r.id, 'data-done': String(done), 'data-reached': String(met),
          text: met ? '✓ ' + r.name : done && st && Number.isFinite(st.total) && Number.isFinite(st.goal) ? `${r.name} (${st.total}/${st.goal})` : r.name })]; }))));
    return;
  }
  // Pre-wife audit: on a long board (more than 6 habits) the picks sit above the list until they
  // are all logged, so they are not lost below "Done today"; the gold badge also jumps to them.
  // Tidepool audit fix 5: always, not only on a long board; in Tidepool it is a slim line.
  const top = !CLASSIC && !th.complete;
  box.classList.toggle('three-slim', top && isTide());
  const list = $('focus-list');
  if (top && box.nextElementSibling !== list) list.before(box);
  // m4.36 (Reviewer, m4.35 gate): at the end it goes after the Routines button, which shows above it (CSS order
  // 10 vs 11), so the page order matches the screen. Only the earlier screens (old-wording test mode) reach here.
  else if (!top && box.previousElementSibling !== $('routines-bar')) $('routines-bar').after(box);
  box.dataset.place = top ? 'top' : 'end';
  box.replaceChildren(
    h('h2', { text: 'Today’s three' }),
    h('ul', {}, names.map(r => {
      const done = th.done.includes(r.id);
      // "Logged today" earns the bonus; a tick is kept for a goal that is really reached.
      const st = stateOf(r.id);
      const reached = !!(st && st.reached);
      const mark = !done ? '○' : reached ? '✓' : '●';
      const tail = !done ? '' : reached ? ' · goal reached' : st ? ` · logged today (${st.total} of ${st.goal})` : ' · logged today';
      // Each pick that can still be logged carries its own button, so the list is not just a notice.
      const act = !done && st && st.ready ? h('button', { class: 'btn btn-light pick-log', type: 'button', 'data-action': 'pick-log', 'aria-label': `Log ${r.name}`,
        text: st.items ? `Tick ${st.nextItem.name}` : presetLabel(st.preset, st.rule.unit), onclick: () => logAmount(st, st.preset) }) : null;
      return h('li', { class: done ? 'done' : '', 'data-pick': r.id, 'data-done': String(done), 'data-reached': String(reached) },
        h('span', { class: 'pick-name', text: `${mark} ${r.name}${tail}` }), act);
    })),
    h('p', { class: 'muted small', id: 'three-status', text: th.complete ? gw`Daily bonus earned · ${names.length} of ${names.length} logged today. Bonus bead added to your jar ✓` : gw`Log each of these today for a bonus bead (${th.done.length} of ${names.length} logged).` }));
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

// ---------- the jar room, lanterns and bead pictures (art from src/art, gems drawn in code) ----------
const GEM_SET = ['rose', 'violet', 'teal', 'amber', 'blue', 'green'];
const JAR_PER_ROW = 7;

/** The big jar: back glass, one drawn gem per bead piled up from the bottom, then the front glass. */
function jarArt(count) {
  const gems = h('div', { class: 'jar-gems', 'data-fill': String(count) });
  for (let i = 0; i < count; i++) {
    const r = Math.floor(i / JAR_PER_ROW), c = i % JAR_PER_ROW;
    // Every other row sits half a gem to the side and each gem is nudged a little, so the pile looks poured in.
    const jx = (((i * 37) % 11) - 5) * 0.35, jy = (((i * 53) % 7) - 3) * 0.3;
    const g = h('span', { class: 'jgem', 'data-c': GEM_SET[(i * 7 + r) % GEM_SET.length] });
    g.style.left = `${(c + (r % 2 ? 0.5 : 0)) * (100 / (JAR_PER_ROW + 0.5)) + jx}%`;
    g.style.bottom = `${r * 11.2 + jy}%`;
    gems.append(g);
  }
  const tide = isTide();
  return h('div', { class: 'jar-art', role: 'img', 'aria-label': `${count} of ${JAR_SIZE} in this jar` },
    tide ? tideArt('jar-back.webp', TIDE_JAR.back, { class: 'jar-layer', alt: '', width: '300', height: '360' }) : h('img', { class: 'jar-layer', src: 'art/jar-back.webp', alt: '', width: '300', height: '360' }), gems,
    tide ? tideArt('jar-front.webp', TIDE_JAR.front, { class: 'jar-layer', alt: '', width: '300', height: '360' }) : h('img', { class: 'jar-layer', src: 'art/jar-front.webp', alt: '', width: '300', height: '360' }));
}

/** The room: the jar on its shelf, with up to six finished jars beside it. */
const TIDE_JAR = { back: jarBack(), front: jarFront() };
// Painted Tidepool art (Art_Tidepool, 2026-12-03, made smaller by tools/make-tide-art.cjs). Each picture
// falls back to its code drawing (tide.js) when its file cannot be loaded; the cove's painting simply
// goes away and leaves the drawn cove under it.
const TIDE_ART = 'art/tide/';
function artFallback(e) {
  const i = e.currentTarget, f = i.dataset.fallback;
  if (f === '') i.remove();
  else if (f && i.getAttribute('src') !== f) i.src = f;
}
const tideArt = (file, fallback, attrs) => h('img', { ...attrs, src: TIDE_ART + file, 'data-fallback': fallback, onerror: artFallback });
const momentFile = key => `moment-${key.replace(/-1$/, '')}.webp`;
// Tidepool audit fix 7: in the cove the full jars stand in the sand.
const shelfWord = () => (isTide() ? 'on the beach' : 'on the shelf');
function jarRoom(full) {
  const tide = isTide();
  const small = i => (tide ? tideArt(`jar-small-${(i % 6) + 1}.webp`, smallJar(i), { class: 'jar-small', alt: '', width: '90', height: '120', 'data-jar': String(i + 1) })
    : h('img', { class: 'jar-small', src: `art/jar-small-${GEM_SET[i % GEM_SET.length]}.webp`, alt: '', width: '90', height: '120', 'data-jar': String(i + 1) }));
  // Tidepool: the room is a cove with the jar standing on the beach: the painting over the cove drawn in code.
  // Day and dusk are two separate paintings, swapped (never animated between) when the mode changes.
  const dusk = document.documentElement.dataset.mode === 'dark';
  const cove = tide ? h('div', { class: 'tide-cove-wrap', 'aria-hidden': 'true' }) : null;
  if (cove) {
    cove.innerHTML = coveSvg(dusk);
    cove.append(tideArt(dusk ? 'cove-dusk.webp' : 'cove-day.webp', '', { class: 'tide-cove-art', alt: '', width: '1200', height: '880', 'data-mode': dusk ? 'dark' : 'light' }));
  }
  const shown = Math.min(full.jars, 6);
  const left = [], right = [];
  for (let i = 0; i < shown; i++) (i % 2 ? right : left).push(small(i));
  return h('div', { class: 'room', id: 'room' }, cove,
    h('div', { class: 'room-shelf', 'aria-hidden': 'true' }),
    full.jars ? h('div', { class: 'shelf room-jars', id: 'shelf', role: 'img', 'aria-label': `${full.jars} full ${full.jars === 1 ? 'jar' : 'jars'} ${shelfWord()}` },
      h('div', { class: 'room-side' }, left), h('div', { class: 'room-side room-right' }, right)) : null,
    roomFrame(full),
    jarArt(full.inJar));
}

/**
 * The gem picture hangs on the wall once the first one has started: the one being filled, or the
 * last finished one while a new one has no gems yet. Tapping it opens that picture.
 */
function roomFrame(full) {
  if (CLASSIC || !fun('jar') || full.beads < 1) return null;
  const p = picProgress(full.beads);
  const finishedOne = p.filled === 0 && p.finished > 0;
  const slot = finishedOne ? p.finished - 1 : p.finished;
  const pic = picFor(slot), total = cellsOf(pic);
  const c = pictureCanvas(pic, finishedOne ? total : p.filled, 4, { paper: true });
  c.className = 'room-frame-canvas'; c.setAttribute('aria-hidden', 'true');
  return h('button', { class: 'room-frame', type: 'button', id: 'room-frame', 'data-slot': String(slot), 'data-done': String(finishedOne),
    'aria-label': finishedOne ? `Open your finished picture: ${pic.name}` : gw`Your bead picture on the wall: ${p.filled} of ${total} beads. Open it`,
    onclick: () => {
      if (finishedOne) openPicture({ slot });
      else { const s = $('picture'); if (s) window.scrollTo({ top: Math.max(0, s.getBoundingClientRect().top + window.scrollY - 12), behavior: 'auto' }); }
    } }, c);
}

/** m4.34 (accessibility A8): one Progress day cell in words, e.g. "Monday: goal reached", "Tuesday: 30 reps", "Sunday: still to come". */
const WEEKDAY_LONG = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' });
function dayWords(c, it) {
  const day = WEEKDAY_LONG.format(new Date(c.date + 'T12:00:00Z'));
  const unit = it.rule && it.rule.unit;
  const what = c.future ? 'still to come' : c.before ? 'before it started' : c.paused ? 'paused'
    : c.reached ? 'goal reached' : c.amount > 0 ? (unit ? `${c.amount} ${unitWord(unit, c.amount)}` : `${c.amount} logged`) : 'nothing logged';
  return `${day}: ${what}`;
}

/**
 * m4.34 (accessibility): html[data-text="large"] when the text is large for the screen: a root size of
 * 19.5 px or more (iPhone Text Size two steps up, or browser text at about 120%), or a page under 21 rem wide.
 * Nothing is stored; it is worked out again on resize and when the app comes back to the front.
 */
const LARGE_TEXT_PX = 19.5, LARGE_TEXT_REM_WIDE = 21;
function markTextSize() {
  const root = document.documentElement;
  const px = parseFloat(getComputedStyle(root).fontSize) || 16;
  const large = px >= LARGE_TEXT_PX || window.innerWidth / px < LARGE_TEXT_REM_WIDE;
  if (large) root.dataset.text = 'large'; else delete root.dataset.text;
}

/** One lantern per week: lit when the week was on track, a moon for a rest week, plain otherwise. Never a sad one. */
function lanternRow(weeks) {
  const tw = weeks.thisWeek;
  const list = [...weeks.weeks.slice(-6).map(w => ({ ...w, now: false })), ...(tw ? [{ ...tw, now: true }] : [])];
  if (!list.length) return null;
  return h('div', { class: 'lanterns', id: 'lanterns' }, list.map(w => {
    const kind = w.onTrack || (w.now && w.n > 0 && w.hits * 2 > w.n) ? 'lit' : (w.rest && !w.now) ? 'rest' : 'unlit';
    const when = w.now ? 'This week' : `Week of ${dateLabel(w.week, state.zone).replace(/^\w+, /, '')}`;
    const said = kind === 'lit' ? 'on track' : kind === 'rest' ? 'a rest week' : w.now ? 'still open' : 'a quiet week';
    return h('figure', { class: 'lantern', 'data-kind': kind, 'data-week': w.week },
      isTide() ? tideArt(`lantern-${kind}.webp`, `art/lantern-${kind}.webp`, { alt: `${when}: ${said}`, width: '80', height: '104' }) : h('img', { src: `art/lantern-${kind}.webp`, alt: `${when}: ${said}`, width: '80', height: '104' }),
      h('figcaption', { text: w.now ? 'Now' : dateLabel(w.week, state.zone).replace(/^\w+, /, '') }));
  }));
}

/** A bead picture drawn on a canvas: placed beads in colour (from the bottom row up), the rest as faint sockets. */
function pictureCanvas(pic, filled, cell16, { paper = false } = {}) {
  // A smaller picture has bigger squares, so every picture is drawn the same size.
  const n = pic.size || PICTURE_SIZE, cell = cell16 * PICTURE_SIZE / n, c = document.createElement('canvas');
  c.width = n * cell; c.height = n * cell;
  const g = c.getContext('2d');
  const dark = document.documentElement.dataset.mode !== 'light';
  for (let i = 0; i < n * n; i++) {
    const row = n - 1 - Math.floor(i / n), col = i % n;
    const x = col * cell, y = row * cell, pad = Math.max(0.5, cell * 0.08), r = Math.max(1, cell * 0.28);
    g.beginPath();
    if (g.roundRect) g.roundRect(x + pad, y + pad, cell - 2 * pad, cell - 2 * pad, r); else g.rect(x + pad, y + pad, cell - 2 * pad, cell - 2 * pad);
    if (i < filled) {
      g.fillStyle = PICTURE_PALETTE[parseInt(pic.cells[row * n + col], 36)];
      g.fill();
      if (cell >= 8) { g.fillStyle = 'rgba(255,255,255,.38)'; g.beginPath(); g.arc(x + cell * 0.36, y + cell * 0.34, cell * 0.11, 0, Math.PI * 2); g.fill(); }
    } else if (paper) {
      // Tidepool audit fix 6: on the frame's pale paper an empty square is a soft outlined tile, day and night.
      g.fillStyle = 'rgba(120,92,58,.14)'; g.fill();
      g.strokeStyle = 'rgba(120,92,58,.4)'; g.lineWidth = Math.max(1, cell * 0.07); g.stroke();
    } else { g.fillStyle = dark ? 'rgba(255,255,255,.08)' : 'rgba(60,30,120,.09)'; g.fill(); }
  }
  return c;
}

const PICTURE_KEYS = PICTURES.map(p => p.key);
/**
 * The picture in slot `slot`: in the current look the first is always the small Little heart;
 * after it, the one the person chose for the slot, or the next in the usual order.
 */
const picFor = slot => {
  const choices = settingsOf().pictures;
  if (CLASSIC) return PICTURES[pictureIndex(slot, PICTURE_KEYS, choices, 0)];
  if (slot === 0) return FIRST_PICTURE;
  // Pre-wife audit: unless one was chosen, the next few after the heart are small too.
  const chosen = choices && typeof choices === 'object' && PICTURE_KEYS.includes(choices[slot]);
  if (!chosen && slot <= SMALL_PICTURES.length) return SMALL_PICTURES[slot - 1];
  return PICTURES[pictureIndex(slot, PICTURE_KEYS, choices, 1 + SMALL_PICTURES.length)];
};
const cellsOf = pic => (pic.size || PICTURE_SIZE) ** 2;
const FULL_CELLS = PICTURE_SIZE * PICTURE_SIZE;
const picProgress = beads => (CLASSIC ? pictureProgress(beads, PICTURES.length, FULL_CELLS) : pictureWalk(beads, slot => cellsOf(picFor(slot))));
/** The slot "Choose a picture" sets: while the fixed first picture fills, the one after it. */
const chooseSlot = cur => (!CLASSIC && cur.finished === 0 ? 1 : cur.finished);

function pictureBlock(full) {
  const p = picProgress(full.beads);
  const pic = picFor(p.finished);
  const total = cellsOf(pic);
  const big = pictureCanvas(pic, p.filled, 18);
  big.className = 'picture-canvas'; big.setAttribute('role', 'img');
  big.setAttribute('aria-label', gw`Bead picture, ${pic.name}: ${p.filled} of ${total} beads placed`);
  const done = [];
  for (let k = Math.max(0, p.finished - 12); k < p.finished; k++) {
    const d = picFor(k);
    const t = pictureCanvas(d, cellsOf(d), 4);
    t.className = 'picture-thumb'; t.setAttribute('role', 'img'); t.setAttribute('aria-label', `Finished: ${d.name}`); t.title = d.name;
    // A finished picture opens large, with Share.
    done.push(CLASSIC ? t : h('button', { class: 'picture-open', type: 'button', 'data-slot': String(k), 'aria-label': `Open finished picture: ${d.name}`, onclick: () => openPicture({ slot: k }) }, t));
  }
  return h('section', { class: 'reward-block', id: 'picture', 'data-picture': pic.key, 'data-filled': String(p.filled), 'data-finished': String(p.finished) },
    h('h3', { text: gw`Bead picture: ${p.filled ? pic.name : 'a surprise'}` }),
    big,
    h('p', { id: 'picture-text', text: gw`${p.filled} of ${total} beads placed. Every bead you earn fills one square.` }),
    CLASSIC ? null : h('div', { class: 'row-actions' }, h('button', { class: 'btn btn-light', type: 'button', id: 'picture-choose', text: 'Choose a picture', onclick: () => openPicture({ choose: true }) })),
    p.finished ? h('p', { class: 'muted small', id: 'picture-done', text: `${p.finished} finished ${p.finished === 1 ? 'picture' : 'pictures'}` + (CLASSIC ? '' : ' · tap one to see it') }) : null,
    done.length ? h('div', { class: 'picture-gallery', id: 'picture-gallery' }, done) : null);
}

// ---------- a finished picture, large; and choosing the picture being filled ----------
// ui.pic = { slot?: a finished picture to show, fresh?: it was finished just now, choose?: show the chooser }
function openPicture(what) {
  ui.pic = what;
  renderPicture();
  if (!$('picture-view').open) $('picture-view').showModal();
}

function renderPicture() {
  const v = ui.pic;
  if (!v) return;
  const cur = picProgress(rewards.beads);
  const parts = [];
  if (v.slot !== undefined) {
    const pic = picFor(v.slot), total = cellsOf(pic);
    $('picture-view-title').textContent = v.fresh ? `Picture finished: ${pic.name}!` : pic.name;
    const big = pictureCanvas(pic, total, 20);
    big.className = 'picture-canvas picture-large'; big.setAttribute('role', 'img'); big.setAttribute('aria-label', `Finished picture: ${pic.name}`);
    parts.push(big,
      h('p', { id: 'picture-view-text', text: gw`Made of ${total} beads, one for each one you earned.` }),
      h('div', { class: 'row-actions' }, h('button', { class: 'btn', type: 'button', id: 'picture-share', text: 'Share this picture', onclick: () => sharePicture(pic) })),
      h('p', { class: 'note small', id: 'picture-share-msg', role: 'status' }));
  } else $('picture-view-title').textContent = 'Choose a picture';
  if (v.choose || v.fresh) {
    const slot = chooseSlot(cur);
    const chosen = (settingsOf().pictures || {})[slot];
    const option = (key, label, canvas) => h('button', { class: 'picture-option', type: 'button', 'data-pick': key || 'surprise', 'aria-pressed': String((chosen || null) === key && (key !== null || !PICTURE_KEYS.includes(chosen))),
      onclick: () => choosePicture(slot, key) }, canvas, h('span', { text: label }));
    const mystery = h('span', { class: 'picture-mystery', 'aria-hidden': 'true', text: '?' });
    const afterFirst = slot !== cur.finished;
    parts.push(
      h('h3', { id: 'picture-next-title', text: v.fresh ? 'Pick your next picture' : afterFirst ? 'The picture after your little heart' : cur.filled ? 'The picture you are filling' : 'Your next picture' }),
      h('p', { class: 'muted small', text: afterFirst ? gw`Your first picture is a little heart of ${cellsOf(FIRST_PICTURE)} beads. “Surprise me” keeps the next few small; or pick a bigger one for after it. Your beads stay.` : gw('Every bead you earn fills one square. You can change the picture at any time; your beads stay.') }),
      h('div', { class: 'picture-options', id: 'picture-options' },
        option(null, 'Surprise me', mystery),
        ...PICTURES.map(p => { const t = pictureCanvas(p, cellsOf(p), 4); t.className = 'picture-thumb'; t.setAttribute('aria-hidden', 'true'); return option(p.key, p.name, t); })));
  }
  $('picture-view-body').replaceChildren(...parts);
}

async function choosePicture(slot, key) {
  const pictures = { ...(settingsOf().pictures || {}) };
  if (key) pictures[slot] = key; else delete pictures[slot];
  // Every choice is kept (a few bytes each): pictures differ in size now, so an old choice still
  // says how many beads its picture took. CLASSIC pictures are all one size and keep only the last few.
  if (CLASSIC) for (const k of Object.keys(pictures)) if (Number(k) < slot - 12) delete pictures[k];
  if ((await guarded(null, () => store.setKv('settings', { ...settingsOf(), pictures }).then(() => true))) === undefined) return;
  await reload();
  renderPicture();
  announce(key ? `Picture chosen: ${(pictureByKey(key) || { name: key }).name}.` : 'A surprise picture it is.');
}

async function sharePicture(pic) {
  const c = document.createElement('canvas');
  c.width = 1080; c.height = 1240;
  const g = c.getContext('2d');
  g.fillStyle = '#f6f1e8'; g.fillRect(0, 0, 1080, 1240);
  g.drawImage(pictureCanvas(pic, cellsOf(pic), 60), 60, 60);
  g.fillStyle = '#1d1d1b'; g.font = 'bold 56px system-ui, sans-serif'; g.fillText(pic.name, 60, 1120);
  g.fillStyle = '#5d5850'; g.font = '36px system-ui, sans-serif'; g.fillText(gw`A bead picture from ${APP_TITLE}`, 60, 1180);
  const blob = await new Promise(res => c.toBlob(res, 'image/png'));
  const name = `picture-${pic.key}.png`;
  const file = new File([blob], name, { type: 'image/png' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] }) && !window.__bbNoShare) { await navigator.share({ files: [file], title: pic.name }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name, hidden: true });
  document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
  const msg = $('picture-share-msg');
  if (msg) msg.textContent = 'Picture saved as an image.';
}

function renderRewards() {
  const box = $('rewards');
  box.replaceChildren();
  const today = localDate(now(), state.zone);
  const weeks = (fun('weeks') || fun('badges') || fun('recap')) ? weeksNow(today) : null;
  const full = computeRewards(state, today, state.zone, weeks);
  // m4.21: Goals on Progress. Final demo (m4.23): right after the jar, so "Start a goal" is near the top
  // from day one (before any goal it is one quiet line there).
  const gb = goalsBlock() || goalsLine();
  let gbPlaced = false;
  if (!CLASSIC && ui.goalCheer) {
    const c = ui.goalCheer;
    box.prepend(h('div', { class: 'goal-cheer', id: 'goal-cheer', role: 'status', 'data-goal-id': c.id },
      h('span', { class: 'goal-icon', 'aria-hidden': 'true' }, goalPic(c.template)), h('p', { text: `Goal reached: ${c.title}! Every step is done.` }),
      h('button', { class: 'link-btn', type: 'button', 'data-action': 'goal-cheer-close', 'aria-label': 'Close', text: '✕', onclick: () => { ui.goalCheer = null; render(); } })));
  }
  if (fun('recap')) {
    box.append(h('div', { class: 'reward-block', id: 'recap-block' },
      // Codex demo 3 (m4.11): the label follows the week chosen below.
      h('button', { class: 'btn', type: 'button', id: 'recap-share', text: CLASSIC || !ui.reviewWeek ? 'Share this week’s recap' : `Share the recap for the week of ${dateLabel(ui.reviewWeek, state.zone).replace(/^\w+, /, '')}`, onclick: () => shareRecap(weeks, full) })));
  }
  if (fun('jar')) {
    const shelf = h('div', { class: 'shelf', id: 'shelf' });
    for (let i = 0; i < Math.min(full.jars, 12); i++) shelf.append(jarSvg(JAR_SIZE, 0.35));
    if (full.jars > 12) shelf.append(h('span', { class: 'muted', text: `+${full.jars - 12}` }));
    box.append(h('section', { class: 'reward-block', id: 'jar', 'data-beads': String(full.beads) },
      h('h3', { text: gw('Bead jar') }),
      isCozy() ? jarRoom(full) : null,
      h('div', { class: 'jar-row' }, isCozy() ? null : h('div', { class: 'jar' }, jarSvg(full.inJar)),
        h('div', {},
          h('p', { id: 'jar-text', text: gw`${full.inJar} of ${JAR_SIZE} beads in this jar` }),
          h('p', { class: 'muted small', id: 'jar-total', text: `${full.beads === 1 ? gw('1 bead') : gw`${full.beads} beads`} in all · ${full.jars} full ${full.jars === 1 ? 'jar' : 'jars'} ${shelfWord()}` + (full.bonus ? ` · ${full.bonus} bonus` : '') }))),
      full.jars && !isCozy() ? shelf : null));
    if (gb) { box.append(gb); gbPlaced = true; }
    box.append(pictureBlock(full));
  }
  if (fun('weeks') && weeks) {
    const tw = weeks.thisWeek;
    box.append(h('section', { class: 'reward-block', id: 'weeks', 'data-total': String(weeks.total) },
      h('h3', { text: `Weeks on track: ${weeks.total}` + (cameBackThisWeek(weeks) ? ' · welcome back' : '') }),
      isCozy() ? lanternRow(weeks) : null,
      tw && tw.n ? h('p', { id: 'weeks-now', text: `This week so far: ${tw.hits} of ${tw.n} weekly goals on track.` }) : null,
      h('p', { class: 'muted small', text: 'A week counts when about half of its goals are met (1 of 3, 6 of 12). A daily habit counts with any effort on 3 days, so rest days are fine. Rest weeks and missed weeks never reset the count.' })));
  }
  if (fun('styles')) {
    const cur = activeStyle(settingsOf(), full);
    box.append(h('section', { class: 'reward-block', id: 'styles' },
      h('h3', { text: gw('Bead styles') }),
      h('div', { class: 'styles' }, full.styles.map(s => h('button', {
        class: 'style-btn', type: 'button', 'data-style': s.key, disabled: !s.unlocked, 'aria-pressed': String(cur === s.key),
        onclick: () => chooseStyle(s.key),
      }, h('span', { class: 'style-dot', style: `background:${STYLE_DOTS[s.key] || 'var(--accent)'}` }),
        h('span', { text: styleLabel(s) }))))));
  }
  if (fun('badges')) {
    box.append(h('section', { class: 'reward-block', id: 'badges' },
      h('h3', { text: `Badges · ${full.badges.filter(b => b.earned).length} of ${full.badges.length}` }),
      h('div', { class: 'badges' }, full.badges.map(b => h('div', { class: 'badge ' + (b.earned ? 'earned' : 'locked'), 'data-badge': b.key, 'data-earned': String(b.earned) },
        isTide() ? tideArt(`badge-${b.earned ? b.key : 'locked'}.webp`, `art/badge-${b.earned ? b.key : 'locked'}.webp`, { class: 'badge-art', alt: '', width: '128', height: '128' })
          : isCozy() ? (b.earned && DRAWN_BADGES[b.key] ? drawnBadge(b.key) : h('img', { class: 'badge-art', src: `art/badge-${b.earned ? b.key : 'locked'}.webp`, alt: '', width: '128', height: '128' })) : null,
        ...badgeTitle(b.earned, b.name), h('small', { text: b.desc }))),
        // m4.21: one "Goal reached" entry once any goal is reached (it gives no gems).
        ...(goalBadge() ? [goalBadge()] : []))));
  }
  if (gb && !gbPlaced) box.prepend(gb);
}
/** The "Goal reached" badge: shown once a goal has been reached (all steps, or Finish now). */
function goalBadge() {
  if (CLASSIC || !goalsOf().length) return null;
  const ctx = goalCtx();
  const n = goalsOf().filter(g => g.finishedAt || (settingsOf().goalsCheered || {})[g.id] || goalProgress(g, ctx).reached).length;
  return h('div', { class: 'badge ' + (n ? 'earned' : 'locked'), 'data-badge': 'goal-reached', 'data-earned': String(!!n) },
    n ? drawnBadge('goal-reached') : null,
    ...badgeTitle(!!n, 'Goal reached'), h('small', { text: n > 1 ? `${n} goals reached` : 'Reach a goal you set' }));
}
/** A badge's name line. m4.35 (A10c): the ★ / ☆ alone may be read as the same "star" or not at all, so a
 *  screen reader hears "Earned" or "Not yet" first and skips the star. The visible text is unchanged. */
function badgeTitle(earned, name) {
  if (CLASSIC) return [h('strong', { text: (earned ? '★ ' : '☆ ') + name })];
  return [h('span', { class: 'visually-hidden', 'data-badge-state': '', text: earned ? 'Earned: ' : 'Not yet: ' }),
    h('strong', {}, h('span', { 'aria-hidden': 'true', text: earned ? '★ ' : '☆ ' }), name)];
}

// Badges without painted art yet are drawn in code, in the same round medallion style.
const DRAWN_BADGES = {
  // An arrow climbing three steps to a flag.
  'target-1': '<path d="M38 86h16V72h16V58h16v28z" fill="#fff3c4"/><path d="M86 58V36" stroke="#fff3c4" stroke-width="4" stroke-linecap="round"/><path d="M86 36l16 6-16 7z" fill="#ff8fb4"/>',
  // m4.21: a flag on a small hill.
  'goal-reached': '<path d="M26 92c12-22 28-30 38-30s26 8 38 30z" fill="#fff3c4"/><path d="M64 62V30" stroke="#fff3c4" stroke-width="4" stroke-linecap="round"/><path d="M64 30l20 8-20 9z" fill="#ff8fb4"/>',
};
function drawnBadge(key) {
  const box = h('span', { class: 'badge-art badge-drawn', 'data-drawn': key, 'aria-hidden': 'true' });
  box.innerHTML = '<svg viewBox="0 0 128 128" width="128" height="128"><defs><radialGradient id="bg-' + key + '" cx="50%" cy="38%" r="62%"><stop offset="0" stop-color="#9b6cf0"/><stop offset="1" stop-color="#4a2596"/></radialGradient></defs>'
    + '<circle cx="64" cy="64" r="58" fill="#e9b949"/><circle cx="64" cy="64" r="52" fill="#b9812a"/><circle cx="64" cy="64" r="48" fill="url(#bg-' + key + ')"/>'
    + DRAWN_BADGES[key] + '<circle cx="48" cy="34" r="6" fill="#fff" opacity=".35"/></svg>';
  return box;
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
  g.fillStyle = '#ffffff'; g.font = 'bold 72px system-ui, sans-serif'; g.fillText(gw('Bead Board'), 60, 110);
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
  if (fun('jar')) foot.push(gw`${full.beads} beads in the jar`);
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
      await navigator.share({ files: [file], title: gw('My week on Bead Board') });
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
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Quiet celebrations: no pop-ups, confetti or sounds. Until it is set, it follows the phone's "reduce motion". */
function quiet(s = state.kv.settings || {}) { return typeof s.quiet === 'boolean' ? s.quiet : reducedMotion(); }
const loud = () => fun('celebrate') && !quiet();

/** The gem that finishes a goal drops into the jar (the Progress tab). Never blocks a tap. */
const FLY_MS = 620;
function dropToJar(rowId) {
  if (CLASSIC || !loud() || reducedMotion()) return false;
  const from = [...document.querySelectorAll(`[data-row="${rowId}"] .bead`)].filter(b => b.getClientRects().length && parseFloat(b.dataset.fill) >= 1).pop();
  // Tidepool: the gem drops into the chip at the top, which holds the jar's count.
  const chipOn = isTide() && !$('gem-chip').hidden;
  const tab = chipOn ? $('gem-chip') : $('tab-review'), icon = tab && tab.querySelector(chipOn ? '.gem-chip-icon' : 'i');
  if (!from || !icon || tab.hidden || !icon.getClientRects().length || typeof Element.prototype.animate !== 'function') return false;
  const a = from.getBoundingClientRect(), b = icon.getBoundingClientRect();
  const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const g = h('span', { class: 'gem-fly', 'aria-hidden': 'true' });
  g.style.left = `${a.left + a.width / 2}px`; g.style.top = `${a.top + a.height / 2}px`;
  const cs = getComputedStyle(from);
  for (const v of ['--gem-l', '--gem-m', '--gem-d']) { const c = cs.getPropertyValue(v).trim(); if (c) g.style.setProperty(v, c); }
  document.body.append(g);
  const lift = Math.min(70, Math.abs(dy) * 0.25 + 20);
  const fly = g.animate([
    { transform: 'translate(0, 0) rotate(45deg) scale(1)' },
    { transform: `translate(${Math.round(dx * 0.3)}px, ${Math.round(dy * 0.1 - lift)}px) rotate(170deg) scale(1.15)`, offset: 0.35 },
    { transform: `translate(${Math.round(dx)}px, ${Math.round(dy)}px) rotate(405deg) scale(.5)`, opacity: 0.85 },
  ], { duration: FLY_MS, easing: 'cubic-bezier(.45, 0, .75, 1)' });
  const land = () => { g.remove(); tab.classList.add('jar-bump'); setTimeout(() => tab.classList.remove('jar-bump'), 420); };
  fly.onfinish = land; fly.oncancel = () => g.remove();
  return true;
}

/**
 * Big firsts: the first gem, the first goal, the first full jar and the first lantern.
 * Each is shown once per board (kept on this phone through Undo and restore), at most one a visit,
 * as its badge art for a moment. It never takes a tap: any tap ends it and goes through.
 */
const MOMENTS = { 'first-log': gw('Your first bead!'), 'goal-1': 'Your first goal reached!', 'jar-1': gw('Your first full jar!'), 'week-1': 'Your first lantern: a week on track!' };
const MOMENT_MS = 1700;
// Tidepool audit fix 2: the first goal is said at its own tap or not at all; it never waits for a later visit.
const NOW_ONLY = ['goal-1'];
/**
 * Review m4.6 L3: a moment counts as seen only when it is shown. One shows per visit; any others
 * wait in kv.momentsDue and show one per later visit. With celebrations quiet they are kept as seen.
 */
/** Messages held back from the first tap, said with the next log. A failed save only drops the note. */
async function saveNotesDue(list) {
  try { await store.setKv('notesDue', list); state.kv.notesDue = list; } catch { /* the note is not needed */ }
}

/**
 * m4.22 (first-tap review, 2026-12-04): the two first-visit moment pictures are loaded ahead, once the board
 * has a row, so the first bead and the first goal never show an empty card. Kept in memory so they stay cached.
 */
const MOMENT_DECODE_MS = 150;
const preloaded = [];
function preloadMoments() {
  if (CLASSIC || !state.rows.length) return;
  const seen = state.kv.moments || {};
  for (const key of ['first-log', 'goal-1']) {
    if (seen[key]) continue;
    const src = isTide() ? TIDE_ART + momentFile(key) : `art/badge-${key}.webp`;
    if (preloaded.some(i => i.dataset.src === src)) continue;
    const img = new Image();
    img.dataset.src = src;
    img.src = src;
    preloaded.push(img);
  }
}
/** Waits up to MOMENT_DECODE_MS for the picture to be ready to draw; a missing picture falls back as before. */
async function artReady(img) {
  if (!img || (img.complete && img.naturalWidth > 0) || typeof img.decode !== 'function') return;
  let timer;
  try { await Promise.race([img.decode(), new Promise(r => { timer = setTimeout(r, MOMENT_DECODE_MS); })]); } catch { /* artFallback handles a broken picture */ }
  finally { clearTimeout(timer); }
}

async function milestone(keys) {
  const seen = state.kv.moments || {};
  const due = Array.isArray(state.kv.momentsDue) ? state.kv.momentsDue.filter(k => MOMENTS[k] && !seen[k] && !NOW_ONLY.includes(k)) : [];
  const fresh = Object.keys(MOMENTS).filter(k => keys.includes(k) && !seen[k] && !due.includes(k));
  const pool = [...due, ...fresh];
  if (!fresh.length && !(keys.length === 0 && due.length)) return false;
  const canShow = !CLASSIC && loud() && !ui.momentShown;
  const silent = CLASSIC || !loud();
  // The newest and biggest is shown now; the others wait for later visits.
  const key = canShow ? (fresh.length ? fresh[fresh.length - 1] : due[0]) : null;
  const next = { ...seen };
  const stamp = new Date(now()).toISOString();
  if (key) next[key] = stamp;
  if (silent) for (const k of fresh) next[k] = stamp;
  for (const k of fresh) if (NOW_ONLY.includes(k)) next[k] = stamp;
  const waiting = silent ? due : pool.filter(k => k !== key && !NOW_ONLY.includes(k));
  try {
    await store.setKv('moments', next); state.kv.moments = next;
    await store.setKv('momentsDue', waiting); state.kv.momentsDue = waiting;
  } catch { return false; }
  if (!key) return false;
  ui.momentShown = true;
  // Tidepool: the painted picture, with the drawn one as its fallback (see artFallback).
  if (isTide()) { $('moment-art').dataset.fallback = celebrationArt(key); $('moment-art').src = TIDE_ART + momentFile(key); }
  else { delete $('moment-art').dataset.fallback; $('moment-art').src = `art/badge-${key}.webp`; }
  // m4.22 (first-tap review): the card never opens with an empty picture. Wait for it briefly (it is preloaded).
  await artReady($('moment-art'));
  $('moment-text').textContent = MOMENTS[key];
  $('moment').dataset.moment = key;
  $('moment').hidden = false;
  const end = () => { $('moment').hidden = true; clearTimeout(milestone.t); document.removeEventListener('pointerdown', end, true); };
  clearTimeout(milestone.t);
  milestone.t = setTimeout(end, MOMENT_MS);
  document.addEventListener('pointerdown', end, true);
  return true;
}

/**
 * Tidepool's short celebrations (John: "celebrating and showing progress, but not staying on the main
 * screen"): a goal, a full jar or a new badge shows its sea-glass art for a moment, then goes. Same
 * rules as a big first: only when celebrations are on and not quiet, never over another one, and any
 * tap ends it and goes through. It is not remembered, so it does not use up the visit's big first.
 */
const FLASH_MS = 1500;
/** Tidepool audit fix 3: the chip keeps "Jar full ✓" until the full-jar card (or the finished picture) has closed. */
function releaseJarChip() {
  clearTimeout(releaseJarChip.t);
  const check = () => {
    if (!$('moment').hidden || document.querySelector('dialog[open]')) { releaseJarChip.t = setTimeout(check, 400); return; }
    ui.jarHold = false; render();
  };
  releaseJarChip.t = setTimeout(check, 1600);
}
function flash(kind, text) {
  if (CLASSIC || !isTide() || !loud() || !$('moment').hidden || document.querySelector('dialog[open]')) return false;
  $('moment-art').dataset.fallback = celebrationArt(kind);
  $('moment-art').src = TIDE_ART + momentFile(kind);
  $('moment-text').textContent = text;
  $('moment').dataset.moment = 'flash-' + kind;
  $('moment').hidden = false;
  const end = () => { $('moment').hidden = true; clearTimeout(milestone.t); document.removeEventListener('pointerdown', end, true); };
  clearTimeout(milestone.t);
  milestone.t = setTimeout(end, FLASH_MS);
  document.addEventListener('pointerdown', end, true);
  return true;
}

/**
 * Deep demo fix 4: one full goal card a day. Whether today's was shown is kept on this phone (per
 * channel), so later goals the same day get the small flash, also after a reload.
 */
const GOAL_CARD_KEY = DB_NAME + '-goalcard';
function firstGoalCardToday() {
  if (CLASSIC || !isTide() || !loud() || !$('moment').hidden || document.querySelector('dialog[open]')) return false;
  const day = todayKey();
  let last = null;
  try { last = localStorage.getItem(GOAL_CARD_KEY); } catch { /* private mode: in memory only */ }
  if ((last || ui.goalCardDay) === day) return false;
  ui.goalCardDay = day;
  try { localStorage.setItem(GOAL_CARD_KEY, day); } catch { /* kept in memory */ }
  return true;
}
const MINI_FLASH_MS = 1400;
/** A small "Goal reached" pill at the top that never covers a button or takes a tap. */
function miniFlash(text) {
  if (CLASSIC || !loud()) return false;
  let el = $('mini-flash');
  if (!el) { el = h('p', { id: 'mini-flash', class: 'mini-flash', 'aria-hidden': 'true' }); document.body.append(el); }
  el.textContent = '✓ ' + text;
  el.hidden = false;
  clearTimeout(miniFlash.t);
  miniFlash.t = setTimeout(() => { el.hidden = true; }, MINI_FLASH_MS);
  return true;
}

function burst(container, count = 14) {
  if (!loud() || reducedMotion() || !container) return;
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
  if (!loud()) return;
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
  if (!items.length) { list.append(h('p', { class: 'muted', text: hw('No rows to review for this week.') })); return; }
  list.append(h('p', { class: 'muted small', id: 'week-range', text: `${dateLabel(week, state.zone)} – ${dateLabel(end, state.zone)}` }));
  const letters = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  if (!CLASSIC) {
    // The week in short: what was done, never what was missed.
    const s = weekSummary(items);
    const weekEnd = addDays(week, 7);
    // Codex demo 3 (m4.11): a week's gems are the whole gems reached by its end minus those reached by its start,
    // so part-gems (a glass of water worth a third) are counted in the week they make whole, and the weeks add up to the lifetime total.
    const gems = (CLASSIC ? gemsBetween(state, week, weekEnd) : gemsBetween(state, '0000-01-01', weekEnd) - gemsBetween(state, '0000-01-01', week))
      + (rewards.bonusDates || []).filter(d => d >= week && d < weekEnd).length;
    const tile = (n, one, many, key) => h('div', { class: 'ws-tile', 'data-stat': key, 'data-value': String(n) }, h('strong', { text: String(n) }), h('span', { text: n === 1 ? one : many }));
    list.append(h('section', { class: 'week-summary', id: 'week-summary', 'aria-label': week === thisWeek ? 'This week in short' : 'That week in short' },
      h('div', { class: 'ws-tiles' },
        tile(gems, `${W.bead} earned`, `${W.beads} earned`, 'gems'),
        tile(s.goals, 'goal reached', 'goals reached', 'goals'),
        tile(s.activeDays, 'day active', 'days active', 'days'),
        s.tasks ? tile(s.tasks, 'task done', 'tasks done', 'tasks') : null),
      h('div', { class: 'ws-days' }, s.days.map((d, i) => h('span', {
        class: 'ws-day' + (d.active ? ' on' : '') + (d.date === today ? ' today' : '') + (d.future ? ' later' : ''), role: 'img', 'data-date': d.date, 'data-active': String(d.active),
        'aria-label': `${dateLabel(d.date, state.zone)}: ${d.active ? 'active' : d.future ? 'still to come' : d.date === today ? 'nothing yet' : 'a rest day'}`,
      }, h('b', { 'aria-hidden': 'true', text: letters[i] }), h('i', { 'aria-hidden': 'true' })))),
      s.activeDays ? null : h('p', { class: 'muted small', id: 'ws-quiet', text: week === thisWeek ? 'Nothing logged yet this week. One small thing counts.' : 'A quiet week. Rest weeks are fine.' })));
    list.append(h('h3', { class: 'ws-by', text: 'Habit by habit' }));
  }
  // Deep demo fix 7: what she did comes first; habits with nothing at all this week fold into one
  // "Rested this week" line, so a bad week is never a wall of zeros.
  const rested = CLASSIC ? [] : items.filter(it => !it.row.todo && !it.archived && it.strip.every(c => !(c.amount > 0)));
  // Final demo (m4.23): one-off tasks get no Monday–Sunday grid here; the ones done this week are one line.
  const taskItems = CLASSIC ? [] : items.filter(it => it.row.todo);
  const shown = CLASSIC ? items : items.filter(it => !rested.includes(it) && !taskItems.includes(it));
  const reviewCard = it => h('article', { class: 'review-card', 'data-row': it.row.id, 'data-name': it.row.name, 'data-state': it.state },
      h('p', { class: 'row-name', role: CLASSIC ? null : 'heading', 'aria-level': CLASSIC ? null : '3' }, h('span', { text: it.row.name }), it.archived ? h('span', { class: 'row-sched', text: 'Archived' }) : it.row.todo ? h('span', { class: 'row-sched', text: 'To-do' }) : it.paused ? h('span', { class: 'row-sched', text: 'Paused' }) : null),
      h('p', { class: 'review-head', 'data-headline': it.headline, text: effortFirst(it.headline) }),
      // m4.34 (accessibility A8): VoiceOver reads each day in words ("Monday: goal reached"), not "M ✓ T 30".
      h('div', { class: 'strip', role: CLASSIC ? null : 'list', 'aria-label': CLASSIC ? null : `${it.row.name}, day by day` }, it.strip.map((c, i) => h('span', {
        class: 'day' + (c.reached || (c.reached === null && c.amount > 0) ? ' hit' : '') + (c.future || c.before || c.paused ? ' off' : ''), 'data-paused': c.paused ? 'true' : null,
        'data-date': c.date, 'data-amount': String(c.amount), title: dateLabel(c.date, state.zone) + (c.paused ? ' (paused)' : ''),
        role: CLASSIC ? null : 'listitem', 'aria-label': CLASSIC ? null : dayWords(c, it),
      }, h('b', { 'aria-hidden': CLASSIC ? null : 'true', text: letters[i] }), CLASSIC ? (c.future || c.before || c.paused ? '–' : c.reached ? '✓' : String(c.amount))
        : h('span', { 'aria-hidden': 'true', text: c.future || c.before || c.paused ? '–' : c.reached ? '✓' : String(c.amount) })))));
  for (const it of shown) list.append(reviewCard(it));
  const tasksDone = taskItems.filter(it => it.strip.some(c => c.amount > 0));
  if (tasksDone.length) {
    const n = tasksDone.length;
    list.append(h('details', { class: 'week-rested week-tasks', id: 'week-tasks', 'data-count': String(n) },
      h('summary', { text: `${n} ${n === 1 ? 'task' : 'tasks'} done ${week === thisWeek ? 'this week' : 'that week'}` }),
      h('ul', { class: 'week-task-list' }, tasksDone.map(it => h('li', { 'data-name': it.row.name, text: it.row.name })))));
  }
  if (rested.length) {
    const words = week === thisWeek ? 'Not yet this week' : 'Rested this week';
    const d = h('details', { class: 'week-rested', id: 'week-rested', 'data-count': String(rested.length), open: !!ui.restedOpen },
      h('summary', { text: `${words}: ${rested.length} ${rested.length === 1 ? 'habit' : 'habits'}` }),
      ...rested.map(reviewCard));
    d.addEventListener('toggle', () => { ui.restedOpen = d.open; });
    list.append(d);
  }
}

/** Deep demo fix 7: she came back this week after a break (a welcome-back day, or a rest week before it). */
function cameBackThisWeek(weeks) {
  if (CLASSIC || !weeks || !weeks.thisWeek || weeks.thisWeek.rest) return false;
  const start = weekStartOf(todayKey());
  if ((rewards && rewards.welcomeDates || []).some(d => d >= start)) return true;
  const last = weeks.weeks[weeks.weeks.length - 1];
  return !!(last && last.week === addDays(start, -7) && last.rest);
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
  if (!groups.length && state.kv.setupDone && !state.rows.some(r => r.todo && !r.archived)) {
    board.append(h('p', { class: 'muted', text: CLASSIC ? hw('No active rows. Tap “Add row” to add one.') : 'No habits yet. Tap “+ Add” for a ready-made habit pack, or add one of your own.' }));
  }
  // The compact list: one line per habit, chosen with a switch at the top of All (new look only).
  const compact = !CLASSIC && settingsOf().compactAll === true;
  if (!CLASSIC && groups.length) {
    board.append(h('div', { class: 'line-switch' }, h('button', { class: 'btn btn-light btn-small', type: 'button', id: 'all-compact', 'aria-pressed': String(compact),
      text: compact ? 'Show full cards' : 'Show as a short list', onclick: () => saveCompactAll(!compact) })));
  }
  groups.forEach((g, gi) => {
    // A group of the user's own folds open and shut under its own key, apart from the categories.
    const key = g.custom ? 'group:' + g.category.toLowerCase() : g.category;
    const isOpen = !collapsed[key];
    const listId = g.custom ? 'grp-' + gi : 'cat-' + g.category.toLowerCase();
    const toggle = h('button', {
      class: 'group-toggle', type: 'button', 'aria-expanded': String(isOpen), 'aria-controls': listId,
      'data-category': g.custom ? null : g.category, 'data-group': g.custom ? g.category : null, onclick: () => toggleCategory(key),
    }, h('span', { text: g.category }));
    const body = h('div', { id: listId, hidden: !isOpen, class: compact ? 'line-list' : null });
    for (const sg of g.subgroups) {
      if (!g.custom && g.category === 'Workouts') body.append(h('h3', { text: sg.subgroup || 'Other' }));
      for (const row of sg.rows) {
        body.append(compact ? rowLine(stateOf(row.id), sg.rows) : rowCard(stateOf(row.id), sg.rows));
        const long = pausedLong(row);
        if (long) body.append(long);
      }
    }
    board.append(h('section', { class: 'category', 'data-category': g.custom ? null : g.category, 'data-group': g.custom ? g.category : null }, toggle, body));
  });
  // Tasks live on the Tasks tab only; the earlier Board listed them too.
  const todos = CLASSIC ? boardTodos() : null;
  if (todos) board.append(todos);
}

/**
 * A habit in the compact All list: name, small gems and "3/5", and one log button. Tapping the
 * name opens the full card in its place (with More, Other amount and the rest); "Show less" closes it.
 */
function rowLine(st, peers) {
  const { row } = st;
  if (ui.openLine === row.id) {
    return h('div', { class: 'line-open', 'data-line-open': row.id },
      h('button', { class: 'link-btn line-less', type: 'button', 'data-action': 'line-less', text: 'Show less', 'aria-label': `Show less of ${row.name}`,
        onclick: () => { ui.openLine = null; render(); } }),
      rowCard(st, peers));
  }
  const goal = st.goal, total = st.total;
  const done = st.reached;
  const sign = done ? '✓' : st.items ? '✓' : '+';
  const label0 = done ? `${row.name}: goal reached` : st.ready ? `${row.name}: ${st.items ? `tick ${st.nextItem.name}` : presetLabel(st.preset, st.rule.unit)}` : `${row.name}: not ready now`;
  // m4.35 (audit low item): Voice Control users say what they see, so each label starts with the visible text.
  const countText = st.status === 'paused' ? 'Paused' : `${total}/${goal}`;
  const planned = !CLASSIC && plannedToday(marksOf(), todayKey()).has(row.id);
  const label = CLASSIC ? label0 : `${sign} ${label0}`;
  const openLabel = CLASSIC ? `Open ${row.name}` : `${row.name}${planned ? ' planned' : ''} ${countText}: open the full card`;
  return h('div', { class: 'row-line', 'data-row': row.id, 'data-name': row.name, 'data-status': st.status, 'data-line': 'true' },
    h('button', { class: 'line-name', type: 'button', 'data-action': 'line-open', 'aria-expanded': 'false', 'aria-label': openLabel,
      onclick: () => { ui.openLine = row.id; render(); } },
      h('span', { class: 'line-title', text: row.name }),
      planned ? h('span', { class: 'line-planned', 'data-planned': 'true', text: 'planned' }) : null,
      // Small gems only for short goals (up to 5): a long row of them would crowd out the name; the count says the rest.
      st.fills.length <= 5 ? h('span', { class: 'beads beads-small', 'aria-hidden': 'true' }, st.fills.map(f => h('span', { class: 'bead', style: `--fill:${f.toFixed(4)}`, 'data-fill': f.toFixed(4) }))) : null,
      h('span', { class: 'line-count' + (done ? ' done' : ''), text: countText })),
    h('button', { class: 'btn line-log' + (done ? ' done' : ''), type: 'button', 'data-action': 'preset', disabled: !st.ready, 'aria-label': label, text: sign,
      onclick: () => (st.items ? logAmount(st, 1, st.nextItem.id) : logAmount(st, st.preset)) }));
}

/** Deep demo fix 6: a habit paused more than 2 weeks gets a gentle line in All, with Resume. */
const PAUSED_LONG_DAYS = 14;
function pausedSince(row) {
  if (!row.paused || !Array.isArray(row.pauses)) return null;
  const open = row.pauses[row.pauses.length - 1];
  return open && open.to === null && Number.isFinite(open.from) ? localDate(open.from, state.zone) : null;
}
function pausedLong(row) {
  if (CLASSIC || row.archived || row.todo) return null;
  const since = pausedSince(row);
  if (!since || daysBetween(since, todayKey()) <= PAUSED_LONG_DAYS) return null;
  return h('p', { class: 'paused-long small', 'data-paused-long': row.id },
    h('span', { text: `${row.name}: paused since ${dateLabel(since, state.zone)} · ` }),
    h('button', { class: 'link-btn', type: 'button', 'data-action': 'resume', 'aria-label': `Resume ${row.name}`, text: 'Resume', onclick: () => pause(row, false) }));
}

async function saveCompactAll(on) {
  const settings = { ...(state.kv.settings || {}), compactAll: on };
  if (!on) ui.openLine = null;
  if ((await guarded(null, () => store.setKv('settings', settings).then(() => true))) === undefined) return;
  await reload();
}

function rowCard(st, peers) {
  const { row, rule, total } = st;
  const goal = st.goal;
  const distinct = rule.counting === 'distinct-day';
  const popped = i => (ui.pop && ui.pop.rowId === row.id && ui.pop.index === i ? ' pop' : '');
  // A checklist shows each bead with its name: tap an open one to tick it (in any order).
  // A ticked one stays ticked; Undo and More › Remove last log take a tick back.
  // To stay about as tall as any other row, a checklist starts compact: one line of small
  // bead dots (filled and open) that opens the full list of named beads when tapped. Short
  // lists start open. The choice is remembered for each row.
  const itemsOpen = st.items ? itemsShown(row, st.items.length) : false;
  const dots = small => h('span', { class: 'beads' + (small ? ' beads-small' : ''), 'aria-hidden': 'true' },
    st.fills.map((f, i) => h('span', { class: 'bead' + (itemsOpen && small ? '' : popped(i)), style: `--fill:${f.toFixed(4)}`, 'data-fill': f.toFixed(4) })));
  const beads = st.items
    ? h('div', { class: 'checklist', 'data-open': String(itemsOpen) },
      h('button', { class: 'items-toggle', type: 'button', 'data-action': 'items-toggle', 'aria-expanded': String(itemsOpen),
        'aria-label': `${itemsOpen ? 'Hide' : 'Show'} the ${st.items.length} items of ${row.name}`, onclick: () => toggleItems(row, !itemsOpen) },
      dots(true), h('span', { class: 'items-toggle-text', text: 'Names' })),
      itemsOpen ? h('div', { class: 'items', 'data-items': String(st.items.length) }, st.items.map((it, i) => h('button', {
        class: 'item-chip' + popped(i), type: 'button', 'data-item': it.id, 'data-done': String(it.done), 'aria-pressed': String(it.done),
        'aria-label': `${it.name}: ${it.done ? 'done' : 'not done'}`, disabled: !it.done && !st.ready,
        onclick: () => {
          if (!it.done) return logAmount(st, 1, it.id);
          ui.rowMsg[row.id] = { text: `${it.name} is already done. Undo, or More › Remove last log, takes a tick back.` };
          render();
        },
      }, h('span', { class: 'item-mark', 'aria-hidden': 'true', text: it.done ? '✓' : '○' }), h('span', { text: it.name })))) : null,
      // Ticks made in an older version of the app carry no item name: they count, and say so.
      st.unnamed ? h('p', { class: 'row-status', 'data-unnamed': String(st.unnamed), text: `${st.unnamed} ${st.unnamed === 1 ? 'tick' : 'ticks'} without a name, made in an older version. ${st.unnamed === 1 ? 'It counts' : 'They count'} toward the total.` }) : null)
    : dots(false);
  let label;
  // A checklist's button names the move it ticks ("+ Touch toes"); the line under the gems already gives the count.
  if (st.ready && st.items) label = `+ ${st.nextItem.name}`;
  else if (st.ready) label = presetLabel(st.preset, rule.unit);
  else if (st.status === 'paused') label = 'Paused';
  else if (st.reached) label = 'Goal reached ✓';
  else if (st.dayUsed) label = 'Counted today ✓';
  else label = 'Not started yet';
  const presetBtn = h('button', {
    class: 'btn btn-big', type: 'button', 'data-action': 'preset', disabled: !st.ready,
    'aria-label': st.ready && st.items ? `${row.name}: tick ${st.nextItem.name}, ${total + 1} of ${goal}` : `${row.name}: ${label}`, text: label, onclick: () => logAmount(st, st.preset),
  });
  // A one-per-tap row ("Log one") has no use for another amount beside its button: there it
  // sits in More. Rows counted in reps or minutes keep it beside the button.
  const simple = !distinct && !st.items && rule.perBead === 1;
  const exactToggle = distinct || st.items || simple ? null : h('button', {
    class: 'btn btn-light', type: 'button', 'data-action': 'exact-toggle', disabled: !(st.ready || st.canExtra),
    'aria-expanded': String(ui.exactFor === row.id), text: 'Other amount',
    onclick: () => { ui.exactFor = ui.exactFor === row.id ? null : row.id; ui.rowMsg[row.id] = null; render(); if (ui.exactFor) setTimeout(() => document.querySelector(`[data-row="${row.id}"] input[name=amount]`)?.focus(), 0); },
  });
  // Past the goal, a count row can still be logged: "+5 reps extra". It never changes the goal's count or the gems.
  const extraBtn = st.canExtra ? h('button', {
    class: 'btn btn-light', type: 'button', 'data-action': 'extra', 'aria-label': `${row.name}: log ${rule.perBead} ${unitWord(rule.unit, rule.perBead)} extra`,
    text: `${presetLabel(rule.perBead, rule.unit)} extra`, onclick: () => logExtra(st, rule.perBead),
  }) : null;
  const moreToggle = h('button', {
    class: 'btn btn-light', type: 'button', 'data-action': 'more', 'aria-expanded': String(ui.moreFor === row.id),
    'aria-label': `More for ${row.name}`, text: 'More',
    onclick: () => { ui.moreFor = ui.moreFor === row.id ? null : row.id; render(); },
  });
  const schedule = (rule.period === 'once' ? 'One-time' : PERIODS[rule.period].label + (distinct ? ' · separate days' : '')) + (st.items ? ' · checklist' : '');
  // The plain "Resets …" line is the same for every row of a period, so the compact look says it once for the list.
  const plainReset = st.status === 'ready' && /^Resets /.test(st.note || '');
  const card = h('article', { class: 'row-card', 'data-row': row.id, 'data-category': row.category, 'data-checklist': st.items ? 'true' : null, 'data-name': row.name, 'data-status': st.status,
    'data-few': !st.items && (simple || distinct) && st.fills.length <= 5 ? 'true' : null, 'data-just-done': ui.justDone && ui.justDone.rowId === row.id ? 'true' : null },
    // m4.34 (accessibility A7): the name is a heading, so VoiceOver's Headings rotor moves habit to habit.
    h('div', { class: 'row-head' }, h('p', { class: 'row-name', role: CLASSIC ? null : 'heading', 'aria-level': CLASSIC ? null : '3', text: row.name }),
      // A new best shows for a few seconds where the schedule is.
      ui.bestChip && ui.bestChip.rowId === row.id && performance.now() < ui.bestChip.until
        ? h('span', { class: 'best-chip', 'data-best': 'true', text: ui.bestChip.text })
        : h('span', { class: 'row-sched', text: schedule })),
    row.pinned ? h('p', { class: 'pin-tag', 'data-pinned': 'true', text: 'Pinned' }) : null,
    // m4.20: a pencil mark for today from Week ahead. Only a plan: nothing is owed if it slips.
    !CLASSIC && plannedToday(marksOf(), todayKey()).has(row.id) ? h('p', { class: 'pin-tag planned-tag', 'data-planned': 'true', text: 'Planned for today' }) : null,
    !CLASSIC && row.opensWeek && !row.archived ? h('button', { class: 'link-btn open-week', type: 'button', 'data-action': 'open-week', onclick: () => openWeek(row.id) }, artPic('spot-weekahead', 112, '', 'week-pic'), 'Open Week ahead ›') : null,
    // The count so far is the big number on the card; the sentence around it is unchanged.
    (() => { const shown = total + (st.extra || 0), txt = progressText(total, rule, st.extra || 0), lead = String(shown) + ' ';
      return h('p', { class: 'row-progress' + (st.reached ? ' done' : ''), 'data-progress': String(total), 'data-extra': st.extra ? String(st.extra) : null }, txt.startsWith(lead) ? [h('b', { class: 'big-num', text: String(shown) }), txt.slice(lead.length - 1)] : txt); })(),
    st.note ? h('p', { class: 'row-status' + (plainReset ? ' reset-note' : ''), 'data-status': st.status, text: st.note }) : null,
    // A build-up plan says where it stands: the target and what the next step needs.
    (() => { const ps = row.plan && st.started ? planStatus(row, state.events, now(), state.zone) : null;
      return ps ? h('p', { class: 'row-plan', 'data-plan': ps.state, text: ps.line }) : null; })(),
    comebackOffer(st),
    st.pending ? h('p', { class: 'row-pending', text: `New goal from ${dateLabel(localDate(st.pending.effectiveFrom, state.zone), state.zone)}: ${ruleSummary(st.pending.rule)}` }) : null,
    row.category === 'Workouts' ? (() => {
      const n = setsToday(state.events, row.id, localDate(now(), state.zone));
      return n ? h('p', { class: 'row-sets', 'data-sets': String(n), text: `${n} ${n === 1 ? 'set' : 'sets'} today` }) : null;
    })() : null,
    beads,
    h('div', { class: 'row-actions' }, presetBtn, extraBtn, exactToggle, moreToggle));
  if (ui.exactFor === row.id && (st.ready || st.canExtra) && !distinct) {
    // A habit that takes extras has no upper limit here: past what is left, the rest is an extra.
    const open = takesExtra(row, rule);
    const input = h('input', { name: 'amount', type: 'number', inputmode: 'numeric', min: '1', max: open ? null : String(goal - total), step: '1',
      'aria-label': `Exact amount for ${row.name} in ${UNITS[rule.unit].label}` });
    const form = h('form', { class: 'exact', novalidate: true, onsubmit: e => {
      e.preventDefault();
      const n = Number(input.value);
      const left = goal - total;
      if (st.canExtra) {
        const bad = checkExtraAmount(n);
        if (bad) { ui.rowMsg[row.id] = { text: bad, error: true }; render(); return; }
        ui.exactFor = null;
        logExtra(st, n);
        return;
      }
      const problem = open && Number.isInteger(n) && n > left ? checkExtraAmount(n - left) : checkLogAmount(total, rule, n);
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
      simple ? h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'exact-toggle', disabled: !st.ready, 'aria-expanded': String(ui.exactFor === row.id), text: 'Other amount',
        onclick: () => { ui.exactFor = ui.exactFor === row.id ? null : row.id; ui.rowMsg[row.id] = null; render(); if (ui.exactFor) setTimeout(() => document.querySelector(`[data-row="${row.id}"] input[name=amount]`)?.focus(), 0); } }) : null,
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'edit', text: 'Edit', onclick: () => openEditor(row) }),
      peers ? h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'up', text: 'Move up', disabled: idx <= 0, onclick: () => move(row, 'up') }) : null,
      peers ? h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'down', text: 'Move down', disabled: idx >= peers.length - 1, onclick: () => move(row, 'down') }) : null,
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'pin', text: row.pinned ? 'Unpin' : 'Pin', onclick: () => pin(row, !row.pinned) }),
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'pause', text: row.paused ? 'Resume' : 'Pause', onclick: () => pause(row, !row.paused) }),
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'history', text: 'History', onclick: () => openHistory(row) }),
      st.started && planTakes(row, rule) ? h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'plan', text: row.plan ? 'Build-up plan' : 'Build up to a target…', onclick: () => openPlan(row) }) : null,
      // Corrections for this period only (a tap by mistake, or starting the count again).
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'remove-last', text: 'Remove last log', disabled: !st.started || total === 0, onclick: () => correctRow(st, 'last') }),
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'reset-period', text: 'Reset to zero', disabled: !st.started || total === 0, onclick: () => correctRow(st, 'reset') }),
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'archive', text: 'Archive', onclick: () => archive(row, true) })));
  }
  return card;
}

function renderArchived() {
  // Deep demo fix 10: in the current look removed tasks have their own list on Tasks.
  const archived = state.rows.filter(r => r.archived && (CLASSIC || !r.todo)).sort((a, b) => a.order - b.order);
  $('archived').hidden = archived.length === 0;
  $('archived-toggle').textContent = hw`Archived rows (${archived.length})`;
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

const UNDO_PILL_MS = 30 * 60 * 1000;
/** Re-check m4.8: a tab switch or a return to the app puts the current Undo pill away. */
function putUndoAway() { if (!CLASSIC && state && state.kv && state.kv.undo) ui.undoHidden = state.kv.undo.eventId; if (!CLASSIC) ui.moved = null; }
function renderUndo() {
  const undo = state.kv.undo;
  const bar = $('undo-bar');
  const target = undo && state.events.find(e => e.id === undo.eventId);
  const row = undo && rowById(undo.rowId);
  const btn = $('undo');
  clearTimeout(renderUndo.timer);
  // B4 (m4.12): the latest task action (Tomorrow, Remove, Skip, a new date) owns the pill while it lasts.
  const task = !CLASSIC && ui.moved && rowById(ui.moved.rowId) && performance.now() - (ui.moved.at || 0) < UNDO_PILL_MS ? ui.moved : null;
  if (task) {
    bar.hidden = false; bar.classList.add('mini'); bar.dataset.task = task.kind;
    btn.textContent = `Undo: ${task.pill}`; btn.setAttribute('aria-label', `Undo: ${task.pill}`);
    $('undo-note').hidden = true;
    $('undo-text').textContent = task.text;
    noticeToast();
    return;
  }
  delete bar.dataset.task;
  if (!undoStillValid(undo, target, row, now(), state.zone)) {
    ui.undoSeen = true;
    bar.hidden = true;
    bar.classList.remove('mini');
    btn.textContent = 'Undo';
    btn.removeAttribute('aria-label');
    return;
  }
  // Re-check m4.8: the small pill is not needed for hours. It goes once its log is more than 30
  // minutes old, or after a tab switch or a return to the app. Undo stays valid for the day; the
  // row's More menu can still take the last log back.
  const age = now() - target.atMs;
  if (ui.undoHidden === undo.eventId || age > UNDO_PILL_MS) {
    ui.undoSeen = true; ui.undoFor = undo.eventId;
    bar.hidden = true; bar.classList.remove('mini'); btn.textContent = 'Undo'; btn.removeAttribute('aria-label');
    return;
  }
  // A6: the bar shows for a few seconds after a log, then shrinks to a small "Undo last" pill
  // in the same corner of the screen, for as long as Undo is still valid. The button itself
  // never moves in the page, so it stays in view when the page is scrolled and keeps keyboard
  // or VoiceOver focus. The Undo rules don't change.
  // A log that was already there when the page opened (a reload, or the next day) gets the
  // pill straight away: the full bar is only for a log just made on this screen.
  if (!ui.undoSeen) { ui.undoSeen = true; ui.undoFor = undo.eventId; ui.undoBarUntil = 0; }
  // The full bar is only for a log made on this screen, just now. One that arrives another way
  // (a second tab, a restore) gets the pill.
  if (ui.undoFor !== undo.eventId) { ui.undoFor = undo.eventId; ui.undoBarUntil = ui.ownLog === undo.eventId ? performance.now() + UNDO_BAR_MS : 0; }
  const left = ui.undoBarUntil - performance.now();
  const mini = left <= 0;
  bar.hidden = false;
  bar.classList.toggle('mini', mini);
  // The small Undo says what it would take back.
  const what = row.todo ? 'done' : target.item !== undefined ? `✓ ${itemNameOf(target, row)}` : `+${target.amount}${target.type === 'extra' ? ' extra' : ''}`;
  if (mini) { btn.textContent = CLASSIC ? 'Undo last' : `Undo: ${row.name} ${what}`; btn.setAttribute('aria-label', CLASSIC ? 'Undo the last log' : `Undo the last log: ${row.name}, ${what}`);
    if (!CLASSIC) renderUndo.timer = setTimeout(renderUndo, Math.max(1000, UNDO_PILL_MS - age + 1000)); }
  else { btn.textContent = 'Undo'; btn.removeAttribute('aria-label'); renderUndo.timer = setTimeout(renderUndo, left + 40); }
  noticeToast();
  // A note belongs to a log; an extra has none.
  // B8 (m4.12): a task has no habit-style Note button.
  $('undo-note').hidden = target.type === 'extra' || (!CLASSIC && !!row.todo);
  const ut = $('undo-text');
  ut.dataset.log = row.todo ? `Done: ${row.name}.`
    : target.item !== undefined ? `Ticked ${itemNameOf(target, row)} on ${row.name}.`
      : target.type === 'extra' ? `Logged ${target.amount} extra ${unitWord(target.unit, target.amount)} to ${row.name}.`
        : `Logged ${target.amount} ${unitWord(target.unit, target.amount)} to ${row.name}.`;
  if (!ut.dataset.notice) ut.textContent = ut.dataset.log;
  noticeToast();
}

const UNDO_BAR_MS = 8000;
const LINGER_MS = 4000;

/** The name a checklist item had when this log was made (from the log's own goal). */
function itemNameOf(e, row) {
  const rev = row && row.revisions.find(r => r.revision === e.revision);
  const items = (e.rule && e.rule.items) || (rev && rev.rule && rev.rule.items) || [];
  const it = items.find(i => i.id === e.item);
  return it ? it.name : 'an item';
}

function renderZone() {
  const dz = deviceZone();
  $('zone').textContent = `Days follow ${state.zone} · weeks start Monday` + (dz !== state.zone ? ` · this phone is set to ${dz}` : '');
  $('zone').dataset.zone = state.zone;
}

// ---------- actions ----------
/** Logs an amount past a reached goal. Nothing about the goal, the gems or the bonuses changes. */
/**
 * A new best day, said once: the note for the message, and on a workout the chip on its card
 * (once a day for each habit). Null when this log did not beat the best. Used by logs and extras.
 */
function newBestNote(row, rowNow, before, day) {
  if (!fun('bests') || !rowNow) return null;
  const prev = before.previous;
  const nowBest = bestDay(rowNow, state.events, day, now());
  if (!(prev && prev.amount > 0 && before.today <= prev.amount && nowBest.today > prev.amount)) return null;
  if (!CLASSIC && row.category === 'Workouts' && (ui.bestShown || {})[row.id] !== day) {
    ui.bestShown = { ...(ui.bestShown || {}), [row.id]: day };
    ui.bestChip = { rowId: row.id, text: `New best: ${nowBest.today}`, until: performance.now() + 4000 };
    setTimeout(() => { if (ui.bestChip && performance.now() >= ui.bestChip.until) { ui.bestChip = null; render(); } }, 4050);
  }
  return `New personal best for ${row.name}: ${nowBest.today} ${unitWord(nowBest.unit, nowBest.today)} in a day!`;
}

async function logExtra(st, amount) {
  const row = st.row;
  const bestBefore = bestDay(row, state.events, todayKey(), now());
  const result = await guarded(row.id, () => store.commitExtra({ actionId: newId(), rowId: row.id, revision: st.rev.revision, periodKey: st.period.key, amount }));
  if (!result) return;
  ui.notice = '';
  if (result.status === 'committed') {
    ui.ownLog = result.event.id;
    ui.rowMsg[row.id] = null;
    // Review m4.6 L2: an extra past the goal is the usual way to beat a best day, so it says so too.
    state = await store.loadAll();
    derive();
    const best = newBestNote(row, stateOf(row.id) && stateOf(row.id).row, bestBefore, result.event.boardDate || todayKey());
    announce(`Logged ${amount} extra. ${row.name}: ${progressText(result.total, st.rule, result.extra)}.` + (best ? ` ${best}` : ''));
    if (best) ui.notice = best;
    feedback('drop');
  } else {
    ui.rowMsg[row.id] = { text: result.reason || 'Not logged.', error: result.status !== 'replay' };
    announce(ui.rowMsg[row.id].text);
  }
  await reload();
}

async function logAmount(st, amount, itemId) {
  const row = st.row;
  ui.rowMsg[row.id] = null;
  ui.notice = '';
  // A checklist row logs one named item: the one tapped, or the next open one in order
  // (the main button and routines).
  const item = st.items ? (itemId || (st.nextItem && st.nextItem.id)) : undefined;
  const itemLabel = st.items ? (st.items.find(i => i.id === item) || {}).name : null;
  const result = await guarded(row.id, () => store.commitLog({ actionId: newId(), rowId: row.id, revision: st.rev.revision, periodKey: st.period.key, amount, item }));
  if (result && result.status === 'committed') ui.ownLog = result.event.id;
  if (!result) return;
  if (result.status === 'committed') {
    ui.exactFor = null;
    ui.moved = null;   // B4: the pill now undoes this log
    // The first log answers the greeting; a recap not yet on screen waits for Habits › Today (review m4.6 L1).
    ui.hello = ui.hello && ui.hello.recap && !ui.hello.recapShown ? { recap: ui.hello.recap, seenKey: ui.hello.seenKey } : null;
    const before = { ready: readyCount(), reached: st.reached, rewards,
      best: bestDay(row, state.events, result.event.boardDate, now()) };
    const gap = daysSinceLastLog([...state.events, result.event], result.event.boardDate, state.zone, result.event.id);
    const notes = [];
    // B8 (m4.12): a task's message is a plain task line; welcome-back and goal words are for habits.
    if (isWelcomeBack(gap) && !(row.todo && !CLASSIC)) {
      notes.push(`Welcome back! Your first log in ${gap} days.` + (fun('welcome') ? gw(' A bonus bead went into your jar.') : '') + ` ${row.name}: ${progressText(result.total, st.rule)}.`);
    }
    announce(row.todo ? `Done: ${row.name}.` : st.items ? `Ticked ${itemLabel}. ${row.name}: ${progressText(result.total, st.rule)}.` : `Logged ${amount}. ${row.name}: ${progressText(result.total, st.rule)}.`);
    // Load and work out the rewards first, then draw once, so a quick next tap is never
    // lost to a second redraw.
    state = await store.loadAll();
    await ensurePicks();
    derive();
    const after = stateOf(row.id);
    const goalNow = after && !before.reached && after.reached;
    const allDone = before.ready > 0 && readyCount() === 0;
    if (row.todo) {
      // A finished to-do leaves the list by itself; its log and bead stay.
      const due = dueInstant(row, state.zone);
      if (CLASSIC) notes.push(`Done: ${row.name}.` + (fun('jar') ? gw(' Its bead is in your jar.') : '')
        + (due !== null && due > now() ? ' If you added its reminder to Calendar, delete it there.' : '')
        + (result.next ? ` The next one is in Coming up for ${dateLabel(result.next.due.date, state.zone)}.` : ''));
      // B7/B9 (m4.12): one short task line, the next date with its year when far off, and Calendar only when it has it.
      else {
        const early = row.due && !validateDue(row.due).length && row.due.date > todayKey();
        notes.push(`Done: ${row.name}.`
          + (result.next ? ` Next one: ${farLabel(result.next.due.date, todayKey(), state.zone)}, under ${taskSectionName(taskSectionOf(result.next, todayKey()))}.` : '')
          + (row.cal && !row.repeat && early ? ' Calendar still has its reminder: delete it there.' : ''));
      }
      ui.todoMore = null; ui.remindFor = null; ui.remindDraft = null; ui.moved = null;
    } else if (goalNow) {
      notes.push(`Goal reached: ${row.name}!`);
      // It stays in Ready now for a moment, then moves to "Done today".
      ui.justDone = { rowId: row.id, until: performance.now() + LINGER_MS };
      clearTimeout(logAmount.linger);
      logAmount.linger = setTimeout(() => { if (ui.justDone && ui.justDone.rowId === row.id) { ui.justDone = null; render(); } }, LINGER_MS + 40);
    }
    let firsts = [], badgeNow = null, jarNow = false, pictureNow = false;
    // Tidepool audit fix 4: each piece of news with its weight; the bar says only the biggest.
    const short = [];
    if (goalNow && !row.todo) short.push([6, `Goal reached: ${row.name}!`]);
    const bestNote = newBestNote(row, after.row, before.best, result.event.boardDate);
    const newBest = !!bestNote;
    if (bestNote) { notes.push(bestNote); short.push([7, bestNote]); }
    if (before.rewards && rewards) {
      // Deep demo fix 10: a finished task has its own small moment (its gem, and a full jar or picture
      // it completes), never a habit badge, a gem style or "Your first goal reached!".
      const quietTask = row.todo && !CLASSIC;
      const newBadges = quietTask ? [] : rewards.badges.filter(b => b.earned && !before.rewards.badges.find(x => x.key === b.key && x.earned));
      const newStyles = quietTask ? [] : rewards.styles.filter(s => s.unlocked && !before.rewards.styles.find(x => x.key === s.key && x.unlocked));
      firsts = newBadges.map(b => b.key);
      badgeNow = newBadges.length ? newBadges[newBadges.length - 1] : null;
      jarNow = fun('jar') && rewards.jars > before.rewards.jars;
      if (fun('three') && rewards.three.complete && !before.rewards.three.complete) { notes.push(bonusNote(rewards.three.ids.length)); short.push([5, CLASSIC ? 'Today’s three done: bonus gem!' : `${picksWord(rewards.three.ids.length)} done: bonus gem!`]); }
      if (jarNow) { notes.push(gw(`Your bead jar is full! It moved to the ${isTide() ? 'beach' : 'shelf'} and a new jar started.`)); short.push([2, 'Jar full! A new jar started.']); }
      // A finished picture: said in the message, and shown large a moment later (when celebrations are on).
      const doneBefore = picProgress(before.rewards.beads).finished, doneNow = picProgress(rewards.beads).finished;
      if (!CLASSIC && fun('jar') && doneNow > doneBefore) {
        notes.push(`Picture finished: ${picFor(doneNow - 1).name}!`);
        short.push([1, `Picture finished: ${picFor(doneNow - 1).name}!`]);
        pictureNow = true;
        // Codex demo 3 (m4.11): in the middle of a routine or a checklist the big picture waits until it ends;
        // meanwhile a small "Picture finished · View" line offers it.
        const midway = !CLASSIC && (!!ui.routineRun || !!(after && after.items && after.nextItem && !after.reached));
        if (midway) ui.pictureQueued = { slot: doneNow - 1, rowId: row.id };
        else if (loud()) {
          setTimeout(() => { if (!document.querySelector('dialog[open]')) openPicture({ slot: doneNow - 1, fresh: true }); }, 900);
          // Pre-wife audit: the picture card is this tap's moment. A big first that came with it
          // (the first full jar) waits in momentsDue and shows on the next visit.
          ui.momentShown = true;
        }
      }
      // Pre-wife audit: the very first tap says one thing only. Its gem style and badge are told
      // with the next log instead (kept in kv.notesDue, on this phone only).
      const firstTap = !CLASSIC && firsts.includes('first-log');
      const later = [];
      if (fun('styles')) for (const s of newStyles) (firstTap ? later : notes).push(gw`New bead style unlocked: ${s.name}. ${CLASSIC ? 'Pick it in Review' : 'See it in Progress, under Gem styles'}.`);
      if (fun('badges')) for (const b of newBadges) if (!(firstTap && b.key === 'first-log')) (firstTap ? later : notes).push(`New badge: ${b.name}${/[!?.]$/.test(b.name) ? '' : '!'}`);
      if (!firstTap) {
        const told = fun('badges') ? newBadges : [];
        if (told.some(b => b.key === 'goal-1')) short.push([3, 'Your first goal reached!']);
        else if (told.length) short.push([4, told.length === 1 ? `New badge: ${told[0].name}${/[!?.]$/.test(told[0].name) ? '' : '!'}` : `${told.length} new badges!`]);
        if (fun('styles') && newStyles.length) short.push([8, newStyles.length === 1 ? `New gem style: ${newStyles[0].name}!` : `${newStyles.length} new gem styles!`]);
      }
      const waiting = Array.isArray(state.kv.notesDue) ? state.kv.notesDue.filter(t => typeof t === 'string') : [];
      if (firstTap) { if (later.length) await saveNotesDue([...waiting, ...later]); }
      else if (waiting.length && !quietTask) { notes.push(...waiting); short.push([9, waiting.length === 1 ? waiting[0] : 'New things to see on Progress.']); await saveNotesDue([]); }
    }
    if (result.extra) { const x = `+${result.extra} ${unitWord(st.rule.unit, result.extra)} extra, past the goal.`; notes.push(x); short.push([10, x]); }
    ui.notice = notes.join(' ');
    setShort(row.todo ? null : pickShort(short));
    if (fun('celebrate')) {
      // The newest bead bounces once; the bounce starts with this single redraw.
      const filledAfter = st.items ? st.items.findIndex(i => i.id === item) : Math.ceil(result.total / st.rule.perBead) - 1;
      ui.pop = { rowId: row.id, index: Math.max(0, filledAfter) };
      setTimeout(() => { ui.pop = null; document.querySelectorAll('.bead.pop, .item-chip.pop').forEach(b => b.classList.remove('pop')); }, 380);
    }
    render();
    if (goalNow && !row.todo) dropToJar(row.id);
    feedback(allDone ? 'all' : goalNow ? 'goal' : 'drop');
    // A big first is shown with its badge art instead of the text box.
    const moment = !CLASSIC && loud() && !ui.momentShown && firsts.some(k => MOMENTS[k] && !(state.kv.moments || {})[k]);
    if (!(row.todo && !CLASSIC)) milestone(firsts);
    if (moment) { /* the moment is the celebration */ }
    else if (allDone) bigCelebration('Everything ready is done for now!');
    else {
      if (goalNow || newBest) burst(document.querySelector(`[data-row="${row.id}"]`) || $('notice'));
      // Tidepool: the biggest thing this tap did shows for a moment (a finished picture opens by itself).
      if (!pictureNow) {
        if (jarNow) flash('jar', 'Jar full! It’s on the beach now.');
        else if (badgeNow && fun('badges')) (badgeNow.key === 'goal-1' && goalNow ? firstGoalCardToday() : true) && flash(badgeNow.key === 'goal-1' ? 'goal' : 'badge', badgeNow.key === 'goal-1' ? 'Your first goal reached!' : `New badge: ${badgeNow.name}`);
        // Deep demo fix 4: the full goal card is for the day's first goal; later goals get a small flash.
        else if (goalNow && !row.todo) { if (firstGoalCardToday()) flash('goal', `Goal reached: ${row.name}!`); else miniFlash(`Goal reached: ${row.name}!`); }
      }
    }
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
    if (st && st.row.todo && result.removedNext) { ui.notice = `Undone. ${st.row.name} is back, and the next one it had scheduled was removed.`; render(); }
    else if (st && st.row.todo && result.keptNext) { ui.notice = `Undone. ${st.row.name} is back. The next one was kept because you changed it.`; render(); }
    announce(st && st.row.todo ? `Undone. ${st.row.name} is back on your to-dos.` :`Undone. ${st ? st.row.name + ': ' + progressText(st.total, st.rule) : ''}`);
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
/**
 * One small set of sounds, made in code: a soft rising blip for a gem, a rising chime for a goal
 * (ending in a glass clink as its gem lands in the jar), and a longer chime when everything is done.
 */
function tone(freqs, step = 0.09, len = 0.16, type = 'triangle', { delay = 0, gain = 0.16 } = {}) {
  audio = audio || new (window.AudioContext || window.webkitAudioContext)();
  if (audio.state === 'suspended') audio.resume();
  freqs.forEach((f, i) => {
    const t0 = audio.currentTime + delay + i * step;
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = type;
    o.frequency.setValueAtTime(Array.isArray(f) ? f[0] : f, t0);
    if (Array.isArray(f)) o.frequency.exponentialRampToValueAtTime(f[1], t0 + len * 0.8);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
    o.connect(g).connect(audio.destination);
    o.start(t0); o.stop(t0 + len + 0.02);
  });
}
function feedback(kind = 'drop') {
  const s = state.kv.settings || {};
  if (s.sound && !quiet(s)) {
    try {
      const clink = at => tone([2637, 3951], 0, 0.14, 'sine', { delay: at, gain: 0.06 });
      if (kind === 'all') { tone([523, 659, 784, 1047, 1319], 0.08, 0.22); clink(0.45); }
      else if (kind === 'goal') { tone([659, 784, 1047], 0.09, 0.2); clink(FLY_MS / 1000); }
      else tone([[740, 1110]], 0, 0.09, 'sine', { gain: 0.12 });
    } catch { /* no sound available: stay quiet */ }
  }
  if (s.buzz) {
    // Light: a tick for a gem, a short double tap for a goal.
    try { if (typeof navigator.vibrate === 'function') navigator.vibrate(kind === 'drop' ? 12 : kind === 'goal' ? [15, 40, 15] : [20, 40, 20, 40, 30]); } catch { /* not allowed: stay quiet */ }
  }
}
const canBuzz = () => typeof navigator.vibrate === 'function';

// ---------- settings, export and restore ----------
/**
 * m4.30 (Audits iPhone data-safety D1-D3). Only iPhone and iPad Safari define navigator.standalone:
 * true when opened from the Home Screen icon, false in a Safari tab. Other browsers leave it out,
 * so nothing here changes for them. Read each time (not at load) so a check can set it.
 */
const onIos = () => 'standalone' in navigator;
const inSafariTab = () => !CLASSIC && navigator.standalone === false;
const canShareFiles = () => { try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['{}'], 'x.json', { type: 'application/json' })] })); } catch { return false; } };
// D3: on iPhone the share sheet is the main way to back up (Save to Files), and the download is the fallback.
const shareFirst = () => onIos() && canShareFiles();
function setBackupButtons() {
  const share = $('share-backup'), dl = $('export');
  share.hidden = !canShareFiles();
  const first = shareFirst();
  share.className = first ? 'btn' : 'btn btn-light';
  dl.className = first ? 'btn btn-light' : 'btn';
  dl.textContent = first ? 'Download instead' : 'Save a backup file';
  if (first) share.after(dl); else dl.after(share);
}

function openSettings() {
  const s = state.kv.settings || {};
  $('set-sound').checked = !!s.sound;
  $('set-buzz').checked = !!s.buzz;
  $('buzz-note').hidden = canBuzz();
  quietNote(s);
  $('set-theme').value = s.theme === 'light' || s.theme === 'dark' ? s.theme : 'auto';
  $('set-look').value = lookOf(s);
  $('set-rest').checked = !!(s.rest && s.rest.on);
  $('set-rest-sec').value = String((s.rest && s.rest.seconds) || 60);
  $('fun-toggles').replaceChildren(...Object.entries(FUN_FEATURES).map(([key, label]) => {
    const box = h('input', { type: 'checkbox', id: 'fun-' + key, checked: funOn(s, key) });
    box.addEventListener('change', () => saveFun(key, box.checked));
    return h('label', { class: 'check' }, box, ' ' + label);
  }));
  $('export-msg').textContent = backupStatus();
  $('import-result').replaceChildren();
  $('import-file').value = '';
  ui.pendingImport = null;
  setBackupButtons();
  renderPutBack();
  renderZoneSetting();
  renderBreak();
  $('zone-msg').textContent = '';
  $('settings-zone').textContent = `Weeks start Monday. ${APP_VERSION}.`;
  $('settings').showModal();
  // John, 2026-12-04: opening Settings must not open the calendar. A dialog focuses its first field,
  // here the "Back on" date, and an iPhone pops the date picker for a focused date field. The title
  // takes the focus instead (also marked autofocus in the page), and Settings opens at its top.
  $('settings-title').focus({ preventScroll: true });
  $('settings').scrollTop = 0;
}

/**
 * Deep demo fix 6: Settings › Taking a break pauses every habit at once, with an optional return
 * date, and resumes them all with one tap (or by itself on the return date). The break is kept in the
 * board's settings (and backups): {since, until|null, rows: the habits it paused}. Habits already
 * paused before the break stay paused when it ends.
 */
const breakOf = () => { const b = settingsOf().takingBreak; return b && typeof b === 'object' && Array.isArray(b.rows) ? b : null; };
function renderBreak() {
  const box = $('break-box');
  if (CLASSIC) { box.hidden = true; box.replaceChildren(); return; }
  box.hidden = false;
  const b = breakOf();
  const habits = state.rows.filter(r => !r.archived && !r.todo);
  if (b) {
    box.replaceChildren(h('h3', { text: 'Taking a break' }),
      h('p', { id: 'break-now', text: `On a break since ${dateLabel(b.since, state.zone)}` + (b.until ? `, back ${dateLabel(b.until, state.zone)}.` : '.') + ' Your habits, goals and history are kept.' }),
      h('div', { class: 'row-actions' }, h('button', { class: 'btn', type: 'button', id: 'break-end', text: 'I’m back: resume all habits', onclick: () => endBreak(false) })));
    return;
  }
  const until = h('input', { type: 'date', id: 'break-until', min: addDays(todayKey(), 1), value: ui.breakUntil || '' });
  until.addEventListener('input', () => { ui.breakUntil = until.value; });
  until.addEventListener('change', () => { ui.breakUntil = until.value; });
  box.replaceChildren(h('h3', { text: 'Taking a break' }),
    h('p', { class: 'muted small', text: 'Ill, away or just need a rest? Pause every habit at once. Nothing is lost, and missed days don’t count against you.' }),
    h('label', { for: 'break-until', text: 'Back on (optional)' }), until,
    h('p', { class: 'muted small', id: 'break-msg', role: 'status' }),
    h('div', { class: 'row-actions' }, h('button', { class: 'btn btn-light', type: 'button', id: 'break-start', disabled: !habits.some(r => !r.paused), text: 'Pause all habits', onclick: () => startBreak(until.value) })));
}
async function startBreak(until) {
  const today = todayKey();
  if (until && (!isDateKey(until) || until <= today)) { $('break-msg').textContent = 'Pick a date after today, or leave it empty.'; return; }
  const rows = state.rows.filter(r => !r.archived && !r.todo && !r.paused).map(r => r.id);
  const ok = await guarded(null, async () => {
    for (const id of rows) await store.setPaused(id, true);
    await store.setKv('settings', { ...(state.kv.settings || {}), takingBreak: { since: today, until: until || null, rows } });
    return true;
  });
  if (!ok) return;
  ui.breakUntil = '';
  ui.notice = `Enjoy your break. ${rows.length} ${rows.length === 1 ? 'habit is' : 'habits are'} paused` + (until ? ` until ${dateLabel(until, state.zone)}.` : '. Resume them all from Settings when you’re back.');
  announce(ui.notice);
  await reload();
  if ($('settings').open) renderBreak();
}
async function endBreak(byDate) {
  const b = breakOf();
  if (!b) return;
  const back = b.rows.filter(id => { const r = rowById(id); return r && r.paused && !r.archived; });
  const ok = await guarded(null, async () => {
    for (const id of back) await store.setPaused(id, false);
    const s = { ...(state.kv.settings || {}) }; delete s.takingBreak;
    await store.setKv('settings', s);
    return true;
  });
  if (!ok) return;
  ui.notice = `Welcome back! ${back.length} ${back.length === 1 ? 'habit is' : 'habits are'} on again` + (byDate ? ', as planned.' : '.') + ' Start with one small thing.';
  announce(ui.notice);
  await reload();
  if ($('settings').open) renderBreak();
}
/** On the return date the break ends by itself, once (called after each load). */
let breakEnding = false;
async function breakDue() {
  const b = !CLASSIC && breakOf();
  if (!b || !b.until || b.until > todayKey() || breakEnding) return;
  breakEnding = true;
  try { await endBreak(true); } finally { breakEnding = false; }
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

const copyWhy = { 'before-restore': 'before a restore', 'before-put-back': 'before a put-back',
  'before-clear-habits': 'before Clear habits', 'before-clear-tasks': 'before Clear tasks', 'before-clear-all': 'before Clear everything' };
// m4.23: the current look says "habits and tasks", never "rows" (the earlier wording keeps its words for its tests).
const describeBoard = s => `${s.rows} ${CLASSIC ? (s.rows === 1 ? 'row' : 'rows') : (s.rows === 1 ? 'habit or task' : 'habits and tasks')}, ${s.logs} ${s.logs === 1 ? 'log' : 'logs'}${s.lastLog ? `, last log ${instantLabel(Date.parse(s.lastLog), state.zone)}` : ''}`;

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
  quietNote(settings);
  if (settings.sound || settings.buzz) feedback();
}

/** The Quiet celebrations switch, and a line saying why it is on or what it keeps quiet. */
function quietNote(s) {
  const on = quiet(s), auto = typeof s.quiet !== 'boolean';
  $('set-quiet').checked = on;
  // m4.18: the holiday suggestions switch (on by itself only in a US time zone).
  $('set-holidays-box').hidden = CLASSIC;
  $('set-holidays').checked = holidaysOn(s, state.zone);
  const why = [on && auto ? 'On because this phone asks for less motion.' : '', on && s.sound ? 'Sounds stay off while this is on.' : ''].filter(Boolean).join(' ');
  $('quiet-note').textContent = why;
  $('quiet-note').hidden = !why;
}

async function saveQuiet() {
  const settings = { ...(state.kv.settings || {}), quiet: $('set-quiet').checked };
  if ((await guarded(null, () => store.setKv('settings', settings).then(() => true))) === undefined) { quietNote(state.kv.settings || {}); return; }
  await reload();
  quietNote(settings);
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

/**
 * m4.31 (Recheck 3): the Backup line in Settings. A save or share the app knows finished shows at once as
 * "Last backup". An iPhone download the page can't confirm shows, for this visit only, as "Backup file made
 * at …" (no saved data), never as "No backup saved".
 */
function backupStatus() {
  const last = state.kv.lastExport ? Date.parse(state.kv.lastExport) : NaN;
  const made = !CLASSIC && ui.backupMadeAt && !(last >= ui.backupMadeAt) ? `Backup file made at ${instantLabel(ui.backupMadeAt, state.zone)}. If you saved it, it’s in Files.` : '';
  if (!Number.isNaN(last)) return `Last backup: ${instantLabel(last, state.zone)}.` + (made ? ' ' + made : '');
  return made || 'No backup saved from this board yet.';
}
/** m4.31 (Recheck 3): notes a finished backup and keeps the copy in memory in step, so Settings shows it at once. */
async function noteBackup() {
  const at = new Date(now()).toISOString();
  await store.setKv('lastExport', at);
  state.kv.lastExport = at;
}

async function exportBackup() {
  await reload();
  const b = backupBlob();
  const url = URL.createObjectURL(b.blob);
  const a = h('a', { href: url, download: b.name, hidden: true });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
  // m4.30 (D3): an iPhone can't tell the page whether a download was saved or cancelled, so there
  // "Last backup" is noted only after Share backup… finishes. Elsewhere the file goes straight to
  // Downloads, so it is noted as before. Same lastExport key, same value. An iPhone that can't share files
  // (older iOS) has only the download, so there it is noted as before too (Reviewer m4.30 note).
  if (shareFirst()) {
    ui.backupMadeAt = now();
    $('export-msg').textContent = hw`Backup ready: ${b.name} (${b.rows} rows, ${b.logs} logs). If you saved it, it’s in Files. To have it noted here as your last backup, use Share backup… and choose Save to Files.`;
    return b;
  }
  $('export-msg').textContent = hw`Backup ready: ${b.name} (${b.rows} rows, ${b.logs} logs). On iPhone, choose where to save it, such as Files.`;
  await noteBackup();
  return b;
}

// ---------- start over (John, 2026-12-03) ----------
// Settings › Start over clears the habits, the tasks or everything. A sheet says exactly what
// goes, offers a backup first, and asks twice. The board is kept first as a saved board, so
// "Put back this board" brings it all back.
const CLEAR_WORDS = {
  habits: { title: 'Clear habits?', go: 'Clear habits', done: 'Habits cleared.' },
  tasks: { title: 'Clear tasks?', go: 'Clear tasks', done: 'Tasks cleared.' },
  all: { title: 'Clear everything?', go: 'Clear everything', done: 'Board cleared.' },
};
const nOf = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/** What a clear would remove, counted from the board as it is now. */
function clearCounts(scope) {
  const undone = undoneIds(state.events);
  const habits = state.rows.filter(r => !r.todo), tasks = state.rows.filter(r => r.todo);
  const ids = new Set((scope === 'all' ? state.rows : scope === 'tasks' ? tasks : habits).map(r => r.id));
  // Review m4.9 N3: extras past a goal are logs too, and go with their row.
  const live = state.events.filter(e => (e.type === 'log' || e.type === 'extra') && !undone.has(e.id));
  return {
    habits: scope === 'tasks' ? 0 : habits.length,
    tasks: scope === 'habits' ? 0 : tasks.length,
    logs: live.filter(e => ids.has(e.rowId)).length,
    routines: scope === 'tasks' ? 0 : (state.kv.routines || []).length,
    keptHabits: scope === 'tasks' ? habits.length : 0,
    keptTasks: scope === 'habits' ? tasks.length : 0,
    taskLogs: live.filter(e => tasks.some(r => r.id === e.rowId)).length,
  };
}

async function openClear(scope) {
  await reload();
  ui.clearScope = scope;
  try { ui.safety = await store.loadSafety(); } catch { /* the note below is left out */ }
  const c = clearCounts(scope), w = CLEAR_WORDS[scope];
  const goes = [c.habits && nOf(c.habits, 'habit'), c.tasks && nOf(c.tasks, 'task'), c.logs && nOf(c.logs, 'log'), c.routines && nOf(c.routines, 'routine')].filter(Boolean);
  const empty = !c.habits && !c.tasks;
  const p = (text, attrs = {}) => h('p', { class: 'small', ...attrs, text });
  const body = [];
  if (empty) body.push(p(scope === 'all' ? 'Your board is already empty. There is nothing to clear.' : `There are no ${scope} to clear.`, { 'data-clear-empty': 'true' }));
  else {
    body.push(h('p', { 'data-clear-goes': 'true', text: `This removes ${goes.join(', ')}.` }));
    const lines = [];
    if (scope !== 'tasks') lines.push(scope === 'all' ? 'All rewards start again: the jar, badges, pictures and weeks on track.' : 'The rewards your habits earned go with them: their gems in the jar, badges, pictures and weeks on track.');
    if (scope === 'tasks') lines.push('To-dos, Coming up, the Done list and repeats all go. Gems earned by finished tasks leave the jar.');
    if (c.keptTasks) lines.push(`Your ${nOf(c.keptTasks, 'task')} stay, with the gems they earned.`);
    if (c.keptHabits) lines.push(`Your ${nOf(c.keptHabits, 'habit')}, their logs and rewards stay.`);
    if (scope === 'all' || (scope === 'habits' && !c.keptTasks) || (scope === 'tasks' && !c.keptHabits)) lines.push('Afterwards the app starts again at the first screen.');
    lines.push('Your settings stay: look, sound, quiet celebrations and time zone.');
    body.push(h('ul', { class: 'clear-list small' }, lines.map(t => h('li', { text: t }))));
    const full = (ui.safety || []).length >= SAFETY_COPIES;
    body.push(p('Before clearing, this board is kept as a saved board. You can undo this from Settings › Saved boards.'
      + (full ? ` Your oldest saved board (${instantLabel(Date.parse(ui.safety[SAFETY_COPIES - 1].savedAt), state.zone)}) will be dropped to make room.` : ''), { 'data-clear-undo': 'true' }));
  }
  $('clear-title').textContent = w.title;
  $('clear-body').replaceChildren(...body);
  $('clear-note').textContent = '';
  $('clear-error').textContent = '';
  const go = $('clear-go');
  go.hidden = empty; go.disabled = false;
  delete go.dataset.armed;
  go.textContent = w.go;
  $('clear-backup').hidden = empty;
  $('clear').showModal();
}

async function clearBackup() {
  try {
    const b = await exportBackup();
    $('clear-note').textContent = `Backup ready: ${b.name}. On iPhone, choose where to save it, such as Files. Then clear when you’re ready.`;
  } catch { $('clear-note').textContent = 'The backup didn’t work. Nothing was cleared.'; }
}

async function doClear() {
  const scope = ui.clearScope;
  const go = $('clear-go');
  if (!CLEAR_WORDS[scope]) return;
  // Asked twice: the first tap only arms the button.
  if (go.dataset.armed !== 'true') {
    go.dataset.armed = 'true';
    go.textContent = 'Tap again to clear';
    $('clear-note').textContent = 'Tap the red button once more to clear. Cancel keeps everything.';
    return;
  }
  go.disabled = true;
  // This device's remembered alerts travel in the saved board, so Put back brings them back too.
  const alerts = alertMap();
  let res;
  try { res = await store.clearBoard(scope, { extra: Object.keys(alerts).length ? { alerts } : {} }); }
  catch {
    $('clear-error').textContent = 'Nothing was cleared. Try again.';
    go.disabled = false;
    await reload().catch(() => {});
    return;
  }
  if (scope !== 'habits') { try { localStorage.removeItem(ALERT_KEY); } catch { /* nothing remembered */ } }
  $('clear').close();
  $('settings').close();
  ui.moreFor = null; ui.exactFor = null; ui.rowMsg = {}; ui.undoHidden = null; ui.pic = null;
  ui.view = 'focus'; ui.pane = scope === 'habits' ? 'tasks' : 'habits';
  saveTab();
  await reload();
  if (!state.rows.length && !state.kv.setupDone) showOwnRow(false);
  ui.notice = res.copy ? `${CLEAR_WORDS[scope].done} You can undo this from Settings › Saved boards.` : 'There was nothing to clear.';
  render();
}

/** Shares the backup file; true only when the share sheet finished (a cancel records nothing). */
async function shareBackup() {
  await reload();
  const b = backupBlob();
  try {
    await navigator.share({ files: [new File([b.blob], b.name, { type: 'application/json' })], title: gw('Bead Board backup') });
    $('export-msg').textContent = `Backup shared: ${b.name}.`;
    await noteBackup();
    return true;
  } catch (e) {
    if (e && e.name !== 'AbortError') $('export-msg').textContent = `Sharing didn’t work here. Use “${$('export').textContent}” instead.`;
    return false;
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
  // Read the saved boards here, so the "oldest will be dropped" line never depends on a
  // load that was still running when the file was chosen (review J3).
  try { ui.safety = await store.loadSafety(); } catch { /* keep what Settings already showed */ }
  const curLogs = state.events.filter(e => e.type === 'log').length;
  const s = res.summary;
  const zoneNote = s.zone !== state.zone ? ` Its days follow ${s.zone}.` : '';
  box.append(h('div', { class: 'import-box', 'data-import': 'valid' },
    h('p', { text: hw`Backup from ${s.exportedAt ? instantLabel(Date.parse(s.exportedAt), state.zone) : 'an unknown date'}: ${s.rows} rows (${s.archived} archived) and ${s.logs} logs${newItemCounts(res.data.kv) ? `, plus ${newItemCounts(res.data.kv)}` : ''}.${zoneNote}` }),
    h('p', { class: 'small', text: hw`Restoring replaces this board (${state.rows.length} rows, ${curLogs} logs). This board is kept first as a safety copy, so you can put it back afterwards.` + ((ui.safety || []).length >= SAFETY_COPIES ? ` Your oldest saved board (${instantLabel(Date.parse(ui.safety[SAFETY_COPIES - 1].savedAt), state.zone)}) will be dropped to make room.` : '') }),
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn', type: 'button', id: 'import-confirm', text: 'Replace with this backup', onclick: confirmImport }),
      h('button', { class: 'btn btn-light', type: 'button', id: 'import-cancel', text: 'Cancel', onclick: () => { ui.pendingImport = null; box.replaceChildren(); $('import-file').value = ''; } }))));
}

async function confirmImport() {
  const res = ui.pendingImport;
  if (!res) return;
  ui.pendingImport = null;
  let counts;
  // This device has already made its one-time move to the new look: a restored backup keeps the
  // look saved in it, and is not switched (or announced) a second time.
  const mine = settingsOf();
  if (mine[LOOK_SWITCH]) res.data.kv.settings = { ...(res.data.kv.settings || {}), [LOOK_SWITCH]: mine[LOOK_SWITCH] };
  if (mine[TIDE_SWITCH]) res.data.kv.settings = { ...(res.data.kv.settings || {}), [TIDE_SWITCH]: mine[TIDE_SWITCH] };
  try { counts = await store.restoreData(res.data); }
  catch {
    $('import-result').replaceChildren(h('p', { class: 'error', 'data-import': 'failed', text: 'Restore didn’t finish, so nothing was changed. Try again.' }));
    await reload().catch(() => {});
    return;
  }
  $('import-file').value = '';
  ui.moreFor = null; ui.exactFor = null; ui.rowMsg = {};
  await reload();
  $('import-result').replaceChildren(h('p', { class: 'note', 'data-import': 'done', text: hw`Restored ${counts.rows} rows and ${res.summary.logs} logs.` }));
  await renderPutBack();
  ui.notice = hw`Board restored from backup: ${counts.rows} rows and ${res.summary.logs} logs.`;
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
  try { counts = await store.putBack(copy.id, { keepSettings: [LOOK_SWITCH, TIDE_SWITCH] }); }
  catch { $('import-result').replaceChildren(h('p', { class: 'error', text: 'Nothing was changed. Try again.' })); await reload().catch(() => {}); return; }
  // A board saved by Start over brings back this device's remembered alerts with it.
  const saved = copy.data && copy.data.alerts;
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
    try { localStorage.setItem(ALERT_KEY, JSON.stringify({ ...alertMap(), ...saved })); } catch { /* the alerts start at their default */ }
  }
  ui.moreFor = null; ui.exactFor = null; ui.rowMsg = {};
  await reload();
  $('import-result').replaceChildren(h('p', { class: 'note', 'data-import': 'put-back', text: hw`Put back the board from ${instantLabel(Date.parse(copy.savedAt), state.zone)} (${counts.rows} rows). Your previous board is saved above.` }));
  await renderPutBack();
  ui.notice = 'The saved board is back. Your previous board was kept as a safety copy.';
  render();
}

// Whether a checklist row shows its named beads. Remembered per row in the same saved map
// as the collapsed categories ("items:<row id>": true = compact). Not set yet: lists of up
// to four items start open, longer ones start compact.
const SHORT_LIST = 4;
function itemsShown(row, count) {
  const v = (state.kv.collapsed || {})['items:' + row.id];
  return v === undefined ? count <= SHORT_LIST : !v;
}
async function toggleItems(row, open) {
  if ((await guarded(row.id, () => store.setCollapsed('items:' + row.id, !open).then(() => true))) === undefined) return;
  await reload();
}

async function toggleCategory(category) {
  // Only this one key changes, inside the store, so another tab's choices are kept.
  const next = !(state.kv.collapsed || {})[category];
  if ((await guarded(null, () => store.setCollapsed(category, next).then(() => true))) === undefined) return;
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
  const text = archived ? `${row.name} archived. Its history is kept.` : `${row.name} restored.`;
  if (row.todo && !CLASSIC) {
    // Deep demo fix 10: Remove has an Undo, like Done and Tomorrow, and says where it went in task words.
    ui.todoMore = null; ui.remindFor = null; ui.remindDraft = null; ui.calOffer = null; ui.renameFor = null; ui.rowMsg[row.id] = null;
    // B5 (m4.12): a task Calendar still has says so.
    const calNote = row.cal ? (row.repeat && row.cal.repeat ? ' Calendar still repeats it: delete the event there.' : ' Calendar still has it: delete it there.') : '';
    if (archived) { ui.notice = ''; setTaskUndo({ rowId: row.id, kind: 'remove', text: `${row.name} removed. It’s under Removed tasks at the bottom of Tasks.` + calNote, pill: `removed ${row.name}` }); announce(ui.moved.text + ' Undo is at the bottom of the screen.'); }
    else { if (ui.moved && ui.moved.rowId === row.id) ui.moved = null; ui.notice = `${row.name} is back on your to-dos.`; announce(ui.notice); }
    await reload();
    return;
  }
  if (row.todo) ui.notice = archived ? hw`${row.name} removed. You can restore it from “Archived rows” on the Board.` : `${row.name} is back on your to-dos.`;
  announce(row.todo ? ui.notice : text);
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
  const amountLabel = h('label', { for: id('perBead'), text: gw('Amount per bead') });
  const amountWrap = h('div', {}, amountLabel, perBead);
  const unitWrap = h('div', {}, h('label', { for: id('unit'), text: 'Unit' }), unit);
  const preview = h('p', { class: 'preview', 'data-preview': '' });
  // Kind: a count (taps add up), or a checklist (each bead has its own name).
  const startsAsList = isChecklist(rule);
  const kind = h('select', { id: id('kind'), name: 'kind' },
    h('option', { value: 'count', text: 'Count (taps add up)', selected: !startsAsList }),
    h('option', { value: 'checklist', text: gw('Checklist (each bead has a name)'), selected: startsAsList }));
  // The items being edited. Each keeps its ID, so renaming or reordering one never changes
  // what an earlier log meant. A new line gets a new ID.
  const draft = startsAsList ? rule.items.map(i => ({ id: i.id, name: i.name })) : [];
  const freshId = () => { let x; do { x = 'i' + Math.random().toString(36).slice(2, 8); } while (draft.some(d => d.id === x)); return x; };
  if (!draft.length) for (let i = 0; i < 3; i++) draft.push({ id: freshId(), name: '' });
  const itemList = h('div', { class: 'item-edit-list', 'data-item-list': '' });
  const addItem = h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'item-add', text: 'Add item' });
  const itemsWrap = h('div', { 'data-items-editor': '' },
    h('p', { class: 'field-label', id: id('items-label'), text: gw`Items (up to ${MAX_BEADS}, one bead each)` }), itemList, addItem,
    h('p', { class: 'muted small', text: 'Tip: paste a list with one item per line into any box.' }));
  const countingWrap = h('div', {}, h('label', { for: id('counting'), text: 'Counts' }), counting);
  const countRow = h('div', { class: 'field-row' }, h('div', {}, beadsLabel, beads), amountWrap, unitWrap);
  let update = () => {};
  const drawItems = focusAt => {
    itemList.replaceChildren(...draft.map((d, i) => {
      const input = h('input', { type: 'text', name: 'item', 'data-id': d.id, maxlength: String(MAX_ITEM_NAME), value: d.name, autocomplete: 'off', 'aria-label': `Item ${i + 1}`, enterkeyhint: 'next' });
      input.addEventListener('input', () => { d.name = input.value; update(); });
      input.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();            // Enter moves to a new line; it never saves the form
        if (draft.length < MAX_BEADS) { draft.splice(i + 1, 0, { id: freshId(), name: '' }); drawItems(i + 1); update(); }
      });
      input.addEventListener('paste', e => {
        const text = (e.clipboardData || window.clipboardData).getData('text') || '';
        const lines = text.split(/\r?\n/).map(s => s.trim().slice(0, MAX_ITEM_NAME)).filter(Boolean);
        if (lines.length < 2) return;
        e.preventDefault();
        d.name = lines[0];
        const room = MAX_BEADS - draft.length;
        draft.splice(i + 1, 0, ...lines.slice(1, 1 + Math.max(0, room)).map(n => ({ id: freshId(), name: n })));
        drawItems(); update();
      });
      const mv = dir => () => { const j = i + dir; if (j < 0 || j >= draft.length) return; [draft[i], draft[j]] = [draft[j], draft[i]]; drawItems(); update(); };
      return h('div', { class: 'item-edit', 'data-item-row': d.id }, input,
        h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'item-up', 'aria-label': `Move item ${i + 1} up`, text: '↑', disabled: i === 0, onclick: mv(-1) }),
        h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'item-down', 'aria-label': `Move item ${i + 1} down`, text: '↓', disabled: i === draft.length - 1, onclick: mv(1) }),
        h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'item-remove', 'aria-label': `Remove item ${i + 1}`, text: '✕', disabled: draft.length === 1,
          onclick: () => { draft.splice(i, 1); drawItems(); update(); } }));
    }));
    addItem.disabled = draft.length >= MAX_BEADS;
    if (focusAt !== undefined) itemList.querySelectorAll('input')[focusAt]?.focus();
  };
  addItem.addEventListener('click', () => { if (draft.length < MAX_BEADS) { draft.push({ id: freshId(), name: '' }); drawItems(draft.length - 1); update(); } });
  drawItems();
  const wrap = h('div', {},
    h('label', { for: id('name'), text: 'Name' }), name,
    h('label', { for: id('kind'), text: 'Kind' }), kind,
    h('div', { class: 'field-row' },
      h('div', {}, h('label', { for: id('category'), text: 'Category' }), category), subWrap),
    h('div', { class: 'field-row' },
      h('div', {}, h('label', { for: id('period'), text: 'Repeats' }), period), countingWrap),
    countRow, itemsWrap,
    CLASSIC ? null : timeAndGroup(values, id),
    preview);
  if (rule.counting === 'distinct-day') { perBead.value = '1'; unit.value = 'times'; }
  if (startsAsList) { beads.value = '10'; perBead.value = '5'; unit.value = 'reps'; }   // sensible numbers if switched to a count
  update = () => {
    subWrap.hidden = category.value !== 'Workouts';
    const list = kind.value === 'checklist';
    const distinct = !list && counting.value === 'distinct-day';
    countingWrap.hidden = list;
    countRow.hidden = list;
    itemsWrap.hidden = !list;
    amountWrap.hidden = distinct;
    unitWrap.hidden = distinct;
    // Workout rows use workout words: each bead is a set.
    const workout = !list && !distinct && category.value === 'Workouts';
    beadsLabel.textContent = distinct ? gw`Days (1–${MAX_BEADS}, one bead each)` : workout ? `Sets (1–${MAX_BEADS})` : gw`Beads (1–${MAX_BEADS})`;
    amountLabel.textContent = workout ? (unit.value === 'minutes' ? 'Minutes per set' : unit.value === 'times' ? 'Amount per set' : 'Reps per set') : gw('Amount per bead');
    const r = readRule(wrap);
    const problems = validateRule(r);
    preview.textContent = problems.length ? problems.join(' ') : explainRule(r);
    preview.classList.toggle('error', problems.length > 0);
  };
  if (!CLASSIC) {
    // Codex demo 3 (m4.11): the numbers follow the kind. Choosing Workouts from a plain once-a-day goal
    // offers sets and reps; leaving Workouts with reps goes back to once; a daily "separate days" goal is one day.
    let wasCategory = category.value;
    category.addEventListener('change', () => {
      const now = category.value;
      if (now === 'Workouts' && wasCategory !== 'Workouts' && unit.value === 'times' && perBead.value === '1') { beads.value = '3'; perBead.value = '10'; unit.value = 'reps'; }
      else if (now !== 'Workouts' && wasCategory === 'Workouts' && (unit.value === 'reps')) { beads.value = '1'; perBead.value = '1'; unit.value = 'times'; }
      wasCategory = now;
    });
    const oneDay = () => { if (counting.value === 'distinct-day' && period.value === 'day' && Number(beads.value) > 1) beads.value = '1'; };
    period.addEventListener('change', oneDay); counting.addEventListener('change', oneDay);
  }
  for (const el of [kind, category, period, counting, beads, perBead, unit]) { el.addEventListener('input', update); el.addEventListener('change', update); }
  update();
  return wrap;
}

function readRule(root) {
  const v = n => root.querySelector(`[name=${n}]`).value;
  if (v('kind') === 'checklist') {
    // Empty lines are left out; each kept line keeps its own ID.
    const items = [...root.querySelectorAll('[data-item-list] input[name=item]')].map(el => ({ id: el.dataset.id, name: el.value.trim() })).filter(i => i.name);
    return checklistRule(items, v('period'));
  }
  const counting = v('counting');
  return counting === 'distinct-day'
    ? { beads: Number(v('beads')), perBead: 1, unit: 'days', period: v('period'), counting }
    : { beads: Number(v('beads')), perBead: Number(v('perBead')), unit: v('unit'), period: v('period'), counting };
}

function readForm(root) {
  const v = n => root.querySelector(`[name=${n}]`).value;
  const category = v('category');
  const out = { name: v('name').trim(), category, subgroup: category === 'Workouts' ? v('subgroup') : null, rule: readRule(root) };
  // R2e fields: '' means any time / no own group. Absent fields (the older form) keep the row's own.
  if (root.querySelector('[name=when]')) out.when = v('when') || '';
  if (root.querySelector('[name=group]')) out.group = v('group');
  return out;
}

/** Review m4.6 N2: an own group can't take the name of a built-in group (it would quietly become that group). */
function groupClash(data) {
  const g = (data.group || '').trim().replace(/\s+/g, ' ');
  const cat = g && CATEGORIES.find(c => c.toLowerCase() === g.toLowerCase());
  return cat ? [`“${cat}” is already a group. Pick another name, or leave Own group empty and choose ${cat} as the category.`] : [];
}

/** The user's own group names now on the board, in board order (for the Group suggestions). */
function ownGroups() {
  const seen = new Map();
  for (const r of boardOrder(state.rows)) { const g = customGroup(r); if (g && !seen.has(g.toLowerCase())) seen.set(g.toLowerCase(), g); }
  return [...seen.values()];
}

/** R2e: time of day and an optional group of the user's own, below the goal. */
function timeAndGroup(values, id) {
  const when = h('select', { id: id('when'), name: 'when' },
    h('option', { value: '', text: 'Any time', selected: !values.when }),
    ...Object.entries(TIMES_OF_DAY).map(([k, t]) => h('option', { value: k, text: t, selected: values.when === k })));
  const listId = id('groups');
  const group = h('input', { id: id('group'), name: 'group', type: 'text', maxlength: String(MAX_GROUP), value: values.group || '', autocomplete: 'off',
    placeholder: 'e.g. Skincare', list: listId, enterkeyhint: 'done' });
  return h('div', { class: 'field-row', 'data-time-group': '' },
    h('div', {}, h('label', { for: id('when'), text: 'Time of day' }), when),
    h('div', {}, h('label', { for: id('group'), text: 'Own group (optional)' }), group,
      h('datalist', { id: listId }, ownGroups().map(g => h('option', { value: g })))));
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
    // Codex demo 3 (m4.11): a habit of one's own starts as once a day (name and time of day); reps and sets only for a workout.
    values = starter || (CLASSIC ? { name: '', category: 'Workouts', subgroup: 'Upper body', rule: { beads: 10, perBead: 5, unit: 'reps', period: 'day', counting: 'any' } }
      : { name: '', category: 'Habits', subgroup: null, rule: { beads: 1, perBead: 1, unit: 'times', period: 'day', counting: 'any' } });
  }
  $('editor-title').textContent = row ? `Edit ${row.name}` : hw('New row');
  $('editor-save').textContent = row ? 'Save' : hw('Add row');
  $('editor-error').textContent = '';
  $('editor-fields').replaceChildren(rowForm(values, 'ed'));
  $('editor').showModal();
}

const TASK_WORDS = /\b(pay|bills?|renew\w*|dentist|doctor|vet|appointments?|registration|tax(es)?)\b/i;
/** m4.14 (F): does a new habit read like a task? Monthly or quarterly with a goal of 1, or a bill-or-visit name. */
function taskLike(data) {
  const r = normalizeRule(data.rule);
  if (isChecklist(r)) return false;
  const rare = (r.period === 'month' || r.period === 'quarter') && goalOf(r) === 1;
  return rare || TASK_WORDS.test(data.name || '');
}
function showTaskGuard(data) {
  const r = normalizeRule(data.rule);
  const every = r.period === 'quarter' ? 3 : r.period === 'month' ? 1 : null;
  const box = $('editor-error');
  box.replaceChildren(h('span', { class: 'task-guard', id: 'task-guard' },
    every ? 'Once a month or less? This works better as a task. A task gets a date, shows up before it’s due and comes back on schedule. '
      : 'This sounds like a task: a task gets a date and shows up before it’s due. ',
    h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'guard-task', text: 'Make it a task', onclick: () => makeItATask(data, every) }), ' ',
    h('button', { class: 'link-btn', type: 'button', 'data-action': 'guard-keep', text: 'Keep as a habit', onclick: () => { editorTarget.guardSeen = true; box.textContent = ''; $('editor-form').requestSubmit(); } })));
}
/** Saves an ordinary task in place of the habit (keeps the name; repeats every 1 or 3 months) and asks for its next date. */
async function makeItATask(data, every) {
  const name = cleanTitle(data.name);
  const row = await guarded(null, async () => {
    const t = await store.addTodo(name);
    return every ? store.setTodo(t.id, { repeat: { every, unit: 'months' } }) : t;
  });
  if (!row) return;
  $('editor').close();
  ui.moreFor = null;
  ui.view = 'focus'; ui.pane = 'tasks'; saveTab();
  ui.remindFor = row.id; ui.remindDraft = null;
  ui.notice = `${row.name} is a task now${every ? `, every ${every === 1 ? 'month' : '3 months'}` : ''}. Pick its next date.`;
  announce(ui.notice);
  await reload();
  document.querySelector(`[data-todo="${row.id}"]`)?.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
}

async function saveEditor(e) {
  e.preventDefault();
  const data = readForm($('editor-fields'));
  const problems = [...validateRowMeta(rowMeta(data)), ...groupClash(data), ...validateRule(data.rule)];
  if (problems.length) { $('editor-error').textContent = problems.join(' '); return; }
  // m4.14 (F): a new habit that comes back once a month or less (or is named like a bill or a visit)
  // is offered as a task first. Never when editing, and never for goals of 2 or more a month.
  if (!CLASSIC && editorTarget.mode === 'add' && !editorTarget.guardSeen && taskLike(data)) { showTaskGuard(data); return; }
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
        const ok = confirm(hw('This one-time row already has logs. Changing its goal closes that attempt and starts again at 0. The earlier logs stay in its history with their original goal. Continue?'));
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

// ---------- build-up plan: a goal that rises toward a target, only when earned ----------
let planFor = null;
function openPlan(row) {
  planFor = row.id;
  const st = stateOf(row.id);
  const plan = row.plan || null;
  const latest = row.revisions.reduce((a, b) => (b.effectiveFrom >= a.effectiveFrom ? b : a));
  const goal = goalOf(normalizeRule(latest.rule));
  const unit = unitWord(st.rule.unit, 2);
  const per = st.rule.period === 'week' ? 'week' : 'day';
  const ps = plan ? planStatus(row, state.events, now(), state.zone) : null;
  $('plan-title').textContent = `Build-up plan: ${row.name}`;
  $('plan-about').textContent = `The goal starts where it is now (${goal} ${unit} a ${per}) and rises in small steps toward your target. It steps up only after you reach it on ${plan ? plan.need : PLAN_NEED} of the last ${plan ? plan.of : PLAN_OF} ${per}s. If not, it simply holds. It never goes down by itself. Go at your own pace.`;
  $('plan-error').textContent = '';
  const num = (id, value, label) => [h('label', { for: id, text: label }), h('input', { id, type: 'number', inputmode: 'numeric', min: '1', step: '1', value: String(value) })];
  const target = plan ? plan.target : Math.max(goal + defaultStep(goal), goal <= 25 ? 50 : goal <= 60 ? 100 : goal * 2);
  const pace = h('select', { id: 'plan-pace' }, Object.entries(PACES).filter(([k]) => per === 'day' || k === 'weekly').map(([k, p]) => h('option', { value: k, text: p.label, selected: k === (plan ? plan.pace : per === 'week' ? 'weekly' : 'alternate') })));
  const kids = [];
  if (ps) kids.push(h('p', { id: 'plan-now', 'data-state': ps.state, text: `Today’s goal ${ps.goal} · ${ps.line.charAt(0).toLowerCase()}${ps.line.slice(1)}` }));
  if (ps && ps.estimate) kids.push(h('p', { class: 'muted small', id: 'plan-estimate', text: ps.estimate }));
  if (ps && ps.state === 'reached') kids.push(h('p', { id: 'plan-reached', text: 'You reached this target. Set a higher one to keep building, or keep this level as it is.' }));
  kids.push(...num('plan-target', target, `Target (${unit} a ${per})`),
    h('label', { for: 'plan-pace', text: 'The goal may step up' }), pace,
    ...num('plan-step', plan ? plan.step : defaultStep(goal), `Each step adds (${unit})`));
  if (plan) {
    const act = (key, text, fn, off) => h('button', { class: 'btn btn-light', type: 'button', 'data-action': key, text, disabled: !!off, onclick: fn });
    kids.push(h('div', { class: 'row-actions plan-actions' },
      act('plan-pause', plan.paused ? 'Resume plan' : 'Pause plan', () => planChange(row, () => store.setPlan(row.id, { ...row.plan, paused: !plan.paused }), plan.paused ? 'Plan resumed.' : 'Plan paused. Your goal stays where it is.')),
      // Deep demo fix 5: Ease off and Step up move by the habit's own tap size, so the button can always finish the goal.
      act('plan-ease', 'Ease off (one step down)', () => { if (confirm(`Ease off?\n\n${row.name}: the goal goes down by ${tapStep(st, plan)}, to ${Math.max(1, goal - tapStep(st, plan))}. Your target stays ${plan.target}, and the plan carries on from there.`)) planNudge(row, 'down'); }, goal <= 1),
      // Offered when more than the goal was logged in this period.
      st.extra > 0 && !plan.reached ? act('plan-up', 'Step up now', () => planNudge(row, 'up')) : null,
      act('plan-remove', 'Remove plan', () => { if (confirm(`Remove the build-up plan from ${row.name}?\n\nThe goal stays at ${goal}. Nothing logged changes.`)) planChange(row, () => store.setPlan(row.id, null), 'Plan removed. The goal stays as it is.'); })));
  }
  $('plan-body').replaceChildren(...kids);
  $('plan-save').textContent = plan ? 'Save changes' : 'Start plan';
  if (!$('plan').open) $('plan').showModal();
}

async function planChange(row, fn, said) {
  try { await fn(); }
  catch (err) { $('plan-error').textContent = store.closed ? 'A newer version is ready. Reloading…' : err.code === 'invalid' ? err.message : 'Not saved. Try again.'; return; }
  $('plan').close();
  ui.moreFor = null;
  ui.rowMsg[row.id] = { text: said };
  announce(said);
  await reload();
}

async function savePlan() {
  const row = rowById(planFor);
  if (!row) { $('plan').close(); return; }
  const latest = row.revisions.reduce((a, b) => (b.effectiveFrom >= a.effectiveFrom ? b : a));
  const goal = goalOf(normalizeRule(latest.rule));
  const target = Number($('plan-target').value), step = Number($('plan-step').value), pace = $('plan-pace').value;
  const plan = row.plan ? { ...row.plan, target, step, pace, reached: false } : newPlan(goal, { target, pace, step });
  const problems = validatePlan({ ...plan, reached: false }, goal);
  if (problems.length) { $('plan-error').textContent = problems.join(' '); return; }
  await planChange(row, () => store.setPlan(row.id, plan), row.plan ? 'Plan saved.' : `Plan started: ${row.name} builds up to ${target}. The goal steps up only when you’ve earned it.`);
}

/**
 * Deep demo fix 5: after 5 or more quiet days, a build-up plan offers "Start back at a lighter goal?"
 * once, with one tap: down to the goal it had before the gap if it rose since, otherwise to about 70%
 * of today's goal (in whole taps). "Not now" is kept on this phone for that gap.
 */
const COMEBACK_QUIET_DAYS = 5;
const COMEBACK_KEY = DB_NAME + '-comeback';
const comebackSaid = () => { try { const m = JSON.parse(localStorage.getItem(COMEBACK_KEY) || '{}'); return m && typeof m === 'object' && !Array.isArray(m) ? m : {}; } catch { return {}; } };
function comebackGoal(st) {
  const row = st && st.row;
  if (CLASSIC || !row || !row.plan || row.paused || row.plan.paused || row.archived || row.todo || !st.started || st.total > 0 || st.pending) return null;
  const undone = undoneIds(state.events);
  const logs = state.events.filter(e => e.type === 'log' && e.rowId === row.id && !undone.has(e.id));
  if (!logs.length) return null;
  const last = logs.reduce((a, b) => ((b.atMs ?? 0) > (a.atMs ?? 0) ? b : a));
  const today = todayKey();
  if (daysBetween(last.boardDate, today) - 1 < COMEBACK_QUIET_DAYS) return null;
  if (comebackSaid()[row.id] === last.boardDate) return null;
  const goal = st.goal, tap = tapStep(st, row.plan);
  const rev = revisionAt(row, last.atMs ?? Date.parse(last.at));
  const before = rev ? goalOf(normalizeRule(rev.rule)) : goal;
  let to = before < goal ? before : Math.round((goal * 0.7) / tap) * tap;
  to = Math.max(tap, Math.min(to, goal - tap));
  if (!(to >= 1 && to < goal)) return null;
  return { to, before, last: last.boardDate, quiet: daysBetween(last.boardDate, today) - 1 };
}
function comebackOffer(st) {
  const c = comebackGoal(st);
  if (!c) return null;
  const row = st.row, unit = unitWord(st.rule.unit, c.to);
  const no = () => { try { localStorage.setItem(COMEBACK_KEY, JSON.stringify({ ...comebackSaid(), [row.id]: c.last })); } catch { /* the offer then shows again next time */ } render(); };
  return h('div', { class: 'comeback', 'data-comeback': String(c.to) },
    h('p', { class: 'small', text: `Start back at a lighter goal? ${c.to} ${unit} instead of ${st.goal}, and build up again from there.` }),
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn btn-light', type: 'button', 'data-action': 'comeback-yes', text: `Yes, ${c.to} ${unit}`, onclick: async () => {
        let res;
        try { res = await store.planNudge(row.id, 'to', { to: c.to }); } catch (err) { ui.rowMsg[row.id] = { text: err.code === 'invalid' ? err.message : 'Not saved. Try again.', error: true }; render(); return; }
        const said = `Welcome back. ${row.name}: the goal is ${res.to} ${unitWord(st.rule.unit, res.to)} ${res.startsNow ? 'from now' : 'from the next reset'}. Your target stays ${row.plan.target}.`;
        try { localStorage.setItem(COMEBACK_KEY, JSON.stringify({ ...comebackSaid(), [row.id]: c.last })); } catch { /* the lighter goal is saved anyway */ }
        ui.rowMsg[row.id] = { text: said }; announce(said); await reload();
      } }),
      h('button', { class: 'link-btn', type: 'button', 'data-action': 'comeback-no', text: 'Not now', onclick: no })));
}

/** The step Ease off and Step up use: the habit's own tap size (the current look), else the plan's step. */
const tapStep = (st, plan) => (!CLASSIC && st && st.rule && Number.isInteger(st.rule.perBead) && st.rule.perBead > 0 ? st.rule.perBead : plan.step);
async function planNudge(row, dir) {
  let res;
  try { res = await store.planNudge(row.id, dir, { step: tapStep(stateOf(row.id), row.plan) }); }
  catch (err) { $('plan-error').textContent = store.closed ? 'A newer version is ready. Reloading…' : err.code === 'invalid' ? err.message : 'Not saved. Try again.'; return; }
  const when = res.startsNow ? 'from now' : 'from the next reset';
  await planChange(row, async () => {}, dir === 'up' ? `Stepped up: the goal is ${res.to} ${when}.` : `Eased off: the goal is ${res.to} ${when}. That’s fine.`);
}

/** "+ Add" on the Tasks tab: a task, or a ready-made list of appointments or checkups. */
/** The six picture choices of the first screen, offered again wherever something is added. */
/** m4.24: a spot that can't load shows the blank spot, as before. */
function blankSpot(e) { const i = e.target; if (i.dataset.fell) return; i.dataset.fell = '1'; i.src = 'art/spot-blank.webp'; }
function choiceGrid(side = null) {
  // Build D (m4.13): the habit picker offers habit packs, the task picker task packs.
  const choices = side && !CLASSIC ? SIDE_CHOICES[side] : FIRST_CHOICES;
  return h('div', { class: 'choice-grid choice-small', id: 'picker-choices' }, choices.map(c => h('button', { class: 'choice', type: 'button', 'data-choice': c.key,
    onclick: () => { $('picker').close(); if (c.key === 'todos') { go('focus', 'tasks'); $('todo-title').focus(); } else chooseFirst(c); } },
    h('img', { src: `art/spot-${c.art}.webp`, alt: '', width: '112', height: '112', onerror: blankSpot }), h('strong', { text: c.key === 'todos' ? 'A to-do' : c.title }))));
}

function openTaskPicker() {
  $('picker-title').textContent = 'Add to Tasks';
  const pick = (key, title, sub, fn) => h('button', { class: 'pick', type: 'button', 'data-starter': key, onclick: () => { $('picker').close(); fn(); } }, h('span', { text: title }), h('small', { text: sub }));
  const task = pick('task', 'A task', 'Something to do once, with or without a date', () => { window.scrollTo(0, 0); $('todo-title').focus(); });
  if (!CLASSIC) {
    // Build D (m4.13): only task packs here; habit packs live under Habits.
    $('picker-list').replaceChildren(task,
      pick('task-packs', 'Task packs', 'Bills, appointments, home upkeep and appliances', () => openPacks({ side: 'task' })),
      pick('date', 'A date to look forward to', 'A birthday, an anniversary, a trip: it counts down', () => openDateForm()),
      h('h3', { text: 'Or start with a task pack' }), choiceGrid('task'));
    $('picker').showModal();
    return;
  }
  $('picker-list').replaceChildren(task,
    pick('appointments', 'Appointments', 'Haircut, oil change and other visits that come back', () => { openPacks(); choosePack(packByKey('appointments')); }),
    pick('checkups', 'Health checkups', 'Dentist, annual checkup and others', () => { openPacks(); choosePack(packByKey('checkups')); }),
    h('h3', { text: 'Or start something else' }), choiceGrid());
  $('picker').showModal();
}

function openPicker() {
  $('picker-title').textContent = CLASSIC ? hw('Add a row') : 'Add a habit';
  const used = new Set(state.rows.filter(r => !r.archived).map(r => r.name.toLowerCase()));
  // The newest goal of each row on the board (a change that waits for the next reset counts).
  const mine = new Map(state.rows.filter(r => !r.archived && r.revisions && r.revisions.length).map(r => [r.name.toLowerCase(), r.revisions[r.revisions.length - 1].rule]));
  const list = $('picker-list');
  const items = [h('button', { class: 'pick', type: 'button', 'data-starter': 'custom', onclick: () => { $('picker').close(); openEditor(null); } },
    h('span', { text: CLASSIC ? hw('Custom row') : 'A habit of my own' }), h('small', { text: 'Start from blank' })),
    h('button', { class: 'pick', type: 'button', 'data-starter': 'checklist', onclick: () => {
      $('picker').close();
      openEditor(null, { name: '', category: 'Habits', subgroup: null, rule: { beads: 0, perBead: 1, unit: 'times', period: 'day', counting: 'any', items: [] } });
    } }, h('span', { text: CLASSIC ? hw('Checklist row') : 'A checklist' }), h('small', { text: hw(gw('One row where each bead has a name, like ten stretches')) })),
    h('button', { class: 'pick', type: 'button', 'data-starter': 'packs', onclick: () => { $('picker').close(); openPacks(CLASSIC ? {} : { side: 'habit' }); } },
      h('span', { text: CLASSIC ? 'Starter packs' : 'Habit packs' }), h('small', { text: CLASSIC ? 'Ready-made sets: strength, skincare, home, appointments and more' : 'Ready-made sets: daily basics, sleep, moving, calm and more' }))];
  for (const cat of CATEGORIES) {
    items.push(h('h3', { text: cat }));
    // Build A (m4.13): a job that comes back monthly or less often is a task now (the air filter is in Home upkeep).
    for (const s of STARTERS.filter(s => s.category === cat && (CLASSIC || !['month', 'quarter'].includes(s.rule.period)))) {
      items.push(h('button', { class: 'pick', type: 'button', 'data-starter': s.key, onclick: () => { $('picker').close(); openEditor(null, s); } },
        // A starter already on the board shows the goal the user has now, not the starter's default.
        h('span', { text: s.name + (used.has(s.name.toLowerCase()) ? ' (on your board)' : '') }), h('small', { text: ruleSummary(mine.get(s.name.toLowerCase()) || s.rule) })));
    }
  }
  if (!CLASSIC) {
    items.splice(3, 0, h('button', { class: 'pick', type: 'button', 'data-starter': 'date', onclick: () => { $('picker').close(); openDateForm(); } },
      h('span', { text: 'A date to look forward to' }), h('small', { text: 'A birthday, an anniversary, a trip: it counts down' })));
    items.unshift(choiceGrid('habit'), h('h3', { text: 'Or add one habit' }));
  }
  list.replaceChildren(...items);
  $('picker').showModal();
}

function openHistory(row) {
  const undone = undoneIds(state.events);
  // Why each reversed log was reversed: an Undo, a removed last log, or a reset.
  const whyUndone = new Map(state.events.filter(e => e.type === 'undo').map(e => [e.target, e.why || 'undone']));
  const zone = state.zone;
  const t = now();
  const cur = revisionAt(row, t);
  const logs = state.events.filter(e => (e.type === 'log' || e.type === 'extra') && e.rowId === row.id).sort((a, b) => b.seq - a.seq);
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
      const live = pLogs.filter(e => e.type === 'log' && !undone.has(e.id)).reduce((s, e) => s + e.amount, 0);
      const liveExtra = pLogs.filter(e => e.type === 'extra' && !undone.has(e.id)).reduce((s, e) => s + e.amount, 0);
      const r = normalizeRule(rev.rule);
      items.push(h('p', { class: 'history-period', 'data-period': pk, text: `${periodTitle(pk, zone)}: ${liveExtra ? progressText(live, r, liveExtra) : progressText(live, r).split(' · ')[0]}` }));
      for (const e of pLogs) {
        const isUndone = undone.has(e.id);
        items.push(h('div', { class: 'history-item' + (isUndone ? ' undone' : ''), 'data-event': e.id },
          h('span', { class: 'amt', 'data-unnamed': e.item === undefined && isChecklist(rev.rule) ? 'true' : null,
            text: e.item !== undefined ? `✓ ${itemNameOf(e, row)}`
              : e.type === 'extra' ? `+${e.amount} ${unitWord(e.unit, e.amount)} extra`
                : isChecklist(rev.rule) ? `Ticked without a name${e.amount > 1 ? ` (${e.amount})` : ''}` : e.unit === 'days' ? 'Counted a day' : `+${e.amount} ${unitWord(e.unit, e.amount)}` }), ' ',
          h('small', { class: 'muted', 'data-why': isUndone ? (whyUndone.get(e.id) || 'undone') : null,
            text: instantLabel(e.atMs ?? Date.parse(e.at), zone) + (isUndone ? ({ removed: ' · Removed', reset: ' · Reset' })[whyUndone.get(e.id)] || ' · undone' : '') }),
          isUndone || e.type === 'extra' ? null : h('button', { class: 'link-btn note-btn', type: 'button', 'data-action': 'note', 'aria-label': e.note ? 'Edit note' : 'Add note', text: e.note ? '✎ Edit note' : '✎ Note', onclick: () => openNote(e.id) }),
          e.note ? h('span', { class: 'note-text', 'data-note': '', text: e.note }) : null));
      }
    }
  }
  if (row.todo) {
    // A to-do's own history: its repeat, and each time it was moved to tomorrow.
    const extra = [];
    const rl = CLASSIC ? repeatText(row.repeat) : repeatLine(row, zone);
    if (rl) extra.push(h('p', { class: 'muted small', 'data-repeat': '', text: rl + '.' }));
    if (row.spawnedBy) extra.push(h('p', { class: 'muted small', 'data-spawned': '', text: 'Scheduled when the one before it was finished.' }));
    for (const m of [...(Array.isArray(row.moves) ? row.moves : [])].reverse()) {
      extra.push(h('div', { class: 'history-item' + (m.undone ? ' undone' : ''), 'data-move': m.id },
        h('span', { class: 'amt', text: `Moved to ${dateLabel(m.to, zone)}` }), ' ',
        h('small', { class: 'muted', text: instantLabel(Date.parse(m.at), zone) + (m.undone ? ' · undone' : '') })));
    }
    if (extra.length) items.push(h('h3', { text: 'Changes' }), ...extra);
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
    h('p', { class: 'muted small', id: 'chart-caption', text: `${series.unit === 'beads' ? W.Beads : UNITS[series.unit] ? UNITS[series.unit].label[0].toUpperCase() + UNITS[series.unit].label.slice(1) : 'Total'} per ${chartMode}, last 12` }), svg);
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
    $('tab-' + v).addEventListener('click', () => { if (ui.view !== v) putUndoAway(); ui.view = v; if (v === 'focus') ui.pane = 'habits'; ui.moved = null; ui.moreFor = null; ui.exactFor = null; ui.notice = ''; ui.reviewWeek = null; saveTab(); render(); if (!CLASSIC) window.scrollTo(0, 0); });
  }
  if (!CLASSIC) {
    $('tab-focus').querySelector('span').textContent = 'Habits';
    $('tab-review').querySelector('span').textContent = 'Progress';
    $('focus').setAttribute('aria-label', 'Tasks and habits');
    $('board-view').setAttribute('aria-label', 'All habits');
    $('review').setAttribute('aria-label', 'Progress');
    $('tab-tasks').addEventListener('click', () => go('focus', 'tasks'));
    $('habits-today').addEventListener('click', () => go('focus', 'habits'));
    $('habits-all').addEventListener('click', () => go('board', 'habits'));
    $('habits-pointer').addEventListener('click', () => go('focus', 'habits'));
    $('tasks-pointer').addEventListener('click', () => go('focus', 'tasks'));
    $('totals-pointer').addEventListener('click', () => document.querySelector('#review .week-nav').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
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
/**
 * m4.32 (PM, update behaviour): a new version reloads the page only while nothing could be lost.
 * Busy: a dialog or sheet open, a task's date panel, rename box or exact-amount box open, focus in a
 * text field, text typed into a field still on screen, or a tap or key in the last few seconds.
 */
const UPDATE_QUIET_MS = 4000;
let lastTouchAt = 0;
const typedFields = new Set();
function updateBusy() {
  const a = document.activeElement;
  const editing = !!a && a !== document.body && (a.isContentEditable || (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !['checkbox', 'radio', 'button', 'submit', 'reset'].includes(a.type)));
  for (const el of [...typedFields]) if (!el.isConnected || !el.value) typedFields.delete(el);
  const typed = [...typedFields].some(el => el.getClientRects().length > 0);
  return !!(document.querySelector('dialog[open]') || ui.exactFor || ui.remindFor || ui.renameFor || editing || typed || performance.now() - lastTouchAt < UPDATE_QUIET_MS);
}
function applyUpdateWhenIdle() {
  clearTimeout(applyUpdateWhenIdle.timer);
  if (!ui.reloadWanted) return;
  if (updateBusy()) { applyUpdateWhenIdle.timer = setTimeout(applyUpdateWhenIdle, 2000); return; }
  location.reload();
}
function watchTouches() {
  const touched = () => { lastTouchAt = performance.now(); };
  for (const ev of ['pointerdown', 'keydown', 'touchstart', 'wheel']) document.addEventListener(ev, touched, { capture: true, passive: true });
  document.addEventListener('input', e => { const t = e.target; touched(); if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && t.value) typedFields.add(t); }, true);
}
/**
 * m4.32: after a new version starts, one quiet line, "Gemlet updated", for about 3 seconds (no dialog).
 * Device-only note of the last version this browser ran (channel-prefixed, like HELLO_KEY); nothing in the board.
 */
const VERSION_SEEN_KEY = DB_NAME + '-version-seen';
function updatedNote() {
  let was = null;
  try { was = localStorage.getItem(VERSION_SEEN_KEY); localStorage.setItem(VERSION_SEEN_KEY, APP_VERSION); } catch { return; }
  if (CLASSIC || !was || was === APP_VERSION || ui.notice) return;
  ui.notice = gw('Bead Board updated');
  render();
}
async function registerWorker() {
  if (!('serviceWorker' in navigator)) { $('offline').textContent = '· Offline not supported here'; return; }
  try {
    const hadController = !!navigator.serviceWorker.controller;
    await navigator.serviceWorker.register('sw.js', { scope: './' });
    await navigator.serviceWorker.ready;
    const ok = async () => {
      // Only this channel's own caches count (a preview copy never reads the real app's).
      let cached = false;
      for (const k of (await caches.keys()).filter(k => k.startsWith(CACHE_PREFIX))) if (await (await caches.open(k)).match('./index.html', { ignoreSearch: true })) cached = true;
      $('offline').textContent = navigator.serviceWorker.controller && cached ? '· Works offline ✓' : '· Getting ready for offline…';
      $('offline').dataset.ready = String(!!(navigator.serviceWorker.controller && cached));
    };
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // A newer version took over: reload once so the new files run. m4.32 (PM): never under her
      // fingers. With a sheet, panel or typed text open, or a tap in the last few seconds, it waits
      // until the app is idle (or the next open, which runs the new version anyway).
      if (hadController) { ui.reloadWanted = true; applyUpdateWhenIdle(); } else ok();
    });
    await ok();
  } catch (e) {
    $('offline').textContent = '· Offline setup failed';
  }
}

async function main() {
  $('version').textContent = 'Version ' + APP_VERSION;
  document.title = APP_TITLE + (IS_PREVIEW ? ' (preview)' : '');
  // m4.36 (health wording review): one plain "not medical advice" line, in Settings → About.
  $('about-health').textContent = `${APP_TITLE} helps you keep track. It isn’t medical advice: for anything about your health, check with a doctor.`;
  $('about-box').hidden = CLASSIC;
  $('channel-mark').hidden = !IS_PREVIEW;
  $('sample-box').hidden = !IS_PREVIEW;
  document.documentElement.dataset.channel = CHANNEL;
  try {
    store = await openStore();
  } catch (e) {
    $('boot').textContent = 'This browser could not open storage on this device, so logs cannot be saved here.';
    return;
  }
  $('add-row').addEventListener('click', () => (!CLASSIC && ui.view === 'focus' && ui.pane === 'tasks' ? openTaskPicker() : openPicker()));
  $('todo-add').addEventListener('submit', addTodo);
  $('tab-settings').addEventListener('click', openSettings);
  document.documentElement.dataset.nav = CLASSIC ? 'classic' : 'tabs';
  $('moon').addEventListener('click', () => { if (!CLASSIC && !$('three').hidden) $('three').scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); });
  $('moment-art').addEventListener('error', artFallback);
  $('gem-chip').addEventListener('click', () => { $('tab-review').click(); window.scrollTo({ top: 0, behavior: 'auto' }); });
  $('f-toggle').addEventListener('click', () => { ui.filtersOpen = !ui.filtersOpen; render(); });
  $('load-sample').addEventListener('click', loadSample);
  $('load-sample-2').addEventListener('click', async () => { $('settings').close(); await loadSample(); });
  for (const b of document.querySelectorAll('[data-clear]')) b.addEventListener('click', () => openClear(b.dataset.clear));
  $('clear-go').addEventListener('click', doClear);
  $('clear-backup').addEventListener('click', clearBackup);
  $('clear-cancel').addEventListener('click', () => $('clear').close());
  $('clear').addEventListener('close', () => { ui.clearScope = null; });
  if (darkQuery && darkQuery.addEventListener) darkQuery.addEventListener('change', () => render());
  $('todo-moved-undo').addEventListener('click', undoTomorrow);
  $('packs-add').addEventListener('click', addPackNow);
  // m4.31 (Codex fresh eyes 1, 6): Back returns to the pack a "Goes well with" link came from, as it was,
  // or to the list at the place it was left.
  $('packs-back').addEventListener('click', () => {
    if (!CLASSIC && packStack.length) { packView = packStack.pop(); renderPacks(); setSheetTop(0); return; }
    packView = null; renderPacks(); if (!CLASSIC) setSheetTop(packListTop);
  });
  $('packs-cancel').addEventListener('click', () => { packView = null; $('packs').close(); });
  $('dates-close').addEventListener('click', () => { dateView = null; ui.dateUndo = null; $('dates').close(); });
  $('dates-back').addEventListener('click', () => openDates({ mode: 'list' }));
  $('wa-done').addEventListener('click', () => $('wa').close());
  $('wa').addEventListener('close', () => { weekView = null; });
  $('goals-close').addEventListener('click', () => $('goals').close());
  $('goals-back').addEventListener('click', () => openGoals({ mode: 'pick' }));
  $('goals-save').addEventListener('click', () => startGoal());
  $('goals').addEventListener('close', () => { goalView = null; });
  $('dates-save').addEventListener('click', saveDate);
  $('dates').addEventListener('close', () => { dateView = null; ui.dateUndo = null; });
  $('coming-toggle').addEventListener('click', () => toggleCategory(COMING_LABEL));
  $('incoming-add').addEventListener('click', addIncoming);
  $('incoming-cancel').addEventListener('click', () => { incomingTask = null; $('incoming').close(); ui.notice = 'Not added.'; render(); });
  window.addEventListener('hashchange', () => checkIncoming(location.hash, true));
  for (const d of document.querySelectorAll('dialog')) d.addEventListener('close', () => setTimeout(askWaiting, 0));
  $('undo').addEventListener('click', () => (!CLASSIC && $('undo-bar').dataset.task ? undoTomorrow() : undoLast()));
  $('editor-form').addEventListener('submit', saveEditor);
  $('editor-cancel').addEventListener('click', () => $('editor').close());
  $('picker-cancel').addEventListener('click', () => $('picker').close());
  $('plan-close').addEventListener('click', () => $('plan').close());
  $('picture-view-close').addEventListener('click', () => $('picture-view').close());
  $('picture-view').addEventListener('close', () => {
    const fresh = !!(ui.pic && ui.pic.fresh);
    ui.pic = null; $('picture-view-body').replaceChildren();
    // Re-check m4.8: the finished picture was this visit's big moment; once it closes, a first that
    // waited behind it (the first full jar) shows now, and a later one this visit can show too.
    if (fresh && !CLASSIC) { ui.momentShown = false; if (loud() && (state.kv.momentsDue || []).length) milestone([]); }
  });
  $('plan-save').addEventListener('click', savePlan);
  $('history-close').addEventListener('click', () => $('history').close());
  $('archived-toggle').addEventListener('click', () => { ui.archivedOpen = !ui.archivedOpen; render(); });
  setupFocusControls();
  $('open-settings').addEventListener('click', openSettings);
  $('settings-close').addEventListener('click', () => $('settings').close());
  $('set-sound').addEventListener('change', saveSettings);
  $('set-buzz').addEventListener('change', saveSettings);
  $('set-quiet').addEventListener('change', saveQuiet);
  $('set-holidays').addEventListener('change', async () => {
    const settings = { ...(state.kv.settings || {}), holidays: $('set-holidays').checked };
    if ((await guarded(null, () => store.setKv('settings', settings).then(() => true))) === undefined) return;
    await reload();
  });
  $('export').addEventListener('click', exportBackup);
  $('share-backup').addEventListener('click', shareBackup);
  $('import-file').addEventListener('change', chooseImport);
  // Ask the browser to keep this board's storage even when space runs low (quiet if refused).
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch { /* ignore */ }
  // Another tab changed the board, or time passed while hidden: refresh when this one comes back.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { putUndoAway(); reload(); } });
  // A day or period ended while the board was open: refresh by itself.
  setInterval(() => {
    if (ui.reloadWanted && !updateBusy()) { location.reload(); return; }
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
  // Home Screen shortcut: ?view=review opens the review. (?quick=1, from the removed Quick log, now just opens the app.)
  const params = new URLSearchParams(location.search);
  if (!CLASSIC) loadTab();
  if (params.get('view') === 'review') ui.view = 'review';
  // m4.34 (accessibility A2, A5): large text marks the page so the header and the lanterns rearrange.
  markTextSize();
  window.addEventListener('resize', markTextSize);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) markTextSize(); });
  wordPage();
  await reload();
  await switchLookOnce();
  watchTouches();
  updatedNote();
  // A task someone sent: ask before adding (never automatic).
  checkIncoming(location.hash, true);
  window.__bb = { store, reload, openPicture, state: () => state, states: () => states, rewards: () => rewards, ui, version: APP_VERSION, channel: CHANNEL, db: DB_NAME };
  document.documentElement.dataset.ready = 'true';
  registerWorker();
}

main();

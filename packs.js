// Bead Board starter packs (pure data and helpers). A pack is only a list of suggestions:
// ordinary rows, routines over those rows, and repeating to-dos. Nothing here is stored;
// what the user ticks is saved as the same rows, routines and to-dos they could make by hand,
// and everything stays editable afterwards. Targets are modest starting points, not advice.
import { normalizeRule, goalOf, unitWord, PERIODS, validateRule, validateRowMeta, MAX_TODO_TITLE, undoneIds, checklistRule, isChecklist } from './model.js';
import { hw, CLASSIC, APP_TITLE } from './words.js';
/** "Oil change" → "Book oil change": the to-do for a visit whose date isn't known yet. */
export const bookName = name => `Book ${name.charAt(0).toLowerCase()}${name.slice(1)}`;
import { validateRepeat, repeatText } from './todos.js';
import { HEADS_UP } from './boardkeys.js';
import { seasonDate, addDays as addDaysKey } from './calendar.js';

const rule = (beads, perBead, unit, period = 'day', counting = 'any') => ({ beads, perBead, unit, period, counting });
const days = (n, period = 'week') => rule(n, 1, 'days', period, 'distinct-day');
const row = (name, category, r, extra = {}) => ({ kind: 'row', name, category, subgroup: null, rule: r, on: true, ...extra });
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
/** A checklist row: one bead per named item, with fixed item IDs made from the names. */
const checklist = (name, category, names, period = 'day', extra = {}) =>
  row(name, category, checklistRule(names.map(n => ({ id: slug(n), name: n })), period), extra);
const workout = (name, subgroup, levels) => ({ kind: 'row', name, category: 'Workouts', subgroup, levels, on: true });
const todo = (name, every, unit, extra = {}) => ({ kind: 'todo', name, repeat: { every, unit }, on: true, ...extra });
const routine = (name, rowNames, extra = {}) => ({ kind: 'routine', name, rowNames, on: true, ...extra });

const MONTHLY = 'Once each month';
const QUARTERLY = 'Once each quarter (every 3 months)';
// How many weeks read as in everyday words, for the line under a repeating to-do.
const ABOUT = { 8: 'about 2 months', 13: 'about 3 months', 26: 'about 6 months', 52: 'about a year' };

export const LEVELS = [['starting', 'Just starting'], ['some', 'Some experience'], ['strong', 'Strong']];
export const DEFAULT_LEVEL = 'starting';

const OLD_PACKS = [
  { key: 'stronger', name: 'Get stronger', about: 'Five basic moves, a little each day. Pick a level; change any number later.', levels: true, items: [
    // `build` lists the targets a build-up plan can grow the goal to (offered, never ticked for you).
    { ...workout('Push-ups', 'Upper body', { starting: rule(2, 5, 'reps'), some: rule(5, 5, 'reps'), strong: rule(10, 5, 'reps') }), build: [{ target: 50 }, { target: 100 }] },
    { ...workout('Pull-ups', 'Upper body', { starting: rule(3, 1, 'reps'), some: rule(5, 2, 'reps'), strong: rule(5, 4, 'reps') }), build: [{ target: 10 }, { target: 20 }] },
    { ...workout('Squats', 'Lower body', { starting: rule(2, 10, 'reps'), some: rule(4, 10, 'reps'), strong: rule(6, 10, 'reps') }), build: [{ target: 100 }] },
    { ...workout('Plank (30-second hold)', 'Core', { starting: rule(1, 1, 'times'), some: rule(3, 1, 'times'), strong: rule(5, 1, 'times') }), build: [{ target: 4, label: '2 minutes a day (4 holds)' }, { target: 6, label: '3 minutes a day (6 holds)' }] },
    workout('Lunges', 'Lower body', { starting: rule(2, 5, 'reps-per-side'), some: rule(3, 8, 'reps-per-side'), strong: rule(4, 10, 'reps-per-side') }),
    routine('Strength', ['Squats', 'Push-ups', 'Lunges', 'Pull-ups', 'Plank (30-second hold)']),
  ] },
  // Each routine is one checklist row. `instead` names the separate rows an earlier version of
  // this pack added: someone who has those is not pushed to add the same thing twice.
  { key: 'skincare', name: 'Skincare', about: 'A morning and an evening checklist, plus one weekly extra.', items: [
    checklist('Morning skincare', 'Habits', ['Cleanse', 'Moisturize', 'Sunscreen'], 'day', { when: 'morning', instead: ['Cleanse (morning)', 'Moisturize (morning)', 'Sunscreen'] }),
    checklist('Evening skincare', 'Habits', ['Cleanse', 'Treat', 'Moisturize'], 'day', { when: 'evening', instead: ['Cleanse (evening)', 'Treat (evening)', 'Moisturize (evening)'] }),
    row('Mask or exfoliate', 'Habits', rule(1, 1, 'times', 'week')),
  ] },
  // Home care comes in two packs. `aka` lists other names the same job has gone by (an
  // earlier single "Home maintenance" pack used "Test smoke alarms"), so a row someone
  // already has is recognised as "Already on your board" in both packs.
  { key: 'home-house', name: 'Home care: house', about: 'The jobs a house needs that are easy to forget. The yearly ones come back after you do them.', items: [
    row('Replace air filter', 'Household', rule(1, 1, 'times', 'quarter'), { line: QUARTERLY }),
    row('Test smoke and CO alarms', 'Household', rule(1, 1, 'times', 'month'), { line: MONTHLY, aka: ['Test smoke alarms'] }),
    todo('HVAC service', 1, 'years', { askDate: true }),
    todo('Clean dryer vent', 1, 'years', { askDate: true }),
    todo('Clean gutters', 6, 'months', { askDate: true, on: false }),
    todo('Flush water heater', 1, 'years', { askDate: true, on: false }),
    todo('Check roof and outside walls', 1, 'years', { askDate: true, on: false }),
    todo('Sweep chimney', 1, 'years', { askDate: true, on: false }),
  ] },
  { key: 'home-apartment', name: 'Home care: apartment', about: 'The few jobs a rented place still needs. Untick what your landlord takes care of.', items: [
    row('Test smoke and CO alarms', 'Household', rule(1, 1, 'times', 'month'), { line: MONTHLY, aka: ['Test smoke alarms'] }),
    row('Clean range-hood filter', 'Household', rule(1, 1, 'times', 'quarter'), { line: QUARTERLY }),
    todo('Deep clean', 6, 'months', { askDate: true }),
    row('Clean AC or window-unit filter', 'Household', rule(1, 1, 'times', 'month'), { line: MONTHLY, on: false }),
    row('Replace air filter', 'Household', rule(1, 1, 'times', 'quarter'), { line: QUARTERLY, on: false }),
    todo('Clean dryer vent', 1, 'years', { askDate: true, on: false }),
    todo('Check renter’s insurance', 1, 'years', { askDate: true, on: false }),
  ] },
  { key: 'filters', name: 'Filters and appliances', about: 'Filters and cleaning cycles. Typical timings. Check your manual and change any of them.', items: [
    row('Clean dishwasher filter', 'Household', rule(1, 1, 'times', 'month'), { line: MONTHLY }),
    row('Run washing-machine clean cycle', 'Household', rule(1, 1, 'times', 'month'), { line: MONTHLY }),
    row('Clean range-hood filter', 'Household', rule(1, 1, 'times', 'quarter'), { line: QUARTERLY }),
    todo('Replace fridge water filter', 6, 'months', { askDate: true }),
    todo('Replace fridge air filter', 6, 'months', { askDate: true, on: false }),
    todo('Clean vacuum filter', 3, 'months', { askDate: true, on: false }),
    todo('Replace water-pitcher filter', 2, 'months', { askDate: true, on: false }),
  ] },
  { key: 'household', name: 'Weekly household', about: 'The weekly round. Untick what someone else does.', items: [
    // Pre-wife audit: three ticked to start with, so a new board isn't six chores at once.
    row('Change bed sheets', 'Household', rule(1, 1, 'times', 'week'), { on: false }),
    row('Laundry', 'Household', rule(3, 1, 'times', 'week'), { on: false }),
    row('Clean bathrooms', 'Household', rule(1, 1, 'times', 'week')),
    row('Vacuum', 'Household', rule(1, 1, 'times', 'week'), { on: false }),
    row('Trash and recycling', 'Household', rule(1, 1, 'times', 'week')),
    row('Water houseplants', 'Household', rule(1, 1, 'times', 'week')),
  ] },
  { key: 'health', name: 'Health basics', about: 'Small daily basics. Change any number to suit you.', items: [
    row('Water (glasses)', 'Habits', rule(8, 1, 'times')),
    row('Vitamins or medication', 'Habits', rule(1, 1, 'times')),
    row('In bed on time', 'Habits', rule(1, 1, 'times')),
    row('Daily walk', 'Habits', rule(1, 1, 'times')),
  ] },
  { key: 'movement', name: 'Movement', about: 'Gentle movement through the week.', items: [
    checklist('Stretching', 'Habits', ['Touch toes', 'Forward bend', 'Frog', 'Downward dog', 'Butterfly', 'Side bend', 'Shoulder rolls', 'Neck rolls', 'Quad stretch', 'Calf stretch']),
    row('Yoga or Pilates', 'Habits', days(2)),
    // A gentle start (pretend month): two walks a week; any number can be raised later.
    row('Walking', 'Habits', days(2)),
  ] },
  { key: 'mind', name: 'Mind and downtime', about: 'Time for yourself and for people you like.', items: [
    row('Reading', 'Habits', rule(1, 10, 'minutes')),
    row('Journaling', 'Habits', days(3)),
    row('Time outside', 'Habits', days(3)),
    row('Call a friend or family member', 'Habits', rule(1, 1, 'times', 'week')),
  ] },
  { key: 'checkups', name: 'Health checkups', about: 'Each comes back after you mark it done. Common timings, not medical advice. Ask your doctor what’s right for you.', items: [
    todo('Dentist', 6, 'months', { askDate: true, needDate: true }),
    todo('Annual checkup', 1, 'years', { askDate: true, needDate: true }),
    todo('Skin check', 1, 'years', { askDate: true, needDate: true, on: false }),
    todo('Eye exam', 1, 'years', { askDate: true, needDate: true, on: false }),
  ] },
  { key: 'appointments', name: 'Repeating appointments', about: 'Each comes back after you mark it done. Add the next date if you know it.', items: [
    todo('Haircut', 6, 'weeks', { askDate: true, needDate: true }),
    todo('Oil change', 6, 'months', { askDate: true, needDate: true }),
    todo('Vehicle registration or inspection', 1, 'years', { askDate: true, needDate: true, on: false }),
    todo('Vet visit', 1, 'years', { askDate: true, needDate: true, on: false }),
  ] },
];

// ---------- Starter packs, m4.13 (John's starter-pack plan, phase 1) ----------
// Each pack holds one kind only: habits (things you do often) or tasks (things you must not forget).
// Anything that comes back monthly or less often is a task. At most three items are ticked for you.
// Keys of earlier packs are kept, so links and tests that open them still work; `aka` lists the older
// names of the same job, so nothing is offered twice (on either side). `show` is how many days before
// its date a task joins Today; `after` means the repeat counts from when it is done.
// m4.27 (fresh-eyes 9): one plain "not advice" note per pack at most, in its own words (was one shared line).
const NEW_PACKS = [
  // Habits
  { key: 'health', side: 'habit', name: 'Daily basics', good: 'A steadier day. The best first habit pack.', about: 'Small daily basics. Change any number to suit you.', items: [
    // m4.36 (Audits health wording W5): not a hydration recommendation.
    { ...row('Water (glasses)', 'Habits', rule(6, 1, 'times'), { line: '6 glasses a day. Change it to suit you.' }), aka: ['Water'], build: [{ target: 8, label: '8 glasses a day' }] },
    // m4.31 (Codex fresh eyes 3, PM): unticked, so it never doubles a Medication check-off by default.
    row('Vitamins or medicine', 'Habits', rule(1, 1, 'times'), { when: 'morning', on: false, aka: ['Vitamins or medication'], line: 'Once a day, morning. A check-off, not an alarm.', nudge: { pack: 'appointments', item: 'Refill prescription', ask: 'Also keep track of refills?' } }),
    checklist('Brush and floss', 'Habits', ['Brush', 'Floss'], 'day', { when: 'evening', on: false, line: 'Evening checklist: brush, floss. Add a morning one if you like.', nudge: { pack: 'appointments', item: 'Dentist', ask: 'Also keep track of the dentist?' } }),
    row('Make the bed', 'Habits', rule(1, 1, 'times'), { when: 'morning', on: false }),
  ] },
  // m4.36 (W8): a bedtime habit, not a sleep-problem fix.
  { key: 'sleep', side: 'habit', name: 'Sleep', good: 'Anyone who wants a steadier bedtime.', about: 'A steady bedtime and a calm wind-down.', items: [
    row('In bed on time', 'Habits', rule(1, 1, 'times'), { when: 'evening' }),
    checklist('Wind-down', 'Habits', ['Phone on charge', 'Lights down', 'Ready for tomorrow'], 'day', { when: 'evening', on: false }),
    row('Up at the same time', 'Habits', rule(1, 1, 'times'), { when: 'morning', on: false }),
  ] },
  { key: 'movement', side: 'habit', name: 'Move more', good: 'Gentle movement, whatever your fitness level.', about: 'Gentle movement through the week.', items: [
    row('Walking', 'Habits', days(2), { aka: ['Daily walk'] }),
    checklist('Stretch', 'Habits', ['Touch toes', 'Shoulder rolls', 'Neck rolls', 'Quad stretch', 'Calf stretch'], 'day', { on: false, aka: ['Stretching'] }),
    row('Yoga or Pilates', 'Habits', days(2), { on: false }),
    { ...row('Active minutes', 'Habits', rule(6, 10, 'minutes', 'week'), { on: false }), build: [{ target: 150, label: '150 minutes a week' }] },
    // m4.25 (pack sweep F28): renamed; the old name stays in `aka`, so a board with "Dog walk" isn't offered it twice.
    row('Walk the dog', 'Habits', rule(1, 1, 'times'), { on: false, aka: ['Dog walk'], line: 'Once a day, if you have a dog' }),
  ], goes: ['pets'] },
  // m4.36 (W7): the same doctor line as the 5K goal.
  { key: 'stronger', side: 'habit', name: 'Get stronger', good: 'Strength with no gym.', about: 'Five basic moves, a little each day. Pick a level; change any number later. New to exercise? Check with your doctor first.', levels: true,
    // m4.31 (Codex fresh eyes 9, PM): one small habit ticked to start, 5 push-ups a day at Just starting;
    // the other moves and the routine are a tick away. m4.25 (F29): pull-ups need a bar.
    items: OLD_PACKS[0].items.map(it => ({ ...it, on: it.name === 'Push-ups', ...(it.name === 'Push-ups' ? { levels: { ...it.levels, starting: rule(1, 5, 'reps') } } : {}), ...(it.name === 'Pull-ups' ? { tip: 'Needs a pull-up bar' } : {}) })) },
  { key: 'skincare', side: 'habit', name: 'Skincare', good: 'A simple morning and evening routine.', about: 'A morning and an evening checklist, plus one weekly extra.', items: [
    // m4.25 (F30): "Treat" reads "Serum or treatment" in new rows; rows already made keep their own steps.
    OLD_PACKS[1].items[0], { ...OLD_PACKS[1].items[1], rule: checklistRule(['Cleanse', 'Serum or treatment', 'Moisturize'].map(n => ({ id: slug(n), name: n })), 'day') },
    row('Mask or exfoliate', 'Habits', rule(1, 1, 'times', 'week'), { on: false }),
  ], goes: ['appointments'] },
  { key: 'eat', side: 'habit', name: 'Eat better', good: 'Simpler home food. It is not a diet.', about: 'A little more home cooking.', items: [
    row('Cook at home', 'Habits', days(3)),
    row('Fruit or vegetables', 'Habits', rule(3, 1, 'times'), { on: false }),
    row('Pack tomorrow’s lunch', 'Habits', rule(1, 1, 'times'), { when: 'evening', on: false }),
  ] },
  { key: 'mind', side: 'habit', name: 'Mind and calm', good: 'A little time for yourself.', about: 'Time for yourself, a few minutes at a time.', items: [
    row('Reading', 'Habits', rule(1, 10, 'minutes')),
    row('Quiet minutes', 'Habits', rule(1, 5, 'minutes'), { on: false, line: '5 minutes a day: breathe, pray or meditate' }),
    row('Journaling', 'Habits', days(3), { on: false }),
    row('Time outside', 'Habits', days(3), { on: false }),
    row('One good thing', 'Habits', rule(1, 1, 'times'), { when: 'evening', on: false, line: 'Once a day, evening: think of one thing that went well' }),
  ] },
  { key: 'people', side: 'habit', name: 'People', good: 'Busy adults and couples who want to stay close.', about: 'Small ways to stay close.', items: [
    row('Call or text someone you love', 'Habits', rule(1, 1, 'times', 'week'), { aka: ['Call a friend or family member'] }),
    row('Meal together', 'Habits', days(3), { when: 'evening', on: false }),
    row('Time together, just us', 'Habits', rule(1, 1, 'times', 'week'), { on: false, line: 'Once a week. For couples.' }),
  ], goes: ['dates'] },
  { key: 'household', side: 'habit', name: 'Tidy home', good: 'Keeping the house under control a little at a time.', about: 'The everyday round. Untick what someone else does.', items: [
    row('10-minute tidy', 'Household', rule(1, 1, 'times'), { when: 'evening' }),
    row('Clean bathrooms', 'Household', rule(1, 1, 'times', 'week')),
    row('Dishes done', 'Household', rule(1, 1, 'times'), { when: 'evening', on: false }),
    row('Laundry', 'Household', rule(3, 1, 'times', 'week'), { on: false }),
    row('Vacuum', 'Household', rule(1, 1, 'times', 'week'), { on: false }),
    row('Change bed sheets', 'Household', rule(1, 1, 'times', 'week'), { on: false }),
    row('Water houseplants', 'Household', rule(1, 1, 'times', 'week'), { on: false }),
  ], goes: ['home-house', 'home-apartment'] },
  { key: 'phone', side: 'habit', name: 'Less phone', good: 'Anyone who wants some screen time back.', about: `You tick these yourself; ${APP_TITLE} doesn’t see your screen time.`, items: [
    row('Phone-free first 30 minutes', 'Habits', rule(1, 1, 'times'), { when: 'morning' }),
    row('Phones away at meals', 'Habits', rule(1, 1, 'times'), { on: false }),
    row('Screens off 30 minutes before bed', 'Habits', rule(1, 1, 'times'), { when: 'evening', on: false }),
  ] },
  { key: 'plan', side: 'habit', name: 'Plan the week', good: 'Juggling a busy calendar. Works as a couple’s Sunday sit-down.', about: 'A short weekly look ahead.', items: [
    checklist('Weekly review', 'Habits', ['Look at next week’s calendar', 'Clear old tasks', 'Pick 3 things that matter'], 'week', { opensWeek: true }),
    row('Plan meals', 'Habits', rule(1, 1, 'times', 'week'), { on: false, nudge: { pack: 'weekly', item: 'Grocery order or shop', ask: 'Also a weekly grocery task?' } }),
    checklist('Money check-in', 'Habits', ['Check balances', 'Check bills due this week', 'Look at spending'], 'week', { on: false }),
  ], goes: ['bills'] },
  // m4.28 (fresh-eyes 8): four new habit packs. New adds only; every name is checked board-wide like the rest.
  // Medication: check-offs, not alarms or advice. A pack is one side only (m4.13), so the refill task is
  // linked the way Daily basics does it: adding a dose offers "Refill prescription" from Appointments.
  { key: 'medication', side: 'habit', name: 'Medication', good: 'Anyone taking a medicine every day.', about: `Check-offs to help you keep track, not alarms: ${APP_TITLE} won’t alert you at dose time. More than one dose a day? Use this instead of Daily basics’ simple check-off. Not medical advice: follow your prescription or the label.`, items: [
    row('Morning medicine', 'Habits', rule(1, 1, 'times'), { when: 'morning', line: 'Once a day, morning', nudge: { pack: 'appointments', item: 'Refill prescription', ask: 'Also keep track of refills?' } }),
    row('Evening medicine', 'Habits', rule(1, 1, 'times'), { when: 'evening', line: 'Once a day, evening', nudge: { pack: 'appointments', item: 'Refill prescription', ask: 'Also keep track of refills?' } }),
  ], goes: ['appointments'] },
  { key: 'study', side: 'habit', name: 'Study and practice', good: 'Learning something: a class, a language, an instrument.', about: 'A little practice most days adds up. Change any number to suit you.', items: [
    row('Study time', 'Habits', rule(1, 15, 'minutes')),
    row('Practice an instrument', 'Habits', rule(1, 15, 'minutes'), { on: false }),
    row('Language practice', 'Habits', rule(1, 10, 'minutes'), { on: false }),
    row('Homework time', 'Habits', days(5), { when: 'evening', on: false }),
  ] },
  // Cutting back: nothing ticked for you (it's personal); each one counts the days that went your way.
  // R3-G2 W1 (John, 2026-12-07): the pack names no particular habit to give up. "Your own" (`own`) is typed by
  // the person ("soda" adds "Less soda"); rows already on a board keep their names.
  { key: 'cutback', side: 'habit', name: 'Cutting back', good: 'Doing a little less of something, at your own pace.', about: 'Tick each day that went the way you wanted. Start small; change any number later.', items: [
    row('No-spend day', 'Habits', days(2), { on: false }),
    row('Low-sugar day', 'Habits', days(3), { on: false }),
    // m4.31 (Codex fresh eyes, PM): one small positive step that counts on any day.
    row('Pause before buying', 'Habits', rule(1, 1, 'times'), { on: false, line: 'Once a day: wait a moment before you buy something' }),
  ], own: { label: 'Your own: what are you cutting back on?', placeholder: 'soda, sweets, late snacks…', rule: days(3) } },
  { key: 'money', side: 'habit', name: 'Money habits', good: 'Anyone who wants a little more say over spending.', about: 'Small money habits. No amounts are stored. Nothing here is money advice.', items: [
    row('No-spend day', 'Habits', days(2)),
    row('Move money to savings', 'Habits', rule(1, 1, 'times', 'week')),
    row('Weekly spending check', 'Habits', rule(1, 1, 'times', 'week')),
  ], goes: ['bills'] },
  // Tasks
  { key: 'bills', side: 'task', name: 'Bills and money', good: 'Everyone who pays bills. The most important task pack.', about: 'Reminders only: no amounts. Don’t store account numbers or passwords in task notes. Nothing here is money advice.', items: [
    // m4.27 (fresh-eyes 1, PM decision 1): a bill is added on its due day. "Not sure yet" is a plain choice
    // that keeps the earlier way (under Anytime, counted from when it is paid), and says so.
    todo('Rent or mortgage', 1, 'months', { askDate: true, dueDay: 'Due day', show: 3, cal: 'allday', another: true }),
    todo('Credit card', 1, 'months', { askDate: true, dueDay: 'Due day', show: 3, cal: 'allday', another: true }),
    todo('Utilities (power, water, gas)', 1, 'months', { askDate: true, dueDay: 'Due day', show: 3, cal: 'allday', on: false, another: true, line: 'Every month, on its due day. One task for all of them, or Add another for each bill.' }),
    todo('Phone and internet', 1, 'months', { askDate: true, dueDay: 'Due day', show: 0, on: false, another: true, line: 'Every month, on its due day. One task for both, or Add another for each bill. On autopay? Check it went through.' }),
    // m4.25 (F10): two loans, two tasks. m4.26 (Reviewer m4.25 finding 2): the older "Car or student loan"
    // may be either one, so it no longer blocks both: neither is marked as already there because of it
    // (both start unticked, so nothing is added twice unless chosen).
    todo('Car loan', 1, 'months', { askDate: true, dueDay: 'Due day', show: 3, cal: 'allday', on: false, another: true }),
    todo('Student loan', 1, 'months', { askDate: true, dueDay: 'Due day', show: 3, cal: 'allday', on: false, another: true }),
    todo('Review subscriptions', 3, 'months', { askDate: true, show: 0, on: false }),
    todo('Gather tax papers', 1, 'years', { askDate: true, show: 7, suggest: '02-01', until: '03-31', on: false }),
    todo('File taxes', 1, 'years', { askDate: true, show: 14, cal: 'allday', suggest: '04-15', on: false, line: 'Every year. In the US, mid-April; check your country’s date.' }),
  ], goes: ['plan'] },
  { key: 'appointments', side: 'task', name: 'Appointments and checkups', good: 'Keeping visits for you and your family from slipping.', askName: 'who', about: 'Each comes back after you mark it done. Common timings, not advice: ask your doctor or dentist.', items: [
    todo('Dentist', 6, 'months', { askDate: true, needDate: true, show: 7, cal: 'booked' }),
    todo('Annual checkup', 1, 'years', { askDate: true, needDate: true, show: 7, cal: 'booked' }),
    todo('Eye exam', 1, 'years', { askDate: true, needDate: true, show: 7, cal: 'booked', on: false }),
    todo('Skin check', 1, 'years', { askDate: true, needDate: true, show: 7, cal: 'booked', on: false }),
    // m4.28 (fresh-eyes 8): two more visits, unticked. The pack's one note covers the timing.
    // m4.36 (W4): screening intervals vary, so the line says who decides.
    todo('Mammogram', 1, 'years', { askDate: true, needDate: true, show: 7, cal: 'booked', on: false, line: 'Every year by default. How often is for you and your doctor to decide.' }),
    todo('Women’s health visit', 1, 'years', { askDate: true, needDate: true, show: 7, cal: 'booked', on: false, aka: ['Well-woman visit'] }),
    todo('Refill prescription', 30, 'days', { askDate: true, show: 7, after: true, on: false }),
    todo('Haircut', 6, 'weeks', { askDate: true, needDate: true, show: 2, after: true, cal: 'booked', on: false }),
    todo('Flu shot', 1, 'years', { askDate: true, show: 7, suggest: '09-15', until: '12-31', on: false, line: 'Every year, on a suggested date you can change.' }),
    // Oil change and the vet moved to the Car and Pets packs (m4.15); their names stay recognised there.
  ] },
  { key: 'home-house', side: 'task', group: 'home', name: 'Home upkeep: house', good: 'Living in a house. Untick anything you don’t need.', about: 'The jobs a house needs that are easy to forget. Each comes back after you do it.', items: [
    todo('Replace air filter', 3, 'months', { askDate: true, show: 3, note: 'Filter size: (add it here)' }),
    todo('Test smoke and CO alarms', 1, 'months', { askDate: true, show: 0, aka: ['Test smoke alarms'] }),
    todo('Clean dryer vent', 1, 'years', { askDate: true, show: 3 }),
    todo('HVAC service', 1, 'years', { askDate: true, show: 14, cal: 'booked', on: false }),
    todo('Clean gutters', 6, 'months', { askDate: true, show: 7, on: false, line: 'Every 6 months: spring and fall' }),
    todo('Flush water heater', 1, 'years', { askDate: true, show: 3, on: false, line: 'Every year' }),
    todo('Check roof and outside walls', 1, 'years', { askDate: true, show: 7, on: false }),
    todo('Sweep chimney', 1, 'years', { askDate: true, show: 14, cal: 'booked', on: false, line: 'Every year, if you use it' }),
    todo('Replace smoke alarms', 10, 'years', { askDate: true, since: true, show: 14, on: false, line: 'Every 10 years. Tell it when they were put in.' }),
  ] },
  { key: 'home-apartment', side: 'task', group: 'home', name: 'Home upkeep: apartment', good: 'Renters. Untick what your landlord does.', about: 'The few jobs a rented place still needs. Untick what your landlord takes care of.', items: [
    todo('Test smoke and CO alarms', 1, 'months', { askDate: true, show: 0, aka: ['Test smoke alarms'] }),
    todo('Clean range-hood filter', 3, 'months', { askDate: true, show: 0 }),
    todo('Deep clean', 6, 'months', { askDate: true, show: 7 }),
    todo('Clean AC or window-unit filter', 1, 'months', { askDate: true, show: 0, on: false }),
    todo('Replace air filter', 3, 'months', { askDate: true, show: 3, on: false }),
    todo('Clean dryer vent', 1, 'years', { askDate: true, show: 3, on: false }),
    todo('Renter’s insurance renewal', 1, 'years', { askDate: true, show: 14, cal: 'allday', on: false, aka: ['Check renter’s insurance', 'Home or renter’s insurance'] }),
    todo('Lease: renew or give notice', 1, 'years', { askDate: true, expires: 2, find: 'Find my lease end date', once: true, show: 14, cal: 'allday', on: false, line: 'Once. Tell it when your lease ends; the task comes 2 months before.' }),
  ] },
  { key: 'weekly', side: 'task', name: 'Weekly must-dos', good: 'Anyone with a pickup day or a weekly deadline.', about: 'The weekly jobs with a fixed day. Each keeps its day even when done late.', items: [
    // m4.27 (fresh-eyes 1): a pickup day is fixed by the town, like a bill's due day.
    todo('Trash night', 1, 'weeks', { askDate: true, dueDay: 'Pickup day', askTime: true, show: 0, cal: 'booked', aka: ['Trash and recycling'], line: 'Every week, on pickup day. Add a time (say 7 PM) to get a Calendar alert.' }),
    todo('Recycling', 2, 'weeks', { askDate: true, dueDay: 'Pickup day', askTime: true, show: 0, cal: 'booked', on: false, line: 'Every 2 weeks, on pickup day' }),
    todo('Grocery order or shop', 1, 'weeks', { askDate: true, show: 0, after: true, on: false }),
  ] },
  // m4.31 (Codex fresh eyes, PM): one-off errands, each with its last useful day. Nothing ticked for you.
  // `by` names the date box; a return needs its day (that is the point of it), the others may stay undated.
  { key: 'errands', side: 'task', name: 'Errands and returns', good: 'Returns, pickups and drop-offs with a last day.', about: 'One-off errands. Each goes on its day, or under Anytime without one.', items: [
    todo('Return a purchase', 1, 'years', { askDate: true, once: true, by: 'Return by', needBy: true, show: 3, cal: 'allday', on: false, another: true, line: 'Once, by the last day to return it' }),
    todo('Pick up an order', 1, 'years', { askDate: true, once: true, by: 'Ready by (optional)', show: 1, on: false, another: true, line: 'Once. Add the day it’s ready, if you know it.' }),
    todo('Drop something off', 1, 'years', { askDate: true, once: true, by: 'By (optional)', show: 1, on: false, line: 'Once. Add a day if there’s a deadline.' }),
    todo('Mail a package', 1, 'years', { askDate: true, once: true, by: 'By (optional)', show: 1, on: false, line: 'Once. Add a day if it must arrive in time.' }),
  ] },
  { key: 'seasonal', side: 'task', name: 'Seasonal', good: 'The once-a-year jobs that sneak up on you.', about: 'Each comes with a suggested date you can change. The steps are in each task’s note.', items: [
    // m4.25 (F18–F20): nothing here is ticked for you: not everyone gets freezing winters or celebrates.
    todo('Winter prep', 1, 'years', { askDate: true, show: 7, suggest: '10-15', until: '12-31', on: false, note: 'Outside taps, hoses, heating check', line: 'Every year, if you get freezing winters' }),
    todo('Holiday gifts and plans', 1, 'years', { askDate: true, show: 7, suggest: '11-01', until: '12-20', on: false, note: 'Gift list, travel, who hosts', line: 'Every year, if you celebrate' }),
    todo('Spring check', 1, 'years', { askDate: true, show: 7, suggest: '05-01', until: '05-31', on: false, note: 'AC, screens, outdoor gear' }),
    todo('Holiday cards', 1, 'years', { askDate: true, show: 7, suggest: '12-01', until: '12-15', on: false, note: 'Address list, cards, stamps', line: 'Every year, if you celebrate' }),
  ] },
  // m4.28 (fresh-eyes 8): the yard. Gutters stay in the house pack. Season jobs carry a suggested date.
  { key: 'yard', side: 'task', name: 'Yard and garden', good: 'Anyone with a yard or garden to look after.', about: 'Common yard jobs. Untick anything you don’t need.', items: [
    // m4.29 (Reviewer m4.28 note, PM): unticked all year, so nothing in Yard is ticked for you.
    todo('Mow the lawn', 1, 'weeks', { askDate: true, show: 0, after: true, on: false, line: 'Every week in mowing season, from when you mow' }),
    todo('Weed the garden', 2, 'weeks', { askDate: true, show: 0, after: true, on: false }),
    todo('Rake leaves', 1, 'years', { askDate: true, show: 7, suggest: '10-15', until: '11-30', on: false, line: 'Every year, in the fall' }),
    todo('Turn on sprinklers', 1, 'years', { askDate: true, show: 7, suggest: '04-15', until: '05-31', on: false, line: 'Every year, in spring' }),
    todo('Turn off sprinklers', 1, 'years', { askDate: true, show: 7, suggest: '10-01', until: '10-31', on: false, line: 'Every year, before the first freeze' }),
    todo('Snow gear ready', 1, 'years', { askDate: true, show: 7, suggest: '11-01', until: '11-30', on: false, note: 'Shovel, salt, snow blower check', line: 'Every year, if you get snow' }),
    todo('Pest control', 3, 'months', { askDate: true, show: 3, cal: 'booked', on: false }),
    // m4.31 (Codex fresh eyes, PM): for a patio or balcony instead of a yard.
    todo('Water patio or balcony plants', 1, 'weeks', { askDate: true, show: 0, after: true, on: false, line: 'Every week, from when you water. Change it to suit your plants.' }),
  ], goes: ['home-house', 'seasonal'] },
  { key: 'car', side: 'task', name: 'Car', good: 'Anyone who drives.', askName: 'car', about: `${APP_TITLE} can’t count miles, so these go by date. Common timings, not advice: check your car manual.`, items: [
    todo('Oil change', 6, 'months', { askDate: true, show: 7, cal: 'booked', line: 'Every 6 months, or when the oil-life light says. Skip it for an electric car.' }),
    todo('Check tire pressure', 1, 'months', { askDate: true, show: 0 }),
    todo('Registration renewal', 1, 'years', { askDate: true, expires: 1, find: 'Find my car registration expiry date', show: 14, cal: 'allday', aka: ['Vehicle registration or inspection'], line: 'Every year. Tell it when it expires; the task comes a month before.' }),
    todo('Rotate tires', 6, 'months', { askDate: true, show: 7, cal: 'booked', on: false, line: 'Every 6 months' }),
    todo('Inspection or emissions test', 1, 'years', { askDate: true, show: 14, cal: 'booked', on: false, line: 'Every year, if your state needs one' }),
    todo('Car insurance renewal', 1, 'years', { askDate: true, show: 14, cal: 'allday', on: false }),
  ] },
  { key: 'pets', side: 'task', name: 'Pets', good: 'Dog and cat owners.', askName: 'pet', about: 'Add your pet’s name if you like (“Vet checkup for Biscuit”). Common timings, not advice: ask your vet.', items: [
    todo('Vet checkup', 1, 'years', { askDate: true, needDate: true, show: 14, cal: 'booked', aka: ['Vet visit'] }),
    todo('Flea and tick dose', 1, 'months', { askDate: true, show: 0, line: 'Every month' }),
    todo('Heartworm dose', 1, 'months', { askDate: true, show: 0, on: false, line: 'Every month, for dogs' }),
    todo('Order food and supplies', 4, 'weeks', { askDate: true, show: 3, after: true, on: false }),
    todo('Grooming or nail trim', 6, 'weeks', { askDate: true, show: 2, after: true, cal: 'booked', on: false }),
    todo('Pet license', 1, 'years', { askDate: true, show: 14, on: false, aka: ['Pet licence'], line: 'Every year, where your town needs one' }),
  ], goes: ['movement'] },
  { key: 'kids', side: 'task', name: 'Kids and school', good: 'Parents of school-age kids.', askName: 'child', about: 'Add your child’s name if you like. Common timings, not advice: ask your child’s doctor.', items: [
    todo('Well-child checkup', 1, 'years', { askDate: true, needDate: true, show: 14, cal: 'booked' }),
    todo('Back-to-school shopping', 1, 'years', { askDate: true, show: 7, suggest: '08-01', until: '08-25', on: false, line: 'Every year, about 3 weeks before school starts' }),
    // m4.25 (F21, F22): renamed, old names in `aka`. Not plain "Dentist": the name check is board-wide,
    // so that would read "Already on your board" whenever your own Dentist task is there.
    todo('Child’s dentist', 6, 'months', { askDate: true, needDate: true, show: 7, cal: 'booked', on: false, aka: ['Kids’ dentist'] }),
    todo('School forms and fees', 1, 'years', { askDate: true, show: 7, cal: 'allday', on: false }),
    todo('Update school contacts', 1, 'years', { askDate: true, show: 0, on: false, aka: ['Update emergency contacts and pickup list'] }),
    todo('Plan summer camp or care', 1, 'years', { askDate: true, show: 7, suggest: '02-01', until: '04-30', on: false, line: 'Every year. Sign-ups fill early.' }),
  ] },
  { key: 'paperwork', side: 'task', name: 'Paperwork and renewals', good: 'The rare things with real deadlines.', askName: 'who', about: 'Tell each one when it expires; the task comes early enough to renew.', items: [
    todo('Driver’s license', 1, 'years', { askDate: true, expires: 1, find: 'Find my driver’s license expiry date', once: true, show: 14, cal: 'allday', aka: ['Driver’s licence'], line: 'Once. The task comes a month before it expires.' }),
    todo('Home or renter’s insurance', 1, 'years', { askDate: true, show: 14, cal: 'allday', aka: ['Renter’s insurance renewal', 'Check renter’s insurance'] }),
    todo('Passport', 1, 'years', { askDate: true, expires: 9, find: 'Find my passport expiry date', once: true, show: 14, cal: 'allday', on: false, line: 'Once. The task comes 9 months before it expires: many countries want 6 months left.' }),
    todo('Health plan sign-up', 1, 'years', { askDate: true, show: 14, cal: 'allday', suggest: '11-01', until: '12-15', on: false, line: 'Every year. In the US often November; check your dates.' }),
    todo('Back up phone photos', 3, 'months', { askDate: true, show: 0, on: false }),
    todo('Make or review a will', 3, 'years', { askDate: true, show: 7, on: false, aka: ['Review will and beneficiaries'] }),
  ] },
  // m4.25 (pack sweep P1, quick version): one item per person, none ticked. Each becomes a yearly Date;
  // `show` is its reminder (0 = none). "Parent’s birthday" isn't an `aka`: Mom and Dad are other people.
  { key: 'dates', side: 'task', name: 'Birthdays and dates', good: 'Anyone who has ever missed a birthday.', about: 'Each comes back every year. Nothing is added until you give it a date.', oneDate: true, items: [
    todo('My birthday', 1, 'years', { askDate: true, mustDate: true, asDate: true, show: 0, cal: 'allday', on: false }),
    todo('Partner’s birthday', 1, 'years', { askDate: true, mustDate: true, asDate: true, show: 7, cal: 'allday', on: false }),
    todo('Mom’s birthday', 1, 'years', { askDate: true, mustDate: true, asDate: true, show: 7, cal: 'allday', on: false }),
    todo('Dad’s birthday', 1, 'years', { askDate: true, mustDate: true, asDate: true, show: 7, cal: 'allday', on: false }),
    todo('Our anniversary', 1, 'years', { askDate: true, mustDate: true, asDate: true, show: 7, cal: 'allday', on: false, aka: ['Anniversary'] }),
    todo('Child’s birthday', 1, 'years', { askDate: true, mustDate: true, asDate: true, show: 14, cal: 'allday', on: false }),
  ], goes: ['people'] },
  { key: 'filters', side: 'task', name: 'Appliances and filters', good: 'Anyone who wants their machines to last.', about: 'Filters and cleaning cycles. Typical timings: check your manual.', items: [
    todo('Clean dishwasher filter', 1, 'months', { askDate: true, show: 0 }),
    todo('Run washing-machine clean cycle', 1, 'months', { askDate: true, show: 0 }),
    todo('Replace fridge water filter', 6, 'months', { askDate: true, show: 3 }),
    todo('Clean range-hood filter', 3, 'months', { askDate: true, show: 0, on: false }),
    todo('Replace fridge air filter', 6, 'months', { askDate: true, show: 3, on: false }),
    todo('Clean vacuum filter', 3, 'months', { askDate: true, show: 0, on: false }),
    todo('Replace water-pitcher filter', 2, 'months', { askDate: true, show: 3, on: false }),
  ] },
];
/** The starter packs. The older test-only wording (CLASSIC) keeps the earlier packs. */
export const PACKS = CLASSIC ? OLD_PACKS : NEW_PACKS;
/** An older pack key that now lives in another pack ("checkups" joined "appointments"). */
export const PACK_ALIASES = { checkups: 'appointments' };
export const packByKey = k => PACKS.find(p => p.key === k) || PACKS.find(p => p.key === PACK_ALIASES[k]) || null;
/** At most this many items are ticked for you in one pack (the starter-pack plan, E). */
export const MAX_TICKED = 3;

/** The build-up targets an item offers at a level: only those above its starting goal. Each has a plain label. */
export function buildChoices(item, level = DEFAULT_LEVEL) {
  if (item.kind !== 'row' || !Array.isArray(item.build)) return [];
  const r = itemRule(item, level);
  return item.build.filter(b => b.target > goalOf(r)).map(b => ({ target: b.target, label: b.label || `${b.target} ${unitWord(r.unit, b.target)} a day` }));
}

/** The rule an item uses at a level (items without levels ignore it). */
export function itemRule(item, level = DEFAULT_LEVEL) {
  if (item.kind !== 'row') return null;
  return normalizeRule(item.levels ? (item.levels[level] || item.levels[DEFAULT_LEVEL]) : item.rule);
}

/** "50 reps each day", "3 separate days each week", "Once each month", "To-do · again 6 weeks after it’s done". */
export function itemLine(item, level = DEFAULT_LEVEL, rowCount = 0, stepNames = null) {
  // m4.27 (fresh-eyes note): the routine names its steps ("Squats, Push-ups, Plank").
  // m4.31: one ticked step reads "1 step", not "1 steps".
  if (item.kind === 'routine') { const n = rowCount || item.rowNames.length; return `Routine · ${n} ${n === 1 ? 'step' : 'steps'} in order` + (!CLASSIC && Array.isArray(stepNames) && stepNames.length ? `: ${stepNames.join(', ')}` : ''); }
  if (item.kind === 'todo') {
    // m4.25 (pack sweep P3): the words say what really happens. A Date comes back on its day; a dated
    // task keeps its day (as Calendar does); only one that counts from when it's done says "after".
    if (!CLASSIC && item.asDate) return `Date · every year on its day · ${item.show > 0 ? `reminder ${item.show % 7 === 0 ? (item.show === 7 ? 'a week' : `${item.show / 7} weeks`) : `${item.show} days`} before` : 'no reminder'}`;
    if (item.line && !CLASSIC) return `Task · ${item.line}`;
    const about = item.repeat.unit === 'weeks' && ABOUT[item.repeat.every] ? ` (${ABOUT[item.repeat.every]})` : '';
    if (!CLASSIC && item.askDate && !item.after) {
      const { every, unit } = item.repeat;
      const each = every === 1 ? `every ${unit.replace(/s$/, '')}` : `every ${every} ${unit}`;
      // m4.27 (fresh-eyes 1): a bill keeps its due day; any other job says honestly what happens without a date.
      if (item.dueDay) return `Task · ${each}, on its ${item.dueDay.toLowerCase()}`;
      if (item.needDate) return `Task · ${each}, from the visit you book`;
      return `Task · ${each}, ${unit === 'months' || unit === 'years' ? 'from the date you pick, or from when you do it' : 'on the same day'}`;
    }
    return `${CLASSIC ? 'To-do' : 'Task'} · ${repeatText(item.repeat).replace(/^A/, 'a').replace(' after', `${about} after`)}`;
  }
  if (item.line) return item.line;
  const r = itemRule(item, level);
  const goal = goalOf(r);
  if (!CLASSIC) return plainAmount(r) + (item.tip ? ` · ${item.tip}` : '');
  if (isChecklist(r)) return `Checklist ${PERIODS[r.period].every}: ${r.items.map(i => i.name).join(', ')}`;
  const amount = r.counting === 'distinct-day' ? `${goal} separate ${unitWord('days', goal)}` : `${goal} ${unitWord(r.unit, goal)}`;
  return `${amount} ${PERIODS[r.period].every}` + (item.tip && !CLASSIC ? ` · ${item.tip}` : '');
}

/**
 * m4.27 (fresh-eyes review, PM decision 6): everyday words for a habit's amount: "Once a day",
 * "Twice a week", "3 times a week", "2 days a week", "10 minutes a day", "Checklist every day: …".
 */
export function plainAmount(r) {
  const per = PERIODS[r.period] ? PERIODS[r.period].word : r.period;
  const goal = goalOf(r);
  if (isChecklist(r)) return `Checklist every ${per}: ${r.items.map(i => i.name).join(', ')}`;
  if (r.counting === 'distinct-day') return `${goal === 1 ? 'One day' : `${goal} days`} a ${per}`;
  if (r.unit === 'times') return `${goal === 1 ? 'Once' : goal === 2 ? 'Twice' : `${goal} times`} a ${per}`;
  return `${goal} ${unitWord(r.unit, goal)} a ${per}`;
}

/** Problems in the pack data itself; empty when every pack is sound. Used by the tests. */
export function checkPacks(packs = PACKS) {
  const problems = [];
  const keys = new Set();
  for (const p of packs) {
    if (!p.key || keys.has(p.key)) problems.push(`pack key ${p.key}`);
    keys.add(p.key);
    const names = new Set();
    const rowNames = new Set(p.items.filter(i => i.kind === 'row').map(i => i.name));
    for (const it of p.items) {
      const where = `${p.name} › ${it.name}`;
      if (it.aka !== undefined && !(Array.isArray(it.aka) && it.aka.length && it.aka.every(n => typeof n === 'string' && n.trim()))) problems.push(`${where}: aka`);
      if (names.has(it.kind + ':' + it.name.toLowerCase())) problems.push(`${where}: repeated`);
      names.add(it.kind + ':' + it.name.toLowerCase());
      if (it.kind === 'row') {
        for (const lv of it.levels ? LEVELS.map(l => l[0]) : [DEFAULT_LEVEL]) {
          if (it.levels && !it.levels[lv]) problems.push(`${where}: no ${lv} level`);
          for (const x of validateRule(itemRule(it, lv))) problems.push(`${where} (${lv}): ${x}`);
        }
        for (const x of validateRowMeta(it)) problems.push(`${where}: ${x}`);
        if (it.instead !== undefined && !(Array.isArray(it.instead) && it.instead.length && it.instead.every(n => typeof n === 'string' && n))) problems.push(`${where}: instead`);
        if (it.build !== undefined && !(Array.isArray(it.build) && it.build.length && it.build.every(b => Number.isInteger(b.target) && b.target > goalOf(itemRule(it, DEFAULT_LEVEL)) && b.target <= 100000))) problems.push(`${where}: build targets`);
      } else if (it.kind === 'todo') {
        if (!it.name.trim() || it.name.length > MAX_TODO_TITLE) problems.push(`${where}: title`);
        if (!it.repeat || validateRepeat(it.repeat).length) problems.push(`${where}: repeat`);
        if (it.cal !== undefined && it.cal !== 'allday' && it.cal !== 'booked') problems.push(`${where}: cal`);
        if (it.expires !== undefined && !(Number.isInteger(it.expires) && it.expires >= 1 && it.expires <= 24)) problems.push(`${where}: expires`);
        if (it.expires && it.since) problems.push(`${where}: expires and since`);
        if ((it.since || it.expires || it.mustDate) && !it.askDate) problems.push(`${where}: needs a date box`);
        if (it.suggest !== undefined && !(typeof it.suggest === 'string' && /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d)$/.test(it.suggest))) problems.push(`${where}: suggest`);
        if (it.note !== undefined && !(typeof it.note === 'string' && it.note.trim() && it.note.length <= 300)) problems.push(`${where}: note`);
        // m4.27: a season's last day comes after its usual day, in the same year; a due day is a fixed day (never "after").
        if (it.until !== undefined && !(it.suggest && /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(it.until) && it.until > it.suggest)) problems.push(`${where}: until`);
        // m4.31: a renewal's "find it" task title; a date-box name (`by`), and a needed one only with a box.
        if (it.find !== undefined && !(it.expires && typeof it.find === 'string' && it.find.trim() && it.find.length <= MAX_TODO_TITLE - 12)) problems.push(`${where}: find`);
        if (it.by !== undefined && !(typeof it.by === 'string' && it.by.trim() && it.askDate && !it.after)) problems.push(`${where}: by`);
        if (it.needBy && !it.by) problems.push(`${where}: needBy`);
        if (it.dueDay !== undefined && !(typeof it.dueDay === 'string' && it.dueDay.trim() && it.askDate && !it.after && !it.mustDate && !it.needDate && !it.expires && !it.since)) problems.push(`${where}: due day`);
        // m4.25: a pack Date is a yearly day with a date box and a whole-day reminder (0 = none).
        // m4.26 (Reviewer m4.25 finding 4): the reminder must be one a Date can save (HEADS_UP: 0, 7 or 14).
        if (it.asDate && !(it.mustDate && it.repeat.every === 1 && it.repeat.unit === 'years' && HEADS_UP.includes(it.show))) problems.push(`${where}: date`);
      } else if (it.kind === 'routine') {
        if (!it.name.trim() || it.name.length > 40) problems.push(`${where}: routine name`);
        if (!it.rowNames.length || it.rowNames.some(n => !rowNames.has(n))) problems.push(hw`${where}: routine rows`);
      } else problems.push(`${where}: kind`);
      if (it.nudge !== undefined) {
        const other = packs.find(x => x.key === it.nudge.pack);
        if (it.kind !== 'row' || !other || !other.items.some(x => x.kind === 'todo' && x.name === it.nudge.item) || !it.nudge.ask) problems.push(`${where}: nudge`);
      }
      // m4.26: "Add another" is for a task with no name box, so the two never stack ("Rent for Sam (Visa)").
      if (it.another && (it.kind !== 'todo' || p.askName || it.name.length > MAX_TODO_TITLE - 4)) problems.push(`${where}: another`);
    }
    if (p.askName !== undefined && !['pet', 'child', 'who', 'car'].includes(p.askName)) problems.push(`${p.name}: askName`);
    // R3-G2 W1: a typed habit has its words and a sound rule, and only on the habit side.
    if (p.own !== undefined && !(p.side === 'habit' && p.own && typeof p.own.label === 'string' && p.own.label.trim() && typeof p.own.placeholder === 'string' && !validateRule(p.own.rule).length)) problems.push(`${p.name}: own`);
    if (p.goes !== undefined && !(Array.isArray(p.goes) && p.goes.every(k => packs.some(x => x.key === k) && k !== p.key))) problems.push(`${p.name}: goes`);
  }
  return problems;
}

/**
 * How names are matched: trimmed, lower-cased, and a curly ’ (or ‘ ʼ) read as a straight '
 * (m4.26, Reviewer m4.25 finding 3: "Mom's birthday" typed on a PC is the pack's "Mom’s birthday").
 * Matching only: nothing stored is changed.
 */
export const nameKey = name => String(name).trim().toLowerCase().replace(/[‘’ʼ]/g, "'");
const key = nameKey;

/**
 * m4.31 (Recheck 3, 4): the pack item with a due day (a bill, Trash night) that a task on the board came
 * from, found by its name, an old name (`aka`), or a name with which one in brackets ("Credit card (Chase)").
 * Names only: nothing is stored on the task.
 */
export function dueDayItemFor(name) {
  if (CLASSIC || !name) return null;
  const k = key(name), base = key(String(name).replace(/\s*\([^()]*\)\s*$/, ''));
  for (const p of PACKS) for (const it of p.items) {
    if (it.kind !== 'todo' || !it.dueDay) continue;
    const names = [it.name, ...(it.aka || [])].map(key);
    if (names.includes(k) || names.includes(base)) return { pack: p.key, item: it };
  }
  return null;
}
/** m4.31 (Recheck 4): true for a task that is one of the Bills and money pack's bills. */
export const isBillTask = name => { const f = dueDayItemFor(name); return !!(f && f.pack === 'bills'); };

/**
 * What is already on a board, by lower-cased name: active rows, open to-dos, and routines.
 * A finished or removed to-do does not count, so its pack item can be added again.
 */
export function onBoard(rows, events, routines, dates) {
  const undone = undoneIds(events);
  const logged = new Set(events.filter(e => e.type === 'log' && !undone.has(e.id)).map(e => e.rowId));
  return {
    rows: new Map(rows.filter(r => !r.archived && !r.todo).map(r => [key(r.name), r.id])),
    todos: new Set(rows.filter(r => !r.archived && r.todo && !logged.has(r.id)).map(r => key(r.name))),
    routines: new Set((Array.isArray(routines) ? routines : []).map(r => key(r.name))),
    // m4.25 (pack sweep F06): the titles in Dates, read only, so a birthday already there isn't offered again.
    dates: new Set((Array.isArray(dates) ? dates : []).filter(d => d && typeof d.title === 'string').map(d => key(d.title))),
  };
}
const allNames = item => [item.name, ...(Array.isArray(item.aka) ? item.aka : [])];
/**
 * Where an item already is on the board: 'same' (the same kind), 'habit' or 'task' (the other side),
 * or null. Starter packs (m4.13, build B): a job is the same job whether it was added as a habit or
 * a task, so "Replace air filter" kept as a habit is not offered again as a task. The older wording
 * (CLASSIC) checks the same kind only.
 */
export function whereOnBoard(item, have) {
  const names = allNames(item).map(key);
  if (names.some(n => item.kind === 'row' ? have.rows.has(n) : item.kind === 'todo' ? have.todos.has(n) : have.routines.has(n))) return 'same';
  if (CLASSIC) return null;
  // m4.25 (F06): a birthday or anniversary already in Dates.
  if (item.asDate && have.dates && names.some(n => have.dates.has(n))) return 'date';
  if (item.kind === 'todo' && names.some(n => have.rows.has(n))) return 'habit';
  if (item.kind === 'row' && names.some(n => have.todos.has(n))) return 'task';
  return null;
}
export const isOnBoard = (item, have) => whereOnBoard(item, have) !== null;

/** R3-G2 W1: how long a typed habit's whole name may be ("Less " included). */
export const MAX_OWN = 40;
/** "soda" → "Less soda"; words that already say it ("No soda", "Fewer sweets", "Cut back on…") are kept as typed. */
export function ownName(typed) {
  const t = String(typed || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const said = /^(less|low|no|fewer|cut|cutting|limit|skip|stop|quit|reduce)\b/i.test(t) || /-free\b/i.test(t);
  return (said ? t.charAt(0).toUpperCase() + t.slice(1) : `Less ${t}`).slice(0, MAX_OWN);
}
/**
 * Reviewer g437 L-1 (PM 12-07): typed text that is only the "cutting back" words ("less", "cut back on", "no")
 * names nothing to cut back, so it is not added as a habit called "Less".
 */
const LEAD_ONLY = /^(less|low|no|fewer|cut|cutting|limit|skip|stop|quit|reduce)( back)?( on| down( on)?)?$/i;
export const OWN_HINT = 'Type what you’re cutting back, such as soda';
/** The gentle hint for lead-words-only text, or '' (text that names something, or nothing typed). */
export function ownHint(typed) {
  const t = String(typed || '').replace(/[.,!?:;…]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t && LEAD_ONLY.test(t) ? OWN_HINT : '';
}
/**
 * R3-G2 W1 (John, 2026-12-07): a pack's typed habit (Cutting back's "Your own"): the row it adds ({row}), what
 * stops it ({wait}), or null when nothing is typed. A name already on the board (as a habit or a task) or
 * ticked above is never added twice, whatever the pack once called it.
 */
export function ownRow(pack, typed, have, sel = { rows: [] }) {
  if (CLASSIC || !pack || !pack.own) return null;
  const name = ownName(typed);
  if (!name) return null;
  if (ownHint(typed)) return { wait: OWN_HINT };
  const where = whereOnBoard({ kind: 'row', name }, have);
  if (where === 'task') return { wait: `“${name}” is already on your board as a task` };
  if (where) return { wait: `“${name}” is already on your board` };
  if (sel.rows.some(r => allNames(r).map(key).includes(key(name)))) return { wait: `“${name}” is ticked above already` };
  return { row: { name, category: 'Habits', subgroup: null, rule: { ...pack.own.rule } } };
}
/**
 * True when the board already has this item in an earlier form: the separate rows a previous
 * version of the pack added (`instead`). The item is then offered unticked, with a note, so
 * nobody ends up with the same thing twice without choosing to.
 */
export const hasSeparate = (item, have) => Array.isArray(item.instead) && item.instead.some(n => have.rows.has(key(n)));

/** What to say after a pack added routines while the Routines feature is switched off. */
export function routinesOffNote(count) {
  if (!count) return '';
  return ` Routines are switched off in Settings, so the new ${count === 1 ? 'routine stays' : 'routines stay'} hidden until you switch them on.`;
}

/**
 * Turns the ticked items of a pack into what the store saves: {rows, todos, routines}.
 * `ticked` is a set of item names per kind ("row:Push-ups"); `dates` maps a to-do name to a
 * chosen date. Items already on the board are left out here; the store checks again as it saves.
 */
/**
 * m4.14 (J, for Seasonal and taxes): the next date on or after `today` with an item's suggested
 * month and day ("10-15"), or null. It only fills the date box; it can be changed or cleared.
 */
export function suggestedDate(item, today) {
  if (!item || typeof item.suggest !== 'string' || !/^\d{2}-\d{2}$/.test(item.suggest) || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return null;
  // m4.27 (fresh-eyes 2): this season when it is still on (`until`); the older wording keeps next year's day.
  if (!CLASSIC) return seasonDate(item.suggest, item.until, today);
  const year = Number(today.slice(0, 4));
  const date = `${year}-${item.suggest}`;
  return date >= today ? date : `${year + 1}-${item.suggest}`;
}

/**
 * m4.14 (G): the packs a pack "goes well with", leaving out any whose every item is already on the
 * board (or that this build doesn't have yet).
 */
export function goesWith(pack, have) {
  if (CLASSIC || !pack || !Array.isArray(pack.goes)) return [];
  return pack.goes.map(packByKey).filter(p => p && p !== pack && p.items.some(it => !isOnBoard(it, have)));
}

/**
 * m4.14 (G): the one follow-up offered after a pack is added, for the pairs marked "nudge":
 * {ask, pack, item} for the first added habit whose partner task is not on the board yet.
 */
export function packNudge(pack, addedNames, have) {
  if (CLASSIC || !pack) return null;
  const added = new Set(addedNames.map(key));
  for (const it of pack.items) {
    if (!it.nudge || !added.has(key(it.name))) continue;
    const other = packByKey(it.nudge.pack);
    const item = other && other.items.find(x => x.name === it.nudge.item);
    if (item && !isOnBoard(item, have)) return { ask: it.nudge.ask, pack: other, item };
  }
  return null;
}

// ---------- m4.15 (H, I): expiry dates and a pet's or child's name ----------
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2027-03-31" moved by n months (negative = earlier), the day clamped to the month's end. */
export function shiftMonths(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const t = y * 12 + (m - 1) + n, yy = Math.floor(t / 12), mm = t % 12 + 1;
  const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  return `${yy}-${String(mm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
/** "Mar 3, 2027". */
export const shortDate = date => { const [y, m, d] = date.split('-').map(Number); return `${MONTHS[m - 1]} ${d}, ${y}`; };
/** The title with the pet's or child's name ("Vet checkup for Biscuit"); the plain title without one. */
export const namedTitle = (item, who) => (who && who.trim() ? `${item.name} for ${who.trim()}`.slice(0, MAX_TODO_TITLE) : item.name);
/** How long a name may be (it becomes part of each task's title). */
export const MAX_WHO = 30;
/**
 * The item as it would be added under a name ("Dentist for Sam"). Its older names carry the same name
 * (m4.25: "Pet licence for Biscuit"), so a rename never doubles a task. Without a name, the item itself.
 */
export const namedItem = (it, who) => (who && who.trim()
  ? { ...it, name: namedTitle(it, who), aka: Array.isArray(it.aka) ? it.aka.map(a => namedTitle({ name: a }, who)) : undefined, base: it.name, ...(it.find ? { find: namedTitle({ name: it.find }, who) } : {}) } : it);
/**
 * m4.26 (pack sweep P2, Bills): "Add another" for a bill already on the board: the same task with
 * which one in brackets ("Credit card (Chase)"), or null when there is nothing to add yet.
 */
export const anotherTitle = (item, which) => (which && which.trim() ? `${item.name} (${which.trim()})`.slice(0, MAX_TODO_TITLE) : null);
export const MAX_WHICH = 30;
/**
 * The task's own date for what was typed in the date box: an expiry date gives the day `expires`
 * months before it (never before today); an install date (`since`) gives the day one repeat later;
 * anything else is the date itself.
 */
export function packDue(item, typed, today) {
  if (!typed) return null;
  if (item.expires) { const d = shiftMonths(typed, -item.expires); return today && d < today ? today : d; }
  if (item.since) {
    let d = item.repeat.unit === 'years' ? shiftMonths(typed, 12 * item.repeat.every) : item.repeat.unit === 'months' ? shiftMonths(typed, item.repeat.every) : typed;
    while (today && d < today && item.repeat.unit === 'years') d = shiftMonths(d, 12 * item.repeat.every);
    return d;
  }
  // A birthday may be typed with its birth year: the task goes on its next one.
  if (item.mustDate && today && item.repeat.unit === 'years') { let d = typed; while (d < today) d = shiftMonths(d, 12); return d; }
  return typed;
}

export function packSelection(pack, level, ticked, dates, have, builds = {}, times = {}, opts = {}) {
  // m4.15 (I): with a pet's or child's name, each title carries it, and the board is checked for that title.
  const who = !CLASSIC && pack.askName ? opts.who || '' : '';
  if (who.trim()) {
    const named = { ...pack, items: pack.items.map(it => namedItem(it, who)) };
    const key2 = it => `${it.kind}:${it.base}`;
    const sel = packSelection({ ...named, askName: null }, level, new Set(named.items.filter(it => ticked.has(key2(it))).map(it => `${it.kind}:${it.name}`)),
      Object.fromEntries(named.items.filter(it => dates && dates[it.base]).map(it => [it.name, dates[it.base]])), have, builds,
      Object.fromEntries(named.items.filter(it => times && times[it.base]).map(it => [it.name, times[it.base]])),
      // m4.31: "Not sure yet" follows the name too ("Driver’s license for Sam").
      { ...opts, who: '', unsure: Object.fromEntries(named.items.filter(it => opts.unsure && opts.unsure[it.base]).map(it => [it.name, true])) });
    return sel;
  }
  const want = it => ticked.has(`${it.kind}:${it.name}`) && !isOnBoard(it, have)
    // m4.15: a birthday needs its date; without one nothing is added.
    && (!it.mustDate || CLASSIC || !!(dates && dates[it.name]))
    // m4.27 (fresh-eyes 1): a bill needs its due day, unless "Not sure yet" was chosen for it (`opts.unsure`).
    && (!it.dueDay || CLASSIC || !!(dates && dates[it.name]) || !!(opts.unsure && opts.unsure[it.name]))
    // m4.31 (Codex fresh eyes 2, PM): a renewal needs its expiry, or "Not sure yet" (which adds a task to find it).
    && (!it.expires || CLASSIC || !!(dates && dates[it.name]) || !!(opts.unsure && opts.unsure[it.name]))
    // m4.31: a return needs its last day.
    && (!it.needBy || CLASSIC || !!(dates && dates[it.name]));
  // m4.31: "Not sure yet" on a renewal adds "Find my … expiry date", dated a week from today, never an undated renewal.
  const findIt = it => !CLASSIC && it.expires && it.find && !(dates && dates[it.name]) && opts.unsure && opts.unsure[it.name];
  // A build-up target is added only when it is one the item offers at this level.
  const plan = it => (buildChoices(it, level).some(b => b.target === builds[it.name]) ? { plan: builds[it.name] } : {});
  return {
    // `aka` goes to the store too, so it checks every name the job has gone by, on both sides.
    rows: pack.items.filter(it => it.kind === 'row' && want(it)).map(it => ({ name: it.name, category: it.category, subgroup: it.subgroup || null, rule: itemRule(it, level), ...(it.when ? { when: it.when } : {}), ...(it.opensWeek ? { opensWeek: true } : {}), ...plan(it), ...(it.aka ? { aka: [...it.aka] } : {}) })),
    // A visit (dentist, haircut) is added once its next date is picked: without one it would sit in
    // today's list and look due now. Home jobs may stay undated.
    // Codex demo 3 (m4.11): a visit ticked without a date is added as a one-off "Book …" task with no date
    // (under Anytime); once it is booked, its date goes on that task.
    todos: pack.items.filter(it => it.kind === 'todo' && want(it) && (!it.needDate || (dates && dates[it.name]) || !CLASSIC)).map(it => findIt(it)
      ? { name: it.find, repeat: null, due: opts.today ? { date: addDaysKey(opts.today, 7), time: null } : null, showDays: 7 }
      : (it.needDate && !(dates && dates[it.name])
      ? { name: bookName(it.name), due: null }
      : { name: it.name,
        // m4.15 (H): a once-only renewal (a licence, a passport) has no repeat.
        repeat: it.once && !CLASSIC ? null : { ...it.repeat, ...(it.after ? { after: true } : {}) },
        // m4.14 (C): a pickup day may carry a time ("7 PM"); a time needs a date.
        due: dates && dates[it.name] ? { date: CLASSIC ? dates[it.name] : packDue(it, dates[it.name], opts.today), time: (it.askTime && times && /^\d{2}:\d{2}$/.test(times[it.name] || '') ? times[it.name] : null) } : null,
        ...(Number.isInteger(it.show) ? { showDays: it.show } : {}), ...(it.aka ? { aka: [...it.aka] } : {}),
        // m4.15 (H): the note says the real deadline ("Expires Mar 3, 2027").
        ...(!CLASSIC && (it.note || (it.expires && dates && dates[it.name])) ? { note: [it.expires && dates && dates[it.name] ? `Expires ${shortDate(dates[it.name])}` : '', it.note || ''].filter(Boolean).join('. ') } : {}) })),
    routines: pack.items.filter(it => it.kind === 'routine' && want(it)).map(it => ({ name: it.name, rowNames: [...it.rowNames] })),
  };
}

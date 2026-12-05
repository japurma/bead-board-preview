// Starter rows from the project plan. Every field is editable after it is added.
// Workouts repeat daily; walking counts separate days in a week; laundry allows several logs a day.
import { CLASSIC } from './words.js';

const daily = (beads, perBead, unit) => ({ beads, perBead, unit, period: 'day', counting: 'any' });
const OLD_STARTERS = [
  { key: 'push-ups', name: 'Push-ups', category: 'Workouts', subgroup: 'Upper body', rule: daily(10, 5, 'reps') },
  { key: 'pull-ups', name: 'Pull-ups', category: 'Workouts', subgroup: 'Upper body', rule: daily(5, 2, 'reps') },
  { key: 'chin-ups', name: 'Chin-ups', category: 'Workouts', subgroup: 'Upper body', rule: daily(5, 2, 'reps') },
  { key: 'bicep-curls', name: 'Bicep curls', category: 'Workouts', subgroup: 'Upper body', rule: daily(6, 5, 'reps-per-side') },
  { key: 'hammer-curls', name: 'Hammer curls', category: 'Workouts', subgroup: 'Upper body', rule: daily(6, 5, 'reps-per-side') },
  { key: 'arnold-curls', name: 'Arnold curls', category: 'Workouts', subgroup: 'Upper body', rule: daily(6, 5, 'reps-per-side') },
  { key: 'forward-lifts', name: 'Forward lifts', category: 'Workouts', subgroup: 'Upper body', rule: daily(6, 5, 'reps') },
  { key: 'shoulder-lifts', name: 'Shoulder lifts', category: 'Workouts', subgroup: 'Upper body', rule: daily(6, 5, 'reps') },
  { key: 'squats', name: 'Squats', category: 'Workouts', subgroup: 'Lower body', rule: daily(10, 5, 'reps') },
  { key: 'lunges', name: 'Lunges', category: 'Workouts', subgroup: 'Lower body', rule: daily(6, 5, 'reps-per-side') },
  { key: 'calf-raises', name: 'Calf raises', category: 'Workouts', subgroup: 'Lower body', rule: daily(5, 10, 'reps') },
  { key: 'bicycle-crunches', name: 'Bicycle crunches', category: 'Workouts', subgroup: 'Core', rule: daily(6, 5, 'reps-per-side') },
  { key: 'jumping-jacks', name: 'Jumping jacks', category: 'Workouts', subgroup: 'Full body', rule: daily(5, 10, 'reps') },
  { key: 'stretching', name: 'Stretching', category: 'Habits', subgroup: null, rule: daily(1, 1, 'times') },
  { key: 'walking', name: 'Walking', category: 'Habits', subgroup: null, rule: { beads: 3, perBead: 1, unit: 'days', period: 'week', counting: 'distinct-day' } },
  { key: 'laundry', name: 'Laundry', category: 'Household', subgroup: null, rule: { beads: 3, perBead: 1, unit: 'times', period: 'week', counting: 'any' } },
  { key: 'houseplants', name: 'Water houseplants', category: 'Household', subgroup: null, rule: { beads: 1, perBead: 1, unit: 'times', period: 'week', counting: 'any' } },
  { key: 'air-filter', name: 'Replace air filter', category: 'Household', subgroup: null, rule: { beads: 1, perBead: 1, unit: 'times', period: 'quarter', counting: 'any' } },
];

// m4.27 (fresh-eyes 6, PM decision 5): the "Add a habit" sheet. A handful of moves that need no equipment,
// with Get stronger's "Just starting" numbers, then everyday habits. Names match the starter packs, so one
// already on the board says "(on your board)" here too.
const NEW_STARTERS = [
  { key: 'push-ups', name: 'Push-ups', category: 'Workouts', subgroup: 'Upper body', rule: daily(2, 5, 'reps') },
  { key: 'squats', name: 'Squats', category: 'Workouts', subgroup: 'Lower body', rule: daily(2, 10, 'reps') },
  { key: 'lunges', name: 'Lunges', category: 'Workouts', subgroup: 'Lower body', rule: daily(2, 5, 'reps-per-side') },
  { key: 'plank', name: 'Plank (30-second hold)', category: 'Workouts', subgroup: 'Core', rule: daily(1, 1, 'times') },
  { key: 'calf-raises', name: 'Calf raises', category: 'Workouts', subgroup: 'Lower body', rule: daily(2, 10, 'reps') },
  { key: 'jumping-jacks', name: 'Jumping jacks', category: 'Workouts', subgroup: 'Full body', rule: daily(2, 10, 'reps') },
  { key: 'water', name: 'Water (glasses)', category: 'Habits', subgroup: null, rule: daily(6, 1, 'times') },
  { key: 'reading', name: 'Reading', category: 'Habits', subgroup: null, rule: daily(1, 10, 'minutes') },
  { key: 'walking', name: 'Walking', category: 'Habits', subgroup: null, rule: { beads: 2, perBead: 1, unit: 'days', period: 'week', counting: 'distinct-day' } },
  { key: 'stretch', name: 'Stretch', category: 'Habits', subgroup: null, rule: daily(1, 1, 'times') },
  { key: 'journaling', name: 'Journaling', category: 'Habits', subgroup: null, rule: { beads: 3, perBead: 1, unit: 'days', period: 'week', counting: 'distinct-day' } },
  { key: 'bed-on-time', name: 'In bed on time', category: 'Habits', subgroup: null, rule: daily(1, 1, 'times') },
  { key: 'tidy', name: '10-minute tidy', category: 'Household', subgroup: null, rule: daily(1, 1, 'times') },
  { key: 'laundry', name: 'Laundry', category: 'Household', subgroup: null, rule: { beads: 3, perBead: 1, unit: 'times', period: 'week', counting: 'any' } },
  { key: 'houseplants', name: 'Water houseplants', category: 'Household', subgroup: null, rule: { beads: 1, perBead: 1, unit: 'times', period: 'week', counting: 'any' } },
];

/** The older test-only wording (CLASSIC) keeps the earlier list. */
export const STARTERS = CLASSIC ? OLD_STARTERS : NEW_STARTERS;

export const FIRST_STARTER = 'push-ups';

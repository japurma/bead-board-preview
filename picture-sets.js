// Bead picture sets as content packs (money plan item 3). A set is plain data: a key, a name, whether
// it needs Plus, and the pictures it holds, by key from pictures.js or as its own 16 x 16 pictures in
// the same shape. A new set is added here as data; nothing else in the app changes.
//
// Never lock data: a picture already chosen or finished stays shown whatever the sets say, because
// finished pictures are worked out from the logs and a chosen key is always looked up in the whole
// library (pictureByKey), not only in the sets on offer now.
import { PICTURES, PICTURE_SIZE, PICTURE_PALETTE } from './pictures.js';

export const PICTURE_SETS = [
  { key: 'starter', name: 'Starter pictures', plus: false, pictures: PICTURES.map(p => p.key) },
];

/** Problems with the sets (a unit test keeps this empty). */
export function checkPictureSets(sets = PICTURE_SETS) {
  const problems = [];
  const keys = new Set(PICTURES.map(p => p.key));
  const setKeys = new Set();
  const cellsOk = c => typeof c === 'string' && c.length === PICTURE_SIZE * PICTURE_SIZE && [...c].every(ch => parseInt(ch, 36) < PICTURE_PALETTE.length);
  for (const s of sets) {
    if (!s || typeof s.key !== 'string' || setKeys.has(s.key)) { problems.push(`set ${s && s.key}: missing or repeated key`); continue; }
    setKeys.add(s.key);
    if (typeof s.name !== 'string' || !s.name) problems.push(`set ${s.key}: no name`);
    if (typeof s.plus !== 'boolean') problems.push(`set ${s.key}: plus must be true or false`);
    for (const p of s.pictures || []) {
      if (typeof p === 'string') { if (!keys.has(p)) problems.push(`set ${s.key}: unknown picture ${p}`); continue; }
      if (!p || typeof p.key !== 'string' || keys.has(p.key) || typeof p.name !== 'string' || !cellsOk(p.cells)) problems.push(`set ${s.key}: damaged picture ${p && p.key}`);
      else keys.add(p.key);
    }
  }
  return problems;
}

/** Every picture any set knows, in order (the whole library). */
export function pictureLibrary(sets = PICTURE_SETS) {
  const out = [...PICTURES];
  const have = new Set(out.map(p => p.key));
  for (const s of sets) for (const p of s.pictures || []) if (typeof p === 'object' && p && !have.has(p.key)) { out.push(p); have.add(p.key); }
  return out;
}
/** The pictures on offer: the free sets, plus Plus sets when Plus is on. Order follows the library. */
export function availablePictures(plusOn, sets = PICTURE_SETS) {
  const on = new Set(sets.filter(s => !s.plus || plusOn).flatMap(s => (s.pictures || []).map(p => (typeof p === 'string' ? p : p.key))));
  return pictureLibrary(sets).filter(p => on.has(p.key));
}
export const pictureByKey = (key, sets = PICTURE_SETS) => pictureLibrary(sets).find(p => p.key === key) || null;

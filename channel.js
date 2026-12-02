// Which copy of the app this is. The two channels never share storage:
//   'production' is the real app. Its database and cache names must never change, because
//                people's boards live under them.
//   'preview'    is the public test copy of a new build. It uses a database and caches of its
//                own, so it cannot open, change or delete a real board even when both are
//                served from the same web address (one origin shares storage between pages).
// The preview copy is made by tools/build-preview.cjs, which rewrites the one line below (and
// the matching line in sw.js). Nothing else differs between the two.
export const CHANNEL = 'production';

const NAMES = {
  production: { db: 'bead-board', cachePrefix: 'bead-board-' },
  preview: { db: 'gemlet-preview', cachePrefix: 'gemlet-preview-' },
};
export const IS_PREVIEW = CHANNEL === 'preview';
export const DB_NAME = NAMES[CHANNEL].db;
export const CACHE_PREFIX = NAMES[CHANNEL].cachePrefix;
export const CHANNEL_NAMES = NAMES;

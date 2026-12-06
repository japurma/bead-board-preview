'use strict';
// Service worker: caches the app shell so the board opens offline.
// Bump VERSION with every release so phones pick up the new files.
//
// CHANNEL matches channel.js. The preview copy of the app has caches of its own
// ("gemlet-preview-…"), and each channel only ever reads and deletes caches with its own
// prefix, so a preview build cannot touch the real app's offline files (or the other way
// round) even when both are served from the same web address.
const CHANNEL = 'production';
const VERSION = 'm4.32-2026-12-05.1';
const PREFIX = CHANNEL === 'preview' ? 'gemlet-preview-' : 'bead-board-';
const CACHE = PREFIX + VERSION;
const SHELL = [
  './', './index.html', './styles.css', './cozy.css', './tide.css', './app.js', './tide.js', './model.js', './calendar.js', './store.js', './templates.js', './backup.js', './rewards.js', './extras.js', './boardkeys.js', './dates.js', './lists.js', './weekahead.js', './goals.js', './ics.js', './todos.js', './packs.js', './pictures.js', './picture-sets.js', './plus.js', './first-picture.js', './plan.js',
  './channel.js', './words.js', './sample.js',
  './manifest.webmanifest', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png',
  // Art for the new look (made by tools/make-art.cjs).
  './art/badge-beads-250.webp', './art/badge-beads-50.webp', './art/badge-comeback.webp', './art/badge-days-30.webp', './art/badge-days-7.webp', './art/badge-first-log.webp', './art/badge-goal-1.webp', './art/badge-goal-10.webp', './art/badge-goal-50.webp', './art/badge-jar-1.webp', './art/badge-locked.webp', './art/badge-logs-10.webp', './art/badge-logs-100.webp', './art/badge-week-1.webp', './art/badge-week-4.webp', './art/empty-alldone.webp', './art/empty-board.webp', './art/jar-back.webp', './art/jar-front.webp', './art/jar-small-amber.webp', './art/jar-small-blue.webp', './art/jar-small-empty.webp', './art/jar-small-green.webp', './art/jar-small-rose.webp', './art/jar-small-teal.webp', './art/jar-small-violet.webp', './art/lantern-lit.webp', './art/lantern-rest.webp', './art/lantern-unlit.webp', './art/room-day.webp', './art/room-evening.webp', './art/shelf.webp', './art/sky-day.webp', './art/sky-evening.webp', './art/spot-apartment.webp', './art/spot-appointments.webp', './art/spot-blank.webp', './art/spot-calm.webp', './art/spot-checkups.webp', './art/spot-filters.webp', './art/spot-healthbasics.webp', './art/spot-home.webp', './art/spot-house.webp', './art/spot-household.webp', './art/spot-moving.webp', './art/spot-skincare.webp', './art/spot-strength.webp', './art/spot-todos.webp',
  // m4.24: painted spots and date icons (Tidepool batch 2, AI-made), copied as delivered.
  './art/icon-anniversary.webp', './art/icon-birthday.webp', './art/icon-christmas.webp', './art/icon-event.webp', './art/icon-fathers.webp', './art/icon-halloween.webp', './art/icon-july4.webp', './art/icon-mothers.webp', './art/icon-newyear.webp', './art/icon-thanksgiving.webp', './art/icon-trip.webp', './art/icon-valentines.webp', './art/spot-bills.webp', './art/spot-car.webp', './art/spot-dates.webp', './art/spot-eat.webp', './art/spot-goals.webp', './art/spot-kids.webp', './art/spot-lessphone.webp', './art/spot-lists.webp', './art/spot-paperwork.webp', './art/spot-people.webp', './art/spot-pets.webp', './art/spot-planweek.webp', './art/spot-seasonal.webp', './art/spot-sleep.webp', './art/spot-weekahead.webp', './art/spot-weekly.webp',
  // Painted Tidepool art (made by tools/make-tide-art.cjs).
  './art/tide/cove-day.webp', './art/tide/cove-dusk.webp', './art/tide/jar-back.webp', './art/tide/jar-front.webp', './art/tide/jar-small-1.webp', './art/tide/jar-small-2.webp', './art/tide/jar-small-3.webp', './art/tide/jar-small-4.webp', './art/tide/jar-small-5.webp', './art/tide/jar-small-6.webp', './art/tide/moment-first-log.webp', './art/tide/moment-goal.webp', './art/tide/moment-jar.webp', './art/tide/moment-week.webp', './art/tide/moment-badge.webp', './art/tide/lantern-lit.webp', './art/tide/lantern-rest.webp', './art/tide/lantern-unlit.webp', './art/tide/badge-beads-250.webp', './art/tide/badge-beads-50.webp', './art/tide/badge-comeback.webp', './art/tide/badge-days-30.webp', './art/tide/badge-days-7.webp', './art/tide/badge-first-log.webp', './art/tide/badge-goal-1.webp', './art/tide/badge-goal-10.webp', './art/tide/badge-goal-50.webp', './art/tide/badge-jar-1.webp', './art/tide/badge-locked.webp', './art/tide/badge-logs-10.webp', './art/tide/badge-logs-100.webp', './art/tide/badge-week-1.webp', './art/tide/badge-week-4.webp', './art/tide/empty-alldone.webp',
];

self.addEventListener('install', event => event.waitUntil(
  // cache: 'reload' skips the browser's HTTP cache, so a new version never stores old files.
  caches.open(CACHE).then(cache => cache.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting())));

self.addEventListener('activate', event => event.waitUntil(
  caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(caches.open(CACHE).then(async cache =>
      (await cache.match('./index.html')) || fetch(request)));
    return;
  }
  // Only this version's cache, so an update never mixes files from two versions (review F5).
  event.respondWith(caches.open(CACHE).then(cache => cache.match(request, { ignoreSearch: true })).then(hit => hit || fetch(request)));
});

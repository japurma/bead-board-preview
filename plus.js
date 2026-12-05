// Gemlet Plus: the one place in the app that says whether Plus is on (money plan, John 2026-12-04).
// Nothing paid exists yet: there is no paywall, no trial and no price anywhere in the app, so this is
// always off. When Plus is built (after R4), only this file learns how to tell; every feature asks here.
//
// The never-lock-data rule (docs/NEVER_LOCK_DATA.md) applies to every caller: Plus may add things,
// but reminders, Calendar, backups and everything a person already relies on stay free, and Plus
// ending never hides or deletes anything.
export const PLUS_ON = false;
export const isPlus = () => PLUS_ON;

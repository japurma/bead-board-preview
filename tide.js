// Tidepool look (John, 2026-12-03): a small cove where each gem is a piece of sea glass. All of
// it is drawn here in code (SVG), after the C2 Tidepool concept's art.js, so the look works before
// any painted art arrives. Painted art, when it comes, replaces these one by one (see
// TIDE_ASSET_SPEC.md); nothing else needs to change.

// Sea-glass colours: light, mid, dark. Mint, coral, sand, lilac and aqua; coral and sand are the warm ones.
export const SEA_GLASS = [
  ['#a4f2d5', '#5fc3ad', '#168580'],
  ['#ffd3b2', '#ed947d', '#c96163'],
  ['#f5df9b', '#e8bd70', '#a7834e'],
  ['#d6daff', '#a69dce', '#756e9c'],
  ['#a5e4e4', '#64c1ca', '#388aa1'],
];

const uri = svg => 'data:image/svg+xml,' + encodeURIComponent(svg);

/** One piece of sea glass, centred on (x, y). */
function stone(x, y, s, c, angle = 0) {
  const [a, b, d] = SEA_GLASS[((c % SEA_GLASS.length) + SEA_GLASS.length) % SEA_GLASS.length];
  return `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${s})"><path d="m-14-4 7-8 15-1 7 8-1 9-11 7-13-4Z" fill="${b}"/>`
    + `<path d="m-14-4 7-8 15-1-7 7Z" fill="${a}"/><path d="m1-6 7-7 7 8-1 9-11 7 2-9Z" fill="${d}"/>`
    + `<path d="m-9-5 5-4 8-.6" stroke="#fff" opacity=".68" fill="none" stroke-width="1.4"/></g>`;
}

// The jar, in the concept's 100 × 115 units; drawn ×3 into the 300 × 360 box the big jar uses.
const JAR_BODY = 'M24 12h53l-2 11c0 5 12 8 13 19l2 54c1 10-7 14-16 15-14 3-37 3-51 0-10-2-15-6-15-14l3-53c0-9 11-16 13-21Z';
const JAR_POINTS = [[28, 93], [48, 96], [68, 94], [38, 84], [60, 83], [23, 80], [74, 79], [48, 74], [30, 69], [66, 67], [50, 62], [24, 58], [75, 58], [37, 53], [58, 51], [46, 45], [65, 41], [28, 41], [52, 35], [38, 32], [63, 29], [31, 27], [49, 22], [69, 22]];

/** The back of the big jar: its shadow, tinted glass and the far rim. Gems are drawn over it. */
export function jarBack() {
  return uri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 360"><defs><linearGradient id="g" x2="1" y2=".4"><stop stop-color="#c2efdf" stop-opacity=".55"/><stop offset=".3" stop-color="#c2efdf" stop-opacity=".16"/><stop offset=".7" stop-color="#68b5a9" stop-opacity=".36"/><stop offset="1" stop-color="#236263" stop-opacity=".66"/></linearGradient></defs>`
    + `<g transform="translate(0 6) scale(3)"><ellipse cx="50" cy="112" rx="45" ry="5" fill="#112f3b" opacity=".32"/><path d="${JAR_BODY}" fill="url(#g)"/>`
    + `<ellipse cx="50" cy="12" rx="23" ry="2.8" fill="#345e62"/></g></svg>`);
}

/** The front of the big jar: outline, glints and the lid, drawn over the gems. */
export function jarFront() {
  return uri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 360"><g transform="translate(0 6) scale(3)" fill="none">`
    + `<path d="${JAR_BODY}" stroke="#d5f4de" stroke-width="1.8"/><path d="M21 104q29 7 56-2" stroke="#70af9d" stroke-width="3"/>`
    + `<path d="m19 47-2 37m1 7v4m8-65-5 7" stroke="#f8ffe9" opacity=".84" stroke-width="3.5" stroke-linecap="round"/><path d="m81 47 2 44" stroke="#e5f5d6" opacity=".6" stroke-width="1.6"/>`
    + `<path d="M23 12q27-7 55 0l-1 10q-27 6-53 0Z" fill="#5b928b" stroke="#e5f9dd" stroke-width="1.8"/><ellipse cx="50" cy="12" rx="28" ry="4.5" fill="#98b5a0" stroke="#eafbdf" stroke-width="1.6"/>`
    + `<ellipse cx="50" cy="12" rx="23" ry="2.8" fill="#345e62"/><path d="M26 18q25 5 49 0" stroke="#d2ebcb"/></g></svg>`);
}

/** A whole jar with `fill` (0–24) stones in it, as SVG markup in the concept's units. */
function jarMarkup(fill, style = 0) {
  const f = Math.min(24, Math.max(0, fill));
  return `<defs><linearGradient id="jg${style}" x2="1" y2=".4"><stop stop-color="#c2efdf" stop-opacity=".68"/><stop offset=".25" stop-color="#c2efdf" stop-opacity=".2"/><stop offset=".64" stop-color="#68b5a9" stop-opacity=".47"/><stop offset="1" stop-color="#236263" stop-opacity=".84"/></linearGradient></defs>`
    + `<ellipse cx="50" cy="112" rx="45" ry="6" fill="#112f3b" opacity=".32"/><path d="${JAR_BODY}" fill="url(#jg${style})" stroke="#d5f4de" stroke-width="1.8"/>`
    + JAR_POINTS.slice(0, f).map(([px, py], i) => stone(px, py, 0.68 + (i % 3) * 0.07, (i + style) % 5, i % 2 ? -13 : 15)).join('')
    + `<path d="m19 47-2 37m1 7v4m8-65-5 7" stroke="#f8ffe9" opacity=".84" fill="none" stroke-width="3.5" stroke-linecap="round"/>`
    + `<path d="M23 12q27-7 55 0l-1 10q-27 6-53 0Z" fill="#5b928b" stroke="#e5f9dd" stroke-width="1.8"/><ellipse cx="50" cy="12" rx="28" ry="4.5" fill="#98b5a0" stroke="#eafbdf" stroke-width="1.6"/><ellipse cx="50" cy="12" rx="23" ry="2.8" fill="#345e62"/>`;
}

/** A small full jar for the shelf, 90 × 120. */
export function smallJar(i) {
  return uri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -4 100 120">${jarMarkup(24, i % 5)}</svg>`);
}

/**
 * The cove behind the jar on Progress: a lighthouse on the headland, the sea with its foam, a
 * sandy beach where the jar stands; a dusk sky with stars and a lit lamp in the evening.
 * 360 × 264 (the room's shape), as markup for an inline <svg>.
 */
export function coveSvg(dusk) {
  const sky = dusk ? ['#38496d', '#876e88', '#e0a08c'] : ['#b7dcd1', '#e0e5be', '#f6d29a'];
  const sea = dusk ? ['#477b8c', '#315b70', '#214658'] : ['#79b2a5', '#4a968e', '#326f72'];
  const sand = dusk ? ['#9d927a', '#7f7764', '#6a6352'] : ['#e8dcb4', '#d0c7a1', '#b9ae87'];
  const foam = Array.from({ length: 46 }, (_, i) => {
    const x = (i * 67) % 372 - 8, y = 140 + ((i * 13) % 52);
    return `<path d="M${x} ${y}q7-2 ${10 + i % 14}-1" fill="none" stroke="${i % 4 === 0 ? (dusk ? '#bcd3c8' : '#eef6e4') : (dusk ? '#7fa3a3' : '#a9cbbd')}" opacity="${0.42 + (i % 4) * 0.12}" stroke-width="${i % 3 === 0 ? 1.4 : 1}"/>`;
  }).join('');
  const stars = dusk ? [[30, 22], [96, 14], [150, 34], [208, 18], [300, 26], [334, 52], [120, 60], [270, 70]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i % 3 ? 0.9 : 1.4}" fill="#fff6dc" opacity=".85"/>`).join('') : '';
  const beam = dusk ? '<path d="M50 58 210 30v30Z" fill="#ffe7a8" opacity=".22"/><path d="M50 58-40 34v26Z" fill="#ffe7a8" opacity=".14"/>' : '';
  return `<svg class="tide-cove" viewBox="0 0 360 264" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">`
    + `<defs><linearGradient id="tsky" x1="0" x2="0" y1="0" y2="1"><stop stop-color="${sky[0]}"/><stop offset=".62" stop-color="${sky[1]}"/><stop offset="1" stop-color="${sky[2]}"/></linearGradient></defs>`
    + `<rect width="360" height="264" fill="url(#tsky)"/>${stars}`
    + `<circle cx="214" cy="62" r="20" fill="${dusk ? '#f6d3a8' : '#ffe8ae'}"/><circle cx="214" cy="62" r="30" fill="${dusk ? '#f6d3a8' : '#fff3c8'}" opacity=".25"/>`
    + `<path d="M120 46q6-3 11 2 6-5 12-3m150 10q4-3 8 1 5-4 8-2" stroke="${dusk ? '#d3bdb1' : '#638579'}" stroke-width="1.4" fill="none"/>`
    + `<path d="m0 104 44-12 22 4 26-8 40 10 26 0 26 10 20 4 26 2 26 6 104 0v40H0Z" fill="${dusk ? '#5c6f74' : '#819f8e'}"/>`
    + `<path d="m0 118 50-8 34 5 36-2 24 7 40 4h176v120H0Z" fill="${sea[0]}"/>`
    + `<path d="M0 128q54-6 103 1t107 0 97-4 53 2v140H0" fill="${sea[1]}"/>`
    + `<path d="M0 160q38-4 83-9t74 1 80-5 73-6 50-2v130H0" fill="${sea[2]}"/>${foam}`
    + `<path d="M0 80 18 76l26 9 18 10 20 2 22 18 22 4 10 12-4 8-24 4-30 10-26-4-26 6H0Z" fill="${dusk ? '#3c514b' : '#526d60'}"/>`
    + `<path d="m0 90 20-4 22 9 12 12 26 6 16 12 20 6-22 4-16 10-24-2-22 4H0Z" fill="${dusk ? '#2a3d3a' : '#354f4c'}"/>`
    + `${beam}<path d="m44 96 2-38 9-1 3 39Z" fill="#f5e8c8"/><path d="m46 66 9-.5 1 8-10 .3Z" fill="#e0866b"/><path d="m45 84 11-.5.6 7-12 .4Z" fill="#e0866b"/>`
    + `<path d="m44 58 2-8h8l2 8Z" fill="#375f5b"/><path d="m46 50 4-6 5 6" fill="#855e51"/><path d="m47 54 7 0" stroke="${dusk ? '#ffe9a1' : '#fff4c8'}" stroke-width="2.4"/>`
    + `<path d="M0 222q35-26 73-24t61 13q24 8 68-6 36-14 68-12l56 9 34-4v70H0Z" fill="${sand[1]}"/>`
    + `<path d="M0 236q60-14 120-6t120-4 120 0v40H0Z" fill="${sand[0]}" opacity=".7"/>`
    + `<path d="m0 200 22-12 30 3 12 10-20 10-22 3L0 226Z" fill="${dusk ? '#4e625b' : '#688377'}"/>`
    + `<path d="m300 214 26-12 34-2v30l-34 4-30-6Z" fill="${dusk ? '#4e625b' : '#727e68'}"/>`
    + `<path d="M14 236 42 228l21 1m200 2 21-6m40-4 18-6" stroke="${sand[2]}" stroke-width="1.6" fill="none"/>`
    + stone(104, 246, 0.5, 1, -13) + stone(258, 250, 0.46, 2, 28) + stone(36, 252, 0.4, 4, 10)
    + `<g fill="none" stroke="${dusk ? '#2c4842' : '#345c55'}" stroke-linecap="round"><path d="M336 264q-4-26 12-50m-8 32-8-20m10 8 14-11" stroke-width="3"/><path d="m8 264 6-22 10-12m-11 15-6-10" stroke-width="2.5"/></g>`
    + `</svg>`;
}

// ---------- art for the short celebrations ----------
const medal = (inner, ring = '#f0a27a') => `<circle cx="64" cy="64" r="58" fill="${ring}"/><circle cx="64" cy="64" r="51" fill="#fbe6c9"/>`
  + `<circle cx="64" cy="64" r="46" fill="#1d4a47"/><circle cx="64" cy="64" r="46" fill="none" stroke="#a4f2d5" stroke-width="1.5" stroke-dasharray="3 5"/>${inner}<circle cx="46" cy="36" r="6" fill="#fff" opacity=".35"/>`;
const ART = {
  // The first gem: one big piece of sea glass with a glint.
  'first-log': `<circle cx="64" cy="64" r="52" fill="#a4f2d5" opacity=".18"/>${stone(64, 66, 3.2, 0, -8)}<path d="m96 26 3 8 8 3-8 3-3 8-3-8-8-3 8-3Z" fill="#ffe7a8"/>`,
  // A goal: a scallop shell on a medallion.
  goal: medal('<path d="M64 92 40 66c-8-14 6-28 24-24 18-4 32 10 24 24Z" fill="#ffd3b2" stroke="#c96163" stroke-width="2.5"/><path d="m64 92-16-36m16 36-4-40m4 40 4-40m-4 40 16-36" stroke="#c96163" stroke-width="2"/>'),
  // A full jar.
  jar: `<g transform="translate(14 6) scale(1)">${jarMarkup(24, 1)}</g>`,
  // A week on track: the lighthouse with its lamp lit.
  week: medal('<path d="M64 40 120 26v26Z" fill="#ffe7a8" opacity=".5"/><path d="m56 96 3-46h10l3 46Z" fill="#f5e8c8"/><path d="m57 64 14 0 .6 9-15.2 0Z" fill="#e0866b"/><path d="m56 50 2-8h12l2 8Z" fill="#375f5b"/><circle cx="64" cy="46" r="3" fill="#ffe7a8"/>', '#e8bd70'),
  // Any other badge: a star of sea glass.
  badge: medal('<path d="m64 30 9 22 24 2-18 16 6 23-21-13-21 13 6-23-18-16 24-2Z" fill="#f5df9b" stroke="#a7834e" stroke-width="2"/>'),
};
ART['goal-1'] = ART.goal;
ART['jar-1'] = ART.jar;
ART['week-1'] = ART.week;

/** The picture for a celebration (a first, a goal, a full jar, a badge), as an image address. */
export function celebrationArt(kind) {
  const inner = ART[kind] || ART.badge;
  const box = kind === 'jar' || kind === 'jar-1' ? '0 -4 128 128' : '0 0 128 128';
  return uri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${inner}</svg>`);
}

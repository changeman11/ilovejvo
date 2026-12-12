// The game's match-details pop-up (from the menu), as players often screenshot it instead of the
// end-of-match screen (added 2026-11-21). One column: an optional heading row (grey "player pts
// spk ..."), a green "home" bar, that team's rows, a pink "away" bar, that team's rows. Screenshots
// of it are often cropped, so this works without any heading words:
//   - the bars (wide green / pink strips) say which team a row belongs to;
//   - the rows are the bands of white / grey number ink between and below them;
//   - the columns are the 8 rightmost columns of number ink, always in the game's order
//     (pts spk blk rec set ast ace dig).
// Pure: works on raw RGB pixels. -> { rows: [{ side, cy }], cols: [x * 8], gap, rowGap, barLeft } or null.

const isGreenBar = (r, g, b) => g > 200 && r < 150 && b > 80 && b < 200;
const isPinkBar = (r, g, b) => r > 200 && g < 120 && b > 120;
// Number ink: white digits and the grey zeros; not coloured (names, avatars, badges).
const isDarkModeInk = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b) < 40 && (r + g + b) / 3 > 70;
// The game's light theme: dark digits and light grey zeros on white (2026-12-12).
const isLightModeInk = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b) < 40 && (r + g + b) / 3 < 212;
// The banner's outline: green (won) or pink (lost), a little duller than the team bars.
const isOutline = (r, g, b) => (g > 150 && g - r > 70 && g - b > 40) || (r > 170 && r - g > 80 && b > 90);

// Runs of true values in a list: [{ from, to }] (inclusive), joining gaps up to `join`.
function runs(list, join = 0) {
  const out = [];
  for (let i = 0; i < list.length; i++) {
    if (!list[i]) continue;
    const last = out[out.length - 1];
    if (last && i - last.to <= join + 1) last.to = i;
    else out.push({ from: i, to: i });
  }
  return out;
}

export function popupLayout(raw, info) {
  const { width: W, height: H, channels: C } = info;
  const px = (x, y) => { const i = (y * W + x) * C; return [raw[i], raw[i + 1], raw[i + 2]]; };

  // 1. The bars: rows of pixels mostly green or mostly pink.
  const rowKind = new Array(H).fill(null);
  const barLefts = [];
  for (let y = 0; y < H; y++) {
    let g = 0; let p = 0; let first = -1;
    for (let x = 0; x < W; x += 2) {
      const [r, gg, b] = px(x, y);
      if (isGreenBar(r, gg, b)) { g++; if (first < 0) first = x; } else if (isPinkBar(r, gg, b)) { p++; if (first < 0) first = x; }
    }
    if (g > W * 0.25) { rowKind[y] = 'home'; barLefts.push(first); } else if (p > W * 0.25) { rowKind[y] = 'away'; barLefts.push(first); }
  }
  const bars = [];
  for (let y = 0; y < H; y++) {
    if (!rowKind[y]) continue;
    const last = bars[bars.length - 1];
    if (last && last.kind === rowKind[y] && y - last.bottom <= 3) last.bottom = y;
    else bars.push({ kind: rowKind[y], top: y, bottom: y });
  }
  const realBars = bars.filter((b) => b.bottom - b.top >= 8);
  if (!realBars.length) return null;
  // Light or dark theme: most of what's just under the first bar.
  let lit = 0; let seen = 0;
  for (let y = realBars[0].bottom + 4; y < Math.min(H, realBars[0].bottom + 60); y += 2) for (let x = 0; x < W; x += 4) { const [r, g, b] = px(x, y); seen++; if ((r + g + b) / 3 > 190) lit++; }
  const light = seen > 0 && lit > seen * 0.5;
  const isNumberInk = light ? isLightModeInk : isDarkModeInk;
  const barLeft = barLefts.length ? barLefts.sort((a, b) => a - b)[Math.floor(barLefts.length / 2)] : 0;

  // 2. Number ink, outside the bars, right of 35% of the width (avatars and names are left of it).
  const x0 = Math.floor(W * 0.35);
  const inBar = (y) => realBars.some((b) => y >= b.top - 2 && y <= b.bottom + 2);
  const rowInk = new Array(H).fill(0);
  for (let y = 0; y < H; y++) {
    if (inBar(y)) continue;
    for (let x = x0; x < W; x++) {
      const [r, g, b] = px(x, y);
      if (isNumberInk(r, g, b)) rowInk[y]++;
    }
  }

  // The match's banner (court, score) above the table is outlined in green (won) or pink (lost):
  // thin full-width lines. Everything down to the last one above the first team bar isn't table.
  let banner = -1;
  for (let y = 0; y < realBars[0].top - 2; y++) {
    let n = 0;
    for (let x = 0; x < W; x += 2) { const [r, g, b] = px(x, y); if (isOutline(r, g, b)) n++; }
    if (n * 2 > W * 0.7) banner = y;
  }

  // 3. Row bands: the heights with number ink.
  const bands = runs(rowInk.map((n, y) => n >= 4 && y > banner), 3).filter((b) => b.to - b.from >= 8);
  if (!bands.length) return null;
  // Side of each band: under a home bar -> home; under an away bar -> away; above the first bar:
  // the other team when that bar is "away" (the home rows above it were cropped from the top),
  // otherwise it's the heading row (skipped).
  const rows = [];
  for (const band of bands) {
    const cy = (band.from + band.to) / 2;
    const above = realBars.filter((b) => b.bottom < band.from).pop();
    let side;
    if (above) side = above.kind === 'home' ? 0 : 1;
    else if (realBars[0].kind === 'away') side = 0;
    else continue; // headings
    rows.push({ side, cy, h: band.to - band.from });
  }
  if (!rows.length) return null;

  // 4. Columns: the rightmost 8 clusters of number ink, evenly spaced (pts .. dig), found in each
  // row on its own: a mouse pointer over one row doesn't spoil the others.
  const found = [];
  for (const band of bands) {
    if (!rows.some((r) => r.cy === (band.from + band.to) / 2)) continue;
    const ink = new Array(W).fill(0);
    for (let y = band.from; y <= band.to; y++) for (let x = x0; x < W; x++) { const [r, g, b] = px(x, y); if (isNumberInk(r, g, b)) ink[x]++; }
    const c = runs(ink.map((n) => n >= 2), Math.round(W * 0.008)).filter((k) => k.to - k.from >= 3).slice(-8).map((k) => (k.from + k.to) / 2);
    if (c.length < 8) continue;
    const g = c.slice(1).map((x, i) => x - c[i]);
    const avg = g.reduce((a, b) => a + b, 0) / g.length;
    if (g.every((v) => Math.abs(v - avg) <= avg * 0.3)) found.push(c);
  }
  if (!found.length) return null; // not the stats table
  const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
  const cols = Array.from({ length: 8 }, (_, i) => middle(found.map((c) => c[i])));
  const gap = (cols[7] - cols[0]) / 7;

  // Row spacing (for the name area): the usual distance between rows of one team.
  const steps = [];
  for (let i = 1; i < rows.length; i++) if (rows[i].side === rows[i - 1].side) steps.push(rows[i].cy - rows[i - 1].cy);
  const rowGap = steps.length ? steps.sort((a, b) => a - b)[Math.floor(steps.length / 2)] : gap * 1.15;
  // A band that's too tall (the pointer, a highlight) has its middle in the wrong place: put it one
  // row from its neighbour.
  const usual = middle(rows.map((r) => r.h));
  rows.forEach((r, i) => {
    if (r.h <= usual * 1.4) return;
    const prev = rows[i - 1]; const next = rows[i + 1];
    if (prev?.side === r.side && prev.h <= usual * 1.4) r.cy = prev.cy + rowGap;
    else if (next?.side === r.side && next.h <= usual * 1.4) r.cy = next.cy - rowGap;
  });
  return { rows: rows.map(({ side, cy }) => ({ side, cy })), cols, gap, rowGap, barLeft, light };
}

// Where a cell / a name is, in original pixels.
export const popupCellRect = (lay, col, cy) => ({ left: lay.cols[col] - 0.45 * lay.gap, top: cy - 0.24 * lay.rowGap, width: 0.9 * lay.gap, height: 0.48 * lay.rowGap });
export function popupNameRect(lay, cy) {
  // Names start 8.05 column gaps left of "pts", measured from the numbers so a picture cropped on
  // the left still works.
  const left = Math.max(0, lay.cols[0] - 8.15 * lay.gap);
  const right = lay.cols[0] - 1.6 * lay.gap;
  return { left, top: cy - 0.38 * lay.rowGap, width: Math.max(lay.gap, right - left), height: 0.62 * lay.rowGap };
}

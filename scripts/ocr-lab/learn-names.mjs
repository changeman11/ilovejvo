// Stats reader lab: name pictures for bot/src/reader/name-prints.json, from real matches whose
// stats are published. Run collect.mjs and live-check.mjs first (it saves every reading).
// A picture is only learned for a player when the line's numbers are exactly theirs.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STAT_ORDER } from '../../public/js/rules/endscreen.js';
import { printFromText, printSimilarity } from '../../public/js/rules/namepics.js';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LAB = join(ROOT, 'ocr-lab');
const FILE = join(ROOT, 'bot', 'src', 'reader', 'name-prints.json');
const KEEP = 8;
const read = JSON.parse(readFileSync(join(LAB, 'live-check.json'), 'utf8'));
const matches = JSON.parse(readFileSync(join(LAB, 'matches.json'), 'utf8'));
const old = JSON.parse(readFileSync(FILE, 'utf8'));
const out = {};
let n = 0;
for (const m of [...matches].reverse()) for (const shot of m.shots) {
  for (const l of read[shot]?.lines ?? []) {
    if (!l.print) continue;
    const full = Object.entries(m.saved).filter(([, s]) => STAT_ORDER.every((k) => l.stats[k]?.value === s[k]));
    if (full.length !== 1) continue;
    const list = (out[full[0][0]] ??= []);
    // Only pictures that add something.
    if (list.length < KEEP && !list.some((p) => printSimilarity(printFromText(p), printFromText(l.print)) > 0.93)) { list.push(l.print); n++; }
  }
}
for (const [pid, list] of Object.entries(old)) for (const p of list) { const o = (out[pid] ??= []); if (o.length < KEEP && !o.includes(p)) o.push(p); }
writeFileSync(FILE, JSON.stringify(out));
console.log(`${Object.keys(out).length} players (${Object.keys(old).length} before), ${n} new pictures`);

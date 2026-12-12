// Stats reader lab: the BOT's reader on real matches whose stats are PUBLISHED (collect.mjs first).
// Compares every line with the saved stats, matched by numbers.
//   node scripts/ocr-lab/live-check.mjs [event title part] [--only file part]
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ShotReader } from '../../bot/src/stats-read.js';
import { placeLines, knownPrints } from '../../bot/src/logic/reading.js';
import { STAT_ORDER } from '../../public/js/rules/endscreen.js';

const LAB = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'ocr-lab');
const want = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : '';
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : '';
const matches = JSON.parse(readFileSync(join(LAB, 'matches.json'), 'utf8')).filter((m) => m.event.includes(want) && Object.keys(m.saved).length);
const players = JSON.parse(readFileSync(join(LAB, 'players.json'), 'utf8'));
const reader = new ShotReader({ cachePath: join(LAB, 'tess') });
const t = { shots: 0, failed: 0, short: 0, cells: 0, differ: 0, unsure: 0, right: 0, wrong: 0, ask: 0, mvp: 0 };
const out = {};
for (const m of matches) {
  for (const shot of m.shots) {
    if (only && !shot.includes(only)) continue;
    if (/\.gif$/i.test(shot)) continue;
    t.shots++;
    const r = await reader.read(readFileSync(join(LAB, 'shots', shot)), { maxRows: 4 });
    out[shot] = { fixture: m.fixtureId, ...r };
    if (r.error) { t.failed++; console.log(`NOT READ ${m.fixtureId} ${shot} ${r.size ?? ''}: ${r.error}`); continue; }
    if (r.lines.length < 8) { t.short++; console.log(`SHORT ${m.fixtureId} ${shot} ${r.size}: ${r.lines.length} lines (${r.layout ?? 'table'})`); }
    const squads = {};
    for (const [pid, s] of Object.entries(m.saved)) (squads[s.teamId] ??= []).push({ id: pid, displayName: players[pid]?.name, gameNames: players[pid]?.gameNames ?? [] });
    const rows = placeLines(r.lines, { homeTeamId: m.home, awayTeamId: m.away, homeSquad: squads[m.home] ?? [], awaySquad: squads[m.away] ?? [], prints: knownPrints(reader.seedPrints) });
    r.lines.forEach((l, i) => {
      let truth = null; let best = 0;
      for (const [pid, s] of Object.entries(m.saved)) { const same = STAT_ORDER.filter((k) => l.stats[k] && s[k] === l.stats[k].value).length; if (same > best) { best = same; truth = pid; } }
      for (const k of STAT_ORDER) { if (!l.stats[k]) continue; t.cells++; if (!l.stats[k].sure) t.unsure++; if (best >= 5 && m.saved[truth][k] !== l.stats[k].value) { t.differ++; console.log(`DIFF ${m.fixtureId} ${shot} ${l.side}/${l.row} ${k}: bot ${l.stats[k].value}${l.stats[k].sure ? ' SURE' : ''}, saved ${m.saved[truth][k]}`); } }
      if (best < 5) { console.log(`NOMATCH ${m.fixtureId} ${shot} ${l.side}/${l.row} "${l.nameText}" ${STAT_ORDER.map((k) => l.stats[k]?.value).join(' ')}`); return; }
      const got = rows[i].playerId;
      if (!got) { t.ask++; console.log(`ASK ${m.fixtureId} "${l.nameText}" is ${players[truth]?.name}`); } else if (got === truth) t.right++;
      else { t.wrong++; console.log(`WRONG NAME ${m.fixtureId} "${l.nameText}" given ${players[got]?.name}, is ${players[truth]?.name} (${rows[i].matchedBy})`); }
    });
  }
}
await reader.close();
writeFileSync(join(LAB, 'live-check.json'), JSON.stringify(out));
console.log(JSON.stringify(t));

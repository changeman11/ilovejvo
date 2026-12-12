// Stats reader lab: the bot's reader on any pictures.  node scripts/ocr-lab/one.mjs <file> ...
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ShotReader } from '../../bot/src/stats-read.js';
const reader = new ShotReader({ cachePath: join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'ocr-lab', 'tess') });
for (const f of process.argv.slice(2)) {
  const r = await reader.read(readFileSync(f), { maxRows: 4 });
  console.log('==', f.split(/[\\/]/).pop(), r.size, r.layout ?? '', r.error ?? '');
  for (const l of r.lines ?? []) console.log(`  ${l.side}/${l.row} ${l.mvp ? 'MVP ' : ''}"${l.nameText}"`.padEnd(40), Object.values(l.stats).map((c) => `${c.value}${c.sure ? '' : '?'}`).join(' '));
}
await reader.close();

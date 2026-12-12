// Dress rehearsal of an event that runs without staff, on this computer only: the bot's real event
// keeper, match posts, stats reader and referee, the real firestore.rules (emulator), real clubs and
// real past screenshots, and a pretend Discord. Waiting times are shortened.
//   node scripts/ocr-lab/collect.mjs            (once, for the screenshots)
//   firebase emulators:exec --only auth,firestore --project demo-jvo-hub "node scripts/rehearsal/night.mjs"
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FirestoreRest, SiteReader, toFields } from '../../bot/src/store/firestore-rest.js';
import { SiteWatch } from '../../bot/src/site-watch.js';
import { MatchThreads } from '../../bot/src/matches.js';
import { EventKeeper } from '../../bot/src/event-keeper.js';
import { Referee } from '../../bot/src/referee.js';
import { ShotReader } from '../../bot/src/stats-read.js';
import { matchState, eventPhase } from '../../bot/src/site-rules/flow.js';
import { flipSets } from '../../bot/src/logic/referee.js';

const LAB = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'ocr-lab');
const projectId = 'demo-jvo-hub';
const emulator = { firestore: 'http://127.0.0.1:8080', auth: 'http://127.0.0.1:9099' };
const DOCS = `${emulator.firestore}/v1/projects/${projectId}/databases/(default)/documents`;
const put = async (path, data) => { const r = await fetch(`${DOCS}/${path}`, { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' }, body: JSON.stringify({ fields: toFields(data) }) }); if (!r.ok) throw new Error(`${path} ${await r.text()}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Real clubs and players (public data), one of which won't show up.
const live = new SiteReader({ projectId: 'i-love-jvo' });
const clubs = ['the-twinkers', 'high-mid-shenanigans-global', 'iggy-pig-gamefanatic', 'impact-2', 'frost'];
const ABSENT = 'frost';
const t2 = JSON.parse(readFileSync(join(LAB, 'matches.json'), 'utf8')).filter((m) => m.event.startsWith('TOURNAMENT 2'));
const line = {}; for (const m of t2) for (const [pid, s] of Object.entries(m.saved)) (line[s.teamId] ??= new Set()).add(pid);
const bot = await fetch(`${emulator.auth}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'bot@x.test', password: 'rehearsal', returnSecureToken: true }) }).then((r) => r.json());
await put(`pickupBots/${bot.localId}`, { on: true });
for (const t of await live.list('teams')) if (clubs.includes(t.id)) await put(`teams/${t.id}`, { ...t.data, status: 'approved' });
for (const p of await live.list('players')) {
  const club = clubs.find((c) => line[c]?.has(p.id));
  await put(`players/${p.id}`, { ...p.data, teamId: club ?? null });
}
const E = 'rehearsal'; const start = Date.now() - 1000;
await put(`events/${E}`, { title: 'Rehearsal', type: 'tournament', status: 'upcoming', published: true, timeTbd: false, teamSize: 4, subs: 2, teamIds: [], autoFixtures: 'once', signups: true, groups: { count: 1, draw: 'auto' }, finals: { type: 'semis', semiBestOf: 3, finalBestOf: 5, thirdPlace: false }, flow: { on: true, auto: true, readyUp: true, breakMinutes: 4, stuckMinutes: 10, matchMinutes: 20, openAt: start }, winnerRole: { preset: 'tally' }, runnerUpRole: true });
// "date" doesn't end in "At", so it's written as a real timestamp by hand.
await fetch(`${DOCS}/events/${E}?updateMask.fieldPaths=date`, { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' }, body: JSON.stringify({ fields: { date: { timestampValue: new Date(start).toISOString() } } }) });
for (const c of clubs) {
  await put(`events/${E}/entries/${c}`, { teamId: c, createdAt: start - 1e6 });
  if (c !== ABSENT) for (const pid of [...line[c]].slice(0, 6)) await put(`events/${E}/checkins/${pid}`, { playerId: pid, teamId: c, uid: `discord:${pid.slice(1)}`, at: start - 1000 });
}

const firebase = { projectId, apiKey: 'x', storageBucket: 'b', emulator };
const rest = new FirestoreRest({ ...firebase, email: 'bot@x.test', password: 'rehearsal' });
const stored = new Map(); // path -> picture
rest.upload = async (_b, path, data) => { stored.set(path, data); return path; };
const problems = [];
const log = { info: (...a) => console.log('   ', ...a), warn: (...a) => { problems.push(a.join(' ')); console.log('  !!', ...a); }, error: (...a) => { problems.push(a.join(' ')); console.log('  !!', ...a); } };
let n = 0;
const said = [];
const io = {
  guildId: '1', channelId: '2',
  async createThread(name, first) { n++; said.push(`[${name}] ${first.content}`); return { threadId: `t${n}`, messageId: `t${n}` }; },
  async post(m, t) { if (m.content) said.push(`${t}: ${m.content}`); return `m${++n}`; },
  async edit() {}, async close() {}, async setTag() {}, async threadImages() { return []; }, async reopen() {},
  async download(url) { if (url.startsWith('lab:')) return readFileSync(join(LAB, 'shots', url.slice(4))); const p = decodeURIComponent(url.split('/o/')[1].split('?')[0]); return stored.get(p); },
};
const config = { siteUrl: 'https://x.test', adminRoleIds: [], matchRemindMinutes: 10, matchRemindMax: 6, matchCloseMinutes: 15, firebase: { storageBucket: 'b' } };
const site = new SiteWatch({ firebase, onChange: () => matches?.sync(), log });
const matches = new MatchThreads({ io, site, rest, config, log, reader: new ShotReader({ cachePath: join(LAB, 'tess') }), store: null });
site.start();
await matches.start();
const keeper = new EventKeeper({ site: new SiteReader({ projectId, emulator }), rest, log });
const meta = new Map();
const referee = new Referee({ matches, store: { getMeta: (k) => meta.get(k), setMeta: async (k, v) => meta.set(k, v) }, config, log, waits: { noShow: 0.5, noShowAgain: 0.2, oneSided: 0.3, dispute: 0.3, silent: 60, publish: 0.2, unnamed: 1 } });

// The players. Each real match is replayed with its real score and screenshot, some of them badly.
const tricks = ['flipped', 'one-sided', 'dispute', 'fine'];
const played = new Map(); // fixture id -> { trick, want sets }
async function play(b) {
  for (const f of b.fixtures) {
    if (played.has(f.id) || b.results[f.id] || matchState(b, f, Date.now()).state !== 'open') continue;
    const real = t2.find((m) => [m.home, m.away].includes(f.homeTeamId) && [m.home, m.away].includes(f.awayTeamId) && !(f.id === 'finals-final' && m.sets.length < 3));
    if (!real) { problems.push(`no past match for ${f.id}`); played.set(f.id, {}); continue; }
    let sets = real.home === f.homeTeamId ? real.sets : flipSets(real.sets);
    if (f.id === 'finals-final') sets = [sets[0], sets[1], ...sets.slice(2)];
    if (f.id === 'finals-final') { const w = sets.filter((s) => s.home > s.away).length > sets.length / 2; sets = [w ? { home: 10, away: 5 } : { home: 5, away: 10 }, w ? { home: 10, away: 5 } : { home: 5, away: 10 }, w ? { home: 10, away: 5 } : { home: 5, away: 10 }]; }
    const trick = f.stage === 'playoffs' ? 'fine' : tricks[played.size % tricks.length];
    played.set(f.id, { trick, want: sets });
    const file = { url: `lab:${real.shots[0]}`, name: 'x', contentType: real.shots[0].endsWith('webp') ? 'image/webp' : real.shots[0].endsWith('png') ? 'image/png' : 'image/jpeg' };
    const text = (s) => s.map((x) => `${x.home}-${x.away}`).join(', ');
    const who = (t) => ({ id: [...line[t]][0].slice(1), name: t });
    const id = `${E}__${f.id}`;
    const wrong = flipSets(sets);
    const r1 = await matches.modal(`mtm:${id}`, who(f.homeTeamId), { sets: text(trick === 'flipped' || trick === 'dispute' ? wrong : sets), files: [file] });
    const r2 = trick === 'one-sided' ? { ephemeral: '(never answers)' } : (await sleep(1500), await matches.modal(`mtm:${id}`, who(f.awayTeamId), { sets: text(trick === 'flipped' ? wrong : sets), files: [] }));
    console.log(`PLAYED ${f.id} (${trick}) real score ${text(sets)}\n     ${r1.ephemeral.replace(/\n/g, ' ')}\n     ${r2.ephemeral.replace(/\n/g, ' ')}`);
  }
}
const t0 = Date.now();
let last = '';
while (Date.now() - t0 < 14 * 60 * 1000) {
  await keeper.sync();
  await sleep(2500);
  const b = site.bundles().find((x) => x.event.id === E);
  if (b) {
    const ph = eventPhase({ ...b, fixtures: b.fixtures }, Date.now()).phase;
    if (ph !== last) { last = ph; console.log(`== ${ph} after ${((Date.now() - t0) / 1000).toFixed(0)} s (${b.fixtures.length} fixtures)`); }
    await play(b);
    await referee.sync();
    const waiting = Object.values(b.results).filter((r) => r.statsStatus === 'pending').length;
    if (ph === 'done' && !waiting) break;
  }
}
// The champions' post waits 4 minutes after the final: look ahead.
referee.now = () => Date.now() + 5 * 60 * 1000;
await referee.sync();
const b = site.bundles().find((x) => x.event.id === E);
console.log('\n===== RESULTS');
let bad = 0;
for (const f of b.fixtures) {
  const r = b.results[f.id]; const p = played.get(f.id);
  const got = r?.sets?.map((s) => `${s.home}-${s.away}`).join(','); const want = p?.want?.map((s) => `${s.home}-${s.away}`).join(',');
  const ok = r && (r.forfeit ? r.forfeit.teamId === ABSENT : got === want && r.statsStatus === 'reviewed');
  if (!ok) bad++;
  console.log(ok ? 'ok ' : 'BAD', f.id, p?.trick ?? 'no-show', got, r?.forfeit ? `forfeit ${r.forfeit.teamId}` : `stats ${Object.keys(r?.playerStats ?? {}).length} mvp ${site.players.get(r?.mvpPlayerId)?.displayName}`, r?.refereed ?? '', ok ? '' : `WANTED ${want}`);
}
console.log('\n===== SAID BY THE REFEREE\n' + said.filter((x) => /🚫|⚖️|🔄|⚠️|🏆|🗳️/.test(x)).map((x) => x.replace(/<@\d+>/g, '@').replace(/\n/g, ' ').slice(0, 330)).join('\n'));
console.log(`\n${bad} bad, problems: ${JSON.stringify([...new Set(problems)])}`);
process.exit(bad ? 1 : 0);

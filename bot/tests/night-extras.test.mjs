// /mymatch, 🙋 Call staff and the after-event post (pretend Discord and database).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { myMatch } from '../src/logic/my-match.js';
import { firstAnswer, addCall, callCard } from '../src/logic/staff-calls.js';
import { StaffDesk } from '../src/staff-desk.js';
import { AfterEvent } from '../src/after-event.js';
import { dueAfter, pollWinners } from '../src/logic/after-event.js';

const MIN = 60000;
const T0 = Date.UTC(2027, 0, 9, 8);
const did = (n) => `10000000000000000${n}`;
const W = [{ home: 10, away: 5 }, { home: 10, away: 5 }];
const line = (teamId, pts) => ({ teamId, pts, spk: 0, blk: 0, rec: 0, set: 0, ast: 0, ace: 0, dig: 0 });
const quietLog = { info() {}, warn() {}, error() {} };

function world({ results = {}, event = {}, fixtures = null } = {}) {
  const e = { id: 'e1', title: 'Debut', published: true, status: 'upcoming', date: T0, autoFixtures: 'once', fixturesLockedAt: T0 - 5 * MIN, finals: { type: 'final', finalBestOf: 3 }, flow: { on: true, breakMinutes: 5 }, ...event };
  const ids = ['a', 'b', 'c'];
  const teams = new Map(ids.map((id) => [id, { id, name: `Team ${id.toUpperCase()}`, shortName: id.toUpperCase(), status: 'approved' }]));
  const players = new Map(ids.map((id, i) => [`p${id}`, { id: `p${id}`, displayName: `P${id}`, discordId: did(i + 1), uid: `discord:${did(i + 1)}`, teamId: id }]));
  players.set('free', { id: 'free', displayName: 'Free', discordId: did(9), uid: 'x', teamId: null });
  const f = (id, h, w, order, extra) => ({ id, homeTeamId: h, awayTeamId: w, order, round: order, label: `Round ${order}`, ...extra });
  const b = { event: e, fixtures: fixtures ?? [f('m1', 'a', 'b', 1), f('m2', 'b', 'c', 2), f('m3', 'c', 'a', 3)], results, submissions: [], checkins: [], rosters: {} };
  return { b, f, ctx: { events: [e], bundles: [b], teams, players, threads: new Map([['e1__m1', { threadId: '777' }]]), entries: { e1: ids.map((teamId) => ({ teamId })) }, siteUrl: 'https://x.test' } };
}

test('/mymatch: on now, waiting on others, through, out, and before the night', () => {
  const w = world();
  assert.match(myMatch(w.ctx, did(8), T0), /isn’t linked/);
  const now = myMatch(w.ctx, did(1), T0 + MIN);
  assert.match(now, /Next: vs Team B/);
  assert.match(now, /on now/);
  assert.match(now, /<#777>/);
  assert.match(myMatch(w.ctx, did(3), T0 + MIN), /Not yet.*\*\*Team B\*\* finish v Team A/s);
  assert.match(myMatch(w.ctx, did(9), T0 + MIN), /not in a club/);

  const played = world({ results: { m1: { sets: W, enteredAt: T0 + 9 }, m2: { sets: W, enteredAt: T0 + 20 }, m3: { sets: [...W].map((s) => ({ home: s.away, away: s.home })), enteredAt: T0 + 30 } } });
  assert.match(myMatch(played.ctx, did(1), T0 + 2 * MIN), /through to the finals/);
  assert.match(myMatch(played.ctx, did(3), T0 + 2 * MIN), /didn’t go through/);
  assert.match(myMatch(played.ctx, did(1), T0 + 2 * MIN), /🟢 \*\*1\. Team A · 2W 0L · 6 pts\*\*/);
  // Knocked out / champions.
  const over = world({ results: { ...played.b.results, 'finals-final': { sets: W, enteredAt: T0 + 50 * MIN } } });
  over.b.fixtures.push(over.f('finals-final', 'a', 'b', 100005, { stage: 'playoffs', bestOf: 3 }));
  assert.match(myMatch(over.ctx, did(2), T0 + 51 * MIN), /event’s over/);

  const early = world({ event: { fixturesLockedAt: null } });
  early.ctx.bundles = [];
  assert.match(myMatch(early.ctx, did(1), T0 - 3 * 86400e3), /fixtures are set about 5 minutes before/);
  early.ctx.entries.e1 = [{ teamId: 'b' }];
  assert.match(myMatch(early.ctx, did(1), T0 - 3 * 86400e3), /isn’t signed up/);
});

test('/mymatch asks for check-in when that’s what the match waits on', () => {
  const w = world({ event: { teamSize: 1, flow: { on: true, readyUp: true } } });
  w.b.checkins = [{ playerId: 'pb', teamId: 'b', at: T0 }];
  const text = myMatch(w.ctx, did(1), T0 + MIN);
  assert.match(text, /your team 0\/1, Team B 1\/1/);
  assert.match(text, /haven’t checked in yet/);
});

const view = (w, extra = {}) => ({ b: w.b, f: w.b.fixtures[0], home: w.ctx.teams.get('a'), away: w.ctx.teams.get('b'), result: null, votes: { status: 'none' }, url: 'https://x.test/match/e1/m1', ...extra });

test('call staff: the bot answers what it can; players and "other" go straight to a person', () => {
  const w = world({ event: { teamSize: 1, flow: { on: true, readyUp: true, auto: true } } });
  assert.match(firstAnswer('n', view(w), T0 + MIN), /forfeits by itself/);
  assert.match(firstAnswer('s', view(w, { votes: { status: 'disputed' } }), T0), /bot decides from the screenshot/);
  assert.match(firstAnswer('t', view(w), T0), /Report the score first/);
  assert.equal(firstAnswer('p', view(w), T0), null);
  assert.equal(firstAnswer('o', view(w), T0), null);
});

test('call staff: one card per match, a ping at most every 10 minutes, none once someone is on it', () => {
  const info = { docId: 'e1__m1', eventId: 'e1', fixtureId: 'm1', reason: 'n', note: '', user: { id: '1' }, playerName: 'Pa' };
  const one = addCall({}, info, T0);
  assert.equal(one.ping, true);
  assert.equal(addCall({ e1__m1: one.call }, info, T0 + MIN).dupe, true);
  const two = addCall({ e1__m1: one.call }, { ...info, user: { id: '2' } }, T0 + MIN);
  assert.deepEqual([two.ping, two.call.items.length], [false, 2]);
  assert.equal(addCall({ e1__m1: two.call }, { ...info, reason: 's' }, T0 + 11 * MIN).ping, true);
  assert.equal(addCall({ e1__m1: { ...two.call, takenBy: 'Jo' } }, { ...info, reason: 's' }, T0 + 11 * MIN).ping, false);
  const card = callCard(addCall({}, { ...info, reason: 'p', note: 'hey @everyone\n**x**' }, T0).call, { title: 'A v B' });
  assert.ok(!card.embed.description.includes('@everyone') && !card.embed.description.includes('**x**'));
});

test('staff desk: the call pings Staff, 👀 and ✅ answer in the match post, and its text stays out of the public store', async () => {
  const posts = []; const edits = []; const told = []; const meta = new Map(); const db = new Map();
  const io = { async post(b) { posts.push(b); return `m${posts.length}`; }, async edit(id, b) { edits.push([id, b]); }, async remove() {} };
  const rest = { uid: 'bot', async token() {}, async list(c) { return [...db].filter(([k]) => k.startsWith(`${c}/`)).map(([k, data]) => ({ id: k.split('/')[1], data })); }, async commit(ws) { for (const w of ws) (w.delete ? db.delete(w.delete) : db.set(w.path, w.data)); } };
  const site = { async query() { return []; }, async queryIn() { return []; }, async list() { return []; }, async get() { return null; } };
  const store = { getMeta: (k) => meta.get(k), async setMeta(k, v) { meta.set(k, v); } };
  const make = () => Object.assign(new StaffDesk({ io, site, rest, store, config: { staffRoleIds: ['55'] }, log: quietLog, now: () => T0 }), { tellMatch: async (t, x) => told.push([t, x]) });
  let desk = make();
  await desk.sync();
  const info = { docId: 'e1__m1', eventId: 'e1', fixtureId: 'm1', reason: 'p', note: 'SECRET words', user: { id: '1', name: 'x' }, playerName: 'Pa', title: 'A v B', threadId: '777' };
  assert.deepEqual(await desk.call(info), { dupe: false, takenBy: null });
  assert.equal(posts[0].content, '<@&55>');
  assert.match(posts[0].embeds[0].description, /SECRET words/);
  assert.ok(!JSON.stringify([...meta]).includes('SECRET'), 'the store’s meta is public');
  await desk.sync();
  assert.equal(posts.length, 1);
  assert.equal(edits.length, 0, 'nothing changed, so nothing is edited');
  // After a restart it still knows.
  desk = make();
  await desk.sync();
  assert.equal(posts.length, 1);
  const [take, yes] = posts[0].components[0].components.map((b) => b.custom_id);
  assert.match((await desk.button(take, { id: '9', name: 'Nope', isStaff: false })).reply, /Only staff/);
  assert.ok((await desk.button(take, { id: '9', name: 'Jo', isStaff: true })).body);
  assert.match((await desk.button(take, { id: '8', name: 'Al', isStaff: true })).reply, /Jo is already/);
  assert.match((await desk.button(yes, { id: '9', name: 'Jo', isStaff: true })).done, /Sorted/);
  assert.deepEqual(told.map(([t]) => t), ['777', '777']);
  assert.equal(db.size, 0, 'the note is gone once it’s sorted');
  await desk.sync();
  assert.equal(posts.length, 1);
});

test('after the event: one post, the predictor role, a poll, then the community MVP', async () => {
  const stats = (h, a) => ({ [`p${h}`]: line(h, 12), [`p${a}`]: line(a, 6) });
  const w = world({ results: {
    m1: { sets: W, playerStats: stats('a', 'b'), enteredAt: T0 + 15 * MIN, statsStatus: 'reviewed' },
    m2: { sets: W, playerStats: stats('b', 'c'), enteredAt: T0 + 30 * MIN, statsStatus: 'reviewed' },
    m3: { sets: W, playerStats: stats('c', 'a'), enteredAt: T0 + 45 * MIN, statsStatus: 'reviewed' },
    'finals-final': { sets: W, playerStats: {}, enteredAt: T0 + 70 * MIN, statsStatus: 'pending' },
  } });
  w.b.fixtures.push(w.f('finals-final', 'a', 'b', 100005, { stage: 'playoffs', bestOf: 3 }));
  const posts = []; const roles = []; const meta = new Map(); let doc = null; let now = T0 + 85 * MIN; let poll = { ended: false, votes: [0, 0, 0] };
  const run = new AfterEvent({
    io: { async createThread(name, first) { posts.push([name, first]); return { threadId: 't1', messageId: 't1' }; }, async post(m) { posts.push(['post', m]); return `m${posts.length}`; }, async pollVotes() { return poll; } },
    roleIo: { async roles() { return new Map(roles.length ? [['r1', {}]] : []); }, async createRole(r) { roles.push(r.name); return 'r1'; }, async addRole(u) { roles.push(u); }, async removeRole() {} },
    site: { ready: () => true, bundles: () => [w.b], teams: w.ctx.teams, players: w.ctx.players },
    reader: { async list() { return [{ id: 'free', data: { playerId: 'free', champion: { teamId: 'a', at: T0 - MIN }, picks: {} } }]; } },
    rest: { async get() { return doc; }, async commit([x]) { doc = x.data; } },
    store: { getMeta: (k) => meta.get(k), async setMeta(k, v) { meta.set(k, v); } }, config: { siteUrl: 'https://x.test' }, log: quietLog, now: () => now,
  });
  await run.sync();
  assert.equal(posts.length, 0, 'the final’s stats are still coming');
  now = T0 + 161 * MIN;
  await run.sync();
  assert.equal(posts.length, 2);
  assert.match(posts[0][1].content, /Best predictor:\*\* \*\*Free\*\* with 5 points/);
  assert.equal(posts[0][1].components[0].components[0].url, 'https://x.test/recap/e1');
  assert.equal(posts[1][1].poll.answers.length, 3);
  assert.deepEqual(roles, ['🔮 Best Predictor', did(9)]);
  await run.sync();
  assert.equal(posts.length, 2, 'once only');
  const order = meta.get('afterEvent').e1.nominees.map((n) => n.playerId);
  now += 24 * 3600e3 + MIN;
  poll = { ended: true, votes: order.map((p) => (p === 'pc' ? 4 : 1)) };
  await run.sync();
  await run.sync();
  assert.equal(posts.length, 3);
  assert.match(posts[2][1].content, /Community MVP of Debut:\*\* \*\*Pc\*\*, with 4 of 6 votes/);
  assert.deepEqual(doc.e1, { predictors: ['free'], points: 5, mvp: ['pc'], votes: 4, total: 6 });
  assert.equal(dueAfter({ ...w.b, event: { ...w.b.event, date: Date.UTC(2026, 11, 20) } }, now), false, 'older events are left alone');
  assert.deepEqual(pollWinners([{ playerId: 'x' }], [0]).ids, []);
});

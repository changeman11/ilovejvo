import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planPings, chunks } from '../src/logic/event-pings.js';

const H = 3600e3;
const A = '111111111111111111';
const B = '222222222222222222';
const C = '333333333333333333';
const start = 10 * 24 * H;
const ctx = (extra = {}) => ({
  event: { id: 'ev', title: 'Night', published: true, status: 'upcoming', date: start, teamSize: 3, subs: 1, flow: { readyUp: true }, ...extra },
  teamIds: ['reef', 'tide'],
  teams: new Map([['reef', { name: 'Reef' }], ['tide', { name: 'Tide' }]]),
  players: new Map([['a', { teamId: 'reef', discordId: A }], ['b', { teamId: 'reef', discordId: B }], ['c', { teamId: 'tide', discordId: C }], ['d', { teamId: 'tide' }], ['e', { teamId: 'tide' }]]),
  rosters: {},
  checkins: [],
});

test('roster reminders: 24 h and 2 h before, only clubs short of players, once each', () => {
  const sent = new Set();
  const p = planPings({ events: [ctx()], now: start - 20 * H, sent, siteUrl: 'https://s' });
  assert.equal(p.length, 1);
  assert.equal(p[0].kind, 'roster24');
  assert.match(p[0].content, /Reef\*\* 2\/3/);
  assert.doesNotMatch(p[0].content, /Tide/, 'Tide has 3: not pinged');
  assert.deepEqual(p[0].userIds, [A, B]);
  sent.add(p[0].key);
  assert.equal(planPings({ events: [ctx()], now: start - 19 * H, sent }).length, 0, 'once');
  assert.equal(planPings({ events: [ctx()], now: start - H, sent })[0].kind, 'roster2');
});

test('at the start: everyone told to check in; 10 minutes in: only those still out', () => {
  const p = planPings({ events: [ctx()], now: start + 60e3, sent: new Set(['ev:roster24', 'ev:roster2']) });
  assert.equal(p[0].kind, 'start');
  assert.match(p[0].content, /Check in now/);
  assert.deepEqual(p[0].userIds.sort(), [A, B, C].sort());
  const later = ctx();
  later.checkins = [{ playerId: 'a' }, { playerId: 'c' }];
  const q = planPings({ events: [later], now: start + 11 * 60e3, sent: new Set(['ev:roster24', 'ev:roster2', 'ev:start']) });
  assert.equal(q[0].kind, 'checkin2');
  assert.deepEqual(q[0].userIds, [B]);
  // No check-in: "matches are open", and no reminder.
  const open = planPings({ events: [ctx({ flow: {} })], now: start + 60e3, sent: new Set(['ev:roster24', 'ev:roster2']) });
  assert.match(open[0].content, /first matches are open/);
});

test('missed windows and TBD events are skipped; long messages split at lines', () => {
  assert.equal(planPings({ events: [ctx()], now: start + 2 * H, sent: new Set() }).filter((x) => x.content).length, 0);
  assert.equal(planPings({ events: [ctx({ timeTbd: true })], now: start - H, sent: new Set() }).length, 0);
  const long = Array.from({ length: 100 }, (_, i) => `line ${i} ${'x'.repeat(40)}`).join('\n');
  const parts = chunks(long);
  assert.ok(parts.length > 1 && parts.every((x) => x.length <= 1900));
  assert.equal(parts.join('\n'), long);
});

test('subs on the event roster are pinged too (club players + roster)', () => {
  const c = ctx();
  c.players.set('s', { teamId: null, discordId: '444444444444444444' });
  c.rosters = { reef: { playerIds: ['s'] } };
  const p = planPings({ events: [c], now: start + 60e3, sent: new Set(['ev:roster24', 'ev:roster2']) });
  assert.ok(p[0].userIds.includes('444444444444444444'));
  assert.ok(p[0].userIds.includes(A));
});

test('🎟️ Event Player: clubs in the event, roster subs and solos; not pre-launch or long-finished events', async () => {
  const { eventPlayerIds } = await import('../src/event-role.js');
  const players = new Map([['a', { teamId: 'reef', discordId: A }], ['s', { discordId: B }], ['solo', { discordId: C }], ['x', { teamId: 'other', discordId: '444444444444444444' }]]);
  const teams = new Map([['reef', { name: 'Reef' }], ['other', { name: 'Other' }]]);
  const now = 3e12;
  const ev = (extra) => ({ event: { id: 'e', published: true, status: 'upcoming', date: now + 3600e3, ...extra }, teamIds: ['reef'], rosters: { reef: { playerIds: ['s'] } }, soloIds: ['solo'] });
  assert.deepEqual([...eventPlayerIds({ events: [ev({})], teams, players, now })].sort(), [A, B, C].sort());
  assert.equal(eventPlayerIds({ events: [ev({ date: 1000 })], teams, players, now }).size, 0, 'pre-launch');
  assert.equal(eventPlayerIds({ events: [ev({ date: now - 13 * 3600e3 })], teams, players, now }).size, 0, 'started over 12 h ago');
  assert.equal(eventPlayerIds({ events: [ev({ status: 'finished' })], teams, players, now }).size, 0);
});

test('missing stats nudges: every 15 minutes, at most 3; a new unreadable screenshot warns straight away; none for walkovers', async () => {
  const { statsNudgeDue, statsStillMissing, statsNudgeText } = await import('../src/logic/matches.js');
  const M = 60e3;
  const result = { sets: [{ home: 10, away: 5 }], statsStatus: 'pending', playerStats: {} };
  assert.equal(statsNudgeDue({ result, subs: [], thread: { doneAt: 0 }, now: 3 * M }), null, 'not before 5 minutes');
  assert.deepEqual(statsNudgeDue({ result, subs: [], thread: { doneAt: 0 }, now: 6 * M }), { kind: 'noShot', n: 1, last: false });
  assert.equal(statsNudgeDue({ result, subs: [], thread: { doneAt: 0, nudges: 1, nudgedAt: 6 * M }, now: 15 * M }), null, 'waits 15 minutes');
  assert.equal(statsNudgeDue({ result, subs: [], thread: { doneAt: 0, nudges: 2, nudgedAt: 0 }, now: 200 * M }).last, true, 'the 3rd is the last');
  assert.equal(statsNudgeDue({ result, subs: [], thread: { doneAt: 0, nudges: 3, nudgedAt: 0 }, now: 200 * M }), null, 'then it stops');
  const walkover = { sets: [{ home: 10, away: 0 }, { home: 10, away: 0 }], statsStatus: 'pending', playerStats: {} };
  assert.equal(statsNudgeDue({ result: walkover, subs: [], thread: { doneAt: 0 }, now: 60 * M }), null, '10-0 10-0: no screenshot needed');
  assert.equal(statsStillMissing({ result: walkover, subs: [], thread: { doneAt: 0 }, now: 60 * M }), true, 'a real 10-0 10-0 still waits for a screenshot, quietly');
  const { needsScreenshot } = await import('../src/logic/matches.js');
  assert.equal(needsScreenshot(walkover, []), true, 'still looks for one in the thread');
  assert.equal(needsScreenshot({ ...walkover, forfeit: { teamId: 'x' } }, []), false, 'a recorded forfeit needs none');
  assert.match(statsNudgeText({ kind: 'noShot', n: 3, last: true }, { ids: [] }), /last reminder/);
  const unread = { ...result, statsDraft: { shot: 'a.png', error: 'no stats table found' } };
  assert.equal(statsNudgeDue({ result: unread, subs: [], thread: { doneAt: 0, nudges: 3, nudgedAt: M }, now: 2 * M }).kind, 'unread', 'new screenshot: straight away');
  assert.equal(statsNudgeDue({ result: unread, subs: [], thread: { doneAt: 0, nudges: 3, nudgedAt: M, unreadNudged: 'a.png' }, now: 2 * M }), null);
  assert.equal(statsNudgeDue({ result: { ...result, statsStatus: 'reviewed' }, subs: [], thread: { doneAt: 0 }, now: 10 * M }), null, 'stats done: stops');
  assert.equal(statsStillMissing({ result, subs: [], thread: { doneAt: 0 }, now: 6 * 60 * M }), true);
  assert.equal(statsStillMissing({ result, subs: [], thread: { doneAt: 0 }, now: 13 * 60 * M }), false);
  const text = statsNudgeText({ kind: 'unread', n: 2, error: 'x' }, { ids: ['111111111111111111'], link: 'https://s/m' });
  assert.ok(text.startsWith('📐 <@111111111111111111>\n**That screenshot is cropped or the wrong screen**'));
  assert.match(text, /reminder 2/);
  assert.ok(text.includes('Fix this result** → add it (https://s/m)'));
});

test('withdrawn clubs: disbanded or taken out of an auto-fixture event forfeit their unplayed matches', async () => {
  const { forfeitsDue } = await import('../src/withdrawals.js');
  const teams = new Map([['a', {}], ['b', {}], ['gone', { status: 'disbanded' }], ['out', {}], ['mix', { mix: true }]]);
  const event = { published: true, status: 'upcoming', fixturesLockedAt: 1, autoFixtures: 'once', teamIds: [] };
  const fixtures = [
    { id: 'played', homeTeamId: 'a', awayTeamId: 'gone' },
    { id: 'f1', homeTeamId: 'a', awayTeamId: 'gone' },
    { id: 'f2', homeTeamId: 'out', awayTeamId: 'b' },
    { id: 'f3', homeTeamId: 'a', awayTeamId: 'b' },
    { id: 'f4', homeTeamId: 'gone', awayTeamId: 'out' },
    { id: 'tbd', homeTeamId: 'gone', awayTeamId: null },
  ];
  const due = forfeitsDue({ event, fixtures, results: { played: {} }, entryIds: ['a', 'b', 'mix'], teams });
  assert.deepEqual(due.map((d) => [d.fixture.id, d.teamId]), [['f1', 'gone'], ['f2', 'out']]);
  // Manual-fixture events: only disbanded clubs count (who's "in" isn't tracked there).
  assert.deepEqual(forfeitsDue({ event: { ...event, autoFixtures: 'off' }, fixtures, results: {}, entryIds: [], teams }).map((d) => d.fixture.id), ['played', 'f1', 'f4']);
  assert.equal(forfeitsDue({ event: { ...event, fixturesLockedAt: null }, fixtures, results: {}, entryIds: [], teams }).length, 0, 'not locked yet: fixtures rebuild by themselves');
});

test('several screenshots of one match: each team from the reading that has most of it', async () => {
  const { mergeReadings, shotsFor } = await import('../src/logic/reading.js');
  const l = (side, row) => ({ side, row, stats: {} });
  const top = { lines: [l(0, 0), l(0, 1), l(0, 2), l(0, 3)] };
  const bottom = { lines: [l(0, 0), l(0, 1), l(1, 0), l(1, 1), l(1, 2), l(1, 3)] };
  const m = mergeReadings([{ error: 'no stats table found' }, top, bottom]);
  assert.equal(m.lines.filter((x) => x.side === 0).length, 4);
  assert.equal(m.lines.filter((x) => x.side === 1).length, 4);
  assert.equal(mergeReadings([{ error: 'x' }]).error, 'x');
  assert.deepEqual(shotsFor({ threadShots: ['c.png', 'd.gif'] }, [{ id: 'v', screenshotPaths: ['a.webp', 'b.png'] }]), ['a.webp', 'b.png', 'c.png']);
});

test('tourney-night fixes (2026-12-27): withdrawn after the lock, winner pick, missed agreements, conceding', async () => {
  const { forfeitsDue } = await import('../src/withdrawals.js');
  const { orientSets, missedAgreement, isWalkover, concededResult } = await import('../src/logic/matches.js');
  const { forfeitSets } = await import('../src/site-rules/results.js');
  const teams = new Map([['a', {}], ['b', {}], ['c', {}]]);
  const event = { published: true, status: 'upcoming', fixturesLockedAt: 1, autoFixtures: 'once', teamIds: [] };
  const fixtures = [{ id: 'f1', homeTeamId: 'a', awayTeamId: 'b' }, { id: 'f2', homeTeamId: 'c', awayTeamId: 'a' }, { id: 'f3', homeTeamId: 'b', awayTeamId: 'c' }];
  const due = forfeitsDue({ event, fixtures, results: {}, entryIds: ['a', 'b', 'c'], teams, withdrawnIds: ['a'] });
  assert.deepEqual(due.map((d) => [d.fixture.id, d.teamId]), [['f1', 'a'], ['f2', 'a']]);

  const sets = [{ home: 6, away: 10 }, { home: 10, away: 4 }, { home: 5, away: 10 }]; // away won
  assert.deepEqual(orientSets(sets, 'away'), { sets, flipped: false });
  assert.deepEqual(orientSets(sets, 'home').sets, [{ home: 10, away: 6 }, { home: 4, away: 10 }, { home: 10, away: 5 }]);
  assert.equal(orientSets(sets, undefined).flipped, false);

  const b = { event: { id: 'e' }, season: { format: { bestOf: 3, pointsPerSet: 10, decidingSetPoints: 10, winBy: 2, cap: null } } };
  const fx = { id: 'f1', homeTeamId: 'a', awayTeamId: 'b' };
  const won = [{ home: 10, away: 5 }, { home: 10, away: 6 }];
  const subs = [
    { id: 'f1__p1', fixtureId: 'f1', teamId: 'a', sets: won, updatedAt: 2 },
    { id: 'f1__p2', fixtureId: 'f1', teamId: 'b', sets: won, updatedAt: 1 },
  ];
  const r = missedAgreement({ b, fixture: fx, subs });
  assert.deepEqual(r.confirmedBy, ['f1__p1', 'f1__p2']);
  assert.equal(missedAgreement({ b, fixture: fx, subs: [subs[0], { ...subs[1], sets: [{ home: 5, away: 10 }, { home: 6, away: 10 }] }] }), null);

  assert.equal(isWalkover({ sets: [{ home: 0, away: 10 }, { home: 0, away: 10 }] }), true);
  assert.equal(isWalkover({ sets: [{ home: 0, away: 10 }, { home: 10, away: 8 }] }), false);
  const c = concededResult({ fixture: fx, format: b.season.format, teamId: 'a', playerId: 'p1', forfeitSets });
  assert.deepEqual(c.forfeit, { teamId: 'a' });
  assert.equal(c.concededBy, 'p1');
  assert.ok(c.sets.every((s) => s.home === 0 && s.away === 10));
});

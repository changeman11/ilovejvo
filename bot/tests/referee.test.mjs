import test from 'node:test';
import assert from 'node:assert/strict';
import { refereeActions, teamPoints, isFlipped, flipSets, settleDispute, canStillChange, statsToPublish } from '../src/logic/referee.js';

const MIN = 60000; const T0 = 1_800_000_000_000;
const keys = ['pts', 'spk', 'blk', 'rec', 'set', 'ast', 'ace', 'dig'];
const inTeam = (team, n) => Array.from({ length: n }, (_, i) => ({ playerId: `${team}${i}`, teamId: team, at: T0 - MIN }));
const fx = (id, h, a, order, more = {}) => ({ id, homeTeamId: h, awayTeamId: a, order, scheduledAt: T0, ...more });
const bundle = (over = {}) => ({
  event: { id: 'e', published: true, status: 'upcoming', date: T0, teamSize: 4, flow: { auto: true, readyUp: true }, finals: { type: 'none' }, ...over.event },
  fixtures: over.fixtures ?? [fx('m1', 'a', 'b', 1)], results: over.results ?? {}, submissions: over.submissions ?? [],
  checkins: over.checkins ?? [...inTeam('a', 4), ...inTeam('b', 4)], rosters: {},
});
const vote = (team, sets, at, i = 0) => ({ id: `m1__${team}${i}`, fixtureId: 'm1', teamId: team, playerId: `${team}${i}`, sets, updatedAt: at });
const A = [{ home: 10, away: 4 }, { home: 10, away: 5 }]; const B = flipSets(A);

test('does nothing unless the event runs without staff', () => {
  const b = bundle({ event: { flow: { readyUp: true } }, checkins: [] });
  assert.deepEqual(refereeActions(b, T0 + 99 * MIN), []);
});

test('no-show: forfeits after 15 minutes, 5 for the next match; one short can play', () => {
  const b = bundle({ checkins: [...inTeam('a', 4), ...inTeam('b', 1)] });
  assert.equal(refereeActions(b, T0 + 14 * MIN).length, 0);
  const [x] = refereeActions(b, T0 + 15 * MIN);
  assert.equal(x.type, 'forfeit'); assert.equal(x.teamId, 'b');
  b.fixtures.push(fx('m2', 'c', 'b', 2)); b.checkins.push(...inTeam('c', 4));
  b.results.m1 = { sets: A, forfeit: { teamId: 'b' }, refereed: 'no-show', enteredAt: T0 + 15 * MIN };
  assert.equal(refereeActions(b, T0 + 19 * MIN).length, 0);
  assert.equal(refereeActions(b, T0 + 20 * MIN)[0].teamId, 'b');
  const short = bundle({ checkins: [...inTeam('a', 4), ...inTeam('b', 3)] });
  assert.equal(refereeActions(short, T0 + 15 * MIN)[0].type, 'start');
});

test('one team reports: accepted after 10 minutes; a dispute after 15; nothing at all after 60', () => {
  const one = bundle({ submissions: [vote('a', A, T0 + 20 * MIN)] });
  assert.equal(refereeActions(one, T0 + 29 * MIN).length, 0);
  assert.equal(refereeActions(one, T0 + 30 * MIN)[0].type, 'accept');
  const two = bundle({ submissions: [vote('a', A, T0 + 20 * MIN), vote('b', B, T0 + 21 * MIN)] });
  assert.equal(refereeActions(two, T0 + 35 * MIN).length, 0);
  assert.equal(refereeActions(two, T0 + 36 * MIN)[0].type, 'dispute');
  assert.equal(refereeActions(bundle(), T0 + 61 * MIN)[0].why, 'silent');
  assert.equal(refereeActions(bundle({ submissions: [vote('a', A, T0), vote('b', A, T0)] }), T0 + 99 * MIN).length, 0);
});

const rows = (left, right, l = 'a', r = 'b') => [...left.map((p, i) => ({ side: 'left', playerId: `${l}${i}`, name: `${l}${i}xx`, stats: stat(p) })), ...right.map((p, i) => ({ side: 'right', playerId: `${r}${i}`, name: `${r}${i}xx`, stats: stat(p) }))];
const stat = (p) => Object.fromEntries(keys.map((k) => [k, { value: k === 'pts' ? p : 1, sure: true }]));
const team = (pid) => pid[0];

test('flipped scores: only when the points clearly say so, whichever side a team is on', () => {
  const f = fx('m1', 'a', 'b', 1);
  const pts = teamPoints(rows([5, 5, 4, 4], [2, 2, 2, 2]), f, team, 4);
  assert.deepEqual(pts, { home: 18, away: 8 });
  assert.equal(isFlipped(pts, A), false); assert.equal(isFlipped(pts, B), true);
  assert.deepEqual(teamPoints(rows([2, 2, 2, 2], [5, 5, 4, 4], 'b', 'a'), f, team, 4), { home: 18, away: 8 });
  assert.equal(teamPoints(rows([5, 5, 4], [2, 2, 2, 2]), f, team, 4), null, 'a line missing');
  assert.equal(isFlipped({ home: 17, away: 16 }, [{ home: 10, away: 8 }, { home: 8, away: 10 }, { home: 8, away: 10 }]), false, 'too close to say');
});

test('disputes: screenshot, then the team that says it lost, then a captain, then the first', () => {
  const f = fx('m1', 'a', 'b', 1);
  const v = [vote('a', A, 1), vote('b', B, 2)];
  assert.equal(settleDispute(v, f, { points: { home: 8, away: 18 } }).vote.teamId, 'b');
  assert.equal(settleDispute(v, f).why, 'first');
  assert.equal(settleDispute(v, f, { isCaptain: (p) => p === 'b0' }).vote.teamId, 'b');
  const c = [vote('a', A, 1), vote('b', [{ home: 10, away: 6 }, { home: 10, away: 5 }], 2)];
  assert.equal(settleDispute(c, f).why, 'conceded');
});

test('a group score can’t change once the finals are drawn', () => {
  const b = bundle({ fixtures: [fx('m1', 'a', 'b', 1)] });
  assert.equal(canStillChange(b, b.fixtures[0]), true);
  b.fixtures.push(fx('finals-sf1', 'a', 'b', 9, { stage: 'playoffs' }));
  assert.equal(canStillChange(b, b.fixtures[0]), false);
});

test('publishing: clear readings after 5 minutes with the game’s MVP; doubtful ones wait', () => {
  const f = fx('m1', 'a', 'b', 1);
  const list = rows([5, 5, 4, 4], [2, 2, 2, 2]); list[2].mvp = true; list[5].mvp = true;
  const playersById = Object.fromEntries(list.map((r) => [r.playerId, { id: r.playerId, displayName: r.name, teamId: r.playerId[0] }]));
  const b = bundle({ results: { m1: { sets: A, statsStatus: 'pending', playerStats: {}, statsDraft: { reader: 'bot', readAt: T0, rows: list } } } });
  const go = (now = T0 + 6 * MIN) => statsToPublish(b, f, { playersById, now });
  assert.equal(go(T0 + 2 * MIN).wait, 'time for fixes');
  assert.equal(go().mvpPlayerId, 'a2', 'the winners’ badge, not the top scorer');
  assert.equal(Object.keys(go().playerStats).length, 8);
  list[0].stats.rec.sure = false; assert.equal(go().wait, 'unsure numbers'); list[0].stats.rec.sure = true;
  Object.assign(list[0], { editedBy: '9', editedAs: 'self', readStats: { pts: 1 } }); assert.match(go().wait, /changed/); delete list[0].editedBy;
  list[7].playerId = null; assert.equal(go().wait, 'who’s who');
  assert.equal(Object.keys(go(T0 + 46 * MIN).playerStats).length, 7);
});

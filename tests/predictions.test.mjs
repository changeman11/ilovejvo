// Predictions, rivalries and recap cards (public/js/rules/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchOpenForPicks, championOpen, predictionTable, bestPredictors, pickOutcome, pickSplit } from '../public/js/rules/predictions.js';
import { rivalry, rivalryLine } from '../public/js/rules/rivalry.js';
import { eventRecap, mvpNominees, recapReady, placing } from '../public/js/rules/recap.js';
import { seasonOf } from '../public/js/rules/award-event.js';

const MIN = 60000;
const T0 = Date.UTC(2027, 0, 9, 8);
const home = [{ home: 10, away: 5 }, { home: 10, away: 5 }];
const away = [{ home: 5, away: 10 }, { home: 10, away: 8 }, { home: 7, away: 10 }];
const line = (teamId, pts, extra = {}) => ({ teamId, pts, spk: 0, blk: 0, rec: 0, set: 0, ast: 0, ace: 0, dig: 0, ...extra });

// a, b, c in one group, then a final between 1st and 2nd.
function night(changes = {}) {
  const event = { id: 'e1', title: 'Night', published: true, status: 'upcoming', date: T0, teamIds: ['a', 'b', 'c'], finals: { type: 'final' }, flow: { on: true, breakMinutes: 5 }, ...changes.event };
  const f = (id, h, w, order, extra = {}) => ({ id, homeTeamId: h, awayTeamId: w, order, round: order, label: id, ...extra });
  return {
    event, season: seasonOf(event), teams: ['a', 'b', 'c'].map((id) => ({ id, name: id.toUpperCase() })),
    fixtures: [f('m1', 'a', 'b', 1), f('m2', 'b', 'c', 2), f('m3', 'c', 'a', 3), ...(changes.final ? [f('finals-final', 'a', 'b', 100005, { stage: 'playoffs', bestOf: 3 })] : [])],
    results: changes.results ?? {}, submissions: changes.submissions ?? [], checkins: [{ playerId: 'pa', teamId: 'a' }, { playerId: 'pb', teamId: 'b' }], rosters: {},
    playersById: { pa: { teamId: 'a' }, pb: { teamId: 'b' }, fan: { teamId: null }, fan2: { teamId: null } },
  };
}

test('picks: champion until the start, matches until they open, never your own team’s', () => {
  const b = night();
  assert.equal(championOpen(b.event, T0 - 1), true);
  assert.equal(championOpen(b.event, T0), false);
  assert.equal(championOpen({ ...b.event, predictions: false }, T0 - 1), false, 'switched off');
  assert.equal(matchOpenForPicks(b, b.fixtures[0], T0 - MIN), true);
  assert.equal(matchOpenForPicks(b, b.fixtures[0], T0 + MIN), false, 'on now');
  assert.equal(matchOpenForPicks(b, b.fixtures[1], T0 + MIN), true, 'b still has to finish m1');
  assert.equal(matchOpenForPicks(b, { ...b.fixtures[1], virtual: true }, T0 - MIN), false, 'drafts can still change');
  b.results.m1 = { sets: home, enteredAt: T0 + 15 * MIN };
  assert.equal(matchOpenForPicks(b, b.fixtures[1], T0 + 16 * MIN), false);
  assert.equal(pickOutcome(b, b.fixtures[0], { teamId: 'a', at: T0 - MIN }, 'pa'), 'void', 'own team');
  b.playersById.fan.teamId = 'a';
  assert.equal(pickOutcome(b, b.fixtures[0], { teamId: 'a', at: T0 - MIN }, 'fan'), 'right', 'joining a club later changes nothing');
});

test('points: 1 a match, 2 a knockout match, 5 for the champion; late picks and forfeits count for nothing', () => {
  const b = night({ final: true, results: {
    m1: { sets: home, enteredAt: T0 + 15 * MIN },
    m2: { sets: away, enteredAt: T0 + 30 * MIN },
    m3: { sets: home, forfeit: { teamId: 'a' }, enteredAt: T0 + 31 * MIN },
    'finals-final': { sets: home, enteredAt: T0 + 60 * MIN },
  } });
  const pick = (teamId, at) => ({ teamId, at });
  const docs = [
    { id: 'fan', champion: pick('a', T0 - MIN), picks: { m1: pick('a', T0 - MIN), m2: pick('b', T0 + 5 * MIN), m3: pick('c', T0), 'finals-final': pick('a', T0 + 33 * MIN) } },
    // m1 picked 10 minutes in, champion picked after the start: neither counts.
    { id: 'fan2', champion: pick('a', T0 + 10 * MIN), picks: { m1: pick('a', T0 + 10 * MIN), m2: pick('c', T0 + 5 * MIN) } },
    { id: 'pa', picks: { m1: pick('a', T0 - MIN) } },
  ];
  const t = predictionTable(b, docs);
  assert.deepEqual(t.map((r) => [r.playerId, r.points, r.right, r.wrong, r.rank]), [['fan', 8, 2, 1, 1], ['fan2', 1, 1, 0, 2]]);
  assert.deepEqual(bestPredictors(t).map((r) => r.playerId), ['fan']);
  assert.deepEqual(pickSplit(docs, b.fixtures[1]), { home: 1, away: 1, total: 2 });
  assert.deepEqual(bestPredictors(predictionTable(night(), docs)), [], 'nothing played yet');
});

test('a pick made while waiting still counts once the earlier match is in', () => {
  const b = night({ results: { m1: { sets: home, enteredAt: T0 + 15 * MIN }, m2: { sets: home, enteredAt: T0 + 30 * MIN } } });
  assert.equal(pickOutcome(b, b.fixtures[1], { teamId: 'b', at: T0 + 14 * MIN }, 'fan'), 'right');
  assert.equal(pickOutcome(b, b.fixtures[1], { teamId: 'b', at: T0 + 25 * MIN }, 'fan'), 'void');
});

test('rivalry: past meetings either way round, forfeits and the match itself left out', () => {
  const b = night({ final: true, results: { m1: { sets: home, enteredAt: 1 }, 'finals-final': { sets: away, enteredAt: 5 }, m2: { sets: home, enteredAt: 3 } } });
  const other = { ...night({ results: { m1: { sets: home, enteredAt: 9 } } }), event: { ...b.event, id: 'e2' } };
  other.fixtures[0] = { ...other.fixtures[0], homeTeamId: 'b', awayTeamId: 'a' };
  const forfeit = { ...night({ results: { m1: { sets: home, forfeit: { teamId: 'b' }, enteredAt: 10 } } }), event: { ...b.event, id: 'e3' } };
  const r = rivalry([b, other, forfeit], 'a', 'b');
  assert.deepEqual([r.a, r.b, r.setsA, r.setsB], [1, 2, 3, 4]);
  assert.deepEqual(r.meetings.map((m) => m.at), [9, 5, 1]);
  assert.equal(rivalryLine(r, 'A', 'B'), 'B lead 2–1');
  assert.equal(rivalryLine(rivalry([b, other], 'a', 'b', { skip: 'e2/m1' }), 'A', 'B'), 'All square at 1–1');
  assert.equal(rivalry([b, other], 'a', 'b', { before: 5 }).meetings.length, 1, 'only meetings before then');
  assert.equal(rivalryLine(rivalry([b], 'a', 'zz'), 'A', 'Z'), 'First meeting');
});

test('recap: record, best stat by rank, MVPs, placing; and the MVP nominees', () => {
  const b = night({ final: true, results: {
    m1: { sets: home, playerStats: { pa: line('a', 12), a2: line('a', 5, { dig: 9 }), pb: line('b', 8, { dig: 2 }) } },
    m2: { sets: home, playerStats: { pb: line('b', 9), pc: line('c', 3) } },
    m3: { sets: away, playerStats: { pc: line('c', 4), pa: line('a', 11), a2: line('a', 3, { dig: 7 }) } },
    'finals-final': { sets: home, playerStats: { pa: line('a', 10), a2: line('a', 6, { dig: 4 }), pb: line('b', 7) } },
  } });
  b.checkins = [{ playerId: 'sub', teamId: 'b' }];
  assert.equal(recapReady(b, T0 + 90 * MIN), true);
  assert.equal(recapReady(night({ results: { m1: { sets: home } } }), T0 + 20 * MIN), false, 'still going');
  const pa = eventRecap(b, 'pa');
  assert.deepEqual([pa.matches, pa.wins, pa.losses, pa.mvps, pa.placeLabel, pa.best.key, pa.best.value, pa.best.rank], [3, 3, 0, 3, 'Champions', 'pts', 33, 1]);
  assert.deepEqual([eventRecap(b, 'a2').best.key, eventRecap(b, 'a2').best.value], ['dig', 20]);
  const sub = eventRecap(b, 'sub');
  assert.deepEqual([sub.hasStats, sub.matches, sub.wins, sub.placeLabel, sub.best], [false, 3, 1, 'Runners-up', null], 'no stats: the team’s record');
  assert.equal(eventRecap(b, 'fan'), null);
  assert.equal(placing(b, 'c').label, 'Took part');
  const n = mvpNominees(b, { max: 3 });
  assert.deepEqual(n.map((x) => x.playerId), ['pa', 'pb', 'a2']);
});

// Predictions (added 2026-12-28): anyone with a profile picks who wins each match, and the event's
// champion. Just for fun, no money. Pure, shared with the bot (bot/src/site-rules/).
//
// events/{e}/predictions/{playerId} = { playerId, uid, champion: { teamId, at }, picks: { fixtureId:
//   { teamId, at } }, last, updatedAt }. `at` = the server's time (firestore.rules), so a pick made
//   after its match opened never counts, whatever the browser says.
// - Champion: until the event starts. Matches: from when the fixtures are saved until the match opens.
// - Nobody picks a match their own team plays in (so nobody gains from their own team losing).
// - Forfeits count for nobody. Points are worked out from results, never stored.
import { matchState, openedAt, startAt } from './flow.js';
import { checkResult } from './match.js';
import { formatFor } from './season.js';
import { podium } from './podium.js';
import { isPreLaunch } from './eras.js';

export const POINTS = { match: 1, knockout: 2, champion: 5 };
const GRACE = 60 * 1000;

const SINCE = Date.UTC(2026, 11, 27, 13); // midnight 28 Dec in Sydney: events before predictions existed have none

export const predictionsOn = (event) => !(event?.date && event.date < SINCE) && event?.published !== false && event?.predictions !== false && event?.status !== 'cancelled' && !isPreLaunch(event);

export function championOpen(event, now) {
  if (!predictionsOn(event) || event.status !== 'upcoming') return false;
  const start = startAt(event);
  return !start || now < start;
}

// Does this player play for either team in this match? (club, event roster, or checked in with them)
export function playsIn(b, f, playerId) {
  const teams = [f.homeTeamId, f.awayTeamId];
  return teams.includes(b.playersById?.[playerId]?.teamId)
    || teams.some((t) => (b.rosters?.[t]?.playerIds ?? []).includes(playerId))
    || (b.checkins ?? []).some((c) => c.playerId === playerId && teams.includes(c.teamId));
}

// Can this match be picked right now? (saved, both teams known, not open yet)
export function matchOpenForPicks(b, f, now) {
  if (!predictionsOn(b.event) || b.event.status !== 'upcoming') return false;
  if (f.virtual || !f.homeTeamId || !f.awayTeamId || b.results?.[f.id]) return false;
  if ((b.submissions ?? []).some((s) => s.fixtureId === f.id)) return false;
  const s = matchState(b, f, now);
  if (s.legacy) { const start = startAt(b.event); return Boolean(start) && now < start; }
  return ['before', 'waiting', 'ready', 'break'].includes(s.state);
}

function winnerId(b, f) {
  const r = b.results?.[f.id];
  if (!r || r.forfeit || !f.homeTeamId || !f.awayTeamId) return null;
  const check = checkResult(r.sets, formatFor(b.season, f));
  return check.ok ? (check.winner === 'home' ? f.homeTeamId : f.awayTeamId) : null;
}

export const matchPoints = (f) => (f.stage === 'playoffs' ? POINTS.knockout : POINTS.match);

// Were they in one of this match's teams at this event? (Their club today doesn't matter: they may
// have moved since. firestore.rules refuses picks on your own club's matches when they're made.)
const playedIn = (b, f, playerId) => playsIn({ ...b, playersById: {} }, f, playerId);

// One pick's outcome: 'right' | 'wrong' | 'void' (forfeit, too late, own team) | 'open' (no result yet)
export function pickOutcome(b, f, pick, playerId) {
  const opened = openedAt(b, f);
  if (playedIn(b, f, playerId) || (opened && (pick.at ?? 0) > opened + GRACE && (b.results?.[f.id] || (b.submissions ?? []).some((s) => s.fixtureId === f.id)))) return 'void';
  if (!b.results?.[f.id]) return 'open';
  const won = winnerId(b, f);
  if (!won) return 'void';
  return pick.teamId === won ? 'right' : 'wrong';
}

// The leaderboard: [{ playerId, points, right, wrong, champion: teamId|null, championRight: bool|null, rank }]
// best first. Ties on points are split by fewer wrong picks; still level = the same rank.
export function predictionTable(b, docs) {
  let champs = null;
  try { champs = podium(b)?.places.find((p) => p.place === 1)?.teamIds ?? null; } catch { /* not decided */ }
  const start = startAt(b.event);
  const byId = new Map(b.fixtures.filter((f) => !f.virtual).map((f) => [f.id, f]));
  const rows = docs.map((d) => {
    const row = { playerId: d.playerId ?? d.id, points: 0, right: 0, wrong: 0, picks: 0, champion: d.champion?.teamId ?? null, championRight: null };
    for (const [fid, pick] of Object.entries(d.picks ?? {})) {
      const f = byId.get(fid);
      if (!f || !pick?.teamId) continue;
      const out = pickOutcome(b, f, pick, row.playerId);
      if (out !== 'void') row.picks++;
      if (out === 'right') { row.right++; row.points += matchPoints(f); }
      if (out === 'wrong') row.wrong++;
    }
    if (row.champion && start && (d.champion.at ?? 0) > start + GRACE) row.champion = null;
    if (row.champion && champs) {
      row.championRight = champs.length === 1 && champs[0] === row.champion;
      if (row.championRight) row.points += POINTS.champion;
    }
    return row;
  }).filter((r) => r.picks || r.champion);
  rows.sort((x, y) => y.points - x.points || x.wrong - y.wrong || y.right - x.right || x.playerId.localeCompare(y.playerId));
  rows.forEach((r, i) => {
    const up = rows[i - 1];
    r.rank = up && up.points === r.points && up.wrong === r.wrong && up.right === r.right ? up.rank : i + 1;
  });
  return rows;
}

// Who predicted best (everyone level on 1st), once somebody has points.
export const bestPredictors = (rows) => rows.filter((r) => r.rank === 1 && r.points > 0);

// How everyone picked one match: { home, away, total }. fixture 'champion' -> Map teamId -> count.
export function pickSplit(docs, f) {
  const ids = docs.map((d) => d.picks?.[f.id]?.teamId);
  const home = ids.filter((x) => x === f.homeTeamId).length;
  const away = ids.filter((x) => x === f.awayTeamId).length;
  return { home, away, total: home + away };
}
export function championSplit(docs) {
  const out = new Map();
  for (const d of docs) if (d.champion?.teamId) out.set(d.champion.teamId, (out.get(d.champion.teamId) ?? 0) + 1);
  return out;
}

// The referee's decisions (bot/src/referee.js): what the bot does when an event runs without staff
// (event.flow.auto === true, 2026-12-12). Pure, tested in bot/tests/referee.test.mjs.
import { matchState, flowOf, checkedIn, readyNeeded } from '../site-rules/flow.js';
import { checkResult } from '../site-rules/match.js';
import { statFlags } from '../site-rules/stat-checks.js';
import { draftSummary, playerStatsFromDraft, draftMvp } from '../site-rules/stats-draft.js';
import { matchMvp } from '../site-rules/results.js';
import { formatOf } from './matches.js';
import { DEFAULT_STATS } from '../site-rules/defaults.js';

const MIN = 60000;
// Minutes. Measured on TOURNAMENT 2: every club had checked in by the start, the second team's vote
// came within 7 minutes of the first, and a match took about 14.
export const WAITS = {
  noShow: 15, // a match is ready but a team hasn't checked in: they forfeit it
  noShowAgain: 5, // the same team still isn't there for its next match
  oneSided: 10, // only one team has reported: their score stands
  dispute: 15, // the teams' scores don't match: the bot decides
  silent: 60, // nobody has reported at all
  publish: 5, // stats are read and clear: time for players to fix their line
  unnamed: 45, // a name nobody has claimed: publish the rest
};

export const isAuto = (event) => event?.published !== false && event?.status === 'upcoming' && flowOf(event)?.auto === true;

const newest = (list) => Math.max(0, ...list.map((s) => s.updatedAt ?? s.createdAt ?? 0));
const voteKey = (sets) => sets.map((s) => `${s.home}-${s.away}`).join(',');

// Matches won so far, for choosing between two teams that both went quiet.
function wins(b, teamId) {
  return b.fixtures.filter((f) => {
    const r = b.results[f.id];
    if (!r?.sets?.length || (f.homeTeamId !== teamId && f.awayTeamId !== teamId)) return false;
    const home = r.sets.filter((s) => s.home > s.away).length > r.sets.length / 2;
    return (home ? f.homeTeamId : f.awayTeamId) === teamId;
  }).length;
}

// -> [{ type: 'start'|'forfeit'|'accept'|'dispute', f, teamId?, vote?, why }]
export function refereeActions(b, now, waits = WAITS) {
  if (!isAuto(b.event)) return [];
  const out = [];
  for (const f of b.fixtures) {
    const s = matchState(b, f, now);
    if (s.state === 'ready') {
      const need = readyNeeded(b.event);
      const repeat = (teamId) => Object.entries(b.results).some(([id, r]) => r.refereed === 'no-show' && r.forfeit?.teamId === teamId && id !== f.id);
      const n = { home: checkedIn(b, f.homeTeamId).length, away: checkedIn(b, f.awayTeamId).length };
      // One short is enough to play (the game fills in a computer player).
      const enough = Math.max(1, need - 1);
      const out4 = ['home', 'away'].filter((k) => n[k] < enough);
      const again = out4.length === 1 && repeat(out4[0] === 'home' ? f.homeTeamId : f.awayTeamId);
      if (now - s.since < (again ? waits.noShowAgain : waits.noShow) * MIN) continue;
      if (!out4.length) { out.push({ type: 'start', f, why: 'short-handed' }); continue; }
      // Both missing: the one with fewer players there, else fewer wins.
      const loser = out4.length === 1 ? out4[0]
        : n.home !== n.away ? (n.home < n.away ? 'home' : 'away')
          : wins(b, f.homeTeamId) < wins(b, f.awayTeamId) ? 'home' : 'away';
      out.push({ type: 'forfeit', f, teamId: loser === 'home' ? f.homeTeamId : f.awayTeamId, why: 'no-show' });
      continue;
    }
    if (s.state !== 'open') continue;
    const subs = b.submissions.filter((v) => v.fixtureId === f.id);
    const ok = subs.filter((v) => checkResult(v.sets ?? [], formatOf(b, f)).ok);
    if (s.votes === 'waiting' && ok.length && now - newest(subs) >= waits.oneSided * MIN) {
      const vote = [...ok].sort((x, y) => (y.updatedAt ?? 0) - (x.updatedAt ?? 0))[0];
      out.push({ type: 'accept', f, vote, why: 'one-sided' });
    } else if (s.votes === 'disputed' && ok.length && now - newest(subs) >= waits.dispute * MIN) {
      out.push({ type: 'dispute', f, votes: ok });
    } else if (s.votes === 'none' && s.since && now - s.since >= waits.silent * MIN) {
      out.push({ type: 'forfeit', f, teamId: wins(b, f.homeTeamId) < wins(b, f.awayTeamId) ? f.homeTeamId : f.awayTeamId, why: 'silent' });
    }
  }
  return out;
}

// ---------- The score against the screenshot ----------
// Each team's PTS on the screenshot, or null when it isn't clear which side is which team or a
// line is missing. rows: placeLines rows. teamOf(playerId) -> teamId.
export function teamPoints(rows, f, teamOf, perSide) {
  const side = { left: {}, right: {} };
  const pts = { left: 0, right: 0 }; const n = { left: 0, right: 0 };
  for (const r of rows ?? []) {
    if (!side[r.side]) return null;
    const p = r.stats?.pts;
    if (p?.value == null) return null;
    n[r.side]++; pts[r.side] += Number(p.value);
    const t = r.playerId && !r.notPlayer ? teamOf(r.playerId) : null;
    if (t) side[r.side][t] = (side[r.side][t] ?? 0) + 1;
  }
  if (n.left !== perSide || n.right !== perSide) return null;
  const main = (s) => Object.entries(s).sort((x, y) => y[1] - x[1]);
  const l = main(side.left); const r = main(side.right);
  // Every named player on a side is the same team, at least two of them on one side.
  if (l.length > 1 || r.length > 1) return null;
  const left = l[0]?.[0] ?? (r[0] ? (r[0][0] === f.homeTeamId ? f.awayTeamId : f.homeTeamId) : null);
  const right = r[0]?.[0] ?? (l[0] ? (l[0][0] === f.homeTeamId ? f.awayTeamId : f.homeTeamId) : null);
  if (!left || !right || left === right || Math.max(l[0]?.[1] ?? 0, r[0]?.[1] ?? 0) < 2) return null;
  return left === f.homeTeamId ? { home: pts.left, away: pts.right } : { home: pts.right, away: pts.left };
}

// How far the screenshot's points are from a score (players' PTS are about 89% of points won).
export const scoreGap = (points, sets) => {
  const sum = (k) => sets.reduce((t, s) => t + (Number(s[k]) || 0), 0);
  return Math.abs(points.home - 0.89 * sum('home')) + Math.abs(points.away - 0.89 * sum('away'));
};
export const flipSets = (sets) => sets.map((s) => ({ home: s.away, away: s.home }));

// Was the score typed the wrong way round? Only when the points clearly say so: at this margin the
// points agreed with the right score in all 73 past matches that reached it (2026-12-12).
export const FLIP_MARGIN = 8;
export const isFlipped = (points, sets) => Boolean(points) && scoreGap(points, sets) - scoreGap(points, flipSets(sets)) >= FLIP_MARGIN;

// A disputed match: which vote stands. points: from a screenshot, or null.
// Order: the score the screenshot fits best; a team saying it lost; a captain's vote; the first one.
export function settleDispute(votes, f, { points = null, isCaptain = () => false } = {}) {
  const homeWon = (sets) => sets.filter((s) => s.home > s.away).length > sets.length / 2;
  const list = [...votes].sort((x, y) => (x.updatedAt ?? 0) - (y.updatedAt ?? 0));
  if (points) {
    const fits = list.map((v) => ({ v, gap: scoreGap(points, v.sets) })).sort((x, y) => x.gap - y.gap);
    const other = fits.find((x) => voteKey(x.v.sets) !== voteKey(fits[0].v.sets));
    if (!other || other.gap - fits[0].gap >= 3) return { vote: fits[0].v, why: 'screenshot' };
  }
  const honest = list.filter((v) => (v.teamId === f.homeTeamId) !== homeWon(v.sets));
  if (honest.length && new Set(honest.map((v) => homeWon(v.sets))).size === 1) return { vote: honest[honest.length - 1], why: 'conceded' };
  const cap = list.filter((v) => isCaptain(v.playerId));
  if (cap.length) return { vote: cap[0], why: 'captain' };
  return { vote: list[0], why: 'first' };
}

// Can this score still be changed without pulling teams out of a match already set up from it?
export function canStillChange(b, f) {
  if (f.stage !== 'playoffs') return !b.fixtures.some((x) => x.stage === 'playoffs' && x.homeTeamId && x.awayTeamId);
  if (f.id === 'finals-final' || f.id === 'finals-3rd') return true;
  return !b.fixtures.some((x) => ['finals-final', 'finals-3rd', ...(f.id.includes('qf') ? ['finals-sf1', 'finals-sf2'] : [])].includes(x.id) && x.homeTeamId && x.awayTeamId);
}

// ---------- Publishing stats ----------
// -> { playerStats, mvpPlayerId, why } ready to save, or { wait: reason }.
export function statsToPublish(b, f, { playersById, now, waits = WAITS }) {
  const r = b.results[f.id];
  const d = r?.statsDraft;
  if (!r || r.forfeit || r.statsStatus !== 'pending' || d?.reader !== 'bot' || !d.rows?.length) return { wait: 'nothing read' };
  const size = Number(b.event.teamSize) || 4;
  const keys = DEFAULT_STATS.map((s) => s.key);
  const ctx = { homeTeamId: f.homeTeamId, awayTeamId: f.awayTeamId, playersById, rosters: b.rosters, checkins: b.checkins };
  const sum = draftSummary(r, ctx, keys);
  if (now - (d.readAt ?? now) < waits.publish * MIN) return { wait: 'time for fixes' };
  if (d.rows.length < 2 * size) return { wait: 'lines missing' };
  if (sum.lines.some((l) => l.unsure)) return { wait: 'unsure numbers' };
  if (sum.offTeam.length) return { wait: 'a player from another team' };
  if (new Set(sum.lines.map((l) => l.playerId)).size !== sum.lines.length) return { wait: 'a player twice' };
  // Numbers typed by hand, or more points than the team won, are for staff. A big number the bot
  // read off the screenshot is just a big number.
  const flags = statFlags(sum.lines, { sets: r.sets, homeTeamId: f.homeTeamId, awayTeamId: f.awayTeamId, playersById }).filter((x) => x.kind === 'edited' || x.kind === 'total');
  if (flags.length) return { wait: flags[0].text };
  if (sum.unknown.length && now - (d.readAt ?? now) < waits.unnamed * MIN) return { wait: 'who’s who' };
  if (!sum.lines.length) return { wait: 'nobody named' };
  const check = checkResult(r.sets ?? [], formatOf(b, f));
  if (!check.ok) return { wait: 'the score' };
  const winner = check.winner === 'home' ? f.homeTeamId : f.awayTeamId;
  const playerStats = playerStatsFromDraft(sum, keys);
  return { playerStats, mvpPlayerId: matchMvp({ ...r, mvpPlayerId: r.mvpPlayerId ?? draftMvp(r, winner, ctx), playerStats }, winner) };
}

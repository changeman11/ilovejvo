// A player's event in one card (added 2026-12-28): record, best stat, MVPs, placing. Worked out from
// results, never stored. Also picks the nominees for the community MVP vote. Pure, shared with the
// bot (bot/src/site-rules/).
import { seasonMatches } from './season.js';
import { seasonPlayerStats } from './stats.js';
import { podium } from './podium.js';
import { eventComplete } from './award-event.js';
import { DEFAULT_STATS } from './defaults.js';
import { eventPhase } from './flow.js';

const statsOf = (b) => {
  const { matches } = seasonMatches(b);
  const defs = b.season.stats ?? DEFAULT_STATS;
  return { matches, defs, players: seasonPlayerStats({ matches, results: b.results, statKeys: defs.map((d) => d.key) }) };
};

// Is the event over (so its cards can be shown)?
export function recapReady(b, now = Date.now()) {
  if (b.event?.status === 'cancelled' || !Object.keys(b.results ?? {}).length) return false;
  return eventComplete(b) || (eventPhase(b, now).phase === 'done');
}

const nth = (n) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

// Where a team finished: { place: 1|2|3|null, label }.
export function placing(b, teamId) {
  let p = null;
  try { p = podium(b); } catch { /* not decided */ }
  const hit = p?.places.find((x) => x.teamIds.includes(teamId));
  if (hit) return { place: hit.place, label: { 1: 'Champions', 2: 'Runners-up', 3: '3rd place' }[hit.place] };
  const ko = b.fixtures.filter((f) => f.stage === 'playoffs' && (f.homeTeamId === teamId || f.awayTeamId === teamId)).map((f) => f.id);
  if (ko.some((id) => /^finals-sf/.test(id))) return { place: null, label: 'Semi-finalists' };
  if (ko.some((id) => /^finals-qf/.test(id))) return { place: null, label: 'Quarter-finalists' };
  for (const [letter, t] of Object.entries(b.plan?.tables ?? {})) {
    const row = t.rows?.find((r) => r.teamId === teamId);
    if (row?.played) return { place: null, label: `${nth(row.rank)} ${Object.keys(b.plan.tables).length > 1 ? `in Group ${letter}` : 'on the table'}` };
  }
  return { place: null, label: 'Took part' };
}

// Everyone with a card: players with stats, and anyone checked in or on a roster of a team that played.
export function recapPlayers(b) {
  const { players } = statsOf(b);
  const out = new Map([...players.values()].map((p) => [p.playerId, p.teamIds.at(-1)]));
  for (const c of b.checkins ?? []) if (c.teamId && !out.has(c.playerId)) out.set(c.playerId, c.teamId);
  for (const [teamId, r] of Object.entries(b.rosters ?? {})) for (const pid of r.playerIds ?? []) if (!out.has(pid)) out.set(pid, teamId);
  return out;
}

// -> { playerId, teamId, hasStats, matches, wins, losses, setsFor, setsAgainst, mvps, totals, defs,
//      best: { key, label, value, rank } | null, place, placeLabel } or null (didn't take part)
export function eventRecap(b, playerId) {
  const teamId = recapPlayers(b).get(playerId);
  if (!teamId) return null;
  const { matches, defs, players } = statsOf(b);
  const mine = players.get(playerId) ?? null;
  // Their own matches where their stats are in, else their team's.
  const log = mine?.log ?? matches.filter((m) => m.homeTeamId === teamId || m.awayTeamId === teamId)
    .map((m) => { const home = m.homeTeamId === teamId; return { won: m.winner === (home ? 'home' : 'away'), setsFor: home ? m.homeSets : m.awaySets, setsAgainst: home ? m.awaySets : m.homeSets }; });
  if (!log.length) return null;
  // Best stat: where they ranked highest at the event (level: the bigger share of the event's total).
  let best = null;
  if (mine) {
    for (const d of defs) {
      const value = mine.totals[d.key] ?? 0;
      if (!value) continue;
      const all = [...players.values()].map((p) => p.totals[d.key] ?? 0);
      const rank = 1 + all.filter((v) => v > value).length;
      const share = value / all.reduce((n, v) => n + v, 0);
      if (!best || rank < best.rank || (rank === best.rank && share > best.share)) best = { key: d.key, label: d.label, value, rank, share };
    }
  }
  const { place, label } = placing(b, teamId);
  const sum = (k) => log.reduce((n, l) => n + l[k], 0);
  const wins = log.filter((l) => l.won).length;
  return {
    playerId, teamId, hasStats: Boolean(mine), matches: log.length, wins, losses: log.length - wins,
    setsFor: sum('setsFor'), setsAgainst: sum('setsAgainst'), mvps: mine?.mvps ?? 0, totals: mine?.totals ?? {}, defs,
    best, place, placeLabel: label,
  };
}

// Nominees for the community MVP vote: the best all-round players (points, plus half of the work that
// isn't points: receives, sets, assists, digs; per set), at most `max`. The champions' best two are
// always in; players need at least half as many sets as the busiest one.
export function mvpNominees(b, { max = 10 } = {}) {
  const { players } = statsOf(b);
  const all = [...players.values()].filter((p) => p.sets);
  if (!all.length) return [];
  const busiest = Math.max(...all.map((p) => p.sets));
  const score = (p) => ((p.totals.pts ?? 0) + 0.5 * ['rec', 'set', 'ast', 'dig'].reduce((n, k) => n + (p.totals[k] ?? 0), 0)) / p.sets;
  const ranked = all.filter((p) => p.sets * 2 >= busiest)
    .map((p) => ({ playerId: p.playerId, teamId: p.teamIds.at(-1), score: score(p), mvps: p.mvps }))
    .sort((x, y) => y.score - x.score || y.mvps - x.mvps || x.playerId.localeCompare(y.playerId));
  let champs = [];
  try { champs = podium(b)?.places.find((p) => p.place === 1)?.teamIds ?? []; } catch { /* not decided */ }
  const sure = ranked.filter((p) => champs.includes(p.teamId)).slice(0, 2);
  const rest = ranked.filter((p) => !sure.includes(p)).slice(0, max - sure.length);
  return ranked.filter((p) => sure.includes(p) || rest.includes(p));
}

// Stats from a match's screenshot reading (result.statsDraft, made by stats-reader.js and
// confirmed or fixed by players in the Discord match thread), ready for staff to submit.
// Pure functions, no Firebase (tests/stats-draft.test.mjs).

import { cleanStatLine } from './results.js';

// Which of the two teams a player played for: their club, or the event roster (mix teams).
// Also the team they checked in with for the event (2026-11-28): a player who left their club, or
// whose club disbanded, after the match still gets their stats for it.
export function teamOf(playerId, { homeTeamId, awayTeamId, playersById, rosters, checkins = [] }) {
  const club = playersById[playerId]?.teamId;
  if (club === homeTeamId || club === awayTeamId) return club;
  for (const t of [homeTeamId, awayTeamId]) if (rosters?.[t]?.playerIds?.includes(playerId)) return t;
  const checkedIn = checkins.find((c) => c.playerId === playerId && (c.teamId === homeTeamId || c.teamId === awayTeamId));
  return checkedIn?.teamId ?? null;
}

// The reading as it stands, for staff:
//   { lines: [{ playerId, teamId, name, stats: { pts: n, ... }, confirmed, edited, unsure }],
//     unknown: [names nobody has been matched to], offTeam: [players not on either team],
//     confirmed, total }
export function draftSummary(result, ctx, statKeys) {
  const rows = result?.statsDraft?.rows ?? [];
  const lines = [];
  const unknown = [];
  const offTeam = [];
  for (const r of rows) {
    if (r.notPlayer) continue;
    if (!r.playerId) {
      const scored = Object.values(r.stats ?? {}).some((c) => Number(c?.value) > 0);
      if (r.name && (String(r.name).length >= 3 || scored)) unknown.push(r.name);
      continue;
    }
    const teamId = teamOf(r.playerId, ctx);
    if (!teamId) { offTeam.push(r.playerId); continue; }
    lines.push({
      playerId: r.playerId,
      teamId,
      name: r.name ?? '',
      stats: Object.fromEntries(statKeys.map((k) => [k, r.stats?.[k]?.value ?? null])),
      confirmed: Boolean(r.confirmedBy),
      edited: Boolean(r.editedBy),
      unsure: !r.confirmedBy && statKeys.some((k) => r.stats?.[k] && r.stats[k].sure === false),
      // For the fraud checks (rules/stat-checks.js): who changed the numbers by hand (Discord ID),
      // as whom ('self' | 'captain' | 'staff'; older edits don't say), and what the screenshot said.
      ...(r.editedBy ? { editedBy: String(r.editedBy), editedAs: r.editedAs ?? null, readStats: r.readStats ?? null } : {}),
      // Named by a person in Who's who (not by the reader).
      ...(r.answeredBy || r.claimedBy ? { namedBy: String(r.answeredBy || r.claimedBy) } : {}),
    });
  }
  return { lines, unknown, offTeam, confirmed: lines.filter((l) => l.confirmed).length, total: lines.length };
}

// The game's own MVP of the winning team (the badge on the screenshot), or null when it wasn't read
// for exactly one of their players (2026-12-12).
export function draftMvp(result, winnerTeamId, ctx) {
  const list = (result?.statsDraft?.rows ?? []).filter((r) => r.mvp && r.playerId && !r.notPlayer && teamOf(r.playerId, ctx) === winnerTeamId);
  return list.length === 1 ? list[0].playerId : null;
}

// The playerStats to save ({ playerId: { teamId, pts, ... } }). Missing numbers count as 0.
export function playerStatsFromDraft(summary, statKeys) {
  return Object.fromEntries(summary.lines.map((l) => [l.playerId, { teamId: l.teamId, ...cleanStatLine(l.stats, statKeys) }]));
}

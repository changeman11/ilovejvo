// After an event (added 2026-12-28): recap cards, the best predictor and the community MVP vote.
// Pure: when each step is due and what it says. Tested.
import { recapReady, mvpNominees } from '../site-rules/recap.js';
import { predictionTable, bestPredictors, predictionsOn } from '../site-rules/predictions.js';
import { eventChampions } from '../site-rules/champions.js';
import { esc } from '../views.js';

const MIN = 60000;
// Events that started before this feature existed are left alone.
export const FROM = Date.UTC(2026, 11, 27, 13);
export const PREDICTOR_ROLE = '🔮 Best Predictor';
export const SETTLE_MIN = 10; // after the last score, in case it's corrected
export const STATS_WAIT_MIN = 90; // the vote waits this long for the last stats
export const POLL_HOURS = 24;

const cut = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));

// Ready for the after-event post? b: a full bundle (event, season, teams, fixtures, results...).
export function dueAfter(b, now) {
  const e = b.event;
  if (e.published === false || e.status === 'cancelled' || !e.date || e.date < FROM || now - e.date > 3 * 86400e3) return false;
  if (!recapReady(b, now) || !eventChampions(b)) return false;
  const results = Object.values(b.results ?? {});
  const last = Math.max(0, ...results.map((r) => r.enteredAt ?? 0));
  if (now - last < SETTLE_MIN * MIN) return false;
  const waiting = results.some((r) => !r.forfeit && r.statsStatus === 'pending');
  return !waiting || now - last >= STATS_WAIT_MIN * MIN;
}

// What to post. predictions: the event's prediction docs. teams/players: Maps.
// -> { title, content, link, nominees: [{ playerId, text }], predictors: [playerId], points }
export function afterPlan(b, { predictions = [], teams, players, siteUrl = '' }) {
  const e = b.event;
  const table = predictionsOn(e) ? predictionTable(b, predictions) : [];
  const best = bestPredictors(table);
  const nominees = mvpNominees(b).map((n) => ({ playerId: n.playerId, text: cut(`${players.get(n.playerId)?.displayName ?? n.playerId} (${teams.get(n.teamId)?.shortName || teams.get(n.teamId)?.name || '?'})`, 55) }));
  const lines = [
    `# 🎴 ${esc(e.title)}: your recap card`,
    'Everyone who played has one: your record, best stat, MVPs and where you finished. Save the picture and share it.',
  ];
  if (best.length) lines.push(`\n🔮 **Best predictor:** ${best.slice(0, 5).map((r) => `**${esc(players.get(r.playerId)?.displayName ?? r.playerId)}**`).join(', ')} with ${best[0].points} point${best[0].points === 1 ? '' : 's'}, out of ${table.length} playing.`);
  if (nominees.length > 1) lines.push('\n🗳️ **Vote for the community MVP below.** You have 24 hours.');
  const url = siteUrl ? `${siteUrl}/recap/${encodeURIComponent(e.id)}` : '';
  return {
    title: cut(`🎴 ${e.title}: recap cards & MVP vote`, 100), content: lines.join('\n'), url,
    nominees: nominees.length > 1 ? nominees : [],
    predictors: best.map((r) => r.playerId), points: best[0]?.points ?? 0,
  };
}

export const pollBody = (title, nominees) => ({
  poll: { question: { text: cut(`Who was your MVP of ${title}?`, 300) }, answers: nominees.map((n) => ({ text: n.text })), duration: POLL_HOURS, allowMultiselect: false },
});

// The poll's winner(s): { ids, votes, total } (nobody voted = no ids).
export function pollWinners(nominees, votes) {
  const total = votes.reduce((n, v) => n + v, 0);
  const top = Math.max(0, ...votes);
  return { ids: top ? nominees.filter((_, i) => votes[i] === top).map((n) => n.playerId) : [], votes: top, total };
}

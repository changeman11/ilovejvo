// Match page: score, sets, MVP, box scores, VOD and screenshots.

import { matchMvp } from '../rules/results.js';
import { loadEventBundle, loadAllBundles, loadMatchThread, NotFoundError } from '../data.js';
import { esc, skeleton, notice, safeUrl, fmtDay, fmtTime, teamDot, teamLink, playerLink, urls } from '../ui.js';
import { formatFor } from '../rules/season.js';
import { resultOf, statHeads, statCells } from './parts.js';
import { votesSummary, reportBlock, mountReport } from './report.js';
import { readyPanel, mountReady } from './ready-up.js';
import { fixPanel, mountFix } from './fix-result.js';
import { matchPickPanel, mountPicks } from './predict.js';
import { rivalry, rivalryLine } from '../rules/rivalry.js';
import { matchState } from '../rules/flow.js';
import { mediaUrl } from '../media.js';
import { currentAdmin } from '../auth.js';

export const title = 'Match';

export function loading() {
  return skeleton([220, 260]);
}

function boxScore(b, teamId, result) {
  const team = b.teamsById[teamId];
  const defs = b.season.stats ?? [];
  const lines = Object.entries(result.playerStats ?? {})
    .filter(([, s]) => s.teamId === teamId)
    .sort((x, y) => (y[1].pts ?? 0) - (x[1].pts ?? 0));
  if (!lines.length) return '';
  const totals = Object.fromEntries(defs.map((d) => [d.key, lines.reduce((n, [, l]) => n + (Number(l[d.key]) || 0), 0)]));
  return `
    <section>
      <div class="section-head"><h2>${team ? teamLink(team, { size: 'lg' }) : esc(teamId)}</h2></div>
      <div class="panel flush"><div class="table-wrap"><table class="data">
        <thead><tr><th class="first">Player</th>${statHeads(defs)}</tr></thead>
        <tbody>${lines.map(([pid, line]) => `<tr><td class="first">${playerLink(b.playersById[pid], pid)}${result.mvpPlayerId === pid ? '<span class="badge">MVP</span>' : ''}</td>${statCells(line, defs)}</tr>`).join('')}</tbody>
        <tfoot><tr><td class="first">Team</td>${statCells(totals, defs)}</tr></tfoot>
      </table></div></div>
    </section>`;
}

// The two clubs' past meetings, from every event (rules/rivalry.js). A played match shows how things
// stood before it.
async function rivalryPanel(b, f, result, home, away) {
  if (!home || !away || home.mix || away.mix) return '';
  const all = await loadAllBundles().catch(() => []);
  const r = rivalry(all, home.id, away.id, { skip: `${b.event.id}/${f.id}`, before: result?.enteredAt ?? Infinity });
  if (!r.meetings.length) return '';
  const short = (id) => esc((id === home.id ? home : away).shortName ?? '?');
  return `
    <section class="panel rivalry">
      <div class="section-head"><h2>⚔️ Head to head</h2><span class="muted small">${result ? 'Before this match' : `${r.meetings.length} past meeting${r.meetings.length === 1 ? '' : 's'}`}</span></div>
      <p class="riv-line">${teamDot(home)}<b>${esc(rivalryLine(r, home.name, away.name))}</b>${teamDot(away)}</p>
      ${r.meetings.length > 1 ? `<p class="muted small riv-sets">Sets: ${short(home.id)} ${r.setsA}–${r.setsB} ${short(away.id)}</p>` : ''}
      <ul class="riv-list">${r.meetings.slice(0, 5).map((m) => `<li><a href="${urls.match(m.eventId, m.fixtureId)}" data-link><b class="num">${short(home.id)} ${m.aSets}–${m.bSets} ${short(away.id)}</b><span class="muted small">${esc(m.title)}${m.at ? ` · ${esc(fmtDay(m.at))}` : ''}</span></a></li>`).join('')}</ul>
    </section>`;
}

export async function render({ eventId, fixtureId }) {
  const b = await loadEventBundle(eventId);
  const f = b.fixtures.find((x) => x.id === fixtureId);
  if (!f) throw new NotFoundError('That match doesn’t exist');
  const home = b.teamsById[f.homeTeamId];
  const away = b.teamsById[f.awayTeamId];
  const { result: saved, check } = resultOf(b, f);
  // MVP shown: always from the winning team (rules/results.js matchMvp).
  const result = saved && check?.ok ? { ...saved, mvpPlayerId: matchMvp(saved, check.winner === 'home' ? f.homeTeamId : f.awayTeamId) } : saved;
  const played = Boolean(check?.ok);
  const homeWon = played && check.winner === 'home';

  const when = f.scheduledAt ? `${fmtDay(f.scheduledAt)} · ${f.timeTbd ? 'Time TBD' : fmtTime(f.scheduledAt)}` : 'Date TBD';
  const sub = [esc(b.event.title), f.label ? esc(f.label) : '', `Best of ${formatFor(b.season, f).bestOf}`].filter(Boolean).join(' · ');

  let body = '';
  if (played && result.forfeit) {
    body = notice('Forfeit', ` ${b.teamsById[result.forfeit.teamId]?.name ?? 'A team'} didn’t play, so it counts as a ${check.homeSets}–${check.awaySets} win.`);
  } else if (played) {
    const vod = safeUrl(result.vodUrl);
    // Admin-entered screenshot links, plus screenshots players attached to their votes.
    // (and any the bot copied from the match's Discord thread)
    const voteShots = [...(b.submissions ?? []).filter((v) => v.fixtureId === f.id).flatMap((v) => v.screenshotPaths ?? []), ...(result.threadShots ?? [])].map(mediaUrl);
    const shots = [...(result.screenshots ?? []).map(safeUrl), ...voteShots].filter(Boolean);
    const statsWaiting = result.statsStatus === 'pending' && !Object.keys(result.playerStats ?? {}).length;
    body = `
      ${statsWaiting ? notice('Stats coming soon', ' The score is in. An admin is checking the end-of-match screenshot for everyone’s stats.') : ''}
      ${result.noStats && !Object.keys(result.playerStats ?? {}).length ? notice('No stats for this match', ' There was no end-of-match screenshot, so only the score counts.') : ''}
      ${boxScore(b, f.homeTeamId, result)}
      ${boxScore(b, f.awayTeamId, result)}
      ${vod || shots.length ? `<section class="panel">
        ${vod ? `<a class="btn btn-primary" href="${esc(vod)}" target="_blank" rel="noopener">▶ Watch the VOD</a>` : ''}
        ${shots.length ? `<div class="shots">${shots.map((s, i) => `<a href="${esc(s)}" target="_blank" rel="noopener"><img src="${esc(s)}" alt="Screenshot ${i + 1}" loading="lazy"></a>`).join('')}</div>` : ''}
      </section>` : ''}
      ${await fixPanel(b, f, result)}`;
  } else if (result) {
    body = notice('Result under review', ' An admin is checking this score.');
  } else {
    // Not played yet: ready up first (if the event uses it), then players vote on the result here.
    const st = matchState(b, f, Date.now());
    body = st.state === 'ready' ? await readyPanel(b, f, st) : `${votesSummary(b, f)}${await reportBlock(b, f)}`;
  }
  const confirmed = played && result.source === 'votes'
    ? `<p class="muted small" style="margin-top:8px">✓ Confirmed by both teams’ votes${result.confirmedBy?.length ? `: ${result.confirmedBy.map((id) => {
      const v = (b.submissions ?? []).find((s) => s.id === id);
      return v ? esc(b.playersById[v.playerId]?.displayName ?? v.playerId) : '';
    }).filter(Boolean).join(' and ')}` : ''}</p>` : '';

  const mvp = played && result.mvpPlayerId
    ? `<div><span class="mvp-line">MVP · ${playerLink(b.playersById[result.mvpPlayerId], result.mvpPlayerId)}</span></div>` : '';

  // The match's thread on Discord (made by the bot when the match opens), where players can vote too.
  const thread = await loadMatchThread(eventId, fixtureId);
  const threadUrl = safeUrl(thread?.url);
  // Admins: fix the score or anyone's stats (e.g. a wrong number got saved).
  const { admin } = await currentAdmin().catch(() => ({ admin: null }));
  const adminLink = admin
    ? `<a class="btn btn-sm btn-primary" href="${urls.adminResult(eventId, fixtureId)}" data-link>✏️ ${result ? 'Edit result & stats' : 'Enter result'}</a>` : '';
  const threadLink = threadUrl || adminLink
    ? `<p style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;justify-content:center">${adminLink}${threadUrl ? `<a class="btn btn-sm" href="${esc(threadUrl)}" target="_blank" rel="noopener">💬 Match thread on Discord</a>` : ''}</p>` : '';

  const [picks, rivals] = await Promise.all([matchPickPanel(b, f), rivalryPanel(b, f, result, home, away)]);

  return {
    title: `${home?.shortName ?? 'TBC'} v ${away?.shortName ?? 'TBC'}`,
    html: `
      <div class="stack">
        <section class="panel match-head">
          <p class="muted small">${sub}</p>
          <div class="mh-teams">
            <a class="mh-team ${played && !homeWon ? 'lost' : ''}" ${home ? `href="${urls.team(home.id)}" data-link` : ''}>${teamDot(home, 'xl')}${esc(home?.name ?? 'TBC')}</a>
            <div class="mh-score num">${played ? `${check.homeSets}<i>–</i>${check.awaySets}` : '<i>v</i>'}</div>
            <a class="mh-team ${played && homeWon ? 'lost' : ''}" ${away ? `href="${urls.team(away.id)}" data-link` : ''}>${teamDot(away, 'xl')}${esc(away?.name ?? 'TBC')}</a>
          </div>
          <p class="${f.scheduledAt ? '' : 'event-when tbd'}" style="font-weight:700">${esc(when)}</p>
          ${played && !result.forfeit ? `<div class="set-strip">${result.sets.map((s, i) => `<span>Set ${i + 1}: ${s.home}–${s.away}</span>`).join('')}<span>Points ${check.homePoints}–${check.awayPoints}</span></div>` : ''}
          ${mvp}
          ${confirmed}
          ${threadLink}
        </section>
        ${played ? '' : picks}
        ${body}
        ${played ? picks : ''}
        ${rivals}
      </div>`,
  };
}

export function mount(el) {
  mountReport(el);
  mountReady(el);
  mountFix(el);
  mountPicks(el);
}

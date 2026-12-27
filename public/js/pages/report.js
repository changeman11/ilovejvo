// Players report a match result by voting (rules/votes.js): the set scores plus their own team's stats.
// Shown on the match page until a result exists. When a player from each team has entered the same
// set scores, the result goes live straight away; otherwise it waits (or goes to an admin if they differ).

import { currentUser } from '../auth.js';
import { isApprovedTeam } from '../data.js';
import { esc, teamDot, playerLink, fmtDay, fmtTime } from '../ui.js';
import { formatFor } from '../rules/season.js';
import { checkResult } from '../rules/match.js';
import { cleanStatLine } from '../rules/results.js';
import { tallyVotes, resultFromVotes, sameSets, voteLabel, orientSets } from '../rules/votes.js';
import { submitVote } from '../player-data.js';
import { refresh } from '../nav.js';
import { matchState } from '../rules/flow.js';
import { zoneLabel } from '../rules/events.js';
import { mediaUrl, prepareImage, uploadImage, deleteImage, FriendlyError } from '../media.js';

let ctx = null; // { b, f, player, team, mine, format }
let flash = ''; // message shown after a save
const MAX_SHOTS = 3;

// Small screenshot previews that open the full picture.
export const shotThumbs = (paths) => (paths ?? []).map((p, i) => {
  const url = mediaUrl(p);
  return `<a href="${esc(url)}" target="_blank" rel="noopener" title="Screenshot ${i + 1}"><img src="${esc(url)}" alt="Screenshot ${i + 1}" loading="lazy"></a>`;
}).join('');

// Everyone sees who has voted what (so teams can sort out a mismatch themselves).
export function votesSummary(b, f) {
  const subs = (b.submissions ?? []).filter((s) => s.fixtureId === f.id);
  if (!subs.length) return '';
  const tally = tallyVotes(subs, f);
  // 👑 = the club's captain (manager); "via Discord" = voted in the bot's match thread.
  const captain = (teamId, v) => Boolean(v.uid && b.teamsById[teamId]?.managerUid === v.uid);
  const side = (teamId, votes) => `
    <div class="vote-side">
      <b>${teamDot(b.teamsById[teamId])} ${esc(b.teamsById[teamId]?.name ?? 'TBC')}</b>
      ${votes.length ? votes.map((v) => `<span class="vote${tally.pair && (tally.pair.home.id === v.id || tally.pair.away.id === v.id) ? ' ok' : ''}">${captain(teamId, v) ? '<span title="Captain">👑</span> ' : ''}${playerLink(b.playersById[v.playerId], v.playerId)} says <b class="num">${esc(voteLabel(v.sets))}</b>${v.via === 'discord' ? ' <span class="muted small">via Discord</span>' : ''}
        ${v.screenshotPaths?.length ? `<span class="vote-shots">${shotThumbs(v.screenshotPaths)}</span>` : ''}</span>`).join('')
        : '<span class="muted small">no vote yet</span>'}
    </div>`;
  const status = {
    waiting: 'Waiting for the other team to vote.',
    agreed: 'Both teams agree.',
    disputed: 'The teams’ scores don’t match yet. Check the scores, or an admin will decide.',
  }[tally.status] ?? '';
  return `
    <section class="panel votes ${tally.status}">
      <h2 class="pro-h">Result votes</h2>
      <div class="vote-sides">${side(f.homeTeamId, tally.home)}${side(f.awayTeamId, tally.away)}</div>
      <p class="small vote-status">${status}</p>
    </section>`;
}

// A team's matches that still need a result: [{ b, f, voted }] (voted = this player already voted).
export function matchesToReport(bundles, player) {
  if (!player?.teamId) return [];
  return bundles
    .filter((b) => b.event.status !== 'cancelled')
    .flatMap((b) => b.fixtures
      .filter((f) => !f.virtual && (f.homeTeamId === player.teamId || f.awayTeamId === player.teamId) && !b.results[f.id]
        && ['open', 'ready'].includes(matchState(b, f, Date.now()).state)) // not before the start, during a break, or while they're still playing an earlier match
      .map((f) => ({ b, f, ...((st) => ({ ready: st.state === 'ready', since: st.since ?? 0 }))(matchState(b, f, Date.now())), voted: (b.submissions ?? []).some((s) => s.id === `${f.id}__${player.id}`) })))
    .sort((x, y) => (x.f.scheduledAt ?? Infinity) - (y.f.scheduledAt ?? Infinity) || (x.f.order ?? 0) - (y.f.order ?? 0));
}

// Why a match can't take votes yet (rules/flow.js matchState).
const at = (ms) => `${fmtDay(ms)} at ${fmtTime(ms)} ${zoneLabel(ms)}`;
export function closedText(b, st) {
  if (st.state === 'before') return st.opensAt ? `Reporting opens when the event starts: <b>${esc(at(st.opensAt))}</b>.` : 'Reporting opens when the event starts.';
  if (st.state === 'ready') return '✋ Waiting for check-ins: the match starts when enough players from each team have checked in for the event (once is enough).';
  if (st.state === 'paused') return '⏸ Admins have paused the event. Reporting opens again when they restart it.';
  if (st.state === 'break') return st.opensAt ? `☕ Break before the finals. Finals open at <b>${esc(fmtTime(st.opensAt))} ${esc(zoneLabel(st.opensAt))}</b>.` : '☕ Break before the finals. An admin will open them shortly.';
  if (st.state === 'waiting') {
    return `Opens when ${st.waitingOn.map(({ teamId, fixture }) => {
      const opp = b.teamsById[fixture.homeTeamId === teamId ? fixture.awayTeamId : fixture.homeTeamId];
      return `<b>${esc(b.teamsById[teamId]?.name ?? 'a team')}</b> finish their match against ${esc(opp?.name ?? 'TBC')}`;
    }).join(' and ')}.`;
  }
  return 'Reporting isn’t open for this match.';
}

// The form, for a signed-in player on one of the two teams. Returns '' for everyone else.
export async function reportBlock(b, f) {
  ctx = null;
  if (b.results[f.id]) return '';
  const user = await currentUser().catch(() => null);
  if (!user) return '';
  const player = Object.values(b.playersById).find((p) => p.uid === user.uid);
  const team = player?.teamId ? b.teamsById[player.teamId] : null;
  if (!player || !isApprovedTeam(team) || (team.id !== f.homeTeamId && team.id !== f.awayTeamId)) return '';
  // Worked-out fixtures (rules/autofix.js) can't take votes until they're saved at the lock.
  if (f.virtual) {
    return '<section class="panel"><p class="muted small" style="margin:0">Result reporting opens when the fixtures lock, 5 minutes before the start.</p></section>';
  }
  // Match flow (rules/flow.js): only open matches take votes.
  const st = matchState(b, f, Date.now());
  if (st.state !== 'open') return `<section class="panel match-closed"><p style="margin:0">${closedText(b, st)}</p></section>`;

  const format = formatFor(b.season, f);
  const mine = (b.submissions ?? []).find((s) => s.id === `${f.id}__${player.id}`) ?? null;
  const captain = Boolean(team.managerUid && team.managerUid === user.uid);
  ctx = { b, f, player, team, mine, format, user };

  const home = b.teamsById[f.homeTeamId];
  const away = b.teamsById[f.awayTeamId];
  const other = team.id === f.homeTeamId ? away : home;
  const setRows = Array.from({ length: format.bestOf }, (_, i) => {
    const s = mine?.sets?.[i];
    return `<div class="set-row"><span>Set ${i + 1}</span>
      <input type="number" inputmode="numeric" min="0" name="set-${i}-home" value="${esc(s?.home ?? '')}" aria-label="Set ${i + 1} ${esc(home?.name)}">
      <input type="number" inputmode="numeric" min="0" name="set-${i}-away" value="${esc(s?.away ?? '')}" aria-label="Set ${i + 1} ${esc(away?.name)}"></div>`;
  }).join('');

  // Captain's one tap: agree with a score the other team voted (confirms it straight away).
  const theirs = (b.submissions ?? []).filter((s) => s.fixtureId === f.id && s.teamId === other?.id);
  const ourSets = (b.submissions ?? []).filter((s) => s.fixtureId === f.id && s.teamId === team.id).map((s) => s.sets);
  const toConfirm = captain ? theirs.filter((s, i) => !ourSets.some((o) => sameSets(o, s.sets)) && theirs.findIndex((x) => sameSets(x.sets, s.sets)) === i) : [];
  ctx.confirmable = toConfirm;
  const confirmBox = toConfirm.length ? `
      <div class="captain-confirm">
        <b>Captain: ${esc(other?.name ?? 'the other team')} says</b>
        ${toConfirm.map((s, i) => `<div class="cc-row"><span class="num">${esc(voteLabel(s.sets))}</span>
          <button class="btn btn-sm btn-primary" type="button" data-confirm-vote="${i}">✓ Confirm this score</button></div>`).join('')}
        <p class="muted small" style="margin:0">Confirming puts the score live straight away. Wrong? Enter the right scores below instead.</p>
      </div>` : '';

  return `
    <form class="panel report" data-form="vote" novalidate>
      <h2 class="pro-h">${mine ? 'Your vote' : 'Report the result'}</h2>
      ${flash ? `<p class="report-flash">${esc(flash)}</p>` : ''}
      ${confirmBox}
      <ol class="report-steps muted small">
        <li><b>Set scores:</b> when a player from <b>${esc(other?.name ?? 'the other team')}</b> enters the same, the score goes live straight away.</li>
        <li><b>Screenshot</b> of the end-of-match stats screen: an admin reads everyone’s stats from it, so nobody has to type them.</li>
      </ol>
      <fieldset class="field winner-pick" style="border:0;padding:0;margin:0 0 10px">
        <legend><b>Who won?</b></legend>
        <label class="check"><input type="radio" name="winner" value="home"> ${esc(home?.name ?? 'Home')}</label>
        <label class="check"><input type="radio" name="winner" value="away"> ${esc(away?.name ?? 'Away')}</label>
      </fieldset>
      <div class="sets-entry">
        <div class="set-row set-head"><span></span><span>${esc(home?.shortName ?? 'Home')}</span><span>${esc(away?.shortName ?? 'Away')}</span></div>
        ${setRows}
      </div>
      <p class="muted small" style="margin:6px 0 14px">Leave unplayed sets empty.</p>
      <div class="field">
        <span>End-of-match screenshot (up to ${MAX_SHOTS})</span>
        ${mine?.screenshotPaths?.length ? `<div class="vote-shots">${shotThumbs(mine.screenshotPaths)}</div>` : ''}
        <label class="btn btn-sm" style="justify-self:start">${mine?.screenshotPaths?.length ? 'Replace screenshots…' : 'Add screenshot…'}
          <input type="file" name="shots" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden></label>
        <span class="muted small" data-shots-picked></span>
        <span class="muted small">Full screen, not cropped (press F12 in Steam). Without one, this match’s stats can’t be counted.</span>
      </div>
      <div class="actions" style="margin-top:14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <button class="btn btn-primary" type="submit">${mine ? 'Update my vote' : 'Submit my vote'}</button>
      </div>
      <p class="form-error" role="alert" hidden></p>
    </form>`;
}

function readSets(form) {
  const sets = [];
  for (let i = 0; i < ctx.format.bestOf; i++) {
    const h = form.querySelector(`[name="set-${i}-home"]`).value.trim();
    const a = form.querySelector(`[name="set-${i}-away"]`).value.trim();
    if (h === '' && a === '') continue;
    sets.push({ home: Number(h), away: Number(a) });
  }
  return sets;
}

export function mountReport(root) {
  const form = root.querySelector('form[data-form="vote"]');
  if (!form || !ctx) return;
  flash = '';
  form.addEventListener('change', (e) => {
    if (e.target.matches('[name=shots]')) {
      const n = e.target.files.length;
      form.querySelector('[data-shots-picked]').textContent = n > MAX_SHOTS
        ? `Only the first ${MAX_SHOTS} will be used.` : n ? `${n} picked.` : '';
    }
  });
  // Captain confirms the other team's score: fill in those sets and send (no screenshot needed:
  // the other team's vote has one).
  // Editing my vote: tick the winner it has.
  const mySets = ctx.mine?.sets ?? [];
  if (mySets.length) {
    const homeSets = mySets.filter((x) => x.home > x.away).length;
    const pick = form.querySelector(`[name=winner][value=${homeSets > mySets.length - homeSets ? 'home' : 'away'}]`);
    if (pick) pick.checked = true;
  }
  let confirming = false;
  form.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-confirm-vote]');
    const vote = btn && ctx.confirmable?.[Number(btn.dataset.confirmVote)];
    if (!vote) return;
    for (let i = 0; i < ctx.format.bestOf; i++) {
      form.querySelector(`[name="set-${i}-home"]`).value = vote.sets[i]?.home ?? '';
      form.querySelector(`[name="set-${i}-away"]`).value = vote.sets[i]?.away ?? '';
    }
    confirming = true;
    btn.disabled = true;
    form.requestSubmit();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const wasConfirm = confirming;
    confirming = false;
    const { b, f, player, team, mine, format, user } = ctx;
    const error = form.querySelector('.form-error');
    const showError = (msg) => { error.textContent = msg; error.hidden = false; };
    error.hidden = true;

    const winner = form.querySelector('[name=winner]:checked')?.value;
    if (!wasConfirm && !winner) return showError('Pick who won first.');
    // Typed the wrong way round for the winner picked? Turn every set round.
    const { sets, flipped } = orientSets(readSets(form), wasConfirm ? undefined : winner);
    if (flipped) {
      sets.forEach((x, i) => {
        form.querySelector(`[name="set-${i}-home"]`).value = x.home;
        form.querySelector(`[name="set-${i}-away"]`).value = x.away;
      });
    }
    const check = checkResult(sets, format);
    if (!check.ok) return showError(`Check the scores: ${check.errors[0]}.`);
    const files = [...(form.querySelector('[name=shots]')?.files ?? [])].slice(0, MAX_SHOTS);
    if (!wasConfirm && !files.length && !mine?.screenshotPaths?.length) {
      if (!window.confirm('No screenshot? The score can still go live, but this match’s stats can’t be counted until someone uploads one. Send without it?')) return;
    }
    const playerStats = {}; // stats come from the screenshot, read by an admin

    // Does my vote agree with a vote from the other team? Then publish the SCORE in the same save.
    const myVote = { id: `${f.id}__${player.id}`, teamId: team.id, playerId: player.id, sets, playerStats, updatedAt: Date.now() };
    const oppTeam = team.id === f.homeTeamId ? f.awayTeamId : f.homeTeamId;
    const match = (b.submissions ?? [])
      .filter((s) => s.fixtureId === f.id && s.teamId === oppTeam)
      .sort((x, y) => (y.updatedAt ?? 0) - (x.updatedAt ?? 0))
      .find((s) => sameSets(s.sets, sets));
    const pair = match ? (team.id === f.homeTeamId ? { home: myVote, away: match } : { home: match, away: myVote }) : null;
    const agreed = pair ? resultFromVotes(pair, f, format) : null;

    const button = form.querySelector('[type=submit]');
    button.disabled = true;
    button.textContent = 'Saving…';
    try {
      // Screenshots: newly picked ones replace the old; otherwise keep what the vote had.
      let screenshotPaths = mine?.screenshotPaths ?? [];
      if (files.length) {
        button.textContent = 'Uploading screenshots…';
        screenshotPaths = [];
        for (const file of files) {
          const image = await prepareImage(file, 'shot');
          screenshotPaths.push(await uploadImage({ owner: 'players', id: player.id, kind: 'shot', image }));
        }
        button.textContent = 'Saving…';
      }
      await submitVote({ uid: user.uid, eventId: b.event.id, fixtureId: f.id, player, sets, playerStats, screenshotPaths, existing: mine, agreed });
      if (files.length) for (const old of mine?.screenshotPaths ?? []) deleteImage(old);
      const others = tallyVotes([...(b.submissions ?? []).filter((s) => s.fixtureId === f.id && s.id !== myVote.id), myVote], f);
      flash = agreed ? '' : others.status === 'disputed'
        ? 'Saved. Your scores don’t match the other team’s vote yet. Double-check them, or an admin will decide.'
        : 'Saved. The score goes live as soon as a player from the other team enters the same scores.';
      refresh();
    } catch (err) {
      console.error(err);
      button.disabled = false;
      button.textContent = mine ? 'Update my vote' : 'Submit my vote';
      showError(err instanceof FriendlyError ? err.message : err.code === 'permission-denied'
        ? 'That couldn’t be saved. The result may already be in, or you’re not on this team any more. Refresh and try again.'
        : 'Something went wrong. Check your connection and try again.');
    }
  });
}

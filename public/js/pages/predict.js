// Predictions (/predict/:eventId, added 2026-12-28; rules/predictions.js): pick the champion before
// the event starts and who wins each match before it opens. Also draws the small "Who wins?" box on
// match pages. Just for fun: points are worked out from results, and the bot gives the best
// predictor a role after the event.

import { loadEventBundle, loadPredictions, NotFoundError } from '../data.js';
import { currentUser } from '../auth.js';
import { savePick } from '../player-data.js';
import { refresh } from '../nav.js';
import { esc, urls, skeleton, notice, teamDot, teamLink, playerLink, fmtDay, fmtTime, pct } from '../ui.js';
import { discordButton } from './discord-cta.js';
import { stageOrder } from './parts.js';
import { startAt } from '../rules/flow.js';
import { POINTS, predictionsOn, championOpen, matchOpenForPicks, playsIn, matchPoints, pickOutcome, predictionTable, pickSplit, championSplit } from '../rules/predictions.js';

let ctx = null; // { eventId, user, me }

async function whoAmI(b) {
  const user = await currentUser().catch(() => null);
  const me = user ? Object.values(b.playersById).find((p) => p.uid === user.uid) ?? null : null;
  ctx = { eventId: b.event.id, user, me };
  return me;
}

// What someone without a profile sees instead of the pick buttons.
const joinIn = () => (ctx.user
  ? '<p class="small"><a class="btn btn-sm btn-primary" href="/me" data-link>Make your profile</a> to start predicting.</p>'
  : `<p class="small">Sign in to start predicting.</p>${discordButton()}`);

const teamBtn = (team, id, act, chosen) => `
  <button class="pick-btn${chosen ? ' on' : ''}" type="button" data-pick="${esc(act)}" data-team="${esc(id)}" aria-pressed="${chosen}">
    ${teamDot(team)}<span>${esc(team?.name ?? 'TBC')}</span>${chosen ? '<b aria-hidden="true">✓</b>' : ''}
  </button>`;

// Taking a pick back (an empty team clears it).
const clearBtn = (act) => `<button class="link-btn" type="button" data-pick="${esc(act)}" data-team="">Take it back</button>`;

// How everyone picked, as one bar.
function splitBar(b, f, docs) {
  const s = pickSplit(docs, f);
  if (!s.total) return '';
  const color = (id) => esc(b.teamsById[id]?.colors?.primary ?? '#39b6ff');
  return `<div class="pick-split" title="${s.home} v ${s.away}">
    <span class="num">${pct(s.home, s.total)}</span>
    <i><u style="width:${(s.home / s.total) * 100}%;background:${color(f.homeTeamId)}"></u><u style="flex:1;background:${color(f.awayTeamId)}"></u></i>
    <span class="num">${pct(s.away, s.total)}</span>
    <small>${s.total} pick${s.total === 1 ? '' : 's'}</small>
  </div>`;
}

const OUT = { right: ['✅', 'Right'], wrong: ['❌', 'Wrong'], void: ['➖', 'Doesn’t count'], open: ['🔒', 'Locked in'] };

// One match: two buttons while it's open, otherwise your pick and how it went.
function pickRow(b, f, docs, now) {
  const mine = docs.find((d) => d.id === ctx.me?.id)?.picks?.[f.id] ?? null;
  const open = matchOpenForPicks(b, f, now);
  const own = ctx.me && playsIn(b, f, ctx.me.id);
  const buttons = open && ctx.me && !own;
  const team = (id) => b.teamsById[id];
  const out = mine ? OUT[pickOutcome(b, f, mine, ctx.me.id)] : null;
  return `
    <div class="pick-row" data-fixture="${esc(f.id)}">
      <a class="pick-label small muted" href="${urls.match(b.event.id, f.id)}" data-link>${esc(f.label ?? 'Match')}${matchPoints(f) > 1 ? ` · ${matchPoints(f)} points` : ''}</a>
      ${buttons ? `<div class="pick-pair">${teamBtn(team(f.homeTeamId), f.homeTeamId, f.id, mine?.teamId === f.homeTeamId)}<i>v</i>${teamBtn(team(f.awayTeamId), f.awayTeamId, f.id, mine?.teamId === f.awayTeamId)}</div>${mine ? `<p class="pick-change small">✏️ Tap the other team to change it, until the match opens. ${clearBtn(f.id)}</p>` : ''}`
        : `<p class="pick-done">${teamLink(team(f.homeTeamId))} <i>v</i> ${teamLink(team(f.awayTeamId))}
            ${mine ? `<span class="pick-out">${out[0]} You picked <b>${esc(team(mine.teamId)?.name ?? 'TBC')}</b> · ${out[1]}</span>` : own ? '<span class="pick-out muted">Your own match: no picking</span>' : ''}</p>`}
      ${mine || !open ? splitBar(b, f, docs) : ''}
    </div>`;
}

// The box on a match page. '' when there's nothing to show.
export async function matchPickPanel(b, f) {
  if (!predictionsOn(b.event) || f.virtual || !f.homeTeamId || !f.awayTeamId) return '';
  const now = Date.now();
  const docs = await loadPredictions(b.event.id);
  const open = matchOpenForPicks(b, f, now);
  if (!open && !pickSplit(docs, f).total) return '';
  await whoAmI(b);
  return `
    <section class="panel picks" data-picks>
      <div class="section-head"><h2>🔮 Who wins?</h2><a href="${urls.predict(b.event.id)}" data-link>All predictions</a></div>
      ${pickRow(b, f, docs, now)}
      ${open && !ctx.me ? joinIn() : ''}
      <p class="form-error" role="alert" hidden></p>
    </section>`;
}

export function mountPicks(root) {
  root.querySelectorAll('[data-picks]').forEach((box) => box.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('[data-pick]');
    if (!btn || !ctx?.me) return;
    const error = box.querySelector('.form-error');
    error.hidden = true;
    const all = box.querySelectorAll('[data-pick]');
    all.forEach((x) => { x.disabled = true; });
    try {
      await savePick({ uid: ctx.user.uid, eventId: ctx.eventId, playerId: ctx.me.id, what: btn.dataset.pick, teamId: btn.dataset.team });
      refresh();
    } catch (err) {
      console.error(err);
      all.forEach((x) => { x.disabled = false; });
      error.textContent = err.code === 'permission-denied' ? 'Too late: that one has closed.' : 'That didn’t save. Check your connection and try again.';
      error.hidden = false;
    }
  }));
}

function championPanel(b, docs, now) {
  const e = b.event;
  const open = championOpen(e, now);
  const mine = docs.find((d) => d.id === ctx.me?.id)?.champion?.teamId ?? null;
  const split = championSplit(docs);
  const total = [...split.values()].reduce((n, v) => n + v, 0);
  const start = startAt(e);
  const picking = open && ctx.me;
  const tally = total && (mine || !open) ? `<ul class="champ-split">${[...split].sort((x, y) => y[1] - x[1]).map(([id, n]) => `
    <li${id === mine ? ' class="mine"' : ''}>${teamLink(b.teamsById[id])}<i><u style="width:${(n / total) * 100}%"></u></i><span class="num">${n}</span></li>`).join('')}</ul>` : '';
  if (!open && !total) return '';
  return `
    <section class="panel picks" data-picks>
      <div class="section-head"><h2>🏆 Champion</h2><span class="muted small">${POINTS.champion} points · ${open ? (start ? `closes ${esc(fmtDay(start))} ${esc(fmtTime(start))}` : 'closes at the start') : 'closed'}</span></div>
      ${picking ? (b.teams.length ? `<div class="pick-grid">${b.teams.map((t) => teamBtn(t, t.id, 'champion', t.id === mine)).join('')}</div>` : '<p class="muted">Teams show here as clubs sign up.</p>') : ''}
      ${picking && mine ? `<p class="pick-change small">✏️ You picked <b>${esc(b.teamsById[mine]?.name ?? 'a club that has left')}</b>. Not locked in: tap another club to change it, until the event starts. ${clearBtn('champion')}</p>`
        : picking && b.teams.length ? `<p class="pick-change small">You can change your pick until the event starts.</p>` : ''}
      ${open && !ctx.me ? joinIn() : ''}
      ${!open && mine ? `<p>You picked ${teamLink(b.teamsById[mine])}.</p>` : ''}
      ${tally}
      <p class="form-error" role="alert" hidden></p>
    </section>`;
}

const page = {
  title: 'Predictions',
  loading: () => skeleton([120, 200, 300]),
  async render({ eventId }) {
    const b = await loadEventBundle(eventId);
    const e = b.event;
    if (!predictionsOn(e)) throw new NotFoundError('This event doesn’t have predictions');
    const now = Date.now();
    const docs = await loadPredictions(eventId);
    await whoAmI(b);
    const mine = docs.find((d) => d.id === ctx.me?.id) ?? null;
    const rows = predictionTable(b, docs);
    const row = rows.find((r) => r.playerId === ctx.me?.id) ?? null;
    const saved = b.fixtures.filter((f) => !f.virtual && f.homeTeamId && f.awayTeamId).sort(stageOrder);
    const open = saved.filter((f) => matchOpenForPicks(b, f, now));
    const canPick = open.filter((f) => !ctx.me || !playsIn(b, f, ctx.me.id));
    const locked = saved.filter((f) => !open.includes(f) && mine?.picks?.[f.id]);
    const scored = Object.keys(b.results).length > 0;
    const list = (fs) => `<div class="panel flush picks" data-picks>${fs.map((f) => pickRow(b, f, docs, now)).join('')}<p class="form-error" role="alert" hidden></p></div>`;
    return {
      title: `Predictions · ${e.title}`,
      html: `
        <div class="stack">
          <section class="panel">
            <h1>🔮 Predictions</h1>
            <p style="margin:6px 0 0"><a href="${urls.event(e.id)}" data-link><b>${esc(e.title)}</b></a></p>
            <p class="small muted" style="margin:6px 0 0">A right pick is ${POINTS.match} point, ${POINTS.knockout} in the finals, ${POINTS.champion} for the champion. Best predictor gets a Discord role.</p>
            ${row && scored ? `<p class="pick-score"><b class="num">${row.points}</b> point${row.points === 1 ? '' : 's'}${` · ${row.rank}${['th', 'st', 'nd', 'rd'][row.rank % 100 > 10 && row.rank % 100 < 14 ? 0 : row.rank % 10] ?? 'th'} of ${rows.length}`}</p>` : ''}
          </section>
          ${championPanel(b, docs, now)}
          ${canPick.length ? `<section><div class="section-head"><h2>Pick now</h2><span class="muted small">Change them until each match opens</span></div>${!ctx.me ? `<div class="panel">${joinIn()}</div>` : list(canPick)}</section>`
            : !saved.length && e.status === 'upcoming' ? notice('Match picks open soon', ' Once the fixtures lock, about 5 minutes before the start. Finals open as teams go through.') : ''}
          ${locked.length ? `<section><div class="section-head"><h2>Your picks</h2></div>${list(locked)}</section>` : ''}
          ${rows.length && scored ? `<section>
            <div class="section-head"><h2>Leaderboard</h2><span class="muted small">${rows.length} predicting</span></div>
            <div class="panel flush"><div class="table-wrap"><table class="data">
              <thead><tr><th>#</th><th class="first">Player</th><th>Pts</th><th>Right</th><th>Wrong</th><th class="first">Champion</th></tr></thead>
              <tbody>${rows.slice(0, 50).map((r) => `<tr${r.playerId === ctx.me?.id ? ' class="me-row"' : ''}><td>${r.rank}</td><td class="first">${playerLink(b.playersById[r.playerId], r.playerId)}</td><td><b>${r.points}</b></td><td>${r.right}</td><td>${r.wrong}</td><td class="first">${r.champion && !championOpen(e, now) ? `${r.championRight === null ? '' : r.championRight ? '✅ ' : '❌ '}${esc(b.teamsById[r.champion]?.shortName ?? '?')}` : r.champion ? '🔒' : '–'}</td></tr>`).join('')}</tbody>
            </table></div></div></section>` : ''}
        </div>`,
    };
  },
  mount: mountPicks,
};
export const { title, loading, render, mount } = page;

// Recap cards (/recap/:eventId and /recap/:eventId/:playerId, added 2026-12-28; rules/recap.js):
// after an event, each player gets a picture with their record, best stat, MVPs and placing, to save
// or share. The picture is drawn here in the browser; nothing is uploaded or stored.

import { loadEventBundle, loadEventAwards, NotFoundError } from '../data.js';
import { currentUser } from '../auth.js';
import { mediaUrl, oldMediaUrl } from '../media.js';
import { esc, urls, skeleton, notice, safeUrl, validFrame } from '../ui.js';
import { recapReady, recapPlayers, eventRecap } from '../rules/recap.js';
import { statStyle, hex } from '../rules/stat-style.js';

export const title = 'Recap card';
export const loading = () => skeleton([80, 560]);

let current = null; // { b, player, recap, awards }

export async function render({ eventId, playerId }) {
  current = null;
  const [b, awards] = await Promise.all([loadEventBundle(eventId), loadEventAwards()]);
  const e = b.event;
  if (!recapReady(b)) {
    return { title, html: notice('Not ready yet', ' Recap cards appear once the event is over.', 'blond') };
  }
  const teams = recapPlayers(b);
  const people = [...teams.keys()].map((id) => b.playersById[id]).filter(Boolean)
    .sort((x, y) => x.displayName.localeCompare(y.displayName));
  if (!people.length) return { title, html: notice('No cards for this event', ' None of its players were recorded.', 'blond') };
  const user = await currentUser().catch(() => null);
  const mine = user ? people.find((p) => p.uid === user.uid) : null;
  if (playerId && !teams.has(playerId)) throw new NotFoundError('That player wasn’t in this event');
  const player = playerId ? b.playersById[playerId] : mine ?? null;
  const recap = player ? eventRecap(b, player.id) : null;
  if (recap) current = { b, player, recap, award: awards[eventId] ?? {} };
  return {
    title: player ? `${player.displayName} · ${e.title}` : `Recap cards · ${e.title}`,
    html: `
      <div class="stack recap-page">
        <section class="panel recap-pick">
          <h1>🎴 ${player ? (player.id === mine?.id ? 'Your card' : `${esc(player.displayName)}’s card`) : 'Recap cards'}</h1>
          <p style="margin:4px 0 12px"><a href="${urls.event(e.id)}" data-link><b>${esc(e.title)}</b></a></p>
          <label class="field"><span>Player</span><select data-nav>
            ${player ? '' : '<option value="" selected disabled>Pick a player…</option>'}
            ${people.map((p) => `<option value="${esc(urls.recap(e.id, p.id))}"${p.id === player?.id ? ' selected' : ''}>${esc(p.displayName)} (${esc(b.teamsById[teams.get(p.id)]?.shortName ?? '?')})</option>`).join('')}
          </select></label>
        </section>
        ${recap ? `
        <section class="recap-view">
          <canvas width="1080" height="1350" role="img" aria-label="${esc(`${player.displayName}: ${recap.placeLabel}, ${recap.wins} wins and ${recap.losses} losses${recap.best ? `, ${recap.best.value} ${statStyle(recap.best.key).name.toLowerCase()}` : ''}`)}"></canvas>
          <div class="recap-actions">
            <button class="btn btn-primary" type="button" data-recap="save" disabled>⬇ Save picture</button>
            <button class="btn" type="button" data-recap="share" hidden>Share</button>
          </div>
          <p class="form-error" role="alert" hidden></p>
          ${recap.hasStats ? '' : '<p class="muted small">No stats were read for this player, so the card shows the team’s record.</p>'}
        </section>` : player ? notice('No card', ' This player’s team didn’t play a match.') : ''}
      </div>`,
  };
}

// ---------- Drawing ----------
const W = 1080;
const H = 1350;
const INK = '#18204a';
const HEAD = "Fredoka, 'Segoe UI', sans-serif";
const NUM = `Graduate, ${HEAD}`;

// A picture as something canvas may export. Fetched fresh, because a copy the browser kept from an
// <img> can't be exported. null if it can't be downloaded: the card shows the first letter instead.
async function loadPicture(...sources) {
  for (const src of sources.filter(Boolean)) {
    try {
      const res = await fetch(src, { cache: 'reload' });
      if (res.ok) return await createImageBitmap(await res.blob());
    } catch { /* try the next one */ }
  }
  return null;
}

function box(c, x, y, w, h, r, fill, { line = 6, shadow = 10 } = {}) {
  if (shadow) { c.fillStyle = INK; c.beginPath(); c.roundRect(x + shadow, y + shadow, w, h, r); c.fill(); }
  c.fillStyle = fill; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill();
  if (line) { c.lineWidth = line; c.strokeStyle = INK; c.stroke(); }
}

// Text that shrinks to fit `max` pixels.
function text(c, str, x, y, { size, max = Infinity, font = HEAD, weight = 700, color = INK, align = 'center' }) {
  let s = size;
  c.textAlign = align; c.textBaseline = 'middle'; c.fillStyle = color;
  do { c.font = `${weight} ${s}px ${font}`; s -= 2; } while (c.measureText(str).width > max && s > 18);
  c.fillText(str, x, y);
  return c.measureText(str).width;
}

// Fills a w x w square with a picture, framed the way the player framed it (ui.js frameStyle).
function drawFramed(c, img, x, y, w, frame) {
  const f = validFrame(frame) ? frame : { x: 50, y: 50, zoom: 1 };
  const side = Math.min(img.width, img.height);
  const cut = side / f.zoom;
  const sx = ((img.width - side) * f.x) / 100 + ((side - cut) * f.x) / 100;
  const sy = ((img.height - side) * f.y) / 100 + ((side - cut) * f.y) / 100;
  c.drawImage(img, sx, sy, cut, cut, x, y, w, w);
}

const PLACE = { 1: ['🏆', '#ffd34d'], 2: ['🥈', '#dfe5f2'], 3: ['🥉', '#f0b98a'] };
const ordinal = (n) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

export async function drawCard(canvas, { b, player, recap, award = {} }) {
  const c = canvas.getContext('2d');
  const team = b.teamsById[recap.teamId];
  const color = /^#[0-9a-f]{6}$/i.test(team?.colors?.primary ?? '') ? team.colors.primary : '#1438d8';
  const uploaded = mediaUrl(player.avatarPath);
  const [face, logo] = await Promise.all([
    loadPicture(uploaded, player.avatarPath && oldMediaUrl(player.avatarPath), safeUrl(player.avatarUrl)),
    loadPicture(mediaUrl(team?.logoPath), team?.logoPath && oldMediaUrl(team.logoPath)),
    document.fonts.load(`700 80px Fredoka`), document.fonts.load('400 80px Graduate'),
  ]);

  // Sky, a slanted band in the club's colour, and the white card.
  const sky = c.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#1438d8'); sky.addColorStop(1, '#39b6ff');
  c.fillStyle = sky; c.fillRect(0, 0, W, H);
  c.fillStyle = color; c.beginPath(); c.moveTo(0, 250); c.lineTo(W, 90); c.lineTo(W, 470); c.lineTo(0, 630); c.fill();
  c.lineWidth = 6; c.strokeStyle = INK;
  c.beginPath(); c.moveTo(0, 250); c.lineTo(W, 90); c.moveTo(0, 630); c.lineTo(W, 470); c.stroke();

  text(c, 'I<3JVO', 60, 72, { size: 54, color: '#ffffff', align: 'left' });
  text(c, b.event.title, W - 60, 72, { size: 40, max: 640, color: '#ffffff', align: 'right' });
  box(c, 60, 330, W - 120, 905, 52, '#ffffff', { shadow: 14 });

  // Face, name, club.
  const R = 150;
  const cy = 330;
  c.fillStyle = INK; c.beginPath(); c.arc(W / 2 + 6, cy + 8, R + 10, 0, 7); c.fill();
  c.save(); c.beginPath(); c.arc(W / 2, cy, R, 0, 7); c.clip();
  c.fillStyle = '#d5efff'; c.fillRect(W / 2 - R, cy - R, R * 2, R * 2);
  if (face) drawFramed(c, face, W / 2 - R, cy - R, R * 2, uploaded ? player.avatarFrame : null);
  c.restore();
  if (!face) text(c, [...player.displayName.trim()][0]?.toUpperCase() ?? '?', W / 2, cy + 6, { size: 170 });
  c.lineWidth = 12; c.strokeStyle = INK; c.beginPath(); c.arc(W / 2, cy, R, 0, 7); c.stroke();

  text(c, player.displayName, W / 2, 540, { size: 84, max: 820 });
  const clubName = team?.name ?? 'JVO';
  c.font = `600 40px ${HEAD}`;
  const nameW = Math.min(c.measureText(clubName).width, 680);
  const left = W / 2 - (nameW + 64) / 2;
  if (logo) {
    c.save(); c.beginPath(); c.roundRect(left, 592, 48, 48, 12); c.clip(); drawFramed(c, logo, left, 592, 48, team.logoFrame); c.restore();
    c.lineWidth = 3; c.beginPath(); c.roundRect(left, 592, 48, 48, 12); c.stroke();
  } else { c.fillStyle = color; c.beginPath(); c.arc(left + 24, 616, 20, 0, 7); c.fill(); c.lineWidth = 4; c.stroke(); }
  text(c, clubName, left + 64, 618, { size: 40, max: 680, weight: 600, align: 'left' });

  // Placing.
  const [cup, gold] = PLACE[recap.place] ?? ['🏐', '#d5efff'];
  box(c, 270, 668, W - 540, 84, 42, gold, { shadow: 0 });
  text(c, `${cup} ${recap.placeLabel}`, W / 2, 712, { size: 46, max: W - 600 });

  // Record, sets, MVPs.
  const tiles = [['Matches', `${recap.wins}–${recap.losses}`], ['Sets', `${recap.setsFor}–${recap.setsAgainst}`], [recap.mvps === 1 ? 'MVP' : 'MVPs', recap.hasStats ? String(recap.mvps) : '–']];
  tiles.forEach(([label, value], i) => {
    const x = 120 + i * 288;
    box(c, x, 782, 264, 134, 26, '#f3f7fe', { line: 4, shadow: 0 });
    text(c, value, x + 132, 836, { size: 62, max: 230, font: NUM, weight: 400, color: '#1438d8' });
    text(c, label, x + 132, 892, { size: 28, weight: 600, color: '#56607f' });
  });

  // Best stat, then all of them.
  if (recap.best) {
    const s = statStyle(recap.best.key, recap.best.label);
    const g = c.createLinearGradient(120, 0, 960, 0);
    g.addColorStop(0, hex(s.color)); g.addColorStop(1, hex(s.color2));
    box(c, 120, 942, 840, 146, 30, g, { shadow: 0 });
    const ink = INK;
    text(c, s.emoji, 185, 1018, { size: 72 });
    const w = text(c, String(recap.best.value), 241, 1018, { size: 104, font: NUM, weight: 400, color: ink, align: 'left' });
    text(c, s.name, 241 + w + 30, 994, { size: 52, max: 660 - w, color: ink, align: 'left' });
    text(c, recap.best.rank === 1 ? 'Most at the event' : recap.best.rank <= 10 ? `${ordinal(recap.best.rank)} most at the event` : 'Best stat', 241 + w + 30, 1044, { size: 32, max: 660 - w, weight: 600, color: ink, align: 'left' });
    const step = 840 / recap.defs.length;
    recap.defs.forEach((d, i) => {
      const x = 120 + step * (i + 0.5);
      text(c, String(recap.totals[d.key] ?? 0), x, 1136, { size: 44, max: step - 8, font: NUM, weight: 400 });
      text(c, String(d.label ?? d.key).toUpperCase(), x, 1182, { size: 24, max: step - 8, weight: 600, color: '#56607f' });
    });
  } else {
    text(c, 'Thanks for playing!', W / 2, 1040, { size: 60 });
  }

  const honour = [(award.mvp ?? []).includes(player.id) ? '🎖️ Community MVP' : '', (award.predictors ?? []).includes(player.id) ? '🔮 Best predictor' : ''].filter(Boolean).join('   ');
  text(c, honour || 'ilovejvo.com', W / 2, 1296, { size: 40, max: 960, color: '#ffffff' });
}

export function mount(el) {
  const canvas = el.querySelector('.recap-view canvas');
  if (!canvas || !current) return;
  const mine = current;
  const save = el.querySelector('[data-recap=save]');
  const share = el.querySelector('[data-recap=share]');
  const error = el.querySelector('.recap-view .form-error');
  const fail = (err) => { console.error(err); error.textContent = 'The picture couldn’t be made. Refresh and try again.'; error.hidden = false; };
  const name = `${mine.player.displayName}-${mine.b.event.title}`.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'recap';
  let file = null;
  drawCard(canvas, mine)
    .then(() => new Promise((ok, no) => canvas.toBlob((blob) => (blob ? ok(blob) : no(new Error('no picture'))), 'image/png')))
    .then((blob) => {
      file = new File([blob], `${name}.png`, { type: 'image/png' });
      save.disabled = false;
      if (navigator.canShare?.({ files: [file] })) share.hidden = false;
    }).catch(fail);
  save.addEventListener('click', () => {
    const url = URL.createObjectURL(file);
    Object.assign(document.createElement('a'), { href: url, download: file.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });
  share.addEventListener('click', () => navigator.share({ files: [file] }).catch((err) => { if (err.name !== 'AbortError') fail(err); }));
}

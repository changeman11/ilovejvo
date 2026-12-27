// 🙋 Call staff (added 2026-12-28): a button on every match card, instead of pinging @Staff and hoping.
// The player picks what's wrong; the bot answers what it can; if they still need someone, staff get ONE
// card per match in #staff-desk (a second call on the same match is added to it). Pure, tested.
import { matchState, readyNeeded, checkedIn } from '../site-rules/flow.js';
import { isAuto, WAITS } from './referee.js';
import { esc } from '../views.js';

export const REASONS = {
  n: { label: 'The other team isn’t here', emoji: '👻', short: 'No-show' },
  s: { label: 'The score is wrong or we don’t agree', emoji: '⚖️', short: 'Score' },
  t: { label: 'Stats or screenshot problem', emoji: '📸', short: 'Stats' },
  p: { label: 'A problem with a player', emoji: '🚩', short: 'Player issue' },
  o: { label: 'Something else', emoji: '❓', short: 'Other' },
};
export const REPING_MS = 10 * 60 * 1000;
// What a player typed, on one line, without markdown or mentions doing anything.
const plainText = (s) => String(s).replace(/\s+/g, ' ').replace(/[\\*_~`|>[\]]/g, '\\$&').replace(/@/g, '@\u200b');
const at = (ms) => `<t:${Math.round(ms / 1000)}:R>`;

// What the bot can say itself, or null when only a person can help (straight to the form).
// m: a match view (matches.js). teamId: the asker's team (or null).
export function firstAnswer(reason, m, now, teamId = null, waits = WAITS) {
  const auto = isAuto(m.b.event);
  const { state, since } = matchState(m.b, m.f, now);
  if (reason === 'n') {
    if (m.result) return 'The score for this match is already in, so there’s nobody to wait for.';
    const need = readyNeeded(m.b.event);
    const inNow = (id) => checkedIn(m.b, id).length;
    const counts = m.b.event.flow?.readyUp === true
      ? `Checked in: **${esc(m.home?.name ?? 'TBC')}** ${inNow(m.f.homeTeamId)}/${need}, **${esc(m.away?.name ?? 'TBC')}** ${inNow(m.f.awayTeamId)}/${need}.\n` : '';
    if (state === 'waiting') return `${counts}One of the teams is still playing an earlier match. This one opens by itself when that’s done.`;
    if (auto && state === 'ready') return `${counts}You don’t need to do anything: a team that isn’t here by ${at(since + waits.noShow * 60000)} forfeits by itself (sooner if they already missed a match).`;
    if (auto && state === 'open') return `${counts}Ping them in this post first. If they never turn up, report the match as **10-0, 10-0** to you: with only one team reporting, your score stands after ${waits.oneSided} minutes.`;
    return `${counts}Ping them in this post and give them a few minutes. Still nobody? Call staff below and they’ll sort out the forfeit.`;
  }
  if (reason === 's') {
    if (m.result) return `The score is in. If it’s wrong, press **🛠 Fix this result** on the [match page](<${m.url}>) and send the right one: when both teams send the same fix, it changes straight away.`;
    if (m.votes?.status === 'disputed') {
      return `The two teams sent different scores. Check the end-of-match screenshot, then whoever got it wrong presses **Report score** again. A 👑 captain can also press **Confirm their score**.${auto ? ` If you still don’t agree after ${waits.dispute} minutes, the bot decides from the screenshot.` : ''}`;
    }
    return 'Sent the wrong score? Just press **Report score** again: your new one replaces it.';
  }
  if (reason === 't') {
    if (!m.result) return 'Stats come after the score. Report the score first and attach the end-of-match screenshot.';
    if (m.result.statsStatus === 'reviewed') return `The stats are published. Something wrong or missing? Press **🛠 Fix this result** on the [match page](<${m.url}>) with a note.`;
    return 'Post the **full-screen end-of-match screenshot** (PNG or JPG, not cropped) in this post. The bot reads it within a few minutes, then everyone can check their own line with **✏️ Fix a line**.';
  }
  return null;
}

// Add a call to what's known about this match. calls: { docId: call }. -> { call, ping, dupe }
export function addCall(calls, { docId, eventId, fixtureId, reason, note, user, playerName, teamName }, now) {
  const old = calls[docId];
  const items = [...(old?.items ?? [])];
  const dupe = items.some((i) => i.byId === String(user.id) && i.reason === reason && (i.note ?? '') === (note ?? '') && now - i.at < REPING_MS);
  if (!dupe) items.push({ reason, note: String(note ?? '').slice(0, 300), byId: String(user.id), by: String(playerName ?? user.name ?? '?').slice(0, 60), team: teamName ? String(teamName).slice(0, 60) : null, at: now });
  // A new call pings staff, unless they were pinged about this match a moment ago or someone's on it.
  const ping = !dupe && !old?.takenBy && (!old?.pingedAt || now - old.pingedAt > REPING_MS);
  return { dupe, ping, call: { ...(old ?? {}), eventId, fixtureId, items: items.slice(-6), openedAt: old?.openedAt ?? now, pingedAt: ping ? now : old?.pingedAt ?? null } };
}

// The staff-desk card. info: { title, thread: url, result: url }
export function callCard(call, { title, threadUrl = '', resultUrl = '' }) {
  const lines = call.items.map((i) => `${REASONS[i.reason]?.emoji ?? '❓'} **${REASONS[i.reason]?.short ?? 'Other'}** · ${esc(i.by)}${i.team ? ` (${esc(i.team)})` : ''} · ${at(i.at)}${i.note ? `\n> ${plainText(i.note)}` : ''}`);
  const link = (label, url) => ({ type: 2, style: 5, label, url });
  return {
    embed: {
      title: `🙋 Staff needed: ${title}`.slice(0, 256),
      description: `${lines.join('\n')}${call.takenBy ? `\n\n👀 **${esc(call.takenBy)}** is on it.` : ''}`.slice(0, 3500),
      color: call.takenBy ? 0xffc533 : 0xe24a7c,
    },
    yes: '✅ Sorted',
    no: null,
    take: call.takenBy ? null : '👀 I’m on it',
    links: [threadUrl && link('Match post', threadUrl), resultUrl && link('Result page', resultUrl)].filter(Boolean),
  };
}

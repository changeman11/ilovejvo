// Match threads: the pure parts (no Discord, no Firebase), tested in tests/matches-logic.test.mjs.
// The site's own rules (site-rules/, copied from public/js/rules/) decide when a match opens and
// whether votes agree, so the bot and the site always say the same thing.
import { matchState } from '../site-rules/flow.js';
import { tallyVotes, sameSets, resultFromVotes, orientSets } from '../site-rules/votes.js';

export { orientSets };
import { checkResult } from '../site-rules/match.js';
import { formatFor } from '../site-rules/season.js';
import { DEFAULT_FORMAT, DEFAULT_STATS } from '../site-rules/defaults.js';

export const threadDocId = (eventId, fixtureId) => `${eventId}__${fixtureId}`;

// The engine's "season" for an event (the same as engineSeason() in public/js/data.js).
export const seasonOf = (event) => ({ format: { ...DEFAULT_FORMAT, ...(event?.matchFormat ?? {}) } });
export const formatOf = (b, f) => formatFor(seasonOf(b.event), f);

export const isApprovedTeam = (t) => Boolean(t) && (t.status ?? 'approved') === 'approved';

// "10-7, 8-10, 12-10" (also "10 7 / 8 10", "10–7; 8–10", one per line...) -> [{ home, away }]
// Home team's points first. Returns { sets } or { error }.
export function parseSets(text) {
  const parts = String(text ?? '').split(/[,;/\n|]+/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return { error: 'Type the set scores, e.g. 10-7, 8-10, 12-10' };
  const sets = [];
  for (const part of parts) {
    const m = /^(\d{1,2})\s*(?:[-–—:x]|\s)\s*(\d{1,2})$/i.exec(part);
    if (!m) return { error: `"${part}" isn't a set score. Write each set like 10-7, home team first.` };
    sets.push({ home: Number(m[1]), away: Number(m[2]) });
  }
  return { sets };
}

// Checks typed scores against the match's format. -> { sets } or { error }
export function readScore(text, format) {
  const parsed = parseSets(text);
  if (parsed.error) return parsed;
  const check = checkResult(parsed.sets, format);
  if (!check.ok) return { error: `Check the scores: ${check.errors[0]}.` };
  return { sets: parsed.sets };
}

// A player of a team in this match says their team forfeits: the result to save (other team wins,
// sets 10-0, no stats), with who conceded (firestore.rules checks they're on that team).
export function concededResult({ fixture, format, teamId, playerId, forfeitSets }) {
  const side = teamId === fixture.homeTeamId ? 'away' : 'home';
  return { sets: forfeitSets(format, side), playerStats: {}, mvpPlayerId: null, forfeit: { teamId }, concededBy: playerId };
}

// "10-7, 8-10, 12-10" for a vote's sets (what the form shows to edit).
export const setsText = (sets) => (sets ?? []).map((s) => `${s.home}-${s.away}`).join(', ');

// The club's captain (manager): the player whose id is managerPlayerId, or whose sign-in is managerUid.
export function captainOf(team, players) {
  if (!team) return null;
  return players.find((p) => p.id === team.managerPlayerId && p.teamId === team.id)
    ?? players.find((p) => team.managerUid && p.uid === team.managerUid && p.teamId === team.id)
    ?? null;
}

export const isCaptain = (team, player) => Boolean(team && player
  && ((team.managerPlayerId && team.managerPlayerId === player.id) || (team.managerUid && team.managerUid === player.uid)));

// A Discord user's site profile: the one with their Discord ID (preferring one that's signed in
// on the site and in a club).
export function profileOf(discordId, players) {
  const mine = players.filter((p) => String(p.discordId ?? '') === String(discordId));
  return mine.find((p) => p.uid && p.teamId) ?? mine.find((p) => p.uid) ?? mine[0] ?? null;
}

// The squad, captain first. -> [{ ...player, captain }]
export function squadOf(teamId, team, players) {
  return players
    .filter((p) => p.teamId === teamId)
    .map((p) => ({ ...p, captain: isCaptain(team, p) }))
    .sort((x, y) => Number(y.captain) - Number(x.captain) || String(x.displayName ?? '').localeCompare(String(y.displayName ?? '')));
}

const discordIds = (squad) => squad.map((p) => String(p.discordId ?? '')).filter((id) => /^\d{15,22}$/.test(id));

// Matches that should have a thread right now: saved, both teams known, open for votes
// (rules/flow.js: started, not paused, earlier matches done, no result yet).
export function openMatches(b, now) {
  return b.fixtures
    .filter((f) => !f.virtual && f.homeTeamId && f.awayTeamId)
    .filter((f) => matchState(b, f, now).state === 'open');
}

// Who to ping in a reminder, or null if it isn't time.
//   thread: { prompts, lastPromptAt, createdAt }, votes: tallyVotes(...) for the match
//   -> { who: 'missing' | 'both', userIds: [...], disputed, n } or { admins: true } or null
export function reminderDue({ thread, votes, home, away, now, everyMinutes, max }) {
  const last = thread.lastPromptAt ?? thread.createdAt ?? 0;
  if (now - last < everyMinutes * 60000) return null;
  if ((thread.prompts ?? 0) >= max) return thread.adminPingedAt ? null : { admins: true };
  const disputed = votes.status === 'disputed';
  let squads;
  if (disputed) squads = [home, away]; // both teams need to sort it out
  else squads = [votes.home.length ? null : home, votes.away.length ? null : away].filter(Boolean);
  const userIds = squads.flatMap(discordIds);
  if (!userIds.length) return null;
  return { who: disputed ? 'both' : 'missing', userIds, disputed, n: (thread.prompts ?? 0) + 1 };
}

// A vote document as the site saves it (events/{e}/submissions/{fixtureId}__{playerId}), made
// from the Discord form. updatedAt is set by the server as it saves.
export function voteDoc({ fixture, player, sets, screenshotPaths, existing, botUid, now }) {
  return {
    fixtureId: fixture.id,
    playerId: player.id,
    uid: player.uid,
    teamId: player.teamId,
    sets: sets.map((s) => ({ home: Number(s.home), away: Number(s.away) })),
    playerStats: {},
    screenshotPaths: screenshotPaths ?? [],
    createdAt: existing?.createdAt ?? now,
    updatedBy: botUid,
    via: 'discord',
  };
}

// If this vote agrees with one from the other team: the score to publish (as the site would).
export function agreedResult({ b, fixture, vote, voteId, subs }) {
  const other = vote.teamId === fixture.homeTeamId ? fixture.awayTeamId : fixture.homeTeamId;
  const match = subs
    .filter((s) => s.fixtureId === fixture.id && s.teamId === other)
    .sort((x, y) => (y.updatedAt ?? 0) - (x.updatedAt ?? 0))
    .find((s) => sameSets(s.sets, vote.sets));
  if (!match) return null;
  const mine = { ...vote, id: voteId };
  const pair = vote.teamId === fixture.homeTeamId ? { home: mine, away: match } : { home: match, away: mine };
  return resultFromVotes(pair, fixture, formatOf(b, fixture));
}

// A home-team vote and an away-team vote that agree, while the match still has no result: the
// result both teams agreed on (the site's or the bot's save can miss it when two votes arrive a few
// seconds apart, 2026-12-27). -> the result to save, or null.
export function missedAgreement({ b, fixture, subs }) {
  const of = (teamId) => subs.filter((s) => s.fixtureId === fixture.id && s.teamId === teamId)
    .sort((x, y) => (y.updatedAt ?? 0) - (x.updatedAt ?? 0));
  for (const home of of(fixture.homeTeamId)) {
    const away = of(fixture.awayTeamId).find((s) => sameSets(s.sets, home.sets));
    if (away) return resultFromVotes({ home, away }, fixture, formatOf(b, fixture));
  }
  return null;
}

// A walkover: a forfeit, or a score where the losing side got nothing in every set (how players
// report a team that didn't turn up). The bot doesn't ping for a screenshot (2026-12-27), but a
// real 10-0 10-0 still counts as a normal result: a screenshot posted in the thread is still
// picked up and read, and the thread stays open for one like any other match.
export function isWalkover(result) {
  if (!result) return false;
  if (result.forfeit) return true;
  const sets = result.sets ?? [];
  return sets.length > 0 && sets.every((x) => Math.min(Number(x.home), Number(x.away)) === 0);
}

// The newest vote from the other team that this captain hasn't already matched (for "Confirm").
export function toConfirm({ fixture, teamId, subs }) {
  const ours = subs.filter((s) => s.fixtureId === fixture.id && s.teamId === teamId);
  return subs
    .filter((s) => s.fixtureId === fixture.id && s.teamId && s.teamId !== teamId && (s.teamId === fixture.homeTeamId || s.teamId === fixture.awayTeamId))
    .filter((s) => !ours.some((o) => sameSets(o.sets, s.sets)))
    .sort((x, y) => (y.updatedAt ?? 0) - (x.updatedAt ?? 0))[0] ?? null;
}

// ---------- Unknown in-game names (the site's automatic stats reading, result.statsDraft) ----------
// Rows of the reading that no player was matched to: [{ i, name, stats }]. Only while staff
// haven't checked the stats yet (statsStatus 'pending'). Short names with nothing but zeros are
// left out: they're empty slots or bots on the end screen, not someone to ask about.
export function unknownNames(result) {
  if (result?.statsStatus !== 'pending' || !Array.isArray(result.statsDraft?.rows)) return [];
  const scored = (stats) => Object.values(stats ?? {}).some((c) => Number(c?.value) > 0);
  return result.statsDraft.rows
    .map((r, i) => ({ i, name: String(r.name ?? '').trim(), stats: r.stats ?? {}, playerId: r.playerId, notPlayer: r.notPlayer }))
    .filter((r) => !r.playerId && !r.notPlayer && r.name && (r.name.length >= 3 || scored(r.stats)))
    .map(({ playerId, notPlayer, ...r }) => r);
}

// Value of the "not a real player / a bot" choice in the who's who menus.
export const NOT_A_PLAYER = '__none__';

// ---------- Players confirm their own stats (result.statsDraft) ----------
// Each read line that's down as a player can be confirmed (✅) or fixed (✏️) by that player, or by
// their club's captain for anyone in the club; staff can do any. Staff then submit them from a list.
export const STAT_KEYS = DEFAULT_STATS.map((s) => s.key);
export const STAT_LABELS = DEFAULT_STATS.map((s) => s.label);

// "12 5 1 3 2 1 0 4" (or with commas) -> { pts: 12, spk: 5, ... } in STAT_KEYS order, or { error }.
export function parseStatLine(text) {
  const nums = String(text ?? '').trim().split(/[\s,;/|]+/).filter(Boolean);
  if (nums.length !== STAT_KEYS.length || nums.some((n) => !/^\d{1,3}$/.test(n))) {
    return { error: `Type all ${STAT_KEYS.length} numbers in order (${STAT_LABELS.join(' ')}), e.g. 12 5 1 3 2 1 0 4.` };
  }
  return { stats: Object.fromEntries(STAT_KEYS.map((k, i) => [k, Number(nums[i])])) };
}

export const lineNumbers = (row) => STAT_KEYS.map((k) => (row?.stats?.[k]?.value ?? '?')).join(' ');

// Who may confirm or fix the line of `playerId`: that player, their club's captain, or staff.
export function canEditLine({ playerId, editor, isStaff = false, teams, players }) {
  if (isStaff) return true;
  if (!editor) return false;
  if (editor.id === playerId) return true;
  const player = players.find((p) => p.id === playerId);
  const team = teams.get(player?.teamId);
  return Boolean(team && player.teamId === editor.teamId && isCaptain(team, editor));
}

// ✅ Confirm: the editor's own line, or (captain) every line in their club, or (staff) every line.
//   -> { rows, count } or { error }
export function confirmLines({ result, editor, isStaff = false, whole = false, teams, players, teamIds }) {
  const rows = result?.statsDraft?.rows;
  if (result?.statsStatus !== 'pending' || !Array.isArray(rows)) return { error: 'Staff have already submitted this match’s stats.' };
  const by = String(editor?.discordId ?? 'staff');
  const mine = (r) => r.playerId && !r.notPlayer && (whole
    ? isStaff || canEditLine({ playerId: r.playerId, editor, isStaff, teams, players })
    : r.playerId === editor?.id);
  if (whole && !isStaff) {
    const team = teams.get(editor?.teamId);
    if (!team || !isCaptain(team, editor) || !teamIds.includes(team.id)) return { error: '👑 Only a team’s captain can confirm the whole team.' };
  }
  const targets = rows.map((r, i) => (mine(r) ? i : -1)).filter((i) => i >= 0);
  if (!targets.length) {
    return { error: whole ? 'None of your team’s lines are on the reading yet.' : 'Your line isn’t on the reading (or isn’t matched to you yet). Check “Who’s who” above, or ask your captain.' };
  }
  return { rows: rows.map((r, i) => (targets.includes(i) ? { ...r, confirmedBy: by } : r)), count: targets.length };
}

// ✏️ Fix: new numbers for one player's line (marked edited and confirmed by the editor).
export function fixLine({ result, playerId, stats, editor, isStaff = false, teams, players }) {
  const rows = result?.statsDraft?.rows;
  if (result?.statsStatus !== 'pending' || !Array.isArray(rows)) return { error: 'Staff have already submitted this match’s stats.' };
  if (!canEditLine({ playerId, editor, isStaff, teams, players })) return { error: 'You can fix your own line, or (👑 captains) anyone in your club.' };
  const i = rows.findIndex((r) => r.playerId === playerId);
  if (i < 0) return { error: 'That player isn’t on the reading. Sort out “Who’s who” first.' };
  const by = String(editor?.discordId ?? 'staff');
  // Kept for staff (the fraud checks show what was changed, and by whom): the numbers the
  // screenshot showed (from before the first edit) and whether it was the player, a captain or staff.
  const readStats = rows[i].readStats ?? Object.fromEntries(STAT_KEYS.map((k) => [k, rows[i].stats?.[k]?.value ?? null]));
  const editedAs = isStaff ? 'staff' : editor?.id === playerId ? 'self' : 'captain';
  const next = { ...rows[i], stats: Object.fromEntries(STAT_KEYS.map((k) => [k, { value: stats[k], sure: true }])), editedBy: by, editedAs, readStats, confirmedBy: by };
  return { rows: rows.map((r, j) => (j === i ? next : r)) };
}

// How far along a match's stats are: { lines, confirmed, edited, unknown }.
export function confirmProgress(result) {
  const rows = (result?.statsDraft?.rows ?? []).filter((r) => r.playerId && !r.notPlayer);
  return {
    lines: rows.length,
    confirmed: rows.filter((r) => r.confirmedBy).length,
    edited: rows.filter((r) => r.editedBy).length,
    unknown: unknownNames(result).length,
  };
}

// ---------- Screenshots posted in the thread ----------
// A match whose score is in but which has no end-of-match screenshot anywhere (no vote has one,
// none were copied from the thread yet) and whose stats aren't done: the bot looks in its thread.
export function needsScreenshot(result, subs) {
  if (!result || result.forfeit) return false;
  if (result.statsStatus === 'reviewed' || Object.keys(result.playerStats ?? {}).length) return false;
  // GIFs copied before 2026-10-25 (a reaction GIF taken for the screenshot) don't count: look again.
  const realShot = (p) => typeof p === 'string' && !/\.gif$/i.test(p);
  if ((result.threadShots ?? []).some(realShot) || realShot(result.statsDraft?.shot)) return false;
  return !subs.some((s) => s.screenshotPaths?.length);
}

// Does a picture posted in a thread look like an end-of-match screenshot? Players also post GIFs,
// memes and small pictures between the screenshot and the bot's next look, and taking those (newest
// first) used to hide the real screenshot. A game screenshot is a still image (PNG / JPEG / WebP,
// not a GIF), landscape and at least 960 px wide. Pictures with unknown size are kept, after the rest.
// images: [{ contentType, width, height, ... }] newest first -> the screenshot-like ones, best first.
export function screenshotLike(images) {
  const still = images.filter((i) => /^image\/(png|jpeg|webp)$/.test(i.contentType ?? ''));
  const sized = still.filter((i) => i.width && i.height);
  const good = sized.filter((i) => i.width >= 960 && i.width / i.height >= 1.2 && i.width / i.height <= 2.6);
  const unknown = still.filter((i) => !i.width || !i.height);
  return [...good, ...unknown];
}

// Answered in Discord (who's who): this row's answer came from a player or staff, not the reading.
const answered = (r) => Boolean(r.answeredBy || r.claimedBy);

// The rows the who's who message shows a drop-down for: names still unknown first, then the ones
// answered in Discord (so a wrong answer can be changed). Rows the reading matched by itself are
// left to staff on the site. -> [{ i, name, stats, playerId, notPlayer }]
export function askRows(result) {
  if (result?.statsStatus !== 'pending' || !Array.isArray(result.statsDraft?.rows)) return [];
  const unknown = unknownNames(result);
  const done = result.statsDraft.rows
    .map((r, i) => ({ i, name: String(r.name ?? '').trim(), stats: r.stats ?? {}, playerId: r.playerId ?? null, notPlayer: Boolean(r.notPlayer), answered: answered(r) }))
    .filter((r) => r.answered && (r.playerId || r.notPlayer))
    .map(({ answered: _, ...r }) => r);
  return [...unknown.map((r) => ({ ...r, playerId: null, notPlayer: false })), ...done];
}

// Someone answers "who is row i?" (for themselves or a team-mate, or staff for anyone). An answer
// given in Discord can be changed the same way. Picking a player who already has another line
// moves them here, and that other line goes back to "who is?".
//   playerId: the player picked, or NOT_A_PLAYER. answerer: the asker's site profile (or null).
//   -> { rows (the new reading rows), movedFrom (the other line's name, or null) } or { error }
export function answerRow({ result, i, playerId, answerer, isStaff = false, teamIds, players }) {
  const rows = result?.statsDraft?.rows;
  if (result?.statsStatus !== 'pending' || !Array.isArray(rows)) return { error: 'Staff have already checked this match’s stats.' };
  if (!isStaff && !teamIds.includes(answerer?.teamId)) {
    return { error: answerer ? 'Only players from the two teams in this match (or staff) can answer.' : 'Your Discord isn’t linked to an I<3JVO profile yet, so the bot can’t tell who you are.' };
  }
  const row = rows[i];
  if (!row) return { error: 'That line isn’t on the reading any more.' };
  if ((row.playerId || row.notPlayer) && !answered(row)) return { error: 'The reading matched that line by itself. If it’s wrong, tell staff: they can fix it on the site.' };
  const by = String(answerer?.discordId ?? '');
  const clear = (r) => {
    const { playerId: _p, notPlayer: _n, answeredBy: _a, claimedBy: _c, confirmedBy: _k, editedBy: _e, ...rest } = r;
    return { ...rest, playerId: null };
  };
  if (playerId === NOT_A_PLAYER) {
    if (row.notPlayer) return { error: 'That one is already marked as not a real player.' };
    return { rows: rows.map((r, j) => (j === i ? { ...clear(r), notPlayer: true, answeredBy: by } : r)), movedFrom: null };
  }
  const player = players.find((p) => p.id === playerId);
  if (!player || !teamIds.includes(player.teamId)) return { error: 'Pick a player from one of the two teams.' };
  if (row.playerId === playerId) return { error: `That line is already down as ${player.displayName ?? 'them'}.` };
  const other = rows.findIndex((r, j) => j !== i && r.playerId === playerId);
  return {
    rows: rows.map((r, j) => (j === i ? { ...clear(r), playerId, answeredBy: by } : j === other ? clear(r) : r)),
    movedFrom: other >= 0 ? String(rows[other].name ?? '') : null,
  };
}

// Who to ask: players on either team that the reading didn't find (with a Discord ID).
export function unplacedPlayers(result, homeSquad, awaySquad) {
  const placed = new Set((result?.statsDraft?.rows ?? []).map((r) => r.playerId).filter(Boolean));
  return [...homeSquad, ...awaySquad].filter((p) => !placed.has(p.id) && /^\d{15,22}$/.test(String(p.discordId ?? '')));
}

// A player says "that's me" for row i. -> { rows } (the new reading rows) or { error }
export function claimRow({ result, i, profile, teamIds }) {
  const rows = result?.statsDraft?.rows;
  if (result?.statsStatus !== 'pending' || !Array.isArray(rows)) return { error: 'Staff have already checked this match’s stats.' };
  if (!profile) return { error: 'Your Discord isn’t linked to an I<3JVO profile yet, so the bot can’t tell who you are.' };
  if (!teamIds.includes(profile.teamId)) return { error: 'Only players from the two teams in this match can claim a line.' };
  const row = rows[i];
  if (!row) return { error: 'That line isn’t on the reading any more.' };
  if (row.playerId === profile.id) return { error: 'That line is already yours.' };
  if (row.playerId) return { error: 'Someone has already claimed that line. Tell staff if it’s wrong.' };
  if (rows.some((r) => r.playerId === profile.id)) return { error: 'You already have a line on this screenshot. If it’s the wrong one, tell staff.' };
  return { rows: rows.map((r, j) => (j === i ? { ...r, playerId: profile.id, claimedBy: String(profile.discordId ?? '') } : r)) };
}

export { tallyVotes, matchState, checkResult };

// ---------- Missing stats nudges (added 2026-11-21; repeat until fixed since the same night) ----------
// When a match has its score but no usable screenshot, the bot tells the players off and says how to
// fix it themselves, and keeps pinging every NUDGE_EVERY until the stats are sorted (read, entered by
// staff, or published without stats) or the thread closes:
//   noShot: no end-of-match screenshot (first 5 minutes after the score);
//   unread: the screenshot can't be read: cropped, or the menu's match-details pop-up.
// -> { kind, n, shot?, error? } or null. thread: the matchThreads doc ({ doneAt, nudges, nudgedAt }).
const MIN = 60 * 1000;
export const NUDGE_EVERY = 15 * MIN;
// At most this many timed reminders; the last one says staff will sort it (2026-12-27: they used to
// go on all night). A new unreadable screenshot still gets its answer straight away.
export const NUDGE_MAX = 3;
export function statsNudgeDue({ result, subs, thread, now }) {
  if (!result || isWalkover(result) || result.statsStatus !== 'pending' || Object.keys(result.playerStats ?? {}).length) return null;
  const err = result.statsDraft?.error;
  const kind = err && result.statsDraft.shot ? 'unread' : needsScreenshot(result, subs ?? []) ? 'noShot' : null;
  if (!kind) return null;
  if (kind === 'noShot' && now - (thread.doneAt ?? now) < 5 * MIN) return null;
  const last = thread.nudgedAt ?? thread.shotNudgedAt ?? 0;
  // A new unreadable screenshot gets its warning straight away; otherwise every NUDGE_EVERY.
  const fresh = kind === 'unread' && thread.unreadNudged !== result.statsDraft.shot;
  if (!fresh && last && now - last < NUDGE_EVERY) return null;
  const n = (thread.nudges ?? thread.shotNudges ?? 0) + 1;
  if (!fresh && n > NUDGE_MAX) return null;
  return { kind, n: Math.min(n, NUDGE_MAX), last: n >= NUDGE_MAX, ...(kind === 'unread' ? { shot: result.statsDraft.shot, error: err } : {}) };
}

// Should the thread stay open (so players can post a screenshot)? Up to 12 hours after the score.
export function statsStillMissing({ result, subs, thread, now }) {
  if (!result || result.forfeit || result.statsStatus !== 'pending' || Object.keys(result.playerStats ?? {}).length) return false;
  if (now - (thread.doneAt ?? now) > 12 * 60 * MIN) return false;
  return Boolean(result.statsDraft?.error) || needsScreenshot(result, subs ?? []);
}

// The message. ids: Discord IDs to ping (both teams). link: the match page on the site.
export function statsNudgeText(due, { ids = [], link = '' }) {
  const pings = ids.map((id) => `<@${id}>`).join(' ');
  const again = due.last ? ' (last reminder: I won’t ping again. Post one here any time, or staff will sort it out)'
    : due.n > 1 ? ` (reminder ${due.n} of ${NUDGE_MAX})` : '';
  const how = [
    '**How to fix it:**',
    '1. Best: the **end-of-match screen** (straight after the game, both teams side by side). The match details pop-up from the menu works too, but **every player must be in the picture** (screenshot it twice if you have to scroll).',
    '2. Take a **full-screen** screenshot: Print Screen, Steam’s F12, or Win+Shift+S over the **whole** game window. **Don’t crop it.**',
    '3. **Post it right here in this thread** (PNG or JPG, not a GIF, not a phone photo of the screen).',
    `4. No screenshot here? Open the match on the site → **🛠 Fix this result** → add it${link ? ` (${link})` : ''}.`,
  ].join('\n');
  if (due.kind === 'unread') {
    return `📐 ${pings}
**That screenshot is cropped or the wrong screen**, so I can't read the stats from it${again}. Nobody gets stats or awards from this match until there's a proper one.
${how}`;
  }
  return `😤 ${pings}
${due.n > 1 ? 'Still' : 'Oi!'} no end-of-match screenshot for this match, so **nobody gets stats or awards from it** until one turns up${again}.
${how}`;
}

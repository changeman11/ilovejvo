// Saves made by players and team managers. The security rules decide what each person may do;
// these just shape the saves the rules expect. Each one also writes an audit entry.

import { commit, newId, serverTimestamp, ts } from './writes.js';
import { doc, collection, setDoc, deleteDoc, getDoc, updateDoc, deleteField } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';
import { db } from './firebase.js';
import { invalidate, loadAllBundles } from './data.js';
import { eventBlockingMoves } from './rules/events.js';
import { eventPhase } from './rules/flow.js';
import { slugId } from './admin-data.js';
import { transferOp } from './transfers.js';

// New profile for a Discord user (id "d<discordId>"), starting as a free agent.
export async function createProfile({ uid, discordId, discordName, avatarUrl, displayName, number }) {
  await commit(uid, [{
    type: 'set',
    path: `players/d${discordId}`,
    data: { displayName, number, bio: '', uid, discordId, discordName: discordName ?? null, avatarUrl: avatarUrl ?? null, teamId: null, active: true },
  }]);
  invalidate();
}

export async function updateProfile({ uid, player, changes }) {
  await commit(uid, [{ type: 'update', path: `players/${player.id}`, before: player, data: changes }]);
  invalidate();
}

// Ask an admin to link an existing profile (e.g. one with stats) to this Discord account.
export async function requestClaim({ uid, discordId, discordName, avatarUrl, playerId, existing }) {
  await commit(uid, [{
    type: 'set',
    path: `claims/${uid}`,
    before: existing,
    data: { playerId, discordId, discordName: discordName ?? null, avatarUrl: avatarUrl ?? null, status: 'pending', createdAt: serverTimestamp() },
  }]);
}

export async function cancelClaim({ uid, claim }) {
  await commit(uid, [{ type: 'delete', path: `claims/${uid}`, before: claim }]);
}

// A free agent registers a new team; it waits for an admin.
// invitePlayerIds: free agents to invite once an admin approves the club (up to 8).
export async function registerTeam({ uid, player, name, shortName, color, takenIds, invitePlayerIds = [] }) {
  const id = slugId(name, takenIds);
  await commit(uid, [{
    type: 'set',
    path: `teams/${id}`,
    data: { name, shortName, colors: { primary: color }, status: 'pending', managerUid: uid, managerPlayerId: player.id, invitePlayerIds: invitePlayerIds.slice(0, 8), createdBy: uid },
  }]);
  invalidate();
  return id;
}

// ---------- Event sign-ups (events/{id}/entries/{teamId}) ----------
// The team's manager signs the club up, or pulls it out, until 10 minutes before the start.

export async function signUpTeam({ uid, eventId, team }) {
  await commit(uid, [{
    type: 'set',
    path: `events/${eventId}/entries/${team.id}`,
    data: { teamId: team.id, managerUid: uid, createdAt: serverTimestamp() },
  }]);
  invalidate(`event:${eventId}`);
}

// After the fixtures lock: the club pulls out for the rest of the event; its matches without a
// result become forfeits (the bot records them). firestore.rules: managers, locked upcoming events.
export async function withdrawMidEvent({ uid, eventId, entry }) {
  await commit(uid, [{ type: 'update', path: `events/${eventId}/entries/${entry.id}`, before: entry, data: { withdrawnAt: serverTimestamp(), withdrawnBy: uid } }]);
  invalidate(`event:${eventId}`);
}

export async function withdrawTeam({ uid, eventId, entry }) {
  await commit(uid, [{ type: 'delete', path: `events/${eventId}/entries/${entry.id}`, before: entry }]);
  invalidate(`event:${eventId}`);
}

// ---------- Solo sign-ups (events/{id}/solos/{playerId}) ----------
// A player signs up on their own; admins group solo players into mix teams for the event.

export async function signUpSolo({ uid, eventId, player }) {
  await commit(uid, [{ type: 'set', path: `events/${eventId}/solos/${player.id}`, data: { playerId: player.id, uid, createdAt: serverTimestamp() } }]);
  invalidate(`event:${eventId}`);
}

export async function withdrawSolo({ uid, eventId, solo }) {
  await commit(uid, [{ type: 'delete', path: `events/${eventId}/solos/${solo.id}`, before: solo }]);
  invalidate(`event:${eventId}`);
}

// ---------- Comments (teams/{id}/comments, players/{id}/comments) ----------
// kind: 'team' | 'player'. The rules allow one post every 15 seconds per person.

export async function postComment({ uid, player, kind, targetId, body }) {
  await commit(uid, [
    { type: 'set', path: `commentLimits/${uid}`, data: { lastAt: serverTimestamp() } },
    {
      type: 'set',
      path: `${kind}s/${targetId}/comments/${newId(`${kind}s/${targetId}/comments`)}`,
      data: { body, authorUid: uid, authorPlayerId: player.id, createdAt: serverTimestamp() },
    },
  ]);
}

// Admins delete through their own sign-in (pass admin: true).
export async function deleteComment({ uid, kind, targetId, comment, admin = false }) {
  await commit(uid, [{ type: 'delete', path: `${kind}s/${targetId}/comments/${comment.id}`, before: comment }], { admin });
}

// Manager tidies up their team.
export async function updateTeam({ uid, team, changes }) {
  await commit(uid, [{ type: 'update', path: `teams/${team.id}`, before: team, data: changes }]);
  invalidate();
}

// ---------- Join requests (free agent -> team; the manager decides) ----------

export async function requestToJoin({ uid, player, team, message = '', existing = null }) {
  await commit(uid, [{
    type: 'set',
    path: `joinRequests/${team.id}__${player.id}`,
    before: existing,
    data: { teamId: team.id, playerId: player.id, uid, message: message.slice(0, 300), status: 'pending', createdAt: serverTimestamp() },
  }]);
}

export async function withdrawJoinRequest({ uid, request }) {
  await commit(uid, [{ type: 'update', path: `joinRequests/${request.id}`, before: request, data: { status: 'withdrawn' } }]);
}

// Club moves pause while any event is running (rules/events.js eventBlockingMoves). The site
// checks this; the database rules can't (no server to say an event is on). Admins can still move
// players. Throws an error with a friendly message when paused.
export async function checkMovesOpen() {
  const bundles = await loadAllBundles().catch(() => []);
  const byId = new Map(bundles.map((b) => [b.event.id, b]));
  const e = eventBlockingMoves(bundles.map((b) => b.event), Date.now(), (ev) => eventPhase(byId.get(ev.id), Date.now()).phase);
  if (e) throw Object.assign(new Error('moves paused'), { friendly: `Club moves are paused while ${e.title} is on. Try again once it's finished.` });
}

// A player leaves their club straight away (no admin needed). A manager who's the only player can
// leave too: the club disbands (it isn't deleted, so results keep its name). A manager with
// teammates hands the club over first (the app stops them; see club.js).
export async function leaveClub({ uid, player, team, alone, note = '' }) {
  await checkMovesOpen();
  const disband = alone && team?.managerPlayerId === player.id;
  const ops = [
    { type: 'update', path: `players/${player.id}`, before: player, data: { teamId: null } },
    transferOp({ playerId: player.id, from: player.teamId, to: null, kind: disband ? 'disbanded' : 'left', note }),
  ];
  if (disband) ops.push({ type: 'update', path: `teams/${team.id}`, before: team, data: { status: 'disbanded', managerUid: null, managerPlayerId: null, disbandedAt: serverTimestamp() } });
  if (disband) {
    // Its sign-ups to events that haven't locked yet go too.
    for (const b of await loadAllBundles().catch(() => [])) {
      if (b.event.status !== 'upcoming' || b.event.fixturesLockedAt) continue;
      const entry = b.entries.find((x) => x.teamId === team.id);
      if (entry) ops.push({ type: 'delete', path: `events/${b.event.id}/entries/${entry.id}`, before: entry });
    }
  }
  await commit(uid, ops);
  invalidate();
}

// Manager answers a join request. Accepting puts the player on the team in the same save.
export async function answerJoinRequest({ uid, request, player, accept }) {
  if (accept) await checkMovesOpen();
  const ops = [{ type: 'update', path: `joinRequests/${request.id}`, before: request, data: { status: accept ? 'accepted' : 'declined' } }];
  if (accept) {
    ops.push({ type: 'update', path: `players/${player.id}`, before: player, data: { teamId: request.teamId, joinRequestId: request.id } });
    ops.push(transferOp({ playerId: player.id, from: player.teamId, to: request.teamId, kind: 'joined' }));
  }
  await commit(uid, ops);
  invalidate();
}

// Manager -> free agent.
export async function sendOffer({ uid, team, player }) {
  await commit(uid, [{
    type: 'set',
    path: `offers/${newId('offers')}`,
    data: { teamId: team.id, playerId: player.id, playerUid: player.uid, fromUid: uid, status: 'pending', createdAt: serverTimestamp() },
  }]);
}

export async function withdrawOffer({ uid, offer }) {
  await commit(uid, [{ type: 'update', path: `offers/${offer.id}`, before: offer, data: { status: 'withdrawn' } }]);
}

// Player answers an offer. Accepting joins the team in the same save (the rules check both).
export async function answerOffer({ uid, offer, player, accept }) {
  if (accept) await checkMovesOpen();
  const ops = [{ type: 'update', path: `offers/${offer.id}`, before: offer, data: { status: accept ? 'accepted' : 'declined' } }];
  if (accept) {
    ops.push({ type: 'update', path: `players/${player.id}`, before: player, data: { teamId: offer.teamId, joinOfferId: offer.id } });
    ops.push(transferOp({ playerId: player.id, from: player.teamId, to: offer.teamId, kind: 'joined' }));
  }
  await commit(uid, ops);
  invalidate();
}

// Manager releases a player from their team.
export async function releasePlayer({ uid, player }) {
  await commit(uid, [
    { type: 'update', path: `players/${player.id}`, before: player, data: { teamId: null } },
    transferOp({ playerId: player.id, from: player.teamId, to: null, kind: 'released' }),
  ]);
  invalidate();
}

// The manager disbands the club (added 2026-11-21): every player becomes a free agent, the club is
// kept as 'disbanded' (results keep its name; the name can be used again), its sign-ups to events
// that haven't locked are withdrawn, and one "disbanded" news item is posted. Allowed even while an
// event is on: the bot then records its remaining matches there as forfeits (bot/src/withdrawals.js).
// No per-player news (it would flood #transfer-news).
export async function disbandClub({ uid, team, squad, manager, note = '' }) {
  const ops = [];
  for (const p of squad) if (p.id !== manager.id) ops.push({ type: 'update', path: `players/${p.id}`, before: p, data: { teamId: null } });
  ops.push({ type: 'update', path: `players/${manager.id}`, before: manager, data: { teamId: null } });
  ops.push(transferOp({ playerId: manager.id, from: team.id, to: null, kind: 'disbanded', note }));
  ops.push({ type: 'update', path: `teams/${team.id}`, before: team, data: { status: 'disbanded', managerUid: null, managerPlayerId: null, disbandedAt: serverTimestamp() } });
  for (const b of await loadAllBundles().catch(() => [])) {
    if (b.event.status !== 'upcoming' || b.event.fixturesLockedAt) continue;
    const entry = b.entries.find((x) => x.teamId === team.id);
    if (entry) ops.push({ type: 'delete', path: `events/${b.event.id}/entries/${entry.id}`, before: entry });
  }
  await commit(uid, ops);
  invalidate();
}

// The manager hands the club over to another squad player (they must have signed in with Discord).
export async function handOverClub({ uid, team, player }) {
  await commit(uid, [{ type: 'update', path: `teams/${team.id}`, before: team, data: { managerUid: player.uid, managerPlayerId: player.id } }]);
  invalidate();
}

// ---------- Team chat (teams/{id}/chat): squad only. No audit entry, it's just chat. ----------

// Makes sure playerLinks/{uid} points at this player (the chat rules use it to check squad membership).
export async function ensurePlayerLink({ uid, player }) {
  const ref = doc(db, `playerLinks/${uid}`);
  const snap = await getDoc(ref).catch(() => null);
  if (snap?.exists() && snap.data().playerId === player.id) return;
  await setDoc(ref, { playerId: player.id });
}

export async function sendChat({ uid, player, teamId, body }) {
  const ref = doc(collection(db, `teams/${teamId}/chat`));
  await setDoc(ref, { body, authorUid: uid, authorPlayerId: player.id, createdAt: serverTimestamp() });
}

export async function deleteChat({ teamId, messageId }) {
  await deleteDoc(doc(db, `teams/${teamId}/chat/${messageId}`));
}

// Player asks to leave their team; an admin decides.
export async function requestLeave({ uid, player, reason }) {
  await commit(uid, [{
    type: 'set',
    path: `leaveRequests/${newId('leaveRequests')}`,
    data: { playerId: player.id, teamId: player.teamId, uid, reason: reason || '', status: 'pending', createdAt: serverTimestamp() },
  }]);
}

// A player's vote on a match result (rules/votes.js). If it agrees with the other team's vote,
// `agreed` is the result to publish, saved in the same go (the security rules check the agreement).
export async function submitVote({ uid, eventId, fixtureId, player, sets, playerStats, screenshotPaths = [], existing, agreed = null }) {
  const ops = [{
    type: 'set',
    path: `events/${eventId}/submissions/${fixtureId}__${player.id}`,
    before: existing,
    data: {
      fixtureId, playerId: player.id, uid, teamId: player.teamId, sets, playerStats, screenshotPaths,
      createdAt: existing?.createdAt ? ts(existing.createdAt) : serverTimestamp(),
    },
  }];
  if (agreed) {
    ops.push({
      type: 'set',
      path: `events/${eventId}/results/${fixtureId}`,
      data: { ...agreed, enteredBy: uid, enteredAt: serverTimestamp() },
    });
  }
  await commit(uid, ops);
  invalidate(`event:${eventId}`);
}

// A fix to a result that is already in (rules/corrections.js): the right set scores ([] = score is
// right), screenshots and/or a note. applied = { sets, correctedBy } when the other team sent the same
// score: the result changes in the same save (firestore.rules agreedCorrection).
export async function submitFix({ uid, eventId, fixtureId, player, sets, screenshotPaths = [], note = '', existing, applied = null, result = null }) {
  const ops = [{
    type: 'set',
    path: `events/${eventId}/corrections/${fixtureId}__${player.id}`,
    before: existing,
    data: {
      fixtureId, playerId: player.id, uid, teamId: player.teamId, sets, screenshotPaths, note, status: 'open',
      createdAt: existing?.createdAt ? ts(existing.createdAt) : serverTimestamp(),
    },
  }];
  if (applied) ops.push({ type: 'update', path: `events/${eventId}/results/${fixtureId}`, before: result, data: applied });
  await commit(uid, ops);
  invalidate(`event:${eventId}`);
}

export async function withdrawFix({ uid, eventId, fix }) {
  await commit(uid, [{ type: 'delete', path: `events/${eventId}/corrections/${fix.id}`, before: fix }]);
  invalidate(`event:${eventId}`);
}

export async function cancelLeave({ uid, request }) {
  await commit(uid, [{ type: 'update', path: `leaveRequests/${request.id}`, before: request, data: { status: 'cancelled' } }]);
}

// ---------- Pickup queue (the Discord bot watches pickupSignups) ----------
// Sign up: a doc named after the player's Discord ID. The rules only let them write their own.
// vote: optional team size, so "vote" on the site can sign you up and vote in one go.
export async function pickupSignUp(discordId, name, vote = null) {
  const ref = doc(db, 'pickupSignups', String(discordId));
  if ((await getDoc(ref)).exists()) return;
  await setDoc(ref, { discordId: String(discordId), name: String(name || 'Player').slice(0, 60), signedUpAt: serverTimestamp(), ...(vote ? { vote } : {}) });
}

// The 1v1 ranked queue (the bot pairs the first two).
export async function rankedJoin(discordId, name) {
  const ref = doc(db, 'rankedSignups', String(discordId));
  if ((await getDoc(ref)).exists()) return;
  await setDoc(ref, { discordId: String(discordId), name: String(name || 'Player').slice(0, 60), signedUpAt: serverTimestamp() });
}

export async function rankedLeave(discordId) {
  await deleteDoc(doc(db, 'rankedSignups', String(discordId)));
}

// Mode vote on your own sign-up (a team size, or null = no preference). The bot counts it.
export async function pickupVote(discordId, size) {
  await updateDoc(doc(db, 'pickupSignups', String(discordId)), { vote: size ?? null });
}

// Random teams instead of a draft (the bot counts it when a game pops).
export async function pickupRandomVote(discordId, on) {
  await updateDoc(doc(db, 'pickupSignups', String(discordId)), { random: Boolean(on) });
}

export async function pickupWithdraw(discordId) {
  await deleteDoc(doc(db, 'pickupSignups', String(discordId)));
}

// ---------- Check-in (rules/flow.js): once per event, on the event or a match page ----------
// Saved as events/{e}/checkins/{playerId}; the rules check it's your own player and club.
// A prediction (rules/predictions.js). what: 'champion' or a fixture id. One pick per save: the rules
// check that pick's own deadline.
export async function savePick({ uid, eventId, playerId, what, teamId }) {
  const pick = teamId ? { teamId, at: serverTimestamp() } : deleteField(); // no team = take the pick back
  await setDoc(doc(db, `events/${eventId}/predictions/${playerId}`), {
    playerId, uid, last: what, updatedAt: serverTimestamp(),
    ...(what === 'champion' ? { champion: pick } : { picks: { [what]: pick } }),
  }, { merge: true });
}

export async function checkIn({ uid, eventId, player }) {
  await setDoc(doc(db, `events/${eventId}/checkins/${player.id}`), {
    playerId: player.id, teamId: player.teamId ?? '', uid, at: serverTimestamp(),
  });
  invalidate(`event:${eventId}`);
}
export async function checkOut({ eventId, checkin }) {
  if (!checkin) return;
  await deleteDoc(doc(db, `events/${eventId}/checkins/${checkin.id}`));
  invalidate(`event:${eventId}`);
}

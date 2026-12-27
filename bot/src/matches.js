// Match threads: a Discord thread for every I<3JVO match (MATCH_THREADS=1, needs STORE=firebase).
//
// - When a match opens for votes on the site (rules/flow.js: the event has started, both teams'
//   earlier matches are done), the bot starts a thread for it in the match channel, posts the match
//   card (teams, squads with 👑 captains, the votes so far) and pings both squads.
// - Players vote in the thread: "Report score" opens a form (set scores + screenshots). The bot
//   checks it's a player on one of the two teams (their site profile's Discord ID), then saves the
//   vote to the site exactly like the site would (events/{e}/submissions, `via: 'discord'`),
//   publishing the score in the same save when it matches the other team's vote. Captains can
//   press "Confirm their score". Screenshots are copied to Firebase Storage and posted in the thread.
// - Votes made on the site show on the card too: the bot watches the site live (site-watch.js).
// - No score yet? Every MATCH_REMIND_MINUTES the bot pings the team(s) that still have to vote
//   (both teams if the scores don't match), up to MATCH_REMIND_MAX times, then pings admins once.
// - Once the score is in, the card shows the final score; the thread is locked and archived
//   MATCH_CLOSE_MINUTES later.
//
// Threads are remembered in matchThreads/{eventId}__{fixtureId} (public: the match page links to
// the thread), so a restart picks up where it left off.
//
// io (discord-io.js matchIo):
//   io.createThread(name) -> threadId        io.post(message, threadId, files?) -> messageId
//   io.edit(messageId, message, threadId)     io.close(threadId)        io.download(url) -> Buffer
//   io.guildId, io.channelId
// site: SiteWatch (bundles(), teams, players, events). rest: the bot's FirestoreRest.
import {
  threadDocId, formatOf, isApprovedTeam, readScore, profileOf, squadOf, isCaptain, openMatches,
  reminderDue, voteDoc, agreedResult, toConfirm, tallyVotes, matchState, missedAgreement, orientSets, concededResult,
  unknownNames, askRows, unplacedPlayers, answerRow, NOT_A_PLAYER, needsScreenshot, screenshotLike, statsNudgeDue, statsStillMissing, statsNudgeText,
  confirmLines, fixLine, parseStatLine, lineNumbers, canEditLine,
} from './logic/matches.js';
import { shotToRead, shotsFor, mergeReadings, READER_V, placeLines, knownPrints, learnPrints } from './logic/reading.js';
import * as views from './match-views.js';
import { forfeitSets } from './site-rules/results.js';
import { REASONS, firstAnswer } from './logic/staff-calls.js';
import { myMatch, currentEvents } from './logic/my-match.js';

// A reading players can confirm: stats not submitted yet, and at least one line down as a player.
const hasReading = (result) => result?.statsStatus === 'pending' && (result.statsDraft?.rows ?? []).some((r) => r.playerId && !r.notPlayer);

const systemClock = { now: () => Date.now(), setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: (t) => clearInterval(t) };
const TICK = 30 * 1000;
const IMAGE = /^image\/(png|jpeg|webp|gif)$/;
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

export class MatchThreads {
  // reader: a ShotReader (stats-read.js), or null to leave reading screenshots to admin browsers.
  constructor({ io, site, rest, config, log = console, clock = systemClock, reader = null, store = null }) {
    Object.assign(this, { io, site, rest, config, log, clock, reader, store });
    this.tried = new Map(); // screenshot path -> when the bot last read it
    this.reading = null; // the screenshot being read now (one at a time), as a promise
    this.namePrints = {}; // { playerId: [name picture as text] } (pickupMeta/namePrints)
    this.fresh = new Map(); // docId -> a statsDraft the bot just saved, until the site copy has it
    this.threads = new Map(); // docId -> matchThreads doc
    this.cards = new Map(); // docId -> JSON of the card as last posted (not saved)
    this.asks = new Map(); // docId -> JSON of the "who's who" message as last posted
    this.shots = new Map(); // screenshot path -> { name, data } (attached to "who's who")
    this.checks = new Map(); // docId -> JSON of the "check your stats" message as last posted
    this.chain = Promise.resolve();
  }

  run(fn) {
    const result = this.chain.then(fn);
    this.chain = result.catch((err) => this.log.error('[matches]', err));
    return result;
  }

  async idle() {
    let seen;
    do {
      seen = this.chain;
      await seen;
      if (this.reading) await this.reading;
    } while (seen !== this.chain || this.reading);
  }

  async start() {
    for (const { id, data } of await this.rest.list('matchThreads')) this.threads.set(id, data);
    if (this.reader) {
      // Name pictures players confirmed before, on top of the ones learned from past matches.
      const stored = await Promise.resolve(this.rest.get?.('pickupMeta/namePrints')).catch(() => null);
      this.namePrints = { ...(this.reader.seedPrints ?? {}), ...(stored?.players ?? {}) };
    }
    this.timer = this.clock.setInterval(() => this.sync(), TICK);
    this.timer?.unref?.();
    this.log.info?.(`[matches] match threads in <#${this.io.channelId}> (${[...this.threads.values()].filter((t) => t.status !== 'closed').length} open)`);
    return this.sync();
  }

  stop() {
    if (this.timer) this.clock.clearInterval(this.timer);
  }

  // Look at everything again (the site changed, or the clock ticked).
  sync() {
    return this.run(() => this.syncNow()).catch(() => {});
  }

  // ---------- what a match looks like right now ----------
  view(id) {
    const t = this.threads.get(id);
    const eventId = t?.eventId ?? id.split('__')[0];
    const fixtureId = t?.fixtureId ?? id.split('__').slice(1).join('__');
    const b = this.site.bundles().find((x) => x.event.id === eventId);
    const f = b?.fixtures.find((x) => x.id === fixtureId);
    if (!b || !f) return null;
    const players = [...this.site.players.values()];
    const home = this.site.teams.get(f.homeTeamId) ?? null;
    const away = this.site.teams.get(f.awayTeamId) ?? null;
    const subs = (b.submissions ?? []).filter((s) => s.fixtureId === f.id);
    const playersById = {};
    for (const p of players) {
      const team = p.teamId === f.homeTeamId ? home : p.teamId === f.awayTeamId ? away : null;
      playersById[p.id] = { ...p, captain: isCaptain(team, p) };
    }
    const site = this.config.siteUrl;
    let result = b.results[f.id] ?? null;
    const fresh = this.fresh.get(id);
    if (fresh && result) {
      if ((result.statsDraft?.readAt ?? 0) >= fresh.readAt) this.fresh.delete(id); // the site has it now
      else result = { ...result, statsDraft: fresh };
    }
    return {
      id, b, f, home, away, subs, playersById,
      homeSquad: squadOf(f.homeTeamId, home, players),
      awaySquad: squadOf(f.awayTeamId, away, players),
      votes: tallyVotes(subs, f),
      result,
      format: formatOf(b, f),
      url: site ? `${site}/match/${encodeURIComponent(b.event.id)}/${encodeURIComponent(f.id)}` : '',
    };
  }

  async save(id, changes) {
    const t = { ...(this.threads.get(id) ?? {}), ...changes, updatedAt: this.clock.now() };
    this.threads.set(id, t);
    await this.rest.commit([{ path: `matchThreads/${id}`, data: t }]).catch((err) => this.log.warn('[matches] could not save a thread:', err.message));
    return t;
  }

  async syncNow() {
    if (!this.site.ready()) return; // still loading: don't take "not there yet" for "gone"
    const now = this.clock.now();
    await this.retireOldChannel(now);
    // 1. New threads for matches that just opened (not for events with threads switched off on
    //    the site: event.matchThreads === false).
    for (const b of this.site.bundles()) {
      if (b.event.matchThreads === false) continue;
      for (const f of openMatches(b, now)) {
        const id = threadDocId(b.event.id, f.id);
        const t = this.threads.get(id);
        if (t && t.status !== 'closed') continue;
        await this.open(id).catch((err) => this.log.error(`[matches] couldn't start the thread for ${id}:`, err.message));
      }
    }
    // 2. Keep the others up to date. (A closed thread only reopens to ask who's who.)
    for (const [id, t] of [...this.threads]) {
      try {
        if (t.status === 'closed') {
          const m = this.view(id);
          if (m?.result) await this.findShots(id, m, now);
          if (m?.result) this.readStats(id, m, now);
          if (m?.result) this.reopenShort(id, m, now);
          if (m?.result && unknownNames(m.result).length && t.askShot !== m.result.statsDraft?.shot) await this.askNames(id, m, now);
          if (m?.result && hasReading(m.result) && this.threads.get(id).checkShot !== m.result.statsDraft?.shot) await this.postCheck(id, m, now);
          continue;
        }
        await this.update(id, t, now);
      } catch (err) {
        this.log.warn(`[matches] ${id}:`, err.message);
      }
    }
  }

  // The old #match-threads channel (owner asked, 2026-11-21): deleted once, after 4am Sydney on
  // 22 Nov 2026, when no match thread in it is still open. Its matches stay on the site.
  async retireOldChannel(now) {
    const old = this.io.oldChannelId;
    if (!old || this.retired || now < Date.UTC(2026, 10, 21, 17, 0)) return;
    const busy = [...this.threads.values()].some((t) => t.channelId === old && t.status !== 'closed');
    if (busy) return;
    this.retired = true;
    try {
      if (await this.io.deleteOldChannel()) this.log.info?.('[matches] deleted the old #match-threads channel (the #matches forum has taken over)');
    } catch (err) {
      this.log.warn('[matches] could not delete the old #match-threads channel:', err.message);
    }
  }

  async open(id) {
    const m = this.view(id);
    if (!m) return;
    const card = views.matchCard(m, this.config, { ping: true });
    const made = await this.io.createThread(views.threadName(m), card, 'live');
    const threadId = typeof made === 'string' ? made : made.threadId;
    const messageId = typeof made === 'string' ? await this.io.post(card, threadId) : made.messageId;
    // Remembered as the plain card, so the next look doesn't edit it just to drop the pings.
    this.cards.set(id, JSON.stringify(views.matchCard(m, this.config)));
    const now = this.clock.now();
    await this.save(id, {
      eventId: m.b.event.id, fixtureId: m.f.id, guildId: this.io.guildId, channelId: this.io.channelId, threadId, messageId,
      url: `https://discord.com/channels/${this.io.guildId}/${threadId}`,
      status: 'open', prompts: 0, lastPromptAt: now, adminPingedAt: null, doneAt: null, closedAt: null, createdAt: now,
    });
    this.log.info?.(`[matches] thread started: ${m.home?.name} vs ${m.away?.name} (${m.b.event.title})`);
  }

  async update(id, t, now) {
    const event = this.site.events.get(t.eventId);
    const m = this.view(id);
    if (!m) {
      // The match was taken off the schedule, or its event is finished, cancelled, unpublished or
      // deleted -> close up. (An event that's still upcoming but outside the watch window: leave it.)
      const watched = this.site.bundles().some((x) => x.event.id === t.eventId);
      if (!watched && event?.status === 'upcoming' && event.published) return;
      if (t.status === 'open') await this.finish(id, t, null, now);
      else if (t.status === 'done' && now - (t.doneAt ?? 0) >= this.config.matchCloseMinutes * 60000) await this.close(id, t, now);
      return;
    }
    await this.drawCard(id, t, m);
    await this.tagPost(id, m);
    if (m.result) {
      if (t.status === 'open') t = await this.finish(id, t, m, now);
      await this.findShots(id, m, now);
      this.readStats(id, m, now);
      this.reopenShort(id, m, now);
      await this.askNames(id, m, now);
      await this.postCheck(id, m, now);
      await this.nudgeStats(id, m, now);
      t = this.threads.get(id);
      // Stays open while players can still sort out who's who or confirm their stats, or still owe
      // a (readable) screenshot (up to 3 hours).
      if (now - (t.doneAt ?? 0) >= this.config.matchCloseMinutes * 60000 && !unknownNames(m.result).length && !hasReading(m.result)
        && !statsStillMissing({ result: m.result, subs: m.subs, thread: t, now })) await this.close(id, t, now);
      return;
    }
    if (t.status === 'done') t = await this.save(id, { status: 'open', doneAt: null }); // the score was removed
    // Both teams sent the same score but the result wasn't saved (two votes seconds apart): save it.
    const missed = missedAgreement({ b: m.b, fixture: m.f, subs: m.subs });
    if (missed) {
      await this.saveAgreed(m, missed, now);
      return;
    }
    // Reminders while the match is open and still has no score.
    if (matchState(m.b, m.f, now).state !== 'open') return;
    const due = reminderDue({ thread: t, votes: m.votes, home: m.homeSquad, away: m.awaySquad, now, everyMinutes: this.config.matchRemindMinutes, max: this.config.matchRemindMax });
    if (!due) return;
    if (due.admins) {
      if (this.config.adminRoleIds.length) await this.io.post(views.adminPing(m, this.config), t.threadId);
      await this.save(id, { adminPingedAt: now });
      return;
    }
    await this.io.post(views.reminder(m, due, this.config), t.threadId);
    await this.save(id, { prompts: due.n, lastPromptAt: now });
  }

  // Forum posts: the status tag follows the match (Live, Score in, Needs stats, Done).
  async tagPost(id, m) {
    const t = this.threads.get(id);
    if (!t || !this.io.setTag || t.status === 'closed') return;
    const r = m?.result;
    const key = !r ? 'live' : r.forfeit || r.statsStatus === 'reviewed' ? 'done' : r.statsStatus === 'pending' ? 'stats' : 'scored';
    if (t.tag === key) return;
    await this.io.setTag(t.threadId, key).catch((err) => this.log.warn('[matches] tag:', err.message));
    await this.save(id, { tag: key });
  }

  async drawCard(id, t, m, extra = {}) {
    const card = views.matchCard({ ...m, ...extra }, this.config);
    const json = JSON.stringify(card);
    if (this.cards.get(id) === json) return;
    await this.io.edit(t.messageId, card, t.threadId);
    this.cards.set(id, json);
  }

  // m: the match with its score, or null when it was taken off the schedule.
  async finish(id, t, m, now) {
    await this.io.post(views.finalNote(m ?? { result: null }), t.threadId).catch(() => {});
    return this.save(id, { status: 'done', doneAt: now });
  }

  // ---------- Screenshots posted in the thread ----------
  // A match with a score but no end-of-match screenshot: look for pictures players posted in its
  // thread (newest first, up to 3), copy them to the site (result.threadShots) so staff and the
  // automatic stats reader can use them, and say so in the thread. Looks again every 5 minutes
  // until one turns up. Needs the bot's Message Content switch (otherwise Discord hides pictures).
  async findShots(id, m, now) {
    const t = this.threads.get(id);
    if (!needsScreenshot(m.result, m.subs)) return;
    if (t.shotScanAt && now - t.shotScanAt < 5 * 60 * 1000) return;
    let images = [];
    try {
      // Only pictures that look like a game screenshot: GIFs and memes posted in between are skipped.
      images = screenshotLike(await this.io.threadImages(t.threadId)).slice(0, 3);
    } catch (err) {
      this.log.warn('[matches] could not look for screenshots in a thread:', err.message);
    }
    if (!images.length) {
      await this.save(id, { shotScanAt: now });
      return;
    }
    const players = [...this.site.players.values()];
    const paths = [];
    const posted = [];
    for (const [k, img] of images.entries()) {
      try {
        const data = await this.io.download(img.url);
        // Filed under whoever posted it (or a player in the match, if they have no profile).
        const owner = profileOf(img.authorId, players)?.id ?? m.homeSquad[0]?.id ?? m.awaySquad[0]?.id;
        if (!owner) break;
        const ext = EXT[img.contentType];
        const path = `players/${owner}/shot/${now.toString(36)}t${k}${Math.random().toString(36).slice(2, 6)}.${ext}`;
        await this.rest.upload(this.config.firebase.storageBucket, path, data, img.contentType);
        paths.push(path);
        posted.push(img);
      } catch (err) {
        this.log.warn('[matches] could not copy a thread screenshot:', err.message);
      }
    }
    if (!paths.length) {
      await this.save(id, { shotScanAt: now });
      return;
    }
    await this.rest.token();
    const botUid = this.rest.uid;
    const path = `events/${m.b.event.id}/results/${m.f.id}`;
    try {
      await this.rest.commit([
        { path, data: { threadShots: paths, updatedBy: botUid }, mask: ['threadShots', 'updatedBy'], serverTime: ['updatedAt'] },
        { path: `auditLog/${now.toString(36)}${Math.random().toString(36).slice(2, 12)}`, data: { by: botUid, action: 'update', path, before: null, after: { threadShots: paths } }, serverTime: ['at'] },
      ]);
    } catch (err) {
      this.log.warn('[matches] could not add thread screenshots to the site:', err.message);
      await this.save(id, { shotScanAt: now });
      return;
    }
    await this.save(id, { shotScanAt: now, threadShotsAt: now });
    const who = [...new Set(posted.map((p) => p.authorId))].map((a) => `<@${a}>`).join(', ');
    await this.io.post({ content: `📸 Found ${paths.length === 1 ? 'a screenshot' : `${paths.length} screenshots`} from ${who} here and added ${paths.length === 1 ? 'it' : 'them'} to the site. ${this.reader ? 'Reading the stats now…' : `Staff will read the stats from ${paths.length === 1 ? 'it' : 'them'}.`}`, allowedMentions: { parse: [] } }, t.threadId).catch(() => {});
    this.log.info?.(`[matches] copied ${paths.length} thread screenshot(s) for ${id}`);
  }

  // No screenshot, or one the bot couldn't read: tell both teams off and how to fix it.
  async nudgeStats(id, m, now) {
    const t = this.threads.get(id);
    if (!t || t.status === 'closed') return;
    const due = statsNudgeDue({ result: m.result, subs: m.subs, thread: t, now });
    if (!due) return;
    const ids = [...new Set([...m.homeSquad, ...m.awaySquad].map((p) => String(p.discordId ?? '')).filter((x) => /^\d{15,22}$/.test(x)))];
    const link = this.config.siteUrl ? `${this.config.siteUrl}/match/${encodeURIComponent(m.b.event.id)}/${encodeURIComponent(m.f.id)}` : '';
    await this.io.post({ content: statsNudgeText(due, { ids, link }), allowedMentions: { users: ids.slice(0, 100) } }, t.threadId).catch((err) => this.log.warn('[matches] stats nudge:', err.message));
    await this.save(id, { nudges: due.n, nudgedAt: now, ...(due.kind === 'unread' ? { unreadNudged: due.shot } : {}) });
    this.log.info?.(`[matches] ${due.kind} nudge for ${id}`);
  }

  // ---------- Published with players missing (added 2026-11-21) ----------
  // Staff sometimes publish a match with stat lines missing (players the reading couldn't name, or
  // no stats at all) to keep an event moving. Once per match, the bot re-reads its screenshots
  // (all of them, combined) and, if that finds more lines, sends it back to "Stats to check" with
  // the fuller reading: lines already published are matched by their identical numbers, so only the
  // missing players are asked in who's who. firestore.rules allows exactly this (reopenShortStats).
  reopenShort(id, m, now) {
    if (!this.reader || this.reading) return;
    const r = m.result;
    if (!r || r.forfeit || r.statsStatus !== 'reviewed') return;
    const need = 2 * (Number(m.b.event?.teamSize) || 4);
    const have = Object.keys(r.playerStats ?? {}).length;
    if (have >= need) return;
    const done = this.store?.getMeta?.('statsReopened') ?? this.reopened ?? [];
    this.reopened = done;
    if (done.includes(id)) return;
    const shots = shotsFor(r, m.subs).slice(0, 3);
    if (!shots.length) return;
    const maxRows = Number(m.b.event?.teamSize) || 4;
    const job = (async () => {
      const outs = [];
      for (const p of shots) {
        const files = await this.shotFiles(p);
        outs.push(files.length ? await this.reader.read(files[0].data, { maxRows }) : { error: 'couldn’t download' });
      }
      return mergeReadings(outs);
    })().catch((err) => ({ error: err.message }));
    this.reading = job.then((out) => this.run(() => this.saveReopen(id, shots[0], out, have)))
      .catch((err) => this.log.warn('[matches] reopen:', err.message))
      .finally(() => { this.reading = null; });
  }

  async saveReopen(id, shot, out, have) {
    const mark = async () => {
      const list = [...new Set([...(this.reopened ?? []), id])];
      this.reopened = list;
      await this.store?.setMeta?.('statsReopened', list).catch(() => {});
    };
    const m = this.view(id);
    if (!m?.result || m.result.statsStatus !== 'reviewed') return;
    if (out.error || !out.lines || out.lines.length <= have) { await mark(); return; }
    await this.rest.token();
    const botUid = this.rest.uid;
    const now = this.clock.now();
    const extra = (teamId) => [...(m.b.rosters?.[teamId]?.playerIds ?? []), ...(m.b.checkins ?? []).filter((c) => c.teamId === teamId).map((c) => c.playerId)].map((pid) => m.playersById[pid]).filter(Boolean);
    const squad = (list, teamId) => [...list, ...extra(teamId).filter((p) => !list.some((q) => q.id === p.id))];
    const rows = placeLines(out.lines, {
      homeTeamId: m.f.homeTeamId, awayTeamId: m.f.awayTeamId,
      homeSquad: squad(m.homeSquad, m.f.homeTeamId), awaySquad: squad(m.awaySquad, m.f.awayTeamId),
      prints: knownPrints(this.namePrints),
    });
    // Lines already published: the same numbers -> the same player.
    const keys = ['pts', 'spk', 'blk', 'rec', 'set', 'ast', 'ace', 'dig'];
    const published = Object.entries(m.result.playerStats ?? {});
    const used = new Set();
    for (const row of rows) {
      const hit = published.find(([pid, line]) => !used.has(pid) && keys.every((k) => Number(line[k] ?? 0) === Number(row.stats?.[k]?.value ?? -1)));
      if (hit) { row.playerId = hit[0]; row.matchedBy = 'published'; used.add(hit[0]); }
      else if (row.playerId && used.has(row.playerId)) { row.playerId = null; row.matchedBy = null; }
      if (row.playerId) used.add(row.playerId);
    }
    const statsDraft = { shot, readAt: now, by: botUid, reader: 'bot', v: READER_V, rows, reopened: true };
    const path = `events/${m.b.event.id}/results/${m.f.id}`;
    const data = { statsStatus: 'pending', statsDraft, updatedBy: botUid, ...(m.result.noStats ? { noStats: false } : {}) };
    try {
      await this.rest.commit([
        { path, data, mask: Object.keys(data), serverTime: ['updatedAt'] },
        { path: `auditLog/${now.toString(36)}${Math.random().toString(36).slice(2, 12)}`, data: { by: botUid, action: 'update', path, before: { statsStatus: 'reviewed' }, after: { statsStatus: 'pending', reopened: true, lines: rows.length } }, serverTime: ['at'] },
      ]);
      this.log.info?.(`[matches] reopened ${id}: ${have} published lines -> ${rows.length} read, ${rows.filter((r) => r.playerId).length} placed`);
    } catch (err) {
      this.log.warn('[matches] could not reopen stats:', err.message);
    }
    await mark();
  }

  // ---------- Reading the screenshot (stats-read.js) ----------
  // A match with its score in and a screenshot nobody has read: the bot reads it and saves the
  // reading as result.statsDraft, then asks who's who / "check your stats" as for any reading.
  // The reading itself runs outside the queue (it takes a few seconds), so buttons aren't kept waiting.
  readStats(id, m, now) {
    if (!this.reader || this.reading) return;
    const shot = shotToRead(m.result, m.subs, { tried: this.tried, now, minLines: 2 * (Number(m.b.event?.teamSize) || 4) });
    if (!shot) return;
    this.tried.set(shot, now);
    const job = (async () => {
      // Only as many lines per side as there are players per team in this event.
      const maxRows = Number(m.b.event?.teamSize) || 4;
      const readOne = async (path) => {
        const files = await this.shotFiles(path);
        if (!files.length) return { error: 'couldn’t download the screenshot' };
        return this.reader.read(files[0].data, { maxRows });
      };
      const first = await readOne(shot);
      const full = !first.error && [0, 1].every((side) => first.lines.filter((l) => l.side === side).length >= maxRows);
      if (full) return first;
      // Short or unreadable: also read the match's other screenshots (up to 3 in all) and combine
      // them, e.g. a pop-up screenshotted in two halves.
      const others = shotsFor(m.result, m.subs).filter((p) => p !== shot).slice(0, 2);
      if (!others.length) return first;
      const outs = [first];
      for (const p of others) outs.push(await readOne(p).catch((err) => ({ error: err.message })));
      return mergeReadings(outs);
    })().catch((err) => ({ error: `couldn’t read it (${err.message})` }));
    this.reading = job.then((out) => this.run(() => this.saveReading(id, shot, out)))
      .catch((err) => this.log.warn('[matches] stats reading:', err.message))
      .finally(() => { this.reading = null; });
  }

  async saveReading(id, shot, out) {
    const m = this.view(id);
    if (!m?.result || m.result.statsStatus !== 'pending') return; // staff finished it meanwhile
    // Read meanwhile (a browser) -> keep that. An older bot reading of the same picture (an earlier
    // READER_V) is replaced: that's the point of reading it again.
    const old = m.result.statsDraft;
    if (old?.shot === shot && old.rows && !(old.reader === 'bot' && (old.v ?? 1) < READER_V)) return;
    await this.rest.token();
    const botUid = this.rest.uid;
    const now = this.clock.now();
    const extra = (teamId) => (m.b.rosters?.[teamId]?.playerIds ?? []).map((pid) => m.playersById[pid]).filter(Boolean);
    const squad = (list, teamId) => [...list, ...extra(teamId).filter((p) => !list.some((q) => q.id === p.id))];
    // Never more lines per side than players per team (a reading made before this rule, or a stray mark).
    const perSide = Number(m.b.event?.teamSize) || 4;
    if (!out.error && out.lines) out = { ...out, lines: out.lines.filter((l) => (l.row ?? 0) < perSide) };
    const statsDraft = out.error
      ? { shot, readAt: now, by: botUid, reader: 'bot', v: READER_V, error: out.error }
      : {
        shot, readAt: now, by: botUid, reader: 'bot', v: READER_V,
        rows: placeLines(out.lines, {
          homeTeamId: m.f.homeTeamId, awayTeamId: m.f.awayTeamId,
          homeSquad: squad(m.homeSquad, m.f.homeTeamId), awaySquad: squad(m.awaySquad, m.f.awayTeamId),
          prints: knownPrints(this.namePrints),
        }),
      };
    const path = `events/${m.b.event.id}/results/${m.f.id}`;
    try {
      await this.rest.commit([
        { path, data: { statsDraft, updatedBy: botUid }, mask: ['statsDraft', 'updatedBy'], serverTime: ['updatedAt'] },
        { path: `auditLog/${now.toString(36)}${Math.random().toString(36).slice(2, 12)}`, data: { by: botUid, action: 'update', path, before: { statsDraft: m.result.statsDraft ?? null }, after: { statsDraft } }, serverTime: ['at'] },
      ]);
    } catch (err) {
      this.log.warn('[matches] could not save a stats reading:', err.message);
      return;
    }
    const rows = statsDraft.rows ?? [];
    this.log.info?.(`[matches] read ${id}: ${out.error ?? `${rows.length} lines, ${rows.filter((r) => r.playerId).length} placed, ${rows.flatMap((r) => Object.values(r.stats ?? {})).filter((c) => c && !c.sure).length} unsure numbers`}`);
    if (out.error) return;
    // Ask straight away: until the site copy of the result catches up, view() uses this reading.
    this.fresh.set(id, statsDraft);
    await this.askNames(id, this.view(id), now);
    await this.postCheck(id, this.view(id), now);
  }

  // Remembers the name pictures of lines people have said are right (see learnPrints).
  async learnNames(rows) {
    if (!this.reader) return;
    const next = learnPrints(this.namePrints, rows);
    if (!next) return;
    this.namePrints = next;
    await this.rest.commit([{ path: 'pickupMeta/namePrints', data: { players: next }, serverTime: ['updatedAt'] }])
      .catch((err) => this.log.warn('[matches] could not save name pictures:', err.message));
  }

  // ---------- 📊 Check your stats: players confirm or fix their own line ----------
  // Posted once per screenshot reading (pinging everyone on the reading), then kept up to date.
  // Staff submit the confirmed stats from the site's stats list.
  async postCheck(id, m, now) {
    let t = this.threads.get(id);
    if (!hasReading(m.result)) {
      if (!t.checkMsgId || m.result.statsStatus === 'pending') return;
      // Submitted by staff (or the reading went): show the final state, without buttons.
      const json = 'done';
      if (this.checks.get(id) === json) return;
      await this.io.edit(t.checkMsgId, { content: '📊 **Stats are in.** They’re on the match page. Thanks!', embeds: [], components: [], allowedMentions: { parse: [] } }, t.threadId).catch(() => {});
      this.checks.set(id, json);
      return;
    }
    const rows = m.result.statsDraft.rows;
    const shot = m.result.statsDraft.shot ?? '';
    if (!t.checkMsgId || t.checkShot !== shot) {
      if (t.status === 'closed') {
        await this.io.reopen(t.threadId);
        t = await this.save(id, { status: 'done', doneAt: now, closedAt: null });
      }
      const placed = new Set(rows.filter((r) => r.playerId && !r.notPlayer && !r.confirmedBy).map((r) => r.playerId));
      const pings = [...m.homeSquad, ...m.awaySquad].filter((p) => placed.has(p.id) && /^\d{15,22}$/.test(String(p.discordId ?? ''))).map((p) => String(p.discordId));
      const checkMsgId = await this.io.post(views.statsCheck(m, rows, pings), t.threadId);
      this.checks.set(id, JSON.stringify(views.statsCheck(m, rows)));
      await this.save(id, { checkMsgId, checkShot: shot });
      return;
    }
    const message = views.statsCheck(m, rows);
    const json = JSON.stringify(message);
    if (this.checks.get(id) === json) return;
    try {
      await this.io.edit(t.checkMsgId, message, t.threadId);
      this.checks.set(id, json);
    } catch (err) {
      this.log.warn('[matches] could not update the stats check:', err.message);
    }
  }

  // Saves new reading rows (statsDraft) on the result, with an audit entry.
  async saveDraft(m, rows) {
    await this.rest.token();
    const botUid = this.rest.uid;
    const now = this.clock.now();
    const path = `events/${m.b.event.id}/results/${m.f.id}`;
    const statsDraft = { ...m.result.statsDraft, rows };
    await this.rest.commit([
      { path, data: { statsDraft, updatedBy: botUid }, mask: ['statsDraft', 'updatedBy'], serverTime: ['updatedAt'] },
      { path: `auditLog/${now.toString(36)}${Math.random().toString(36).slice(2, 12)}`, data: { by: botUid, action: 'update', path, before: { statsDraft: m.result.statsDraft }, after: { statsDraft } }, serverTime: ['at'] },
    ]);
    if (this.fresh.has(m.id)) this.fresh.set(m.id, statsDraft);
    await this.learnNames(rows);
  }

  // Who's pressing, for the stats check. -> { m, editor, players } or { error }
  editorFor(id, user) {
    const m = this.view(id);
    if (!m?.result || !hasReading(m.result)) return { error: 'This match’s stats aren’t waiting to be checked.' };
    const players = [...this.site.players.values()];
    const editor = profileOf(user.id, players);
    if (!user.isStaff && (!editor || ![m.f.homeTeamId, m.f.awayTeamId].includes(editor.teamId))) {
      return { error: editor ? 'Only players from the two teams in this match (or staff) can check these stats.' : 'Your Discord isn’t linked to an I<3JVO profile yet, so the bot can’t tell who you are.' };
    }
    return { m, editor, players };
  }

  // ✅ My line is right / 👑 Confirm my team.
  async confirmStats(id, user, whole) {
    const c = this.editorFor(id, user);
    if (c.error) return { ephemeral: c.error };
    const out = confirmLines({ result: c.m.result, editor: c.editor, isStaff: Boolean(user.isStaff) && whole, whole, teams: this.site.teams, players: c.players, teamIds: [c.m.f.homeTeamId, c.m.f.awayTeamId] });
    if (out.error) return { ephemeral: out.error };
    try {
      await this.saveDraft(c.m, out.rows);
    } catch (err) {
      this.log.warn('[matches] stats confirm refused:', err.message);
      return { ephemeral: 'That couldn’t be saved: staff may have just submitted the stats.' };
    }
    return { ephemeral: whole ? `✅ Confirmed ${out.count} line${out.count === 1 ? '' : 's'} for your team. Staff will submit them.` : '✅ Thanks! Your line is confirmed. Staff will submit it.' };
  }

  // ✏️ Fix a line: the form (whose line: yourself, or captains anyone in their club; staff anyone).
  fixForm(id, user) {
    const c = this.editorFor(id, user);
    if (c.error) return { ephemeral: c.error };
    const rows = c.m.result.statsDraft.rows.filter((r) => r.playerId && !r.notPlayer);
    const current = new Map(rows.map((r) => [r.playerId, lineNumbers(r)]));
    const choices = [...c.m.homeSquad, ...c.m.awaySquad]
      .filter((p) => current.has(p.id) && canEditLine({ playerId: p.id, editor: c.editor, isStaff: Boolean(user.isStaff), teams: this.site.teams, players: c.players }));
    if (!choices.length) return { ephemeral: 'Your line isn’t on the reading (or isn’t matched to you yet). Check “Who’s who” above, or ask your captain.' };
    return { modal: views.fixModal(c.m, choices, current) };
  }

  // The fix form came back: values { who: playerId, nums: '12 5 1 ...' }.
  async fixStats(id, user, values) {
    const c = this.editorFor(id, user);
    if (c.error) return { ephemeral: c.error };
    const parsed = parseStatLine(values.nums);
    if (parsed.error) return { ephemeral: `${parsed.error}\nPress **✏️ Fix a line** to try again.` };
    const out = fixLine({ result: c.m.result, playerId: values.who, stats: parsed.stats, editor: c.editor, isStaff: Boolean(user.isStaff), teams: this.site.teams, players: c.players });
    if (out.error) return { ephemeral: out.error };
    try {
      await this.saveDraft(c.m, out.rows);
    } catch (err) {
      this.log.warn('[matches] stats fix refused:', err.message);
      return { ephemeral: 'That couldn’t be saved: staff may have just submitted the stats.' };
    }
    const p = c.players.find((x) => x.id === values.who);
    const t = this.threads.get(id);
    if (t?.threadId) await this.io.post({ content: `✏️ <@${user.id}> fixed **${views.safeName(p?.displayName ?? values.who)}**’s line. Staff will see it was changed.`, allowedMentions: { parse: [] } }, t.threadId).catch(() => {});
    return { ephemeral: '✏️ Saved. Staff will see the line was fixed by hand.' };
  }

  // ---------- Who's who: in-game names the site's stats reading couldn't match ----------
  // Asks once per screenshot (pinging the players the reading didn't place), then keeps that
  // message up to date as names are answered. Answered names keep their drop-down (showing the
  // answer) until staff check the stats, so a mistake can be changed.
  async askNames(id, m, now) {
    let t = this.threads.get(id);
    const unknown = unknownNames(m.result);
    const rows = askRows(m.result);
    const shot = m.result.statsDraft?.shot ?? '';
    // The screenshot goes with the question while there are names on it.
    const files = rows.length ? await this.shotFiles(shot) : [];
    const image = files[0]?.name ?? null;
    // The menus offer everyone on both squads (captains marked); anyone already down for a line
    // says which, and picking them moves them.
    const has = new Map((m.result.statsDraft?.rows ?? []).filter((r) => r.playerId).map((r) => [r.playerId, String(r.name ?? '')]));
    const choices = [...m.homeSquad.map((p) => ({ ...p, teamName: m.home?.name })), ...m.awaySquad.map((p) => ({ ...p, teamName: m.away?.name }))]
      .map((p) => ({ ...p, has: has.get(p.id) ?? null }));
    if (!t.askMsgId || t.askShot !== shot) {
      if (!unknown.length) return;
      if (t.status === 'closed') {
        await this.io.reopen(t.threadId);
        t = await this.save(id, { status: 'done', doneAt: now, closedAt: null });
      }
      const pings = unplacedPlayers(m.result, m.homeSquad, m.awaySquad).map((p) => String(p.discordId));
      const askMsgId = await this.io.post(views.whoIsWho(m, rows, pings, { image, choices }), t.threadId, files);
      this.asks.set(id, JSON.stringify(views.whoIsWho(m, rows, [], { image, choices })));
      await this.save(id, { askMsgId, askShot: shot });
      return;
    }
    // Already asked: keep it up to date. After a restart this edits every question once, so older
    // ones get the latest look too.
    const message = views.whoIsWho(m, rows, [], { image, choices });
    const json = JSON.stringify(message);
    if (this.asks.get(id) === json) return;
    try {
      await this.io.edit(t.askMsgId, message, t.threadId, files);
      this.asks.set(id, json);
    } catch (err) {
      this.log.warn('[matches] could not update who’s who:', err.message);
    }
  }

  // The match screenshot from the site, as a file to attach ([] if it can't be fetched). Kept in
  // memory per screenshot, so editing the question doesn't download it again.
  async shotFiles(path) {
    if (!path) return [];
    if (!this.shots.has(path)) {
      const bucket = this.config.firebase?.storageBucket;
      const host = this.config.firebase?.emulator?.storage ?? 'https://firebasestorage.googleapis.com';
      try {
        const data = await this.io.download(`${host}/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media`);
        const ext = (/\.(png|jpe?g|webp|gif)$/i.exec(path)?.[1] ?? 'png').toLowerCase();
        this.shots.set(path, { name: `match-screenshot.${ext}`, data });
      } catch (err) {
        this.log.warn('[matches] could not fetch the match screenshot:', err.message);
        return [];
      }
      if (this.shots.size > 50) this.shots.delete(this.shots.keys().next().value);
    }
    return [this.shots.get(path)];
  }

  // "Who is <name>?": row i of the reading is `playerId` (or NOT_A_PLAYER). Anyone on either team
  // can answer, for themselves or a team-mate; staff for anyone. Staff check it before it counts.
  // playerId null = "that's me" (the old buttons on questions sent before the menus).
  async answerName(id, i, playerId, user) {
    const m = this.view(id);
    if (!m?.result) return { ephemeral: 'This match’s stats aren’t waiting on anyone.' };
    const players = [...this.site.players.values()];
    const profile = profileOf(user.id, players);
    const pick = playerId ?? profile?.id ?? null;
    if (!pick) return { ephemeral: 'Your Discord isn’t linked to an I<3JVO profile yet, so the bot can’t tell who you are.' };
    const claim = answerRow({ result: m.result, i, playerId: pick, answerer: profile, isStaff: Boolean(user.isStaff), teamIds: [m.f.homeTeamId, m.f.awayTeamId], players });
    if (claim.error) return { ephemeral: claim.error };
    await this.rest.token();
    const botUid = this.rest.uid;
    const now = this.clock.now();
    const path = `events/${m.b.event.id}/results/${m.f.id}`;
    const statsDraft = { ...m.result.statsDraft, rows: claim.rows };
    try {
      await this.rest.commit([
        { path, data: { statsDraft, updatedBy: botUid }, mask: ['statsDraft', 'updatedBy'], serverTime: ['updatedAt'] },
        { path: `auditLog/${now.toString(36)}${Math.random().toString(36).slice(2, 12)}`, data: { by: botUid, action: 'update', path, before: { statsDraft: m.result.statsDraft }, after: { statsDraft } }, serverTime: ['at'] },
      ]);
    } catch (err) {
      this.log.warn('[matches] name claim refused:', err.message);
      return { ephemeral: 'That couldn’t be saved: staff may have just checked the stats. Ask them to fix it on the site.' };
    }
    if (this.fresh.has(id)) this.fresh.set(id, statsDraft);
    await this.learnNames(claim.rows);
    const row = claim.rows[i];
    const t = this.threads.get(id);
    const name = views.safeName(row.name);
    let said;
    let reply;
    if (pick === NOT_A_PLAYER) {
      said = `🤖 <@${user.id}> says **${name}** isn’t a real player (a bot or an empty slot). Staff will check it.`;
      reply = `✅ Thanks! **${name}** is marked as not a real player, for staff to check.`;
    } else {
      const p = players.find((x) => x.id === pick);
      const team = this.site.teams.get(p.teamId);
      const who = /^\d{15,22}$/.test(String(p.discordId ?? '')) ? `<@${p.discordId}>` : `**${views.safeName(p.displayName)}**`;
      const self = pick === profile?.id;
      const moved = claim.movedFrom ? ` (moved from **${views.safeName(claim.movedFrom)}**, which is back to “who is?”)` : '';
      said = `🙋 **${name}** is ${who} (${views.safeName(p.displayName)}, ${views.safeName(team?.name ?? '')})${self ? '' : `, says <@${user.id}>`}${moved}. Staff will check it.`;
      reply = (self ? `✅ Thanks! **${name}**’s stats are now down as yours, for staff to check.` : `✅ Thanks! **${name}**’s stats are now down as **${views.safeName(p.displayName)}**’s, for staff to check.`) + moved;
    }
    if (t?.threadId) await this.io.post({ content: said, allowedMentions: { parse: [] } }, t.threadId).catch(() => {});
    return { ephemeral: reply };
  }

  // The "Fix a line" form came back (mtf:<docId>).
  fixModal(customId, user, values) {
    const id = String(customId).split(':').slice(1).join(':');
    return this.run(() => this.fixStats(id, user, values)).catch((err) => ({ ephemeral: `Something went wrong: ${err.message}` }));
  }

  // A pick in a "Who is <name>?" menu: mt:who:<docId>:<row>.
  select(customId, value, user) {
    const [, , ...rest] = String(customId).split(':');
    const i = Number(rest.pop());
    return this.run(() => this.answerName(rest.join(':'), i, String(value), user)).catch((err) => ({ ephemeral: `Something went wrong: ${err.message}` }));
  }

  // Bot panel: close every thread that's still open (locked + archived; they stay readable).
  closeAll() {
    return this.run(async () => {
      let n = 0;
      const now = this.clock.now();
      for (const [id, t] of [...this.threads]) {
        if (t.status === 'closed') continue;
        await this.close(id, t, now);
        n++;
      }
      return n;
    });
  }

  // Bot panel: delete one event's threads from Discord (scores and stats on the site stay) and
  // forget them, so the match channel is clean for the next event.
  clearEvent(eventId) {
    return this.run(async () => {
      let n = 0;
      for (const [id, t] of [...this.threads]) {
        if (t.eventId !== eventId) continue;
        if (t.threadId) await this.io.deleteThread(t.threadId).catch((err) => this.log.warn('[matches] could not delete a thread:', err.message));
        await this.rest.commit([{ delete: `matchThreads/${id}` }]).catch((err) => this.log.warn('[matches] could not forget a thread:', err.message));
        for (const map of [this.threads, this.cards, this.asks, this.checks, this.fresh]) map.delete(id);
        n++;
      }
      return n;
    });
  }

  async close(id, t, now) {
    await this.io.close(t.threadId).catch((err) => this.log.warn('[matches] could not close a thread:', err.message));
    await this.save(id, { status: 'closed', closedAt: now });
  }

  // ---------- votes from Discord ----------
  // Who's asking, and can they vote on this match? -> { m, profile, team } or { error }
  // anyState: also before the match opens (a team that can't play forfeits any time).
  check(id, user, { anyState = false } = {}) {
    const m = this.view(id);
    if (!m) return { error: 'This match isn’t on any more.' };
    if (m.result) return { error: 'The score for this match is already in.' };
    const profile = profileOf(user.id, [...this.site.players.values()]);
    const site = this.config.siteUrl || 'the I<3JVO site';
    if (!profile?.uid) return { error: `Your Discord isn’t linked to an I<3JVO profile yet. Sign in with Discord at ${site}/me first.` };
    const team = this.site.teams.get(profile.teamId);
    if (!isApprovedTeam(team) || (team.id !== m.f.homeTeamId && team.id !== m.f.awayTeamId)) {
      return { error: `Only players on **${m.home?.name ?? 'TBC'}** or **${m.away?.name ?? 'TBC'}** can vote on this match.` };
    }
    const st = matchState(m.b, m.f, this.clock.now());
    if (anyState && st.state !== 'draft') return { m, profile, team };
    if (st.state !== 'open') {
      const why = { before: 'the event hasn’t started yet', paused: 'admins have paused the event', break: 'it’s the break before the finals', waiting: 'an earlier match isn’t finished yet', draft: 'the fixtures aren’t locked yet' }[st.state] ?? 'it isn’t open';
      return { error: `Voting isn’t open for this match: ${why}.` };
    }
    return { m, profile, team };
  }

  // A button on the card. "Report score" answers with the form (straight away: Discord only waits
  // 3 seconds); "Confirm" saves.
  button(customId, user) {
    const [, action, ...rest] = String(customId).split(':');
    if (action === 'me') { // the old "That's me" buttons, until the bot edits those questions
      const i = Number(rest.pop());
      return this.run(() => this.answerName(rest.join(':'), i, null, user)).catch((err) => ({ ephemeral: `Something went wrong: ${err.message}` }));
    }
    const id = rest.join(':');
    if (action === 'fix') return Promise.resolve(this.fixForm(id, user)); // a form: straight away
    if (action === 'ok' || action === 'team') {
      return this.run(() => this.confirmStats(id, user, action === 'team')).catch((err) => ({ ephemeral: `Something went wrong: ${err.message}` }));
    }
    if (action === 'vote') {
      const c = this.check(id, user);
      if (c.error) return Promise.resolve({ ephemeral: c.error });
      const existing = c.m.subs.find((s) => s.id === `${c.m.f.id}__${c.profile.id}`) ?? null;
      return Promise.resolve({ modal: views.voteModal(c.m, existing) });
    }
    if (action === 'ff') {
      const c = this.check(id, user, { anyState: true });
      if (c.error) return Promise.resolve({ ephemeral: c.error });
      return Promise.resolve({ modal: views.forfeitModal(c.m, c.team) });
    }
    if (action === 'staff') {
      const m = this.view(id);
      return Promise.resolve(m ? views.staffMenu(m) : { ephemeral: 'This match isn’t on any more. Ask in the server and staff will help.' });
    }
    if (action === 'esc') { // "I still need staff": mt:esc:<reason>:<docId>
      const [reason, ...tail] = rest;
      const m = this.view(tail.join(':'));
      return Promise.resolve(m && REASONS[reason] ? { modal: views.staffModal(m, reason) } : { ephemeral: 'This match isn’t on any more. Ask in the server and staff will help.' });
    }
    if (action === 'confirm') {
      return this.run(async () => {
        const c = this.check(id, user);
        if (c.error) return { ephemeral: c.error };
        if (!isCaptain(c.team, c.profile)) return { ephemeral: '👑 Only a team’s captain can confirm. Press **Report score** to vote instead.' };
        const theirs = toConfirm({ fixture: c.m.f, teamId: c.team.id, subs: c.m.subs });
        if (!theirs) return { ephemeral: 'There’s no score from the other team to confirm yet (or you’ve already agreed to it).' };
        return this.saveVote(c, theirs.sets, [], { confirming: true });
      }).catch((err) => ({ ephemeral: `Something went wrong: ${err.message}` }));
    }
    return Promise.resolve({ ephemeral: 'That button isn’t used any more.' });
  }

  // The form came back. values: { sets: '10-7, 8-10, 12-10', files: [{ url, name, contentType }] }
  modal(customId, user, values) {
    const id = String(customId).split(':').slice(1).join(':');
    return this.run(async () => {
      const c = this.check(id, user);
      if (c.error) return { ephemeral: c.error };
      const score = readScore(values.sets, c.m.format);
      if (score.error) return { ephemeral: `${score.error}\nPress **Report score** to try again.` };
      const { sets, flipped } = orientSets(score.sets, values.winner);
      const reply = await this.saveVote(c, sets, values.files ?? []);
      if (flipped && reply?.ephemeral) reply.ephemeral = `↔️ Your scores were the wrong way round for the winner you picked, so I turned them round: ${views.setsLine(sets)}.\n${reply.ephemeral}`;
      return reply;
    }).catch((err) => ({ ephemeral: `Something went wrong: ${err.message}` }));
  }

  // ---------- 🙋 Call staff (logic/staff-calls.js) ----------
  // A reason was picked: the bot's own answer, or straight to the form when only a person can help.
  helpPick(customId, reason, user) {
    const m = this.view(String(customId).split(':').slice(2).join(':'));
    if (!m || !REASONS[reason]) return { ephemeral: 'This match isn’t on any more. Ask in the server and staff will help.' };
    const profile = profileOf(user.id, [...this.site.players.values()]);
    const text = firstAnswer(reason, m, this.clock.now(), profile?.teamId ?? null);
    return text ? views.staffAnswer(m, reason, text) : { modal: views.staffModal(m, reason) };
  }

  // The form came back (mths:<reason>:<docId>): one card for staff.
  async callStaff(customId, user, note) {
    const [, reason, ...rest] = String(customId).split(':');
    const id = rest.join(':');
    const m = this.view(id);
    if (!m || !REASONS[reason]) return { ephemeral: 'This match isn’t on any more. Ask in the server and staff will help.' };
    const profile = profileOf(user.id, [...this.site.players.values()]);
    const team = profile ? this.site.teams.get(profile.teamId) : null;
    const t = this.threads.get(id);
    const name = (x) => x?.name ?? 'TBC';
    const site = this.config.siteUrl;
    if (!this.staffDesk) {
      const roles = (this.config.staffRoleIds ?? this.config.adminRoleIds ?? []).slice(0, 3);
      if (!t?.threadId || !roles.length) return { ephemeral: 'Couldn’t reach staff from here. Please ping them in this post.' };
      await this.io.post({ content: `🙋 ${roles.map((r) => `<@&${r}>`).join(' ')} **${views.safeName(profile?.displayName ?? user.name)}** needs staff: ${REASONS[reason].short}.`, allowedMentions: { roles } }, t.threadId);
      return { ephemeral: '✅ Staff have been pinged in this post.' };
    }
    const out = await this.staffDesk.call({
      docId: id, eventId: m.b.event.id, fixtureId: m.f.id, reason, note, user,
      title: `${name(m.home)} v ${name(m.away)}`, playerName: profile?.displayName ?? user.name, teamName: team?.name ?? null,
      threadId: t?.threadId ?? null, threadUrl: t?.url ?? '',
      resultUrl: site ? `${site}/admin/result/${encodeURIComponent(m.b.event.id)}/${encodeURIComponent(m.f.id)}` : '',
    });
    if (out.dupe) return { ephemeral: `Staff already know about this${out.takenBy ? `, and **${views.safeName(out.takenBy)}** is on it` : ''}. Hang tight.` };
    return { ephemeral: `✅ Staff have been told${out.takenBy ? `, and **${views.safeName(out.takenBy)}** is already on this match` : ''}. They’ll answer in this post. No need to ping anyone.` };
  }

  // /mymatch: the asker's next match, privately (logic/my-match.js).
  async myMatch(user) {
    const now = this.clock.now();
    const events = [...this.site.events.values()];
    const entries = {};
    for (const e of currentEvents(events, now).slice(0, 3)) {
      entries[e.id] = (await this.rest.list(`events/${e.id}/entries`).catch(() => [])).map((d) => ({ teamId: d.id, ...d.data }));
    }
    return myMatch({ events, bundles: this.site.bundles(), teams: this.site.teams, players: this.site.players, threads: this.threads, entries, siteUrl: this.config.siteUrl }, user.id, now);
  }

  // "We forfeit" form came back: the player's team loses this match 2–0 (10–0 sets), no stats.
  forfeit(customId, user, typed) {
    const id = String(customId).split(':').slice(1).join(':');
    return this.run(async () => {
      if (String(typed ?? '').trim().toUpperCase() !== 'FORFEIT') return { ephemeral: 'Nothing changed: type **FORFEIT** to confirm.' };
      const c = this.check(id, user, { anyState: true });
      if (c.error) return { ephemeral: c.error };
      const now = this.clock.now();
      await this.rest.token();
      const botUid = this.rest.uid;
      const path = `events/${c.m.b.event.id}/results/${c.m.f.id}`;
      const result = { ...concededResult({ fixture: c.m.f, format: c.m.format, teamId: c.team.id, playerId: c.profile.id, forfeitSets }), enteredBy: botUid, updatedBy: botUid };
      try {
        await this.rest.commit([
          { path, data: result, serverTime: ['updatedAt', 'enteredAt'], mustNotExist: true },
          { path: `auditLog/${now.toString(36)}${Math.random().toString(36).slice(2, 12)}`, data: { by: botUid, action: 'create', path, before: null, after: result }, serverTime: ['at'] },
        ]);
      } catch (err) {
        this.log.warn('[matches] forfeit refused:', err.message);
        return { ephemeral: 'That couldn’t be saved: the score may already be in. Check the match page on the site.' };
      }
      const t = this.threads.get(c.m.id);
      if (t?.threadId) await this.io.post({ content: `🏳️ **${views.safeName(c.team.name)}** forfeits this match (sent by ${views.safeName(c.profile.displayName)}). **${views.safeName(c.team.id === c.m.f.homeTeamId ? c.m.away?.name : c.m.home?.name)}** win 2–0. No stats or screenshot needed.`, allowedMentions: { parse: [] } }, t.threadId).catch(() => {});
      this.log.info?.(`[matches] ${c.team.id} forfeits ${c.m.f.id}`);
      return { ephemeral: 'Done: your team forfeits this match. No screenshot needed. Thanks for letting everyone know!' };
    }).catch((err) => ({ ephemeral: `Something went wrong: ${err.message}` }));
  }

  // Saves a result both teams already agreed on (firestore.rules agreedResult lets the bot do it).
  async saveAgreed(m, agreed, now) {
    await this.rest.token();
    const botUid = this.rest.uid;
    const path = `events/${m.b.event.id}/results/${m.f.id}`;
    const result = { ...agreed, enteredBy: botUid, updatedBy: botUid };
    try {
      await this.rest.commit([
        { path, data: result, serverTime: ['updatedAt', 'enteredAt'], mustNotExist: true },
        { path: `auditLog/${now.toString(36)}${Math.random().toString(36).slice(2, 12)}`, data: { by: botUid, action: 'create', path, before: null, after: result }, serverTime: ['at'] },
      ]);
      this.log.info?.(`[matches] saved the agreed score for ${m.f.id}`);
    } catch (err) {
      this.log.warn('[matches] agreed score:', m.f.id, err.message);
    }
  }

  async saveVote({ m, profile, team }, sets, files, { confirming = false } = {}) {
    const now = this.clock.now();
    const e = m.b.event.id;
    const voteId = `${m.f.id}__${profile.id}`;
    const existing = m.subs.find((s) => s.id === voteId) ?? null;
    await this.rest.token(); // signed in, so rest.uid is the bot's
    const botUid = this.rest.uid;

    // Screenshots: copy them to the site (players/{id}/shot/...), and keep them to post here.
    const posted = [];
    let screenshotPaths = existing?.screenshotPaths ?? [];
    let failed = 0;
    const images = files.filter((f) => IMAGE.test(f.contentType ?? '')).slice(0, 3);
    if (images.length) {
      screenshotPaths = [];
      for (const [i, file] of images.entries()) {
        try {
          const data = await this.io.download(file.url);
          const path = `players/${profile.id}/shot/${now.toString(36)}${i}${Math.random().toString(36).slice(2, 6)}.${EXT[file.contentType]}`;
          await this.rest.upload(this.config.firebase.storageBucket, path, data, file.contentType);
          screenshotPaths.push(path);
          posted.push({ name: `match-${i + 1}.${EXT[file.contentType]}`, data });
        } catch (err) {
          failed++;
          this.log.warn('[matches] screenshot copy failed:', err.message);
        }
      }
      if (!screenshotPaths.length) screenshotPaths = existing?.screenshotPaths ?? [];
    }

    const vote = voteDoc({ fixture: m.f, player: profile, sets, screenshotPaths, existing, botUid, now });
    const agreed = agreedResult({ b: m.b, fixture: m.f, vote, voteId, subs: m.subs });
    const audit = (path, data, before) => ({
      path: `auditLog/${now.toString(36)}${Math.random().toString(36).slice(2, 12)}`,
      data: { by: botUid, action: before ? 'update' : 'create', path, before: before ?? null, after: data },
      serverTime: ['at'],
    });
    const votePath = `events/${e}/submissions/${voteId}`;
    const strip = (doc) => (doc ? Object.fromEntries(Object.entries(doc).filter(([k]) => k !== 'id')) : null);
    const writes = [{ path: votePath, data: vote, serverTime: ['updatedAt'] }, audit(votePath, vote, strip(existing))];
    if (agreed) {
      const resultPath = `events/${e}/results/${m.f.id}`;
      const result = { ...agreed, enteredBy: botUid, updatedBy: botUid };
      writes.push({ path: resultPath, data: result, serverTime: ['updatedAt', 'enteredAt'], mustNotExist: true }, audit(resultPath, result, null));
    }
    try {
      await this.rest.commit(writes);
    } catch (err) {
      this.log.warn('[matches] vote refused:', err.message);
      return { ephemeral: 'That vote couldn’t be saved: the score may already be in, or your club changed. Check the match page on the site.' };
    }

    // Show it in the thread (the card updates by itself when the site sees the vote).
    const t = this.threads.get(m.id);
    const who = `${isCaptain(team, profile) ? '👑 ' : ''}**${views.safeName(profile.displayName)}** (${views.safeName(team.name)})`;
    const line = confirming
      ? `👑 ${who} confirmed **${views.scoreOf(sets)}** (${views.setsLine(sets)}).`
      : `🗳️ ${who} says **${views.safeName(views.winnerOf(m, sets))} won** (${views.setsLine(sets)})${posted.length ? ' 📸' : ''}.`;
    if (t?.threadId) await this.io.post({ content: line, allowedMentions: { parse: [] } }, t.threadId, posted).catch(() => {});

    const other = team.id === m.f.homeTeamId ? m.away : m.home;
    const disputed = !agreed && m.subs.some((s) => s.teamId === other?.id);
    const note = failed ? `\n(${failed} screenshot${failed === 1 ? '' : 's'} couldn’t be copied: you can add ${failed === 1 ? 'it' : 'them'} on the site.)` : '';
    return { ephemeral: `You reported that **${views.safeName(views.winnerOf(m, sets))} won**. Not right? Press **Report score** again: ${views.safeName(m.home?.name ?? 'the home team')}’s points go first.\n${views.voteSaved({ agreed: Boolean(agreed), disputed, otherName: other?.name ?? 'the other team' })}${note}` };
  }
}

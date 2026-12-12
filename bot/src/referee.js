// The referee (2026-12-12, REFEREE=0 turns it off): keeps an event moving with no staff around.
// Only for events with event.flow.auto === true ("Run without staff" in the event form).
// Every 30 seconds (logic/referee.js has the rules and the waiting times):
//   - a team that never checks in forfeits; one short is allowed to start
//   - only one team reported: their score stands; scores don't match: the screenshot decides
//   - a score typed the wrong way round is put right, when the screenshot's points clearly show it
//   - stats the bot read clearly are published
//   - the champions get a post when the final is in
// It says what it did and how to fix it in the match's post. Every change is in the audit log, and
// staff can still change anything on the site. firestore.rules allows exactly these writes, only
// while flow.auto is on.
//
// matches: MatchThreads (its live copy of the site, its posts and its screenshot reader).
import { refereeActions, settleDispute, teamPoints, isFlipped, flipSets, canStillChange, statsToPublish, isAuto, WAITS } from './logic/referee.js';
import { placeLines, knownPrints, shotsFor } from './logic/reading.js';
import { forfeitSets } from './site-rules/results.js';
import { teamOf } from './site-rules/stats-draft.js';
import { eventPhase } from './site-rules/flow.js';
import { eventChampions, eventRunnersUp } from './site-rules/champions.js';
import { seasonOf } from './site-rules/award-event.js';
import { formatOf, threadDocId } from './logic/matches.js';
import * as views from './match-views.js';

const RETRY_MS = 2 * 60 * 1000;
const quiet = { parse: [] };

export class Referee {
  constructor({ matches, store, config, log = console, now = () => Date.now(), waits = WAITS }) {
    Object.assign(this, { matches, store, config, log, now, waits });
    this.tried = new Map(); // what was just done (or failed) -> when, until the live copy catches up
    this.running = null;
  }

  start() {
    this.timer = setInterval(() => this.sync(), 30 * 1000);
    this.timer.unref?.();
  }

  stop() { if (this.timer) clearInterval(this.timer); }

  sync() {
    this.running ??= this.syncNow().catch((err) => this.log.warn('[referee]', err.message)).finally(() => { this.running = null; });
    return this.running;
  }

  once(key) {
    const now = this.now();
    if (now - (this.tried.get(key) ?? 0) < RETRY_MS) return false;
    this.tried.set(key, now);
    return true;
  }

  async syncNow() {
    const { site } = this.matches;
    if (!site.ready()) return;
    for (const b of site.bundles()) {
      if (!isAuto(b.event)) continue;
      const each = async (what, fn) => { try { await fn(); } catch (err) { this.log.warn(`[referee] ${what}:`, err.message); } };
      for (const a of refereeActions(b, this.now(), this.waits)) {
        if (this.once(`${a.type}:${b.event.id}:${a.f.id}`)) await each(`${a.type} ${a.f.id}`, () => this.act(b, a));
      }
      for (const f of b.fixtures) {
        const r = b.results[f.id];
        if (!r || r.forfeit || r.statsStatus !== 'pending' || !r.statsDraft?.rows) continue;
        await each(`score check ${f.id}`, () => this.checkScore(b, f, r));
        await each(`stats ${f.id}`, () => this.publish(b, f));
      }
      await each('champions', () => this.champions(b));
    }
  }

  view(b, f) { return this.matches.view(threadDocId(b.event.id, f.id)); }
  name(m, teamId) { return views.safeName((teamId === m.f.homeTeamId ? m.home : m.away)?.name ?? 'TBC'); }

  async write(b, f, data, { create = false, mask = null, path = `events/${b.event.id}/results/${f.id}`, times = create ? ['enteredAt', 'updatedAt'] : ['updatedAt'] } = {}) {
    const { rest } = this.matches;
    await rest.token();
    const uid = rest.uid;
    const full = { ...data, ...(create ? { enteredBy: uid } : {}), updatedBy: uid };
    await rest.commit([
      { path, data: full, serverTime: times, ...(create ? { mustNotExist: true } : { mask: [...(mask ?? Object.keys(data)), 'updatedBy'] }) },
      { path: `auditLog/${this.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`, data: { by: uid, action: create ? 'create' : 'update', path, before: null, after: { referee: true, ...data } }, serverTime: ['at'] },
    ]);
  }

  // In the match's post, pinging both squads when they need to know.
  async say(m, content, { ping = false, title = null } = {}) {
    const users = ping ? [...m.homeSquad, ...m.awaySquad].map((p) => String(p.discordId ?? '')).filter((x) => /^\d{15,22}$/.test(x)) : [];
    const msg = { content: `${content}${users.length ? `\n${users.map((id) => `<@${id}>`).join(' ')}` : ''}`.slice(0, 1990), allowedMentions: users.length ? { users: users.slice(0, 100) } : quiet };
    const t = this.matches.threads.get(m.id);
    try {
      if (t?.threadId) await this.matches.io.post(msg, t.threadId);
      else if (title) await this.matches.io.createThread(title, msg, 'done'); // never opened (a no-show)
    } catch (err) { this.log.warn('[referee] post:', err.message); }
  }

  async act(b, a) {
    const m = this.view(b, a.f);
    if (!m) return;
    if (a.type === 'start') {
      await this.write(b, a.f, { startedAt: this.now() }, { path: `events/${b.event.id}/fixtures/${a.f.id}` });
      this.log.info?.(`[referee] started ${a.f.id} a player short`);
      return;
    }
    if (a.type === 'forfeit') {
      const side = a.teamId === a.f.homeTeamId ? 'away' : 'home';
      await this.write(b, a.f, { sets: forfeitSets(formatOf(b, a.f), side), playerStats: {}, mvpPlayerId: null, forfeit: { teamId: a.teamId }, autoForfeit: true, refereed: a.why }, { create: true });
      const loser = this.name(m, a.teamId);
      await this.say(m, a.why === 'no-show'
        ? `🚫 **${loser}** didn’t have enough players checked in, so this match is a **forfeit**. Still coming? Check in on the event page and your next match goes ahead.`
        : `🚫 Nobody reported a score for an hour, so this match is recorded as a **forfeit by ${loser}**. If you did play it, ask staff to put the real score in.`,
      { ping: true, title: `🚫 ${views.threadName(m)}`.slice(0, 100) });
      this.log.info?.(`[referee] ${a.why}: ${loser} forfeits ${a.f.id}`);
      return;
    }
    let { vote, why } = a;
    if (a.type === 'dispute') {
      const points = await this.points(b, m);
      ({ vote, why } = settleDispute(a.votes, a.f, { points, isCaptain: (pid) => Boolean(m.playersById[pid]?.captain) }));
    }
    const sets = vote.sets.map((s) => ({ home: Number(s.home), away: Number(s.away) }));
    await this.write(b, a.f, { sets, playerStats: {}, mvpPlayerId: null, forfeit: null, confirmedBy: [vote.id], source: 'referee', refereed: why, statsStatus: 'pending' }, { create: true });
    const because = {
      'one-sided': 'Only one team reported, so their score stands',
      screenshot: 'The scores didn’t match, so the end-of-match screenshot decided it',
      conceded: 'The scores didn’t match, so the score from the team that says it lost stands',
      captain: 'The scores didn’t match, so the captain’s score stands',
      first: 'The scores didn’t match, so the first one reported stands',
    }[why];
    await this.say(m, `⚖️ ${because}: ${this.line(m, sets)}. Wrong? **Both teams** can send the right score with **🛠 Fix this result** on the match page${m.url ? `: ${m.url}` : '.'}`, { ping: true });
    this.log.info?.(`[referee] ${why}: ${a.f.id} ${views.setsLine(sets)}`);
  }

  // "**Oven Makers** win 2–1 (7–10 · 10–6 · 10–6)"
  line(m, sets) {
    const homeWon = sets.filter((s) => s.home > s.away).length > sets.length / 2;
    const [h, a] = views.scoreOf(sets).split('–');
    return `**${this.name(m, homeWon ? m.f.homeTeamId : m.f.awayTeamId)}** win **${homeWon ? `${h}–${a}` : `${a}–${h}`}** (${views.setsLine(sets)}, ${this.name(m, m.f.homeTeamId)} first)`;
  }

  teamOf(b, m) {
    const ctx = { homeTeamId: m.f.homeTeamId, awayTeamId: m.f.awayTeamId, playersById: m.playersById, rosters: b.rosters, checkins: b.checkins };
    return (pid) => teamOf(pid, ctx);
  }

  // Each team's points from this match's screenshots, for a dispute (there's no saved reading yet).
  async points(b, m) {
    const { matches } = this;
    if (!matches.reader) return null;
    const perSide = Number(b.event.teamSize) || 4;
    for (const shot of shotsFor(null, m.subs).slice(0, 2)) {
      while (matches.reading) await matches.reading; // one picture at a time
      const job = matches.shotFiles(shot).then((files) => (files.length ? matches.reader.read(files[0].data, { maxRows: perSide }) : null)).catch(() => null);
      matches.reading = job.finally(() => { matches.reading = null; });
      const out = await job;
      if (!out?.lines) continue;
      const rows = placeLines(out.lines, { homeTeamId: m.f.homeTeamId, awayTeamId: m.f.awayTeamId, homeSquad: m.homeSquad, awaySquad: m.awaySquad, prints: knownPrints(matches.namePrints) });
      const pts = teamPoints(rows, m.f, this.teamOf(b, m), perSide);
      if (pts) return pts;
    }
    return null;
  }

  // A score typed the wrong way round (both teams can do it: "our points first").
  async checkScore(b, f, r) {
    if (r.refereed === 'flipped' || r.correctedBy || r.updatedBy !== this.matches.rest.uid) return; // once, and never over staff or the teams' own fix
    const m = this.view(b, f);
    if (!m) return;
    const points = teamPoints(r.statsDraft.rows, f, this.teamOf(b, m), Number(b.event.teamSize) || 4);
    if (!isFlipped(points, r.sets) || !this.once(`flip:${b.event.id}:${f.id}`)) return;
    const sets = flipSets(r.sets);
    if (!canStillChange(b, f)) {
      this.tried.set(`flip:${b.event.id}:${f.id}`, Infinity); // say it once
      await this.say(m, `⚠️ This score looks like it’s the wrong way round: the screenshot has ${this.name(m, f.homeTeamId)} on ${points.home} points and ${this.name(m, f.awayTeamId)} on ${points.away}. The next round is already set, so staff need to look at it.`);
      return;
    }
    await this.write(b, f, { sets, refereed: 'flipped' });
    await this.say(m, `🔄 This score was typed the wrong way round, so it’s been fixed: ${this.line(m, sets)}. The screenshot has ${this.name(m, f.homeTeamId)} on ${points.home} points and ${this.name(m, f.awayTeamId)} on ${points.away}. Wrong? **Both teams** can send the right score with **🛠 Fix this result** on the match page.`, { ping: true });
    this.log.info?.(`[referee] flipped ${f.id} to ${views.setsLine(sets)}`);
  }

  async publish(b, f) {
    const m = this.view(b, f);
    if (!m) return;
    const out = statsToPublish({ ...b, results: { ...b.results, [f.id]: m.result } }, f, { playersById: Object.fromEntries(this.matches.site.players), now: this.now(), waits: this.waits });
    if (out.wait || !this.once(`stats:${b.event.id}:${f.id}`)) return;
    // Not while the score itself looks wrong.
    if (isFlipped(teamPoints(m.result.statsDraft.rows, f, this.teamOf(b, m), Number(b.event.teamSize) || 4), m.result.sets)) return;
    await this.write(b, f, { playerStats: out.playerStats, mvpPlayerId: out.mvpPlayerId, statsStatus: 'reviewed', autoPublished: true });
    this.log.info?.(`[referee] published ${Object.keys(out.playerStats).length} stat lines for ${f.id}`);
  }

  async champions(b) {
    if (eventPhase(b, this.now()).phase !== 'done') return;
    const said = this.store.getMeta('refereeChampions') ?? [];
    if (said.includes(b.event.id)) return;
    // A few minutes after the last score, in case it changes.
    const last = Math.max(0, ...Object.values(b.results).map((r) => r.enteredAt ?? 0));
    if (this.now() - last < 4 * 60 * 1000) return;
    const { teams, players } = this.matches.site;
    const full = { ...b, season: seasonOf(b.event), teams: [...teams.values()] };
    const first = eventChampions(full);
    if (!first) return;
    const second = eventRunnersUp(full);
    const name = (c) => views.safeName(teams.get(c?.teamId)?.name ?? '');
    const squad = (c) => c.playerIds.map((id) => players.get(id)).filter(Boolean);
    const tags = squad(first).map((p) => (/^\d{15,22}$/.test(String(p.discordId ?? '')) ? `<@${p.discordId}>` : views.safeName(p.displayName))).join(' ');
    const link = this.config.siteUrl ? `\n\nResults and stats: ${this.config.siteUrl}/event/${encodeURIComponent(b.event.id)}` : '';
    await this.store.setMeta('refereeChampions', [...said, b.event.id]);
    await this.matches.io.createThread(`🏆 ${views.safeName(b.event.title)}: ${name(first)} are champions!`.slice(0, 100), {
      content: `# 🏆 ${name(first)} win ${views.safeName(b.event.title)}!\n${tags}${second ? `\n\n🥈 Runners-up: **${name(second)}**` : ''}\n\nThanks for playing, everyone. Stats go up as the bot reads the screenshots. Missing one? Post it in your match’s post.${link}`,
      allowedMentions: { users: squad(first).map((p) => String(p.discordId ?? '')).filter((x) => /^\d{15,22}$/.test(x)) },
    }, 'event');
  }
}

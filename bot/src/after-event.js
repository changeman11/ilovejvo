// After an event (added 2026-12-28, AFTER_EVENT=0 turns it off). Checks every 5 minutes:
//  1. Once the event is decided, 10 minutes have passed since the last score and its stats are out
//     (or 90 minutes are up): a post in #matches with the link to everyone's recap card, the best
//     predictor (who gets the 🔮 role from the last one), and a 24-hour poll for the community MVP.
//  2. When the poll ends: the winner is posted there and saved for the site.
// Pings nobody. Remembered in the store's meta: afterEvent = { [eventId]: { threadId, pollId, nominees,
// pollAt, predictors, done } }. For the site: pickupMeta/eventAwards = { [eventId]: { mvp, votes, total, predictors, points } }.
//
// io: matchIo (createThread, post, pollVotes). roleIo: roles, createRole, addRole, removeRole.
// site: SiteWatch (live copy, no extra reads). reader: SiteReader (predictions, entries).
import { dueAfter, afterPlan, pollBody, pollWinners, PREDICTOR_ROLE, POLL_HOURS } from './logic/after-event.js';
import { seasonOf } from './site-rules/award-event.js';
import { esc } from './views.js';

const quiet = { parse: [] };
const isId = (id) => /^\d{15,22}$/.test(String(id ?? ''));

export class AfterEvent {
  constructor({ io, roleIo = null, site, reader, rest, store, config, log = console, now = () => Date.now() }) {
    Object.assign(this, { io, roleIo, site, reader, rest, store, config, log, now });
    this.chain = Promise.resolve();
  }

  start() {
    this.timer = setInterval(() => this.sync(), 5 * 60 * 1000);
    this.timer.unref?.();
  }

  stop() { if (this.timer) clearInterval(this.timer); }

  sync() {
    const run = this.chain.then(() => this.syncNow());
    this.chain = run.catch((err) => this.log.warn('[after event]', err.message));
    return run;
  }

  async remember(eventId, changes) {
    const all = { ...(this.store.getMeta('afterEvent') ?? {}) };
    all[eventId] = { ...(all[eventId] ?? {}), ...changes };
    await this.store.setMeta('afterEvent', all);
    return all[eventId];
  }

  async syncNow() {
    if (!this.site.ready()) return;
    const now = this.now();
    for (const x of this.site.bundles()) {
      if (this.store.getMeta('afterEvent')?.[x.event.id]) continue;
      const b = { ...x, season: seasonOf(x.event), teams: [...this.site.teams.values()].filter((t) => x.fixtures.some((f) => f.homeTeamId === t.id || f.awayTeamId === t.id)), playersById: Object.fromEntries(this.site.players) };
      if (dueAfter(b, now)) await this.open(b, now);
    }
    for (const [id, a] of Object.entries(this.store.getMeta('afterEvent') ?? {})) {
      if (a.done) continue;
      if (!a.pollId) await this.poll(id, a, now);
      else if (now >= a.pollAt + POLL_HOURS * 3600e3) await this.finish(id, a, now);
    }
  }

  async open(b, now) {
    const id = b.event.id;
    const predictions = (await this.reader.list(`events/${id}/predictions`)).map((d) => ({ id: d.id, ...d.data }));
    const plan = afterPlan(b, { predictions, teams: this.site.teams, players: this.site.players, siteUrl: this.config.siteUrl });
    const body = {
      content: plan.content, allowedMentions: quiet,
      ...(plan.url ? { components: [{ type: 1, components: [{ type: 2, style: 5, label: 'Get my recap card', url: plan.url, emoji: { name: '🎴' } }] }] } : {}),
    };
    const made = await this.io.createThread(plan.title, body, 'event');
    const threadId = typeof made === 'string' ? made : made.threadId;
    // Remembered straight away, so nothing below can make it post twice.
    await this.remember(id, { threadId, title: b.event.title, nominees: plan.nominees, predictors: plan.predictors, points: plan.points, at: now, done: false });
    if (typeof made === 'string') await this.io.post(body, threadId).catch((err) => this.log.warn('[after event] post:', err.message));
    await this.publish(id, { predictors: plan.predictors, points: plan.points });
    if (plan.predictors.length) await this.giveRole(plan.predictors).catch((err) => this.log.warn('[after event] role:', err.message));
    this.log.info?.(`[after event] ${b.event.title}: recap post, ${plan.nominees.length} nominees, ${plan.predictors.length} best predictor(s)`);
  }

  async poll(id, a, now) {
    if (!a.nominees?.length) { await this.remember(id, { done: true }); return; }
    try {
      const pollId = await this.io.post(pollBody(a.title, a.nominees), a.threadId);
      await this.remember(id, { pollId, pollAt: now });
    } catch (err) {
      const tries = (a.pollTries ?? 0) + 1;
      this.log.warn(`[after event] MVP vote (try ${tries}):`, err.message);
      await this.remember(id, tries >= 3 ? { pollTries: tries, done: true } : { pollTries: tries });
    }
  }

  async finish(id, a, now) {
    const res = await this.io.pollVotes(a.threadId, a.pollId).catch((err) => { this.log.warn('[after event] votes:', err.message); return null; });
    // Discord counts for a moment after a poll closes; give up after a day (e.g. the post was deleted).
    if (!res?.ended && now < a.pollAt + (POLL_HOURS + 1) * 3600e3) return;
    if (!res) { if (now > a.pollAt + 2 * POLL_HOURS * 3600e3) await this.remember(id, { done: true }); return; }
    const win = pollWinners(a.nominees, res.votes);
    await this.publish(id, { mvp: win.ids, votes: win.votes, total: win.total });
    await this.remember(id, { done: true });
    if (!win.ids.length) return;
    const name = (pid) => `**${esc(this.site.players.get(pid)?.displayName ?? pid)}**`;
    await this.io.post({ content: `🌟 **Community MVP of ${esc(a.title)}:** ${win.ids.map(name).join(' and ')}${win.ids.length > 1 ? ' (level on votes)' : ''}, with ${win.votes} of ${win.total} vote${win.total === 1 ? '' : 's'}. Congratulations!`, allowedMentions: quiet }, a.threadId);
    this.log.info?.(`[after event] community MVP of ${a.title}: ${win.ids.join(', ')}`);
  }

  // What the site shows: pickupMeta/eventAwards (public; only the bot writes it).
  async publish(id, changes) {
    const all = (await this.rest.get('pickupMeta/eventAwards')) ?? {};
    await this.rest.commit([{ path: 'pickupMeta/eventAwards', data: { ...all, [id]: { ...(all[id] ?? {}), ...changes } } }]);
  }

  // 🔮 Best Predictor moves to the latest event's best (everyone level on 1st).
  async giveRole(playerIds) {
    if (!this.roleIo) return;
    const want = [...new Set(playerIds.map((pid) => String(this.site.players.get(pid)?.discordId ?? '')).filter(isId))];
    const existing = await this.roleIo.roles();
    let roleId = this.store.getMeta('predictorRole') ?? null;
    let had = this.store.getMeta('predictorHolders') ?? [];
    if (!roleId || !existing.has(roleId)) {
      roleId = await this.roleIo.createRole({ name: PREDICTOR_ROLE, color: 0, hoist: false });
      had = [];
      await this.store.setMeta('predictorRole', roleId);
    }
    const holders = [];
    for (const id of had) if (!want.includes(id)) await this.roleIo.removeRole(id, roleId).catch(() => {});
    for (const id of want) {
      if (had.includes(id)) { holders.push(id); continue; }
      try { await this.roleIo.addRole(id, roleId); holders.push(id); } catch (err) { if (!/Unknown (Member|User)/i.test(err.message)) this.log.warn('[after event] role:', err.message); }
    }
    await this.store.setMeta('predictorHolders', holders);
  }
}

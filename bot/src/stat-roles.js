// Stat roles (STAT_ROLES=1, needs Manage Roles): "🥇 1st · Point Machine 👑", "🥈 2nd · …", "🥉 3rd · …"
// for every stat (logic/stat-roles.js STAT_ROLE_STYLE: emoji flair, colour, gradient + role icon where
// the server allows). Each is held by whoever is in that place right now across every published
// event (ties share a place) and taken off whoever moves. Every STAT_ROLES_MINUTES (30) the bot reads
// the results from the site (public data, no sign-in), works out the places and moves the roles.
//
// Remembered in the store's meta: statRoles = { "statKey:place": roleId } (roles it made) and
// statRoleHolders = { "statKey:place": [discordIds] } (who had each last time, so it knows whom to
// take them from). Before 2026-10-25 the keys were just "statKey" (one Top 3 role): that role becomes
// the 1st place one, renamed. It never touches any other role.
// roleIo: the same as club roles (discord-io.js).
import { awardEvent, seasonOf } from './site-rules/award-event.js';
import { allChampions, allRunnersUp } from './site-rules/champions.js';
import { winnerRoleName, isTallyEvent, tallyRoleName, runnerUpRoleName, hasRunnerUpRole } from './site-rules/winner-role.js';

// The role for players who won a pre-launch event (added 2026-11-21). No colour, so names keep
// the club colour; it sits at the top of the AWARDS section (role-layout.js).
export const CHAMPION_ROLE = '🏆 Pre-launch Champion';
// Event winner role colours: gold for champions, silver for runners-up.
export const WINNER_GOLD = 0xf1c40f;
export const WINNER_SILVER = 0xc0c7d1;
import { STAT_ROLE_STATS, STAT_ROLE_LOOK, PLACE_MEDAL, statRoleName, statRoleStyle, roleKey, statTotals, wantedHolders, planHolders } from './logic/stat-roles.js';

// Old single-role keys ("pts") move to the 1st place key ("pts:1").
const upgradeKeys = (map) => Object.fromEntries(Object.entries(map ?? {}).map(([k, v]) => [k.includes(':') ? k : roleKey(k, 1), v]));

export class StatRoles {
  constructor({ io, site, store, config, log = console }) {
    Object.assign(this, { io, site, store, config, log });
    this.chain = Promise.resolve();
  }

  start() {
    this.timer = setInterval(() => this.sync().catch(() => {}), this.config.statRolesMinutes * 60 * 1000);
    this.timer.unref?.();
    return this.sync();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
  }

  sync() {
    const run = this.chain.then(() => this.syncNow());
    this.chain = run.catch((err) => this.log.error('[stat roles]', err.message));
    return run;
  }

  async syncNow() {
    // Every published event's results, and every player (for their Discord ID).
    // The awards come from one event: the last one with stats (site-rules/award-event.js); when a
    // newer event gets its first stats, everyone's award roles move to that event's top 3s.
    const events = await this.site.query('events', 'published', true);
    const bundles = [];
    for (const e of events) {
      const event = { id: e.id, ...e.data };
      const results = Object.fromEntries((await this.site.list(`events/${e.id}/results`)).map((r) => [r.id, r.data]));
      const fixtures = (await this.site.list(`events/${e.id}/fixtures`)).map((x) => ({ id: x.id, ...x.data }));
      const teamIds = [...new Set(fixtures.flatMap((x) => [x.homeTeamId, x.awayTeamId]).filter(Boolean))];
      bundles.push({ event, season: seasonOf(event), fixtures, results, teams: teamIds.map((id) => ({ id })) });
    }
    const award = awardEvent(bundles);
    const results = award ? Object.values(award.results) : [];
    if ((award?.event.id ?? null) !== (this.store.getMeta('statRoleEvent') ?? null)) {
      await this.store.setMeta('statRoleEvent', award?.event.id ?? null);
      this.log.info?.(`[stat roles] awards now come from ${award ? award.event.title : 'no event (no stats yet)'}`);
    }
    const players = new Map((await this.site.list('players')).map((d) => [d.id, d.data]));
    const top = this.config.statRolesTop;
    const want = wantedHolders(statTotals(results), players, top);

    // Make sure each role exists (and has the right name).
    const savedMap = this.store.getMeta('statRoles') ?? {};
    const roleMap = upgradeKeys(savedMap);
    const upgraded = JSON.stringify(roleMap) !== JSON.stringify(savedMap);
    const existing = await this.io.roles();
    // Places above STAT_ROLES_TOP (e.g. 2nd and 3rd when only 1st is wanted): delete the roles it made.
    let dropped = 0;
    for (const key of Object.keys(roleMap)) {
      if (Number(key.split(':')[1]) <= top) continue;
      if (existing.has(roleMap[key]) && this.io.deleteRole) {
        try { await this.io.deleteRole(roleMap[key]); dropped++; } catch (err) { this.log.warn('[stat roles]', err.message); continue; }
      }
      delete roleMap[key];
    }
    if (dropped) this.log.info?.(`[stat roles] deleted ${dropped} roles for places below ${top === 1 ? '1st' : `the top ${top}`}`);
    // No colour and no icon (2026-11-21): the medal and emoji are in the name, and a member's name
    // shows their club's colour (and logo) instead. clearIcon removes an icon set by an older look.
    const features = new Set((await this.io.features?.().catch(() => [])) ?? []);
    const look = (stat, place) => ({ name: statRoleName(stat, place, top), color: 0, hoist: false, ...(features.has('ROLE_ICONS') ? { clearIcon: true } : {}) });
    const restyle = (this.store.getMeta('statRoleLook') ?? 0) !== STAT_ROLE_LOOK;
    let made = 0;
    // New roles go just under the bot's own, so making 3rd, then 2nd, then 1st keeps 1st on top.
    for (const stat of STAT_ROLE_STATS) {
      for (let place = top; place >= 1; place--) {
        const key = roleKey(stat.key, place);
        const id = roleMap[key];
        if (id && existing.has(id)) {
          if (restyle || existing.get(id).name !== statRoleName(stat, place, top) || existing.get(id).color) await this.io.editRole(id, look(stat, place)).catch((err) => this.log.warn('[stat roles]', err.message));
          continue;
        }
        roleMap[key] = await this.io.createRole(look(stat, place));
        made++;
      }
    }
    if (made || upgraded || dropped) await this.store.setMeta('statRoles', roleMap);
    // Every 1st above every 2nd above every 3rd, so a member's name colour comes from their best place.
    if ((made || upgraded || restyle) && this.io.orderRoles && !this.config.roleLayout) {
      const order = [];
      for (let place = 1; place <= top; place++) for (const stat of STAT_ROLE_STATS) order.push(roleMap[roleKey(stat.key, place)]);
      await this.io.orderRoles(order).catch((err) => this.log.warn('[stat roles] couldn’t order the roles:', err.message));
    }
    if (restyle) {
      await this.store.setMeta('statRoleLook', STAT_ROLE_LOOK);
      this.log.info?.('[stat roles] new look: no colour, so names show the club colour');
    }

    // A role made just now has nobody yet, whatever was saved before.
    const before = upgradeKeys(this.store.getMeta('statRoleHolders'));
    for (const key of Object.keys(roleMap)) if (!existing.has(roleMap[key])) before[key] = [];
    const plan = planHolders({ before, want });
    let added = 0;
    let removed = 0;
    const holders = Object.fromEntries([...want].map(([k, ids]) => [k, [...ids]]));
    for (const { key, userId } of plan.remove) {
      try {
        await this.io.removeRole(userId, roleMap[key]);
        removed++;
      } catch (err) {
        if (!/Unknown (Member|User)/i.test(err.message)) this.log.warn('[stat roles]', err.message);
      }
    }
    for (const { key, userId } of plan.add) {
      try {
        await this.io.addRole(userId, roleMap[key]);
        added++;
      } catch (err) {
        // Not in the server (yet): try again next time.
        holders[key] = holders[key].filter((id) => id !== userId);
        if (!/Unknown (Member|User)/i.test(err.message)) this.log.warn('[stat roles]', err.message);
      }
    }
    if (JSON.stringify(holders) !== JSON.stringify(this.store.getMeta('statRoleHolders') ?? {})) await this.store.setMeta('statRoleHolders', holders);
    if (made || added || removed) this.log.info?.(`[stat roles] ${made} roles made, ${added} given, ${removed} taken away`);
    if (this.config.championRole !== false) await this.syncChampions(bundles, players, existing).catch((err) => this.log.warn('[stat roles] champions:', err.message));
    if (this.config.winnerRoles !== false) await this.syncWinnerRoles(bundles, players, existing).catch((err) => this.log.warn('[stat roles] winner roles:', err.message));
    return { made, added, removed };
  }

  // 🏆 Pre-launch Champion: everyone who played for the winning team of a pre-launch event.
  // Remembered as championRole = roleId and championHolders = [discordIds].
  async syncChampions(bundles, players, existing) {
    const want = new Set();
    for (const c of allChampions(bundles).filter((x) => x.preLaunch)) {
      for (const pid of c.playerIds) {
        const id = String(players.get(pid)?.discordId ?? '');
        if (/^\d{15,22}$/.test(id)) want.add(id);
      }
    }
    let roleId = this.store.getMeta('championRole') ?? null;
    if (roleId && !existing.has(roleId)) roleId = null;
    if (!roleId) {
      if (!want.size) return;
      roleId = await this.io.createRole({ name: CHAMPION_ROLE, color: 0, hoist: false });
      await this.store.setMeta('championRole', roleId);
      await this.store.setMeta('championHolders', []);
    } else if (existing.get(roleId).name !== CHAMPION_ROLE) {
      await this.io.editRole(roleId, { name: CHAMPION_ROLE, color: 0, hoist: false });
    }
    const had = new Set(this.store.getMeta('championHolders') ?? []);
    const now = new Set();
    let given = 0;
    for (const id of had) if (!want.has(id)) await this.io.removeRole(id, roleId).catch(() => {});
    for (const id of want) {
      if (had.has(id)) { now.add(id); continue; }
      try { await this.io.addRole(id, roleId); now.add(id); given++; } catch (err) { if (!/Unknown (Member|User)/i.test(err.message)) this.log.warn('[stat roles]', err.message); }
    }
    if (JSON.stringify([...now].sort()) !== JSON.stringify([...had].sort())) await this.store.setMeta('championHolders', [...now].sort());
    if (given) this.log.info?.(`[stat roles] ${CHAMPION_ROLE}: given to ${given}`);
  }

  // Event winner roles (2026-11-26): an event's winnerRole (chosen in the event form, site
  // rules/winner-role.js) goes to every player of the team that won it, once the event is decided.
  // Several events can share a name (e.g. "🏐 Cup Winner"). Kept for good while the event stays won.
  // Remembered as winnerRoles = { name: roleId } and winnerRoleHolders = { name: [discordIds] }.
  // A name no event uses any more: the role is deleted. No colour, so names keep the club colour.
  async syncWinnerRoles(bundles, players, existing) {
    const want = new Map();
    // Count-up events: each player gets one role for how many they've won (1x, 2x, …).
    const tally = new Map();
    for (const c of allChampions(bundles)) {
      const event = bundles.find((b) => b.event.id === c.eventId)?.event;
      if (isTallyEvent(event)) {
        for (const pid of c.playerIds) {
          const id = String(players.get(pid)?.discordId ?? '');
          if (/^\d{15,22}$/.test(id)) tally.set(id, (tally.get(id) ?? 0) + 1);
        }
        continue;
      }
      const name = winnerRoleName(event);
      if (!name || name === CHAMPION_ROLE) continue;
      if (!want.has(name)) want.set(name, new Set());
      for (const pid of c.playerIds) {
        const id = String(players.get(pid)?.discordId ?? '');
        if (/^\d{15,22}$/.test(id)) want.get(name).add(id);
      }
    }
    // Runner-up count-up roles: 🥈 1x / 2x … Tournament Runner-up, for events with runnerUpRole.
    const second = new Map();
    for (const c of allRunnersUp(bundles)) {
      const event = bundles.find((b) => b.event.id === c.eventId)?.event;
      if (!hasRunnerUpRole(event)) continue;
      for (const pid of c.playerIds) {
        const id = String(players.get(pid)?.discordId ?? '');
        if (/^\d{15,22}$/.test(id)) second.set(id, (second.get(id) ?? 0) + 1);
      }
    }
    for (const [id, n] of second) {
      const name = runnerUpRoleName(n);
      if (!want.has(name)) want.set(name, new Set());
      want.get(name).add(id);
    }
    for (const [id, n] of tally) {
      const name = tallyRoleName(n);
      if (!want.has(name)) want.set(name, new Set());
      want.get(name).add(id);
    }
    const roles = { ...(this.store.getMeta('winnerRoles') ?? {}) };
    const holders = { ...(this.store.getMeta('winnerRoleHolders') ?? {}) };
    let changed = false;
    // Names no longer used: delete the role.
    for (const name of Object.keys(roles)) {
      if (want.has(name)) continue;
      if (existing.has(roles[name])) await this.io.deleteRole?.(roles[name]).catch((err) => this.log.warn('[stat roles]', err.message));
      delete roles[name];
      delete holders[name];
      changed = true;
    }
    let given = 0;
    for (const [name, ids] of want) {
      let roleId = roles[name] ?? null;
      if (roleId && !existing.has(roleId)) roleId = null;
      // Gold for winners, silver for runners-up (2026-11-29).
      const color = name.startsWith('🥈') ? WINNER_SILVER : WINNER_GOLD;
      if (!roleId) {
        roleId = await this.io.createRole({ name, color, hoist: false });
        roles[name] = roleId;
        holders[name] = [];
        changed = true;
      } else if (existing.get(roleId).color !== color) {
        await this.io.editRole(roleId, { name, color, hoist: false }).catch((err) => this.log.warn('[stat roles]', err.message));
      }
      const had = new Set(holders[name] ?? []);
      const now = new Set();
      for (const id of had) if (!ids.has(id)) await this.io.removeRole(id, roleId).catch(() => {});
      for (const id of ids) {
        if (had.has(id)) { now.add(id); continue; }
        try { await this.io.addRole(id, roleId); now.add(id); given++; } catch (err) { if (!/Unknown (Member|User)/i.test(err.message)) this.log.warn('[stat roles]', err.message); }
      }
      const list = [...now].sort();
      if (JSON.stringify(list) !== JSON.stringify([...had].sort())) { holders[name] = list; changed = true; }
    }
    if (changed) {
      await this.store.setMeta('winnerRoles', roles);
      await this.store.setMeta('winnerRoleHolders', holders);
    }
    if (given) this.log.info?.(`[stat roles] winner roles: given to ${given}`);
  }
}

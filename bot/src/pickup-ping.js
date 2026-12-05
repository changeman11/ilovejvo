// Pickup ping role (added 2026-12-05, PICKUP_PING=0 turns it off): a mentionable "🔔 Pickup" role
// that players give themselves (or take away) with the 🔔 button on the queue card in #pickup, so
// anyone can @ it when they want a game. No colour, so names keep their club colour.
// Remembered in the store's meta as pickupPingRole = roleId.
// io: discord-io.js roleIo.
export const PICKUP_PING_ROLE = '🔔 Pickup';

export class PickupPing {
  constructor({ io, store, log = console }) {
    Object.assign(this, { io, store, log });
  }

  // The role's id, making it if it's missing (or was deleted).
  async roleId() {
    const saved = this.store.getMeta('pickupPingRole') ?? null;
    const roles = await this.io.roles();
    if (saved && roles.has(saved)) return saved;
    const same = [...roles].find(([, r]) => r.name === PICKUP_PING_ROLE);
    const id = same ? same[0] : await this.io.createRole({ name: PICKUP_PING_ROLE, color: 0, hoist: false, mentionable: true });
    await this.store.setMeta('pickupPingRole', id);
    if (!same) this.log.info?.(`[pickup ping] made the ${PICKUP_PING_ROLE} role`);
    return id;
  }

  // The 🔔 button: gives the role, or takes it away if they already have it.
  async toggle(userId) {
    const id = await this.roleId();
    const has = await this.io.memberRoles(userId);
    if (!has) return { ephemeral: 'You need to be in the server for that.' };
    if (has.has(id)) {
      await this.io.removeRole(userId, id);
      return { ephemeral: `🔕 Removed **${PICKUP_PING_ROLE}**. You won’t be pinged for pickup any more.` };
    }
    await this.io.addRole(userId, id);
    return { ephemeral: `🔔 You’ve got **${PICKUP_PING_ROLE}**! You’ll be pinged when someone wants a game. Want one yourself? Ping <@&${id}> in the pickup chat. Press the button again to stop.` };
  }
}

// The Discord side of `io` (see pickup.js): posting messages, making and removing the locked
// voice channels, and moving people. Also checks the bot has the permissions it needs and tidies
// up ready-up channels left over from a crash.
import { ChannelType, OverwriteType, PermissionFlagsBits as P } from 'discord.js';
import { LOBBY_PREFIX, CHAT_PREFIX } from './views.js';
import { VOICE_PREFIX as RANKED_VOICE_PREFIX, TEXT_PREFIX as RANKED_TEXT_PREFIX } from './ranked-views.js';

export async function setupDiscord(client, config, log = console) {
  const guild = await client.guilds.fetch(config.guildId).catch(() => null);
  if (!guild) throw new Error(`The bot isn't in the server GUILD_ID=${config.guildId}. Invite it first (BOT-SETUP.md, Part 2).`);
  const text = await guild.channels.fetch(config.pickupChannelId).catch(() => null);
  if (!text?.isTextBased()) throw new Error(`PICKUP_CHANNEL_ID (${config.pickupChannelId}) isn't a text channel in ${guild.name}.`);
  await guild.channels.fetch(); // fill the cache so channels can be found by name
  const me = await guild.members.fetchMe();

  const categoryId = config.teamCategoryId || text.parentId || null;
  const category = categoryId ? await guild.channels.fetch(categoryId).catch(() => null) : null;
  if (config.teamCategoryId && category?.type !== ChannelType.GuildCategory) {
    throw new Error(`TEAM_CATEGORY_ID (${config.teamCategoryId}) isn't a category in ${guild.name}.`);
  }

  // Admin roles that don't exist would make every locked channel fail, so leave them out.
  const adminRoles = config.adminRoleIds.filter((id) => {
    if (guild.roles.cache.has(id)) return true;
    log.warn(`⚠️  ADMIN_ROLE_IDS: there's no role ${id} in ${guild.name}, so it's ignored.`);
    return false;
  });

  const check = (where, perms, label) => {
    const have = where.permissionsFor ? where.permissionsFor(me) : me.permissions;
    const missing = perms.filter((p) => !have?.has(P[p]));
    if (missing.length) log.warn(`⚠️  The bot is missing ${missing.join(', ')} in ${label}. See BOT-SETUP.md, Part 3.`);
  };
  check(text, ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory'], `#${text.name}`);
  check(category ?? guild, ['ViewChannel', 'ManageChannels', 'Connect', 'MoveMembers'], category ? `the ${category.name} category` : 'the server');
  // Locked channels can only grant permissions the bot has server-wide.
  check(guild, ['ViewChannel', 'Connect'], 'its server role');
  if (config.clubRoles || config.statRoles) check(guild, ['ManageRoles'], 'its server role (needed for club and stat roles)');

  // Locked = everyone can see it, but only these players, admins and the bot can join.
  // roles: who else can get in (admins for pickup games, staff for 1v1s).
  const lockedOverwrites = (allow, roles = adminRoles) => [
    { id: guild.roles.everyone.id, type: OverwriteType.Role, deny: [P.Connect] },
    { id: me.id, type: OverwriteType.Member, allow: [P.ViewChannel, P.Connect] },
    ...roles.map((id) => ({ id, type: OverwriteType.Role, allow: [P.ViewChannel, P.Connect] })),
    ...allow.map((id) => ({ id, type: OverwriteType.Member, allow: [P.ViewChannel, P.Connect] })),
  ];
  // Locked chat = hidden from everyone except these players, admins and the bot.
  const TALK = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.SendMessagesInThreads, P.AttachFiles];
  const chatOverwrites = (allow, roles = adminRoles) => [
    { id: guild.roles.everyone.id, type: OverwriteType.Role, deny: [P.ViewChannel] },
    { id: me.id, type: OverwriteType.Member, allow: [...TALK, P.EmbedLinks, P.CreatePublicThreads, P.ManageThreads] },
    ...roles.map((id) => ({ id, type: OverwriteType.Role, allow: TALK })),
    ...allow.map((id) => ({ id, type: OverwriteType.Member, allow: TALK })),
  ];
  // Pickup results: a read-only channel next to #pickup (everyone reads, only the bot posts).
  if (config.pickupResults) {
    let results = config.pickupResultsChannelId ? await guild.channels.fetch(config.pickupResultsChannelId).catch(() => null) : null;
    if (config.pickupResultsChannelId && !results?.isTextBased()) log.warn(`⚠️  PICKUP_RESULTS_CHANNEL_ID (${config.pickupResultsChannelId}) wasn't found; using #pickup-results.`);
    if (!results?.isTextBased()) {
      results = guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name === 'pickup-results' && c.parentId === (text.parentId ?? null)) ?? null;
    }
    if (!results) {
      try {
        results = await guild.channels.create({
          name: 'pickup-results',
          type: ChannelType.GuildText,
          parent: text.parentId ?? undefined,
          topic: 'Every pickup game result: teams, winner and Elo changes. Posted by the bot.',
          permissionOverwrites: [
            { id: guild.roles.everyone.id, type: OverwriteType.Role, deny: [P.SendMessages, P.CreatePublicThreads, P.CreatePrivateThreads] },
            { id: me.id, type: OverwriteType.Member, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory] },
          ],
          reason: 'Pickup results',
        });
        log.info?.(`Made #pickup-results (id ${results.id}).`);
      } catch (err) {
        log.warn(`⚠️  Couldn't make #pickup-results (${err.message}); results stay in #${text.name}.`);
      }
    }
    if (results) {
      check(results, ['ViewChannel', 'SendMessages', 'EmbedLinks'], `#${results.name}`);
      config.pickupResultsChannelId = results.id;
    } else config.pickupResultsChannelId = '';
  } else config.pickupResultsChannelId = '';

  // Pickup chat: an ordinary channel next to #pickup where players talk (#pickup is bot-only).
  // It takes the category's permissions, so whoever can see #pickup can chat there.
  if (config.pickupChat) {
    let chat = config.pickupChatChannelId ? await guild.channels.fetch(config.pickupChatChannelId).catch(() => null) : null;
    if (config.pickupChatChannelId && !chat?.isTextBased()) log.warn(`⚠️  PICKUP_CHAT_CHANNEL_ID (${config.pickupChatChannelId}) wasn't found; using #pickup-chat.`);
    if (!chat?.isTextBased()) {
      chat = guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name === 'pickup-chat' && c.parentId === (text.parentId ?? null)) ?? null;
    }
    if (!chat) {
      try {
        chat = await guild.channels.create({
          name: 'pickup-chat',
          type: ChannelType.GuildText,
          parent: text.parentId ?? undefined,
          topic: 'Talk pickup: find players, call for one more, trash talk (nicely). Sign up in #pickup.',
          reason: 'Pickup chat',
        });
        // Just under #pickup.
        await chat.setPosition(text.position + 1).catch(() => {});
        log.info?.(`Made #pickup-chat (id ${chat.id}).`);
      } catch (err) {
        log.warn(`⚠️  Couldn't make #pickup-chat (${err.message}).`);
      }
    }
    config.pickupChatChannelId = chat?.id ?? '';
  } else config.pickupChatChannelId = '';

  const channelFor = async (channelId) => (channelId ? guild.channels.cache.get(channelId) ?? (await client.channels.fetch(channelId)) : text);

  const io = {
    async post(message, channelId) {
      return (await (await channelFor(channelId)).send(message)).id;
    },
    async edit(messageId, message, channelId) {
      await (await channelFor(channelId)).messages.edit(messageId, message);
    },
    async remove(messageId) {
      await text.messages.delete(messageId);
    },
    // The newest message in #pickup (to keep the queue card at the bottom).
    async latestMessageId() {
      const latest = await text.messages.fetch({ limit: 1, cache: false });
      return latest.first()?.id ?? null;
    },
    async createVoice(name, { allow = [], roles } = {}) {
      const channel = await guild.channels.create({
        name,
        type: ChannelType.GuildVoice,
        parent: category?.id,
        permissionOverwrites: lockedOverwrites(allow, roles),
        reason: 'Pickup game',
      });
      return channel.id;
    },
    async createText(name, { allow = [], roles } = {}) {
      const channel = await guild.channels.create({
        name,
        type: ChannelType.GuildText,
        parent: category?.id,
        permissionOverwrites: chatOverwrites(allow, roles),
        reason: 'Pickup match chat',
      });
      return channel.id;
    },
    async renameChannel(channelId, name) {
      await guild.channels.edit(channelId, { name, reason: 'Pickup game started' });
    },
    async deleteChannel(channelId) {
      await guild.channels.delete(channelId, 'Pickup game finished');
    },
    // Who's in a voice channel right now (user ids).
    async membersIn(channelId) {
      return [...guild.voiceStates.cache.filter((s) => s.channelId === channelId).keys()];
    },
    async channelSize(channelId) {
      if (!guild.channels.cache.has(channelId)) return -1;
      return guild.voiceStates.cache.filter((s) => s.channelId === channelId).size;
    },
    async move(userId, channelId) {
      if (!guild.voiceStates.cache.get(userId)?.channelId) return false;
      await guild.members.edit(userId, { channel: channelId });
      return true;
    },
  };

  // Ready-up channels left over from a crash or restart (nobody can be in a ready check after a
  // restart). Only voice channels in the bot's own category with the bot's name pattern.
  for (const channel of guild.channels.cache.values()) {
    const leftover = (channel.type === ChannelType.GuildVoice && channel.name.startsWith(LOBBY_PREFIX))
      || (channel.type === ChannelType.GuildText && channel.name.startsWith(CHAT_PREFIX))
      || (config.ranked && channel.type === ChannelType.GuildVoice && channel.name.startsWith(RANKED_VOICE_PREFIX))
      || (config.ranked && channel.type === ChannelType.GuildText && channel.name.startsWith(RANKED_TEXT_PREFIX));
    if (!leftover || channel.parentId !== (category?.id ?? null)) continue;
    await channel.delete('Leftover pickup ready-up channel').catch((err) => log.warn(`Couldn't delete ${channel.name}: ${err.message}`));
    log.info?.(`Removed a leftover ready-up channel (${channel.name}).`);
  }

  // Club roles (club-roles.js). Roles are made just under the bot's own role so their colour
  // shows; the bot can only manage roles below its own.
  const roleIo = {
    async roles() {
      const all = await guild.roles.fetch();
      return new Map(all.map((r) => [r.id, { name: r.name, color: r.colors?.primaryColor ?? r.color ?? 0, hoist: r.hoist, mentionable: r.mentionable }]));
    },
    // The server's boost features (ROLE_ICONS, ENHANCED_ROLE_COLORS...).
    async features() {
      return [...(guild.features ?? [])];
    },
    // color2: a gradient (needs ENHANCED_ROLE_COLORS); emoji: a role icon (needs ROLE_ICONS).
    async createRole({ name, color, color2, emoji, hoist, mentionable = false }) {
      const role = await guild.roles.create({ name, colors: { primaryColor: color, ...(color2 ? { secondaryColor: color2 } : {}) }, ...(emoji ? { unicodeEmoji: emoji } : {}), hoist, mentionable, permissions: [], reason: 'I<3JVO role' });
      const top = (await guild.members.fetchMe({ force: true })).roles.highest;
      await guild.roles.setPosition(role, Math.max(1, top.position - 1)).catch((err) => log.warn(`Couldn't move the ${name} role up: ${err.message}`));
      return role.id;
    },
    async editRole(roleId, { name, color, color2, emoji, hoist, clearIcon, mentionable }) {
      await guild.roles.edit(roleId, { name, ...(mentionable !== undefined ? { mentionable } : {}), colors: { primaryColor: color, ...(color2 ? { secondaryColor: color2 } : {}) }, ...(emoji ? { unicodeEmoji: emoji } : {}), ...(clearIcon ? { icon: null, unicodeEmoji: null } : {}), hoist, reason: 'I<3JVO role changed' });
    },
    // Put these roles in this order (first = highest), as one block where the highest of them is now.
    async orderRoles(roleIds) {
      const all = await guild.roles.fetch();
      const found = roleIds.map((id) => all.get(id)).filter(Boolean);
      if (!found.length) return;
      const top = Math.max(...found.map((r) => r.position));
      await guild.roles.setPositions(found.map((role, i) => ({ role, position: Math.max(1, top - i) })));
    },
    // Every role's position, and the position of the bot's own highest role.
    async positions() {
      const all = await guild.roles.fetch();
      const me = await guild.members.fetchMe({ force: true });
      return { roles: new Map(all.map((r) => [r.id, { position: r.position }])), botTop: me.roles.highest.position };
    },
    // Put these roles (first = highest) as one block directly under the bot's own role. Every role
    // under the bot is re-numbered in the same call (the rest keep their order), so the result is
    // exact even if something else moved roles in between.
    async raiseRoles(roleIds) {
      const all = await guild.roles.fetch();
      const top = (await guild.members.fetchMe({ force: true })).roles.highest.position;
      const first = roleIds.map((id) => all.get(id)).filter((r) => r && r.position < top);
      const firstIds = new Set(first.map((r) => r.id));
      const rest = [...all.values()].filter((r) => r.position < top && r.position > 0 && !firstIds.has(r.id))
        .sort((a, b) => b.position - a.position);
      const order = [...first, ...rest];
      const moves = order.map((role, i) => ({ role, position: top - 1 - i })).filter(({ role, position }) => position >= 1 && role.position !== position);
      if (moves.length) await guild.roles.setPositions(moves);
    },
    // Every member and their roles (needs the Server Members intent); null if it can't be read.
    async allMembers() {
      try {
        const out = [];
        let after;
        for (;;) {
          const page = await guild.members.list({ limit: 1000, ...(after ? { after } : {}) });
          for (const m of page.values()) if (!m.user.bot) out.push({ id: m.id, roles: new Set(m.roles.cache.keys()) });
          if (page.size < 1000) break;
          after = page.lastKey();
        }
        return out;
      } catch (err) {
        log.warn(`[role layout] couldn't read the member list (${err.message})`);
        return null;
      }
    },
    // A role icon picture (Buffer), or null to remove it. Needs ROLE_ICONS (boost level 2).
    async setRoleIcon(roleId, icon) {
      await guild.roles.edit(roleId, { icon: icon ?? null, reason: 'I<3JVO club logo' });
    },
    async deleteRole(roleId) {
      await guild.roles.delete(roleId, 'I<3JVO club no longer active');
    },
    async memberRoles(userId) {
      try {
        const member = await guild.members.fetch({ user: userId, force: true });
        return new Set(member.roles.cache.keys());
      } catch (err) {
        if (err.code === 10007 || err.code === 10013) return null; // not in this server
        throw err;
      }
    },
    async addRole(userId, roleId) {
      await guild.members.addRole({ user: userId, role: roleId, reason: 'I<3JVO club' });
    },
    async removeRole(userId, roleId) {
      await guild.members.removeRole({ user: userId, role: roleId, reason: 'I<3JVO club changed' });
    },
  };

  // ---------- 1v1 ranked (ranked.js) ----------
  let rankedIo = null;
  if (config.ranked) {
    const staffRoles = config.staffRoleIds.filter((id) => {
      if (guild.roles.cache.has(id)) return true;
      log.warn(`⚠️  STAFF_ROLE_IDS: there's no role ${id}, so it's ignored.`);
      return false;
    });
    config.staffRoleIds = staffRoles;
    if (!staffRoles.length) log.warn('⚠️  No staff role for 1v1 results: set STAFF_ROLE_IDS (only server admins will see the results channel).');
    const findOrMake = async (configured, name, overwrites) => {
      if (configured) {
        const ch = await guild.channels.fetch(configured).catch(() => null);
        if (ch?.isTextBased()) return ch;
        log.warn(`⚠️  Channel ${configured} for ${name} wasn't found; making #${name}.`);
      }
      const found = guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name === name && c.parentId === (category?.id ?? null));
      if (found) return found;
      const made = await guild.channels.create({ name, type: ChannelType.GuildText, parent: category?.id, permissionOverwrites: overwrites, reason: '1v1 ranked' });
      log.info?.(`Made #${name} (id ${made.id}).`);
      return made;
    };
    const BOT_POST = [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.AttachFiles, P.ReadMessageHistory];
    // The queue channel: everyone sees it and presses the buttons; only the bot posts.
    const queueChannel = await findOrMake(config.rankedChannelId, '1v1-queue', [
      { id: guild.roles.everyone.id, type: OverwriteType.Role, deny: [P.SendMessages] },
      { id: me.id, type: OverwriteType.Member, allow: BOT_POST },
    ]);
    // The results channel: staff only.
    const resultsChannel = await findOrMake(config.rankedResultsChannelId, '1v1-results', [
      { id: guild.roles.everyone.id, type: OverwriteType.Role, deny: [P.ViewChannel] },
      { id: me.id, type: OverwriteType.Member, allow: BOT_POST },
      ...staffRoles.map((id) => ({ id, type: OverwriteType.Role, allow: [P.ViewChannel, P.ReadMessageHistory, P.SendMessages] })),
    ]);
    config.rankedChannelId = queueChannel.id;
    config.rankedResultsChannelId = resultsChannel.id;
    rankedIo = {
      async post(message, channelId, files = []) {
        const out = files.length ? { ...message, files: files.map((f) => ({ attachment: f.data, name: f.name })) } : message;
        return (await (await channelFor(channelId)).send(out)).id;
      },
      edit: io.edit,
      async remove(messageId, channelId) {
        await (await channelFor(channelId)).messages.delete(messageId);
      },
      createVoice: io.createVoice,
      createText: io.createText,
      async createThread(channelId, name) {
        const parent = await channelFor(channelId);
        const thread = await parent.threads.create({ name, autoArchiveDuration: 1440, type: ChannelType.PublicThread, reason: '1v1 result thread' });
        return thread.id;
      },
      async deleteChannel(channelId) {
        const ch = guild.channels.cache.get(channelId) ?? (await client.channels.fetch(channelId).catch(() => null));
        if (ch) await ch.delete('1v1 fixture finished');
      },
      async where(userId) {
        return guild.voiceStates.cache.get(userId)?.channelId ?? null;
      },
      async download(url) {
        const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
        if (!res.ok) throw new Error(`download failed (${res.status})`);
        const data = Buffer.from(await res.arrayBuffer());
        if (data.length > 10 * 1024 * 1024) throw new Error('screenshot over 10 MB');
        return data;
      },
    };
  }

  // ---------- Match threads (matches.js) ----------
  // One text channel (MATCH_CHANNEL_ID, or #match-threads made in the bot's category) where the
  // bot starts a public thread per match. Everyone can read and talk in the threads; only the bot
  // posts in the channel itself.
  let matchIo = null;
  if (config.matchThreads) {
    // With the #matches forum there, the old text channel isn't made again (it used to be made and
    // deleted on every start). An existing one is still used until its last thread closes.
    const channelsNow = config.matchForum ? await guild.channels.fetch().catch(() => guild.channels.cache) : null;
    const hasForum = Boolean(channelsNow?.some((c) => c?.type === ChannelType.GuildForum && (c.name === 'matches' || c.id === config.matchForumId)));
    let channel = config.matchChannelId ? await guild.channels.fetch(config.matchChannelId).catch(() => null) : null;
    if (config.matchChannelId && !channel?.isTextBased()) log.warn(`⚠️  MATCH_CHANNEL_ID (${config.matchChannelId}) isn't a text channel; making #match-threads.`);
    if (!channel?.isTextBased() || channel.type !== ChannelType.GuildText) {
      channel = guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name === 'match-threads')
        ?? (hasForum ? null : await guild.channels.create({
          name: 'match-threads',
          type: ChannelType.GuildText,
          parent: category?.id,
          topic: 'A thread for every I<3JVO match: vote on the score and post your screenshots there.',
          permissionOverwrites: [
            { id: guild.roles.everyone.id, type: OverwriteType.Role, deny: [P.SendMessages, P.CreatePublicThreads, P.CreatePrivateThreads], allow: [P.SendMessagesInThreads] },
            { id: me.id, type: OverwriteType.Member, allow: [P.ViewChannel, P.SendMessages, P.SendMessagesInThreads, P.EmbedLinks, P.AttachFiles, P.ReadMessageHistory, P.CreatePublicThreads, P.ManageThreads, P.MentionEveryone] },
          ],
          reason: 'I<3JVO match threads',
        }));
    }
    if (channel) check(channel, ['ViewChannel', 'SendMessages', 'SendMessagesInThreads', 'CreatePublicThreads', 'ManageThreads', 'EmbedLinks', 'AttachFiles'], `#${channel.name}`);
    // Since 2026-11-21 new matches are posts in a forum channel (#matches, next to the old
    // #match-threads), each with a status tag; MATCH_FORUM=0 keeps plain threads. Threads already
    // started in the old channel carry on there (everything else goes by thread id).
    const TAGS = [['live', 'Live', '🟢'], ['scored', 'Score in', '✅'], ['stats', 'Needs stats', '📸'], ['done', 'Done', '🏁'], ['event', 'Event', '📢']];
    const tagDef = ([, name, emoji]) => ({ name, emoji: { id: null, name: emoji }, moderated: true });
    let forum = null;
    if (config.matchForum) {
      const all = await guild.channels.fetch().catch(() => guild.channels.cache);
      forum = (config.matchForumId ? await guild.channels.fetch(config.matchForumId).catch(() => null) : null)
        ?? all.find((c) => c?.type === ChannelType.GuildForum && c.name === 'matches') ?? null;
      try {
        if (!forum) {
          forum = await guild.channels.create({
            name: 'matches',
            type: ChannelType.GuildForum,
            parent: channel?.parentId ?? category?.id,
            topic: 'One post per I<3JVO match: report the score with the buttons and post your end-of-match screenshot. Each event has a 📢 post for check-in and reminders.',
            availableTags: TAGS.map(tagDef),
            permissionOverwrites: [
              { id: guild.roles.everyone.id, type: OverwriteType.Role, deny: [P.SendMessages, P.CreatePublicThreads, P.CreatePrivateThreads], allow: [P.SendMessagesInThreads, P.AttachFiles, P.AddReactions, P.ReadMessageHistory] },
              { id: me.id, type: OverwriteType.Member, allow: [P.ViewChannel, P.SendMessages, P.SendMessagesInThreads, P.EmbedLinks, P.AttachFiles, P.ReadMessageHistory, P.CreatePublicThreads, P.ManageThreads, P.MentionEveryone] },
            ],
            reason: 'I<3JVO match posts',
          });
          if (channel?.position != null) await forum.setPosition(channel.position).catch(() => {});
          log.info?.(`Made the #matches forum (id ${forum.id}).`);
        }
        const missing = TAGS.filter(([, name]) => !forum.availableTags.some((t) => t.name === name));
        if (missing.length) await forum.setAvailableTags([...forum.availableTags, ...missing.map(tagDef)]);
        check(forum, ['ViewChannel', 'SendMessages', 'SendMessagesInThreads', 'ManageThreads', 'EmbedLinks', 'AttachFiles'], `#${forum.name}`);
      } catch (err) {
        log.warn(`Could not set up the #matches forum (${err.message})${channel ? `; match threads stay in #${channel.name}` : ''}.`);
        if (channel) forum = null;
        else if (!forum) throw err;
      }
    }
    const tagId = (key) => { const name = TAGS.find(([k]) => k === key)?.[1]; return forum?.availableTags.find((t) => t.name === name)?.id ?? null; };
    matchIo = {
      guildId: guild.id,
      channelId: forum?.id ?? channel.id,
      forum: Boolean(forum),
      // A new match: a forum post whose first message is the card -> { threadId, messageId };
      // without a forum, a thread -> threadId (the card is posted after).
      async createThread(name, first = null, tag = 'live') {
        if (forum && first) {
          const t = tagId(tag);
          const post = await forum.threads.create({ name, message: first, autoArchiveDuration: 1440, ...(t ? { appliedTags: [t] } : {}), reason: 'I<3JVO match post' });
          return { threadId: post.id, messageId: post.id };
        }
        const thread = await channel.threads.create({ name, autoArchiveDuration: 1440, type: ChannelType.PublicThread, reason: 'I<3JVO match thread' });
        return thread.id;
      },
      // The status tag of a forum post (nothing for plain threads).
      async setTag(threadId, key) {
        if (!forum) return;
        const t = tagId(key);
        if (!t) return;
        const thread = await channelFor(threadId).catch(() => null);
        if (!thread || thread.parentId !== forum.id) return;
        if (thread.archived) await thread.setArchived(false).catch(() => {});
        await thread.setAppliedTags([t]);
      },
      async post(message, threadId, files = []) {
        const out = files.length ? { ...message, files: files.map((f) => ({ attachment: f.data, name: f.name })) } : message;
        return (await (await channelFor(threadId)).send(out)).id;
      },
      // files: replace the message's attachments with these (none given = leave them as they are).
      async edit(messageId, message, threadId, files = []) {
        const thread = await channelFor(threadId);
        if (thread.archived && !thread.locked) await thread.setArchived(false).catch(() => {});
        const out = files.length ? { ...message, attachments: [], files: files.map((f) => ({ attachment: f.data, name: f.name })) } : message;
        await thread.messages.edit(messageId, out);
      },
      // A poll's votes: { ended, votes: [n per answer, in order] } (after-event.js).
      async pollVotes(threadId, messageId) {
        const poll = (await (await channelFor(threadId)).messages.fetch({ message: messageId, force: true })).poll;
        if (!poll) return null;
        return { ended: Boolean(poll.resultsFinalized), votes: [...poll.answers.values()].sort((x, y) => x.id - y.id).map((a) => a.voteCount) };
      },
      async deleteThread(threadId) {
        const thread = await channelFor(threadId).catch(() => null);
        if (thread) await thread.delete('Cleared from the I<3JVO bot panel');
      },
      async close(threadId) {
        const thread = await channelFor(threadId).catch(() => null);
        if (!thread) return;
        if (forum && thread.parentId === forum.id) { const t = tagId('done'); if (t) await thread.setAppliedTags([t]).catch(() => {}); }
        await thread.setLocked(true, 'Match finished');
        await thread.setArchived(true, 'Match finished');
      },
      // Pictures players posted in a thread (not the bot's own), newest first:
      // [{ url, name, contentType, authorId, messageId }]. Empty without the Message Content switch.
      async threadImages(threadId) {
        const thread = await channelFor(threadId);
        const messages = await thread.messages.fetch({ limit: 100 });
        return [...messages.values()]
          .filter((msg) => !msg.author?.bot)
          .sort((x, y) => y.createdTimestamp - x.createdTimestamp)
          .flatMap((msg) => [...msg.attachments.values()]
            .filter((a) => /^image\/(png|jpeg|webp|gif)$/.test(a.contentType ?? ''))
            .map((a) => ({ url: a.url, name: a.name, contentType: a.contentType, width: a.width ?? null, height: a.height ?? null, authorId: msg.author.id, messageId: msg.id })));
      },
      // The old #match-threads text channel, once the forum has taken over (owner asked, 2026-11-21).
      oldChannelId: forum && channel ? channel.id : null,
      async deleteOldChannel() {
        if (!forum || channel?.type !== ChannelType.GuildText) return false;
        await channel.delete('Match threads moved to the #matches forum');
        return true;
      },
      async reopen(threadId) {
        const thread = await channelFor(threadId);
        await thread.setArchived(false, 'Asking who’s who for the stats');
        await thread.setLocked(false, 'Asking who’s who for the stats');
      },
      async download(url) {
        const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
        if (!res.ok) throw new Error(`download failed (${res.status})`);
        const data = Buffer.from(await res.arrayBuffer());
        if (data.length > 10 * 1024 * 1024) throw new Error('screenshot over 10 MB');
        return data;
      },
    };
  }

  // Community characters (characters.js): read #in-game-characters, react, and check staff.
  const charIo = {
    // The channel's id: CHARACTERS_CHANNEL_ID, else the text channel named CHARACTERS_CHANNEL.
    channelId() {
      if (config.charactersChannelId) return config.charactersChannelId;
      return guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name === config.charactersChannel)?.id ?? null;
    },
    // Every post, newest first: [{ id, authorId, authorName, postedAt, images: [{ url, contentType, width, height }], crossedBy: [userIds] }]
    // crossedBy: who reacted ❌. Throws if the history couldn't be read in full.
    async posts(channelId) {
      const channel = await client.channels.fetch(channelId);
      const out = [];
      let before;
      for (;;) {
        const page = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
        for (const msg of page.values()) {
          const cross = msg.reactions.cache.find((r) => r.emoji.name === '❌');
          const crossedBy = cross ? [...(await cross.users.fetch()).keys()] : [];
          out.push({
            id: msg.id,
            authorId: msg.author?.id ?? null,
            authorName: msg.member?.displayName ?? msg.author?.globalName ?? msg.author?.username ?? null,
            postedAt: msg.createdTimestamp,
            bot: Boolean(msg.author?.bot),
            images: [...msg.attachments.values()].map((a) => ({ url: a.url, contentType: a.contentType ?? '', width: a.width ?? null, height: a.height ?? null })),
            crossedBy,
          });
        }
        if (page.size < 100) break;
        before = page.last().id;
      }
      return out;
    },
    async react(channelId, messageId, emoji) {
      const channel = await client.channels.fetch(channelId);
      const msg = await channel.messages.fetch(messageId);
      await msg.react(emoji);
    },
    // Takes the bot's own reaction off a post.
    async unreact(channelId, messageId, emoji) {
      const channel = await client.channels.fetch(channelId);
      const msg = await channel.messages.fetch(messageId);
      await msg.reactions.cache.find((r) => r.emoji.name === emoji)?.users.remove(client.user.id);
    },
    // Staff for removing characters: Manage Server, or one of ADMIN_ROLE_IDS / STAFF_ROLE_IDS.
    async isStaff(userId) {
      const member = await guild.members.fetch(userId).catch(() => null);
      if (!member) return false;
      if (member.permissions.has(P.ManageGuild)) return true;
      return member.roles.cache.some((r) => config.adminRoleIds.includes(r.id) || config.staffRoleIds.includes(r.id));
    },
    async download(url) {
      const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`download failed (${res.status})`);
      const data = Buffer.from(await res.arrayBuffer());
      if (data.length > 15 * 1024 * 1024) throw new Error('picture over 15 MB');
      return data;
    },
  };

  // Site admins from the Staff role (staff-admins.js): who has a STAFF_ROLE_IDS role right now.
  // Reading the member list needs the Server Members intent switched on (welcomes need it too);
  // without it this returns null and nothing changes.
  const staffIo = {
    async staffMembers() {
      if (!config.staffRoleIds.length) return null;
      try {
        const out = [];
        let after;
        for (;;) {
          const page = await guild.members.list({ limit: 1000, ...(after ? { after } : {}) });
          for (const m of page.values()) {
            if (!m.user.bot && config.staffRoleIds.some((id) => m.roles.cache.has(id))) out.push({ id: m.id, name: m.displayName });
          }
          if (page.size < 1000) break;
          after = page.lastKey();
        }
        return out;
      } catch (err) {
        log.warn(`[staff admins] couldn't read the member list (${err.message}). Is "Server Members Intent" on?`);
        return null;
      }
    },
  };

  // #transfer-news (transfer-hub.js; was #transfer-hub, renamed on start): read-only news of every club move. Everyone can read and
  // react; only the bot posts. Made next to the site channel (#i-love-jvowebapp) if missing.
  let transferChannel = null;
  if (config.transferHub) {
    transferChannel = config.transferHubChannelId ? await guild.channels.fetch(config.transferHubChannelId).catch(() => null) : null;
    if (config.transferHubChannelId && !transferChannel?.isTextBased()) log.warn(`⚠️  TRANSFER_HUB_CHANNEL_ID (${config.transferHubChannelId}) wasn't found; using #transfer-news.`);
    const all = await guild.channels.fetch().catch(() => guild.channels.cache);
    if (!transferChannel?.isTextBased()) transferChannel = all.find((c) => c?.type === ChannelType.GuildText && (c.name === 'transfer-news' || c.name === 'transfer-hub')) ?? null;
    if (transferChannel?.name === 'transfer-hub') {
      await transferChannel.setName('transfer-news', 'Renamed to #transfer-news').then(() => log.info?.('Renamed #transfer-hub to #transfer-news.'), (err) => log.warn(`Couldn't rename #transfer-hub: ${err.message}`));
    }
    if (!transferChannel) {
      const near = all.find((c) => c?.type === ChannelType.GuildText && c.name === 'i-love-jvowebapp') ?? null;
      try {
        transferChannel = await guild.channels.create({
          name: 'transfer-news',
          type: ChannelType.GuildText,
          parent: near?.parentId ?? undefined,
          topic: 'Every club move on I<3JVO, live from the site: signings, departures, releases, new clubs. React away!',
          permissionOverwrites: [
            { id: guild.roles.everyone.id, type: OverwriteType.Role, allow: [P.AddReactions, P.ReadMessageHistory], deny: [P.SendMessages, P.SendMessagesInThreads, P.CreatePublicThreads, P.CreatePrivateThreads, P.AttachFiles, P.EmbedLinks, P.UseExternalStickers, P.SendVoiceMessages, P.SendPolls] },
            { id: me.id, type: OverwriteType.Member, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory, P.AddReactions] },
          ],
          reason: 'Transfer news from the site',
        });
        if (near) await transferChannel.setPosition(near.position + 1).catch(() => {});
        log.info?.(`Made #transfer-news (id ${transferChannel.id}).`);
      } catch (err) {
        log.warn(`⚠️  Couldn't make #transfer-news (${err.message}).`);
        transferChannel = null;
      }
    }
    if (transferChannel) check(transferChannel, ['ViewChannel', 'SendMessages', 'EmbedLinks'], `#${transferChannel.name}`);
  }
  const transferIo = transferChannel ? { post: (body) => transferChannel.send(body) } : null;

  // #staff-desk (staff-desk.js): quick admin jobs with ✅ / ❌ buttons. Only staff (STAFF_ROLE_IDS /
  // ADMIN_ROLE_IDS) and the bot can see it. Made in the Staff category (next to #staff-chat).
  let deskChannel = null;
  if (config.staffDesk && config.staffRoleIds.length) {
    const all = await guild.channels.fetch().catch(() => guild.channels.cache);
    deskChannel = (config.staffDeskChannelId ? await guild.channels.fetch(config.staffDeskChannelId).catch(() => null) : null)
      ?? all.find((c) => c?.type === ChannelType.GuildText && c.name === 'staff-desk') ?? null;
    if (!deskChannel) {
      const staffChat = all.find((c) => c?.type === ChannelType.GuildText && c.name === 'staff-chat') ?? null;
      const staffCat = staffChat?.parentId ?? all.find((c) => c?.type === ChannelType.GuildCategory && /^staff$/i.test(c.name))?.id;
      const roles = [...new Set([...config.staffRoleIds, ...config.adminRoleIds])];
      try {
        deskChannel = await guild.channels.create({
          name: 'staff-desk',
          type: ChannelType.GuildText,
          parent: staffCat ?? undefined,
          topic: 'Quick admin jobs from the site: new clubs, characters, result fixes, stats to check. ✅ / ❌ right here.',
          permissionOverwrites: [
            { id: guild.roles.everyone.id, type: OverwriteType.Role, deny: [P.ViewChannel] },
            ...roles.map((id) => ({ id, type: OverwriteType.Role, allow: [P.ViewChannel, P.ReadMessageHistory] })),
            { id: me.id, type: OverwriteType.Member, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory, P.ManageMessages] },
          ],
          reason: 'Staff desk',
        });
        log.info?.(`Made #staff-desk (id ${deskChannel.id}).`);
      } catch (err) {
        log.warn(`⚠️  Couldn't make #staff-desk (${err.message}).`);
        deskChannel = null;
      }
    }
    if (deskChannel) check(deskChannel, ['ViewChannel', 'SendMessages', 'EmbedLinks'], `#${deskChannel.name}`);
  }
  const deskIo = deskChannel ? {
    post: async (body) => (await deskChannel.send(body)).id,
    edit: async (id, body) => (await deskChannel.messages.fetch(id)).edit(body),
    remove: async (id) => (await deskChannel.messages.fetch(id)).delete(),
  } : null;

  return { guild, text, category, io, roleIo, rankedIo, matchIo, charIo, staffIo, transferIo, deskIo };
}

// Admins: anyone with Manage Server, or one of ADMIN_ROLE_IDS.
export function isAdmin(interaction, config) {
  if (interaction.memberPermissions?.has(P.ManageGuild)) return true;
  const roles = interaction.member?.roles;
  const ids = Array.isArray(roles) ? roles : [...(roles?.cache?.keys() ?? [])];
  return ids.some((id) => config.adminRoleIds.includes(id));
}

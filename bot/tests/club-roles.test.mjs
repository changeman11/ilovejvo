import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eligibleClubs, colorNumber, planRoles, wantedClub, planMembers, wantedCaptains, planCaptains, clubColor, BLACK_STAND_IN, clubsNeedRaising } from '../src/logic/club-roles.js';
import { ClubRoles } from '../src/club-roles.js';
import { FileStore } from '../src/store/file-store.js';

const A = '111111111111111111';
const B = '222222222222222222';
const C = '333333333333333333';
const D = '444444444444444444';

test('only approved, non-mix clubs with a name get a role; colours read from the site', () => {
  const teams = new Map([
    ['reef', { name: 'Reef Raiders', colors: { primary: '#1438d8' }, status: 'approved' }],
    ['old', { name: 'Old Club', colors: { primary: 'red' } }],
    ['pend', { name: 'Pending FC', status: 'pending' }],
    ['gone', { name: 'Gone', status: 'disbanded' }],
    ['mix', { name: 'Mix 1', mix: true, status: 'approved' }],
    ['blank', { name: '  ' }],
  ]);
  const clubs = eligibleClubs(teams);
  assert.deepEqual([...clubs.keys()], ['reef', 'old']);
  assert.deepEqual(clubs.get('reef'), { name: 'Reef Raiders', color: 0x1438d8 });
  assert.equal(clubs.get('old').color, 0, 'not a hex colour: no colour');
  assert.equal(colorNumber('ffe200'), 0xffe200);
});

test('roles: make missing ones, fix changed ones, delete ones for clubs that are gone', () => {
  const clubs = new Map([
    ['reef', { name: 'Reef Raiders', color: 1 }],
    ['tide', { name: 'Tasman Tide', color: 2 }],
    ['new', { name: 'New Club', color: 3 }],
  ]);
  const roleMap = { reef: 'r1', tide: 'r2', gone: 'r3' };
  const existing = new Map([
    ['r1', { name: 'Reef Raiders', color: 1, hoist: true }],
    ['r2', { name: 'Tasman Tide (old name)', color: 2, hoist: true }],
    ['r3', { name: 'Gone', color: 0, hoist: true }],
  ]);
  const plan = planRoles({ clubs, roleMap, existing, hoist: true });
  assert.deepEqual(plan.create, ['new']);
  assert.deepEqual(plan.update, [{ teamId: 'tide', roleId: 'r2', name: 'Tasman Tide', color: 2 }]);
  assert.deepEqual(plan.remove, [{ teamId: 'gone', roleId: 'r3' }]);
});

test('members: right club role added, old club roles removed, other roles never touched', () => {
  const clubs = new Map([['reef', {}], ['tide', {}]]);
  const players = [
    { discordId: A, teamId: 'reef' },
    { discordId: B, teamId: 'tide' },
    { discordId: C, teamId: null },
    { discordId: 'not-an-id', teamId: 'reef' },
    { discordId: D, teamId: 'pending-club' },
  ];
  const want = wantedClub(players, clubs);
  assert.deepEqual([...want], [[A, 'reef'], [B, 'tide'], [C, null], [D, null]]);
  const roleMap = { reef: 'r1', tide: 'r2' };
  const memberRoles = new Map([
    [A, new Set(['mod'])],
    [B, new Set(['r1', 'r2'])],
    [C, new Set(['r2', 'mod'])],
    [D, null],
  ]);
  const plan = planMembers({ want, roleMap, memberRoles });
  assert.deepEqual(plan.add, [{ userId: A, roleId: 'r1' }]);
  assert.deepEqual(plan.remove, [{ userId: B, roleId: 'r1' }, { userId: C, roleId: 'r2' }]);
});

test('captains: each club’s manager (still in the club) gets the captain role, nobody else', () => {
  const teams = new Map([
    ['reef', { managerPlayerId: 'dA' }],
    ['tide', { managerUid: 'discord:B' }],
    ['pend', { managerPlayerId: 'dC' }],
  ]);
  const clubs = new Map([['reef', {}], ['tide', {}]]);
  const players = [
    { id: 'dA', discordId: A, teamId: 'reef' },
    { id: 'dB', discordId: B, teamId: 'tide', uid: 'discord:B' },
    { id: 'dC', discordId: C, teamId: 'pend' }, // club not approved
    { id: 'dD', discordId: D, teamId: 'reef' }, // a player, not the captain
  ];
  const want = wantedCaptains(players, teams, clubs);
  assert.deepEqual([...want].sort(), [A, B].sort());
  const plan = planCaptains({ want, roleId: 'cap', memberRoles: new Map([[A, new Set()], [B, new Set(['cap'])], [D, new Set(['cap'])], [C, null]]) });
  assert.deepEqual(plan, { add: [A], remove: [D] });
});

// ---------- the whole thing, with a pretend Discord and a pretend site ----------
class FakeDiscord {
  roleList = new Map([['mod', { name: 'Mod', color: 5, hoist: false }]]);
  members = new Map([[A, new Set(['mod'])], [B, new Set()], [C, new Set()]]); // D isn't in the server
  n = 0;
  async roles() { return new Map(this.roleList); }
  async createRole(r) { const id = `role${++this.n}`; this.roleList.set(id, { ...r }); return id; }
  async editRole(id, r) { this.roleList.set(id, { ...r }); }
  async deleteRole(id) { this.roleList.delete(id); for (const s of this.members.values()) s.delete(id); }
  async memberRoles(id) { return this.members.has(id) ? new Set(this.members.get(id)) : null; }
  async addRole(id, r) { this.members.get(id).add(r); }
  async removeRole(id, r) { this.members.get(id).delete(r); }
  roleNamed(name) { return [...this.roleList].find(([, r]) => r.name === name)?.[0]; }
}

class FakeSite {
  docs = {
    teams: new Map([
      ['reef', { name: 'Reef Raiders', colors: { primary: '#1438d8' }, status: 'approved', updatedAt: 1 }],
      ['tide', { name: 'Tasman Tide', colors: { primary: '#16b3a3' }, status: 'approved', updatedAt: 1 }],
    ]),
    players: new Map([
      ['dA', { discordId: A, teamId: 'reef', updatedAt: 1 }],
      ['dB', { discordId: B, teamId: 'tide', updatedAt: 1 }],
      ['dC', { discordId: C, teamId: null, updatedAt: 1 }],
      ['dD', { discordId: D, teamId: 'reef', updatedAt: 1 }],
    ]),
  };
  async list(c) { return [...this.docs[c]].map(([id, data]) => ({ id, data })); }
  async changedSince(c, ms) { return (await this.list(c)).filter((d) => d.data.updatedAt > ms); }
}

test('club roles end to end: made, coloured, grouped, given, moved and cleaned up', async () => {
  let t = 10_000_000;
  const discord = new FakeDiscord();
  const site = new FakeSite();
  const store = new FileStore();
  const roles = new ClubRoles({ io: discord, site, store, config: { clubRolesHoist: true, clubRolesMinutes: 5 }, log: { info() {}, warn() {}, error() {} }, now: () => t });

  const first = await roles.fullSync();
  assert.equal(first.created, 2);
  const reef = discord.roleNamed('Reef Raiders');
  const tide = discord.roleNamed('Tasman Tide');
  assert.deepEqual(discord.roleList.get(reef), { name: 'Reef Raiders', color: 0x1438d8, hoist: true, mentionable: true });
  assert.deepEqual([...discord.members.get(A)].sort(), ['mod', reef].sort(), 'other roles are kept');
  assert.deepEqual([...discord.members.get(B)], [tide]);
  assert.deepEqual([...discord.members.get(C)], []);
  assert.equal(first.notInServer, 1, "D isn't in the Discord server");
  assert.deepEqual(store.getMeta('clubRoles'), { reef, tide });

  // Nothing changed: a quick check does nothing.
  t = 10_002_000;
  assert.equal(await roles.quickSync(), null);

  // B moves from Tide to Reef; Tide renames itself.
  t = 10_300_000;
  site.docs.players.set('dB', { discordId: B, teamId: 'reef', updatedAt: 10_250_000 });
  site.docs.teams.set('tide', { name: 'Tasman Tide FC', colors: { primary: '#16b3a3' }, status: 'approved', updatedAt: 10_250_000 });
  const moved = await roles.quickSync();
  assert.equal(moved.updated, 1);
  assert.deepEqual([...discord.members.get(B)], [reef]);
  assert.equal(discord.roleList.get(tide).name, 'Tasman Tide FC');

  // Reef disbands: its role is deleted (and goes from everyone with it).
  t = 10_600_000;
  site.docs.teams.set('reef', { name: 'Reef Raiders', status: 'disbanded', updatedAt: 10_550_000 });
  const gone = await roles.quickSync();
  assert.equal(gone.deleted, 1);
  assert.ok(!discord.roleList.has(reef));
  assert.deepEqual([...discord.members.get(A)], ['mod']);
  assert.deepEqual(store.getMeta('clubRoles'), { tide });

  // Someone deletes the Tide role by hand: the next full check makes it again and gives it back.
  discord.members.get(C).clear();
  site.docs.players.set('dC', { discordId: C, teamId: 'tide', updatedAt: 1 });
  await discord.deleteRole(tide);
  const again = await roles.fullSync();
  assert.equal(again.created, 1);
  assert.deepEqual([...discord.members.get(C)], [discord.roleNamed('Tasman Tide FC')]);
});

test('captain role end to end: made once, follows a hand-over', async () => {
  const discord = new FakeDiscord();
  const site = new FakeSite();
  site.docs.teams.set('reef', { ...site.docs.teams.get('reef'), managerPlayerId: 'dA' });
  const store = new FileStore();
  const roles = new ClubRoles({ io: discord, site, store, config: { clubRolesHoist: true, clubRolesMinutes: 5, captainRoleName: 'Captain' }, log: { info() {}, warn() {}, error() {} }, now: () => 10_000_000 });
  await roles.fullSync();
  const cap = discord.roleNamed('Captain');
  assert.ok(cap, 'the captain role is made');
  assert.equal(store.getMeta('captainRole'), cap);
  assert.deepEqual(discord.roleList.get(cap), { name: 'Captain', color: 0xffe200, hoist: false, mentionable: true });
  assert.ok(discord.members.get(A).has(cap));
  assert.ok(!discord.members.get(B).has(cap), 'Tide has no manager listed');

  // A hands Reef over to B (B joins Reef); the role moves with it.
  site.docs.players.set('dB', { discordId: B, teamId: 'reef', updatedAt: 1 });
  site.docs.teams.set('reef', { ...site.docs.teams.get('reef'), managerPlayerId: 'dB' });
  await roles.fullSync();
  assert.ok(!discord.members.get(A).has(cap));
  assert.ok(discord.members.get(B).has(cap));
  assert.equal([...discord.roleList.values()].filter((r) => r.name === 'Captain').length, 1, 'still only one captain role');
});

test('club colours: black shows as dark grey (Discord reads #000000 as none); no colour = theme colour; logo kept', () => {
  const clubs = eligibleClubs(new Map([
    ['black', { name: 'Black', colors: { primary: '#000000' } }],
    ['themed', { name: 'Themed', theme: '#ff6190' }],
    ['logo', { name: 'Logo', colors: { primary: '#123456' }, logoPath: 'teams/logo/logo/a.webp' }],
  ]));
  assert.equal(clubs.get('black').color, BLACK_STAND_IN);
  assert.equal(clubs.get('themed').color, 0xff6190);
  assert.equal(clubs.get('logo').logo, 'teams/logo/logo/a.webp');
  assert.equal(clubColor('nope'), 0);
});

test('club roles are raised to one block right under the bot, so names show the club colour', async () => {
  const at = (pairs) => new Map(pairs.map(([id, position]) => [id, { position }]));
  assert.equal(clubsNeedRaising(at([['a', 61], ['b', 60]]), ['a', 'b'], 62), false);
  assert.equal(clubsNeedRaising(at([['a', 61], ['b', 28]]), ['a', 'b'], 62), true, 'an award role in between');
  // End to end: the runner moves them, keeping their order, and sets logos only with role icons.
  const roleList = new Map([['ra', { name: 'A', color: 1, hoist: true }], ['rb', { name: 'B', color: 2, hoist: true }]]);
  const pos = { ra: 40, rb: 61 };
  let raised = null;
  const icons = [];
  const io = {
    async roles() { return new Map(roleList); },
    async positions() { return { roles: new Map(Object.entries(pos).map(([k, p]) => [k, { position: p }])), botTop: 62 }; },
    async raiseRoles(ids) { raised = ids; },
    async features() { return ['ROLE_ICONS']; },
    async setRoleIcon(rid, icon) { icons.push([rid, String(icon)]); },
    async memberRoles() { return null; },
  };
  const store = new FileStore();
  await store.setMeta('clubRoles', { a: 'ra', b: 'rb' });
  const roles = new ClubRoles({ io, site: {}, store, config: { clubRolesHoist: true }, log: { info() {}, warn() {}, error() {} }, logoIcon: async (p) => `png:${p}` });
  roles.teams = new Map([['a', { name: 'A', colors: { primary: '#000001' }, logoPath: 'teams/a/logo/x.png' }], ['b', { name: 'B', colors: { primary: '#000002' } }]]);
  await roles.apply([]);
  assert.deepEqual(raised, ['rb', 'ra']);
  assert.deepEqual(icons, [['ra', 'png:teams/a/logo/x.png']]);
  icons.length = 0;
  await roles.apply([]);
  assert.deepEqual(icons, [], 'set once, until the logo changes');
});

test('club roles can be pinged: new ones are made pingable, older ones are switched on', async () => {
  const { ClubRoles } = await import('../src/club-roles.js');
  const roles = new Map([['old', { name: 'Old FC', color: 1, hoist: false, mentionable: false }]]);
  const meta = new Map([['clubRoles', { old: 'old' }]]);
  const io = {
    roles: async () => roles,
    createRole: async (r) => { roles.set('new', { ...r }); return 'new'; },
    editRole: async (id, r) => roles.set(id, { ...roles.get(id), ...r }),
    deleteRole: async () => {}, memberRoles: async () => new Set(), addRole: async () => {}, removeRole: async () => {},
  };
  const cr = new ClubRoles({ io, site: null, store: { getMeta: (k) => meta.get(k), setMeta: async (k, v) => meta.set(k, v) }, config: { clubRolesHoist: false }, log: { info() {}, warn() {} } });
  cr.teams = new Map([['old', { name: 'Old FC', status: 'approved', colors: { primary: '#000001' } }], ['new', { name: 'New FC', status: 'approved', colors: { primary: '#000002' } }]]);
  cr.players = new Map();
  await cr.apply([]);
  assert.equal(roles.get('old').mentionable, true);
  assert.equal(roles.get('new').mentionable, true);
});

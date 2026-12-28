// Checks firestore.rules for predictions and staff calls against the emulator, on this computer only:
//   firebase emulators:exec --only auth,firestore --project demo-jvo-hub "node scripts/rehearsal/predict-rules.mjs"
import { toFields } from '../../bot/src/store/firestore-rest.js';

const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts';
const DB = 'projects/demo-jvo-hub/databases/(default)/documents';
const FS = `http://127.0.0.1:8080/v1/${DB}`;
const MIN = 60000;
const iso = (ms) => ({ timestampValue: new Date(ms).toISOString() });
const post = (url, body, token) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
const put = async (path, data, extra = {}) => {
  const r = await fetch(`${FS}/${path}`, { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' }, body: JSON.stringify({ fields: { ...toFields(data), ...extra } }) });
  if (!r.ok) throw new Error(`${path}: ${await r.text()}`);
};
const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
async function signIn(discordId) {
  const now = Math.floor(Date.now() / 1000);
  const token = `${enc({ alg: 'none', typ: 'JWT' })}.${enc({ iss: 'dev', sub: 'dev', aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit', iat: now, exp: now + 3600, uid: `discord:${discordId}`, claims: { discordId } })}.`;
  return (await (await post(`${AUTH}:signInWithCustomToken?key=x`, { token, returnSecureToken: true })).json()).idToken;
}

await put('teams/a', { name: 'A' }); await put('teams/b', { name: 'B' }); await put('teams/c', { name: 'C' });
await put('players/fan', { displayName: 'Fan', uid: 'discord:1', teamId: null });
await put('players/pa', { displayName: 'Pa', uid: 'discord:2', teamId: 'a' });
const event = (extra = {}) => ({ title: 'E', type: 'tournament', status: 'upcoming', published: true, timeTbd: false, ...extra });
await put('events/soon', event(), { date: iso(Date.now() + 10 * MIN) });
await put('events/on', event(), { date: iso(Date.now() - 10 * MIN) });
await put('events/off', event({ predictions: false }), { date: iso(Date.now() + 10 * MIN) });
await put('events/draft', event({ published: false }), { date: iso(Date.now() + 10 * MIN) });
for (const e of ['soon', 'on', 'off', 'draft']) { await put(`events/${e}/fixtures/m1`, { homeTeamId: 'a', awayTeamId: 'b' }); await put(`events/${e}/fixtures/m2`, { homeTeamId: 'b', awayTeamId: 'c' }); }
await put('events/on/results/m2', { sets: [] });
await put('staffCalls/x', { note: 'private' });

const [fan, pa] = [await signIn('1'), await signIn('2')];
// The same save the site makes (player-data.js savePick): merged fields, server times.
function save(token, e, pid, uid, what, teamId, { late = false } = {}) {
  const clear = teamId === null;
  const where = what === 'champion' ? 'champion' : `picks.${what}`;
  const pick = { teamId: { stringValue: teamId }, ...(late ? { at: iso(Date.now() - 60 * MIN) } : {}) };
  const value = what === 'champion' ? { champion: { mapValue: { fields: pick } } } : { picks: { mapValue: { fields: { [what]: { mapValue: { fields: pick } } } } } };
  return post(`http://127.0.0.1:8080/v1/${DB}:commit`, { writes: [{
    update: { name: `${DB}/events/${e}/predictions/${pid}`, fields: { playerId: { stringValue: pid }, uid: { stringValue: uid }, last: { stringValue: what }, ...(clear ? {} : value) } },
    updateMask: { fieldPaths: ['playerId', 'uid', 'last', clear ? where : `${where}.teamId`, ...(late ? [`${where}.at`] : [])] },
    updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }, ...(late || clear ? [] : [{ fieldPath: `${where}.at`, setToServerValue: 'REQUEST_TIME' }])],
  }] }, token).then((r) => r.status);
}
const read = (path, token) => fetch(`${FS}/${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} }).then((r) => r.status);

let bad = 0;
const check = async (what, want, got) => { const g = await got; const ok = (g === 200) === want; if (!ok) bad++; console.log(ok ? 'ok ' : 'BAD', what, g); };
const F = 'discord:1';
await check('champion before the start', true, save(fan, 'soon', 'fan', F, 'champion', 'a'));
await check('changing the champion', true, save(fan, 'soon', 'fan', F, 'champion', 'b'));
await check('taking the champion back', true, save(fan, 'soon', 'fan', F, 'champion', null));
await check('picking a champion again', true, save(fan, 'soon', 'fan', F, 'champion', 'c'));
await check('a match before it opens', true, save(fan, 'soon', 'fan', F, 'm1', 'b'));
await check('changing that pick', true, save(fan, 'soon', 'fan', F, 'm1', 'a'));
await check('a second match, keeping the first', true, save(fan, 'soon', 'fan', F, 'm2', 'c'));
await check('taking a match pick back', true, save(fan, 'soon', 'fan', F, 'm2', null));
await check('taking somebody else’s champion back', false, save(pa, 'soon', 'fan', 'discord:2', 'champion', null));
await check('a team that isn’t playing', false, save(fan, 'soon', 'fan', F, 'm1', 'c'));
await check('a match that doesn’t exist', false, save(fan, 'soon', 'fan', F, 'zz', 'a'));
await check('a made-up time', false, save(fan, 'soon', 'fan', F, 'm1', 'b', { late: true }));
await check('own club’s match', false, save(pa, 'soon', 'pa', 'discord:2', 'm1', 'a'));
await check('another match, playing for a', true, save(pa, 'soon', 'pa', 'discord:2', 'm2', 'b'));
await check('somebody else’s picks', false, save(pa, 'soon', 'fan', 'discord:2', 'm2', 'b'));
await check('signed out', false, save(null, 'soon', 'fan', F, 'm1', 'b'));
await check('champion after the start', false, save(fan, 'on', 'fan', F, 'champion', 'a'));
await put('events/on/predictions/fan', { playerId: 'fan', uid: F, last: 'champion', champion: { teamId: 'a' }, picks: { m2: { teamId: 'b' } } });
await check('taking the champion back after the start', false, save(fan, 'on', 'fan', F, 'champion', null));
await check('taking back a match with its score in', false, save(fan, 'on', 'fan', F, 'm2', null));
await check('a match still to come, during the event', true, save(fan, 'on', 'fan', F, 'm1', 'a'));
await check('a match with its score in', false, save(fan, 'on', 'fan', F, 'm2', 'b'));
await check('predictions switched off', false, save(fan, 'off', 'fan', F, 'm1', 'a'));
await check('a draft event', false, save(fan, 'draft', 'fan', F, 'm1', 'a'));
await check('anyone can read predictions', true, read('events/soon/predictions/fan'));
await check('staff calls: signed out', false, read('staffCalls/x'));
await check('staff calls: a player', false, read('staffCalls/x', fan));
console.log(bad ? `${bad} BAD` : 'All good');
process.exit(bad ? 1 : 0);

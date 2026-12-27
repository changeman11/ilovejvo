// Admin tool for the AI assistant: reads and changes live site data as its OWN admin account
// (claude-admin@users.ilovejvo.com), so the owner never has to sign in or share a password.
//
// - The password lives only in tools/agent/.env (git-ignored), made by `setup`. Never print it.
// - Every change goes through firestore.rules like a normal admin save, with the updatedBy /
//   updatedAt stamp and an auditLog entry signed by this account (same as public/js/writes.js).
// - The owner turns it on/off by adding/deleting /admins/<uid> in the Firebase console.
//
// Usage (from the project folder):
//   node tools/agent/admin.mjs setup                      make the account (once), prints its uid
//   node tools/agent/admin.mjs whoami                     sign in and check admin access
//   node tools/agent/admin.mjs get <doc path>
//   node tools/agent/admin.mjs list <collection path>
//   node tools/agent/admin.mjs query <collection> <field> <json value>
//   node tools/agent/admin.mjs update <doc path> '<json>' [--dry]   change only these top-level fields
//   node tools/agent/admin.mjs set <doc path> '<json>' [--dry]      write the whole document
//   node tools/agent/admin.mjs delete <doc path> [--dry]
// A JSON argument can also be @file.json. Numbers in "date" or "...At" fields are saved as times.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { FirestoreRest, toFields } from '../../bot/src/store/firestore-rest.js';

const here = dirname(fileURLToPath(import.meta.url));
const envFile = join(here, process.env.ADMIN_AGENT_EMULATOR ? '.env.emulator' : '.env');
// ADMIN_AGENT_EMULATOR=1 = try it on the local emulators instead (for testing this tool).
const EMU = process.env.ADMIN_AGENT_EMULATOR ? { firestore: 'http://127.0.0.1:8080', auth: 'http://127.0.0.1:9099' } : null;
const LIVE = EMU ? { projectId: 'demo-jvo-hub', apiKey: 'demo-key', emulator: EMU } : { projectId: 'i-love-jvo', apiKey: 'AIzaSyDLQRbRGct6B2LxAjjv6FXznPOzx8f7aHU' };
const EMAIL = 'claude-admin@users.ilovejvo.com';

function readEnv() {
  if (!existsSync(envFile)) return {};
  return Object.fromEntries(readFileSync(envFile, 'utf8').split(/\r?\n/)
    .filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
}

function client() {
  const env = readEnv();
  if (!env.ADMIN_AGENT_PASSWORD) throw new Error('No tools/agent/.env yet: run `node tools/agent/admin.mjs setup` first.');
  return new FirestoreRest({ ...LIVE, email: env.ADMIN_AGENT_EMAIL || EMAIL, password: env.ADMIN_AGENT_PASSWORD });
}

// Times: numbers in fields named "date" or ending in "At" are saved as Firestore times, and so is
// { "$time": <ms or ISO text> } anywhere.
const times = (v, key = '') => {
  if (Array.isArray(v)) return v.map((x) => times(x));
  if (v && typeof v === 'object') {
    if ('$time' in v) return new Date(v.$time);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, times(x, k)]));
  }
  if (key === 'date' && typeof v === 'number') return new Date(v);
  return v;
};
const json = (arg) => {
  if (arg === undefined) throw new Error('Missing JSON argument');
  return times(JSON.parse(arg.startsWith('@') ? readFileSync(arg.slice(1), 'utf8') : arg));
};
const show = (v) => console.log(JSON.stringify(v, null, 2));
const autoId = () => randomBytes(15).toString('base64url').replace(/[-_]/g, 'x').slice(0, 20);

// One change + its audit entry, in one all-or-nothing save.
async function change(fs, type, path, data, dry) {
  const before = await fs.get(path);
  if (type !== 'set' && !before) throw new Error(`${path} doesn't exist`);
  const uid = fs.uid ?? await fs.signIn();
  const after = type === 'delete' ? null : { ...(type === 'update' ? { ...before, ...data } : data), updatedBy: uid };
  if (after) delete after.updatedAt; // set to the server's clock below
  const action = type === 'delete' ? 'delete' : before ? 'update' : 'create';
  if (dry) {
    show({ dryRun: true, action, path, before, after });
    return;
  }
  const root = fs.root;
  const write = type === 'delete' ? { delete: `${root}/${path}` } : {
    update: { name: `${root}/${path}`, fields: toFields(type === 'update' ? { ...data, updatedBy: uid } : after) },
    ...(type === 'update' ? { updateMask: { fieldPaths: [...Object.keys(data), 'updatedBy'].map(quote) }, currentDocument: { exists: true } } : {}),
    updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
  };
  const audit = {
    update: { name: `${root}/auditLog/${autoId()}`, fields: toFields({ by: uid, action, path, before: before ?? null, after }) },
    currentDocument: { exists: false },
    updateTransforms: [
      { fieldPath: 'at', setToServerValue: 'REQUEST_TIME' },
      ...(after ? [{ fieldPath: 'after.updatedAt', setToServerValue: 'REQUEST_TIME' }] : []),
    ],
  };
  await fs.call('POST', `${fs.docsBase}${root}:commit`, { writes: [write, audit] });
  console.log(`Saved: ${action} ${path} (audited)`);
}

// Field paths with odd characters need backticks in an update mask.
const quote = (k) => (/^[A-Za-z_][A-Za-z_0-9]*$/.test(k) ? k : `\`${k.replace(/`/g, '\\`')}\``);

async function setup() {
  const env = readEnv();
  if (env.ADMIN_AGENT_PASSWORD) {
    const uid = await client().signIn();
    console.log(`Already set up. uid: ${uid}`);
    return;
  }
  const password = randomBytes(24).toString('base64url');
  const fs = new FirestoreRest({ ...LIVE, email: EMAIL, password });
  const made = await fs.authCall('signUp', { email: EMAIL, password });
  if (!made.ok) throw new Error(`Couldn't create ${EMAIL}: ${made.data.error?.message}`);
  writeFileSync(envFile, `# Admin tool account (tools/agent/admin.mjs). Git-ignored: never commit or print.\nADMIN_AGENT_EMAIL=${EMAIL}\nADMIN_AGENT_PASSWORD=${password}\n`);
  console.log(`Account made. uid: ${made.data.localId}\nNext (owner): Firebase console → Firestore → admins → add document with ID = that uid, field name = "Claude (assistant)".`);
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  const dry = args.includes('--dry');
  const rest = args.filter((a) => a !== '--dry');
  if (cmd === 'setup') return setup();
  const fs = client();
  if (cmd === 'whoami') {
    const uid = await fs.signIn();
    let admin = false;
    try { await fs.call('POST', `${fs.docsBase}${fs.root}:runQuery`, { structuredQuery: { from: [{ collectionId: 'auditLog' }], limit: 1 } }); admin = true; } catch { /* not an admin */ }
    console.log(`Signed in as ${fs.email}, uid ${uid}. Admin: ${admin ? 'yes' : 'NO (add /admins/' + uid + ' in the Firebase console)'}`);
    return;
  }
  if (cmd === 'get') return show(await fs.get(rest[0]));
  if (cmd === 'list') return show(await fs.list(rest[0]));
  if (cmd === 'query') return show(await fs.query(rest[0], rest[1], json(rest[2])));
  if (cmd === 'update' || cmd === 'set') return change(fs, cmd, rest[0], json(rest[1]), dry);
  if (cmd === 'delete') return change(fs, 'delete', rest[0], null, dry);
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).join('\n'));
}

main().catch((e) => { console.error(e.message); process.exit(1); });

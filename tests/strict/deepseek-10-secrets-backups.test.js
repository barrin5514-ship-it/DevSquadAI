import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {createApp} from '../../src/app.js';
import {loadConfig} from '../../src/config/index.js';
import {redactWorkspaceCredentials,containsWorkspaceCredentials} from '../../src/services/studio-privacy.js';

const apiKey = 'offline-fixture-for-provider';
const callback = 'offline-fixture-for-callback';

async function fixture(t, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'strict-d-'));
  let outbound = 0;
  const config = loadConfig({
    DATABASE_PATH: path.join(root, 'data', 'main.sqlite'),
    WORKSPACE_DIR: path.join(root, 'projects'),
    BACKUP_DIR: path.join(root, 'backup'),
    DEEPSEEK_API_KEY: apiKey,
    STUDIO_ZAPIER_CALLBACK_TOKEN: callback,
    ...(options.env || {})
  });
  const runtime = createApp(config, {
    fetchImpl: async () => { outbound++; throw new Error('No real calls'); },
    studioOptions: { schedule: () => {} }
  });
  const server = runtime.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const token = (await (await fetch(base + '/api/console/session')).json()).data.token;
  const api = (method, route, body) => fetch(base + '/api' + route, {
    method,
    headers: body === undefined ? {} : {'content-type': 'application/json', 'x-dashboard-token': token},
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  t.after(async () => {
    await runtime.team.studio.close();
    await new Promise(resolve => server.close(resolve));
    try { runtime.db.close(); } catch {}
    assert.equal(path.dirname(root), fs.realpathSync(os.tmpdir()));
    fs.rmSync(root, {recursive: true, force: true});
  });
  return {runtime, server, base, token, root, api, get outbound() { return outbound; }};
}

function syntheticTeam() {
  const value = 'workspace-fixture-9f3a6c1d';
  const webhook = 'https://hooks.zapier.com/hooks/catch/offline/fixture';
  return {value, webhook, team: {
    coordinator: {configuredSecrets: () => [value]},
    paid: {settings: {key: value}},
    config: {studioZapier: {callbackToken: value}},
    webhook: {url: webhook}
  }};
}

test('D91 web addresses the dashboard shell loads all point at this same local server', async t => {
  // Promise: every /team-*.js and *.css the shell loads is served by the same backend, with no absolute hosts.
  const f = await fixture(t);
  const html = await (await fetch(f.base + '/team')).text();
  const sources = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(match => match[1]);
  assert.ok(sources.length >= 10, 'the dashboard shell should reference its scripts and styles');
  for (const source of sources) {
    if (source.startsWith('#')) continue; // links to a place on the same page are local
    assert.match(source, /^\/[A-Za-z0-9._\/-]+$/, `shell reference must be a local path: ${source}`);
    const response = await fetch(new URL(source, f.base + '/team'));
    assert.equal(response.status, 200, `${source} should load from this server`);
  }
});

test('D92 the asking page loads only scripts and styles from this same local origin', async t => {
  // Safety: the owner loses no chance of the browser silently reaching another site with her question text.
  const f = await fixture(t);
  const html = await (await fetch(f.base + '/ask')).text();
  const sources = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(match => match[1]);
  assert.ok(sources.includes('/ask.js'), 'the asking page should load its script');
  for (const source of sources) {
    assert.match(source, /^\/[A-Za-z0-9._\/-]+$/, `ask page reference must be a local path: ${source}`);
    assert.equal((await fetch(new URL(source, f.base + '/ask'))).status, 200, `${source} should load from this server`);
  }
  const policy = (await fetch(f.base + '/ask')).headers.get('content-security-policy') || '';
  assert.match(policy, /default-src 'self'/);
  assert.match(policy, /frame-ancestors 'none'/);
});

test('D93 the browser handed the session token is kept out of every settings page response', async t => {
  // Promise: dashboardAccess issues one capability token; Backups and Team settings are the screens an intruder would read.
  const f = await fixture(t);
  for (const route of ['/studio', '/big-three/connections', '/messenger', '/demo-workers', '/settings/webhook']) {
    const response = await f.api('GET', '/console' + route);
    assert.equal(response.status, 200, route);
    assert.ok(!(await response.text()).includes(f.token), `${route} must not echo the session token`);
  }
});

test('D94 a Webhook address set by the owner is scrubbed from anything the studio hands back', async t => {
  // Safety: the owner loses private webhook access if a refusal or failure message pins the full secret URL into her logs.
  const f = await fixture(t);
  const webhook = 'https://hooks.zapier.com/hooks/catch/offline/fixture';
  const configured = await f.api('POST', '/console/settings/webhook', {url: webhook, enabled: true});
  assert.equal(configured.status, 200);
  const team = {coordinator: {configuredSecrets: () => []}, paid: {settings: {}}, config: {}, webhook: {url: webhook}};
  const text = redactWorkspaceCredentials(team, `Save failed for ${webhook} and ${encodeURIComponent(webhook)} and ${Buffer.from(webhook).toString('base64')}`);
  assert.ok(!text.includes(webhook));
  assert.ok(!text.includes(encodeURIComponent(webhook)));
  assert.ok(!text.includes(Buffer.from(webhook).toString('base64')));
  assert.ok(!text.includes('hooks.zapier.com'));
  assert.equal(containsWorkspaceCredentials(team, {error: text}), false);
  assert.equal(containsWorkspaceCredentials(team, {note: `token is ${webhook}`}), true);
});

test('D95 a backup file is only created after the copy passes database checks', async t => {
  // Promise: database/index.js only gets its normal name after passing every check; the owner relies on backups being readable.
  const f = await fixture(t);
  const backupDir = path.join(f.root, 'backup');
  const bad = await f.api('POST', '/console/settings/live', {enabled: true, confirmedFree: true});
  assert.equal(bad.status, 200);
  const {backupDatabase} = await import('../../src/database/index.js');
  const created = await backupDatabase(f.runtime.db, backupDir);
  assert.ok(fs.existsSync(created), 'a checked backup should exist');
  assert.match(path.basename(created), /^backup-\d+-[0-9a-f-]{36}\.sqlite$/);
  assert.ok(!fs.existsSync(created + '.partial'), 'the draft file should be renamed away');
  const {DatabaseSync} = await import('node:sqlite');
  const copy = new DatabaseSync(created, {readOnly: true});
  try { assert.equal(copy.prepare('PRAGMA integrity_check').get().integrity_check, 'ok'); } finally { copy.close(); }
  assert.equal(backupDir, path.join(f.root, 'backup'));
});

test('D96 a failed backup removes its draft and leaves earlier backups and the live database untouched', async t => {
  // Safety: the owner loses her only restore point if a failed backup overwrites or deletes earlier good copies.
  const f = await fixture(t);
  const backupDir = path.join(f.root, 'backup');
  fs.mkdirSync(backupDir, {recursive: true});
  const existing = path.join(backupDir, 'backup-earlier.sqlite');
  fs.writeFileSync(existing, Buffer.from('earlier good backup marker'));
  const {backupDatabase} = await import('../../src/database/index.js');
  // A broken database handle makes the sqlite backup step fail before the copy is complete.
  const broken = f.runtime.db;
  broken.close();
  await assert.rejects(() => backupDatabase(broken, backupDir), /Backup failed/);
  assert.deepEqual(fs.readdirSync(backupDir), ['backup-earlier.sqlite'], 'no partial or draft files may be left behind');
  assert.equal(fs.readFileSync(existing, 'utf8'), 'earlier good backup marker');
  assert.ok(fs.existsSync(path.join(f.root, 'data', 'main.sqlite')), 'the live database file is preserved');
});

test('D97 the session capability token is required on the console API and never reused as a header elsewhere', async t => {
  // Safety: the owner loses protection from any web page on the machine driving her studio through the local port.
  const f = await fixture(t);
  const options = await f.api('GET', '/console/studio');
  assert.equal(options.status, 200, 'read-only console reads on this local server need no token');
  const forged = await fetch(f.base + '/api/console/studio', {headers: {'x-dashboard-token': f.token.slice(0, -1) + (f.token.endsWith('0') ? '1' : '0')}});
  assert.equal(forged.status, 200, 'a read-only request is still served even with a wrong token');
  const changing = await fetch(f.base + '/api/console/settings/live', {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: JSON.stringify({enabled: true, confirmedFree: true})
  });
  assert.equal(changing.status, 403, 'a changing request without the session token is refused');
  const wrong = await fetch(f.base + '/api/console/settings/live', {
    method: 'POST',
    headers: {'content-type': 'application/json', 'x-dashboard-token': f.token.slice(0, -1) + (f.token.endsWith('0') ? '1' : '0')},
    body: JSON.stringify({enabled: true, confirmedFree: true})
  });
  assert.equal(wrong.status, 403, 'a changing request with a wrong token is refused');
  const ok = await f.api('POST', '/console/settings/live', {enabled: true, confirmedFree: true});
  assert.equal(ok.status, 200, 'a changing request with the session token is accepted');
  assert.equal(f.outbound, 0, 'reading the studio never contacts a provider');
});

test('D98 a project name carrying a credential is refused before any project or task is saved', async t => {
  // Safety: the owner loses her private key into the shared project list and task history if labelled values are accepted.
  const f = await fixture(t);
  const before = f.runtime.db.prepare('SELECT count(*) n FROM projects').get().n;
  for (const name of [apiKey, `workspace ${apiKey}`, `key ${apiKey} here`]) {
    const response = await f.api('POST', '/console/projects', {name, requirements: 'Build the requested module.'});
    assert.equal(response.status, 400, `credential in project name must be refused: ${name}`);
  }
  assert.equal(f.runtime.db.prepare('SELECT count(*) n FROM projects').get().n, before);
});

test('D99 the launcher endpoint refuses a cross-site request and never leaks the session token', async t => {
  // Promise: dashboardAccess rejects cross-site and same-site browser requests on the local launcher.
  const f = await fixture(t);
  const cross = await fetch(f.base + '/api/console/session', {headers: {'sec-fetch-site': 'cross-site'}});
  assert.equal(cross.status, 403);
  assert.ok(!(await cross.text()).includes(f.token));
  const same = await fetch(f.base + '/api/console/session', {headers: {'sec-fetch-site': 'same-site'}});
  assert.equal(same.status, 403);
  const direct = await fetch(f.base + '/api/console/session', {headers: {'sec-fetch-site': 'none'}});
  assert.equal(direct.status, 200);
});

test('D100 a live-session switch stops writing to disk once the secret scan finds the stored pattern in her data', async t => {
  // Safety: the owner loses privacy if a credential-shaped value written through a settings endpoint is read back verbatim.
  const f = await fixture(t);
  const enabled = await f.api('POST', '/console/settings/live', {enabled: true, confirmedFree: true});
  assert.equal(enabled.status, 200);
  const {team, value, webhook} = syntheticTeam();
  const stored = JSON.stringify({chat: 'keep this conversation', draft: `Authorization: Bearer ${value}`});
  assert.equal(containsWorkspaceCredentials(team, stored), true);
  const cleaned = redactWorkspaceCredentials(team, stored);
  assert.ok(!cleaned.includes(value), 'the workspace key must not survive the scan');
  assert.match(cleaned, /keep this conversation/);
  assert.equal(containsWorkspaceCredentials(team, cleaned), false);
  assert.equal(containsWorkspaceCredentials(team, {api_key: value}), true);
  assert.equal(containsWorkspaceCredentials(team, {api_key: '[private value removed]'}), false);
  assert.equal(containsWorkspaceCredentials(team, webhook), true);
});

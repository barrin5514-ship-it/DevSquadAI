import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';

const hub = 'http://127.0.0.1:3000';
function get(session, route = '/') {
 return new Promise((ok, no) => {
  const req = http.get({hostname:'127.0.0.1', port:session.server.address().port, path:route, headers:{Host:new URL(session.origin).host, Referer:hub + '/api/console/frame'}}, res => {
   const parts = [];
   res.on('data', part => parts.push(part));
   res.on('end', () => ok({status:res.statusCode, headers:res.headers, text:Buffer.concat(parts).toString()}));
  });
  req.on('error', no);
 });
}
function fixture(t) {
 const root = fs.mkdtempSync(path.join(os.tmpdir(), 'static-preview-'));
 const app = createApp(loadConfig({DATABASE_PATH:path.join(root,'data.sqlite'), WORKSPACE_DIR:path.join(root,'projects'), BACKUP_DIR:path.join(root,'backups')}), {studioOptions:{schedule:()=>{}}});
 const studio = app.team.studio, project = studio.project({name:'Static preview fixture'}), repo = studio.root(project.id);
 fs.writeFileSync(path.join(repo.root, 'index.html'), '<!doctype html><title>Test Handoff</title><button id="testButton">Test Handoff</button><script>document.getElementById("testButton").onclick=()=>{document.body.style.background="green";document.getElementById("testButton").textContent="It works"}</script>');
 fs.writeFileSync(path.join(repo.root, 'app.js'), 'globalThis.fixtureLoaded = true;');
 t.after(async () => { await studio.close(); app.team.messenger.close(); app.team.preview.close(); app.team.fileActions.close(); app.db.close(); fs.rmSync(root, {recursive:true, force:true}); });
 return {app, studio, project, preview:app.team.preview};
}
test('a completed static project opens index.html through the preview without an external app server', async t => {
 const f = fixture(t), value = await f.preview.authorizeStatic(f.project.id, hub), session = f.preview.current(f.project.id, value.generation);
 assert.equal(value.state, 'ready');
 assert.equal((await get(session)).status, 200);
 assert.match((await get(session)).text, /Test Handoff/);
 const script = await get(session, '/app.js');
 assert.equal(script.status, 200);
 assert.match(script.headers['content-security-policy'], /frame-ancestors http:\/\/127\.0\.0\.1:3000/);
 assert.match(script.text, /fixtureLoaded/);
 assert.equal((await get(session, '/../AGENTS.md')).status, 403);
 f.preview.revoke(f.project.id);
 assert.equal(f.preview.status(f.project.id).state, 'authorization_required');
});
test('a project without HTML offers the running-server option', async t => {
 const f = fixture(t), other = f.studio.project({name:'No static entry'});
 assert.equal((await f.preview.authorizeStatic(other.id, hub)).state,'no_static_entry');
});

test('static preview blocks directory junctions and hard links to files outside the project', async t => {
 const f = fixture(t), root = f.studio.root(f.project.id).root;
 const outside = fs.mkdtempSync(path.join(path.dirname(root), 'preview-decoy-'));
 const decoy = path.join(outside, 'decoy.txt');
 fs.writeFileSync(decoy, 'OUTSIDE PROJECT');
 fs.symlinkSync(outside, path.join(root, 'junction'), process.platform === 'win32' ? 'junction' : 'dir');
 fs.linkSync(decoy, path.join(root, 'linked.txt'));
 const value = await f.preview.authorizeStatic(f.project.id, hub);
 const session = f.preview.current(f.project.id, value.generation);
 const results = await Promise.all([get(session, '/junction/decoy.txt'), get(session, '/linked.txt'), get(session)]);
 assert.deepEqual(results.map(result => result.status), [403, 403, 200]);
 assert.ok(results.every(result => !result.text.includes('OUTSIDE PROJECT')));
});

test('refresh checks the current static entry and keeps a working static preview ready', async t => {
 const f = fixture(t), value = await f.preview.authorizeStatic(f.project.id, hub);
 const session = f.preview.current(f.project.id, value.generation);
 await f.preview.probe(session);
 assert.equal(f.preview.status(f.project.id).state, 'ready');
 assert.equal((await get(session)).status, 200);
 const index = path.join(f.studio.root(f.project.id).root, 'index.html');
 fs.unlinkSync(index);
 await f.preview.probe(session);
 assert.equal(f.preview.status(f.project.id).state, 'unavailable');
 fs.writeFileSync(index, 'Recreated static page');
 await f.preview.probe(session);
 assert.equal(f.preview.status(f.project.id).state, 'ready');
 assert.equal((await get(session)).text, 'Recreated static page');
});

test('a sole nested HTML entry opens with its relative script and refresh keeps the entry', async t => {
 const f = fixture(t), root = f.studio.root(f.project.id).root;
 fs.unlinkSync(path.join(root,'index.html'));
 fs.mkdirSync(path.join(root,'pages'));
 fs.writeFileSync(path.join(root,'pages/repair-form.html'),'<script src="repair-form.js"></script>');
 fs.writeFileSync(path.join(root,'pages/repair-form.js'),'globalThis.formLoaded = true;');
 const value = await f.preview.authorizeStatic(f.project.id,hub);
 assert.equal(value.entry,'pages/repair-form.html');
 const session = f.preview.current(f.project.id,value.generation);
 assert.match((await get(session,'/pages/repair-form.html')).text,/repair-form.js/);
 assert.match((await get(session,'/pages/repair-form.js')).text,/formLoaded/);
 await f.preview.probe(session);
 assert.equal(f.preview.status(f.project.id).state,'ready');
});

test('multiple entries require selection, and an explicit entry takes precedence over index', async t => {
 const f = fixture(t), root = f.studio.root(f.project.id).root;
 fs.renameSync(path.join(root,'index.html'),path.join(root,'first.html'));
 fs.writeFileSync(path.join(root,'second.html'),'<title>Second</title>');
 const choices = await f.preview.authorizeStatic(f.project.id,hub);
 assert.equal(choices.state,'entry_selection_required');
 assert.deepEqual(choices.entries,['first.html','second.html']);
 await assert.rejects(()=>f.preview.authorizeStatic(f.project.id,hub,'../outside.html'),e=>e.status===403);
 const selected = await f.preview.authorizeStatic(f.project.id,hub,'second.html');
 assert.equal(selected.entry,'second.html');
 fs.writeFileSync(path.join(root,'index.html'),'<title>Index</title>');
 fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({devSquad:{previewEntry:'first.html'}}));
 assert.equal((await f.preview.authorizeStatic(f.project.id,hub)).entry,'first.html');
});

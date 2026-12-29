import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {createApp} from '../../src/app.js';
import {loadConfig} from '../../src/config/index.js';

// Fixtures are simulated: no network, no real model, no workers beyond the mocks below.
async function fixture(t, workers = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'strict-chat-'));
  const calls = [];
  const mockWorkers = {
    call: async (agent, packet) => {
      calls.push({agent, packet});
      throw Error('Mock worker pauses');
    },
    tests: async () => { throw Error('Not reached'); },
    ...workers,
  };
  const r = createApp(
    loadConfig({
      DATABASE_PATH: path.join(root, 'main.sqlite'),
      WORKSPACE_DIR: path.join(root, 'projects'),
      BACKUP_DIR: path.join(root, 'backups'),
      DEEPSEEK_API_KEY: 'fixture-key-private',
    }),
    { fetchImpl: async () => { throw Error('No live requests allowed'); }, studioOptions: { workers: mockWorkers } },
  );
  const server = r.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api/console';
  const token = (await (await fetch(base + '/session')).json()).data.token;
  const post = async (url, body, credential = token) => {
    const response = await fetch(base + url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Dashboard-Token': credential },
      body: JSON.stringify(body),
    });
    return { status: response.status, ...(await response.json()) };
  };
  const project = r.team.studio.project({ name: 'Strict chat fixture' });
  const session = () => post('/studio/projects/' + project.id + '/sessions', {});
  const message = (id, text, rest = {}) => post('/studio/chats/' + id + '/messages', { text, submissionId: randomUUID(), ...rest });
  const quiet = (ms) => new Promise(resolve => setTimeout(resolve, ms));
  t.after(async () => {
    await r.team.studio.close();
    await new Promise(resolve => server.close(resolve));
    r.team.messenger.close();
    r.db.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { r, project, root, base, post, session, message, calls, quiet };
}

test('D81 instruction queue is built in event order: edits, cancels, blocks, applies and completions combine correctly', async t => {
  // Promise: instructionQueue() in src/services/studio-conversations.js reduces events by kind in order.
  const f = await fixture(t);
  const { instructionQueue } = await import('../../src/services/studio-conversations.js');
  const events = [
    { id: 1, kind: 'message_queued', created_at: 't1', content: { text: 'Make the header larger', requestId: 'r1', stage: 'builder' } },
    { id: 2, kind: 'instruction_edited', content: { messageId: 1, text: 'Make the header smaller' } },
    { id: 3, kind: 'queued_message_applied', content: { messageId: 1, planItemId: 'p1' } },
    { id: 4, kind: 'message_queued', created_at: 't2', content: { text: 'Other change', requestId: 'r1', stage: 'tester' } },
    { id: 5, kind: 'instruction_blocked', content: { messageId: 4, reason: 'Needs review' } },
    { id: 6, kind: 'instruction_edited', content: { messageId: 4, text: 'Reviewed: change the title' } },
    { id: 7, kind: 'message_queued', created_at: 't3', content: { text: 'Cancel me', requestId: 'r1', stage: 'builder' } },
    { id: 8, kind: 'instruction_cancelled', content: { messageId: 7 } },
    { id: 9, kind: 'plan_item_completed', content: { planItemId: 'p1' } },
    { id: 10, kind: 'instruction_completed', content: { messageId: 1, planItemId: 'p1' } },
    { id: 11, kind: 'queued_message_applied', content: { messageId: 1 } },
  ];
  const items = instructionQueue(events);
  assert.equal(items.length, 3);
  assert.deepEqual(items.map(i => [i.id, i.text, i.status, i.version, i.reason ?? null]), [
    [1, 'Make the header smaller', 'applied', 1, null],
    [4, 'Reviewed: change the title', 'queued', 1, null],
    [7, 'Cancel me', 'cancelled', 1, null],
  ]);
});

test('D82 messages use the trimmed text for goals, titles and deduplication while size checks use the raw text', async t => {
  // Promise: saveMessage() trims body.text before saving and hashes raw inputs for duplicate detection.
  const f = await fixture(t);
  const c = (await f.session()).data;
  const r = await f.message(c.id, '  Hello there\n');
  assert.equal(r.status, 201);
  const detail = f.r.team.studio.detail(c.id);
  assert.equal(detail.events.find(e => e.kind === 'message').content.text, 'Hello there');
  assert.equal(detail.title, 'Hello there');
  const padded = await f.message(c.id, 'x'.repeat(100000) + '   ');
  assert.equal(padded.status, 400);
  assert.equal(f.calls.length, 0);
});

test('D83 a reference file that is not valid UTF-8 is rejected and does not save the message', async t => {
  // Safety: a damaged reference file must not be saved as an attachment or sent to workers.
  const f = await fixture(t);
  const c = (await f.session()).data;
  const repo = f.r.team.studio.root(f.project.id);
  fs.writeFileSync(path.join(repo.root, 'notes.txt'), Buffer.from([0xff, 0xfe, 0x41, 0x00]));
  const r = await f.message(c.id, 'Use these notes', { references: ['notes.txt'] });
  assert.equal(r.status, 400);
  assert.equal(f.r.team.studio.detail(c.id).events.filter(e => e.kind === 'message').length, 0);
  assert.equal(f.calls.length, 0);
});

test('D84 a message in an active session is queued once per submission id and does not apply until the next run', async t => {
  // Promise: active sessions queue messages with kind message_queued and no goal change; a duplicate submission is ignored.
  const f = await fixture(t);
  const c = (await f.session()).data;
  const studio = f.r.team.studio;
  studio.change(c.id, 'running', { goal: 'Original goal', phase: 'tester', tests: { executed: false } }, 'local_fixture');
  const submissionId = randomUUID();
  const results = await Promise.all([
    f.message(c.id, 'Add a dark mode', { submissionId }),
    f.message(c.id, 'Add a dark mode', { submissionId }),
  ]);
  assert.deepEqual(results.map(r => r.status), [201, 201]);
  assert.equal(studio.detail(c.id).events.filter(e => e.kind === 'message_queued').length, 1);
  assert.equal(studio.get(c.id).state.goal, 'Original goal');
  assert.equal(f.calls.length, 0);
});

test('D85 saved attachments keep their original content after the project files change', async t => {
  // Promise: installed attachments and references are immutable copies stored with the message (studio-conversations.js).
  const f = await fixture(t);
  const c = (await f.session()).data;
  const repo = f.r.team.studio.root(f.project.id);
  fs.writeFileSync(path.join(repo.root, 'notes.md'), 'Original reference');
  const r = await f.message(c.id, 'Read this', { attachments: [{ name: 'requirements.txt', content: 'Reject invalid inputs' }], references: ['notes.md'] });
  assert.equal(r.status, 201);
  fs.writeFileSync(path.join(repo.root, 'notes.md'), 'Changed on disk');
  const saved = f.r.team.studio.detail(c.id).events.at(-1).content;
  assert.equal(saved.references[0].content, 'Original reference');
  assert.equal(saved.attachments[0].content, 'Reject invalid inputs');
  assert.equal(fs.existsSync(path.join(repo.root, 'requirements.txt')), false);
});

test('D86 a message in an awaiting_owner session without a recorded review is refused', async t => {
  // Promise: saveMessage() requires a completed review record for follow-up tasks in awaiting_owner.
  const f = await fixture(t);
  const c = (await f.session()).data;
  f.r.db.prepare('UPDATE studio_chats SET status=? WHERE id=?').run('awaiting_owner', c.id);
  const r = await f.message(c.id, 'Follow-up without review');
  assert.equal(r.status, 409);
  assert.equal(f.r.team.studio.detail(c.id).events.filter(e => e.kind === 'message').length, 0);
  assert.equal(f.calls.length, 0);
});

test('D87 invalid reference inputs are rejected atomically', async t => {
  // Safety: messages with outside, missing, secret, binary or oversized references must not be saved.
  const f = await fixture(t);
  const c = (await f.session()).data;
  for (const ref of ['../owner.txt', 'missing.txt', '.env']) {
    const r = await f.message(c.id, 'Bad reference', { references: [ref] });
    assert.ok([400, 403].includes(r.status), 'expected refusal for ' + ref + ', got ' + r.status);
  }
  const repo = f.r.team.studio.root(f.project.id);
  fs.writeFileSync(path.join(repo.root, 'big.txt'), 'x'.repeat(4097));
  assert.equal((await f.message(c.id, 'Oversized reference', { references: ['big.txt'] })).status, 400);
  fs.writeFileSync(path.join(repo.root, 'binary.dat'), Buffer.from([0x00, 0x01, 0x02]));
  assert.equal((await f.message(c.id, 'Binary reference', { references: ['binary.dat'] })).status, 400);
  assert.equal(f.r.team.studio.detail(c.id).events.filter(e => e.kind === 'message').length, 0);
  assert.equal(f.calls.length, 0);
});

test('D88 conversationContext excludes attachments and references from queued messages until they are applied', async t => {
  // Promise: conversationContext() only includes message_queued attachments once a queued_message_applied event names them.
  const f = await fixture(t);
  const c = (await f.session()).data;
  const studio = f.r.team.studio;
  const { conversationContext, saveMessage } = await import('../../src/services/studio-conversations.js');
  studio.change(c.id, 'running', { goal: 'Original goal', phase: 'tester' }, 'local_fixture');
  saveMessage(studio, c.id, { text: 'Add details', submissionId: randomUUID(), attachments: [{ name: 'note.txt', content: 'Queued note' }] });
  assert.equal(conversationContext(studio, c.id).files.filter(x => x.content === 'Queued note').length, 0);
  studio.change(c.id, 'paused', {}, 'local_fixture');
  studio.start(f.project.id, { chatId: c.id, requestId: randomUUID() });
  await new Promise(setImmediate);
  await studio.wait(c.id);
  assert.equal(f.r.team.studio.detail(c.id).events.filter(e => e.kind === 'queued_message_applied').length, 1);
  assert.equal(conversationContext(studio, c.id).files.filter(x => x.content === 'Queued note').length, 1);
});

test('D89 an active session queues a message without changing goals, and cancelling a queued instruction leaves the rest of the queue intact', async t => {
  // Promise: editInstruction() and instructionQueue() keep cancelled items as cancelled and do not replay them.
  const f = await fixture(t);
  const c = (await f.session()).data;
  const studio = f.r.team.studio;
  studio.change(c.id, 'running', { goal: 'Original goal', phase: 'tester', tests: { executed: false } }, 'local_fixture');
  const submissionId = randomUUID();
  await f.message(c.id, 'Old idea', { submissionId });
  const queued = studio.detail(c.id).instructionQueue[0];
  const r = await f.post('/studio/chats/' + c.id + '/instructions/' + queued.id, { version: queued.version, cancel: true }, (await (await fetch(f.base + '/session')).json()).data.token);
  assert.equal(r.status, 200);
  assert.equal(studio.detail(c.id).instructionQueue[0].status, 'cancelled');
  assert.equal(studio.get(c.id).state.goal, 'Original goal');
});

test('D90 a message sent to another session with a reused submission id is rejected', async t => {
  // Promise: saveMessage() rejects a submission id already used in another session.
  const f = await fixture(t);
  const a = (await f.session()).data;
  const b = (await f.session()).data;
  const submissionId = randomUUID();
  assert.equal((await f.message(a.id, 'First message', { submissionId })).status, 201);
  const r = await f.message(b.id, 'First message', { submissionId });
  assert.equal(r.status, 409);
  assert.equal(f.r.team.studio.detail(b.id).events.filter(e => e.kind === 'message').length, 0);
});

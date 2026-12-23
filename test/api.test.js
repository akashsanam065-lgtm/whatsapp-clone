import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { io } from 'socket.io-client';
import { startLocal } from '../server/local.js';

let srv, base;
before(async () => {
  srv = await startLocal({ port: 0, filesDir: await mkdtemp(path.join(tmpdir(), 'lc-')) });
  base = `http://localhost:${srv.port}`;
});
after(() => srv.close());

async function person(name) {
  const p = { events: [] };
  p.call = async (method, url, body) => {
    const r = await fetch(base + url, {
      method, redirect: 'manual',
      headers: { 'x-linkconnect': '1', 'content-type': 'application/json', cookie: p.cookie ?? '' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const c = r.headers.get('set-cookie');
    if (c) p.cookie = c.split(';')[0];
    return { status: r.status, location: r.headers.get('location'), body: await r.json().catch(() => null) };
  };
  const s = (await p.call('POST', '/api/session')).body;
  p.me = (await p.call('PATCH', '/api/me', { name })).body;
  p.id = p.me.id;
  p.socket = io(base, { auth: { topic: s.realtime.topic } });
  p.socket.on('ev', (e) => p.events.push(e));
  await new Promise((ok) => p.socket.on('connect', ok));
  after(() => p.socket.close());
  p.waitFor = async (match) => {
    for (let i = 0; i < 100; i++) {
      const e = p.events.find(match);
      if (e) return e;
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.fail(`event not received: ${match}`);
  };
  p.send = (conv, body, extra) => p.call('POST', `/api/conversations/${conv}/messages`, { clientId: randomUUID(), body, ...extra });
  p.history = async (conv) => (await p.call('GET', `/api/conversations/${conv}/messages`)).body.messages;
  return p;
}
const connect = async (a, b) => (await b.call('POST', `/api/invites/c/${a.me.linkToken}`)).body.id;

test('identity is automatic and persists with the cookie', async () => {
  const a = await person('Asha');
  assert.match(a.me.handle, /^LC-\w{4}-\w{4}$/);
  const again = (await a.call('POST', '/api/session')).body;
  assert.equal(again.me.id, a.id);
  assert.equal(again.me.name, 'Asha');
  assert.equal((await fetch(`${base}/api/state`)).status, 401);
});

test('link connects two people; messages, typing, receipts arrive live', async () => {
  const [a, b] = [await person('A'), await person('B')];
  const conv = await connect(a, b);
  await a.waitFor((e) => e.type === 'conversation' && e.convId === conv);
  assert.equal(await connect(b, a), conv, 'opening the reverse link reuses the chat');

  const sent = (await a.send(conv, '  <b>hi</b>\u202e\u0000 வணக்கம் 👨‍👩‍👧 ')).body;
  assert.equal(sent.body, '<b>hi</b> வணக்கம் 👨‍👩‍👧');
  const got = await b.waitFor((e) => e.type === 'message');
  assert.equal(got.message.id, sent.id);

  await b.call('POST', `/api/conversations/${conv}/typing`, { on: true });
  await a.waitFor((e) => e.type === 'typing' && e.userId === b.id);

  let st = (await b.call('GET', '/api/state')).body.conversations[0];
  assert.equal(st.unread, 1);
  await a.waitFor((e) => e.type === 'receipt' && e.userId === b.id && e.delivered === sent.id && e.read === 0);
  await b.call('POST', `/api/conversations/${conv}/receipt`, { read: sent.id });
  await a.waitFor((e) => e.type === 'receipt' && e.userId === b.id && e.read === sent.id);
  st = (await b.call('GET', '/api/state')).body.conversations[0];
  assert.equal(st.unread, 0);

  const reply = (await b.send(conv, 'yes', { replyTo: sent.id })).body;
  assert.equal(reply.reply.id, sent.id);
});

test('retrying a send does not duplicate it', async () => {
  const [a, b] = [await person('A'), await person('B')];
  const conv = await connect(a, b);
  const clientId = randomUUID();
  const one = (await a.send(conv, 'once', { clientId })).body;
  const two = (await a.send(conv, 'once', { clientId })).body;
  assert.equal(one.id, two.id);
  assert.equal((await b.history(conv)).length, 1);
});

test('outsiders cannot touch a private conversation', async () => {
  const [a, b, x] = [await person('A'), await person('B'), await person('X')];
  const conv = await connect(a, b);
  const m = (await a.send(conv, 'secret')).body;
  assert.equal((await x.call('GET', `/api/conversations/${conv}/messages`)).status, 404);
  assert.equal((await x.call('GET', `/api/conversations/${conv}`)).status, 404);
  assert.equal((await x.send(conv, 'hey')).status, 404);
  assert.equal((await x.call('DELETE', `/api/messages/${m.id}?scope=everyone`)).status, 404);
  assert.equal((await b.call('DELETE', `/api/messages/${m.id}?scope=everyone`)).status, 403);
  assert.equal((await x.call('POST', `/api/invites/c/${'x'.repeat(24)}`)).status, 404);
  assert.equal((await fetch(`${base}/api/groups`, { method: 'POST', headers: { cookie: a.cookie } })).status, 403, 'cross-site style request');
});

test('delete for me, delete for everyone, clear chat', async () => {
  const [a, b] = [await person('A'), await person('B')];
  const conv = await connect(a, b);
  const m1 = (await a.send(conv, 'one')).body;
  const m2 = (await a.send(conv, 'two')).body;
  await b.call('DELETE', `/api/messages/${m1.id}?scope=me`);
  assert.deepEqual((await b.history(conv)).map((m) => m.body), ['two']);
  assert.equal((await a.history(conv)).length, 2);
  await a.call('DELETE', `/api/messages/${m2.id}?scope=everyone`);
  await b.waitFor((e) => e.type === 'deleted' && e.id === m2.id && e.everyone);
  const after = (await b.history(conv))[0];
  assert.equal(after.deleted, true);
  assert.equal(after.body, '');
  await b.call('POST', `/api/conversations/${conv}/clear`);
  assert.equal((await b.history(conv)).length, 0);
  assert.equal((await a.history(conv)).length, 2, 'the other side keeps their copy');
});

test('groups: invite link, newcomers, admin rights, leaving', async () => {
  const [a, b, c] = [await person('A'), await person('B'), await person('C')];
  const g = (await a.call('POST', '/api/groups', { name: 'Trip' })).body;
  await a.send(g.id, 'before anyone joined');
  await b.call('POST', `/api/invites/g/${g.inviteToken}`);
  assert.ok(!(await b.history(g.id)).some((m) => m.body.includes('before')));
  assert.equal((await b.call('PATCH', `/api/conversations/${g.id}`, { name: 'Mine' })).status, 403);
  const g2 = (await a.call('PATCH', `/api/conversations/${g.id}`, { name: 'Goa', resetLink: true })).body;
  assert.equal(g2.name, 'Goa');
  assert.equal((await c.call('POST', `/api/invites/g/${g.inviteToken}`)).status, 404, 'old link stops working');
  await c.call('POST', `/api/invites/g/${g2.inviteToken}`);
  assert.equal((await b.call('DELETE', `/api/conversations/${g.id}/members/${c.id}`)).status, 403);
  assert.equal((await a.call('DELETE', `/api/conversations/${g.id}/members/${c.id}`)).status, 200);
  assert.equal((await c.send(g.id, 'still here?')).status, 404);
  await a.call('DELETE', `/api/conversations/${g.id}/members/me`);
  const mine = (await b.call('GET', `/api/conversations/${g.id}`)).body;
  assert.equal(mine.members.find((m) => m.id === b.id).role, 'admin', 'admin passes on');
});

test('disconnecting ends the chat and replaces the link', async () => {
  const [a, b] = [await person('A'), await person('B')];
  const conv = await connect(a, b);
  const { linkToken } = (await a.call('DELETE', `/api/conversations/${conv}/members/me`)).body;
  assert.notEqual(linkToken, a.me.linkToken);
  assert.equal((await b.send(conv, 'hello?')).status, 409);
  assert.equal((await b.call('POST', `/api/invites/c/${a.me.linkToken}`)).status, 404);
});

test('files upload directly and open only for members', async () => {
  const [a, b, x] = [await person('A'), await person('B'), await person('X')];
  const conv = await connect(a, b);
  const up = (await a.call('POST', `/api/conversations/${conv}/uploads`, { name: '../evil.html', mime: 'text/html', size: 5 })).body;
  assert.equal(up.kind, 'document');
  assert.equal((await a.send(conv, '', { uploadId: up.uploadId })).status, 400, 'not uploaded yet');
  await fetch(base + up.url, { method: 'PUT', body: 'hello' });
  const m = (await a.send(conv, '', { uploadId: up.uploadId })).body;
  assert.equal(m.media.size, 5);
  assert.equal(m.media.path, undefined, 'storage path is not exposed');
  const r = await b.call('GET', `/api/messages/${m.id}/media`);
  assert.equal(r.status, 302);
  const f = await fetch(base + r.location);
  assert.match(f.headers.get('content-disposition'), /attachment/);
  assert.equal(await f.text(), 'hello');
  assert.equal((await x.call('GET', `/api/messages/${m.id}/media`)).status, 404);
  assert.equal((await a.call('POST', `/api/conversations/${conv}/uploads`, { name: 'big', mime: 'video/mp4', size: 26e6 * 2 })).status, 413);
});

test('input limits and rate limits', async () => {
  const [a, b] = [await person('A'), await person('B')];
  const conv = await connect(a, b);
  assert.equal((await a.send(conv, 'x'.repeat(4001))).status, 400);
  assert.equal((await a.send(conv, '   ')).status, 400);
  assert.equal((await a.call('PATCH', '/api/me', { avatar: 'data:image/png;base64,AAAA' })).status, 400);
  const codes = await Promise.all(Array.from({ length: 70 }, (_, i) => a.send(conv, `m${i}`).then((r) => r.status)));
  assert.ok(codes.includes(429));
});

test('presence reaches contacts', async () => {
  const [a, b] = [await person('A'), await person('B')];
  await connect(a, b);
  await a.call('POST', '/api/heartbeat', { online: true });
  await b.waitFor((e) => e.type === 'presence' && e.userId === a.id && e.online);
  assert.equal((await b.call('POST', '/api/heartbeat', { online: true })).body.presence[a.id][0], true);
  await a.call('POST', '/api/heartbeat', { online: false });
  await b.waitFor((e) => e.type === 'presence' && e.userId === a.id && !e.online);
});

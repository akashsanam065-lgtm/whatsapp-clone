import { api } from './api.js';
import { connect } from './realtime.js';
import { toast } from './dom.js';

export const state = {
  me: null, maxFile: 0, convs: new Map(), active: null, live: false,
  threads: new Map(),   // convId -> { list, more, loading, loaded }
  typing: new Map(),    // convId -> Map(userId -> timeout)
  drafts: new Map(), replyTo: new Map(),
};
let latest = 0;

// Views subscribe to topics; updates are batched into one frame.
const subs = new Map();
const dirty = new Set();
export const on = (topic, fn) => { subs.set(topic, [...(subs.get(topic) ?? []), fn]); };
export function changed(...topics) {
  if (!dirty.size) queueMicrotask(() => {
    const t = [...dirty];
    dirty.clear();
    new Set(t.flatMap((x) => subs.get(x) ?? [])).forEach((fn) => fn());
  });
  topics.forEach((t) => dirty.add(t));
}
let callHandler = null;
export const onCall = (fn) => { callHandler = fn; };

export const myId = () => state.me.id;
export const personalLink = () => `${location.origin}/c/${state.me.linkToken}`;
export const groupLink = (c) => `${location.origin}/g/${c.inviteToken}`;
export const peer = (c) => c.members.find((m) => m.id !== myId()) ?? c.members[0];
export const title = (c) => (c.isGroup ? c.name : peer(c).name);
export const member = (c, id) => c.members.find((m) => m.id === id);
export const nameOf = (c, id) => (id === myId() ? 'You' : member(c, id)?.name ?? 'Someone');
export const sorted = () => [...state.convs.values()].sort((a, b) => new Date(b.lastAt) - new Date(a.lastAt));
export const active = () => state.convs.get(state.active);
export const thread = (id) => {
  if (!state.threads.has(id)) state.threads.set(id, { list: [], more: false, loading: false, loaded: false });
  return state.threads.get(id);
};
export const isTyping = (id) => [...(state.typing.get(id)?.keys() ?? [])];

/** 'pending' | 'failed' | 'sent' | 'delivered' | 'read' for one of my messages. */
export function receipt(c, m) {
  if (m.failed) return 'failed';
  if (!m.id) return 'pending';
  const others = c.members.filter((x) => x.id !== myId() && !x.left);
  if (!others.length) return 'sent';
  if (others.every((x) => x.read >= m.id)) return 'read';
  return others.every((x) => x.delivered >= m.id) ? 'delivered' : 'sent';
}

// ---------------------------------------------------------------- loading

export async function boot() {
  const s = await api('POST', '/api/session');
  state.me = s.me;
  state.maxFile = s.maxFile;
  connect(s.realtime, handle, async (live) => {
    if (state.live === live) return;
    state.live = live;
    changed('live');
    if (live) heartbeat();
  }).catch((e) => console.error('realtime unavailable, polling instead', e));
  await sync();
  schedule();
  document.addEventListener('visibilitychange', () => { heartbeat(); if (visible()) markRead(state.active); });
  addEventListener('focus', () => markRead(state.active));
  addEventListener('online', heartbeat);
  addEventListener('pagehide', () => { api('POST', '/api/heartbeat', { online: false }, { keepalive: true }).catch(() => {}); });
}

export async function sync() {
  const { conversations } = await api('GET', '/api/state');
  state.convs = new Map(conversations.map((c) => [c.id, c]));
  for (const id of state.threads.keys()) if (id !== state.active) state.threads.delete(id);
  if (state.active && !state.convs.has(state.active)) state.active = null;
  else if (state.active) await refreshThread(state.active);
  changed('list', 'thread', 'panel');
}

const visible = () => document.visibilityState === 'visible';
let timer;
function schedule() {
  clearTimeout(timer);
  // Without a live connection we fall back to polling, so messages still arrive.
  timer = setTimeout(async () => { await heartbeat(); schedule(); }, state.live ? 25000 : 5000);
}
let beating = false;
async function heartbeat() {
  if (beating) return;
  beating = true;
  try {
    const r = await api('POST', '/api/heartbeat', { online: visible() });
    for (const [id, [online, lastSeen]] of Object.entries(r.presence)) patchUser(id, { online, lastSeen });
    if (r.latest > latest || !state.live) { latest = r.latest; await sync(); }
    changed('list', 'thread', 'panel');
  } catch (e) { if (e.status === 401) location.reload(); } finally { beating = false; }
}

function patchUser(id, patch) {
  for (const c of state.convs.values()) { const m = member(c, id); if (m) Object.assign(m, patch); }
  if (id === myId()) Object.assign(state.me, patch);
}

async function refreshConv(id) {
  try {
    const c = await api('GET', `/api/conversations/${id}`);
    state.convs.set(id, c);
  } catch (e) {
    if (e.status !== 404) return;
    state.convs.delete(id);
    state.threads.delete(id);
    if (state.active === id) state.active = null;
  }
  changed('list', 'thread', 'panel');
}

const clean = (list) => list.sort((a, b) => (a.id ?? Infinity) - (b.id ?? Infinity) || (a.id ? 0 : new Date(a.at) - new Date(b.at)));
function put(t, m) {
  const i = t.list.findIndex((x) => x.clientId === m.clientId);
  if (i >= 0) { const { failed, retry, progress, ...keep } = t.list[i]; t.list[i] = { ...keep, ...m }; } else t.list.push(m);
  clean(t.list);
}

export async function refreshThread(id) {
  const t = thread(id);
  t.loading = true;
  try {
    const { messages, more } = await api('GET', `/api/conversations/${id}/messages`);
    const first = messages[0]?.id ?? 0;
    const overlap = t.list.some((m) => m.id >= first) && messages.length;
    const old = overlap ? t.list.filter((m) => m.id < first) : [];
    const pending = t.list.filter((m) => !m.id && !messages.some((x) => x.clientId === m.clientId));
    const local = new Map(t.list.map((m) => [m.clientId, m.local]));
    t.list = clean([...old, ...messages.map((m) => ({ ...m, local: local.get(m.clientId) })), ...pending]);
    if (!old.length) t.more = more;
    t.loaded = true;
  } finally { t.loading = false; changed('thread'); }
}
export async function loadOlder(id) {
  const t = thread(id);
  if (!t.more || t.loading) return;
  t.loading = true;
  try {
    const { messages, more } = await api('GET', `/api/conversations/${id}/messages?before=${t.list[0].id}`);
    t.list = clean([...messages, ...t.list]);
    t.more = more;
  } catch (e) { toast(e.message, true); } finally { t.loading = false; changed('thread'); }
}

// ---------------------------------------------------------------- live events

async function handle(e) {
  const c = state.convs.get(e.convId);
  if (e.type === 'call') { if (e.from !== myId()) callHandler?.(e); return; }
  if (e.type === 'user') { patchUser(e.user.id, e.user); return changed('list', 'thread', 'panel'); }
  if (e.type === 'presence') { patchUser(e.userId, { online: e.online, lastSeen: e.lastSeen }); return changed('list', 'thread', 'panel'); }
  if (e.type === 'conversation') {
    const isNew = !c;
    await refreshConv(e.convId);
    if (thread(e.convId).loaded) await refreshThread(e.convId).catch(() => {});
    const now = state.convs.get(e.convId);
    if (isNew && now && !now.isGroup && state.active !== now.id) toast(`${title(now)} connected with you`);
    return;
  }
  if (e.type === 'message') {
    const m = e.message;
    latest = Math.max(latest, m.id);
    setTyping(e.convId, m.senderId, false);
    if (!c) return refreshConv(e.convId);
    const t = thread(c.id);
    const known = c.last?.id === m.id || t.list.some((x) => x.id === m.id);
    if (!known && c.last?.id > m.id && !t.loaded) return refreshConv(c.id); // arrived out of order
    if (!(c.last?.id > m.id)) { c.last = m; c.lastAt = m.at; }
    if (t.loaded) put(t, m);
    if (m.senderId !== myId() && !known) {
      c.unread++;
      if (state.active === c.id && attentive()) markRead(c.id);
      else api('POST', `/api/conversations/${c.id}/receipt`, { delivered: m.id }).catch(() => {});
    }
    return changed('list', 'thread', 'panel');
  }
  if (!c) return;
  if (e.type === 'receipt') {
    const m = member(c, e.userId);
    if (!m) return;
    m.delivered = Math.max(m.delivered, e.delivered); m.read = Math.max(m.read, e.read);
    if (e.userId === myId() && e.read >= (c.last?.id ?? 0)) c.unread = 0;
    return changed('list', 'thread');
  }
  if (e.type === 'typing') return e.userId !== myId() && setTyping(e.convId, e.userId, e.on);
  if (e.type === 'deleted') removeLocal(c, e.id, e.everyone);
}

function removeLocal(c, id, everyone) {
  const t = thread(c.id);
  const gone = { deleted: true, body: '', media: null, reply: null, local: null };
  if (everyone) {
    t.list = t.list.map((m) => (m.id === id ? { ...m, ...gone } : m.reply?.id === id ? { ...m, reply: { ...m.reply, deleted: true, body: '' } } : m));
    if (c.last?.id === id) c.last = { ...c.last, ...gone };
    if (c.unread) refreshConv(c.id);
  } else {
    t.list = t.list.filter((m) => m.id !== id);
    refreshConv(c.id);
  }
  changed('list', 'thread', 'panel');
}

function setTyping(convId, userId, isOn) {
  const map = state.typing.get(convId) ?? new Map();
  clearTimeout(map.get(userId));
  if (isOn) map.set(userId, setTimeout(() => setTyping(convId, userId, false), 6000)); else map.delete(userId);
  state.typing.set(convId, map);
  changed('list', 'thread');
}

// ---------------------------------------------------------------- actions

let nearBottom = () => true;
export const setNearBottom = (fn) => { nearBottom = fn; };
const attentive = () => visible() && document.hasFocus() && nearBottom();

export function markRead(id) {
  const c = state.convs.get(id);
  if (!c || !visible()) return;
  const mine = member(c, myId());
  const last = c.last?.id ?? 0;
  if (!c.unread && mine.read >= last) return;
  if (c.last?.senderId === myId() && !c.unread) return;
  c.unread = 0; mine.read = last;
  changed('list');
  api('POST', `/api/conversations/${id}/receipt`, { read: last }).catch(() => {});
}

export async function openInvite(kind, token) {
  const c = await api('POST', `/api/invites/${kind}/${token}`);
  state.convs.set(c.id, c);
  changed('list');
  return c;
}
export async function createGroup(name) {
  const c = await api('POST', '/api/groups', { name });
  state.convs.set(c.id, c);
  changed('list');
  return c;
}
export async function updateMe(patch) {
  state.me = { ...state.me, ...await api('PATCH', '/api/me', patch) };
  patchUser(myId(), { name: state.me.name, about: state.me.about, avatarV: state.me.avatarV });
  changed('me', 'list', 'panel');
}
export async function resetLink() {
  Object.assign(state.me, await api('POST', '/api/me/link'));
  changed('me', 'list');
}
export async function editGroup(id, patch) {
  state.convs.set(id, await api('PATCH', `/api/conversations/${id}`, patch));
  changed('list', 'thread', 'panel');
}
export async function leave(id, userId = 'me') {
  const r = await api('DELETE', `/api/conversations/${id}/members/${userId}`);
  if (userId !== 'me') return refreshConv(id);
  state.me.linkToken = r.linkToken;
  state.convs.delete(id); state.threads.delete(id);
  if (state.active === id) state.active = null;
  changed('me', 'list', 'thread', 'panel');
}
export async function clearChat(id) {
  await api('POST', `/api/conversations/${id}/clear`);
  Object.assign(thread(id), { list: [], more: false });
  const c = state.convs.get(id);
  c.last = null; c.unread = 0;
  changed('list', 'thread', 'panel');
}
export async function deleteMessage(c, m, everyone) {
  await api('DELETE', `/api/messages/${m.id}?scope=${everyone ? 'everyone' : 'me'}`);
  removeLocal(c, m.id, everyone);
}

let lastTyping = 0, typingIn = null;
export function typing(id, isOn) {
  const now = Date.now();
  if (isOn ? typingIn === id && now - lastTyping < 3500 : typingIn !== id) return;
  lastTyping = now; typingIn = isOn ? id : null;
  if (active()?.id !== id && isOn) return;
  api('POST', `/api/conversations/${id}/typing`, { on: isOn }).catch(() => {});
}

// One queue per conversation keeps messages in the order they were written.
const queues = new Map();
export function send(convId, draft, work) {
  const c = state.convs.get(convId);
  const t = thread(convId);
  const m = { clientId: crypto.randomUUID(), convId, senderId: myId(), kind: 'text', body: '', deleted: false, at: new Date().toISOString(), ...draft };
  t.list.push(m);
  typingIn = null;
  const attempt = () => {
    const run = async () => {
      const live = () => thread(convId).list.find((x) => x.clientId === m.clientId) ?? m;
      Object.assign(live(), { failed: false, retry: null });
      changed('thread', 'list');
      try {
        const extra = work ? await work((p) => { live().progress = p; changed('thread'); }) : {};
        const sent = await api('POST', `/api/conversations/${convId}/messages`, { clientId: m.clientId, body: m.body, replyTo: m.reply?.id, ...extra });
        put(thread(convId), sent);
        latest = Math.max(latest, sent.id);
        const now = state.convs.get(convId);
        if (now && !(now.last?.id > sent.id)) { now.last = sent; now.lastAt = sent.at; }
      } catch (e) {
        Object.assign(live(), { failed: true, retry: attempt, progress: null });
        toast(e.message, true);
      }
      changed('thread', 'list', 'panel');
    };
    queues.set(convId, (queues.get(convId) ?? Promise.resolve()).then(run));
  };
  c.lastAt = m.at;
  attempt();
}

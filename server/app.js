import express from 'express';
import * as u from './util.js';
import { ApiError } from './util.js';

const COOKIE = 'lc_session';
const YEAR = 365 * 24 * 3600;

// Errors raised inside SQL functions -> HTTP.
const DB_ERRORS = {
  not_found: [404, 'This conversation or message is no longer available.'],
  forbidden: [403, "You don't have permission to do that."],
  invalid_link: [404, 'This link is no longer valid. Ask for a new one.'],
  own_link: [400, 'This is your own link. Send it to someone else to start chatting.'],
  group_full: [409, 'This group is full.'],
  disconnected: [409, 'This person is no longer connected with you.'],
  bad_upload: [400, 'The file did not finish uploading. Try again.'],
  empty_message: [400, 'Write a message first.'],
  quota: [429, 'You have reached the daily limit for sharing files. Try again tomorrow.'],
  bad_request: [400, 'That request was not valid.'],
};

/**
 * @param db       rpc(name, args) -> json
 * @param bus      publish(topics, event), clientConfig(topic)
 * @param storage  createUpload(path, mime), stat(path), url(path, {download}), remove(path)
 */
export function createApp({ db, bus, storage, clientIp, cookieAttrs = 'SameSite=Lax; Secure', ipSalt = '' }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);

  app.use('/api', (req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    // A custom header can't be sent cross-site without a CORS preflight, which we never approve.
    if (req.method !== 'GET' && req.get('x-linkconnect') !== '1') return next(new ApiError(403, 'forbidden', 'Request blocked.'));
    next();
  }, express.json({ limit: '120kb' }));

  const session = (req) => new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{24})(?:;|$)`).exec(req.headers.cookie || '')?.[1];
  const ipKey = (req) => u.sha256(ipSalt + clientIp(req)).slice(0, 32);
  const tooMany = () => new ApiError(429, 'rate_limited', "You're going a bit fast. Wait a moment and try again.");
  const publish = (topics, event) => (topics?.length ? bus.publish(topics, event) : undefined);

  // Registers a route that needs a session, limited to `limit` calls per `window` seconds per person.
  const route = (method, path, [action, limit, window], fn) =>
    app[method](path, async (req, res) => {
      const t = session(req);
      const auth = t && await db.rpc('api_auth', { p_hash: u.sha256(t), p_action: action, p_limit: limit, p_window: window });
      if (!auth) throw new ApiError(401, 'no_session', 'Your session has ended. Reload the page.');
      if (!auth.ok) throw tooMany();
      const out = await fn(auth.id, req, res);
      if (!res.headersSent) res.json(out ?? { ok: true });
    });

  // ------------------------------------------------------------- identity

  // Returns the existing identity, or silently creates one. There is no login.
  app.post('/api/session', async (req, res) => {
    let me = null;
    const t = session(req);
    if (t) {
      const auth = await db.rpc('api_auth', { p_hash: u.sha256(t), p_action: 'session', p_limit: 60, p_window: 60 });
      if (auth && !auth.ok) throw tooMany();
      if (auth) me = await db.rpc('api_me', { p_user: auth.id });
    }
    if (!me) {
      // Generous because many phones can share one carrier address.
      if (!await db.rpc('api_hit', { p_key: `ip:${ipKey(req)}:new`, p_limit: 40, p_window: 3600 })) throw tooMany();
      const fresh = u.token();
      const id = await db.rpc('api_create_user', { p_hash: u.sha256(fresh), p_handle: u.handle(), p_name: u.randomName(), p_link: u.token() });
      me = await db.rpc('api_me', { p_user: id });
      res.append('Set-Cookie', `${COOKIE}=${fresh}; Path=/; Max-Age=${YEAR}; HttpOnly; ${cookieAttrs}`);
    } else {
      res.append('Set-Cookie', `${COOKIE}=${t}; Path=/; Max-Age=${YEAR}; HttpOnly; ${cookieAttrs}`);
    }
    const { topic, ...safe } = me;
    res.json({ me: safe, realtime: bus.clientConfig(topic), maxFile: u.MAX_FILE });
  });

  route('patch', '/api/me', ['profile', 20, 60], async (me, req) => {
    const { name, about } = req.body ?? {};
    const r = await db.rpc('api_update_me', {
      p_user: me,
      p_name: name === undefined ? null : u.text(name, { max: 40, field: 'Name', required: true }),
      p_about: about === undefined ? null : u.text(about, { max: 140, field: 'Status' }),
      p_avatar: u.avatar(req.body?.avatar),
    });
    const { topic, linkToken, onboarded, ...pub } = r.me;
    await publish(r.topics, { type: 'user', user: pub });
    return { ...pub, linkToken, onboarded };
  });

  route('post', '/api/me/link', ['link', 10, 3600], async (me) => {
    const { linkToken } = await db.rpc('api_reset_link', { p_user: me, p_link: u.token() });
    return { linkToken };
  });

  route('get', '/api/users/:id/avatar', ['avatar', 600, 60], async (me, req, res) => {
    const b64 = await db.rpc('api_avatar', { p_user: me, p_target: u.uuid(req.params.id) });
    if (!b64) throw new ApiError(404, 'not_found', 'No picture.');
    const buf = Buffer.from(b64, 'base64');
    res.set({ 'Content-Type': u.sniff(buf) ?? 'application/octet-stream', 'Cache-Control': 'private, max-age=31536000, immutable' }).send(buf);
  });

  route('post', '/api/heartbeat', ['beat', 60, 60], async (me, req) => {
    const online = req.body?.online !== false;
    const r = await db.rpc('api_heartbeat', { p_user: me, p_online: online });
    await publish(r.topics, { type: 'presence', userId: me, online, lastSeen: new Date().toISOString() });
    return { latest: r.latest, presence: r.presence };
  });

  // ------------------------------------------------------------- links

  const link = (req) => {
    const { kind, token } = req.params;
    if (!['c', 'g'].includes(kind) || !/^[A-Za-z0-9_-]{24}$/.test(token)) throw new ApiError(404, 'invalid_link', DB_ERRORS.invalid_link[1]);
    return { p_kind: kind, p_token: token };
  };
  route('get', '/api/invites/:kind/:token', ['invite', 30, 60], (me, req) => db.rpc('api_invite', { p_user: me, ...link(req) }));
  route('post', '/api/invites/:kind/:token', ['accept', 20, 60], async (me, req) => {
    const r = await db.rpc('api_accept', { p_user: me, ...link(req) });
    await publish(r.topics, { type: 'conversation', convId: r.id });
    return db.rpc('api_conversation', { p_user: me, p_conv: r.id });
  });

  // ------------------------------------------------------------- conversations

  route('get', '/api/state', ['state', 60, 60], async (me) => {
    const delivered = await db.rpc('api_deliver_all', { p_user: me });
    await Promise.all(delivered.map((d) => publish(d.topics, { type: 'receipt', convId: d.convId, userId: me, delivered: d.delivered, read: d.read })));
    return { conversations: await db.rpc('api_state', { p_user: me }) };
  });

  route('post', '/api/groups', ['group', 10, 3600], async (me, req) => {
    const id = await db.rpc('api_create_group', { p_user: me, p_name: u.text(req.body?.name, { max: 60, field: 'Group name', required: true }), p_invite: u.token() });
    return db.rpc('api_conversation', { p_user: me, p_conv: id });
  });

  const C = '/api/conversations/:id';
  route('get', C, ['conv', 120, 60], (me, req) => db.rpc('api_conversation', { p_user: me, p_conv: u.uuid(req.params.id) }));

  route('patch', C, ['groupedit', 20, 60], async (me, req) => {
    const conv = u.uuid(req.params.id);
    const { name, resetLink } = req.body ?? {};
    const topics = await db.rpc('api_update_group', {
      p_user: me, p_conv: conv,
      p_name: name === undefined ? null : u.text(name, { max: 60, field: 'Group name', required: true }),
      p_invite: resetLink ? u.token() : null,
    });
    await publish(topics, { type: 'conversation', convId: conv });
    return db.rpc('api_conversation', { p_user: me, p_conv: conv });
  });

  route('delete', `${C}/members/:user`, ['leave', 30, 60], async (me, req) => {
    const conv = u.uuid(req.params.id);
    const target = req.params.user === 'me' ? me : u.uuid(req.params.user);
    const topics = await db.rpc('api_leave', { p_user: me, p_conv: conv, p_target: target, p_new_link: u.token() });
    await publish(topics, { type: 'conversation', convId: conv });
    const { linkToken } = await db.rpc('api_me', { p_user: me });
    return { linkToken };
  });

  route('post', `${C}/clear`, ['clear', 20, 60], async (me, req) => {
    await db.rpc('api_clear', { p_user: me, p_conv: u.uuid(req.params.id) });
  });

  route('post', `${C}/typing`, ['typing', 40, 60], async (me, req) => {
    const conv = u.uuid(req.params.id);
    const topics = await db.rpc('api_typing', { p_user: me, p_conv: conv });
    await publish(topics, { type: 'typing', convId: conv, userId: me, on: req.body?.on !== false });
  });

  // WebRTC signaling. No media passes through the server; it only relays messages between members.
  route('post', `${C}/call`, ['call', 180, 60], async (me, req) => {
    const conv = u.uuid(req.params.id);
    const b = req.body ?? {};
    const action = String(b.action || '');
    if (!['invite', 'accept', 'decline', 'hangup', 'busy', 'offer', 'answer', 'ice'].includes(action)) {
      throw new ApiError(400, 'bad_request', 'Bad call action.');
    }
    const kind = b.kind === 'video' ? 'video' : 'audio';
    const callId = typeof b.callId === 'string' && /^[A-Za-z0-9_-]{8,48}$/.test(b.callId) ? b.callId : null;
    if (!callId) throw new ApiError(400, 'bad_request', 'Missing call id.');
    const to = b.to == null ? null : u.uuid(b.to);
    const data = b.data == null ? null : b.data;
    // Reuses typing's membership check + topic lookup (no schema change needed).
    const topics = await db.rpc('api_typing', { p_user: me, p_conv: conv });
    await publish(topics, { type: 'call', convId: conv, from: me, action, kind, callId, to, data });
    return { ok: true };
  });

  route('post', `${C}/receipt`, ['receipt', 240, 60], async (me, req) => {
    const conv = u.uuid(req.params.id);
    const r = await db.rpc('api_receipt', { p_user: me, p_conv: conv, p_delivered: u.id(req.body?.delivered ?? 0), p_read: u.id(req.body?.read ?? 0) });
    await publish(r.topics, { type: 'receipt', convId: conv, userId: me, delivered: r.delivered, read: r.read });
  });

  // ------------------------------------------------------------- messages

  route('get', `${C}/messages`, ['history', 120, 60], async (me, req) => {
    const limit = 40;
    const messages = await db.rpc('api_messages', { p_user: me, p_conv: u.uuid(req.params.id), p_before: u.id(req.query.before, true), p_limit: limit });
    return { messages, more: messages.length === limit };
  });

  route('post', `${C}/messages`, ['send', 30, 20], async (me, req) => {
    const conv = u.uuid(req.params.id);
    const b = req.body ?? {};
    let size = null, upload = null;
    if (b.uploadId) {
      upload = u.uuid(b.uploadId);
      const path = await db.rpc('api_upload_path', { p_user: me, p_id: upload });
      size = path && await storage.stat(path); // real size, straight from storage
      if (!size) throw new ApiError(400, 'bad_upload', DB_ERRORS.bad_upload[1]);
    }
    const r = await db.rpc('api_send', {
      p_user: me, p_conv: conv, p_client: u.uuid(b.clientId),
      p_body: u.text(b.body, { max: upload ? 1000 : 4000, field: 'Message', multiline: true, required: !upload }),
      p_reply: u.id(b.replyTo, true), p_upload: upload, p_size: size, p_w: u.dimension(b.w), p_h: u.dimension(b.h),
    });
    await publish(r.topics, { type: 'message', convId: conv, message: r.message });
    return r.message;
  });

  route('delete', '/api/messages/:id', ['delete', 60, 60], async (me, req) => {
    const id = u.id(req.params.id);
    const everyone = req.query.scope === 'everyone';
    const r = await db.rpc('api_delete_message', { p_user: me, p_id: id, p_everyone: everyone });
    if (r.path) await storage.remove(r.path).catch((e) => console.error('storage remove failed', e.message));
    await publish(r.topics, { type: 'deleted', convId: r.convId, id, everyone });
  });

  // ------------------------------------------------------------- media

  // The browser uploads straight to storage with a one-time URL, so files skip the function's body limit.
  route('post', `${C}/uploads`, ['upload', 30, 300], async (me, req) => {
    const conv = u.uuid(req.params.id);
    const { size, asDocument } = req.body ?? {};
    const claimed = String(req.body?.mime ?? '').toLowerCase().split(';')[0].trim();
    if (!Number.isSafeInteger(size) || size <= 0) throw new ApiError(400, 'bad_request', 'That file is empty.');
    if (size > u.MAX_FILE) throw new ApiError(413, 'too_large', 'Files can be up to 25 MB.');
    const kind = u.fileKind(claimed, asDocument === true);
    const mime = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(claimed) && claimed.length < 100 ? claimed : 'application/octet-stream';
    const name = u.text(req.body?.name, { max: 300, field: 'File name' }).replace(/[/\\]/g, '_').slice(-120) || 'file';
    const path = `${conv}/${u.token()}`;
    const uploadId = await db.rpc('api_create_upload', { p_user: me, p_conv: conv, p_path: path, p_kind: kind, p_name: name, p_mime: mime, p_size: size });
    return { uploadId, kind, contentType: kind === 'document' ? 'application/octet-stream' : mime, ...await storage.createUpload(path) };
  });

  route('get', '/api/messages/:id/media', ['media', 600, 60], async (me, req, res) => {
    const m = await db.rpc('api_media', { p_user: me, p_id: u.id(req.params.id) });
    const download = m.kind === 'document' || 'download' in req.query ? m.name : null;
    const url = await storage.url(m.path, { download, mime: m.mime });
    res.set('Cache-Control', 'private, max-age=3000').redirect(302, url);
  });

  app.use('/api', (_req, _res, next) => next(new ApiError(404, 'not_found', 'Not found.')));

  app.use((err, _req, res, _next) => {
    let { status, code, message } = err;
    if (DB_ERRORS[message]) { code = message; [status, message] = DB_ERRORS[message]; }
    else if (!(err instanceof ApiError)) {
      status = err.type === 'entity.too.large' ? 413 : err.type?.startsWith('entity') ? 400 : 500;
      code = 'error';
      if (status === 500) console.error(err);
      message = status === 500 ? 'Something went wrong on our side. Try again.' : 'That request was not valid.';
    }
    res.status(status).set('Cache-Control', 'no-store').json({ error: { code, message } });
  });
  return app;
}

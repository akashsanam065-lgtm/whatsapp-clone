// Local adapters: an embedded Postgres (PGlite), Socket.IO and files on disk.
// `npm run dev` gives you the whole app with no accounts or keys.
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, stat, rm, rename } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import express from 'express';
import { Server } from 'socket.io';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from './app.js';
import { MAX_FILE } from './util.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** dataDir = null keeps everything in memory (used by tests). */
export async function startLocal({ port = 3000, dataDir = null, filesDir }) {
  if (dataDir) await mkdir(dataDir, { recursive: true });
  await mkdir(filesDir, { recursive: true });
  let pg;
  try {
    pg = new PGlite(dataDir ?? undefined);
    // Probe early: a persisted local DB can become unusable (e.g. interrupted/crashed previous run).
    await pg.query('select 1');
  } catch (e) {
    if (!dataDir) throw e;
    await pg?.close?.().catch(() => {});
    const bad = `${dataDir}.bad-${Date.now()}`;
    console.warn(`[linkconnect] Local database failed to start (${e.message}). Moving old data to ${bad} and creating a fresh one.`);
    await rename(dataDir, bad).catch(async () => { await rm(dataDir, { recursive: true, force: true }); });
    await mkdir(dataDir, { recursive: true });
    pg = new PGlite(dataDir);
  }
  if (!(await pg.query("select 1 from pg_tables where tablename = 'users' and schemaname = 'public'")).rows.length) {
    await pg.exec('create role anon; create role authenticated; create role service_role;');
    await pg.exec(await readFile(path.join(root, 'supabase/migrations/0001_linkconnect.sql'), 'utf8'));
  }
  const db = {
    async rpc(name, args) {
      const keys = Object.keys(args);
      const sql = `select ${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`;
      return (await pg.query(sql, Object.values(args))).rows[0].r;
    },
  };

  const web = express();
  const server = createServer(web);
  const io = new Server(server, { serveClient: true });
  io.on('connection', (s) => {
    const topic = s.handshake.auth?.topic;
    if (typeof topic !== 'string' || topic.length !== 64) return s.disconnect(true);
    s.join(topic);
  });
  const bus = {
    publish: async (topics, event) => { io.to(topics).emit('ev', event); },
    clientConfig: (topic) => ({ driver: 'socketio', topic }),
  };

  const tickets = new Map(); // one-time upload and short-lived download URLs
  const file = (p) => path.join(filesDir, p.replace('/', '_'));
  const storage = {
    async createUpload(p) { const t = randomUUID(); tickets.set(t, { p, up: true }); return { url: `/local-files/${t}` }; },
    stat: (p) => stat(file(p)).then((s) => s.size, () => null),
    async url(p, { download, mime }) { const t = randomUUID(); tickets.set(t, { p, download, mime }); return `/local-files/${t}`; },
    remove: (p) => rm(file(p), { force: true }),
  };
  web.put('/local-files/:t', express.raw({ type: () => true, limit: MAX_FILE }), async (req, res) => {
    const t = tickets.get(req.params.t);
    if (!t?.up) return res.sendStatus(403);
    tickets.delete(req.params.t);
    await writeFile(file(t.p), req.body);
    res.json({ ok: true });
  });
  web.get('/local-files/:t', (req, res) => {
    const t = tickets.get(req.params.t);
    if (!t || t.up) return res.sendStatus(404);
    res.set('X-Content-Type-Options', 'nosniff');
    if (t.download) return res.download(file(t.p), t.download, { dotfiles: 'allow' });
    res.type(t.mime);
    res.sendFile(file(t.p), { dotfiles: 'allow', headers: { 'Content-Type': t.mime } });
  });

  const embedded = process.env.LC_EMBED === '1'; // allows cookies inside an HTTPS preview iframe
  const api = createApp({
    db, bus, storage, clientIp: (req) => req.socket.remoteAddress,
    cookieAttrs: embedded ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax',
  });
  web.use((req, res, next) => (req.path.startsWith('/api/') ? api(req, res, next) : next()));
  web.use(express.static(path.join(root, 'public')));
  web.get(/^\/[cg]\/[\w-]+$/, (_req, res) => res.type('html') && createReadStream(path.join(root, 'public/index.html')).pipe(res));
  web.use((_req, res) => res.redirect('/'));

  await new Promise((ok) => server.listen(port, '0.0.0.0', ok));
  return { port: server.address().port, close: async () => { await io.close(); await pg.close(); } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const data = path.join(root, '.data');
  const { port } = await startLocal({ port: Number(process.env.PORT) || 3000, dataDir: path.join(data, 'db'), filesDir: path.join(data, 'files') });
  console.log(`LinkConnect is running at http://localhost:${port}`);
}

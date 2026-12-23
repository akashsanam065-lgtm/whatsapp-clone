// Production adapters: Postgres (through PostgREST), Realtime broadcast and Storage, over plain HTTPS.
const BUCKET = 'media';

export function supabaseAdapters({ url, serviceKey, publishableKey }) {
  if (!url || !serviceKey || !publishableKey) {
    throw new Error('Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and SUPABASE_PUBLISHABLE_KEY.');
  }
  url = url.replace(/\/$/, '');
  const auth = { apikey: serviceKey, ...(serviceKey.startsWith('eyJ') && { Authorization: `Bearer ${serviceKey}` }) };

  async function call(path, { method = 'POST', body, timeout = 8000 } = {}) {
    const res = await fetch(url + path, {
      method, headers: { ...auth, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeout),
    });
    const raw = await res.text();
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch { /* non-JSON error body */ }
    // P0001 is `raise exception` in our own functions; its message is an error code app.js understands.
    if (!res.ok) throw new Error(data?.code === 'P0001' ? data.message : `Supabase ${method} ${path.split('?')[0]}: ${res.status} ${raw.slice(0, 300)}`);
    return data;
  }

  return {
    db: { rpc: (name, args) => call(`/rest/v1/rpc/${name}`, { body: args }) },
    bus: {
      // A missed broadcast must never fail the request: clients also catch up on every heartbeat.
      publish: (topics, event) => call('/realtime/v1/api/broadcast', {
        body: { messages: topics.map((topic) => ({ topic, event: 'ev', payload: event, private: false })) }, timeout: 3000,
      }).catch((e) => console.error('broadcast failed', e.message)),
      // The publishable key is designed for browsers and has no table access. The topic is the person's secret inbox.
      clientConfig: (topic) => ({ driver: 'supabase', url, key: publishableKey, topic }),
    },
    storage: {
      async createUpload(path) {
        const r = await call(`/storage/v1/object/upload/sign/${BUCKET}/${path}`, { body: {} });
        return { url: `${url}/storage/v1${r.url}` };
      },
      async stat(path) {
        const r = await call(`/storage/v1/object/info/${BUCKET}/${path}`, { method: 'GET' }).catch(() => null);
        return r?.size ?? r?.metadata?.size ?? null;
      },
      async url(path, { download }) {
        const r = await call(`/storage/v1/object/sign/${BUCKET}/${path}`, { body: { expiresIn: 3600 } });
        return `${url}/storage/v1${r.signedURL}${download ? `&download=${encodeURIComponent(download)}` : ''}`;
      },
      remove: (path) => call(`/storage/v1/object/${BUCKET}`, { method: 'DELETE', body: { prefixes: [path] } }),
    },
  };
}

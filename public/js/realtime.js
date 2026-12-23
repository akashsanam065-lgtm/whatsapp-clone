// One private inbox per person. Supabase Realtime in production, Socket.IO when running locally.
export async function connect(cfg, onEvent, onStatus) {
  if (cfg.driver === 'socketio') {
    const { io } = await import('/socket.io/socket.io.esm.min.js');
    const s = io({ auth: { topic: cfg.topic } });
    s.on('ev', onEvent).on('connect', () => onStatus(true)).on('disconnect', () => onStatus(false));
    return;
  }
  const { RealtimeClient } = await import('/vendor/realtime.js');
  const client = new RealtimeClient(`${cfg.url.replace(/^http/, 'ws')}/realtime/v1`, { params: { apikey: cfg.key } });
  client.channel(cfg.topic, { config: { broadcast: { self: false } } })
    .on('broadcast', { event: 'ev' }, (m) => onEvent(m.payload))
    .subscribe((status) => onStatus(status === 'SUBSCRIBED'));
}

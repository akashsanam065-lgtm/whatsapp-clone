// Vercel entry point. vercel.json sends every /api/* request here.
import { createApp } from '../server/app.js';
import { supabaseAdapters } from '../server/supabase.js';

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_PUBLISHABLE_KEY } = process.env;

export default createApp({
  ...supabaseAdapters({ url: SUPABASE_URL, serviceKey: SUPABASE_SERVICE_ROLE_KEY, publishableKey: SUPABASE_PUBLISHABLE_KEY }),
  // Vercel sets this header itself, so visitors can't forge it.
  clientIp: (req) => req.headers['x-real-ip'] || req.socket.remoteAddress || '',
  ipSalt: SUPABASE_SERVICE_ROLE_KEY,
});

# LinkConnect

WhatsApp-style messaging with no login, sign-up or password. Open the app, pick a name, share your link, and start chatting.

**Features:** private chats and group chats by invitation link, live messages, sent/delivered/read ticks, typing and online status, replies, emoji, delete for me or everyone, clear chat, photos/videos/audio/documents (25 MB each) with preview, profile picture and status, search, light and dark themes, desktop and mobile layouts.

## Run it locally

```bash
npm install
npm run dev     # http://localhost:3000
npm test
```

No keys are needed. Local mode uses an embedded Postgres, Socket.IO and files in `.data/`. To try both sides of a chat, open your link in a private window.

## How it is built

| Part | Production (Vercel) | Local |
| --- | --- | --- |
| Frontend | HTML, CSS and JavaScript modules in `public/`, no build step | same |
| Backend | Express in `server/app.js`, run as a Vercel Function by `api/index.js` | `server/local.js` |
| Live events | Supabase Realtime | Socket.IO |
| Database | Supabase Postgres | PGlite, using the same SQL file |
| Files | private Supabase Storage bucket | `.data/files` |

Vercel Functions stop between requests, so they can't host a permanent Socket.IO server. Supabase Realtime does that job in production.

## Deploy

1. Create a Supabase project and run both files in `supabase/migrations/` in order in its SQL editor.
2. Import this repository in Vercel. `vercel.json` already contains the settings.
3. Add the three environment variables listed in `.env.example`, then deploy.

## Security

- The session is a random token in an `HttpOnly` cookie. Only its SHA-256 hash is stored.
- Connection links contain 144-bit random tokens and can be replaced at any time.
- Every table has row level security with no policies, and only the server's key can run the SQL functions. The publishable key sent to browsers can't read any data.
- Each person receives events on a secret Realtime topic known only to their own browser. The server checks membership before every read, write and broadcast.
- Files are private. Members get signed links that expire after an hour. Anything that isn't a known media type is always downloaded, never displayed.
- Messages are length-checked, stripped of control characters and rendered as text, never as HTML. A strict Content Security Policy is set.
- Rate limits are kept in Postgres, so they hold across all function instances. File sharing is limited to 150 MB per person per day.

Messages are encrypted in transit and at rest, but they are **not end-to-end encrypted**: whoever controls the Supabase project can read them.

There is no account recovery. The identity lives in one browser, and clearing its site data creates a new one.

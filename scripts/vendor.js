// Copies the few third-party browser assets into public/ so the site loads nothing from CDNs.
import { build } from 'esbuild';
import { copyFile } from 'node:fs/promises';
await build({ stdin: { contents: "export { RealtimeClient } from '@supabase/realtime-js'", resolveDir: '.' }, bundle: true, minify: true, format: 'esm', target: 'es2020', outfile: 'public/vendor/realtime.js' });
for (const s of ['latin', 'latin-ext']) await copyFile(`node_modules/@fontsource-variable/figtree/files/figtree-${s}-wght-normal.woff2`, `public/fonts/figtree-${s}.woff2`);

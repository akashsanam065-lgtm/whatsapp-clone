import { api, upload } from './api.js';
import { state, send, active } from './store.js';
import { h, icon, iconBtn, bytes, dialog, toast } from './dom.js';

const IMG = /^image\/(jpeg|png|gif|webp|avif)$/, VID = /^video\//, AUD = /^audio\//;
const kindOf = (f, asDoc) => (asDoc ? 'document' : IMG.test(f.type) ? 'image' : VID.test(f.type) ? 'video' : AUD.test(f.type) ? 'audio' : 'document');

const loadImage = (url) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
const toBlob = (cv, q) => new Promise((ok) => cv.toBlob(ok, 'image/jpeg', q));

/** Large photos are scaled to 2048px so they send quickly. GIFs and small files are untouched. */
async function shrink(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1.2e6) return file;
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const k = Math.min(1, 2048 / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = h('canvas');
    cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    const b = await toBlob(cv, 0.85);
    return b && b.size < file.size ? new File([b], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; } finally { URL.revokeObjectURL(url); }
}

export async function squareAvatar(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const s = Math.min(img.naturalWidth, img.naturalHeight), cv = h('canvas');
    cv.width = cv.height = 256;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 256, 256);
    ctx.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, 256, 256);
    return cv.toDataURL('image/jpeg', 0.85);
  } catch { throw new Error('That file is not a picture we can open.'); } finally { URL.revokeObjectURL(url); }
}

export function pick(accept, multiple = true) {
  return new Promise((ok) => {
    const i = h('input', { type: 'file', accept, multiple, onchange: () => ok([...i.files]) });
    i.click();
  });
}

const size = (kind, url) => (kind === 'image'
  ? loadImage(url).then((i) => ({ w: i.naturalWidth, h: i.naturalHeight }), () => ({}))
  : kind === 'video' ? new Promise((ok) => {
    const v = h('video', { preload: 'metadata', muted: true });
    v.onloadedmetadata = () => ok({ w: v.videoWidth, h: v.videoHeight });
    v.onerror = () => ok({});
    setTimeout(() => ok({}), 4000);
    v.src = url;
  }) : Promise.resolve({}));

/** Shows what is about to be sent, with a caption, then sends each file as its own message. */
export function previewAndSend(files, asDoc = false, reply = null, done = () => {}) {
  const conv = active();
  if (!conv || !files.length) return;
  let items = files.slice(0, 10).map((file) => ({ file, kind: kindOf(file, asDoc), url: URL.createObjectURL(file) }));
  if (files.length > 10) toast('You can send up to 10 files at once', true);
  const big = items.filter((i) => i.file.size > state.maxFile && i.kind !== 'image');
  const empty = items.filter((i) => !i.file.size);
  if (big.length) toast(`${big[0].file.name} is larger than ${bytes(state.maxFile)}`, true);
  items = items.filter((i) => !big.includes(i) && !empty.includes(i));
  if (!items.length) return;
  let at = 0, sent = false;
  const stage = h('div.stage'), strip = h('div.strip');
  const caption = h('input.field', { type: 'text', placeholder: 'Add a caption', 'aria-label': 'Caption', maxlength: 1000, onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go(); } } });
  const draw = () => {
    const i = items[at];
    stage.replaceChildren(
      i.kind === 'image' ? h('img', { src: i.url, alt: i.file.name })
        : i.kind === 'video' ? h('video', { src: i.url, controls: true, playsinline: true })
          : h('div.file-big', icon(i.kind === 'audio' ? 'music' : 'file', 44), h('strong', i.file.name), h('span', bytes(i.file.size)), i.kind === 'audio' && h('audio', { src: i.url, controls: true })));
    strip.hidden = items.length < 2;
    strip.replaceChildren(...items.map((x, n) => h('div.thumb', { class: n === at ? 'on' : '' },
      h('button', { type: 'button', 'aria-label': x.file.name, onclick: () => { at = n; draw(); } }, x.kind === 'image' ? h('img', { src: x.url, alt: '' }) : icon(x.kind === 'video' ? 'play' : x.kind === 'audio' ? 'music' : 'file')),
      iconBtn('close', `Remove ${x.file.name}`, () => { items.splice(n, 1); if (!items.length) return d.close(); at = Math.min(at, items.length - 1); draw(); }))));
  };
  const go = () => {
    sent = true;
    const text = caption.value.trim();
    d.close();
    done();
    (async () => { for (const [n, i] of items.entries()) await sendFile(conv.id, i, n ? '' : text, n ? null : reply); })();
  };
  const d = dialog({ title: `Send to ${conv.isGroup ? conv.name : conv.members.find((m) => m.id !== state.me.id)?.name}`, cls: 'preview', body: [stage, strip],
    onclose: () => { if (!sent) items.forEach((i) => URL.revokeObjectURL(i.url)); } });
  d.el.append(h('footer', caption, h('button.send-btn', { type: 'button', 'aria-label': 'Send', onclick: go }, icon('send'))));
  draw();
  if (matchMedia('(hover: hover)').matches) caption.focus();
}

async function sendFile(convId, { file, kind, url }, body, reply) {
  const dims = await size(kind, url);
  let ready = null;
  send(convId, { kind, body, reply, local: url, progress: 0, media: { name: file.name, size: file.size, mime: file.type, ...dims } }, async (progress) => {
    if (!ready) {
      const f = kind === 'image' ? await shrink(file) : file;
      const u = await api('POST', `/api/conversations/${convId}/uploads`, { name: f.name, mime: f.type, size: f.size, asDocument: kind === 'document' });
      await upload(u.url, f, u.contentType, progress);
      ready = { uploadId: u.uploadId, ...dims };
    }
    return ready;
  });
}

export function lightbox(m) {
  const src = m.local ?? `/api/messages/${m.id}/media`;
  const d = h('dialog.lightbox', { 'aria-label': 'Image', onclick: () => d.close() },
    h('div.lb-bar', { onclick: (e) => e.stopPropagation() },
      m.id && h('a.icon-btn', { href: `/api/messages/${m.id}/media?download`, 'aria-label': 'Download', title: 'Download' }, icon('download')),
      iconBtn('close', 'Close', () => d.close())),
    h('img', { src, alt: m.body || m.media?.name || 'Photo' }), m.body && h('p', m.body));
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
}

const P = {
  plus: 'M12 5v14M5 12h14', search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20 20l-4-4', back: 'M15 5l-7 7 7 7',
  close: 'M6 6l12 12M18 6 6 18', info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5M12 8h.01', more: 'M12 5.500h.01M12 12h.01M12 18.500h.01',
  smile: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM8.500 14.500c.9 1.200 2.100 1.800 3.500 1.800s2.600-.6 3.500-1.800M9 9.500h.01M15 9.500h.01',
  clip: 'M20 11.500 12 19.500a5 5 0 0 1-7-7l8.500-8.500a3.400 3.400 0 0 1 4.800 4.800L10 17a1.700 1.700 0 0 1-2.400-2.400l7.400-7.400',
  send: 'M4 12 20 4.500 14.500 20l-3.200-6.800L4 12Z', check: 'M4 12.500l5 5L20 6.500', chevron: 'M7 10l5 5 5-5', down: 'M12 5v14M6 13l6 6 6-6',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 2.500v2M12 19.500v2M4.200 4.200l1.500 1.500M18.300 18.300l1.500 1.500M2.500 12h2M19.500 12h2M4.200 19.800l1.500-1.500M18.300 5.700l1.500-1.500',
  moon: 'M20 14.500A8.500 8.500 0 0 1 9.500 4 8.500 8.500 0 1 0 20 14.500Z',
  link: 'M10 14a4.500 4.500 0 0 0 6.400 0l3-3A4.500 4.500 0 0 0 13 4.600l-1 1M14 10a4.500 4.500 0 0 0-6.400 0l-3 3a4.500 4.500 0 0 0 6.400 6.400l1-1',
  copy: 'M9 9h10v11H9zM5 15V4h10', share: 'M12 15V3M8 6.500 12 3l4 3.500M5 12v8h14v-8',
  users: 'M9 11.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM2.500 20c.4-3.500 3-5.500 6.500-5.500s6.100 2 6.500 5.500M16 4.800a3.500 3.500 0 0 1 0 6.400M18 14.800c2 .7 3.200 2.500 3.500 5.200',
  image: 'M4 5h16v14H4zM4 16l4.500-4.500 4 4L15 13l5 4.500M15 9h.01', file: 'M6 3h8l5 5v13H6zM14 3v5h5', music: 'M9 18V6l10-2v12M9 18a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0ZM19 16a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0Z',
  trash: 'M4 7h16M9 7V4h6v3M6.500 7l1 13h9l1-13M10 11v5M14 11v5', reply: 'M9 7 4 12l5 5M4 12h9c4 0 6.500 2 7 6', download: 'M12 4v11M7.500 11l4.500 4.500 4.500-4.500M5 20h14',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', camera: 'M4 7.500h3.500L9 5h6l1.500 2.500H20V19H4zM12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', refresh: 'M20 11a8 8 0 0 0-14.500-3.500L4 9.500M4 5v4.500h4.500M4 13a8 8 0 0 0 14.500 3.500l1.500-2M20 19v-4.500h-4.500',
  leave: 'M14 4H5v16h9M10 12h10M16.500 8.500 20 12l-3.500 3.500', clock: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM12 8v4.500l3 1.500', alert: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7.500v5M12 16h.01', block: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM6 6l12 12',
  play: 'M8 5.500v13l11-6.500z', broom: 'M4 20h16M7 16.500l9.500-9.500 3 3-6.500 6.500H9zM11 12.500l3 3',
  phone: 'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1A19.5 19.5 0 0 1 5.2 12.8 19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.6a2 2 0 0 1-.4 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.8.3 1.7.6 2.6.7a2 2 0 0 1 1.7 2Z',
  video: 'M15 10l5.6-3.2a.7.7 0 0 1 1 .6v9.2a.7.7 0 0 1-1 .6L15 14M4 7h9a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z',
  mic: 'M12 15a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3ZM19 11a7 7 0 0 1-14 0M12 18v3M9 21h6',
  micOff: 'M2 2l20 20M9 5.5V6a3 3 0 0 0 4.7 2.5M15 9V6a3 3 0 0 0-5.2-2M12 15a3 3 0 0 1-3-3v-1M17 13.5A5 5 0 0 1 7.5 8M19 11a7 7 0 0 1-2.2 5.1M5.2 7.1A7 7 0 0 0 12 18v3M9 21h6',
  videoOff: 'M2 2l20 20M10 7h3a2 2 0 0 1 2 2v3m0 2v1a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1M21.6 6.8 15 10.6',
  phoneOff: 'M10.7 13.3a16 16 0 0 0 3.7 2.6l1.3-1.3a2 2 0 0 1 2.1-.4c.8.3 1.7.6 2.6.7a2 2 0 0 1 1.7 2v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1c-1.2-.7-2.3-1.5-3.3-2.4M6.6 10.3 8.1 8.8a2 2 0 0 0 .4-2.1c-.3-.8-.6-1.7-.7-2.6A2 2 0 0 0 6.1 2h-2a2 2 0 0 0-2 2.2 19.8 19.8 0 0 0 2.7 7.8M2 2l20 20',
};
export function icon(name, size = 22) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true', class: `ic ic-${name}` })) s.setAttribute(k, v);
  const p = document.createElementNS(s.namespaceURI, 'path');
  p.setAttribute('d', P[name]);
  s.append(p);
  return s;
}

/** h('div.a.b', {onclick, 'aria-label'}, ...children). Strings always become text nodes, never HTML. */
export function h(sel, props, ...kids) {
  if (props instanceof Node || typeof props === 'string' || Array.isArray(props)) { kids.unshift(props); props = null; }
  const [tag, ...cls] = sel.split('.');
  const el = document.createElement(tag || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += ` ${v}`;
    else if (k in el && !k.startsWith('aria') && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter((k) => k != null && k !== false && k !== '').map((k) => (k instanceof Node ? k : String(k))));
  return el;
}
export const iconBtn = (name, label, onclick, cls = '') => h('button.icon-btn', { type: 'button', 'aria-label': label, title: label, onclick, class: cls }, icon(name));

// ---------------------------------------------------------------- avatars

const HUES = 8;
export function avatar(who, { size = 48, src, group } = {}) {
  let n = 0;
  for (const c of who.id ?? who.name) n = (n * 31 + c.codePointAt(0)) >>> 0;
  const el = h('span.avatar', { class: `hue-${(n >>> 7) % HUES}`, 'aria-hidden': 'true' });
  el.style.width = el.style.height = `${size}px`;
  el.style.fontSize = `${Math.round(size * 0.38)}px`;
  const url = src ?? (who.avatarV ? `/api/users/${who.id}/avatar?v=${who.avatarV}` : null);
  const initials = () => (group ? icon('users', Math.round(size * 0.5)) : (who.name.match(/\p{L}[\p{M}]*|\p{N}/gu) ? who.name.split(/\s+/).slice(0, 2).map((w) => [...new Intl.Segmenter().segment(w)][0]?.segment ?? '').join('').toUpperCase() : '?'));
  if (url) el.append(h('img', { src: url, alt: '', onerror: () => el.replaceChildren(initials()) }));
  else el.append(initials());
  return el;
}

// ---------------------------------------------------------------- formatting

const tf = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
export const time = (d) => tf.format(new Date(d));
const dayNo = (d) => { const x = new Date(d); return Math.round(new Date(x.getFullYear(), x.getMonth(), x.getDate()) / 864e5); };
export const sameDay = (a, b) => dayNo(a) === dayNo(b);
export function day(d) {
  const ago = dayNo(Date.now()) - dayNo(d);
  if (ago <= 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  const x = new Date(d);
  if (ago < 7) return x.toLocaleDateString(undefined, { weekday: 'long' });
  return x.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: x.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}
export const listTime = (d) => (sameDay(d, Date.now()) ? time(d) : day(d));
export const lastSeen = (d) => `last seen ${day(d) === 'Today' ? 'today' : day(d) === 'Yesterday' ? 'yesterday' : day(d)} at ${time(d)}`;
export const bytes = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);

/** Plain text -> nodes with clickable web links. */
export function rich(s) {
  const out = [];
  let i = 0;
  for (const m of s.matchAll(/https?:\/\/[^\s<>"]+/gi)) {
    const url = m[0].replace(/[.,;:!?)\]']+$/, '');
    out.push(s.slice(i, m.index), h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, url));
    i = m.index + url.length;
  }
  out.push(s.slice(i));
  return out;
}

// ---------------------------------------------------------------- toasts, menus, dialogs

export function toast(msg, bad) {
  const t = h('div.toast', { class: bad ? 'bad' : '' }, icon(bad ? 'alert' : 'check', 18), msg);
  const box = document.getElementById('toasts');
  if (box.children.length > 2) box.firstChild.remove();
  box.append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 250); }, bad ? 5000 : 2600);
}

let closeMenu = null;
/** items: [{icon,label,run,danger}]; anchor: element or {x,y}. */
export function menu(anchor, items) {
  closeMenu?.();
  const m = h('div.menu', { role: 'menu' }, items.filter(Boolean).map((i) =>
    h('button', { type: 'button', role: 'menuitem', class: i.danger ? 'danger' : '', onclick: () => { closeMenu(); i.run(); } }, icon(i.icon, 20), i.label)));
  popover(m, anchor);
  m.querySelector('button').focus({ preventScroll: true });
  m.addEventListener('keydown', (e) => {
    const b = [...m.querySelectorAll('button')], at = b.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') b[(at + 1) % b.length].focus();
    else if (e.key === 'ArrowUp') b[(at - 1 + b.length) % b.length].focus();
    else return;
    e.preventDefault();
  });
}
export function popover(el, anchor) {
  closeMenu?.();
  const from = document.activeElement;
  document.body.append(el);
  const r = anchor.getBoundingClientRect?.() ?? { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
  const { offsetWidth: w, offsetHeight: ht } = el, pad = 8;
  const below = r.bottom + 6 + ht < innerHeight - pad;
  el.style.left = `${Math.max(pad, Math.min(r.left + w > innerWidth - pad ? r.right - w : r.left, innerWidth - w - pad))}px`;
  el.style.top = `${Math.max(pad, below ? r.bottom + 6 : r.top - ht - 6)}px`;
  const out = (e) => { if (!el.contains(e.target) && !(anchor.contains?.(e.target))) closeMenu?.(); };
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeMenu?.(); } };
  addEventListener('pointerdown', out, true);
  addEventListener('keydown', key, true);
  closeMenu = () => {
    removeEventListener('pointerdown', out, true); removeEventListener('keydown', key, true);
    el.remove(); closeMenu = null;
    if (from?.isConnected && matchMedia('(hover: hover)').matches) from.focus({ preventScroll: true });
  };
  return () => closeMenu?.();
}
export const popoverOpen = () => !!closeMenu;

export function dialog({ title, body, actions = [], cls = '', onclose }) {
  const d = h('dialog.dialog', { class: cls, 'aria-label': title });
  const close = () => { d.close(); };
  d.append(h('header', h('h2', title), iconBtn('close', 'Close', close)), h('div.dialog-body', body),
    ...(actions.length ? [h('footer', actions.map((a) => h('button.btn', { type: 'button', class: a.cls ?? '', onclick: async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      if (await a.run?.() !== false) close(); else b.disabled = false;
    } }, a.label)))] : []));
  d.addEventListener('close', () => { d.remove(); onclose?.(); });
  let downOutside = false;
  d.addEventListener('pointerdown', (e) => { downOutside = e.target === d; });
  d.addEventListener('click', (e) => { if (e.target === d && downOutside) close(); });
  document.body.append(d);
  d.showModal();
  return { el: d, close };
}
export const confirm = (title, text, label, run, danger = true) =>
  dialog({ title, cls: 'small', body: h('p', text), actions: [{ label: 'Cancel', cls: 'ghost' }, { label, cls: danger ? 'danger' : 'primary', run }] });

export async function copy(s, msg = 'Link copied') {
  try { await navigator.clipboard.writeText(s); } catch {
    const t = h('textarea', { readonly: true }); t.value = s;
    (document.querySelector('dialog[open]') ?? document.body).append(t); t.select(); document.execCommand('copy'); t.remove();
  }
  toast(msg);
}
export async function shareLink(url, title) {
  if (navigator.share) { try { await navigator.share({ title: 'LinkConnect', text: title, url }); } catch { /* dismissed */ } } else copy(url);
}

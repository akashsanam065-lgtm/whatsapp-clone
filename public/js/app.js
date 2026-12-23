import * as S from './store.js';
import { state } from './store.js';
import { api } from './api.js';
import { h, icon, iconBtn, avatar, listTime, toast, popoverOpen } from './dom.js';
import { createChat, summary, kindIcon, tick } from './chat.js';
import { createPanel, createProfile, connectDialog, myLinkBox } from './panel.js';
import { pick, squareAvatar } from './media.js';
import { startCall, handleCallEvent } from './call.js';

const app = document.getElementById('app');
const wide = matchMedia('(min-width: 1180px)');
const mobile = matchMedia('(max-width: 760px)');
const logo = (size) => h('img', { src: '/icons/icon.svg', alt: '', width: size, height: size });

function shell() {
  let filter = 'all', query = '', panelOpen = wide.matches;
  const chat = createChat({ onBack: () => history.back(), onInfo: () => showPanel(!panelOpen), emptyView });
  const panel = createPanel({ onClose: () => showPanel(false) });
  const profile = createProfile({ onClose: () => profile.close() });

  // On phones the browser's back button returns from a chat to the list.
  function open(id) {
    if (id && !state.active && mobile.matches) history.pushState({ chat: true }, '', '/');
    if (!wide.matches) panelOpen = false;
    chat.open(id);
  }
  function layout() {
    app.classList.toggle('in-chat', !!state.active);
    const hide = !(panelOpen && state.active);
    if (panel.root.hidden !== hide) { panel.root.hidden = hide; panel.render(); }
    app.classList.toggle('with-panel', !hide);
  }
  function showPanel(v) { panelOpen = v; layout(); }
  addEventListener('popstate', () => {
    if (!state.active) return;
    if (mobile.matches && panelOpen) { history.pushState({ chat: true }, '', '/'); showPanel(false); } else open(null);
  });
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || popoverOpen() || document.querySelector('dialog[open]') || !state.active || mobile.matches) return;
    if (panelOpen && !wide.matches) showPanel(false); else open(null);
  });

  // ---------------------------------------------------------------- sidebar

  const meBtn = h('button.me', { type: 'button', 'aria-label': 'Your profile', title: 'Your profile', onclick: () => profile.open() });
  const drawMe = () => meBtn.replaceChildren(avatar(state.me, { size: 40 }));
  const root = document.documentElement;
  const themeBtn = iconBtn('moon', 'Switch theme', () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('lc-theme', root.dataset.theme); } catch { /* storage blocked */ }
    drawTheme();
  });
  const drawTheme = () => themeBtn.replaceChildren(icon(root.dataset.theme === 'dark' ? 'sun' : 'moon'));
  const search = h('input', { type: 'search', placeholder: 'Search chats and contacts', 'aria-label': 'Search chats and contacts', oninput: () => { query = search.value.trim().toLowerCase(); drawList(); } });
  const chips = h('div.chips', [['all', 'All'], ['unread', 'Unread'], ['contacts', 'Contacts'], ['groups', 'Groups']].map(([k, label]) =>
    h('button', { type: 'button', 'aria-pressed': String(k === filter), onclick: (e) => {
      filter = k;
      for (const b of chips.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
      drawList();
    } }, label)));
  const offline = h('div.offline', { role: 'status', hidden: true }, icon('refresh', 16), 'Reconnecting…');
  const list = h('nav.list', { 'aria-label': 'Chats' });

  function preview(c) {
    const typing = S.isTyping(c.id), draft = state.active !== c.id && state.drafts.get(c.id)?.trim();
    if (typing.length) return h('span.prev.live', c.isGroup ? `${S.nameOf(c, typing[0])} is typing…` : 'typing…');
    if (draft) return h('span.prev', h('b', 'Draft: '), draft);
    const last = S.thread(c.id).list.at(-1) ?? c.last;
    if (!last) return h('span.prev', c.isGroup ? 'No messages yet' : 'Connected. Say hello!');
    const system = last.kind === 'system', mine = last.senderId === S.myId();
    return h('span.prev', mine && !system && !last.deleted && tick(S.receipt(c, last)), c.isGroup && !system && `${S.nameOf(c, last.senderId)}: `, kindIcon(last), summary(last));
  }
  function item(c) {
    const p = S.peer(c), on = c.id === state.active;
    return h('button.item', { type: 'button', class: on ? 'on' : '', 'aria-current': on ? 'true' : null, onclick: () => open(c.id) },
      h('span.av', avatar(c.isGroup ? c : p, { size: 50, group: c.isGroup }), !c.isGroup && p.online && !p.left && h('i.dot', { title: 'Online' })),
      h('span.item-main',
        h('span.item-top', h('strong', S.title(c)), h('time', { class: c.unread ? 'live' : '' }, listTime(c.lastAt))),
        h('span.item-bot', preview(c), c.unread > 0 && h('span.badge', { 'aria-label': `${c.unread} unread` }, c.unread > 99 ? '99+' : c.unread))));
  }
  const FILTER = { all: () => true, unread: (c) => c.unread || c.id === state.active, contacts: (c) => !c.isGroup, groups: (c) => c.isGroup };
  const NONE = { all: 'No chats yet', unread: 'You’re all caught up', contacts: 'No contacts yet', groups: 'No groups yet' };
  const matches = (c) => !query || [S.title(c), !c.isGroup && S.peer(c).handle, !c.last?.deleted && c.last?.body].some((s) => s && s.toLowerCase().includes(query));

  function drawList() {
    const all = S.sorted(), shown = all.filter((c) => FILTER[filter](c) && matches(c));
    const focused = [...list.children].indexOf(document.activeElement);
    if (shown.length) list.replaceChildren(...shown.map(item));
    else if (all.length) list.replaceChildren(h('p.none', query ? `Nothing found for “${search.value.trim()}”` : NONE[filter]));
    else list.replaceChildren(h('div.starter', h('h2', 'No chats yet'), h('p', 'Send your link to a friend. A chat starts here as soon as they open it.'), mobile.matches && myLinkBox()));
    if (focused >= 0) list.children[focused]?.focus({ preventScroll: true });
    const n = all.reduce((s, c) => s + c.unread, 0);
    document.title = n ? `(${n}) LinkConnect` : 'LinkConnect';
  }
  function emptyView() {
    const some = state.convs.size > 0;
    return h('div.empty', logo(72), h('h1', some ? 'Pick a chat to continue' : `You’re ready, ${state.me.name}`),
      h('p', some ? 'Or send your link to start a new one.' : 'Send this link to a friend. When they open it, you can both start chatting.'), myLinkBox());
  }

  S.on('me', () => { drawMe(); drawList(); if (!state.active) chat.render(); });
  S.on('list', drawList);
  S.on('thread', layout);
  S.onCall(handleCallEvent);
  let warn;
  S.on('live', () => { clearTimeout(warn); if (state.live) offline.hidden = true; else warn = setTimeout(() => { offline.hidden = false; }, 4000); });
  mobile.addEventListener('change', drawList);

  drawMe();
  drawTheme();
  app.replaceChildren(
    h('aside.side', { 'aria-label': 'Chat list' },
      h('header.side-head', meBtn, h('span.brand', 'LinkConnect'), themeBtn, iconBtn('plus', 'New chat', () => connectDialog(open), 'accent')),
      h('label.search', icon('search', 18), search), chips, offline, list, profile.root),
    chat.root, panel.root);
  drawList();
  chat.render();
  layout();
  return { open };
}

// ---------------------------------------------------------------- first visit and invitation links

function welcome(invite) {
  return new Promise((done) => {
    const me = state.me, group = invite?.kind === 'g';
    let photo;
    const name = h('input.field', { type: 'text', id: 'name', maxlength: '40', autocomplete: 'nickname', required: true });
    name.value = me.name;
    const pic = h('button.photo', { type: 'button', 'aria-label': 'Add a profile picture', onclick: async () => {
      const [f] = await pick('image/*', false);
      if (f) try { photo = await squareAvatar(f); draw(); } catch (e) { toast(e.message, true); }
    } });
    const draw = () => pic.replaceChildren(avatar({ id: me.id, name: name.value || '?' }, { size: 72, src: photo }), h('span.photo-ic', icon('camera', 16)));
    name.addEventListener('input', () => { if (!photo) draw(); });
    draw();
    const go = h('button.btn.primary.wide', { type: 'submit' }, !invite ? 'Continue' : group ? 'Join group' : 'Start chatting');
    const submit = async (e) => {
      e.preventDefault();
      go.disabled = true;
      try {
        if (!me.onboarded) await S.updateMe({ name: name.value, ...(photo && { avatar: photo }) });
        done(invite ? await S.openInvite(invite.kind, invite.token) : null);
      } catch (err) { toast(err.message, true); go.disabled = false; }
    };
    const intro = !invite
      ? [logo(72), h('h1', 'Chat by sharing a link'), h('p', 'No account, phone number or password. Pick a name and you’re in.')]
      : [avatar(invite, { size: 88, group, src: invite.avatar ? `data:image/jpeg;base64,${invite.avatar}` : null }), h('h1', group ? `Join “${invite.name}”` : `Chat with ${invite.name}`),
        h('p', { dir: 'auto' }, group ? `${invite.count} ${invite.count === 1 ? 'person is' : 'people are'} in this group.` : invite.about || 'You’ve been invited to a private chat.')];
    app.replaceChildren(h('div.welcome', h('form.card', { onsubmit: submit }, intro,
      !me.onboarded && h('div.namer', pic, h('div', h('label.lab', { for: 'name' }, 'Your name'), name)),
      go, invite && me.onboarded && h('button.btn.ghost.wide', { type: 'button', onclick: () => done(null) }, 'Not now'))));
    if (!me.onboarded && matchMedia('(hover: hover)').matches) { name.focus(); name.select(); }
  });
}

async function start() {
  try {
    await S.boot();
  } catch (e) {
    app.replaceChildren(h('div.boot', logo(64), h('p', e.message), h('button.btn.primary', { type: 'button', onclick: () => location.reload() }, 'Try again')));
    return;
  } finally { app.removeAttribute('aria-busy'); }

  let invite = null, target = null;
  if (/^\/[cg]\//.test(location.pathname)) {
    try {
      const m = /^\/([cg])\/([\w-]{24})$/.exec(location.pathname);
      if (!m) throw new Error('This link is incomplete. Ask for it again.');
      const i = await api('GET', `/api/invites/${m[1]}/${m[2]}`);
      if (i.self) toast('This is your own link. Send it to a friend.');
      else if (i.joined) target = i.id;
      else invite = { ...i, token: m[2] };
    } catch (e) { toast(e.message, true); }
    history.replaceState(null, '', '/'); // keep the token out of the address bar
  }
  if (invite || !state.me.onboarded) target = (await welcome(invite))?.id ?? target;
  const ui = shell();
  if (target && state.convs.has(target)) ui.open(target);
}
start();

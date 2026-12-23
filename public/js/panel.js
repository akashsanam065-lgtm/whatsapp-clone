import * as S from './store.js';
import { state } from './store.js';
import { h, icon, iconBtn, avatar, copy, shareLink, toast, confirm, dialog, lastSeen, day } from './dom.js';
import { askClear } from './chat.js';
import { lightbox, pick, squareAvatar } from './media.js';

const guard = (p) => p.catch((e) => { toast(e.message, true); return false; });
const act = (ic, label, run, danger) => h('button.act', { type: 'button', class: danger ? 'danger' : '', onclick: run }, icon(ic, 20), label);

export function linkBox(url, shareText, extra) {
  return h('div.linkbox', h('code', { title: url }, url.replace(/^https?:\/\//, '')),
    h('div.linkbox-act',
      h('button.btn.primary', { type: 'button', onclick: () => copy(url) }, icon('copy', 18), 'Copy link'),
      navigator.share && h('button.btn', { type: 'button', onclick: () => shareLink(url, shareText) }, icon('share', 18), 'Share'),
      extra));
}
export const myLinkBox = (extra) => linkBox(S.personalLink(), `Chat with ${state.me.name} on LinkConnect`, extra);

/** A value with a pencil that turns into an input. */
function editable({ label, value, max, save, multiline }) {
  const wrap = h('div.editable');
  const view = () => wrap.replaceChildren(h('span.lab', label), h('div.val', h('span', { dir: 'auto' }, value || 'Not set'), iconBtn('edit', `Edit ${label.toLowerCase()}`, edit)));
  const edit = () => {
    const i = h(multiline ? 'textarea.field' : 'input.field', {
      maxlength: String(max), 'aria-label': label, rows: multiline ? '2' : null,
      onkeydown: (e) => {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); done(); }
        if (e.key === 'Escape') { e.stopPropagation(); view(); }
      },
    });
    i.value = value ?? '';
    const done = async () => {
      const v = i.value.trim();
      if (v === value) return view();
      if (await guard(save(v)) === false) return;
      value = v;
      view();
      toast('Saved');
    };
    wrap.replaceChildren(h('span.lab', label), h('div.val', i, iconBtn('check', 'Save', done)));
    i.focus();
    i.select();
  };
  view();
  return wrap;
}

// ---------------------------------------------------------------- right panel

export function createPanel({ onClose }) {
  const root = h('aside.panel', { 'aria-label': 'Chat details' });

  function render() {
    const c = S.active();
    if (!c || root.hidden) return root.replaceChildren();
    if (root.contains(document.activeElement) && document.activeElement.matches('.field')) return; // don't interrupt typing
    const top = root.querySelector('.panel-body')?.scrollTop ?? 0;
    const body = h('div.panel-body', c.isGroup ? group(c) : contact(c));
    root.replaceChildren(h('header.panel-head', iconBtn('close', 'Close details', onClose), h('h2', c.isGroup ? 'Group details' : 'Contact details')), body);
    body.scrollTop = top;
  }

  function photos(c) {
    const pics = S.thread(c.id).list.filter((m) => m.id && !m.deleted && m.kind === 'image').reverse().slice(0, 9);
    return pics.length > 0 && h('section', h('h3', 'Recent photos'), h('div.grid', pics.map((m) =>
      h('button', { type: 'button', 'aria-label': 'Open photo', onclick: () => lightbox(m) }, h('img', { src: m.local ?? `/api/messages/${m.id}/media`, alt: m.media.name })))));
  }

  function contact(c) {
    const p = S.peer(c);
    const status = p.left ? 'no longer connected' : p.online ? 'online' : lastSeen(p.lastSeen);
    const disconnect = () => confirm(`Disconnect ${p.name}?`,
      'This chat disappears from your list and neither of you can send messages here. Your personal link is replaced, so the old one stops working.', 'Disconnect',
      () => guard(S.leave(c.id).then(() => toast('Disconnected. You have a new personal link.'))));
    return [
      h('section.who-card', avatar(p, { size: 128 }), h('h3.big', p.name), h('span.status', { class: p.online && !p.left ? 'live' : '' }, status)),
      h('section', h('span.lab', 'Status'), h('p', { dir: 'auto' }, p.about || 'Not set')),
      h('section', h('span.lab', 'User ID'), h('p.mono', p.handle)),
      h('section', h('span.lab', 'Connected'), h('p', day(c.createdAt))),
      photos(c),
      h('section.acts', act('broom', 'Clear chat', () => askClear(c.id)), act('block', `Disconnect ${p.name}`, disconnect, true)),
    ];
  }

  function group(c) {
    const people = c.members.filter((m) => !m.left), admin = S.member(c, S.myId())?.role === 'admin';
    const replace = () => confirm('Replace the invitation link?', 'The current link will stop working. People already in the group stay.', 'Replace link',
      () => guard(S.editGroup(c.id, { resetLink: true }).then(() => toast('New link ready'))), false);
    const remove = (m) => confirm(`Remove ${m.name}?`, 'They can come back if they still have the invitation link. Replace the link to prevent that.', 'Remove', () => guard(S.leave(c.id, m.id)));
    return [
      h('section.who-card', avatar(c, { size: 112, group: true }), !admin && h('h3.big', c.name), h('span.status', `${people.length} ${people.length === 1 ? 'member' : 'members'}`)),
      admin && h('section', editable({ label: 'Group name', value: c.name, max: 60, save: (name) => S.editGroup(c.id, { name }) })),
      h('section', h('h3', 'Invitation link'), h('p.hint', 'Anyone with this link can join. New members only see messages sent after they join.'),
        linkBox(S.groupLink(c), `Join ${c.name} on LinkConnect`, admin && h('button.btn', { type: 'button', onclick: replace }, icon('refresh', 18), 'Replace'))),
      h('section', h('h3', 'Members'), h('ul.people', people.map((m) => h('li', avatar(m, { size: 40 }),
        h('span', h('strong', m.id === S.myId() ? `${m.name} (you)` : m.name), h('small', { dir: 'auto' }, m.about)),
        m.role === 'admin' && h('em', 'Admin'),
        admin && m.id !== S.myId() && iconBtn('close', `Remove ${m.name}`, () => remove(m)))))),
      photos(c),
      h('section.acts', act('broom', 'Clear chat', () => askClear(c.id)),
        act('leave', 'Leave group', () => confirm(`Leave ${c.name}?`, 'You will need the invitation link to come back.', 'Leave group', () => guard(S.leave(c.id))), true)),
    ];
  }

  S.on('panel', render);
  return { root, render };
}

// ---------------------------------------------------------------- own profile (slides over the sidebar)

export function createProfile({ onClose }) {
  const root = h('div.profile', { hidden: true, role: 'region', 'aria-label': 'Your profile' });
  async function changePhoto() {
    const [f] = await pick('image/*', false);
    if (f) guard(squareAvatar(f).then((a) => S.updateMe({ avatar: a })).then(() => toast('Picture updated')));
  }
  const replace = () => confirm('Replace your link?', 'The current link will stop working. Your existing chats stay.', 'Replace link', () => guard(S.resetLink().then(() => toast('New link ready'))), false);
  function render() {
    if (root.hidden) return;
    const me = state.me;
    root.replaceChildren(
      h('header.panel-head', iconBtn('back', 'Back to chats', onClose), h('h2', 'Your profile')),
      h('div.panel-body',
        h('section.who-card',
          h('button.photo', { type: 'button', 'aria-label': 'Change profile picture', onclick: changePhoto }, avatar(me, { size: 128 }), h('span.photo-ic', icon('camera', 20))),
          me.avatarV > 0 && h('button.link', { type: 'button', onclick: () => guard(S.updateMe({ avatar: '' })) }, 'Remove picture')),
        h('section', editable({ label: 'Display name', value: me.name, max: 40, save: (name) => S.updateMe({ name }) })),
        h('section', editable({ label: 'Status', value: me.about, max: 140, multiline: true, save: (about) => S.updateMe({ about }) })),
        h('section', h('span.lab', 'User ID'), h('p.mono', me.handle)),
        h('section', h('h3', 'Your connection link'), h('p.hint', 'Anyone who opens it can start a chat with you.'),
          myLinkBox(h('button.btn', { type: 'button', onclick: replace }, icon('refresh', 18), 'Replace'))),
        h('section', h('p.hint', 'There is no password. This browser is your identity, so clearing its site data gives you a new one and your chats can’t be recovered.'))));
  }
  S.on('me', render);
  return {
    root,
    open: () => { root.hidden = false; render(); root.querySelector('button').focus(); },
    close: () => { root.hidden = true; },
  };
}

// ---------------------------------------------------------------- new chat / group

export function connectDialog(onOpen) {
  const open = (p) => guard(p.then((c) => { d.close(); onOpen(c.id); }));
  const paste = h('input.field', { type: 'text', placeholder: 'Paste a link', 'aria-label': 'Paste a link', autocomplete: 'off', spellcheck: 'false' });
  const name = h('input.field', { type: 'text', placeholder: 'Group name', 'aria-label': 'Group name', maxlength: '60' });
  const connect = (e) => {
    e.preventDefault();
    const m = /(?:^|\/)([cg])\/([\w-]{24})(?![\w-])/.exec(paste.value);
    if (m) open(S.openInvite(m[1], m[2]));
    else { toast('That doesn’t look like a LinkConnect link', true); paste.focus(); }
  };
  const create = (e) => { e.preventDefault(); if (name.value.trim()) open(S.createGroup(name.value.trim())); else name.focus(); };
  const d = dialog({ title: 'New chat', body: [
    h('section', h('h3', 'Send your link'), h('p.hint', 'When a friend opens it, a private chat with you starts.'), myLinkBox()),
    h('section', h('h3', 'Open a friend’s link'), h('form.inline', { onsubmit: connect }, paste, h('button.btn', { type: 'submit' }, 'Connect'))),
    h('section', h('h3', 'Start a group'), h('form.inline', { onsubmit: create }, name, h('button.btn', { type: 'submit' }, 'Create'))),
  ] });
}

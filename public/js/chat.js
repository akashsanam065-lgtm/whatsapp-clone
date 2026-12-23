import * as S from './store.js';
import { state } from './store.js';
import { h, icon, iconBtn, avatar, time, day, sameDay, lastSeen, rich, menu, dialog, copy, bytes, toast, confirm } from './dom.js';
import { emojiPicker, onlyEmoji } from './emoji.js';
import { pick, previewAndSend, lightbox } from './media.js';
import { startCall } from './call.js';

const LABEL = { image: 'Photo', video: 'Video', audio: 'Audio', document: 'Document' };
const KIND_ICON = { image: 'image', video: 'play', audio: 'music', document: 'file' };
export function summary(m) {
  if (m.deleted) return 'This message was deleted';
  if (m.body || !LABEL[m.kind]) return m.body;
  return (['document', 'audio'].includes(m.kind) && (m.media?.name ?? m.name)) || LABEL[m.kind];
}
export const kindIcon = (m, s = 16) => (!m.deleted && KIND_ICON[m.kind] ? icon(KIND_ICON[m.kind], s) : null);

const TICK = { pending: ['clock', 'Sending'], failed: ['alert', 'Not sent'], sent: ['check', 'Sent'], delivered: ['check', 'Delivered'], read: ['check', 'Read'] };
export function tick(status) {
  const [i, label] = TICK[status];
  const el = h('span.tick', { class: status, role: 'img', 'aria-label': label, title: label }, icon(i, 15));
  if (status === 'delivered' || status === 'read') el.append(icon('check', 15));
  return el;
}

function statusLine(c) {
  const t = S.isTyping(c.id);
  if (t.length) return { live: true, text: c.isGroup ? `${t.map((id) => S.nameOf(c, id)).join(', ')} ${t.length > 1 ? 'are' : 'is'} typing…` : 'typing…' };
  if (c.isGroup) return { text: c.members.filter((m) => !m.left).map((m) => (m.id === S.myId() ? 'You' : m.name)).join(', ') };
  const p = S.peer(c);
  if (p.left) return { text: 'no longer connected' };
  return p.online ? { text: 'online', live: true } : { text: lastSeen(p.lastSeen) };
}

export const askClear = (id) => confirm('Clear this chat?', 'All messages will be removed from your view. Other people keep their copy.', 'Clear chat',
  () => S.clearChat(id).then(() => toast('Chat cleared'), (e) => { toast(e.message, true); return false; }));

export function createChat({ onBack, onInfo, emptyView }) {
  const root = h('main.chat', { 'aria-label': 'Conversation' });
  let shown = null, els = null, unreadFrom = null, nodes = new Map(), stick = true;
  const hover = matchMedia('(hover: hover)');

  // Handlers outlive the "sending" state, so they always look up the current version of a message.
  const cur = (m) => S.thread(m.convId).list.find((x) => x.clientId === m.clientId) ?? m;

  // ---------------------------------------------------------------- bubbles

  function mediaNode(m) {
    const src = m.local ?? `/api/messages/${m.id}/media`;
    const { name, w, h: ht, size } = m.media;
    const shaped = (el) => {
      if (w && ht) { el.style.aspectRatio = `${w} / ${ht}`; el.style.width = `${Math.round(Math.min(320, Math.max(150, 340 * w / ht)))}px`; }
      return el;
    };
    if (m.kind === 'image') return shaped(h('button.pic', { type: 'button', 'aria-label': `Open photo ${name}`, onclick: () => lightbox(cur(m)) }, h('img', { src, alt: name, loading: 'lazy', decoding: 'async' })));
    if (m.kind === 'video') return shaped(h('video.pic', { src: m.local ? src : `${src}#t=0.1`, controls: true, playsinline: true, preload: 'metadata' }));
    if (m.kind === 'audio') return h('div.audio', h('span.doc-name', icon('music', 18), name), h('audio', { src, controls: true, preload: 'metadata' }));
    const ext = /\.(\w{1,5})$/.exec(name)?.[1].toUpperCase();
    return h('a.doc', { href: '#', 'aria-label': `Download ${name}`, onclick: (e) => { const x = cur(m); if (x.id) e.currentTarget.href = `/api/messages/${x.id}/media`; else e.preventDefault(); } },
      h('span.doc-ic', icon('file', 24)), h('span', h('span.doc-name', name), h('small', bytes(size) + (ext ? `, ${ext}` : ''))), icon('download', 20));
  }

  function quote(c, r, tag = 'button') {
    return h(`${tag}.quote`, { type: tag === 'button' ? 'button' : null, class: r.senderId === S.myId() ? 'me' : '', onclick: tag === 'button' ? () => jump(r.id) : null },
      h('strong', S.nameOf(c, r.senderId)), h('span', kindIcon(r, 14), summary(r)));
  }

  function jump(id) {
    const m = S.thread(shown).list.find((x) => x.id === id);
    const n = m && nodes.get(m.clientId)?.el;
    if (!n) return toast('That message is further back. Scroll up to load it.');
    n.scrollIntoView({ block: 'center', behavior: 'smooth' });
    n.classList.add('flash');
    setTimeout(() => n.classList.remove('flash'), 1400);
  }

  function build(c, m) {
    if (m.kind === 'system') return { el: h('div.sys', h('span', m.body)) };
    const mine = m.senderId === S.myId();
    const meta = h('span.meta', time(m.at));
    const b = h('div.bubble');
    const el = h('div.row', { class: mine ? 'mine' : 'theirs' }, b);
    if (m.deleted) {
      b.append(h('span.gone', icon('block', 16), mine ? 'You deleted this message' : 'This message was deleted'), meta);
      return { el, meta };
    }
    const jumbo = m.kind === 'text' && !m.reply && onlyEmoji(m.body);
    const hue = avatar({ id: m.senderId, name: '' }).className.match(/hue-\d/)[0];
    b.append(...[
      c.isGroup && !mine && h(`span.who.text-${hue}`, S.nameOf(c, m.senderId)),
      m.reply && quote(c, m.reply),
      m.kind !== 'text' && mediaNode(m),
      m.body && h('span.text', { class: jumbo ? 'jumbo' : '', dir: 'auto' }, rich(m.body)),
      meta,
      h('button.more', { type: 'button', 'aria-label': 'Message options', onclick: (e) => options(c, cur(m), e.currentTarget) }, icon('chevron', 18)),
    ].filter(Boolean));
    if (m.kind === 'image' || m.kind === 'video') b.classList.add('has-pic');
    if (m.body && m.kind !== 'text') b.classList.add('captioned');

    let hold; // press and hold on touch screens
    b.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') hold = setTimeout(() => { navigator.vibrate?.(10); options(c, cur(m), { x: e.clientX, y: e.clientY }); }, 480);
    });
    for (const x of ['pointerup', 'pointercancel', 'pointermove']) b.addEventListener(x, () => clearTimeout(hold));
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      clearTimeout(hold);
      if (!document.querySelector('.menu')) options(c, cur(m), { x: e.clientX, y: e.clientY });
    });
    return { el, meta };
  }

  function options(c, m, anchor) {
    if (!m.id) {
      if (m.failed) menu(anchor, [
        { icon: 'refresh', label: 'Try again', run: () => m.retry?.() },
        { icon: 'trash', label: 'Discard', danger: true, run: () => { const t = S.thread(c.id); t.list = t.list.filter((x) => x.clientId !== m.clientId); S.changed('thread', 'list'); } },
      ]);
      return;
    }
    menu(anchor, [
      { icon: 'reply', label: 'Reply', run: () => setReply(m) },
      m.body && { icon: 'copy', label: 'Copy text', run: () => copy(m.body, 'Copied') },
      m.media && { icon: 'download', label: 'Download', run: () => h('a', { href: `/api/messages/${m.id}/media?download` }).click() },
      { icon: 'trash', label: 'Delete', danger: true, run: () => askDelete(c, m) },
    ]);
  }

  function askDelete(c, m) {
    const mine = m.senderId === S.myId();
    const go = (all) => S.deleteMessage(c, m, all).catch((e) => { toast(e.message, true); return false; });
    dialog({
      title: 'Delete message?', cls: 'small',
      body: h('p', mine ? 'Delete it for everyone in this chat, or only for you.' : 'It will be removed from your view only.'),
      actions: [
        { label: 'Cancel', cls: 'ghost' },
        { label: 'Delete for me', cls: mine ? '' : 'danger', run: () => go(false) },
        mine && { label: 'Delete for everyone', cls: 'danger', run: () => go(true) },
      ].filter(Boolean),
    });
  }

  // ---------------------------------------------------------------- composer

  function setReply(m) {
    if (m) state.replyTo.set(shown, { id: m.id, senderId: m.senderId, kind: m.kind, body: m.body.slice(0, 200), name: m.media?.name });
    else state.replyTo.delete(shown);
    drawReply();
    if (m) els.input.focus();
  }
  function drawReply() {
    const r = state.replyTo.get(shown);
    els.reply.hidden = !r;
    els.reply.replaceChildren(...(r ? [quote(S.active(), r, 'div'), iconBtn('close', 'Cancel reply', () => setReply(null))] : []));
  }
  function grow() {
    const i = els.input;
    i.style.height = 'auto';
    i.style.height = `${Math.min(i.scrollHeight + 3, 140)}px`;
    els.send.disabled = !i.value.trim();
  }
  function submit() {
    const body = els.input.value.trim();
    if (!body) return;
    if ([...body].length > 4000) return toast('Messages can be up to 4000 characters', true);
    const reply = state.replyTo.get(shown) ?? null;
    els.input.value = '';
    state.drafts.delete(shown);
    setReply(null);
    grow();
    unreadFrom = null;
    stick = true;
    S.send(shown, { body, reply });
    els.input.focus();
  }
  function files(list, asDoc) {
    previewAndSend(list, asDoc, state.replyTo.get(shown) ?? null, () => { setReply(null); stick = true; unreadFrom = null; });
  }

  // ---------------------------------------------------------------- frame

  function frame(c) {
    nodes = new Map();
    const input = h('textarea', {
      rows: 1, placeholder: 'Type a message', 'aria-label': 'Type a message', dir: 'auto',
      oninput: () => { grow(); state.drafts.set(shown, input.value); S.typing(shown, !!input.value.trim()); },
      onkeydown: (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && hover.matches) { e.preventDefault(); submit(); }
        else if (e.key === 'Escape' && state.replyTo.has(shown)) { e.stopPropagation(); setReply(null); }
      },
      onpaste: (e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); files(f); } },
    });
    input.value = state.drafts.get(c.id) ?? '';
    els = {
      input,
      reply: h('div.replying', { hidden: true }),
      send: h('button.send-btn', { type: 'button', 'aria-label': 'Send', onclick: submit, onpointerdown: (e) => e.preventDefault() }, icon('send')),
      list: h('div.msgs', { role: 'log', 'aria-label': 'Messages' }),
      head: h('button.peer', { type: 'button', onclick: onInfo }),
      jump: h('button.jump', { type: 'button', 'aria-label': 'Scroll to latest', hidden: true, onclick: () => els.scroll.scrollTo({ top: 1e9, behavior: 'smooth' }) }, icon('down', 20)),
      closed: h('p.closed', { hidden: true }, 'You are no longer connected. Share your link again to start a new conversation.'),
    };
    els.scroll = h('div.scroll', { tabindex: 0, 'aria-label': 'Message history', onscroll }, els.list);
    const insert = (x) => { input.setRangeText(x, input.selectionStart, input.selectionEnd, 'end'); input.dispatchEvent(new Event('input')); };
    els.composer = h('div.composer', els.reply, h('div.bar',
      iconBtn('smile', 'Emoji', (e) => emojiPicker(e.currentTarget, insert)),
      iconBtn('clip', 'Attach', (e) => menu(e.currentTarget, [
        { icon: 'image', label: 'Photos and videos', run: async () => files(await pick('image/*,video/*')) },
        { icon: 'music', label: 'Audio', run: async () => files(await pick('audio/*')) },
        { icon: 'file', label: 'Document', run: async () => files(await pick(''), true) },
      ])),
      input, els.send));
    root.replaceChildren(
      h('header.chat-head', iconBtn('back', 'Back to chats', onBack, 'only-mobile'), els.head,
        iconBtn('phone', 'Audio call', () => startCall(shown, 'audio')),
        iconBtn('video', 'Video call', () => startCall(shown, 'video')),
        iconBtn('info', 'Chat details', onInfo, 'not-mobile'),
        iconBtn('more', 'More', (e) => menu(e.currentTarget, [
          { icon: 'info', label: S.active()?.isGroup ? 'Group details' : 'Contact details', run: onInfo },
          { icon: 'broom', label: 'Clear chat', danger: true, run: () => askClear(shown) },
        ]))),
      h('div.scroll-wrap', els.scroll, els.jump), els.closed, els.composer,
      h('div.drop', icon('clip', 40), 'Drop files to send'));
    grow();
    drawReply();
    if (hover.matches) input.focus();
  }

  const nearBottom = () => !els || els.scroll.scrollHeight - els.scroll.scrollTop - els.scroll.clientHeight < 90;
  S.setNearBottom(nearBottom);
  function onscroll() {
    if (!shown || !S.thread(shown).loaded) return;
    stick = nearBottom();
    els.jump.hidden = stick;
    if (stick) S.markRead(shown);
    if (els.scroll.scrollTop < 250) S.loadOlder(shown);
  }

  function open(id) {
    if (shown && shown !== id) S.typing(shown, false);
    state.active = id;
    if (id) {
      const c = S.active();
      unreadFrom = c.unread ? S.member(c, S.myId()).read : null;
      stick = true;
    }
    S.changed('thread', 'list', 'panel');
  }

  function render() {
    const c = S.active();
    if (!c) { shown = null; els = null; root.replaceChildren(emptyView()); return; }
    if (shown !== c.id) {
      shown = c.id;
      frame(c);
      if (S.thread(c.id).loaded) S.markRead(c.id);
      else S.refreshThread(c.id).then(() => S.markRead(c.id), (e) => toast(e.message, true));
    }
    const st = statusLine(c);
    els.head.replaceChildren(avatar(c.isGroup ? c : S.peer(c), { size: 42, group: c.isGroup }),
      h('span.peer-txt', h('strong', S.title(c)), h('span', { class: st.live ? 'live' : '' }, st.text)));
    const cut = !c.isGroup && c.members.some((m) => m.left);
    els.closed.hidden = !cut;
    els.composer.hidden = cut;
    drawMessages(c);
  }

  // Nodes are kept and reused, so a playing video is never interrupted by a new message.
  function drawMessages(c) {
    const t = S.thread(c.id), out = [], seen = new Set();
    const keyed = (key, make) => { seen.add(key); if (!nodes.has(key)) nodes.set(key, make()); const n = nodes.get(key); out.push(n.el); return n; };
    const note = (key, cls, text) => keyed(key, () => ({ el: h(`div.sys.${cls}`, h('span', text)) }));

    if (!t.loaded) keyed('loading', () => ({ el: h('div.loading', h('i'), h('i'), h('i')) }));
    else {
      if (!t.list.length) note('hello', 'hello', c.isGroup ? 'Share the group link to bring people in.' : `You're connected with ${S.title(c)}. Say hello!`);
      let prev = null, lastAt = null, marked = false;
      for (const m of t.list) {
        if (!lastAt || !sameDay(lastAt, m.at)) { const label = day(m.at); note(`d-${new Date(m.at).toDateString()}-${label}`, 'day', label); prev = null; }
        lastAt = m.at;
        if (unreadFrom !== null && !marked && m.id > unreadFrom && m.senderId !== S.myId() && m.kind !== 'system') { marked = true; note(`u-${unreadFrom}`, 'unread', 'Unread messages'); prev = null; }
        const old = nodes.get(m.clientId);
        if (old && old.deleted !== m.deleted) { old.el.remove(); nodes.delete(m.clientId); }
        const n = keyed(m.clientId, () => Object.assign(build(c, m), { deleted: m.deleted }));
        if (m.kind === 'system') { prev = null; continue; }
        n.el.classList.toggle('first', !prev || prev.senderId !== m.senderId || new Date(m.at) - new Date(prev.at) > 3e5);
        if (m.senderId === S.myId() && !m.deleted) decorate(c, m, n);
        prev = m;
      }
      if (S.isTyping(c.id).length) keyed('typing', () => ({ el: h('div.row.theirs.first', h('div.bubble.dots', { 'aria-hidden': 'true' }, h('i'), h('i'), h('i'))) }));
    }

    const { scroll, list } = els;
    // Keep the reader's place when older messages are added above.
    const anchor = stick ? null : [...list.children].find((n) => n.offsetTop + n.offsetHeight > scroll.scrollTop), was = anchor?.offsetTop;
    for (const [k, n] of nodes) if (!seen.has(k)) { n.el.remove(); nodes.delete(k); }
    out.forEach((n, i) => { if (list.children[i] !== n) list.insertBefore(n, list.children[i] ?? null); });
    if (stick) scroll.scrollTop = scroll.scrollHeight;
    else if (anchor?.isConnected) scroll.scrollTop += anchor.offsetTop - was;
    els.jump.hidden = nearBottom();
  }

  /** Ticks, upload progress and the retry button on my own messages. */
  function decorate(c, m, n) {
    const s = S.receipt(c, m);
    if (n.status !== s) {
      n.tick?.remove();
      n.meta.append(n.tick = tick(s));
      n.status = s;
    }
    const p = m.id || m.failed ? null : m.progress;
    if (p != null && !n.bar) n.el.querySelector('.bubble').prepend(n.bar = h('div.progress', h('i')));
    if (p == null && n.bar) { n.bar.remove(); n.bar = null; }
    if (n.bar) n.bar.firstChild.style.width = `${Math.round(p * 100)}%`;
    if (s === 'failed' && !n.again) n.el.append(n.again = h('button.again', { type: 'button', onclick: () => cur(m).retry?.() }, icon('refresh', 16), 'Not sent. Try again'));
    if (s !== 'failed' && n.again) { n.again.remove(); n.again = null; }
  }

  // The keyboard opening must not push the newest message out of view.
  new ResizeObserver(() => { if (els && stick) els.scroll.scrollTop = els.scroll.scrollHeight; }).observe(root);

  let depth = 0;
  const drag = (v) => { depth = v; root.classList.toggle('dropping', v > 0); };
  root.addEventListener('dragenter', (e) => { if (shown && e.dataTransfer.types.includes('Files')) drag(depth + 1); });
  root.addEventListener('dragleave', () => { if (depth) drag(depth - 1); });
  root.addEventListener('dragover', (e) => e.preventDefault());
  root.addEventListener('drop', (e) => { e.preventDefault(); drag(0); if (shown && e.dataTransfer.files.length) files([...e.dataTransfer.files]); });

  S.on('thread', render);
  return { root, open, render };
}

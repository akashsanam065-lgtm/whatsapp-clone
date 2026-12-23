import { api } from './api.js';
import * as S from './store.js';
import { state } from './store.js';
import { h, icon, iconBtn, avatar, toast } from './dom.js';

const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:global.stun.twilio.com:3478'] }] };

let active = null; // { convId, callId, kind, out, status, pc, local, remote, localStream, remoteStream, els, ringTimer }
const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

function convFor(id) { return state.convs.get(id); }
function peerName(c) { return c?.isGroup ? c.name : S.peer(c).name; }

async function signal(convId, body) {
  try { await api('POST', `/api/conversations/${convId}/call`, body); }
  catch (e) { toast(e.message, true); }
}

function cleanup(msg) {
  if (!active) return;
  clearTimeout(active.ringTimer);
  active.pc?.close();
  active.localStream?.getTracks().forEach((t) => t.stop());
  active.els?.root.remove();
  if (msg) toast(msg);
  active = null;
}

function setStatus(s) { if (active) { active.status = s; active.els.status.textContent = s; } }

function bindPeer() {
  const pc = new RTCPeerConnection(ICE);
  active.pc = pc;
  pc.ontrack = (e) => {
    e.streams[0]?.getTracks().forEach((t) => active.remoteStream.addTrack(t));
    active.els.remote.srcObject = active.remoteStream;
  };
  pc.onicecandidate = (e) => {
    if (e.candidate) signal(active.convId, { action: 'ice', callId: active.callId, to: active.to, kind: active.kind, data: e.candidate.toJSON() });
  };
  pc.onconnectionstatechange = () => {
    if (!active) return;
    if (pc.connectionState === 'connected') setStatus(active.kind === 'video' ? 'Video call' : 'Audio call');
    if (['failed', 'disconnected'].includes(pc.connectionState)) endCall('Call ended');
  };
  active.localStream.getTracks().forEach((t) => pc.addTrack(t, active.localStream));
  return pc;
}

async function getMedia(kind) {
  return navigator.mediaDevices.getUserMedia({ audio: true, video: kind === 'video' ? { facingMode: 'user' } : false });
}

function ui(c, kind, incoming) {
  const name = peerName(c);
  const remote = h('video.call-remote', { autoplay: true, playsinline: true });
  const local = h('video.call-local', { autoplay: true, playsinline: true, muted: true });
  const status = h('p.call-status', incoming ? `Incoming ${kind} call...` : 'Calling...');
  const title = h('h2', name);
  const top = h('div.call-top', avatar(c.isGroup ? c : S.peer(c), { size: 84, group: c.isGroup }), title, status);
  const media = h('div.call-media', { class: kind === 'video' ? '' : 'audio-only' }, remote, local);
  const btn = (ic, label, cls, onclick) => h('button.call-btn', { type: 'button', class: cls, 'aria-label': label, title: label, onclick }, icon(ic, 24));
  const mute = btn('mic', 'Mute', '', () => toggleMute(mute));
  const cam = btn('video', 'Turn camera off', '', () => toggleCam(cam));
  const hang = btn('phoneOff', 'End call', 'danger', () => endCall('Call ended', true));
  const actions = h('div.call-actions', mute, ...(kind === 'video' ? [cam] : []), hang);
  const accept = btn('phone', 'Accept', 'accept', () => acceptCall());
  const decline = btn('phoneOff', 'Decline', 'danger', () => declineCall());
  const incomingActions = h('div.call-actions', accept, decline);
  const root = h('div.call-overlay', { role: 'dialog', 'aria-label': 'Call' }, h('div.call-card', media, top, incoming ? incomingActions : actions));
  if (kind !== 'video') cam.hidden = true;
  document.body.append(root);
  return { root, remote, local, status, actions, incomingActions, mute, cam, title };
}

function toggleMute(btn) {
  if (!active?.localStream) return;
  const track = active.localStream.getAudioTracks()[0];
  if (!track) return;
  track.enabled = !track.enabled;
  btn.replaceChildren(icon(track.enabled ? 'mic' : 'micOff', 24));
  btn.classList.toggle('off', !track.enabled);
}
function toggleCam(btn) {
  if (!active?.localStream) return;
  const track = active.localStream.getVideoTracks()[0];
  if (!track) return;
  track.enabled = !track.enabled;
  btn.replaceChildren(icon(track.enabled ? 'video' : 'videoOff', 24));
  btn.classList.toggle('off', !track.enabled);
}

export async function startCall(convId, kind) {
  const c = convFor(convId);
  if (!c) return;
  if (c.isGroup) return toast('Audio and video calls are available in direct chats for now.');
  if (active) return toast('You are already in a call.');
  if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) return toast('Calling is not supported in this browser.', true);
  const callId = rid();
  const to = S.peer(c).id;
  const els = ui(c, kind, false);
  active = { convId, callId, kind, out: true, status: 'calling', pc: null, localStream: null, remoteStream: new MediaStream(), els, to, pendingIce: [], ringTimer: null };
  try {
    active.localStream = await getMedia(kind);
    els.local.srcObject = active.localStream;
    bindPeer();
    const offer = await active.pc.createOffer();
    await active.pc.setLocalDescription(offer);
    await signal(convId, { action: 'invite', callId, kind, to, data: { sdp: active.pc.localDescription } });
    active.ringTimer = setTimeout(() => { if (active?.callId === callId && active.status === 'calling') endCall('No answer', true); }, 45000);
  } catch (e) {
    console.error(e);
    cleanup('Could not start the call.');
    signal(convId, { action: 'hangup', callId, kind, to });
  }
}

async function acceptCall() {
  if (!active || !active.incomingOffer) return;
  try {
    active.localStream = await getMedia(active.kind);
    active.els.local.srcObject = active.localStream;
    bindPeer();
    await active.pc.setRemoteDescription(active.incomingOffer);
    // flush queued ICE
    for (const c of (active.pendingIce || [])) await active.pc.addIceCandidate(c).catch(() => {});
    active.pendingIce = [];
    const answer = await active.pc.createAnswer();
    await active.pc.setLocalDescription(answer);
    await signal(active.convId, { action: 'answer', callId: active.callId, kind: active.kind, to: active.to, data: { sdp: active.pc.localDescription } });
    active.els.incomingActions.replaceWith(active.els.actions);
    setStatus('Connecting...');
  } catch (e) {
    console.error(e);
    declineCall('Could not join the call.');
  }
}

function declineCall(msg = 'Call declined') {
  if (!active) return;
  const { convId, callId, kind, to } = active;
  signal(convId, { action: 'decline', callId, kind, to });
  cleanup(msg);
}

export function endCall(msg = 'Call ended', notify = false) {
  if (!active) return;
  const { convId, callId, kind, to } = active;
  if (notify) signal(convId, { action: 'hangup', callId, kind, to });
  cleanup(msg);
}

function incoming(e) {
  const c = convFor(e.convId);
  if (!c) return;
  if (active) { signal(e.convId, { action: 'busy', callId: e.callId, kind: e.kind, to: e.from }); return; }
  const els = ui(c, e.kind, true);
  active = { convId: e.convId, callId: e.callId, kind: e.kind, out: false, status: 'ringing', pc: null, localStream: null, remoteStream: new MediaStream(), els, to: e.from, incomingOffer: e.data?.sdp, pendingIce: [], ringTimer: null };
  active.ringTimer = setTimeout(() => { if (active?.callId === e.callId && active.status === 'ringing') declineCall('Missed call'); }, 45000);
}

export async function handleCallEvent(e) {
  if (!active || e.callId !== active.callId) {
    if (e.action === 'invite') incoming(e);
    return;
  }
  if (e.action === 'answer' && active.out) {
    clearTimeout(active.ringTimer);
    await active.pc?.setRemoteDescription(e.data?.sdp).catch(console.error);
    setStatus('Connecting...');
    return;
  }
  if (e.action === 'ice' && e.data) {
    if (active.pc?.remoteDescription) await active.pc.addIceCandidate(e.data).catch(() => {});
    else { active.pendingIce = active.pendingIce || []; active.pendingIce.push(e.data); }
    return;
  }
  if (e.action === 'decline') return cleanup('Call declined');
  if (e.action === 'busy') return cleanup('Busy on another call');
  if (e.action === 'hangup') return cleanup('Call ended');
}

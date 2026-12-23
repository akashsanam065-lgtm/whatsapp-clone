import { randomBytes, createHash, randomInt } from 'node:crypto';

export class ApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

export const token = () => randomBytes(18).toString('base64url');
export const sha256 = (s) => createHash('sha256').update(s).digest('hex');

const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export const handle = () => {
  const s = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return `LC-${s.slice(0, 4)}-${s.slice(4)}`;
};

const ADJ = ['Amber', 'Brave', 'Calm', 'Clever', 'Coral', 'Gentle', 'Golden', 'Happy', 'Jade', 'Lucky', 'Mellow', 'Misty', 'Quick', 'Quiet', 'Silver', 'Sunny', 'Swift', 'Teal', 'Violet', 'Witty'];
const NOUN = ['Badger', 'Cedar', 'Comet', 'Dolphin', 'Falcon', 'Heron', 'Koala', 'Lotus', 'Lynx', 'Maple', 'Otter', 'Panda', 'Parrot', 'Peacock', 'Robin', 'Sparrow', 'Tiger', 'Tulip', 'Turtle', 'Willow'];
export const randomName = () => `${ADJ[randomInt(ADJ.length)]} ${NOUN[randomInt(NOUN.length)]}`;

// Control characters, zero-width joins used for spoofing, and bidi overrides. Keeps \n, \t and
// U+200D (needed by emoji such as 👨‍👩‍👧) and U+200C (needed by several Indic scripts).
const UNSAFE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;

export function text(value, { max, field, multiline = false, required = false }) {
  if (value == null) value = '';
  if (typeof value !== 'string') throw new ApiError(400, 'bad_request', `${field} must be text.`);
  let s = value.normalize('NFC').replace(/\r\n?/g, '\n').replace(UNSAFE, '');
  s = multiline ? s.replace(/\n{4,}/g, '\n\n\n').trim() : s.replace(/\s+/g, ' ').trim();
  if (required && !s) throw new ApiError(400, 'bad_request', `${field} can't be empty.`);
  if ([...s].length > max) throw new ApiError(400, 'too_long', `${field} can be up to ${max} characters.`);
  return s;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function uuid(v) {
  if (typeof v !== 'string' || !UUID.test(v)) throw new ApiError(404, 'not_found', 'Not found.');
  return v.toLowerCase();
}
export function id(v, optional = false) {
  if (optional && v == null) return null;
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 0) throw new ApiError(400, 'bad_request', 'Invalid message reference.');
  return n;
}
export function dimension(v) {
  const n = Math.round(Number(v));
  return n > 0 && n < 20000 ? n : null;
}

export function avatar(v) {
  if (v === undefined) return null;
  if (v === null || v === '') return '';
  const m = typeof v === 'string' && /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(v);
  if (!m || v.length > 90000) throw new ApiError(400, 'bad_avatar', 'That picture could not be used. Try a different one.');
  if (!sniff(Buffer.from(m[2], 'base64'))) throw new ApiError(400, 'bad_avatar', 'That picture could not be used. Try a different one.');
  return m[2];
}
// Type is taken from the bytes, never from what the client claims.
export function sniff(b) {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b.subarray(0, 4).toString('latin1') === '\x89PNG') return 'image/png';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

const INLINE = {
  image: ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif'],
  video: ['video/mp4', 'video/webm', 'video/quicktime', 'video/ogg', 'video/3gpp'],
  audio: ['audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/webm', 'audio/flac', 'audio/3gpp', 'audio/amr'],
};
// Anything that isn't a known media type (including SVG and HTML) is a document, which is always
// served as a download and never rendered.
export function fileKind(mime, asDocument) {
  if (!asDocument) for (const k in INLINE) if (INLINE[k].includes(mime)) return k;
  return 'document';
}
export const MAX_FILE = 25 * 1024 * 1024;

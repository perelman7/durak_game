export const ROOM_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

const ID_LEN = 10;
const ID_RE = new RegExp(`^[${ROOM_ALPHABET}]{${ID_LEN}}$`);

function format(raw: string): string {
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 10)}`;
}

export function newRoomId(): string {
  // Отбрасываем байты ≥ 248 (= 8·31), чтобы распределение по алфавиту было равномерным.
  const n = ROOM_ALPHABET.length;
  const limit = Math.floor(256 / n) * n;
  let raw = '';
  while (raw.length < ID_LEN) {
    for (const b of globalThis.crypto.getRandomValues(new Uint8Array(16))) {
      if (b < limit && raw.length < ID_LEN) raw += ROOM_ALPHABET[b % n];
    }
  }
  return format(raw);
}

export function normalizeRoomId(input: string): string | null {
  let s = input.trim();
  const at = s.indexOf('#room=');
  if (at >= 0) s = s.slice(at + '#room='.length);
  s = s.toLowerCase().replace(/[\s-]/g, '');
  return ID_RE.test(s) ? format(s) : null;
}

export function parseHash(hash: string): string | null {
  const m = /^#room=(.*)$/.exec(hash);
  return m ? normalizeRoomId(m[1]!) : null;
}

export function roomLink(roomId: string, href: string): string {
  const hashAt = href.indexOf('#');
  const base = hashAt >= 0 ? href.slice(0, hashAt) : href;
  return `${base}#room=${roomId}`;
}

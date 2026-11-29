// Только Web Crypto (globalThis.crypto) — работает и в браузере, и в Node ≥ 19.

const subtle = (): SubtleCrypto => globalThis.crypto.subtle;
const SALT = 'durak-p2p-v1';
const ITERATIONS = 100_000;
const IV_LEN = 12;

export function utf8(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

export function toHex(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += x.toString(16).padStart(2, '0');
  return s;
}

export function fromHex(h: string): Uint8Array {
  if (h.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(h)) throw new Error('Invalid hex');
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function toB64(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
}

export function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// Web Crypto типизирован под ArrayBuffer-backed view — копируем, чтобы не зависеть от источника буфера.
const buf = (b: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(b);

export async function sha256(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await subtle().digest('SHA-256', buf(data)));
}

export async function deriveKey(roomId: string): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', buf(utf8(roomId)), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: buf(utf8(SALT)), iterations: ITERATIONS },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/**
 * Публичный идентификатор комнаты (например, тег топика в Nostr). Та же стоимость PBKDF2,
 * что у ключа, но другая соль: по топику нельзя быстро перебрать ID комнаты,
 * и он не совпадает с материалом ключа.
 */
export async function deriveTopic(roomId: string): Promise<string> {
  const base = await subtle().importKey('raw', buf(utf8(roomId)), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle().deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: buf(utf8(SALT + ':topic')), iterations: ITERATIONS },
    base,
    128,
  );
  return toHex(new Uint8Array(bits));
}

export async function encrypt(key: CryptoKey, data: Uint8Array): Promise<Uint8Array> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_LEN));
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, buf(data)));
  const out = new Uint8Array(IV_LEN + ct.length);
  out.set(iv, 0);
  out.set(ct, IV_LEN);
  return out;
}

export async function decrypt(key: CryptoKey, data: Uint8Array): Promise<Uint8Array> {
  if (data.length < IV_LEN + 16) throw new Error('Ciphertext too short');
  const iv = buf(data.subarray(0, IV_LEN));
  const ct = buf(data.subarray(IV_LEN));
  return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv }, key, ct));
}

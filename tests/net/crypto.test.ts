import { describe, expect, it } from 'vitest';
import { decrypt, deriveKey, encrypt, fromB64, fromHex, sha256, toB64, toHex, utf8 } from '../../src/net/crypto';

describe('crypto', () => {
  it('hex/b64 roundtrip', () => {
    const b = new Uint8Array([0, 1, 127, 128, 255]);
    expect(toHex(b)).toBe('00017f80ff');
    expect(fromHex('00017f80ff')).toEqual(b);
    expect(fromB64(toB64(b))).toEqual(b);
    expect(() => fromHex('abc')).toThrow();
    expect(() => fromHex('zz')).toThrow();
  });

  it('sha256 known vector', async () => {
    expect(toHex(await sha256(utf8('abc')))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('encrypt roundtrip', async () => {
    const k = await deriveKey('abcd-efgh-jk');
    const x = utf8('hello durak');
    const e1 = await encrypt(k, x);
    const e2 = await encrypt(k, x);
    expect(await decrypt(k, e1)).toEqual(x);
    expect(toHex(e1)).not.toBe(toHex(e2));
  });

  it('wrong room key fails', async () => {
    const k1 = await deriveKey('abcd-efgh-jk');
    const k2 = await deriveKey('abcd-efgh-jm');
    const e = await encrypt(k1, utf8('secret'));
    await expect(decrypt(k2, e)).rejects.toThrow();
  });

  it('tampered data fails', async () => {
    const k = await deriveKey('abcd-efgh-jk');
    const e = await encrypt(k, utf8('secret'));
    e[e.length - 1] = e[e.length - 1]! ^ 1;
    await expect(decrypt(k, e)).rejects.toThrow();
    await expect(decrypt(k, new Uint8Array(5))).rejects.toThrow();
  });

  it('same id same key', async () => {
    const e = await encrypt(await deriveKey('abcd-efgh-jk'), utf8('x'));
    expect(await decrypt(await deriveKey('abcd-efgh-jk'), e)).toEqual(utf8('x'));
  });
});

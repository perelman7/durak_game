import { describe, expect, it } from 'vitest';
import { newRoomId, normalizeRoomId, parseHash, ROOM_ALPHABET, roomLink } from '../../src/net/roomId';

const RE = /^[a-hj-km-np-z2-9]{4}-[a-hj-km-np-z2-9]{4}-[a-hj-km-np-z2-9]{2}$/;

describe('roomId', () => {
  it('alphabet', () => {
    expect(ROOM_ALPHABET).toBe('abcdefghjkmnpqrstuvwxyz23456789');
  });

  it('newRoomId format', () => {
    const ids = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      const id = newRoomId();
      expect(id).toMatch(RE);
      ids.add(id);
    }
    expect(ids.size).toBe(1000);
  });

  it('normalizeRoomId', () => {
    expect(normalizeRoomId('ABCD EFGH JK')).toBe('abcd-efgh-jk');
    expect(normalizeRoomId('abcdefghjk')).toBe('abcd-efgh-jk');
    expect(normalizeRoomId('  abcd-efgh-jk  ')).toBe('abcd-efgh-jk');
    expect(normalizeRoomId('https://x.io/d/#room=abcd-efgh-jk')).toBe('abcd-efgh-jk');
    expect(normalizeRoomId('#room=ABCDEFGHJK')).toBe('abcd-efgh-jk');
    expect(normalizeRoomId('abc')).toBeNull();
    expect(normalizeRoomId('abcd-efgh-j0')).toBeNull();
    expect(normalizeRoomId('abcd-efgh-jkm')).toBeNull();
    expect(normalizeRoomId('')).toBeNull();
  });

  it('parseHash', () => {
    expect(parseHash('')).toBeNull();
    expect(parseHash('#')).toBeNull();
    expect(parseHash('#room=abcd-efgh-jk')).toBe('abcd-efgh-jk');
    expect(parseHash('#room=bad')).toBeNull();
    expect(parseHash('#other=abcd-efgh-jk')).toBeNull();
  });

  it('roomLink', () => {
    expect(roomLink('abcd-efgh-jk', 'https://x.io/d/?a=1#old')).toBe('https://x.io/d/?a=1#room=abcd-efgh-jk');
    expect(roomLink('abcd-efgh-jk', 'https://x.io/d/')).toBe('https://x.io/d/#room=abcd-efgh-jk');
    expect(parseHash(new URL(roomLink('abcd-efgh-jk', 'https://x.io/')).hash)).toBe('abcd-efgh-jk');
  });
});

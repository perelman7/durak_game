import { describe, expect, it } from 'vitest';
import { iceServers, STUN_SERVERS } from '../../src/net/iceServers';

const TURN_ENV = {
  VITE_TURN_URLS: 'turns:turn.example.com:443?transport=tcp, turn:turn.example.com:443?transport=tcp,turn:turn.example.com:3478',
  VITE_TURN_USERNAME: 'user',
  VITE_TURN_CREDENTIAL: 'secret',
};

describe('iceServers', () => {
  it('without env → only STUN, at least 3', () => {
    const list = iceServers({});
    expect(STUN_SERVERS.length).toBeGreaterThanOrEqual(3);
    expect(list).toEqual(STUN_SERVERS.map((urls) => ({ urls })));
    for (const s of list) expect(String(s.urls)).toMatch(/^stun:/);
  });

  it('with all three variables → TURN at the end, urls split by comma', () => {
    const list = iceServers(TURN_ENV);
    expect(list.slice(0, STUN_SERVERS.length)).toEqual(STUN_SERVERS.map((urls) => ({ urls })));
    expect(list.slice(STUN_SERVERS.length)).toEqual([
      {
        urls: [
          'turns:turn.example.com:443?transport=tcp',
          'turn:turn.example.com:443?transport=tcp',
          'turn:turn.example.com:3478',
        ],
        username: 'user',
        credential: 'secret',
      },
    ]);
  });

  it('any variable missing → no TURN', () => {
    for (const k of Object.keys(TURN_ENV) as (keyof typeof TURN_ENV)[]) {
      const env: Record<string, string | undefined> = { ...TURN_ENV, [k]: undefined };
      expect(iceServers(env)).toHaveLength(STUN_SERVERS.length);
      expect(iceServers({ ...TURN_ENV, [k]: '  ' })).toHaveLength(STUN_SERVERS.length);
    }
  });
});

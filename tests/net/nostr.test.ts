import { afterEach, describe, expect, it, vi } from 'vitest';
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure';
import { deriveKey, encrypt, sha256, toB64, toHex, utf8 } from '../../src/net/crypto';
import { createNostrTransport, NOSTR_KIND, roomTopic, type RelayPool } from '../../src/net/nostrTransport';
import type { Transport } from '../../src/net/transport';

type Ev = { content: string; tags: string[][]; kind?: number; id?: string };

class FakePool implements RelayPool {
  subs = new Set<{ filter: Record<string, unknown>; onEvent: (ev: Ev) => void }>();
  published: Ev[] = [];

  publish(_relays: string[], event: object): void {
    const ev = event as Ev;
    this.published.push(ev);
    for (const s of [...this.subs]) {
      const tags = s.filter['#t'] as string[];
      const kinds = s.filter.kinds as number[];
      const t = ev.tags.find((x) => x[0] === 't')?.[1];
      if (kinds.includes(ev.kind!) && t && tags.includes(t)) queueMicrotask(() => s.onEvent(ev));
    }
  }

  subscribe(_relays: string[], filter: object, onEvent: (ev: Ev) => void) {
    const s = { filter: filter as Record<string, unknown>, onEvent };
    this.subs.add(s);
    return { close: () => void this.subs.delete(s) };
  }
}

const ROOM = 'abcd-efgh-jk';
const text = (b: Uint8Array) => new TextDecoder().decode(b);

describe('nostr transport', () => {
  const open: Transport[] = [];
  afterEach(() => {
    for (const t of open.splice(0)) t.close();
  });

  it('nostr roundtrip', async () => {
    const pool = new FakePool();
    const key = await deriveKey(ROOM);
    const mk = (id: string) => {
      const t = createNostrTransport({ roomId: ROOM, selfId: id, key, pool });
      open.push(t);
      return t;
    };
    const a = mk('a');
    const b = mk('b');
    const c = mk('c');
    const joinsOfA: string[] = [];
    a.onPeer((p, e) => joinsOfA.push(`${p}:${e}`));

    // ping → join
    await vi.waitFor(() => {
      expect(a.peers().sort()).toEqual(['b', 'c']);
      expect(b.peers().sort()).toEqual(['a', 'c']);
    });

    // адресное сообщение доходит только адресату
    const atB: string[] = [];
    const atC: string[] = [];
    b.onMessage((f, d) => atB.push(`${f}:${text(d)}`));
    c.onMessage((f, d) => atC.push(`${f}:${text(d)}`));
    a.send('b', utf8('hello'));
    await vi.waitFor(() => expect(atB).toEqual(['a:hello']));
    await new Promise((r) => setTimeout(r, 30));
    expect(atC).toEqual([]);

    const ev = pool.published.at(-1)!;
    expect(ev.kind).toBe(NOSTR_KIND);
    expect(ev.tags).toContainEqual(['t', await roomTopic(ROOM)]);
    expect(ev.content).not.toContain('hello');

    // мусорный content и чужой ключ игнорируются
    const topic = await roomTopic(ROOM);
    const sk = generateSecretKey();
    const sign = (content: string) =>
      finalizeEvent({ kind: NOSTR_KIND, created_at: Math.floor(Date.now() / 1000), tags: [['t', topic]], content }, sk);
    pool.publish([], sign('garbage!!'));
    const otherKey = await deriveKey('zzzz-zzzz-zz');
    const forged = await encrypt(otherKey, utf8(JSON.stringify({ from: 'evil', to: '*' })));
    pool.publish([], sign(toB64(forged)));
    const forgedToB = await encrypt(otherKey, utf8(JSON.stringify({ from: 'evil', to: 'b', d: toB64(utf8('x')) })));
    pool.publish([], sign(toB64(forgedToB)));
    await new Promise((r) => setTimeout(r, 50));
    expect(a.peers()).not.toContain('evil');
    expect(b.peers()).not.toContain('evil');
    expect(atB).toEqual(['a:hello']);
    expect(joinsOfA.filter((e) => e.startsWith('evil'))).toEqual([]);
  });

  it('subscribes by topic and leaves after 12s silence', async () => {
    // Web Crypto асинхронен по-настоящему, поэтому подменяем только интервалы и часы,
    // а setTimeout оставляем живым, чтобы дождаться шифрования.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    const tick = async (ms: number) => {
      vi.advanceTimersByTime(ms);
      // с запасом: при параллельном прогоне Web Crypto бывает медленнее
      await new Promise((r) => setTimeout(r, 100));
    };
    try {
      const pool = new FakePool();
      const key = await deriveKey(ROOM);
      const a = createNostrTransport({ roomId: ROOM, selfId: 'a', key, pool });
      const b = createNostrTransport({ roomId: ROOM, selfId: 'b', key, pool });
      open.push(a);
      await tick(100);
      const filter = [...pool.subs][0]!.filter;
      expect(filter.kinds).toEqual([NOSTR_KIND]);
      expect(filter['#t']).toEqual([await roomTopic(ROOM)]);
      expect(typeof filter.since).toBe('number');

      await tick(3100);
      expect(a.peers()).toEqual(['b']);
      const events: string[] = [];
      a.onPeer((p, e) => events.push(`${p}:${e}`));
      b.close();
      await tick(11_000);
      expect(events).toEqual([]);
      await tick(3000);
      expect(events).toEqual(['b:leave']);
      expect(a.peers()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('topic is slow-derived, not a plain hash of room id', async () => {
    const topic = await roomTopic(ROOM);
    expect(topic).toMatch(/^[0-9a-f]{32}$/);
    expect(topic).not.toBe(toHex(await sha256(utf8('durak-p2p-v1:' + ROOM))).slice(0, 32));
    expect(await roomTopic('zzzz-zzzz-zz')).not.toBe(topic);
  });

  it('drops replayed event ids', async () => {
    const pool = new FakePool();
    const key = await deriveKey(ROOM);
    const a = createNostrTransport({ roomId: ROOM, selfId: 'a', key, pool });
    const b = createNostrTransport({ roomId: ROOM, selfId: 'b', key, pool });
    open.push(a, b);
    await vi.waitFor(() => expect(b.peers()).toEqual(['a']));
    const got: string[] = [];
    b.onMessage((_f, d) => got.push(text(d)));
    a.send('b', utf8('once'));
    await vi.waitFor(() => expect(got).toEqual(['once']));
    const ev = pool.published.at(-1)!;
    expect(ev.id).toBeTruthy();
    pool.publish([], ev);
    await new Promise((r) => setTimeout(r, 50));
    expect(got).toEqual(['once']);
  });

  it('rate-limits reply pings to new peers', async () => {
    const pool = new FakePool();
    const key = await deriveKey(ROOM);
    const a = createNostrTransport({ roomId: ROOM, selfId: 'a', key, pool });
    open.push(a);
    await vi.waitFor(() => expect(pool.subs.size).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    const before = pool.published.length;
    const topic = await roomTopic(ROOM);
    const sk = generateSecretKey();
    for (let i = 0; i < 20; i++) {
      const content = toB64(await encrypt(key, utf8(JSON.stringify({ from: `fake${i}`, to: '*' }))));
      pool.publish([], finalizeEvent({ kind: NOSTR_KIND, created_at: Math.floor(Date.now() / 1000), tags: [['t', topic]], content }, sk));
    }
    await vi.waitFor(() => expect(a.peers()).toHaveLength(20));
    await new Promise((r) => setTimeout(r, 50));
    expect(pool.published.length - before - 20).toBe(1);
  });
});

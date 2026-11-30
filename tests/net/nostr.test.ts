import { afterEach, describe, expect, it, vi } from 'vitest';
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure';
import { deriveKey, encrypt, sha256, toB64, toHex, utf8 } from '../../src/net/crypto';
import { createNostrTransport, NOSTR_KIND, PROBE_MS, roomTopic, STALL_MS, type RelayPool } from '../../src/net/nostrTransport';
import type { Transport } from '../../src/net/transport';

type Ev = { content: string; tags: string[][]; kind?: number; id?: string; pubkey?: string };
type Sub = { relays: string[]; filter: Record<string, unknown>; onEvent: (ev: Ev) => void };

class FakePool implements RelayPool {
  subs = new Set<Sub>();
  published: Ev[] = [];
  publishedTo: string[][] = [];
  /** Реле, которые молча перестали доставлять события (как «замёрзший» WebSocket). */
  stalled = new Set<string>();
  closed: { relay: string; at: number }[] = [];
  subscribed: { relay: string; at: number }[] = [];

  publish(relays: string[], event: object): void {
    this.published.push(event as Ev);
    this.publishedTo.push(relays);
    this.deliver(event as Ev, relays);
  }

  /** Событие от постороннего — приходит во все подписки. */
  inject(event: object): void {
    this.deliver(event as Ev);
  }

  private deliver(ev: Ev, relays?: string[]): void {
    for (const s of [...this.subs]) {
      if (relays && !s.relays.some((r) => relays.includes(r))) continue;
      if (s.relays.every((r) => this.stalled.has(r))) continue;
      const tags = s.filter['#t'] as string[];
      const kinds = s.filter.kinds as number[];
      const t = ev.tags.find((x) => x[0] === 't')?.[1];
      if (kinds.includes(ev.kind!) && t && tags.includes(t)) queueMicrotask(() => s.onEvent(ev));
    }
  }

  subscribe(relays: string[], filter: object, onEvent: (ev: Ev) => void) {
    const s = { relays, filter: filter as Record<string, unknown>, onEvent };
    this.subs.add(s);
    for (const relay of relays) this.subscribed.push({ relay, at: Date.now() });
    return { close: () => void this.subs.delete(s) };
  }

  close(relays: string[]): void {
    for (const relay of relays) this.closed.push({ relay, at: Date.now() });
  }
}

class FakeDoc extends EventTarget {
  visibilityState: DocumentVisibilityState = 'visible';
  set(v: DocumentVisibilityState): void {
    this.visibilityState = v;
    this.dispatchEvent(new Event('visibilitychange'));
  }
}

const ROOM = 'abcd-efgh-jk';
// Настоящий setTimeout: Web Crypto асинхронен по-настоящему, его надо дождаться и при фейковых таймерах.
const realSetTimeout = globalThis.setTimeout;
const realSleep = (ms: number) => new Promise((r) => realSetTimeout(r, ms));
const FAKE = ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] as const;
/** Двигает фейковое время шагами по 1 с, давая шифрованию отработать на каждом шаге. */
async function advance(ms: number, step = 1000): Promise<void> {
  for (let t = 0; t < ms; t += step) {
    vi.advanceTimersByTime(Math.min(step, ms - t));
    await realSleep(15);
  }
}
const R1 = 'wss://r1';
const R2 = 'wss://r2';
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
    pool.inject(sign('garbage!!'));
    const otherKey = await deriveKey('zzzz-zzzz-zz');
    const forged = await encrypt(otherKey, utf8(JSON.stringify({ from: 'evil', to: '*' })));
    pool.inject(sign(toB64(forged)));
    const forgedToB = await encrypt(otherKey, utf8(JSON.stringify({ from: 'evil', to: 'b', d: toB64(utf8('x')) })));
    pool.inject(sign(toB64(forgedToB)));
    await new Promise((r) => setTimeout(r, 50));
    expect(a.peers()).not.toContain('evil');
    expect(b.peers()).not.toContain('evil');
    expect(atB).toEqual(['a:hello']);
    expect(joinsOfA.filter((e) => e.startsWith('evil'))).toEqual([]);
  });

  it('subscribes by topic and leaves after 20s silence', async () => {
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

      await tick(5100);
      expect(a.peers()).toEqual(['b']);
      const events: string[] = [];
      a.onPeer((p, e) => events.push(`${p}:${e}`));
      b.close();
      await tick(18_000);
      expect(events).toEqual([]);
      await tick(5000);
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
    pool.inject(ev);
    await new Promise((r) => setTimeout(r, 50));
    expect(got).toEqual(['once']);
  });

  it('rate-limits reply pings to new peers', async () => {
    const pool = new FakePool();
    const key = await deriveKey(ROOM);
    const a = createNostrTransport({ roomId: ROOM, selfId: 'a', key, pool, relays: [R1] });
    open.push(a);
    await vi.waitFor(() => expect(pool.subs.size).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    const before = pool.published.length;
    const topic = await roomTopic(ROOM);
    const sk = generateSecretKey();
    for (let i = 0; i < 20; i++) {
      const content = toB64(await encrypt(key, utf8(JSON.stringify({ from: `fake${i}`, to: '*' }))));
      pool.inject(finalizeEvent({ kind: NOSTR_KIND, created_at: Math.floor(Date.now() / 1000), tags: [['t', topic]], content }, sk));
    }
    await vi.waitFor(() => expect(a.peers()).toHaveLength(20));
    await new Promise((r) => setTimeout(r, 50));
    expect(pool.published.length - before).toBe(1); // один ответный пинг на 20 новичков
  });

  describe('relay watchdog', () => {
    afterEach(() => vi.useRealTimers());

    async function start(ids: string[], doc?: FakeDoc) {
      vi.useFakeTimers({ toFake: [...FAKE] });
      const pool = new FakePool();
      const key = await deriveKey(ROOM);
      const ts = ids.map((id) => createNostrTransport({ roomId: ROOM, selfId: id, key, pool, relays: [R1, R2], doc }));
      open.push(...ts);
      await vi.waitFor(() => expect(pool.subs.size).toBe(2 * ids.length), { interval: 5 });
      await advance(100, 100);
      return { pool, ts };
    }

    it('stalled relay reconnects', async () => {
      const {
        pool,
        ts: [a, b],
      } = await start(['a', 'b']);
      await advance(5000);
      expect(a!.peers()).toEqual(['b']);

      pool.stalled.add(R2);
      const stalledAt = Date.now();
      await advance(STALL_MS - 2000);
      expect(pool.closed).toEqual([]);

      await advance(4000);
      expect(pool.closed.map((c) => c.relay)).toEqual([R2, R2]); // у a и у b

      await advance(1000);
      const resub = pool.subscribed.filter((x) => x.relay === R2 && x.at > stalledAt);
      expect(resub).toHaveLength(2);
      for (const r of resub) expect(r.at - pool.closed[0]!.at).toBe(1000);

      // Сообщения продолжают доходить через R1.
      const got: string[] = [];
      b!.onMessage((_f, d) => got.push(text(d)));
      a!.send('b', utf8('still here'));
      await vi.waitFor(() => expect(got).toEqual(['still here']), { interval: 5 });
      expect(a!.peers()).toEqual(['b']);
    });

    it('publishes only to relays that are not reconnecting', async () => {
      const {
        pool,
        ts: [a],
      } = await start(['a']);
      pool.stalled.add(R2);
      while (pool.closed.length === 0) await advance(1000);
      const sendAndGetTargets = async () => {
        const n = pool.published.length;
        a!.send('x', utf8('m'));
        await vi.waitFor(() => expect(pool.published.length).toBe(n + 1), { interval: 5 });
        return pool.publishedTo.at(-1);
      };
      expect(await sendAndGetTargets()).toEqual([R1]);
      await advance(1000); // переподписка R2
      expect(await sendAndGetTargets()).toEqual([R1, R2]);
    });

    it('backoff', async () => {
      const { pool } = await start(['a']);
      pool.stalled.add(R2);
      await advance(260_000, 1000);
      const subs = pool.subscribed.filter((x) => x.relay === R2).map((x) => x.at);
      const closes = pool.closed.filter((x) => x.relay === R2).map((x) => x.at);
      const gaps = closes.map((c, i) => subs[i + 1]! - c).filter((g) => !Number.isNaN(g));
      expect(gaps.slice(0, 7)).toEqual([1000, 2000, 4000, 8000, 16_000, 30_000, 30_000]);
      // После переподписки реле снова получает STALL_MS на эхо.
      for (let i = 0; i < closes.length; i++) {
        expect(closes[i]! - subs[i]!).toBeGreaterThanOrEqual(STALL_MS);
        expect(closes[i]! - subs[i]!).toBeLessThanOrEqual(STALL_MS + 1000);
      }
      // Живое R1 при этом не трогали.
      expect(pool.closed.filter((x) => x.relay === R1)).toEqual([]);
    });

    it('stale own echo does not count as liveness', async () => {
      const { pool } = await start(['a']);
      const old = pool.published[0]!;
      pool.stalled.add(R2);
      // R2 «отвечает» только старым событием, отданным заново.
      for (let i = 0; i < 2 * STALL_MS / 1000 + 5 && pool.closed.length === 0; i++) {
        for (const s of [...pool.subs]) if (s.relays.includes(R2)) s.onEvent(old);
        await advance(1000);
      }
      expect(pool.closed.map((c) => c.relay)).toEqual([R2]);
    });

    it('tab return probes relays immediately', async () => {
      const doc = new FakeDoc();
      const { pool } = await start(['a'], doc);
      await advance(5000);
      pool.stalled.add(R2); // WebSocket умер, пока вкладка была в фоне
      doc.set('hidden');
      await advance(2000);
      const backAt = Date.now();
      doc.set('visible');
      await advance(PROBE_MS + 1000);
      // Через PROBE_MS, а не через STALL_MS.
      expect(pool.closed.map((c) => c.relay)).toEqual([R2]);
      expect(pool.closed[0]!.at - backAt).toBeLessThanOrEqual(PROBE_MS);
    });

    it('tab return keeps healthy relays', async () => {
      const doc = new FakeDoc();
      const { pool } = await start(['a'], doc);
      await advance(5000);
      doc.set('hidden');
      doc.set('visible');
      await advance(PROBE_MS + 1000);
      expect(pool.closed).toEqual([]);
    });

    it('healthy relay untouched', async () => {
      const { pool, ts } = await start(['a']);
      await advance(60_000);
      expect(pool.closed).toEqual([]);
      expect(pool.subscribed).toHaveLength(2);
      const diag = await ts[0]!.diag!();
      expect(diag.relays!.map((r) => r.state)).toEqual(['ok', 'ok']);
      for (const r of diag.relays!) expect(r.echoAgoSec).not.toBeNull();
    });
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryNetwork } from '../../src/net/transport';
import { ReliableChannel } from '../../src/net/reliable';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('ReliableChannel', () => {
  let net: MemoryNetwork;
  const channels: ReliableChannel[] = [];

  function channel(id: string): ReliableChannel {
    const ch = new ReliableChannel(net.createTransport(id));
    channels.push(ch);
    return ch;
  }

  function collect(ch: ReliableChannel, from?: string): unknown[] {
    const got: unknown[] = [];
    ch.onMessage((f, m) => {
      if (from === undefined || f === from) got.push(m);
    });
    return got;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    net = new MemoryNetwork();
    net.random = mulberry32(42);
  });

  afterEach(() => {
    for (const ch of channels.splice(0)) ch.close();
    vi.useRealTimers();
  });

  it('delivers in order', () => {
    const a = channel('a');
    const b = channel('b');
    const got = collect(b, 'a');
    for (let i = 0; i < 100; i++) a.send('b', { i });
    vi.advanceTimersByTime(100);
    expect(got).toEqual(Array.from({ length: 100 }, (_, i) => ({ i })));
    expect(a.selfId).toBe('a');
    expect(b.knownPeers()).toContain('a');
  });

  it('lossy duplicate transport', () => {
    const a = channel('a');
    const b = channel('b');
    const got = collect(b, 'a');
    net.setLink('a', 'b', { drop: 0.3, duplicate: 0.3, reorder: true });
    for (let i = 0; i < 200; i++) a.send('b', i);
    let elapsed = 0;
    while (got.length < 200 && elapsed < 60_000) {
      vi.advanceTimersByTime(100);
      elapsed += 100;
    }
    expect(elapsed).toBeLessThanOrEqual(60_000);
    expect(got).toEqual(Array.from({ length: 200 }, (_, i) => i));
    vi.advanceTimersByTime(10_000);
    expect(got).toHaveLength(200);
  });

  it('lossy transport with delays', () => {
    const a = channel('a');
    const b = channel('b');
    const got = collect(b, 'a');
    net.setLink('a', 'b', { drop: 0.3, duplicate: 0.3, reorder: true, delayMs: 50 });
    for (let i = 0; i < 200; i++) a.send('b', i);
    vi.advanceTimersByTime(60_000);
    expect(got).toEqual(Array.from({ length: 200 }, (_, i) => i));
  });

  it('link down then up', () => {
    const a = channel('a');
    const b = channel('b');
    const got = collect(b, 'a');
    net.setLink('a', 'b', { down: true });
    a.send('b', 'hello');
    vi.advanceTimersByTime(10_000);
    expect(got).toEqual([]);
    net.setLink('a', 'b', { down: false });
    vi.advanceTimersByTime(10);
    expect(got).toEqual(['hello']);
    vi.advanceTimersByTime(10_000);
    expect(got).toEqual(['hello']);
  });

  it('peer restart', () => {
    const a = channel('a');
    const b1 = channel('b');
    const got1 = collect(b1, 'a');
    for (let i = 1; i <= 5; i++) a.send('b', i);
    vi.advanceTimersByTime(100);
    expect(got1).toEqual([1, 2, 3, 4, 5]);

    b1.close();
    a.send('b', 6); // отправлено, пока b нет
    vi.advanceTimersByTime(3000);

    const b2 = channel('b');
    const got2 = collect(b2, 'a');
    vi.advanceTimersByTime(100);
    for (let i = 7; i <= 10; i++) a.send('b', i);
    vi.advanceTimersByTime(10_000);
    expect(got2).toEqual([6, 7, 8, 9, 10]);

    // и в обратную сторону новый b нормально говорит с a
    const gotA = collect(a, 'b');
    b2.send('a', 'hi');
    vi.advanceTimersByTime(100);
    expect(gotA).toEqual(['hi']);
  });

  it('status', () => {
    const a = channel('a');
    channel('b');
    const events: [string, boolean][] = [];
    a.onStatus((p, online) => events.push([p, online]));
    vi.advanceTimersByTime(2500);
    expect(a.isOnline('b')).toBe(true);

    net.setLink('a', 'b', { down: true });
    vi.advanceTimersByTime(12_000);
    expect(a.isOnline('b')).toBe(true); // слабая сеть: 12 с тишины — ещё не offline
    vi.advanceTimersByTime(3000);
    expect(a.isOnline('b')).toBe(false);
    expect(events.at(-1)).toEqual(['b', false]);

    net.setLink('a', 'b', { down: false });
    vi.advanceTimersByTime(10);
    expect(a.isOnline('b')).toBe(true);
    expect(events.at(-1)).toEqual(['b', true]);
  });

  it('ignores frames far beyond the window', () => {
    const raw = net.createTransport('x');
    const b = channel('b');
    const got = collect(b, 'x');
    const frame = (s: number, m: unknown) =>
      new TextEncoder().encode(JSON.stringify({ k: 'd', e: 'evil', s, m }));
    for (let s = 2; s < 5000; s++) raw.send('b', frame(s, s));
    raw.send('b', frame(1, 1));
    expect(got).toEqual(Array.from({ length: 1024 }, (_, i) => i + 1));
    raw.close();
  });

  it('broadcast reaches all peers', () => {
    const a = channel('a');
    const b = channel('b');
    const c = channel('c');
    const gb = collect(b);
    const gc = collect(c);
    a.broadcast({ x: 1 });
    vi.advanceTimersByTime(10);
    expect(gb).toEqual([{ x: 1 }]);
    expect(gc).toEqual([{ x: 1 }]);
  });
});

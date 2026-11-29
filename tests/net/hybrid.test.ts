import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHybridTransport } from '../../src/net/hybridTransport';
import { MemoryNetwork } from '../../src/net/transport';

const bytes = (s: string) => new TextEncoder().encode(s);
const text = (b: Uint8Array) => new TextDecoder().decode(b);

function setup() {
  const directNet = new MemoryNetwork();
  const relayNet = new MemoryNetwork();
  const aDirect = directNet.createTransport('a');
  const aRelay = relayNet.createTransport('a');
  const a = createHybridTransport(aDirect, aRelay);
  return { directNet, relayNet, a, aDirect, aRelay };
}

describe('hybrid transport', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('uses direct when available', () => {
    const { directNet, relayNet, a } = setup();
    const bDirect = directNet.createTransport('b');
    const bRelay = relayNet.createTransport('b');
    const viaDirect: string[] = [];
    const viaRelay: string[] = [];
    bDirect.onMessage((_f, d) => viaDirect.push(text(d)));
    bRelay.onMessage((_f, d) => viaRelay.push(text(d)));

    expect(a.pathOf('b')).toBe('direct');
    expect(a.peers()).toEqual(['b']);
    a.send('b', bytes('hi'));
    vi.advanceTimersByTime(10_000);
    a.send('b', bytes('again'));
    expect(viaDirect).toEqual(['hi', 'again']);
    expect(viaRelay).toEqual([]);
  });

  it('falls back to relay after 6s', () => {
    const { relayNet, a } = setup();
    const bRelay = relayNet.createTransport('b');
    const got: string[] = [];
    bRelay.onMessage((_f, d) => got.push(text(d)));

    vi.advanceTimersByTime(5900);
    expect(a.pathOf('b')).toBeNull();
    a.send('b', bytes('dropped'));
    expect(got).toEqual([]);

    vi.advanceTimersByTime(100);
    expect(a.pathOf('b')).toBe('relay');
    a.send('b', bytes('ok'));
    expect(got).toEqual(['ok']);
  });

  it('switches to relay immediately when direct drops', () => {
    const { directNet, relayNet, a } = setup();
    directNet.createTransport('b');
    relayNet.createTransport('b');
    const events: string[] = [];
    a.onPeer((p, e) => events.push(`${p}:${e}`));
    directNet.setLink('a', 'b', { down: true });
    expect(a.pathOf('b')).toBe('relay');
    expect(events).toEqual([]);
  });

  it('switches back to direct', () => {
    const { directNet, relayNet, a } = setup();
    relayNet.createTransport('b');
    vi.advanceTimersByTime(6000);
    expect(a.pathOf('b')).toBe('relay');

    const changes: string[] = [];
    a.onPathChange((p, path) => changes.push(`${p}:${path}`));
    directNet.createTransport('b');
    expect(a.pathOf('b')).toBe('direct');
    expect(changes).toEqual(['b:direct']);
  });

  it('join once', () => {
    const { directNet, relayNet, a } = setup();
    const events: string[] = [];
    a.onPeer((p, e) => events.push(`${p}:${e}`));
    relayNet.createTransport('b');
    directNet.createTransport('b');
    vi.advanceTimersByTime(10_000);
    expect(events).toEqual(['b:join']);
  });

  it('leave when gone from both', () => {
    const { directNet, relayNet, a } = setup();
    const bDirect = directNet.createTransport('b');
    const bRelay = relayNet.createTransport('b');
    const events: string[] = [];
    a.onPeer((p, e) => events.push(`${p}:${e}`));
    // join уже был при создании b до подписки — проверяем только leave
    bDirect.close();
    expect(events).toEqual([]);
    expect(a.pathOf('b')).toBe('relay');
    bRelay.close();
    expect(events).toEqual(['b:leave']);
    expect(a.pathOf('b')).toBeNull();
    expect(a.peers()).toEqual([]);
  });

  it('receives from both transports', () => {
    const { directNet, relayNet, a } = setup();
    const bDirect = directNet.createTransport('b');
    const bRelay = relayNet.createTransport('b');
    const got: string[] = [];
    a.onMessage((f, d) => got.push(`${f}:${text(d)}`));
    bDirect.send('a', bytes('1'));
    bRelay.send('a', bytes('2'));
    expect(got).toEqual(['b:1', 'b:2']);
  });
});

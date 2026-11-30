import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectRoom, DIRECT_JOIN_TIMEOUT_MS, lastConnectBranch } from '../../src/net/connect';
import { MemoryNetwork, type Transport } from '../../src/net/transport';

// Путь B (nostr) в тестах в сеть не ходит: подменяем пул.
vi.mock('nostr-tools/pool', () => ({
  SimplePool: class {
    publish() {
      return [];
    }
    subscribe() {
      return { close() {} };
    }
    close() {}
  },
}));

const ROOM = 'abcd-efgh-jk';

describe('connectRoom auto', () => {
  const open: { close(): void }[] = [];
  afterEach(() => {
    for (const t of open.splice(0)) t.close();
    vi.useRealTimers();
  });

  it('direct hangs → relay-only after timeout, late direct closed', async () => {
    let resolveDirect!: (t: Transport) => void;
    const createDirect = vi.fn(() => new Promise<Transport>((r) => (resolveDirect = r)));
    const started = Date.now();
    const t = await connectRoom(ROOM, 'auto', { createDirect, directTimeoutMs: 200 });
    open.push(t);
    expect(Date.now() - started).toBeGreaterThanOrEqual(190);
    expect(lastConnectBranch).toMatch(/только relay/);
    expect(t.selfId).toBeTruthy();

    const late = new MemoryNetwork().createTransport('late');
    const close = vi.spyOn(late, 'close');
    resolveDirect(late);
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(t.selfId).not.toBe('late');
  });

  it('direct fails → relay-only', async () => {
    const t = await connectRoom(ROOM, 'auto', {
      createDirect: () => Promise.reject(new Error('no signaling')),
      directTimeoutMs: 10_000,
    });
    open.push(t);
    expect(lastConnectBranch).toMatch(/только relay/);
  });

  it('direct answers fast → hybrid with its selfId', async () => {
    const direct = new MemoryNetwork().createTransport('fast');
    const t = await connectRoom(ROOM, 'auto', { createDirect: async () => direct });
    open.push(t);
    expect(t.selfId).toBe('fast');
    expect(lastConnectBranch).toBe('auto (direct+relay)');
  });

  it('default timeout is 5 s', () => {
    expect(DIRECT_JOIN_TIMEOUT_MS).toBe(5000);
  });
});

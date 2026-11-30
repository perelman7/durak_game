// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RESUME_HIDDEN_MS, watchResume } from '../../src/ui/resume';

class FakeDoc extends EventTarget {
  visibilityState: DocumentVisibilityState = 'visible';
  set(v: DocumentVisibilityState): void {
    this.visibilityState = v;
    this.dispatchEvent(new Event('visibilitychange'));
  }
}

function pageshow(persisted: boolean): Event {
  const e = new Event('pageshow');
  Object.defineProperty(e, 'persisted', { value: persisted });
  return e;
}

describe('watchResume', () => {
  let doc: FakeDoc;
  let win: EventTarget;
  let cb: ReturnType<typeof vi.fn<() => void>>;
  let stop: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    doc = new FakeDoc();
    win = new EventTarget();
    cb = vi.fn<() => void>();
    stop = watchResume(cb, { doc: doc as unknown as Document, target: win as unknown as Window });
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
  });

  it('hidden 6 s → visible → resume once', () => {
    doc.set('hidden');
    vi.advanceTimersByTime(6000);
    doc.set('visible');
    expect(cb).toHaveBeenCalledOnce();
  });

  it('hidden 3 s → no resume', () => {
    doc.set('hidden');
    vi.advanceTimersByTime(3000);
    doc.set('visible');
    expect(cb).not.toHaveBeenCalled();
    expect(RESUME_HIDDEN_MS).toBe(5000);
  });

  it('pageshow persisted → resume; not persisted → no', () => {
    win.dispatchEvent(pageshow(false));
    expect(cb).not.toHaveBeenCalled();
    win.dispatchEvent(pageshow(true));
    expect(cb).toHaveBeenCalledOnce();
  });

  it('online → resume', () => {
    win.dispatchEvent(new Event('online'));
    expect(cb).toHaveBeenCalledOnce();
  });

  it('burst of events → one resume', () => {
    doc.set('hidden');
    vi.advanceTimersByTime(10_000);
    doc.set('visible');
    win.dispatchEvent(pageshow(true));
    win.dispatchEvent(new Event('online'));
    expect(cb).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(2000);
    win.dispatchEvent(new Event('online'));
    expect(cb).toHaveBeenCalledTimes(2);
  });

  it('unsubscribe removes listeners', () => {
    stop();
    doc.set('hidden');
    vi.advanceTimersByTime(10_000);
    doc.set('visible');
    win.dispatchEvent(pageshow(true));
    win.dispatchEvent(new Event('online'));
    expect(cb).not.toHaveBeenCalled();
  });
});

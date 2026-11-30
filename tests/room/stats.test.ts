import { describe, expect, it } from 'vitest';
import { addResult, MAX_GAMES, MAX_STATS_PLAYERS, sanitizeStats, sortedStats } from '../../src/room/stats';

const names = { a: 'Аня', b: 'Борис', c: 'Вера' };

describe('stats', () => {
  it('win / fool', () => {
    const s = addResult({}, ['a', 'b', 'c'], 'b', names);
    expect(s.a).toEqual({ name: 'Аня', played: 1, wins: 1, fools: 0, draws: 0 });
    expect(s.b).toEqual({ name: 'Борис', played: 1, wins: 0, fools: 1, draws: 0 });
    expect(s.c!.wins).toBe(1);
  });

  it('draw counts for everyone', () => {
    const s = addResult({}, ['a', 'b'], null, names);
    expect(s.a).toEqual({ name: 'Аня', played: 1, wins: 0, fools: 0, draws: 1 });
    expect(s.b!.draws).toBe(1);
  });

  it('accumulates, keeps absent players, updates names, does not mutate', () => {
    const s1 = addResult({}, ['a', 'b', 'c'], 'a', names);
    const s2 = addResult(s1, ['a', 'b'], 'b', { a: 'Аня2', b: 'Борис' });
    expect(s1.a!.played).toBe(1);
    expect(s2.a).toEqual({ name: 'Аня2', played: 2, wins: 1, fools: 1, draws: 0 });
    expect(s2.c).toEqual(s1.c);
  });

  it('sanitize garbage', () => {
    expect(sanitizeStats(null)).toEqual({});
    expect(sanitizeStats('x')).toEqual({});
    expect(sanitizeStats([1, 2])).toEqual({});
    const s = sanitizeStats({
      a: { name: 'Аня', played: 3, wins: -1, fools: 'x', draws: 2.7, extra: 1 },
      b: null,
      __proto__: { name: 'evil', played: 1 },
      c: { played: 1e12 },
    });
    expect(Object.keys(s).sort()).toEqual(['a', 'c']);
    expect(s.a).toEqual({ name: 'Аня', played: 3, wins: 0, fools: 0, draws: 2 });
    expect(s.c!.name).toBe('Игрок');
    expect(s.c!.played).toBeLessThanOrEqual(1e6);
  });

  it('dangerous keys rejected, size capped', () => {
    const raw = JSON.parse('{"__proto__":{"name":"x","played":1},"constructor":{"played":1},"ok":{"played":1}}');
    const s = sanitizeStats(raw);
    expect(Object.keys(s)).toEqual(['ok']);
    expect(({} as Record<string, unknown>).name).toBeUndefined();
    expect(Object.keys(addResult({}, ['__proto__', 'a'], 'a', {}))).toEqual(['a']);

    const many = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`p${i}`, { played: i }]));
    expect(Object.keys(sanitizeStats(many))).toHaveLength(MAX_STATS_PLAYERS);
    const grown = addResult(sanitizeStats(many), ['new1', 'new2'], 'new1', {});
    expect(Object.keys(grown)).toHaveLength(MAX_STATS_PLAYERS);
    expect(grown.new1!.fools).toBe(1);
    expect(grown.new2!.wins).toBe(1);
  });

  it('limits: 6 players, 1024 games', () => {
    expect(MAX_STATS_PLAYERS).toBe(6);
    expect(MAX_GAMES).toBe(1024);

    const many = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`p${i}`, { played: i + 1, wins: i + 1 }]));
    const six = sanitizeStats(many);
    expect(Object.keys(six)).toHaveLength(6);

    // новый игрок вытесняет сыгравшего меньше всех
    const base = sanitizeStats(Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`p${n}`, { played: n * 10, wins: n * 10 }])));
    const next = addResult(base, ['p6', 'new'], 'new', {});
    expect(Object.keys(next).sort()).toEqual(['new', 'p2', 'p3', 'p4', 'p5', 'p6']);

    // после 1024 партий счёт замирает
    const full = sanitizeStats({ a: { name: 'Аня', played: 5000, wins: 1000, fools: 24, draws: 0 }, b: { played: 3 } });
    expect(full.a).toEqual({ name: 'Аня', played: 1024, wins: 1000, fools: 24, draws: 0 });
    const after = addResult(full, ['a', 'b'], 'a', {});
    expect(after.a).toEqual(full.a);
    expect(after.b!.played).toBe(4);
  });

  it('sorted by wins, then fewer fools', () => {
    const rows = sortedStats({
      a: { name: 'A', played: 3, wins: 1, fools: 2, draws: 0 },
      b: { name: 'B', played: 3, wins: 2, fools: 1, draws: 0 },
      c: { name: 'C', played: 3, wins: 1, fools: 1, draws: 1 },
    });
    expect(rows.map((r) => r.id)).toEqual(['b', 'c', 'a']);
  });
});

import { legalActions } from '../../src/game/legal';
import { rngFromSeed } from '../../src/game/rng';
import { applyAction } from '../../src/game/round';
import { createGame } from '../../src/game/setup';
import type { GameConfig, GameState } from '../../src/game/types';

export const MAX_STEPS = 3000;

function seedBytes(seed: number): Uint8Array {
  const b = new Uint8Array(16);
  new DataView(b.buffer).setUint32(0, seed >>> 0, true);
  new DataView(b.buffer).setUint32(4, 0x9e3779b9, true);
  return b;
}

/**
 * Играет случайную партию: перед каждым ходом собирает legalActions всех игроков
 * и случайно выбирает игрока (из тех, у кого есть ходы) и его действие.
 * onStep вызывается для начального состояния и после каждого хода.
 */
export function playRandomGame(
  config: GameConfig,
  nPlayers: number,
  seed: number,
  onStep?: (s: GameState) => void,
): GameState {
  const players = Array.from({ length: nPlayers }, (_, i) => `p${i}`);
  const rng = rngFromSeed(seedBytes(seed));
  let s = createGame(config, players, seedBytes(seed ^ 0x5bd1e995), null);
  onStep?.(s);
  for (let step = 0; step < MAX_STEPS && s.phase === 'playing'; step++) {
    const options = s.players
      .map((p) => ({ p, actions: legalActions(s, p) }))
      .filter((o) => o.actions.length > 0);
    if (options.length === 0) throw new Error(`no legal actions at step ${step}`);
    const { p, actions } = options[Math.floor(rng() * options.length)]!;
    const action = actions[Math.floor(rng() * actions.length)]!;
    const r = applyAction(s, p, action);
    if (!r.ok) throw new Error(`legal action rejected: ${p} ${JSON.stringify(action)} → ${r.error}`);
    s = r.state;
    onStep?.(s);
  }
  return s;
}

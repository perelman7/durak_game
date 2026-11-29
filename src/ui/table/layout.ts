import type { PlayerId } from '../../game/types';
import type { PlayerView } from '../../game/view';

/** Доли 0..1 от размеров стола. */
export interface SeatPos {
  x: number;
  y: number;
}

/**
 * Места относительно меня: я снизу по центру, соперники по верхней дуге
 * слева направо в порядке по часовой от меня.
 */
export function seatPositions(view: PlayerView): Record<PlayerId, SeatPos> {
  const ids = view.players.map((p) => p.id);
  const at = Math.max(0, ids.indexOf(view.me));
  const others: PlayerId[] = [];
  for (let i = 1; i < ids.length; i++) others.push(ids[(at + i) % ids.length]!);

  const out: Record<PlayerId, SeatPos> = { [view.me]: { x: 0.5, y: 1 } };
  const n = others.length;
  others.forEach((id, i) => {
    const theta = (Math.PI * (i + 1)) / (n + 1); // 0..π слева направо
    const x = 0.5 - 0.5 * Math.cos(theta);
    const y = 0.5 - 0.5 * Math.sin(theta);
    out[id] = { x: round(x), y: round(y) };
  });
  return out;
}

const round = (v: number) => Math.round(v * 1e6) / 1e6;

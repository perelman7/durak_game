import type { CSSProperties } from 'react';
import { seatKey, useAnchor } from './anchors';
import { CardBack } from './CardBack';
import { Crown } from './Crown';

export interface SeatProps {
  id: string;
  name: string;
  crown: boolean;
  /** null — моё место (без веера). */
  cardCount: number | null;
  badge: string | null;
  role: string | null;
  out: boolean;
  offline?: boolean;
  style?: CSSProperties;
  className?: string;
}

const MAX_FAN = 8;

export function Seat({ id, name, crown, cardCount, badge, role, out, offline, style, className }: SeatProps) {
  const anchor = useAnchor(seatKey(id));
  const shown = cardCount === null ? 0 : Math.min(cardCount, MAX_FAN);
  return (
    <div
      className={'seat' + (className ? ' ' + className : '') + (out ? ' out' : '')}
      data-testid={`seat-${id}`}
      style={style}
      ref={anchor}
    >
      {cardCount !== null && (
        <div className="mini-fan" aria-label={`карт: ${cardCount}`}>
          {Array.from({ length: shown }, (_, i) => {
            const a = shown > 1 ? (i - (shown - 1) / 2) * 7 : 0;
            return (
              <div key={i} className="mini-card" style={{ transform: `rotate(${a}deg)` }}>
                <CardBack />
              </div>
            );
          })}
          {cardCount > MAX_FAN && <span className="fan-count">{cardCount}</span>}
        </div>
      )}
      <div className="seat-head">
        {crown && <Crown />}
        <span className={'seat-name' + (crown ? ' crowned' : '') + (offline ? ' offline' : '')}>{name}</span>
      </div>
      <div className="seat-tags">
        {out ? <span className="tag">вне игры</span> : role && <span className="tag role">{role}</span>}
        {badge && <span className="tag badge">{badge}</span>}
      </div>
    </div>
  );
}

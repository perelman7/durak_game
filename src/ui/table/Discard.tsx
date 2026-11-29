import { DISCARD, jitter, useAnchor } from './anchors';
import { CardBack } from './CardBack';

export function Discard({ count }: { count: number }) {
  const anchor = useAnchor(DISCARD);
  const layers = Math.min(Math.ceil(count / 2), 10);
  return (
    <div className="discard" aria-label={`Отбой: ${count}`}>
      <div className="discard-stack" ref={anchor}>
        {Array.from({ length: layers }, (_, i) => (
          <div
            key={i}
            className="discard-card"
            style={{ transform: `rotate(${jitter('d' + i) * 22}deg) translate(${jitter('x' + i) * 4}px, ${jitter('y' + i) * 4}px)` }}
          >
            <CardBack />
          </div>
        ))}
      </div>
      <span className="pile-count">{count > 0 ? 'отбой' : ''}</span>
    </div>
  );
}

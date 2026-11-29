import { useState } from 'react';
import type { GameConfig } from '../../game/types';

interface SegProps<T> {
  label: string;
  value: T;
  options: { value: T; text: string }[];
  onChange: (v: T) => void;
}

function Seg<T extends string | number>({ label, value, options, onChange }: SegProps<T>) {
  return (
    <div className="seg-group">
      <span className="seg-label" id={`seg-${label}`}>
        {label}
      </span>
      <div className="seg" role="radiogroup" aria-labelledby={`seg-${label}`}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            onClick={() => onChange(o.value)}
          >
            {o.text}
          </button>
        ))}
      </div>
    </div>
  );
}

export function CreateRoom({ onNext, onBack }: { onNext: (c: GameConfig) => void; onBack: () => void }) {
  const [deckSize, setDeck] = useState<GameConfig['deckSize']>(36);
  const [maxPlayers, setMax] = useState<GameConfig['maxPlayers']>(4);
  const [mode, setMode] = useState<GameConfig['mode']>('podkidnoy');

  return (
    <main className="screen">
      <h2>Новая комната</h2>
      <div className="panel">
        <Seg
          label="Колода"
          value={deckSize}
          onChange={setDeck}
          options={[
            { value: 36, text: '36' },
            { value: 52, text: '52' },
          ]}
        />
        <Seg
          label="Игроков"
          value={maxPlayers}
          onChange={setMax}
          options={[
            { value: 2, text: '2' },
            { value: 4, text: '4' },
            { value: 6, text: '6' },
          ]}
        />
        <Seg
          label="Игра"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'podkidnoy', text: 'Подкидной' },
            { value: 'perevodnoy', text: 'Переводной' },
          ]}
        />
        <button className="btn primary" onClick={() => onNext({ deckSize, maxPlayers, mode })}>
          Дальше
        </button>
        <button className="btn link" onClick={onBack}>
          Назад
        </button>
      </div>
    </main>
  );
}

import { useState, type FormEvent } from 'react';
import { getName } from '../../room/storage';

export const NAME_MAX = 16;

export function NameEntry({
  onSubmit,
  onBack,
  busy = false,
  error = null,
}: {
  onSubmit: (name: string) => void;
  onBack: () => void;
  busy?: boolean;
  error?: string | null;
}) {
  const [value, setValue] = useState(() => getName().slice(0, NAME_MAX));
  const name = value.trim();
  const ok = name.length >= 1 && name.length <= NAME_MAX;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (ok && !busy) onSubmit(name);
  }

  return (
    <main className="screen">
      <h2>Как вас зовут?</h2>
      <form className="panel" onSubmit={submit}>
        <label className="field">
          Ваше имя
          <input
            autoFocus
            value={value}
            maxLength={NAME_MAX + 8}
            onChange={(e) => setValue(e.target.value)}
            autoComplete="nickname"
          />
        </label>
        {name.length > NAME_MAX && <p className="hint">Не больше {NAME_MAX} символов</p>}
        {error && <p className="hint">{error}</p>}
        <button className="btn primary" type="submit" disabled={!ok || busy}>
          {busy ? 'Подключаемся…' : 'Войти'}
        </button>
        <button className="btn link" type="button" onClick={onBack}>
          На главную
        </button>
      </form>
    </main>
  );
}

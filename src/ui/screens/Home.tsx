import { useState, type FormEvent } from 'react';
import { normalizeRoomId } from '../../net/roomId';

export function Home({ onCreate }: { onCreate: () => void }) {
  const [joining, setJoining] = useState(false);
  const [value, setValue] = useState('');
  const [bad, setBad] = useState(false);

  function submit(e: FormEvent) {
    e.preventDefault();
    const id = normalizeRoomId(value);
    if (!id) {
      setBad(true);
      return;
    }
    location.hash = '#room=' + id;
  }

  return (
    <main className="screen">
      <h1>Дурак</h1>
      <div className="stack">
        <button className="btn primary" onClick={onCreate}>
          Создать комнату
        </button>
        <button className="btn" onClick={() => setJoining((j) => !j)} aria-expanded={joining}>
          Подключиться
        </button>
        {joining && (
          <form className="stack" onSubmit={submit}>
            <label className="field">
              ID комнаты или ссылка
              <input
                autoFocus
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  setBad(false);
                }}
                placeholder="abcd-efgh-jk"
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            {bad && <p className="hint">Неверный ID</p>}
            <button className="btn primary" type="submit">
              Войти
            </button>
          </form>
        )}
      </div>
    </main>
  );
}

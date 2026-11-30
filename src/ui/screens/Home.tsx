import { useState, type FormEvent } from 'react';
import { normalizeRoomId } from '../../net/roomId';

export function Home({ onCreate, resumeRoom = null }: { onCreate: () => void; resumeRoom?: string | null }) {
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
        {resumeRoom && (
          <button className="btn primary" onClick={() => (location.hash = '#room=' + resumeRoom)}>
            Вернуться в игру
          </button>
        )}
        <button className={'btn' + (resumeRoom ? '' : ' primary')} onClick={onCreate}>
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

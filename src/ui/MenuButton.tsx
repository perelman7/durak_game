import { useState } from 'react';

/** Кнопка «Меню» с подтверждением выхода. Место в комнате сохраняется. */
export function MenuButton({ onLeave, className }: { onLeave: () => void; className?: string }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button className={'btn menu-btn ' + (className ?? '')} onClick={() => setAsking(true)} data-testid="menu-btn">
        Меню
      </button>
      {asking && (
        <div className="modal-backdrop" onClick={() => setAsking(false)}>
          <div className="panel modal" role="dialog" aria-label="Выйти в меню" onClick={(e) => e.stopPropagation()}>
            <h2>Выйти в меню?</h2>
            <p className="muted">Место за вами сохранится — вернуться можно с главной.</p>
            <div className="stack">
              <button className="btn primary" onClick={onLeave}>
                Выйти
              </button>
              <button className="btn" onClick={() => setAsking(false)}>
                Остаться
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

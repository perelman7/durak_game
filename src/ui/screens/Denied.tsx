import type { DeniedReason } from '../../room/protocol';

const TEXT: Record<DeniedReason, string> = {
  full: 'Комната заполнена',
  started: 'Партия уже идёт',
  'bad-token': 'Это место занято',
};

export function Denied({ reason, onHome }: { reason: DeniedReason; onHome: () => void }) {
  return (
    <main className="screen">
      <h2>{TEXT[reason]}</h2>
      <button className="btn primary" onClick={onHome}>
        На главную
      </button>
    </main>
  );
}

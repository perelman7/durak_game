import type { UiButton } from './actions';

export function ActionBar({ buttons, status, onAction }: { buttons: UiButton[]; status: string; onAction: (b: UiButton) => void }) {
  return (
    <div className="action-bar">
      {buttons.length === 0 ? (
        <span className="status">{status}</span>
      ) : (
        buttons.map((b) => (
          <button
            key={b.kind}
            className={'btn' + (b.kind === 'take' || b.kind === 'pass' ? '' : ' primary')}
            onClick={() => onAction(b)}
          >
            {b.label}
          </button>
        ))
      )}
    </div>
  );
}

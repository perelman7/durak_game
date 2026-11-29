import type { UiButton } from './actions';

export function ActionBar({ buttons, status, onAction }: { buttons: UiButton[]; status: string; onAction: (b: UiButton) => void }) {
  return (
    <div className="action-bar">
      {status && <span className="status">{status}</span>}
      {buttons.length > 0 && (
        <div className="action-buttons">
          {buttons.map((b) => (
          <button
            key={b.kind}
            data-testid={`btn-${b.kind}`}
            className={'btn' + (b.kind === 'take' || b.kind === 'pass' ? '' : ' primary')}
            onClick={() => onAction(b)}
          >
            {b.label}
          </button>
          ))}
        </div>
      )}
    </div>
  );
}

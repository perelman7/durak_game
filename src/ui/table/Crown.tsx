/** Корона над именем того, от кого игра ждёт действия. */
export function Crown() {
  return (
    <svg className="crown" data-testid="crown" viewBox="0 0 64 40" aria-label="ход">
      <path
        d="M4 34 L8 10 L22 22 L32 4 L42 22 L56 10 L60 34 Z"
        fill="var(--gold)"
        stroke="#8a6a12"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <rect x="4" y="32" width="56" height="6" rx="2" fill="var(--gold)" stroke="#8a6a12" strokeWidth="2" />
      <circle cx="8" cy="10" r="3.5" fill="#fff6d0" />
      <circle cx="32" cy="4" r="3.5" fill="#fff6d0" />
      <circle cx="56" cy="10" r="3.5" fill="#fff6d0" />
      <circle cx="32" cy="27" r="3" fill="#c0392b" />
    </svg>
  );
}

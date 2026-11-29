import { useId } from 'react';

/** Рубашка: бордовая, золотой ромбовидный узор, белая рамка. */
export function CardBack({ className }: { className?: string }) {
  const id = 'cb' + useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <svg className={'card-back-svg ' + (className ?? '')} viewBox="0 0 250 350" aria-hidden="true">
      <defs>
        <pattern id={id} width="25" height="25" patternUnits="userSpaceOnUse" x="12.5" y="12.5">
          <rect width="25" height="25" fill="#7a1f2b" />
          <path d="M12.5 1.5 L23.5 12.5 L12.5 23.5 L1.5 12.5 Z" fill="none" stroke="#e8c25a" strokeWidth="1.6" />
          <circle cx="12.5" cy="12.5" r="2" fill="#e8c25a" />
        </pattern>
      </defs>
      <rect x="1" y="1" width="248" height="348" rx="16" fill="#fff" stroke="#c9c2b4" strokeWidth="2" />
      <rect x="13" y="13" width="224" height="324" rx="9" fill={`url(#${id})`} />
      <rect x="13" y="13" width="224" height="324" rx="9" fill="none" stroke="#e8c25a" strokeWidth="3" />
      <rect x="23" y="23" width="204" height="304" rx="6" fill="none" stroke="#e8c25a" strokeWidth="1.2" opacity="0.7" />
    </svg>
  );
}

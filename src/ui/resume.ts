/** Скрытие короче этого (быстро глянул другое приложение) комнату не трогает. */
export const RESUME_HIDDEN_MS = 5000;
/** Несколько событий подряд (visible + pageshow + online) — одно переподключение. */
const DEDUP_MS = 1000;

/**
 * Вызывает onResume, когда страница вернулась после скрытия ≥ hiddenMs,
 * после bfcache (pageshow.persisted) или по событию online.
 * iOS Safari в фоне обрывает WebSocket и WebRTC — после возврата связь надо поднимать заново.
 */
export function watchResume(
  onResume: () => void,
  opts: { hiddenMs?: number; target?: Window; doc?: Document } = {},
): () => void {
  const win = opts.target ?? window;
  const doc = opts.doc ?? document;
  const hiddenMs = opts.hiddenMs ?? RESUME_HIDDEN_MS;
  let hiddenAt: number | null = doc.visibilityState === 'hidden' ? Date.now() : null;
  let firedAt = -Infinity;

  const fire = () => {
    const now = Date.now();
    if (now - firedAt < DEDUP_MS) return;
    firedAt = now;
    onResume();
  };

  const onVisibility = () => {
    if (doc.visibilityState === 'hidden') {
      hiddenAt ??= Date.now();
      return;
    }
    const was = hiddenAt;
    hiddenAt = null;
    if (was !== null && Date.now() - was >= hiddenMs) fire();
  };
  const onPageShow = (e: Event) => {
    if ((e as PageTransitionEvent).persisted) fire();
  };
  const onOnline = () => fire();

  doc.addEventListener('visibilitychange', onVisibility);
  win.addEventListener('pageshow', onPageShow);
  win.addEventListener('online', onOnline);
  return () => {
    doc.removeEventListener('visibilitychange', onVisibility);
    win.removeEventListener('pageshow', onPageShow);
    win.removeEventListener('online', onOnline);
  };
}

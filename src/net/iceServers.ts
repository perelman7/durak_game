/**
 * STUN разных владельцев: если один недоступен (или срезан у провайдера), кандидаты
 * srflx соберутся через другой. Проверено UDP Binding Request 2026-11-30 (все ответили).
 * Не ответили и не включены: stun.skylink.ru, stun.comtube.ru, stun.mts.ru.
 */
export const STUN_SERVERS: string[] = [
  'stun:stun.l.google.com:19302',
  'stun:stun.cloudflare.com:3478',
  'stun:global.stun.twilio.com:3478',
  'stun:stun.sipnet.ru:3478', // российский
  'stun:stun.zadarma.com:3478',
];

type Env = Record<string, string | undefined>;

/**
 * STUN_SERVERS + TURN из VITE_TURN_URLS (через запятую), VITE_TURN_USERNAME, VITE_TURN_CREDENTIAL.
 * Нет любой из трёх переменных → только STUN.
 * Порядок URL TURN задаёт сборка: сначала turns:…:443, затем turn:…:443?transport=tcp, затем UDP 3478.
 */
export function iceServers(env: Env = import.meta.env as Env): RTCIceServer[] {
  const list: RTCIceServer[] = STUN_SERVERS.map((urls) => ({ urls }));
  const urls = (env.VITE_TURN_URLS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const username = env.VITE_TURN_USERNAME?.trim();
  const credential = env.VITE_TURN_CREDENTIAL?.trim();
  if (urls.length && username && credential) list.push({ urls, username, credential });
  return list;
}

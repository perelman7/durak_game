/**
 * Единственное место со списками nostr-реле.
 *
 * Проверка 2026-11-30:
 *  - check-host.net, HTTP с узла ru3 (Санкт-Петербург): все реле ниже отвечают 200.
 *    Узел ru1 (Москва) в этот день не открывал ни одно реле (Connect timeout) — сочтён неисправным.
 *  - локально: `curl -H 'Accept: application/nostr+json' https://<реле>` → 200;
 *    публикация события kind 25051 и его эхо через подписку — работает.
 *  - Не открываются из России (ru3): relay.guggero.org, bucket.coracle.social, no.str.cr,
 *    nostr.liberty.fans, nostrelay.circum.space — исключены.
 *  - relay.nos.social не принимает kind 25051, relay.notoshi.win не подтверждает публикацию — исключены.
 *  - relay.damus.io: HTTP 200, но WebSocket не открывается ни из node, ни из браузера (2026-11-30) — исключён.
 */

/** Сигналинг Trystero (relayConfig.urls). Все из списка Trystero, разные владельцы. */
export const SIGNAL_RELAYS: string[] = [
  'wss://nos.lol', // Hetzner, DE
  'wss://relay.primal.net', // Cloudflare
  'wss://relay.dwadziesciajeden.pl', // Scaleway, PL
  'wss://relay.wavlake.com', // Google Cloud
  'wss://relay.fundstr.me',
  'wss://relay.snort.social', // LNVPS
  'wss://nostr.azzamo.net', // OVH
  'wss://relay.mostro.network', // DigitalOcean
];

/** Путь B (резервный канал данных). Разные владельцы и хостинги: одна блокировка не убивает все. */
export const DATA_RELAYS: string[] = [
  'wss://nos.lol', // Hetzner, DE
  'wss://relay.primal.net', // Cloudflare
  'wss://relay.dwadziesciajeden.pl', // Scaleway, PL
  'wss://relay.wavlake.com', // Google Cloud
  'wss://relay.snort.social', // LNVPS
  'wss://nostr.azzamo.net', // OVH
];

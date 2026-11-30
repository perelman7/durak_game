import { useEffect, useState } from 'react';
import { connectRoom, lastConnectBranch, netModeFromUrl } from '../net/connect';
import type { HybridTransport } from '../net/hybridTransport';
import { parseHash } from '../net/roomId';
import type { NetDiag } from '../net/transport';

// Подключения идут строго по очереди: StrictMode монтирует эффект дважды,
// а в одну комнату Trystero нельзя войти, пока прошлый вход не закрыт.
let queue: Promise<unknown> = Promise.resolve();

// Временная страница ?debug=net — смоук транспортов A/B (задача 09).
export function NetDebug() {
  const roomId = parseHash(location.hash) ?? 'debug-room';
  const mode = netModeFromUrl(location.search);
  const [t, setT] = useState<HybridTransport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const [log, setLog] = useState<string[]>([]);
  const [diag, setDiag] = useState<NetDiag>({});
  const [branch, setBranch] = useState<string | null>(null);

  useEffect(() => {
    if (!t) return;
    let alive = true;
    const poll = () => void t.diag?.().then((d) => alive && setDiag(d), () => {});
    poll();
    const iv = setInterval(poll, 1000);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, [t]);

  useEffect(() => {
    let tr: HybridTransport | null = null;
    let dead = false;
    const add = (s: string) => setLog((l) => [`${new Date().toLocaleTimeString()} ${s}`, ...l].slice(0, 30));
    const p = queue.then(() => connectRoom(roomId, mode));
    queue = p.catch(() => {});
    p.then(
      (x) => {
        if (dead) return x.close();
        tr = x;
        setBranch(lastConnectBranch);
        setT(x);
        x.onPeer((p, e) => add(`${e} ${p}`));
        x.onPathChange((p, path) => add(`path ${p} → ${path}`));
        x.onMessage((f, d) => add(`msg от ${f}: ${new TextDecoder().decode(d)}`));
      },
      (e: unknown) => setError(String(e)),
    );
    const iv = setInterval(() => setTick((n) => n + 1), 500);
    return () => {
      dead = true;
      clearInterval(iv);
      tr?.close();
    };
  }, [roomId, mode]);

  const sendAll = () => {
    if (!t) return;
    for (const p of t.peers()) t.send(p, new TextEncoder().encode(`привет от ${t.selfId}`));
  };

  return (
    <div style={{ fontFamily: 'monospace', padding: 16 }}>
      <h2>net debug</h2>
      <div>room: {roomId}</div>
      <div>mode: {mode}</div>
      <div data-testid="branch">ветка: {branch ?? '…'}</div>
      <div data-testid="self">selfId: {t?.selfId ?? '…'}</div>
      {error && <div style={{ color: 'red' }}>ошибка: {error}</div>}
      <h3>пиры</h3>
      <ul data-testid="peers">
        {t &&
          [...new Set(t.peers())].map((p) => (
            <li key={p}>
              {p} — {t.pathOf(p) ?? 'null'}
              {diag.ice?.[p] && <span data-testid="ice"> · ICE {diag.ice[p]}</span>}
            </li>
          ))}
      </ul>
      {diag.relays && diag.relays.length > 0 && (
        <>
          <h3>реле пути B</h3>
          <ul data-testid="relays">
            {diag.relays.map((r) => (
              <li key={r.url}>
                {r.url.replace('wss://', '')} — {r.state === 'ok' ? 'ok' : 'переподключение'} · эхо{' '}
                {r.echoAgoSec === null ? 'не было' : `${r.echoAgoSec} с назад`}
              </li>
            ))}
          </ul>
        </>
      )}
      <button onClick={sendAll}>отправить привет всем</button>
      <h3>лог</h3>
      <pre>{log.join('\n')}</pre>
    </div>
  );
}

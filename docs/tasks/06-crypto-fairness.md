# Задача 06: Крипто, ID комнаты, честное тасование

[← План](../plan.md)

**Файлы:**
- Создать: `src/net/crypto.ts`, `src/net/roomId.ts`, `src/room/fairness.ts`
- Тесты: `tests/net/crypto.test.ts`, `tests/net/roomId.test.ts`, `tests/room/fairness.test.ts`

**Интерфейсы:**
- Использует: `createGame` из [задачи 03](03-engine-setup.md).
- Даёт:
```ts
// crypto.ts — только Web Crypto (globalThis.crypto, есть и в Node)
export function utf8(s: string): Uint8Array;
export function toHex(b: Uint8Array): string; export function fromHex(h: string): Uint8Array;
export function toB64(b: Uint8Array): string; export function fromB64(s: string): Uint8Array;
export function sha256(data: Uint8Array): Promise<Uint8Array>;
export function deriveKey(roomId: string): Promise<CryptoKey>; // PBKDF2-SHA256, salt utf8('durak-p2p-v1'), 100000 итераций → AES-GCM 256
export function encrypt(key: CryptoKey, data: Uint8Array): Promise<Uint8Array>; // iv(12 случайных) || ciphertext
export function decrypt(key: CryptoKey, data: Uint8Array): Promise<Uint8Array>; // бросает на чужом ключе/порче
// roomId.ts
export const ROOM_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export function newRoomId(): string;                         // 'xxxx-xxxx-xx', 10 символов алфавита
export function normalizeRoomId(input: string): string | null; // принимает ID, ID без дефисов, в любом регистре, с пробелами, или полную ссылку с #room=
export function parseHash(hash: string): string | null;      // '#room=abcd-efgh-jk' → ID
export function roomLink(roomId: string, href: string): string; // href без hash + '#room=' + id
// fairness.ts
export interface DealAudit { game: number; players: PlayerId[]; config: GameConfig; prevFool: PlayerId | null; reveals: Record<PlayerId, string> } // hex
export function newSecret(): string;                                   // 32 случайных байта, hex
export function commitOf(secretHex: string): Promise<string>;           // hex sha256
export function verifyReveal(secretHex: string, commit: string): Promise<boolean>;
export function combineSeed(reveals: Record<PlayerId, string>): Promise<Uint8Array>; // sha256(concat байтов в порядке сортировки playerId)
export function auditDeal(audit: DealAudit, me: PlayerId, myInitialHand: Card[], trumpCard: Card, myCommit: string): Promise<boolean>;
//  проверяет: commitOf(reveals[me]) === myCommit; createGame(…seed) даёт ту же стартовую руку (как множество) и тот же trumpCard
```

- [ ] **Шаг 1: тесты (упадут).**
  - `encrypt roundtrip`: `decrypt(k, encrypt(k, x))` равно `x`. Два шифрования одних данных различаются (свой iv).
  - `wrong room key fails`: ключ от другого ID → `decrypt` reject.
  - `same id same key`: шифрование ключом `deriveKey(id)`, расшифровка вторым `deriveKey(id)` — ok.
  - `newRoomId format`: соответствует `/^[a-hj-km-np-z2-9]{4}-[…]{4}-[…]{2}$/`; 1000 штук без повторов.
  - `normalizeRoomId`:
    - `'ABCD EFGH JK'`, `'abcdefghjk'` и `'https://x.io/d/#room=abcd-efgh-jk'` → `'abcd-efgh-jk'`;
    - `'abc'` → `null`;
    - строка с символом `'0'` → `null`.
  - `parseHash`: `''` → `null`.
  - `commit verify`: `verifyReveal(s, commitOf(s))` → `true`, чужой secret → `false`.
  - `combineSeed order independent`: перестановка ключей объекта не меняет сид. Изменение одного reveal меняет сид.
  - `auditDeal`: честная раздача → `true`. Подмена reveal другого игрока → `false`. Подмена своей руки → `false`.
- [ ] **Шаг 2:** `npx vitest run tests/net tests/room` — FAIL.
- [ ] **Шаг 3:** реализовать.
- [ ] **Шаг 4:** тот же запуск — PASS.
- [ ] **Шаг 5:** коммит `feat(net): room id, crypto, commit-reveal fairness`.

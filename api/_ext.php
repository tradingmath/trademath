<?php
declare(strict_types=1);
/* Shared by the endpoints for the "Trade on Chart" browser extension.
   The extension never uses the website's sign-in cookie: it has its own key (one per browser), made on connect.html by a signed-in user.
   Only the SHA-256 of a key is stored. A key can read and add this user's extension trades, nothing else. */
require __DIR__ . '/_lib.php';

const EXT_KEY_IDLE   = 180 * 86400;   // a key not used for this long stops working
const EXT_MAX_KEYS   = 10;            // browsers per account; the one unused for longest is dropped
const EXT_MAX_TRADES = 20000;         // per account
const EXT_PAGE       = 500;           // trades per answer
const EXT_BATCH      = 200;           // trades per upload

/* The tables are made on first use, so nothing has to be done by hand on the server. */
function ext_tables(): void {
    $pdo = db();
    try { $pdo->query('SELECT 1 FROM ext_trades LIMIT 1'); $pdo->query('SELECT 1 FROM ext_keys LIMIT 1'); return; } catch (Throwable $e) { /* not there yet */ }
    $lite = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite';
    $id  = $lite ? 'INTEGER PRIMARY KEY AUTOINCREMENT' : 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY';
    $end = $lite ? '' : ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4';
    $pdo->exec("CREATE TABLE IF NOT EXISTS ext_keys (id $id, user_id BIGINT NOT NULL, key_hash CHAR(64) NOT NULL UNIQUE, created_at BIGINT NOT NULL, last_used BIGINT NOT NULL)$end");
    $pdo->exec("CREATE TABLE IF NOT EXISTS ext_trades (id $id, user_id BIGINT NOT NULL, trade_id VARCHAR(40) NOT NULL, created_at BIGINT NOT NULL, data TEXT NOT NULL, UNIQUE (user_id, trade_id))$end");
}

function ext_new_key(int $uid): string {
    $pdo = db(); $now = time(); $key = bin2hex(random_bytes(32));
    $pdo->prepare('DELETE FROM ext_keys WHERE last_used < ?')->execute([$now - EXT_KEY_IDLE]);
    $s = $pdo->prepare('SELECT id FROM ext_keys WHERE user_id = ? ORDER BY last_used DESC, id DESC'); $s->execute([$uid]);
    foreach (array_slice($s->fetchAll(), EXT_MAX_KEYS - 1) as $old) $pdo->prepare('DELETE FROM ext_keys WHERE id = ?')->execute([$old['id']]);
    $pdo->prepare('INSERT INTO ext_keys (user_id, key_hash, created_at, last_used) VALUES (?, ?, ?, ?)')->execute([$uid, hash('sha256', $key), $now, $now]);
    return $key;
}

function ext_user(): array {
    $k = $_SERVER['HTTP_X_TOC_KEY'] ?? '';
    if (is_string($k) && preg_match('/^[a-f0-9]{64}$/', $k)) {
        $now = time(); $pdo = db();
        $s = $pdo->prepare('SELECT u.id, u.email, k.id AS key_id, k.last_used FROM ext_keys k JOIN users u ON u.id = k.user_id WHERE k.key_hash = ? AND k.last_used > ?');
        $s->execute([hash('sha256', $k), $now - EXT_KEY_IDLE]); $u = $s->fetch();
        if ($u) {
            if ((int)$u['last_used'] < $now - 3600) $pdo->prepare('UPDATE ext_keys SET last_used = ? WHERE id = ?')->execute([$now, $u['key_id']]);
            return $u;
        }
    }
    rate_limit('ext-bad:' . client_ip(), 60, 3600);
    fail('This browser is no longer connected.', 401);
}

/* One closed trade from the extension, forced into known fields and safe forms. null = not usable. */
function ext_clean($r): ?array {
    if (!is_array($r)) return null;
    $txt = static fn($k, $n) => mb_substr(preg_replace('/[\x00-\x1F\x7F<>]/u', '', is_scalar($r[$k] ?? '') ? (string)($r[$k] ?? '') : '') ?? '', 0, $n);
    $num = static function ($k) use ($r) { $v = $r[$k] ?? 0; return (is_int($v) || is_float($v)) && is_finite((float)$v) && abs($v) < 1e15 ? $v : 0; };
    $o = ['v' => 1, 'id' => $txt('id', 40), 'site' => $txt('site', 16), 'mode' => ($r['mode'] ?? '') === 'live' ? 'live' : 'paper', 'side' => ($r['side'] ?? '') === 'SELL' ? 'SELL' : 'BUY', 'opt' => ($r['opt'] ?? false) === true, 'usd' => ($r['usd'] ?? false) === true];
    foreach (['broker' => 24, 'placed' => 10, 'symbol' => 40, 'name' => 40, 'expiry' => 10, 'unit' => 12, 'reason' => 120] as $k => $n) $o[$k] = $txt($k, $n);
    foreach (['qty', 'lot', 'mult', 'entry', 'exit', 'sl', 'target', 'openedAt', 'closedAt', 'gross', 'fees', 'pnl', 'fx'] as $k) $o[$k] = $num($k);
    if (!preg_match('/^[\w-]{4,40}$/', $o['id']) || !preg_match('/^[a-z0-9]{2,16}$/', $o['site']) || $o['symbol'] === '') return null;
    if (!($o['qty'] > 0 && $o['entry'] > 0 && $o['exit'] > 0 && $o['closedAt'] > 1.5e12 && $o['closedAt'] < (time() + 86400) * 1000)) return null;
    if (!($o['lot'] > 0)) $o['lot'] = 1; if (!($o['mult'] > 0)) $o['mult'] = 1; if (!($o['fx'] > 0)) $o['fx'] = 1;
    if (!($o['openedAt'] > 1.5e12)) $o['openedAt'] = $o['closedAt'];
    return $o;
}

/* Stored small: a value that is the usual one (no expiry, lot 1, a name equal to the symbol...) is left out and put back when read. Rows saved in full before this still read the same. */
const EXT_USUAL = ['v' => 1, 'opt' => false, 'usd' => false, 'placed' => '', 'expiry' => '', 'unit' => '', 'reason' => '', 'lot' => 1, 'mult' => 1, 'fx' => 1, 'sl' => 0, 'target' => 0];
function ext_small(array $t): array {
    foreach (['entry', 'exit', 'gross', 'fees', 'pnl', 'fx', 'qty'] as $k) $t[$k] = round((float)$t[$k], 8);       // 53.69999999999891 is only calculation noise
    foreach (EXT_USUAL as $k => $v) if ($t[$k] == $v) unset($t[$k]);
    if ($t['name'] === $t['symbol']) unset($t['name']);
    return $t;
}
function ext_full(array $t): array { return $t + ['name' => $t['symbol'] ?? ''] + EXT_USUAL; }

/* Trades after a point. The last 3 seconds are left for the next call: two browsers saving at the same moment could otherwise skip one. */
function ext_list(int $uid, int $since): array {
    $s = db()->prepare('SELECT id, data FROM ext_trades WHERE user_id = ? AND id > ? AND created_at < ? ORDER BY id LIMIT ' . EXT_PAGE);
    $s->execute([$uid, max(0, $since), time() - 2]); $rows = $s->fetchAll(); $out = []; $cur = max(0, $since);
    foreach ($rows as $row) { $cur = (int)$row['id']; $j = unpack_data((string)$row['data']); $t = $j === null ? null : json_decode($j, true); if (is_array($t)) $out[] = ext_full($t); else error_log('TradingMath: could not open an extension trade'); }
    return ['trades' => $out, 'cursor' => $cur, 'more' => count($rows) === EXT_PAGE];
}

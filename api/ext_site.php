<?php
declare(strict_types=1);
require __DIR__ . '/_ext.php';

/* Used by the website (sign-in cookie). GET ?since=N: extension trades for the journal, and how many browsers are connected.
   POST {disconnectAll: true}: every connected browser has to connect again. */
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'GET') {
    $u = require_user(); $s = db();
    try { $k = $s->prepare('SELECT COUNT(*) AS n FROM ext_keys WHERE user_id = ? AND last_used > ?'); $k->execute([$u['id'], time() - EXT_KEY_IDLE]); $n = (int)$k->fetch()['n']; $l = ext_list((int)$u['id'], (int)($_GET['since'] ?? 0)); }
    catch (Throwable $e) { out(['ok' => true, 'browsers' => 0, 'trades' => [], 'cursor' => 0, 'more' => false]); }        // nobody has connected yet: no tables
    out(['ok' => true, 'browsers' => $n] + $l);
}
$in = require_post(); $u = require_user();
if (($in['disconnectAll'] ?? false) !== true) fail('Bad request.');
ext_tables();
db()->prepare('DELETE FROM ext_keys WHERE user_id = ?')->execute([$u['id']]);
out(['ok' => true]);

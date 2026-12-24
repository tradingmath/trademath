<?php
declare(strict_types=1);
require __DIR__ . '/_ext.php';

/* Called by the extension: {since, trades: [...]} adds closed trades and returns the ones it does not have yet. {bye: true} disconnects this browser.
   A trade is written once under its own id and never changed, so several computers can add at the same time without overwriting each other. */
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') fail('Use POST.', 405);
ext_tables();                                   // a browser can call before anybody has connected
$u = ext_user(); $uid = (int)$u['id']; $pdo = db();
$in = json_decode((string)file_get_contents('php://input', false, null, 0, 400000), true);
if (!is_array($in)) fail('Bad request.');
if (($in['bye'] ?? false) === true) { $pdo->prepare('DELETE FROM ext_keys WHERE id = ?')->execute([$u['key_id']]); out(['ok' => true]); }
rate_limit('ext-sync:' . $uid, 600, 3600);

$list = $in['trades'] ?? [];
if (!is_array($list) || count($list) > EXT_BATCH) fail('Too many trades at once.');
$saved = []; $refused = []; $now = time();
if ($list) {
    $c = $pdo->prepare('SELECT COUNT(*) AS n FROM ext_trades WHERE user_id = ?'); $c->execute([$uid]); $n = (int)$c->fetch()['n'];
    $has = $pdo->prepare('SELECT 1 FROM ext_trades WHERE user_id = ? AND trade_id = ?');
    $add = $pdo->prepare('INSERT INTO ext_trades (user_id, trade_id, created_at, data) VALUES (?, ?, ?, ?)');
    foreach ($list as $r) {
        $t = ext_clean($r); if ($t === null) { if (is_array($r) && is_string($r['id'] ?? null)) $refused[] = $r['id']; continue; }
        $has->execute([$uid, $t['id']]); $there = $has->fetch(); $has->closeCursor(); if ($there) { $saved[] = $t['id']; continue; }
        if ($n >= EXT_MAX_TRADES) fail('Your account is full (' . EXT_MAX_TRADES . ' trades).', 413, ['saved' => $saved]);
        try { $add->execute([$uid, $t['id'], $now, pack_data((string)json_encode(ext_small($t), JSON_UNESCAPED_UNICODE))]); $n++; }
        catch (Throwable $e) { $has->execute([$uid, $t['id']]); $there = $has->fetch(); $has->closeCursor(); if (!$there) { error_log('TradingMath ext save failed: ' . $e->getMessage()); fail('Could not save. Try again.', 500); } }      // the same trade from another browser a moment ago is fine
        $saved[] = $t['id'];
    }
}
out(['ok' => true, 'email' => $u['email'], 'saved' => $saved, 'refused' => $refused] + ext_list($uid, (int)($in['since'] ?? 0)));

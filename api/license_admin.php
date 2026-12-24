<?php
declare(strict_types=1);
require __DIR__ . '/_license.php';

/* Called only by admin-license.html, only from your own signed-in account (see $cfg['admin_emails'] in config.php).
   One action per call: { action: "list" | "create" | "reveal" | "toggle" | "setLimit" | "setExpiry" | "setLabel" | "removeDevice" | "delete", ... }
   The plain code is kept, encrypted the same way a saved cloud copy is (api/_lib.php pack_data/unpack_data, AES-256-GCM with config.php's
   data_key), so "reveal" can show it again later - not just once at creation. Only code_hash (one-way, for matching a licence_check call)
   is ever compared against what the extension sends. */
$in = require_post();
$u  = require_admin();
lic_tables();
$pdo = db();
$action = (string)($in['action'] ?? '');

function lic_own_row(PDO $pdo, $id): array {
    $s = $pdo->prepare('SELECT * FROM licenses WHERE id = ?'); $s->execute([(int)$id]); $row = $s->fetch();
    if (!$row) fail('That licence no longer exists.', 404);
    return $row;
}
function lic_devices(PDO $pdo, int $id): array {
    $s = $pdo->prepare('SELECT * FROM license_devices WHERE license_id = ? ORDER BY last_seen DESC'); $s->execute([$id]); return $s->fetchAll();
}

if ($action === 'list') {
    $rows = $pdo->query('SELECT * FROM licenses ORDER BY id DESC')->fetchAll();
    out(['ok' => true, 'licenses' => array_map(static fn($r) => lic_row_out($r, lic_devices($pdo, (int)$r['id'])), $rows)]);
}

if ($action === 'create') {
    $label = mb_substr(trim((string)($in['label'] ?? '')), 0, 80);
    $max   = max(1, min(LIC_MAX_DEVICES, (int)($in['maxDevices'] ?? 1)));
    $exp   = (int)($in['expiresAt'] ?? 0); $exp = $exp > 0 ? intdiv($exp, 1000) : 0;      // ms from the page -> seconds, 0 = never
    $code  = lic_new_code(); $now = time();
    for ($tries = 0; $tries < 5; $tries++) {
        try {
            $pdo->prepare('INSERT INTO licenses (code_hash, code_enc, label, active, max_devices, expires_at, created_at, created_by) VALUES (?, ?, ?, 1, ?, ?, ?, ?)')
                ->execute([lic_hash($code), pack_data($code), $label, $max, $exp, $now, $u['email']]);
            out(['ok' => true, 'code' => $code, 'id' => (int)$pdo->lastInsertId()]);
        } catch (Throwable $e) { $code = lic_new_code(); }     // the astronomically unlikely hash clash: try another code
    }
    fail('Could not create a code. Try again.', 500);
}

$row = $action !== 'list' && $action !== 'create' ? lic_own_row($pdo, $in['id'] ?? 0) : null;

if ($action === 'reveal') {
    $plain = empty($row['code_enc']) ? null : unpack_data((string)$row['code_enc']);
    if ($plain === null) fail('This code was made before "copy again" existed, so it was never saved - delete it and create a new one.', 404);
    out(['ok' => true, 'code' => $plain]);
}
if ($action === 'toggle') { $pdo->prepare('UPDATE licenses SET active = ? WHERE id = ?')->execute([!empty($in['active']) ? 1 : 0, $row['id']]); out(['ok' => true]); }
if ($action === 'setLimit') { $pdo->prepare('UPDATE licenses SET max_devices = ? WHERE id = ?')->execute([max(1, min(LIC_MAX_DEVICES, (int)($in['maxDevices'] ?? 1))), $row['id']]); out(['ok' => true]); }
if ($action === 'setExpiry') { $exp = (int)($in['expiresAt'] ?? 0); $pdo->prepare('UPDATE licenses SET expires_at = ? WHERE id = ?')->execute([$exp > 0 ? intdiv($exp, 1000) : 0, $row['id']]); out(['ok' => true]); }
if ($action === 'setLabel') { $pdo->prepare('UPDATE licenses SET label = ? WHERE id = ?')->execute([mb_substr(trim((string)($in['label'] ?? '')), 0, 80), $row['id']]); out(['ok' => true]); }
if ($action === 'removeDevice') { $pdo->prepare('DELETE FROM license_devices WHERE id = ? AND license_id = ?')->execute([(int)($in['deviceId'] ?? 0), $row['id']]); out(['ok' => true]); }
if ($action === 'delete') { $pdo->prepare('DELETE FROM license_devices WHERE license_id = ?')->execute([$row['id']]); $pdo->prepare('DELETE FROM licenses WHERE id = ?')->execute([$row['id']]); out(['ok' => true]); }

fail('Unknown action.', 400);

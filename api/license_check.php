<?php
declare(strict_types=1);
require __DIR__ . '/_license.php';

/* Called by the extension's background worker (not by a page, so there is no sign-in cookie here):
   { code, device } -> { ok:true, label, until } or { ok:false, reason: "invalid"|"off"|"expired"|"limit" }
   "device" is a random id the extension made once for that browser install - never anything that identifies the computer or person. */
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') fail('Use POST.', 405);
lic_tables();
rate_limit('lic-ip:' . client_ip(), 120, 3600);

$in = json_decode((string)file_get_contents('php://input', false, null, 0, 4000), true);
if (!is_array($in)) fail('Bad request.');
$code   = lic_norm_code((string)($in['code'] ?? ''));
$device = (string)($in['device'] ?? '');
if ($code === '' || strlen($code) > 24) fail('Enter a licence code.');
if (!preg_match('/^[a-f0-9]{32,64}$/', $device)) fail('Bad request.');

rate_limit('lic-code:' . hash('sha256', $code), 30, 3600);     // guessing codes gets rate-limited hard, separately from normal re-checks

$pdo = db(); $now = time();
$s = $pdo->prepare('SELECT * FROM licenses WHERE code_hash = ?'); $s->execute([lic_hash($code)]); $row = $s->fetch();
if (!$row) out(['ok' => false, 'reason' => 'invalid']);
if (!(int)$row['active']) out(['ok' => false, 'reason' => 'off', 'label' => $row['label']]);
if ((int)$row['expires_at'] > 0 && (int)$row['expires_at'] < $now) out(['ok' => false, 'reason' => 'expired', 'label' => $row['label']]);

$dh = hash('sha256', $device);
$d = $pdo->prepare('SELECT id FROM license_devices WHERE license_id = ? AND device_hash = ?'); $d->execute([$row['id'], $dh]); $dev = $d->fetch();
if ($dev) {
    $pdo->prepare('UPDATE license_devices SET last_seen = ? WHERE id = ?')->execute([$now, $dev['id']]);
} else {
    $pdo->prepare('DELETE FROM license_devices WHERE license_id = ? AND last_seen < ?')->execute([$row['id'], $now - LIC_DEVICE_IDLE]);   // free up seats nobody has used in months
    $c = $pdo->prepare('SELECT COUNT(*) AS n FROM license_devices WHERE license_id = ?'); $c->execute([$row['id']]); $n = (int)$c->fetch()['n'];
    if ($n >= (int)$row['max_devices']) out(['ok' => false, 'reason' => 'limit', 'label' => $row['label'], 'maxDevices' => (int)$row['max_devices']]);
    $note = mb_substr(preg_replace('/[\x00-\x1F\x7F<>]/u', '', (string)($in['note'] ?? '')) ?? '', 0, 80);
    try { $pdo->prepare('INSERT INTO license_devices (license_id, device_hash, note, first_seen, last_seen) VALUES (?, ?, ?, ?, ?)')->execute([$row['id'], $dh, $note, $now, $now]); }
    catch (Throwable $e) { /* two checks from the same new device landed at once: the other one already added it, fine */ }
}
out(['ok' => true, 'label' => $row['label'], 'until' => (int)$row['expires_at'] > 0 ? (int)$row['expires_at'] * 1000 : null]);

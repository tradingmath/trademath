<?php
declare(strict_types=1);
/* Shared by the licence endpoints for the "Trade on Chart" extension.
   A licence is one code you hand out (to a friend, a tester...). The extension sends the code plus a random id made once for that
   browser ("device"). We never see anything else about that computer. Only the SHA-256 of the code and of the device id are stored,
   the same way ext_keys/sessions already do it here: a leaked database dump does not hand out working codes by itself. */
require __DIR__ . '/_lib.php';

const LIC_CODE_LEN     = 12;      // characters in a generated code, e.g. "7F9K-QR4M-XS2B"
const LIC_MAX_DEVICES  = 20;      // hard ceiling, whatever an admin types in "PCs allowed"
const LIC_DEVICE_IDLE  = 120 * 86400;   // a device not seen for this long frees up its seat by itself

function lic_tables(): void {
    $pdo = db();
    $haveLicenses = false;
    try { $pdo->query('SELECT 1 FROM licenses LIMIT 1'); $haveLicenses = true; } catch (Throwable $e) { /* not there yet */ }
    if ($haveLicenses) {
        try { $pdo->query('SELECT code_enc FROM licenses LIMIT 1'); }
        catch (Throwable $e) { try { $pdo->exec('ALTER TABLE licenses ADD COLUMN code_enc TEXT NULL'); } catch (Throwable $e2) { /* two requests raced to add it: fine */ } }
        try { $pdo->query('SELECT 1 FROM license_devices LIMIT 1'); return; } catch (Throwable $e) { /* fall through: licenses exists, license_devices does not (should not normally happen) */ }
    }
    $lite = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite';
    $id  = $lite ? 'INTEGER PRIMARY KEY AUTOINCREMENT' : 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY';
    $end = $lite ? '' : ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4';
    $pdo->exec("CREATE TABLE IF NOT EXISTS licenses (
        id $id, code_hash CHAR(64) NOT NULL UNIQUE, code_enc TEXT NULL, label VARCHAR(80) NOT NULL DEFAULT '',
        active TINYINT UNSIGNED NOT NULL DEFAULT 1, max_devices TINYINT UNSIGNED NOT NULL DEFAULT 1,
        expires_at BIGINT NOT NULL DEFAULT 0, created_at BIGINT NOT NULL, created_by VARCHAR(254) NOT NULL DEFAULT ''
    )$end");
    $pdo->exec("CREATE TABLE IF NOT EXISTS license_devices (
        id $id, license_id BIGINT NOT NULL, device_hash CHAR(64) NOT NULL, note VARCHAR(80) NOT NULL DEFAULT '',
        first_seen BIGINT NOT NULL, last_seen BIGINT NOT NULL, UNIQUE (license_id, device_hash)
    )$end");
}

/* Crockford-style base32 without 0/O/1/I/L, so a code read out loud or typed by hand is never ambiguous. */
const LIC_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function lic_new_code(): string {
    $s = ''; $raw = random_bytes(LIC_CODE_LEN); $n = strlen(LIC_ALPHABET);
    for ($i = 0; $i < LIC_CODE_LEN; $i++) { $s .= LIC_ALPHABET[ord($raw[$i]) % $n]; if ($i % 4 === 3 && $i < LIC_CODE_LEN - 1) $s .= '-'; }
    return $s;
}
function lic_norm_code(string $s): string { return strtoupper(preg_replace('/[^A-Z0-9]/i', '', $s) ?? ''); }
function lic_hash(string $s): string { return hash('sha256', 'toc-lic|' . lic_norm_code($s)); }      // always the dash-free form, so a hash made from the dashed display code still matches a check

function is_admin(array $user): bool {
    $allow = cfg('admin_emails', []);
    return is_array($allow) && in_array(strtolower((string)$user['email']), array_map('strtolower', $allow), true);
}
function require_admin(): array {
    $u = require_user();
    if (!is_admin($u)) fail('Not allowed.', 403);
    return $u;
}

function lic_row_out(array $row, array $devices): array {
    return [
        'id' => (int)$row['id'], 'label' => $row['label'], 'active' => (bool)$row['active'],
        'maxDevices' => (int)$row['max_devices'], 'expiresAt' => (int)$row['expires_at'] * 1000,
        'createdAt' => (int)$row['created_at'] * 1000, 'createdBy' => $row['created_by'],
        'hasCode' => !empty($row['code_enc']),      // the plain code can be shown again - false for a code made before this existed
        'devices' => array_map(static fn($d) => [
            'id' => (int)$d['id'], 'note' => $d['note'], 'firstSeen' => (int)$d['first_seen'] * 1000, 'lastSeen' => (int)$d['last_seen'] * 1000,
        ], $devices),
    ];
}

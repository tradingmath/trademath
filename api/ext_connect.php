<?php
declare(strict_types=1);
require __DIR__ . '/_ext.php';

/* connect.html, signed in: make a key for this browser's Trade on Chart extension. */
require_post();
$u = require_user();
rate_limit('ext-connect:' . $u['id'], 20, 3600);
ext_tables();
out(['ok' => true, 'key' => ext_new_key((int)$u['id']), 'email' => $u['email']]);

-- Adds licence codes for the Trade on Chart extension to the existing TradingMath database.
-- Import this once in phpMyAdmin (hPanel -> Databases -> phpMyAdmin -> Import), the same way schema_mysql.sql was imported.
-- These two tables are also created by themselves on first use (see api/_license.php), so this file only saves that first wait.

CREATE TABLE IF NOT EXISTS licenses (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  code_hash   CHAR(64) NOT NULL UNIQUE,         -- SHA-256 of the code; the plain code is shown to you once, when you create it, and never stored
  label       VARCHAR(80) NOT NULL DEFAULT '',  -- your own note, e.g. "Rohan - tester"
  active      TINYINT UNSIGNED NOT NULL DEFAULT 1,
  max_devices TINYINT UNSIGNED NOT NULL DEFAULT 1,
  expires_at  BIGINT NOT NULL DEFAULT 0,        -- unix seconds, 0 = never
  created_at  BIGINT NOT NULL,
  created_by  VARCHAR(254) NOT NULL DEFAULT ''
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS license_devices (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  license_id  BIGINT NOT NULL,
  device_hash CHAR(64) NOT NULL,                -- SHA-256 of a random id the extension made once; never anything about the computer itself
  note        VARCHAR(80) NOT NULL DEFAULT '',
  first_seen  BIGINT NOT NULL,
  last_seen   BIGINT NOT NULL,
  UNIQUE (license_id, device_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

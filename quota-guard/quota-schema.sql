-- Operational counters only: one row per account and verified billing period.
-- Does not copy the image inventory, and does not reset reservations on refresh.
CREATE TABLE IF NOT EXISTS image_guard_quota (
 account_id TEXT NOT NULL, period_start INTEGER NOT NULL, period_end INTEGER NOT NULL,
 cloud_a INTEGER NOT NULL DEFAULT 0, cloud_b INTEGER NOT NULL DEFAULT 0,
 unknown_requests INTEGER NOT NULL DEFAULT 0, unknown_actions TEXT NOT NULL DEFAULT '[]',
 reserved_a INTEGER NOT NULL DEFAULT 0, reserved_b INTEGER NOT NULL DEFAULT 0,
 storage_bytes INTEGER NOT NULL DEFAULT 0, checked_at INTEGER NOT NULL,
 covered_through INTEGER NOT NULL, valid_until INTEGER NOT NULL,
 PRIMARY KEY(account_id,period_start),
 CHECK(period_start<period_end), CHECK(reserved_a>=0 AND reserved_b>=0),
 CHECK(cloud_a>=0 AND cloud_b>=0 AND unknown_requests>=0 AND storage_bytes>=0)
) WITHOUT ROWID;

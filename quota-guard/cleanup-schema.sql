-- Additive only. Apply to the same D1 used by the image host.
CREATE TABLE IF NOT EXISTS image_guard_locks (
 scope TEXT NOT NULL, name TEXT NOT NULL, owner TEXT NOT NULL, expires_at INTEGER NOT NULL,
 PRIMARY KEY(scope,name)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS image_guard_cleanup (
 id INTEGER PRIMARY KEY CHECK(id=1), active INTEGER NOT NULL DEFAULT 0,
 last_run INTEGER NOT NULL DEFAULT 0, deleted_count INTEGER NOT NULL DEFAULT 0,
 deleted_bytes INTEGER NOT NULL DEFAULT 0, last_status TEXT NOT NULL DEFAULT 'idle'
);
INSERT OR IGNORE INTO image_guard_cleanup(id) VALUES(1);
-- Block metadata edits/restores that would replace a record while its object is deleted.
-- Normal upload writers have a different owner prefix and hold the same object lock.
CREATE TRIGGER IF NOT EXISTS image_guard_before_insert BEFORE INSERT ON files
WHEN EXISTS(SELECT 1 FROM image_guard_locks WHERE scope='object' AND name=NEW.id
 AND owner LIKE 'cleanup:%' AND expires_at>CAST(strftime('%s','now') AS INTEGER)*1000)
BEGIN SELECT RAISE(ABORT,'IMAGE_OBJECT_BUSY'); END;
CREATE TRIGGER IF NOT EXISTS image_guard_before_update BEFORE UPDATE ON files
WHEN EXISTS(SELECT 1 FROM image_guard_locks WHERE scope='object' AND name IN(OLD.id,NEW.id)
 AND owner LIKE 'cleanup:%' AND expires_at>CAST(strftime('%s','now') AS INTEGER)*1000)
BEGIN SELECT RAISE(ABORT,'IMAGE_OBJECT_BUSY'); END;
-- Reuse the original file inventory, do not create a second image ledger or list R2.
CREATE INDEX IF NOT EXISTS idx_guard_r2_image_age ON files(
 coalesce(timestamp,CAST(json_extract(metadata,'$.TimeStamp') AS INTEGER)),id
) WHERE coalesce(channel,json_extract(metadata,'$.Channel'))='CloudflareR2'
 AND coalesce(file_type,json_extract(metadata,'$.FileType')) LIKE 'image/%';

# MerchantDesk image cleanup integration

This patch targets the deployed 2.7.8 tree, not an upgrade to another release.

- Pages guards normal R2 writes, multipart completion, and file moves with D1 object locks.
- The D1 file upsert uses ON CONFLICT UPDATE, preserving the deployed aggregate triggers without double counting replacements.
- `/api/image-guard` exposes a non-secret, non-cached protocol readiness probe.
- The separate maintenance Worker must verify this live probe before allowing real deletion.
- Cleanup schema must be installed in the SAME existing D1. No copied file ledger is created.
- Pages flags and resource bindings are kept in the tracked `wrangler.toml`; administrator settings remain in existing D1.
- Deletion is disabled in the separately deployed maintenance Worker until cloud tests and quota guards are complete.

Local regression: `node --test test/image-guard.test.mjs` (Python standard-library SQLite is used in memory).
The SQL fixture is the deployed empty-database schema, not a backup or user data.

Do not manually enable deletion merely because this readiness endpoint is healthy.
Account-wide Cloudflare request quota enforcement and end-to-end validation are separate unfinished work.

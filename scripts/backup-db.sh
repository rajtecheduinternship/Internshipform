#!/usr/bin/env bash
# Take a local backup before any manual change to the production database.
# Usage: DATABASE_URL='postgresql://...:5432/postgres' scripts/backup-db.sh
# Writes ~/rts-backups/db-<timestamp>.dump (restore steps: docs/data-recovery.md).
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to the Supabase session pooler URL (port 5432)}"
dir="${BACKUP_DIR:-$HOME/rts-backups}"
mkdir -p "$dir" && chmod 700 "$dir"
out="$dir/db-$(date -u +%Y%m%d-%H%M%S).dump"
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-privileges --schema=public --file="$out"
chmod 600 "$out"
echo "Backup written: $out ($(du -h "$out" | cut -f1))"
echo "Students: $(psql "$DATABASE_URL" -Atc "select count(*) from profiles where role='student'")"

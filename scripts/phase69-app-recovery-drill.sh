#!/usr/bin/env bash
# Full application schema and synthetic integration fixture recovery. CI service only.
set -euo pipefail
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=qa PGPASSWORD=qa_disposable_only PGTZ=UTC
unset DATABASE_URL DATABASE_DIRECT_URL RESTORE_DATABASE_URL
export PGDATABASE=futsal_ci
test "$(psql -XAtqc 'select current_database()')" = futsal_ci
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
fingerprint() {
  psql -XAtq -v ON_ERROR_STOP=1 <<'SQL'
SELECT format('SELECT %L || chr(58) || count(*) || chr(58) || coalesce(md5(string_agg(md5(to_jsonb(t)::text), %L ORDER BY md5(to_jsonb(t)::text))), %L) FROM %I.%I t;', schemaname||'.'||tablename, '', '', schemaname, tablename)
FROM pg_tables
WHERE schemaname IN ('public','drizzle')
ORDER BY schemaname,tablename
\gexec
SQL
}
started=$(date +%s%3N)
fingerprint > "$dir/source.txt"
test "$(wc -l < "$dir/source.txt")" -gt 20
pg_dump --format=custom --no-owner --no-acl --file="$dir/futsal-ci.dump"
pg_restore --list "$dir/futsal-ci.dump" >/dev/null
(cd "$dir"; sha256sum futsal-ci.dump > archive.sha256; sha256sum -c archive.sha256)
createdb futsal_restore_ci
export PGDATABASE=futsal_restore_ci
test "$(psql -XAtqc 'select current_database()')" = futsal_restore_ci
pg_restore --single-transaction --exit-on-error --no-owner --no-acl --dbname=futsal_restore_ci "$dir/futsal-ci.dump"
fingerprint > "$dir/restored.txt"
cmp "$dir/source.txt" "$dir/restored.txt"
test "$(psql -XAtqc "select count(*) from pg_constraint where contype='f' and convalidated")" -gt 0
elapsed=$(( $(date +%s%3N) - started ))
printf '{"scope":"full_application_synthetic","tables_matched":%s,"backup_restore_ms":%d,"row_fingerprints":"matched","constraints":"present","production_rpo":"unmeasured","production_rto":"unmeasured"}\n' "$(wc -l < "$dir/source.txt" | tr -d ' ')" "$elapsed"

#!/usr/bin/env bash
# Synthetic only. Never accepts a production URL or uploads real data.
set -euo pipefail
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=phase69_ci PGPASSWORD=phase69_ci
unset DATABASE_URL DATABASE_DIRECT_URL RESTORE_DATABASE_URL
export PGDATABASE=phase69_source
test "$(psql -Atqc 'select current_database()')" = phase69_source
psql -v ON_ERROR_STOP=1 <<'SQL'
CREATE TABLE venue(id int primary key, name text not null);
CREATE TABLE booking(id int primary key, venue_id int not null references venue(id), amount int not null check(amount >= 0));
INSERT INTO venue VALUES (1,'Synthetic arena');
INSERT INTO booking VALUES (1,1,500),(2,1,1000);
SQL
started=$(date +%s%3N)
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
pg_dump --format=custom --no-owner --no-acl --file="$dir/synthetic.dump"
pg_restore --list "$dir/synthetic.dump" >/dev/null
(cd "$dir"; sha256sum synthetic.dump > archive.sha256; sha256sum -c archive.sha256)
createdb phase69_restore
export PGDATABASE=phase69_restore
test "$(psql -Atqc 'select current_database()')" = phase69_restore
pg_restore --exit-on-error --no-owner --no-acl --single-transaction --dbname=phase69_restore "$dir/synthetic.dump"
test "$(psql -Atqc 'select count(*)||chr(58)||sum(amount) from booking')" = "2:1500"
test "$(psql -Atqc 'select name from venue where id=1')" = "Synthetic arena"
if psql -v ON_ERROR_STOP=1 -c "insert into booking values (3,999,100)" > /dev/null 2>&1; then echo "Foreign-key invariant failed"; exit 1; fi
if psql -v ON_ERROR_STOP=1 -c "insert into booking values (3,1,-100)" > /dev/null 2>&1; then echo "Check constraint invariant failed"; exit 1; fi
elapsed=$(( $(date +%s%3N) - started ))
printf '{"scope":"synthetic_only","backup_restore_ms":%d,"rows":2,"sum":1500,"constraints":"passed","production_rpo":"unmeasured","production_rto":"unmeasured"}\n' "$elapsed" | tee phase69-restore-evidence.json

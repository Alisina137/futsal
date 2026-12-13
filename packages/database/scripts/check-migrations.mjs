import pg from "pg";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {assertMigrationHistory} from "./migration-history.mjs";

const raw = process.env.FUTSAL_DB_CHECK_URL;
if (!raw) {
  console.error("Set FUTSAL_DB_CHECK_URL explicitly to the intended database. No .env fallback.");
  process.exit(1);
}
let pool;
try {
  const url = new URL(raw);
  if (!["postgres:","postgresql:"].includes(url.protocol)) throw new Error("Invalid PostgreSQL connection.");
  if (["prefer","require","verify-ca"].includes(url.searchParams.get("sslmode"))) url.searchParams.set("sslmode","verify-full");
  pool = new pg.Pool({connectionString:url.toString(),connectionTimeoutMillis:5000,statement_timeout:10000,max:1});
  const expected = JSON.parse(readFileSync(new URL("../drizzle/meta/_journal.json",import.meta.url),"utf8")).entries.map((entry,index) => {
    const bytes=readFileSync(new URL("../drizzle/"+entry.tag+".sql",import.meta.url));
    return {tag:entry.tag,when:entry.when,hash:createHash("sha256").update(bytes).digest("hex"),
      windowsHash:index>=6&&index<=44?createHash("sha256").update(bytes.toString("utf8").replace(/\r\n/g,"\n").replace(/\n/g,"\r\n")).digest("hex"):undefined};
  });
  const exists=await pool.query("select to_regclass('drizzle.__drizzle_migrations') is not null as present");
  if(!exists.rows[0]?.present)throw new Error("Migration journal missing. Verify target and use the migration runbook.");
  const actual=await pool.query("select created_at, hash from drizzle.__drizzle_migrations order by created_at");
  const result=assertMigrationHistory(expected,actual.rows);
  const schema=await pool.query("select to_regclass('public.users') is not null and to_regclass('public.bookings') is not null and to_regclass('public.booking_attendance_events') is not null and exists(select 1 from information_schema.columns where table_schema='public' and table_name='referee_profiles' and column_name='accepting_assignments') and exists(select 1 from information_schema.columns where table_schema='public' and table_name='sessions' and column_name='client_platform') and exists(select 1 from pg_constraint where conname='sessions_client_platform_check' and conrelid='public.sessions'::regclass) and to_regclass('public.competition_admin_assignments') is not null and to_regclass('public.paid_role_prices') is not null and to_regclass('public.venue_staff_memberships') is not null and to_regclass('public.booking_payment_receipts') is not null and exists(select 1 from information_schema.columns where table_schema='public' and table_name='player_dashboard_preferences' and column_name='public_career_details' and is_nullable='NO' and column_default='false') and exists(select 1 from pg_constraint where conname='role_subscriptions_paid_role_check' and conrelid='public.role_subscriptions'::regclass and pg_get_constraintdef(oid) like '%COMPETITION_ADMIN%') as present");
  if(!schema.rows[0]?.present)throw new Error("Required schema check failed.");
  console.log(JSON.stringify({status:"verified",applied:result.applied,latest:result.latest},null,2));
} catch(error) {
  // Never log driver errors, connection strings, database names or user data.
  if(error instanceof Error && /^(Migration journal missing|Required schema check failed|Migration history mismatch|Invalid PostgreSQL connection)/.test(error.message)) console.error(error.message);
  else console.error("Database check failed. Verify network access and the explicit target credentials.");
  process.exitCode=1;
} finally { if(pool)await pool.end(); }

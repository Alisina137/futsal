import assert from "node:assert/strict";
import {createDatabase} from "@leaguekick/database";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {applyGroupCMigration,verifyGroupCRelease,resolveGroupCTarget,groupCNeonTarget,groupCRenderTarget,applyAttendanceMigration,verifyAttendanceRelease} from "../src/group-c-release.js";
const url=process.env.DATABASE_URL??"";
const parsed=url?new URL(url):null;
if(process.env.CI!=="true"||parsed?.pathname!=="/futsal_ci"||!["127.0.0.1","localhost"].includes(parsed.hostname))
 throw Error("Migration tests refuse non-disposable CI databases.");
const {pool}=createDatabase(url);
const target={host:parsed.hostname,database:"futsal_ci",role:"qa"};
try{
 assert.equal(resolveGroupCTarget("postgresql://neondb_owner:placeholder@ep-purple-grass-b5hgddxi.c-7.us-east-2.aws.neon.tech/neondb"),groupCNeonTarget);
 assert.equal(resolveGroupCTarget("postgresql://neondb_owner:placeholder@ep-purple-grass-b5hgddxi-pooler.c-7.us-east-2.aws.neon.tech/neondb"),groupCNeonTarget);
 assert.equal(resolveGroupCTarget("postgresql://futsal_db_ys46_user:placeholder@dpg-dca5a959el5s7388t4s0-a/futsal_db_ys46"),groupCRenderTarget);
 assert.throws(()=>resolveGroupCTarget("postgresql://neondb_owner:placeholder@ep-unrelated.c-7.us-east-2.aws.neon.tech/neondb"),/GROUP_C_TARGET_MISMATCH/);
 assert.throws(()=>resolveGroupCTarget("postgresql://neondb_owner:placeholder@ep-purple-grass-b5hgddxi.c-7.us-east-2.aws.neon.tech/other"),/GROUP_C_TARGET_MISMATCH/);
 await verifyGroupCRelease(pool,url,target);
 assert.equal(await applyGroupCMigration(pool,url,target),"already_applied");
 await assert.rejects(applyGroupCMigration(pool,url),/GROUP_C_TARGET_MISMATCH/);
 // Only this isolated, empty CI database is reverted to test the exact upgrade.
 await verifyAttendanceRelease(pool,url,target);
 assert.equal(await applyAttendanceMigration(pool,url,target),"already_applied");
 await pool.query("drop table public.booking_attendance_events");
 await pool.query("delete from drizzle.__drizzle_migrations where created_at=1796547600000");
 await assert.rejects(verifyAttendanceRelease(pool,url,target),/GROUP_D_MIGRATION_PENDING/);
 await pool.query("drop table public.booking_series_entries,public.booking_series");
 const row=(await pool.query("delete from drizzle.__drizzle_migrations where created_at=1792237200000 returning hash")).rows[0];
 assert.ok(row?.hash);
 await assert.rejects(verifyGroupCRelease(pool,url,target),/GROUP_C_MIGRATION_PENDING/);
 const previous=(await pool.query("select hash from drizzle.__drizzle_migrations where created_at=1792233600000")).rows[0].hash;
 await pool.query("update drizzle.__drizzle_migrations set hash='wrong' where created_at=1792233600000");
 await assert.rejects(applyGroupCMigration(pool,url,target),/GROUP_C_HISTORY_MISMATCH/);
 assert.equal((await pool.query("select to_regclass('public.booking_series') as found")).rows[0].found,null);
 const sql=readFileSync(new URL("../../../packages/database/drizzle/0044_referee_settings_availability.sql",import.meta.url),"utf8");
 const windowsHash=createHash("sha256").update(sql.replace(/\r\n/g,"\n").replace(/\n/g,"\r\n")).digest("hex");
 assert.notEqual(windowsHash,previous);
 await pool.query("update drizzle.__drizzle_migrations set hash=$1 where created_at=1792233600000",[windowsHash]);
 assert.equal(await applyGroupCMigration(pool,url,target),"applied");
 assert.equal((await pool.query("select hash from drizzle.__drizzle_migrations where created_at=1792233600000")).rows[0].hash,windowsHash);
 await pool.query("update drizzle.__drizzle_migrations set hash=$1 where created_at=1792233600000",[previous]);
 await verifyGroupCRelease(pool,url,target);
 assert.equal(await applyGroupCMigration(pool,url,target),"already_applied");
 assert.equal(await applyAttendanceMigration(pool,url,target),"applied");
 await verifyAttendanceRelease(pool,url,target);await verifyGroupCRelease(pool,url,target);
 assert.equal(await applyAttendanceMigration(pool,url,target),"already_applied");
 console.log("Group D attendance migration verified: exact additive upgrade, idempotency and Group C compatibility.");
 console.log("Group C migration passed: wrong-target rejection, history mismatch rollback, exact 0045 upgrade, verified journal and idempotency.");
}finally{await pool.end();}

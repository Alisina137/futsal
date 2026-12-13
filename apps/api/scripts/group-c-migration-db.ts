import assert from "node:assert/strict";
import { verifyScopedAuthOnDisposableDatabase } from "./phase74-scoped-auth-db.js";
import {createDatabase} from "@leaguekick/database";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {applyGroupCMigration,verifyGroupCRelease,resolveGroupCTarget,groupCNeonTarget,groupCRenderTarget,applyAttendanceMigration,verifyAttendanceRelease,applyReputationMigration,verifyReputationRelease,applyPushBindingMigration,verifyPushBindingRelease,applySessionScopeMigration,verifySessionScopeRelease,applyAssignmentMigration,verifyAssignmentRelease} from "../src/group-c-release.js";
const url=process.env.DATABASE_URL??"";
const parsed=url?new URL(url):null;
if(process.env.CI!=="true"||parsed?.pathname!=="/futsal_ci"||!["127.0.0.1","localhost"].includes(parsed.hostname))
 throw Error("Migration tests refuse non-disposable CI databases.");
const {db,pool}=createDatabase(url);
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
 await verifyAssignmentRelease(pool,url,target);
 assert.equal(await applyAssignmentMigration(pool,url,target),"already_applied");
 await assert.rejects(applyAssignmentMigration(pool,url),/GROUP_C_TARGET_MISMATCH/);
 // This destructive rehearsal is restricted to the disposable CI database by the guard above.
 const phase97AttachmentsPresent=(await pool.query("select to_regclass('public.team_announcement_attachments') is not null as present")).rows[0].present;
 if(phase97AttachmentsPresent){
   await pool.query("drop table public.team_announcement_attachments");
   await pool.query("alter table public.team_announcement_recipients drop column delivery_recipient");
   await pool.query("delete from drizzle.__drizzle_migrations where created_at=1797174000000");
 }
 const phase97Present=(await pool.query("select to_regclass('public.team_announcement_recipients') is not null as present")).rows[0].present;
 if(phase97Present){
   await pool.query("drop table public.team_announcement_recipients");
   await pool.query("alter table public.team_announcements drop column category,drop column priority,drop column status,drop column pinned,drop column notify_members,drop column require_acknowledgment,drop column audience,drop column selected_recipient_ids,drop column recipient_snapshot,drop column scheduled_at,drop column published_at,drop column notification_pending,drop column last_reminded_at");
   await pool.query("delete from drizzle.__drizzle_migrations where created_at=1797170400000");
 }
 const phase96Column=(await pool.query("select is_nullable,column_default from information_schema.columns where table_schema='public' and table_name='player_dashboard_preferences' and column_name='public_career_details'")).rows[0];
 assert.equal(phase96Column?.is_nullable,"NO");assert.equal(phase96Column?.column_default,"false");
 await pool.query("alter table public.player_dashboard_preferences drop column public_career_details");
 await pool.query("delete from drizzle.__drizzle_migrations where created_at=1797166800000");
 await pool.query("drop table public.booking_payment_receipts");
 await pool.query("delete from drizzle.__drizzle_migrations where created_at=1797080400000");
 // Remove 0051 first so the exact historical prefix remains valid.
 await pool.query("drop table public.venue_staff_memberships,public.paid_role_prices");
 await pool.query("alter table public.role_subscriptions drop constraint role_subscriptions_paid_role_check, add constraint role_subscriptions_paid_role_check check(role in ('VENUE_OWNER','TEAM_MANAGER'))");
 await pool.query("delete from drizzle.__drizzle_migrations where created_at=1797068400000");
 await pool.query("drop table public.competition_admin_assignments");
 await pool.query("delete from drizzle.__drizzle_migrations where created_at=1797046400000");
 await assert.rejects(verifyAssignmentRelease(pool,url,target),/GROUP_I_ASSIGNMENT_MIGRATION_PENDING/);
 await verifySessionScopeRelease(pool,url,target);
 assert.equal(await applySessionScopeMigration(pool,url,target),"already_applied");
 await assert.rejects(applySessionScopeMigration(pool,url),/GROUP_C_TARGET_MISMATCH/);
 await pool.query("alter table public.sessions drop column client_platform");
 await pool.query("delete from drizzle.__drizzle_migrations where created_at=1796960000000");
 await assert.rejects(verifySessionScopeRelease(pool,url,target),/GROUP_I_SESSION_SCOPE_MIGRATION_PENDING/);
 await verifyPushBindingRelease(pool,url,target);
 assert.equal(await applyPushBindingMigration(pool,url,target),"already_applied");
 await assert.rejects(applyPushBindingMigration(pool,url),/GROUP_C_TARGET_MISMATCH/);
 await pool.query("alter table public.push_devices drop column session_id");
 await pool.query("delete from drizzle.__drizzle_migrations where created_at=1796659200000");
 await assert.rejects(verifyPushBindingRelease(pool,url,target),/GROUP_H_PUSH_BINDING_MIGRATION_PENDING/);
 await verifyReputationRelease(pool,url,target);
 assert.equal(await applyReputationMigration(pool,url,target),"already_applied");
 await pool.query("drop table public.venue_review_details");
 await pool.query("alter table community_reports drop constraint community_reports_target_type_check, add constraint community_reports_target_type_check check(target_type in ('USER','VENUE','POST','COMMENT','PROMOTION'))");
 await pool.query("delete from drizzle.__drizzle_migrations where created_at=1796551200000");
 await assert.rejects(verifyReputationRelease(pool,url,target),/GROUP_D_REPUTATION_MIGRATION_PENDING/);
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
 assert.equal(await applyReputationMigration(pool,url,target),"applied");
 await verifyReputationRelease(pool,url,target);await verifyAttendanceRelease(pool,url,target);await verifyGroupCRelease(pool,url,target);
 assert.equal(await applyReputationMigration(pool,url,target),"already_applied");
 assert.equal(await applyPushBindingMigration(pool,url,target),"applied");
 await verifyPushBindingRelease(pool,url,target);await verifyReputationRelease(pool,url,target);
 assert.equal(await applyPushBindingMigration(pool,url,target),"already_applied");
 assert.equal(await applySessionScopeMigration(pool,url,target),"applied");
 await verifySessionScopeRelease(pool,url,target);await verifyPushBindingRelease(pool,url,target);
 assert.equal(await applySessionScopeMigration(pool,url,target),"already_applied");
 assert.equal(await applyAssignmentMigration(pool,url,target),"applied");
 await verifyAssignmentRelease(pool,url,target);
 assert.equal(await applyAssignmentMigration(pool,url,target),"already_applied");
 const phase82Sql=readFileSync(new URL("../../../packages/database/drizzle/0051_phase82_subscription_foundation.sql",import.meta.url),"utf8");
 const restore=await pool.connect();
 try {
   await restore.query("begin");
   for(const statement of phase82Sql.split("--> statement-breakpoint"))if(statement.trim())await restore.query(statement);
   await restore.query("insert into drizzle.__drizzle_migrations(hash,created_at) values($1,$2)",[createHash("sha256").update(phase82Sql).digest("hex"),1797068400000]);
   const phase87Sql=readFileSync(new URL("../../../packages/database/drizzle/0052_phase87_booking_payment_receipts.sql",import.meta.url),"utf8");
   for(const statement of phase87Sql.split("--> statement-breakpoint"))if(statement.trim())await restore.query(statement);
   await restore.query("insert into drizzle.__drizzle_migrations(hash,created_at) values($1,$2)",[createHash("sha256").update(phase87Sql).digest("hex"),1797080400000]);
   const phase96Sql=readFileSync(new URL("../../../packages/database/drizzle/0053_phase96_public_career_consent.sql",import.meta.url),"utf8");
   for(const statement of phase96Sql.split("--> statement-breakpoint"))if(statement.trim())await restore.query(statement);
   await restore.query("insert into drizzle.__drizzle_migrations(hash,created_at) values($1,$2)",[createHash("sha256").update(phase96Sql).digest("hex"),1797166800000]);
   if(phase97Present){
     const phase97Sql=readFileSync(new URL("../../../packages/database/drizzle/0054_phase97_team_communications.sql",import.meta.url),"utf8");
     for(const statement of phase97Sql.split("--> statement-breakpoint"))if(statement.trim())await restore.query(statement);
     await restore.query("insert into drizzle.__drizzle_migrations(hash,created_at) values($1,$2)",[createHash("sha256").update(phase97Sql).digest("hex"),1797170400000]);
   }
   if(phase97AttachmentsPresent){
     const phase97AttachmentSql=readFileSync(new URL("../../../packages/database/drizzle/0055_phase97_private_attachments.sql",import.meta.url),"utf8");
     for(const statement of phase97AttachmentSql.split("--> statement-breakpoint"))if(statement.trim())await restore.query(statement);
     await restore.query("insert into drizzle.__drizzle_migrations(hash,created_at) values($1,$2)",[createHash("sha256").update(phase97AttachmentSql).digest("hex"),1797174000000]);
   }
   await restore.query("commit");
 } catch(error) {await restore.query("rollback");throw error;} finally{restore.release();}
 await verifyAssignmentRelease(pool,url,target);
 assert.equal(await applyAssignmentMigration(pool,url,target),"already_applied");
 const restoredConsent=(await pool.query("select count(*)::int as opted_in from public.player_dashboard_preferences where public_career_details=true")).rows[0];
 assert.equal(restoredConsent?.opted_in,0);
 await verifyScopedAuthOnDisposableDatabase(db,pool,url);
 console.log("Phase 74 session scope migration verified: exact target, additive upgrade and idempotency.");
 console.log("Phase 65 push binding migration verified: fixed target, additive upgrade, idempotency and previous release compatibility.");
 console.log("Phase 31 reputation migration verified: exact additive upgrade and previous release compatibility.");
 console.log("Group D attendance migration verified: exact additive upgrade, idempotency and Group C compatibility.");
 console.log("Group C migration passed: wrong-target rejection, history mismatch rollback, exact 0045 upgrade, verified journal and idempotency.");
}finally{await pool.end();}

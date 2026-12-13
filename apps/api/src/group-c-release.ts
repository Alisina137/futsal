import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import type {createDatabase} from "@leaguekick/database";

type Pool=ReturnType<typeof createDatabase>["pool"];
type Client=Pick<Pool,"query">;
type Target={host:string;database:string;role:string};
export const groupCRenderTarget:Target={
 host:"dpg-dca5a959el5s7388t4s0-a",database:"futsal_db_ys46",role:"futsal_db_ys46_user"
};
export const groupCNeonTarget:Target={
 host:"ep-purple-grass-b5hgddxi.c-7.us-east-2.aws.neon.tech",database:"neondb",role:"neondb_owner"
};
const folder=new URL("../../../packages/database/drizzle/",import.meta.url);
const latest="0045_recurring_bookings";
const expected=()=>{
 const entries=JSON.parse(readFileSync(new URL("meta/_journal.json",folder),"utf8")).entries as Array<{tag:string;when:number}>;
 if(![46,47,48,49,50,51,52,53,54,55,56].includes(entries.length)||entries[45]?.tag!==latest||(entries.length>=47&&entries[46]?.tag!=="0046_booking_attendance")||(entries.length>=48&&entries[47]?.tag!=="0047_venue_review_reputation")||(entries.length>=49&&entries[48]?.tag!=="0048_push_session_binding")||(entries.length>=50&&entries[49]?.tag!=="0049_session_client_platform")||(entries.length>=51&&entries[50]?.tag!=="0050_competition_admin_assignments")||(entries.length>=52&&entries[51]?.tag!=="0051_phase82_subscription_foundation")||(entries.length>=53&&entries[52]?.tag!=="0052_phase87_booking_payment_receipts")||(entries.length>=54&&entries[53]?.tag!=="0053_phase96_public_career_consent")||(entries.length>=55&&entries[54]?.tag!=="0054_phase97_team_communications")||(entries.length===56&&entries[55]?.tag!=="0055_phase97_private_attachments"))throw new Error("GROUP_C_JOURNAL_UNEXPECTED");
 return entries.map((entry,index)=>{
   const bytes=readFileSync(new URL(entry.tag+".sql",folder));
   const hash=createHash("sha256").update(bytes).digest("hex");
   // Independently confirmed: the production journal for 0006–0044 uses
   // the same committed SQL bytes with Windows CRLF newlines. No arbitrary
   // legacy hash exceptions and no journal rewrites; 0045 must be exact.
   const windowsHash=index>=6&&index<=44?createHash("sha256").update(bytes.toString("utf8").replace(/\r\n/g,"\n").replace(/\n/g,"\r\n")).digest("hex"):null;
   return {...entry,hash,windowsHash};
 });
};
function assertTarget(url:string,target:Target){
 const parsed=new URL(url);
 if(!["postgres:","postgresql:"].includes(parsed.protocol)||(parsed.hostname!==target.host&&!(target===groupCRenderTarget&&parsed.hostname.startsWith(target.host+".")&&parsed.hostname.endsWith(".render.com"))&&!(target===groupCNeonTarget&&parsed.hostname==="ep-purple-grass-b5hgddxi-pooler.c-7.us-east-2.aws.neon.tech"))||
    decodeURIComponent(parsed.pathname.slice(1))!==target.database||decodeURIComponent(parsed.username)!==target.role)
   throw new Error("GROUP_C_TARGET_MISMATCH");
}
export function resolveGroupCTarget(url:string):Target{
 for(const target of [groupCNeonTarget,groupCRenderTarget]){
  try{assertTarget(url,target);return target;}catch{/* Fail closed unless an exact known Futsal target matches. */}
 }
 throw new Error("GROUP_C_TARGET_MISMATCH");
}
async function checkIdentity(client:Client,target:Target){
 const {rows}=await client.query("select current_database() as database,current_user as role");
 if(rows[0]?.database!==target.database||rows[0]?.role!==target.role)throw new Error("GROUP_C_TARGET_MISMATCH");
}
async function history(client:Client){
 const {rows}=await client.query("select created_at,hash from drizzle.__drizzle_migrations order by created_at,id");
 const wanted=expected();
 if(![45,46,47,48,49,50,51,52,53,54,55,56].includes(rows.length)||rows.length>wanted.length||rows.some((r,i)=>String(r.created_at)!==String(wanted[i]?.when)||(r.hash!==wanted[i]?.hash&&r.hash!==wanted[i]?.windowsHash)))
   throw new Error("GROUP_C_HISTORY_MISMATCH");
 return {count:rows.length,last:wanted[45]!};
}
async function schema(client:Client){
 const {rows}=await client.query(`select
 to_regclass('public.booking_series') is not null as series,
 to_regclass('public.booking_series_entries') is not null as entries,
 to_regclass('public.booking_series_actor_key_uq') is not null as actor_index,
 to_regclass('public.booking_series_venue_idx') is not null as venue_index,
 to_regclass('public.booking_series_entries_series_idx') is not null as entries_index,
 (select count(*)::int from information_schema.columns where table_schema='public' and table_name='booking_series')=9 as series_columns,
 (select count(*)::int from information_schema.columns where table_schema='public' and table_name='booking_series_entries')=2 as entry_columns`);
 return rows[0]!;
}
function requireComplete(s:Record<string,unknown>){
 if(!Object.values(s).every(v=>v===true))throw new Error("GROUP_C_SCHEMA_MISMATCH");
}
/** Explicit, fixed-target, additive-only migration; never general auto-migrate. */
export async function applyGroupCMigration(pool:Pool,url:string,target=resolveGroupCTarget(url)){
 assertTarget(url,target);
 const client=await pool.connect();
 try{
   await client.query("begin");
   await client.query("set local lock_timeout='5s'");
   await client.query("set local statement_timeout='20s'");
   await client.query("set local search_path=public");
   await checkIdentity(client,target);
   await client.query("lock table drizzle.__drizzle_migrations in share row exclusive mode");
   const h=await history(client);
   const before=await schema(client);
   if(h.count>=46){
     requireComplete(before);await client.query("commit");return "already_applied" as const;
   }
   if(before.series||before.entries||before.actor_index||before.venue_index||before.entries_index)
     throw new Error("GROUP_C_SCHEMA_MISMATCH");
   const sql=readFileSync(new URL(latest+".sql",folder),"utf8");
   if(createHash("sha256").update(sql).digest("hex")!==h.last.hash)throw new Error("GROUP_C_HISTORY_MISMATCH");
   for(const statement of sql.split("--> statement-breakpoint"))if(statement.trim())await client.query(statement);
   await client.query("insert into drizzle.__drizzle_migrations(hash,created_at) values($1,$2)",[h.last.hash,h.last.when]);
   requireComplete(await schema(client));
   if((await history(client)).count!==46)throw new Error("GROUP_C_HISTORY_MISMATCH");
   await client.query("commit");return "applied" as const;
 }catch(e){await client.query("rollback").catch(()=>undefined);throw e;}
 finally{client.release();}
}
export async function verifyGroupCRelease(pool:Pool,url:string,target=resolveGroupCTarget(url)){
 assertTarget(url,target);
 const client=await pool.connect();
 try{
  await client.query("begin read only");
  await client.query("set local statement_timeout='5s'");
  await checkIdentity(client,target);
  if((await history(client)).count<46)throw new Error("GROUP_C_MIGRATION_PENDING");
  requireComplete(await schema(client));await client.query("commit");
 }catch(e){await client.query("rollback").catch(()=>undefined);throw e;}
 finally{client.release();}
}

const attendanceTag="0046_booking_attendance";
async function attendanceSchema(client:Client){
 const {rows}=await client.query(`select to_regclass('public.booking_attendance_events') is not null as attendance,
 (select count(*)::int from information_schema.columns where table_schema='public' and table_name='booking_attendance_events')=8 as columns,
 exists(select 1 from pg_constraint where conrelid=to_regclass('public.booking_attendance_events') and contype='p') as primary_key,
 exists(select 1 from pg_constraint where conrelid=to_regclass('public.booking_attendance_events') and conname='attendance_required_reason') as reason_check`);
 return rows[0]!;
}
function requireAttendance(s:Record<string,unknown>){if(!Object.values(s).every(v=>v===true))throw new Error("GROUP_D_SCHEMA_MISMATCH");}
/** Exact next migration only, never general auto-migrate. Production caller permits Neon only. */
export async function applyAttendanceMigration(pool:Pool,url:string,target=groupCNeonTarget){
 assertTarget(url,target);
 const client=await pool.connect();
 try{
  await client.query("begin");
  await client.query("set local lock_timeout='5s'");
  await client.query("set local statement_timeout='20s'");
  await client.query("set local search_path=public");
  await checkIdentity(client,target);
  await client.query("lock table drizzle.__drizzle_migrations in share row exclusive mode");
  const h=await history(client);
  if(h.count<46)throw new Error("GROUP_D_PREVIOUS_MIGRATION_REQUIRED");
  requireComplete(await schema(client));
  const before=await attendanceSchema(client);
  if(h.count>=47){requireAttendance(before);await client.query("commit");return "already_applied" as const;}
  if(before.attendance)throw new Error("GROUP_D_SCHEMA_MISMATCH");
  const entry=expected()[46];
  if(!entry||entry.tag!==attendanceTag)throw new Error("GROUP_D_HISTORY_MISMATCH");
  const migration=readFileSync(new URL(attendanceTag+".sql",folder),"utf8");
  if(createHash("sha256").update(migration).digest("hex")!==entry.hash)throw new Error("GROUP_D_HISTORY_MISMATCH");
  for(const statement of migration.split("--> statement-breakpoint"))if(statement.trim())await client.query(statement);
  await client.query("insert into drizzle.__drizzle_migrations(hash,created_at) values($1,$2)",[entry.hash,entry.when]);
  requireAttendance(await attendanceSchema(client));
  if((await history(client)).count!==47)throw new Error("GROUP_D_HISTORY_MISMATCH");
  await client.query("commit");return "applied" as const;
 }catch(e){await client.query("rollback").catch(()=>undefined);throw e;}
 finally{client.release();}
}
export async function verifyAttendanceRelease(pool:Pool,url:string,target=groupCNeonTarget){
 assertTarget(url,target);
 const client=await pool.connect();
 try{
  await client.query("begin read only");
  await client.query("set local statement_timeout='5s'");
  await checkIdentity(client,target);
  if((await history(client)).count<47)throw new Error("GROUP_D_MIGRATION_PENDING");
  requireComplete(await schema(client));requireAttendance(await attendanceSchema(client));
  await client.query("commit");
 }catch(e){await client.query("rollback").catch(()=>undefined);throw e;}
 finally{client.release();}
}

const reputationTag="0047_venue_review_reputation";
async function reputationSchema(client:Client){
 const {rows}=await client.query(`select to_regclass('public.venue_review_details') is not null as reviews,
 (select count(*)::int from information_schema.columns where table_schema='public' and table_name='venue_review_details')=5 as columns,
 exists(select 1 from pg_constraint where conrelid=to_regclass('public.venue_review_details') and contype='p') as pk,
 exists(select 1 from pg_constraint where conrelid=to_regclass('public.venue_review_details') and contype='f') as fk,
 exists(select 1 from pg_constraint where conrelid=to_regclass('public.venue_review_details') and conname='venue_review_reply_pair') as reply_pair,
 exists(select 1 from pg_constraint where conrelid=to_regclass('public.community_reports') and conname='community_reports_target_type_check' and pg_get_constraintdef(oid) like '%REVIEW%') as reports`);
 return rows[0]!;
}
function requireReputation(s:Record<string,unknown>){if(!Object.values(s).every(v=>v===true))throw Error("GROUP_D_REPUTATION_SCHEMA_MISMATCH");}
export async function applyReputationMigration(pool:Pool,url:string,target=groupCNeonTarget){
 assertTarget(url,target);
 const client=await pool.connect();
 try{
  await client.query("begin");await client.query("set local lock_timeout='5s'");await client.query("set local statement_timeout='20s'");await client.query("set local search_path=public");
  await checkIdentity(client,target);await client.query("lock table drizzle.__drizzle_migrations in share row exclusive mode");
  const h=await history(client);if(h.count<47)throw Error("GROUP_D_PREVIOUS_MIGRATION_REQUIRED");
  requireComplete(await schema(client));requireAttendance(await attendanceSchema(client));
  const before=await reputationSchema(client);
  if(h.count>=48){requireReputation(before);await client.query("commit");return "already_applied" as const;}
  if(before.reviews||before.reports)throw Error("GROUP_D_REPUTATION_SCHEMA_MISMATCH");
  const entry=expected()[47];if(!entry||entry.tag!==reputationTag)throw Error("GROUP_D_HISTORY_MISMATCH");
  const migration=readFileSync(new URL(reputationTag+".sql",folder),"utf8");
  if(createHash("sha256").update(migration).digest("hex")!==entry.hash)throw Error("GROUP_D_HISTORY_MISMATCH");
  for(const statement of migration.split("--> statement-breakpoint"))if(statement.trim())await client.query(statement);
  await client.query("insert into drizzle.__drizzle_migrations(hash,created_at) values($1,$2)",[entry.hash,entry.when]);
  requireReputation(await reputationSchema(client));if((await history(client)).count!==48)throw Error("GROUP_D_HISTORY_MISMATCH");
  await client.query("commit");return "applied" as const;
 }catch(e){await client.query("rollback").catch(()=>undefined);throw e;}finally{client.release();}
}
export async function verifyReputationRelease(pool:Pool,url:string,target=groupCNeonTarget){
 assertTarget(url,target);const client=await pool.connect();
 try{await client.query("begin read only");await client.query("set local statement_timeout='5s'");await checkIdentity(client,target);
 if((await history(client)).count<48)throw Error("GROUP_D_REPUTATION_MIGRATION_PENDING");
 requireComplete(await schema(client));requireAttendance(await attendanceSchema(client));requireReputation(await reputationSchema(client));await client.query("commit");
 }catch(e){await client.query("rollback").catch(()=>undefined);throw e;}finally{client.release();}
}

const pushBindingTag="0048_push_session_binding";
async function pushBindingSchema(client:Client){
 const {rows}=await client.query(`select exists(select 1 from information_schema.columns where table_schema='public' and table_name='push_devices' and column_name='session_id' and data_type='uuid' and is_nullable='YES') as binding,
 exists(select 1 from pg_constraint where conrelid=to_regclass('public.push_devices') and confrelid=to_regclass('public.sessions') and contype='f' and pg_get_constraintdef(oid) like '%session_id%') as fk,
 exists(select 1 from pg_index i join pg_class c on c.oid=i.indexrelid where i.indrelid=to_regclass('public.push_devices') and c.relname='push_devices_session_idx' and i.indisvalid) as idx`);
 return rows[0]!;
}
function requirePushBinding(s:Record<string,unknown>){if(!Object.values(s).every(v=>v===true))throw Error("GROUP_H_PUSH_BINDING_SCHEMA_MISMATCH");}
export async function applyPushBindingMigration(pool:Pool,url:string,target=groupCNeonTarget){
 assertTarget(url,target);const client=await pool.connect();
 try{
  await client.query("begin");await client.query("set local lock_timeout='5s'");await client.query("set local statement_timeout='20s'");await client.query("set local search_path=public");
  await checkIdentity(client,target);await client.query("lock table drizzle.__drizzle_migrations in share row exclusive mode");
  const h=await history(client);if(h.count<48)throw Error("GROUP_H_PREVIOUS_MIGRATION_REQUIRED");
  requireComplete(await schema(client));requireAttendance(await attendanceSchema(client));requireReputation(await reputationSchema(client));
  const before=await pushBindingSchema(client);
  if(h.count>=49){requirePushBinding(before);await client.query("commit");return "already_applied" as const;}
  if(Object.values(before).some(Boolean))throw Error("GROUP_H_PUSH_BINDING_SCHEMA_MISMATCH");
  const entry=expected()[48];if(!entry||entry.tag!==pushBindingTag)throw Error("GROUP_H_HISTORY_MISMATCH");
  const migration=readFileSync(new URL(pushBindingTag+".sql",folder),"utf8");
  if(createHash("sha256").update(migration).digest("hex")!==entry.hash)throw Error("GROUP_H_HISTORY_MISMATCH");
  for(const statement of migration.split("--> statement-breakpoint"))if(statement.trim())await client.query(statement);
  await client.query("insert into drizzle.__drizzle_migrations(hash,created_at) values($1,$2)",[entry.hash,entry.when]);
  requirePushBinding(await pushBindingSchema(client));if((await history(client)).count!==49)throw Error("GROUP_H_HISTORY_MISMATCH");
  await client.query("commit");return "applied" as const;
 }catch(e){await client.query("rollback").catch(()=>undefined);throw e;}finally{client.release();}
}
export async function verifyPushBindingRelease(pool:Pool,url:string,target=groupCNeonTarget){
 assertTarget(url,target);const client=await pool.connect();
 try{await client.query("begin read only");await client.query("set local statement_timeout='5s'");await checkIdentity(client,target);
 if((await history(client)).count<49)throw Error("GROUP_H_PUSH_BINDING_MIGRATION_PENDING");
 requireComplete(await schema(client));requireAttendance(await attendanceSchema(client));requireReputation(await reputationSchema(client));requirePushBinding(await pushBindingSchema(client));await client.query("commit");
 }catch(e){await client.query("rollback").catch(()=>undefined);throw e;}finally{client.release();}
}

const scopeTag="0049_session_client_platform";
async function sessionScopeSchema(client:Client){
 const {rows}=await client.query(`select exists(select 1 from information_schema.columns where table_schema='public' and table_name='sessions' and column_name='client_platform' and data_type='text' and is_nullable='YES') as column_present,
 exists(select 1 from pg_constraint where conrelid=to_regclass('public.sessions') and conname='sessions_client_platform_check' and convalidated and contype='c' and pg_get_constraintdef(oid) like '%MOBILE%' and pg_get_constraintdef(oid) like '%WEB%') as constraint_present`);
 return rows[0]!;
}
function requireSessionScope(s:Record<string,unknown>){if(!Object.values(s).every(v=>v===true))throw Error("GROUP_I_SESSION_SCOPE_SCHEMA_MISMATCH");}
/** Explicit exact-target additive migration. No general startup migration. */
export async function applySessionScopeMigration(pool:Pool,url:string,target=groupCNeonTarget){
 assertTarget(url,target);const client=await pool.connect();
 try{
  await client.query("begin");await client.query("set local lock_timeout='5s'");await client.query("set local statement_timeout='20s'");await client.query("set local search_path=public");
  await checkIdentity(client,target);await client.query("lock table drizzle.__drizzle_migrations in share row exclusive mode");
  const h=await history(client);if(h.count<49)throw Error("GROUP_I_PREVIOUS_MIGRATION_REQUIRED");
  requireComplete(await schema(client));requireAttendance(await attendanceSchema(client));requireReputation(await reputationSchema(client));requirePushBinding(await pushBindingSchema(client));
  const before=await sessionScopeSchema(client);
  if(h.count>=50){requireSessionScope(before);await client.query("commit");return "already_applied" as const;}
  if(Object.values(before).some(Boolean))throw Error("GROUP_I_SESSION_SCOPE_SCHEMA_MISMATCH");
  const entry=expected()[49];if(!entry||entry.tag!==scopeTag)throw Error("GROUP_I_HISTORY_MISMATCH");
  const migration=readFileSync(new URL(scopeTag+".sql",folder),"utf8");
  if(createHash("sha256").update(migration).digest("hex")!==entry.hash)throw Error("GROUP_I_HISTORY_MISMATCH");
  for(const statement of migration.split("--> statement-breakpoint"))if(statement.trim())await client.query(statement);
  await client.query("insert into drizzle.__drizzle_migrations(hash,created_at) values($1,$2)",[entry.hash,entry.when]);
  requireSessionScope(await sessionScopeSchema(client));if((await history(client)).count!==50)throw Error("GROUP_I_HISTORY_MISMATCH");
  await client.query("commit");return "applied" as const;
 }catch(e){await client.query("rollback").catch(()=>undefined);throw e;}finally{client.release();}
}
export async function verifySessionScopeRelease(pool:Pool,url:string,target=groupCNeonTarget){
 assertTarget(url,target);const client=await pool.connect();
 try{await client.query("begin read only");await client.query("set local statement_timeout='5s'");await checkIdentity(client,target);
 if((await history(client)).count<50)throw Error("GROUP_I_SESSION_SCOPE_MIGRATION_PENDING");
 requireComplete(await schema(client));requireAttendance(await attendanceSchema(client));requireReputation(await reputationSchema(client));requirePushBinding(await pushBindingSchema(client));requireSessionScope(await sessionScopeSchema(client));await client.query("commit");
 }catch(e){await client.query("rollback").catch(()=>undefined);throw e;}finally{client.release();}
}

const assignmentTag="0050_competition_admin_assignments";
async function assignmentSchema(client:Client){
 const {rows}=await client.query(`select to_regclass('public.competition_admin_assignments') is not null as present,
 to_regclass('public.competition_admin_assignments_user_idx') is not null as user_index,
 (select count(*) from information_schema.columns where table_schema='public' and table_name='competition_admin_assignments')=4 as columns_ok,
 (select count(*) from pg_constraint where conrelid=to_regclass('public.competition_admin_assignments') and convalidated and contype='f')=3 as foreign_keys,
 exists(select 1 from pg_constraint where conrelid=to_regclass('public.competition_admin_assignments') and contype='p' and convalidated) as primary_key`);
 return rows[0]!;
}
function requireAssignments(s:Record<string,unknown>){if(!Object.values(s).every(v=>v===true))throw Error("GROUP_I_ASSIGNMENT_SCHEMA_MISMATCH");}
export async function applyAssignmentMigration(pool:Pool,url:string,target=groupCNeonTarget){
 assertTarget(url,target);const client=await pool.connect();
 try{
  await client.query("begin");await client.query("set local lock_timeout='5s'");await client.query("set local statement_timeout='20s'");await client.query("set local search_path=public");
  await checkIdentity(client,target);await client.query("lock table drizzle.__drizzle_migrations in share row exclusive mode");
  const h=await history(client);if(h.count<50)throw Error("GROUP_I_PREVIOUS_MIGRATION_REQUIRED");
  requireSessionScope(await sessionScopeSchema(client));
  const before=await assignmentSchema(client);
  if(h.count>=51){requireAssignments(before);await client.query("commit");return "already_applied" as const;}
  if(Object.values(before).some(Boolean))throw Error("GROUP_I_ASSIGNMENT_SCHEMA_MISMATCH");
  const entry=expected()[50];if(!entry||entry.tag!==assignmentTag)throw Error("GROUP_I_HISTORY_MISMATCH");
  const migration=readFileSync(new URL(assignmentTag+".sql",folder),"utf8");
  for(const statement of migration.split("--> statement-breakpoint"))if(statement.trim())await client.query(statement);
  await client.query("insert into drizzle.__drizzle_migrations(hash,created_at) values($1,$2)",[entry.hash,entry.when]);
  requireAssignments(await assignmentSchema(client));if((await history(client)).count!==51)throw Error("GROUP_I_HISTORY_MISMATCH");
  await client.query("commit");return "applied" as const;
 }catch(e){await client.query("rollback").catch(()=>undefined);throw e;}finally{client.release();}
}
export async function verifyAssignmentRelease(pool:Pool,url:string,target=groupCNeonTarget){
 assertTarget(url,target);const client=await pool.connect();
 try{await client.query("begin read only");await client.query("set local statement_timeout='5s'");await checkIdentity(client,target);
 if((await history(client)).count<51)throw Error("GROUP_I_ASSIGNMENT_MIGRATION_PENDING");
 requireAssignments(await assignmentSchema(client));await client.query("commit");
 }catch(e){await client.query("rollback").catch(()=>undefined);throw e;}finally{client.release();}
}

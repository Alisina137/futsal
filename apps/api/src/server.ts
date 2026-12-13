import {createReceiptTracker} from "./operations/push-receipts.js";
import {createWorkerLoop} from "./operations/worker-loop.js";
import { createDatabase } from "@leaguekick/database";
import { createApp } from "./app.js";
import {verifyGroupFRelease} from "./group-f-release.js";
import {applyGroupCMigration,verifyGroupCRelease,resolveGroupCTarget,groupCNeonTarget,applyAttendanceMigration,verifyAttendanceRelease,applyReputationMigration,verifyReputationRelease,applyPushBindingMigration,verifyPushBindingRelease,verifySessionScopeRelease,verifyAssignmentRelease} from "./group-c-release.js";
import { env } from "./env.js";
import { createEmailCodeSender } from "./modules/auth/email-delivery.js";
import { DrizzleAuthRepository } from "./modules/auth/auth.repository.js";
import { AuthService } from "./modules/auth/auth.service.js";
import { TokenService } from "./modules/auth/token.service.js";
import { DrizzleBookingRepository } from "./modules/booking/booking.repository.js";
import { BookingService } from "./modules/booking/booking.service.js";
import {StaffAccessService} from "./modules/owner/staff-access.routes.js";
import {VenueStaffService} from "./modules/owner/venue-staff.routes.js";
import { DrizzleOwnerOnboardingRepository } from "./modules/owner/owner.repository.js";
import { OwnerOnboardingService } from "./modules/owner/owner.service.js";
import { DrizzleMarketingRepository } from "./modules/marketing/marketing.repository.js";
import { MarketingService } from "./modules/marketing/marketing.service.js";
import { DrizzleNotificationRepository } from "./modules/notifications/notification.repository.js";
import { NotificationService } from "./modules/notifications/notification.service.js";
import {DrizzlePushDeliveryStore,PushDispatcher} from "./modules/notifications/push-delivery.js";
import { DrizzleTeamRepository } from "./modules/team/team.repository.js";
import { TeamService } from "./modules/team/team.service.js";
import {TeamSlotsService} from "./modules/team/team-slots.js";
import { TeamManagerPhase1Service } from "./modules/team/team-manager-phase1.routes.js";
import { TeamManagerPhase2Service } from "./modules/team/team-manager-phase2.routes.js";
import { TeamManagerPhase3Service } from "./modules/team/team-manager-phase3.routes.js";
import { PlayerDashboardPhase1Service } from "./modules/team/player-dashboard-phase1.routes.js";
import { PlayerDashboardPhase2Service } from "./modules/team/player-dashboard-phase2.routes.js";
import { PlayerDashboardPhase3Service } from "./modules/team/player-dashboard-phase3.routes.js";
import { DrizzleCompetitionRepository } from "./modules/competition/competition.repository.js";
import { CompetitionService } from "./modules/competition/competition.service.js";
import {RefereeService} from "./modules/referee/referee.routes.js";
import {RefereePhase2Service} from "./modules/referee/referee-phase2.routes.js";
import {RefereeCareerService} from "./modules/referee/referee-career.routes.js";
import { DrizzleCommercialRepository } from "./modules/commercial/commercial.repository.js";
import { CommercialService } from "./modules/commercial/commercial.service.js";
import {AdminTrustService} from "./modules/trust/admin-trust.service.js";
import { DrizzleTimetableRepository } from "./modules/timetable/timetable.repository.js";
import { TimetableService } from "./modules/timetable/timetable.service.js";
import { ManualTeamService } from "./modules/manual-team/manual-team.service.js";

const { db, pool } = createDatabase(env.DATABASE_URL);
// Only the explicit Phase 23 authorization enables this fixed, additive migration.
if(env.NODE_ENV==="production"&&process.env.FUTSAL_GROUP_C_MIGRATION==="apply-0045"){
  try{
    const target=resolveGroupCTarget(env.DATABASE_URL);
    const status=await applyGroupCMigration(pool,env.DATABASE_URL,target);
    console.log(JSON.stringify({event:"group_c_migration_verified",migration:"0045",status,provider:target===groupCNeonTarget?"neon":"render"}));
  }catch(error){
    const reason=error instanceof Error&&/^GROUP_C_[A-Z_]+$/.test(error.message)?error.message:"DATABASE_CHECK_FAILED";
    console.error(JSON.stringify({event:"group_c_migration_blocked",reason}));
  }
}
if(env.NODE_ENV==="production"&&process.env.FUTSAL_GROUP_D_MIGRATION==="apply-0046"){
  try{
    const status=await applyAttendanceMigration(pool,env.DATABASE_URL);
    console.log(JSON.stringify({event:"group_d_migration_verified",migration:"0046",status,provider:"neon"}));
  }catch(error){
    const reason=error instanceof Error&&/^GROUP_[CD]_[A-Z_]+$/.test(error.message)?error.message:"DATABASE_CHECK_FAILED";
    console.error(JSON.stringify({event:"group_d_migration_blocked",reason}));
  }
}
if(env.NODE_ENV==="production"&&process.env.FUTSAL_REPUTATION_MIGRATION==="apply-0047"){
  try{const status=await applyReputationMigration(pool,env.DATABASE_URL);console.log(JSON.stringify({event:"phase31_migration_verified",migration:"0047",status}));}
  catch(e){console.error(JSON.stringify({event:"phase31_migration_blocked",reason:e instanceof Error&&/^GROUP_[CD]_[A-Z_]+$/.test(e.message)?e.message:"DATABASE_CHECK_FAILED"}));}
}
// Explicit operator opt-in, exact known Neon target and history; no automatic general migration.
if(env.NODE_ENV==="production"&&process.env.FUTSAL_PHASE65_MIGRATION==="apply-0048"){
 try{const status=await applyPushBindingMigration(pool,env.DATABASE_URL);console.log(JSON.stringify({event:"phase65_migration_verified",migration:"0048",status}));}
 catch(e){console.error(JSON.stringify({event:"phase65_migration_blocked",reason:e instanceof Error&&/^GROUP_[CH]_[A-Z_]+$/.test(e.message)?e.message:"DATABASE_CHECK_FAILED"}));}
}
const deployedVersion = env.APP_VERSION === "dev" && process.env.RENDER_GIT_COMMIT
  ? process.env.RENDER_GIT_COMMIT.slice(0, 12) : env.APP_VERSION;
const authRepository = new DrizzleAuthRepository(db);
const tokens = new TokenService(env.ACCESS_TOKEN_SECRET, env.ACCESS_TOKEN_ISSUER, env.ACCESS_TOKEN_AUDIENCE, env.REQUIRE_SCOPED_SESSIONS);

// Resend is preferred when configured; retain the legacy webhook for existing deployments.
const deliverEmailCode = createEmailCodeSender({
  resendApiKey: env.RESEND_API_KEY,
  emailFrom: env.EMAIL_FROM,
  webhookUrl: env.EMAIL_AUTH_WEBHOOK_URL,
  webhookToken: env.EMAIL_AUTH_WEBHOOK_TOKEN,
  onDeliveryEvent: event => console.log(JSON.stringify({event:"auth_email_delivery",...event})),
});

const auth = new AuthService(authRepository, tokens, {
  passwordResetSecret: env.PASSWORD_RESET_SECRET,
  exposePasswordResetCode: env.NODE_ENV !== "production" && env.PASSWORD_RESET_DEV_MODE,
  ...(deliverEmailCode ? { deliverEmailCode } : {}),
});
// A single fresh database projection preserves immediate revocation and derived roles.
tokens.setSnapshotValidator((userId,sessionId)=>authRepository.accessSnapshot(userId,sessionId));
const ownerRepository = new DrizzleOwnerOnboardingRepository(db);
const notificationRepository = new DrizzleNotificationRepository(db);
const notificationService = new NotificationService(notificationRepository);
const receipts=createReceiptTracker();
const pushDispatcher=new PushDispatcher(new DrizzlePushDeliveryStore(db),undefined,undefined,receipts.accept);
const pushLoop=createWorkerLoop("push",async()=>{await receipts.poll();const count=await pushDispatcher.run();if(count>0)console.info(JSON.stringify({event:"push_batch_processed",count}));},30_000);
const pushTimer=setInterval(()=>{if(env.PUSH_DISPATCH_MODE==="embedded")void pushLoop.tick();},30_000);
pushTimer.unref();
if(env.PUSH_DISPATCH_MODE==="embedded")void pushLoop.tick();

const timetableRepository = new DrizzleTimetableRepository(db);
const timetable = new TimetableService(timetableRepository);
const bookingRepository = new DrizzleBookingRepository(db);
const booking = new BookingService(bookingRepository, undefined, notificationService, timetable);
const marketingRepository = new DrizzleMarketingRepository(db);
const marketing = new MarketingService(marketingRepository, booking, undefined, notificationService);
const teamManagerPhase3=new TeamManagerPhase3Service(db,undefined,notificationService);
const mediaLoop=createWorkerLoop("media",async()=>{await marketing.refreshScheduledMedia();await teamManagerPhase3.dispatchDueAnnouncements();},60_000);
const mediaLifecycleTimer=setInterval(()=>void mediaLoop.tick(),60_000);
mediaLifecycleTimer.unref();
void mediaLoop.tick();
const teamRepository = new DrizzleTeamRepository(db);
const teamService = new TeamService(teamRepository, undefined, notificationService);
const competitionRepository = new DrizzleCompetitionRepository(db);
const competitionService = new CompetitionService(competitionRepository, undefined, notificationService);
const commercialRepository = new DrizzleCommercialRepository(db);
const commercialService = new CommercialService(commercialRepository);
const trustService=new AdminTrustService(db);
const trustLoop=createWorkerLoop("campaigns",()=>trustService.dispatchDue(),60_000);
const trustTimer=setInterval(()=>void trustLoop.tick(),60_000);
trustTimer.unref();
void trustLoop.tick();
const owner = new OwnerOnboardingService(
  ownerRepository,
  undefined,
  async () => ((await commercialRepository.getSettings())?.trialDurationHours ?? 72) * 60 * 60 * 1000,
);
const app = createApp({
  authService: auth,
  tokenService: tokens,
  ownerService: owner,
  venueStaffService:new VenueStaffService(db),
  staffAccessService:new StaffAccessService(db,notificationService),
  bookingService: booking,
  marketingService: marketing,
  notificationService,
  teamService,
  teamSlots:new TeamSlotsService(db),
  teamManagerPhase1:new TeamManagerPhase1Service(db),
  teamManagerPhase2:new TeamManagerPhase2Service(db,undefined,notificationService),
  teamManagerPhase3,
  playerDashboardPhase1:new PlayerDashboardPhase1Service(db,teamService),
  playerDashboardPhase2:new PlayerDashboardPhase2Service(db,teamService),
  playerDashboardPhase3:new PlayerDashboardPhase3Service(db,teamService),
  competitionService,
  refereeService:new RefereeService(db),
  refereePhase2:new RefereePhase2Service(db,competitionService,notificationService),
  refereeCareer:new RefereeCareerService(db),
  commercialService,
  adminTrustService:trustService,
  timetableService: timetable,
  manualTeamService: new ManualTeamService(db),
  trustProxyHops: env.TRUST_PROXY_HOPS,
  corsOrigin: env.CORS_ORIGIN,
  appVersion: deployedVersion,
  requestLogging: env.REQUEST_LOGGING,
  operationalSnapshot:()=>({pushMode:env.PUSH_DISPATCH_MODE,push:env.PUSH_DISPATCH_MODE==="embedded"?pushLoop.snapshot():null,media:mediaLoop.snapshot(),campaigns:trustLoop.snapshot(),receipts:env.PUSH_DISPATCH_MODE==="embedded"?receipts.snapshot():null}),
  phase69Readiness:async()=>{await pool.query("select 1");const snapshots=[mediaLoop.snapshot(),trustLoop.snapshot(),...(env.PUSH_DISPATCH_MODE==="embedded"?[pushLoop.snapshot()]:[])];if(snapshots.some(s=>s.state!=="HEALTHY"))throw Error("Worker health not established");},
  groupCReadiness:async()=>verifyGroupCRelease(pool,env.DATABASE_URL),
  groupDReadiness:async()=>verifyAttendanceRelease(pool,env.DATABASE_URL),
  // Read-only schema probe. Never run migrations or write production data.
  groupEReadiness:async()=>{
    const required=["teams","team_memberships","team_invitations","team_join_requests","team_manager_profiles",
      "team_guest_players","team_competition_roster","team_match_lineups","team_activities","team_activity_responses",
      "team_announcements","team_friendly_challenges","player_profiles","player_dashboard_preferences","player_match_stats",
      "team_extra_subscriptions","role_subscriptions","social_posts"];
    const result=await pool.query<{ready:boolean}>("select bool_and(to_regclass('public.'||name) is not null) as ready from unnest($1::text[]) as t(name)",[required]);
    if(result.rows[0]?.ready!==true)throw Error("Group E schema incomplete");
    await pool.query("select updated_at from team_activities limit 0");
    await pool.query("select whatsapp_group_url,allow_join_requests from team_manager_profiles limit 0");
  },
  groupFReadiness:()=>verifyGroupFRelease(sql=>pool.query(sql)),
  phase65Readiness:async()=>{await verifyPushBindingRelease(pool,env.DATABASE_URL);await verifySessionScopeRelease(pool,env.DATABASE_URL);await verifyAssignmentRelease(pool,env.DATABASE_URL);},
  phase66Readiness:async()=>{
    // Non-existent UUIDs exercise the exact SQL projection, without reading any account data.
    const snapshot=await authRepository.accessSnapshot("00000000-0000-0000-0000-000000000000","00000000-0000-0000-0000-000000000000");
    if(snapshot.status!==null||snapshot.sessionActive||snapshot.roles.length)throw Error("Unexpected authorization sentinel");
  },
  groupGReadiness:async()=>{
    await pool.query("select status,sessions_revoked_at,email_verified_at from public.users limit 0");
    await pool.query("select user_id,role from public.user_roles limit 0");
    await pool.query("select user_id,expires_at,revoked_at from public.sessions limit 0");
    await pool.query("select id,updated_at,updated_by_user_id from public.platform_settings limit 0");
    await pool.query("select id,offline_venue_id,claimed_at,manager_user_id from public.teams limit 0");
  },
  businessReadiness:async()=>{
    await pool.query("select created_at,player_user_id,status,ends_at from public.bookings limit 0");
    await pool.query("select booking_id,state,revision,recorded_at from public.booking_attendance_events limit 0");
    await pool.query("select created_at,created_by_user_id,status,visibility from public.social_posts limit 0");
    await pool.query("select created_at,user_id from public.social_post_likes limit 0");
    await pool.query("select created_at,user_id,hidden_at from public.social_post_comments limit 0");
    await pool.query("select created_at,user_id from public.social_follows limit 0");
    await pool.query("select review_id,hidden_at from public.venue_review_details limit 0");
    await pool.query("select created_at,amount_afn,status,kind from public.paid_entitlement_payments limit 0");
  },
  ledgerReadiness:async()=>{
    await pool.query("select id,amount_afn,status,provider_reference,voided_at from public.subscription_payments limit 0");
    await pool.query("select id,kind,amount_afn,status,provider_reference,voided_at from public.paid_entitlement_payments limit 0");
    await pool.query("select id,actor_user_id,action,target_type,target_id,metadata,created_at from public.audit_logs limit 0");
  },
  subscriptionReadiness:async()=>{
    await pool.query("select venue_id,status,active_until,trial_ends_at from public.venue_subscriptions limit 0");
    await pool.query("select user_id,role,status,active_until from public.role_subscriptions limit 0");
    await pool.query("select id,user_id,team_id,status,active_until from public.team_extra_subscriptions limit 0");
    await pool.query("select provider_reference,period_starts_at,period_ends_at from public.subscription_payments limit 0");
    await pool.query("select provider_reference,period_starts_at,period_ends_at from public.paid_entitlement_payments limit 0");
  },
  trustReadiness:async()=>{
    await pool.query("select reporter_user_id,target_type,target_id,status,updated_at from public.community_reports limit 0");
    await pool.query("select requester_user_id,status,priority,updated_at from public.support_tickets limit 0");
    await pool.query("select ticket_id,visibility,actor_user_id,created_at from public.support_ticket_events limit 0");
    const result=await pool.query<{ready:boolean}>("select exists(select 1 from pg_index i join pg_class c on c.oid=i.indexrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname=\'public\' and c.relname=\'community_reports_one_open_per_user_target_uq\' and i.indisunique and i.indisvalid) as ready");
    if(result.rows[0]?.ready!==true)throw Error("Trust schema incomplete");
  },
  platformOperationsReadiness:async()=>{
    // Read-only checks for the existing admin operations schema and active-case uniqueness.
    await pool.query("select target_type,target_id,state,updated_at,closed_at from public.admin_cases limit 0");
    await pool.query("select team_id from public.team_competition_roster limit 0");
    await pool.query("select match_id,team_id from public.team_match_lineups limit 0");
    await pool.query("select match_id,referee_user_id,status from public.referee_match_reports limit 0");
    await pool.query("select actor_user_id,action,target_type,target_id,metadata from public.audit_logs limit 0");
    const result=await pool.query<{ready:boolean}>("select exists(select 1 from pg_index i join pg_class c on c.oid=i.indexrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname=\'public\' and c.relname=\'admin_cases_one_open_per_target_uq\' and i.indisunique and i.indisvalid) as ready");
    if(result.rows[0]?.ready!==true)throw Error("Platform operations schema incomplete");
  },
  reputationReadiness:async()=>verifyReputationRelease(pool,env.DATABASE_URL),
  readinessCheck: async () => {
    await pool.query("select 1");
    if (env.NODE_ENV === "production") {
      const result = await pool.query<{ schema_ready: boolean }>(
        "select to_regclass('public.users') is not null and to_regclass('public.sessions') is not null and to_regclass('public.venues') is not null and to_regclass('public.bookings') is not null and to_regclass('public.competitions') is not null and to_regclass('public.notifications') is not null and exists(select 1 from information_schema.columns where table_schema='public' and table_name='sessions' and column_name='client_platform') and to_regclass('public.competition_admin_assignments') is not null as schema_ready",
      );
      if (result.rows[0]?.schema_ready !== true) throw new Error("Required application tables are missing.");
    }
  },
});

const server = app.listen(env.API_PORT, "0.0.0.0", () => {
  console.log(JSON.stringify({
    event: "api_started",
    port: env.API_PORT,
    version: deployedVersion,
    environment: env.NODE_ENV,
  }));
});
server.requestTimeout = 30_000;
server.headersTimeout = 15_000;
server.keepAliveTimeout = 5_000;

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(pushTimer);
  clearInterval(mediaLifecycleTimer);
  clearInterval(trustTimer);
  const drained=Promise.all([pushLoop.stop(),mediaLoop.stop(),trustLoop.stop()]);
  console.log(JSON.stringify({ event: "api_shutdown_started", signal }));

  const forceTimer = setTimeout(() => {
    console.error(JSON.stringify({ event: "api_shutdown_forced", signal }));
    server.closeAllConnections();
    process.exit(1);
  }, 10_000);
  forceTimer.unref();

  server.close(async () => {
    await drained;
    await pool.end();
    clearTimeout(forceTimer);
    console.log(JSON.stringify({ event: "api_shutdown_complete", signal }));
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

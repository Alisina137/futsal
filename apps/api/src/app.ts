import {createHttpTelemetry,safeRequestPath} from "./operations/telemetry.js";
import { randomUUID } from "node:crypto";
import { accountProfileUpdateRequestSchema } from "@leaguekick/contracts";
import cors from "cors";
import express, { raw, type NextFunction, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import helmet from "helmet";
import { ZodError } from "zod";
import { AppError } from "./lib/errors.js";
import { requireAuth,requireRole } from "./middleware/auth.js";
import { createAuthRouter, createRoleSubscriptionAdminRouter } from "./modules/auth/auth.routes.js";
import type { AuthService } from "./modules/auth/auth.service.js";
import type { TokenService } from "./modules/auth/token.service.js";
import { createOwnerScheduleRouter, createPlayerBookingRouter, createPublicVenueRouter } from "./modules/booking/booking.routes.js";
import type { BookingService } from "./modules/booking/booking.service.js";
import {createStaffWorkspaceRouter,type StaffAccessService} from "./modules/owner/staff-access.routes.js";
import {createVenueStaffRouter,type VenueStaffService} from "./modules/owner/venue-staff.routes.js";
import { createOwnerRouter } from "./modules/owner/owner.routes.js";
import type { OwnerOnboardingService } from "./modules/owner/owner.service.js";
import { createOwnerMarketingRouter, createPublicMarketingRouter } from "./modules/marketing/marketing.routes.js";
import type { MarketingService } from "./modules/marketing/marketing.service.js";
import { createNotificationRouter } from "./modules/notifications/notification.routes.js";
import type { NotificationService } from "./modules/notifications/notification.service.js";
import { createAuthenticatedTeamRouter, createPublicTeamRouter } from "./modules/team/team.routes.js";
import {createAdminTeamSlotRouter,createTeamSlotRouter} from "./modules/team/team-slots.routes.js";
import type {TeamSlotsService} from "./modules/team/team-slots.js";
import type { TeamService } from "./modules/team/team.service.js";
import { createTeamManagerPhase1Router, type TeamManagerPhase1Service } from "./modules/team/team-manager-phase1.routes.js";
import { createTeamManagerPhase2Router, type TeamManagerPhase2Service } from "./modules/team/team-manager-phase2.routes.js";
import { createTeamManagerPhase3Router, type TeamManagerPhase3Service } from "./modules/team/team-manager-phase3.routes.js";
import { createPlayerDashboardPhase1Router, type PlayerDashboardPhase1Service } from "./modules/team/player-dashboard-phase1.routes.js";
import { createPlayerDashboardPhase2Router, type PlayerDashboardPhase2Service } from "./modules/team/player-dashboard-phase2.routes.js";
import { createPlayerDashboardPhase3Router, type PlayerDashboardPhase3Service } from "./modules/team/player-dashboard-phase3.routes.js";
import { createCompetitionRouter, createOwnerCompetitionRouter,createAssignedCompetitionRouter } from "./modules/competition/competition.routes.js";
import type { CompetitionService } from "./modules/competition/competition.service.js";
import {createRefereeRouter,createOwnerRefereeReportRouter,type RefereeService} from "./modules/referee/referee.routes.js";
import {createRefereePhase2Router,createOwnerRefereePhase2Router,type RefereePhase2Service} from "./modules/referee/referee-phase2.routes.js";
import {createRefereeCareerRouter,type RefereeCareerService} from "./modules/referee/referee-career.routes.js";
import { createAdminRouter, createOwnerCommercialRouter } from "./modules/commercial/commercial.routes.js";
import type { CommercialService } from "./modules/commercial/commercial.service.js";
import {createAdminTrustRouter,createUserTrustRouter} from "./modules/trust/admin-trust.routes.js";
import type {AdminTrustService} from "./modules/trust/admin-trust.service.js";
import { createOwnerTimetableRouter } from "./modules/timetable/timetable.routes.js";
import type { TimetableService } from "./modules/timetable/timetable.service.js";
import { createOwnerManualTeamRouter, createAdminManualTeamRouter } from "./modules/manual-team/manual-team.routes.js";
import type { ManualTeamService } from "./modules/manual-team/manual-team.service.js";

export type AppDependencies = {
  authService: AuthService;
  tokenService: TokenService;
  ownerService?: OwnerOnboardingService;
  venueStaffService?:VenueStaffService;
  staffAccessService?:StaffAccessService;
  bookingService?: BookingService;
  marketingService?: MarketingService;
  notificationService?: NotificationService;
  teamService?: TeamService;
  teamSlots?: TeamSlotsService;
  teamManagerPhase1?: TeamManagerPhase1Service;
  teamManagerPhase2?: TeamManagerPhase2Service;
  teamManagerPhase3?: TeamManagerPhase3Service;
  playerDashboardPhase1?: PlayerDashboardPhase1Service;
  playerDashboardPhase2?: PlayerDashboardPhase2Service;
  playerDashboardPhase3?: PlayerDashboardPhase3Service;
  competitionService?: CompetitionService;
  refereeService?: RefereeService;
  refereePhase2?: RefereePhase2Service;
  refereeCareer?: RefereeCareerService;
  commercialService?: CommercialService;
  adminTrustService?: AdminTrustService;
  timetableService?: TimetableService;
  manualTeamService?: ManualTeamService;
  trustProxyHops?: number;
  corsOrigin?: string;
  appVersion?: string;
  requestLogging?: boolean;
  readinessCheck?: () => Promise<void>;
  groupCReadiness?:()=>Promise<void>;
  groupDReadiness?:()=>Promise<void>;
  groupEReadiness?:()=>Promise<void>;
  groupFReadiness?:()=>Promise<void>;
  platformOperationsReadiness?:()=>Promise<void>;
  trustReadiness?:()=>Promise<void>;
  subscriptionReadiness?:()=>Promise<void>;
  ledgerReadiness?:()=>Promise<void>;
  businessReadiness?:()=>Promise<void>;
  groupGReadiness?:()=>Promise<void>;
  phase65Readiness?:()=>Promise<void>;
  phase66Readiness?:()=>Promise<void>;
  phase69Readiness?:()=>Promise<void>;
  operationalSnapshot?:()=>object;
  reputationReadiness?:()=>Promise<void>;
};

function requestIdOf(response: Response) {
  return String(response.locals.requestId ?? "");
}

function sendError(
  response: Response,
  status: number,
  code: string,
  message: string,
  details?: unknown,
) {
  response.status(status).json({
    error: {
      code,
      message,
      requestId: requestIdOf(response),
      ...(details !== undefined ? { details } : {}),
    },
  });
}

export function createApp(deps: AppDependencies) {
  const app = express();
  const telemetry=createHttpTelemetry();
  const appVersion = deps.appVersion ?? "dev";
  const allowedOrigins = (deps.corsOrigin ?? "*")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const allowAnyOrigin = allowedOrigins.includes("*");

  app.disable("x-powered-by");
  if ((deps.trustProxyHops ?? 0) > 0) {
    app.set("trust proxy", deps.trustProxyHops);
  }
  app.use(helmet());
  app.use((request, response, next) => {
    const requestId = randomUUID();
    response.locals.requestId = requestId;
    response.setHeader("X-Request-Id", requestId);

    const startedAt=Date.now();
    response.on("finish",()=>{
      const durationMs=Math.max(0,Date.now()-startedAt);
      telemetry.observe(response.statusCode,durationMs);
      if(deps.requestLogging)console.info(JSON.stringify({event: "http_request",requestId,method:request.method,path:safeRequestPath(request.path,request.route?.path,request.baseUrl),statusCode:response.statusCode,durationMs}));
    });
    response.on("close",()=>{if(!response.writableFinished)telemetry.abort();});
    next();
  });
  app.use(cors({
    origin(origin, callback) {
      if (!origin || allowAnyOrigin || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new AppError(403, "CORS_ORIGIN_DENIED", "This origin is not allowed."));
    },
    exposedHeaders: ["X-Request-Id"],
  }));
  app.use("/api/v1", (_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Pragma", "no-cache");
    next();
  });
  app.use(express.json({ limit: "100kb" }));

  app.get("/health", (_request, response) => {
    response.setHeader("Cache-Control","no-store");
    response.json({ status: "ok", service: "futsal-api", version: appVersion });
  });
  app.get("/ready", async (_request, response) => {
    response.setHeader("Cache-Control","no-store");
    try {
      await deps.readinessCheck?.();
      response.json({ status: "ready", service: "futsal-api", version: appVersion });
    } catch {
      response.status(503).json({
        status: "not_ready",
        service: "futsal-api",
        version: appVersion,
        requestId: requestIdOf(response),
      });
    }
  });

  // Aggregate Group G gate; one concurrent probe at a time, short success cache.
  let groupGProbe:Promise<void>|null=null,groupGReadyUntil=0;
  async function verifyGroupG(){
    if(Date.now()<groupGReadyUntil)return;
    if(!groupGProbe){
      groupGProbe=(async()=>{
        const checks=[deps.readinessCheck,deps.groupGReadiness,deps.platformOperationsReadiness,deps.trustReadiness,deps.subscriptionReadiness,deps.ledgerReadiness,deps.businessReadiness];
        if(checks.some(check=>!check)||!deps.commercialService||!deps.adminTrustService||!deps.teamSlots||!deps.manualTeamService||!deps.teamService||!deps.competitionService||!deps.bookingService||!deps.notificationService||!deps.refereeService)throw Error("Unavailable");
        for(const check of checks)await check!();
        groupGReadyUntil=Date.now()+10_000;
      })().finally(()=>{groupGProbe=null;});
    }
    await groupGProbe;
  }
  app.get("/release/phase-69",async(_request,response)=>{
    response.setHeader("Cache-Control","no-store");
    try{if(!deps.phase65Readiness||!deps.phase66Readiness||!deps.phase69Readiness)throw Error("Unavailable");await verifyGroupG();await deps.phase65Readiness();await deps.phase66Readiness();await deps.phase69Readiness();response.json({service:"futsal-api",status:"ready",version:appVersion,phase:69});}
    catch{response.status(503).json({service:"futsal-api",status:"not_ready",version:appVersion,phase:69});}
  });
  app.get("/release/phase-66",async(_request,response)=>{
    response.setHeader("Cache-Control","no-store");
    try{if(!deps.phase65Readiness||!deps.phase66Readiness)throw Error("Unavailable");await verifyGroupG();await deps.phase65Readiness();await deps.phase66Readiness();response.json({service:"futsal-api",status:"ready",version:appVersion,phase:66});}
    catch{response.status(503).json({service:"futsal-api",status:"not_ready",version:appVersion,phase:66});}
  });
  app.get("/release/phase-65",async(_request,response)=>{
    response.setHeader("Cache-Control","no-store");
    try{if(!deps.phase65Readiness)throw Error("Unavailable");await verifyGroupG();await deps.phase65Readiness();response.json({service:"futsal-api",status:"ready",version:appVersion,phase:65});}
    catch{response.status(503).json({service:"futsal-api",status:"not_ready",version:appVersion,phase:65});}
  });
  app.get("/release/group-g",async(_request,response)=>{
    response.setHeader("Cache-Control","no-store");
    try{await verifyGroupG();response.json({service:"futsal-api",status:"ready",version:appVersion,phase:63});}
    catch{response.status(503).json({service:"futsal-api",status:"not_ready",version:appVersion,phase:63});}
  });
  app.get("/release/phase-62",async(_request,response)=>{
    response.setHeader("Cache-Control","no-store");
    try{
      if(!deps.readinessCheck||!deps.businessReadiness||!deps.commercialService)throw Error("Unavailable");
      await deps.readinessCheck();await deps.businessReadiness();
      response.json({service:"futsal-api",status:"ready",version:appVersion,phase:62});
    }catch{response.status(503).json({service:"futsal-api",status:"not_ready",version:appVersion,phase:62});}
  });
  app.get("/release/phase-61",async(_request,response)=>{
    response.setHeader("Cache-Control","no-store");
    try{
      if(!deps.readinessCheck||!deps.ledgerReadiness||!deps.commercialService)throw Error("Unavailable");
      await deps.readinessCheck();await deps.ledgerReadiness();
      response.json({service:"futsal-api",status:"ready",version:appVersion,phase:61});
    }catch{response.status(503).json({service:"futsal-api",status:"not_ready",version:appVersion,phase:61});}
  });
  app.get("/release/phase-60",async(_request,response)=>{
    response.setHeader("Cache-Control","no-store");
    try{
      if(!deps.readinessCheck||!deps.subscriptionReadiness||!deps.commercialService||!deps.teamSlots)throw Error("Unavailable");
      await deps.readinessCheck();await deps.subscriptionReadiness();
      response.json({service:"futsal-api",status:"ready",version:appVersion,phase:60});
    }catch{response.status(503).json({service:"futsal-api",status:"not_ready",version:appVersion,phase:60});}
  });
  app.get("/release/phase-59",async(_request,response)=>{
    response.setHeader("Cache-Control","no-store");
    try{
      if(!deps.readinessCheck||!deps.trustReadiness||!deps.adminTrustService)throw Error("Unavailable");
      await deps.readinessCheck();await deps.trustReadiness();
      response.json({service:"futsal-api",status:"ready",version:appVersion,phase:59});
    }catch{response.status(503).json({service:"futsal-api",status:"not_ready",version:appVersion,phase:59});}
  });
  // Phase 58 gate exposes only a bounded status, not admin records or schema names.
  app.get("/release/phase-58",async(_request,response)=>{
    response.setHeader("Cache-Control","no-store");
    try{
      if(!deps.readinessCheck||!deps.platformOperationsReadiness||!deps.commercialService||!deps.adminTrustService)throw Error("Unavailable");
      await deps.readinessCheck();await deps.platformOperationsReadiness();
      response.json({service:"futsal-api",status:"ready",version:appVersion,phase:58});
    }catch{response.status(503).json({service:"futsal-api",status:"not_ready",version:appVersion,phase:58});}
  });
  // Public deployment gate: fixed boolean status only, no data or credentials.
  app.get("/release/group-f",async(_request,response)=>{
    response.setHeader("Cache-Control","no-store");
    try{
      if(!deps.readinessCheck||!deps.groupFReadiness||!deps.competitionService||
        !deps.refereeService||!deps.refereePhase2||!deps.refereeCareer||
        !deps.bookingService||!deps.teamManagerPhase2||!deps.teamManagerPhase3||
        !deps.playerDashboardPhase2||!deps.playerDashboardPhase3||!deps.notificationService)
        throw Error("Unavailable");
      await deps.readinessCheck();await deps.groupFReadiness();
      response.json({service:"futsal-api",status:"ready",version:appVersion,phase:55});
    }catch{response.status(503).json({service:"futsal-api",status:"not_ready",version:appVersion,phase:55});}
  });
  app.get("/release/group-e",async(_request,response)=>{
    response.setHeader("Cache-Control","no-store");
    try{
      if(!deps.readinessCheck||!deps.groupEReadiness||!deps.teamService||!deps.teamSlots||
        !deps.teamManagerPhase1||!deps.teamManagerPhase2||!deps.teamManagerPhase3||
        !deps.playerDashboardPhase1||!deps.playerDashboardPhase2||!deps.playerDashboardPhase3)throw Error("Unavailable");
      await deps.readinessCheck();await deps.groupEReadiness();
      response.json({service:"futsal-api",status:"ready",version:appVersion,phase:45});
    }catch{response.status(503).json({service:"futsal-api",status:"not_ready",version:appVersion,phase:45});}
  });
  app.get("/release/phase-34",async(_request,response)=>{
    response.setHeader("Cache-Control","no-store");
    try{
      if(!deps.readinessCheck||!deps.reputationReadiness||!deps.ownerService||!deps.bookingService||!deps.timetableService||!deps.marketingService||!deps.commercialService||!deps.adminTrustService||!deps.notificationService||!deps.competitionService)throw Error("Unavailable");
      await deps.readinessCheck();await deps.reputationReadiness();
      response.json({service:"futsal-api",status:"ready",version:appVersion,migration:"0047"});
    }catch{response.status(503).json({service:"futsal-api",status:"not_ready",version:appVersion});}
  });
  app.get("/release/phase-31",async(_request,response)=>{
    response.setHeader("Cache-Control","no-store");
    try{if(!deps.reputationReadiness)throw Error("Unavailable");await deps.readinessCheck?.();await deps.reputationReadiness();response.json({service:"futsal-api",status:"ready",version:appVersion,migration:"0047"});}
    catch{response.status(503).json({service:"futsal-api",status:"not_ready",version:appVersion});}
  });
  app.get("/release/group-d",async(_request,response)=>{
    response.setHeader("Cache-Control","no-store");
    try{
      if(!deps.groupDReadiness)throw new Error("Unavailable");
      await deps.readinessCheck?.();await deps.groupDReadiness();
      response.json({service:"futsal-api",status:"ready",version:appVersion,migration:"0046"});
    }catch{response.status(503).json({service:"futsal-api",status:"not_ready",version:appVersion});}
  });
  app.get("/release/group-c",async(_request,response)=>{
    response.setHeader("Cache-Control","no-store");
    try{
      if(!deps.groupCReadiness)throw new Error("Unavailable");
      await deps.readinessCheck?.();await deps.groupCReadiness();
      response.json({service:"futsal-api",status:"ready",version:appVersion,migration:"0045"});
    }catch{
      response.status(503).json({service:"futsal-api",status:"not_ready",version:appVersion});
    }
  });

  // Defense in depth: all current and future admin routers inherit the same guard.
  app.use("/api/v1/admin",requireAuth(deps.tokenService),requireRole("PLATFORM_ADMIN"));
  app.get("/api/v1/admin/operations-health",(_request,response)=>{response.setHeader("Cache-Control","no-store");response.json({version:appVersion,scope:"PROCESS_LOCAL",http:telemetry.snapshot(),workers:deps.operationalSnapshot?.()??null});});
  app.use("/api/v1/auth", createAuthRouter(deps.authService, deps.tokenService,deps.staffAccessService));
  app.use("/api/v1/admin", createRoleSubscriptionAdminRouter(deps.authService, deps.tokenService));
  if(deps.staffAccessService){
    const staff=deps.staffAccessService;
    app.use("/api/v1/staff",createStaffWorkspaceRouter(staff,deps.tokenService));
    app.get("/api/v1/owner/bookings/:id/payments",requireAuth(deps.tokenService),requireRole("VENUE_OWNER"),async(req,res,next)=>{
      try{res.set("Cache-Control","no-store, private").json(await staff.ownerPayments(req.auth!.userId,z.string().uuid().parse(req.params.id)));}catch(e){next(e);}
    });
  }
  if(deps.venueStaffService)app.use("/api/v1/owner/staff",createVenueStaffRouter(deps.venueStaffService,deps.tokenService));
  if (deps.ownerService) app.use("/api/v1/owner", createOwnerRouter(deps.ownerService, deps.tokenService));
  if (deps.bookingService) {
    app.use("/api/v1/venues", createPublicVenueRouter(deps.bookingService));
    app.use("/api/v1/bookings", createPlayerBookingRouter(deps.bookingService, deps.tokenService));
    app.use("/api/v1/owner", createOwnerScheduleRouter(deps.bookingService, deps.tokenService));
  }
  if (deps.marketingService) {
    app.use("/api/v1", createPublicMarketingRouter(deps.marketingService, deps.tokenService));
    app.use("/api/v1/owner", createOwnerMarketingRouter(deps.marketingService, deps.tokenService));
  }
  if (deps.notificationService) {
    app.use("/api/v1/notifications", createNotificationRouter(deps.notificationService, deps.tokenService));
  }
  if (deps.teamService) {
    app.use("/api/v1", createAuthenticatedTeamRouter(deps.teamService, deps.tokenService));
    app.use("/api/v1", createPublicTeamRouter(deps.teamService));
  }
  if(deps.teamSlots){
    app.use("/api/v1",createTeamSlotRouter(deps.teamSlots,deps.tokenService));
    app.use("/api/v1/admin",createAdminTeamSlotRouter(deps.teamSlots,deps.tokenService));
  }
  if (deps.teamManagerPhase1) app.use("/api/v1",createTeamManagerPhase1Router(deps.teamManagerPhase1,deps.tokenService));
  if (deps.teamManagerPhase2) app.use("/api/v1",createTeamManagerPhase2Router(deps.teamManagerPhase2,deps.tokenService));
  if (deps.teamManagerPhase3) app.use("/api/v1",createTeamManagerPhase3Router(deps.teamManagerPhase3,deps.tokenService));
  if (deps.playerDashboardPhase1) app.use("/api/v1",createPlayerDashboardPhase1Router(deps.playerDashboardPhase1,deps.tokenService));
  if (deps.playerDashboardPhase2) app.use("/api/v1",createPlayerDashboardPhase2Router(deps.playerDashboardPhase2,deps.tokenService));
  if (deps.playerDashboardPhase3) app.use("/api/v1",createPlayerDashboardPhase3Router(deps.playerDashboardPhase3,deps.tokenService));
  if (deps.refereeService) {
    app.use("/api/v1",createRefereeRouter(deps.refereeService,deps.tokenService));
    app.use("/api/v1/owner",createOwnerRefereeReportRouter(deps.refereeService,deps.tokenService));
  }
  if(deps.refereePhase2){
    app.use("/api/v1",createRefereePhase2Router(deps.refereePhase2,deps.tokenService));
    app.use("/api/v1/owner",createOwnerRefereePhase2Router(deps.refereePhase2,deps.tokenService));
  }
  if(deps.refereeCareer)app.use("/api/v1",createRefereeCareerRouter(deps.refereeCareer,deps.tokenService));
  if (deps.competitionService) {
    app.use("/api/v1", createCompetitionRouter(deps.competitionService, deps.tokenService));
    app.use("/api/v1/owner", createOwnerCompetitionRouter(deps.competitionService, deps.tokenService));
    app.use("/api/v1/competition-admin",createAssignedCompetitionRouter(deps.competitionService,deps.tokenService));
  }

  if (deps.commercialService) {
    app.use("/api/v1/owner", createOwnerCommercialRouter(deps.commercialService, deps.tokenService));
    app.use("/api/v1/admin", createAdminRouter(deps.commercialService, deps.tokenService));
  }

  if(deps.adminTrustService){
    app.use("/api/v1/trust",createUserTrustRouter(deps.adminTrustService,deps.tokenService,deps.authService));
    app.use("/api/v1/admin",createAdminTrustRouter(deps.adminTrustService,deps.tokenService));
  }
  if (deps.manualTeamService) {
    app.use("/api/v1/owner", createOwnerManualTeamRouter(deps.manualTeamService, deps.tokenService));
    app.use("/api/v1/admin", createAdminManualTeamRouter(deps.manualTeamService, deps.tokenService));
  }

  if (deps.timetableService) {
    app.use("/api/v1/owner", createOwnerTimetableRouter(deps.timetableService, deps.tokenService));
  }

  app.get("/api/v1/users/me", requireAuth(deps.tokenService), async (request, response, next) => {
    try {
      response.json({ user: await deps.authService.me(request.auth!.userId,request.auth!.clientPlatform) });
    } catch (error) { next(error); }
  });

  app.get("/api/v1/users/avatars/:userId/:publicToken", async(request,response,next)=>{
    try{
      const userId=z.string().uuid().parse(request.params.userId);
      const publicToken=z.string().regex(/^[A-Za-z0-9_-]{32,64}$/).parse(request.params.publicToken);
      const image=await deps.authService.publicProfileImage(userId,publicToken);
      response.setHeader("Content-Type",image.mimeType);
      response.setHeader("Content-Length",String(image.byteSize));
      response.setHeader("Cache-Control","public,max-age=31536000,immutable");
      response.setHeader("Cross-Origin-Resource-Policy","cross-origin");
      response.send(Buffer.from(image.dataBase64,"base64"));
    }catch(error){next(error);}
  });

  app.post("/api/v1/users/me/avatar",
    requireAuth(deps.tokenService),
    rateLimit({windowMs:60_000,limit:8,standardHeaders:"draft-8",legacyHeaders:false}),
    raw({type:"image/*",limit:"6mb"}),
    async(request,response,next)=>{
      try{
        const mimeType=String(request.headers["content-type"]??"").split(";")[0]!.trim().toLowerCase();
        if(!Buffer.isBuffer(request.body))throw new AppError(400,"MEDIA_BODY_REQUIRED","Choose an image to upload.");
        const updated=await deps.authService.uploadProfileImage(request.auth!.userId,mimeType,request.body,request.auth!.clientPlatform);
        response.status(201).json(updated);
      }catch(error){next(error);}
    },
  );

  app.patch("/api/v1/users/me", requireAuth(deps.tokenService), async (request, response, next) => {
    try {
      const input = accountProfileUpdateRequestSchema.parse(request.body);
      response.json({ user: await deps.authService.updateProfile(request.auth!.userId, input,request.auth!.clientPlatform) });
    } catch (error) { next(error); }
  });

  app.use((_request: Request, response: Response) => {
    sendError(response, 404, "NOT_FOUND", "Route not found.");
  });

  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    if ((error as { type?: string } | null)?.type === "entity.parse.failed") {
      sendError(response,400,"INVALID_JSON","The request body must contain valid JSON.");
      return;
    }
    if ((error as { type?: string } | null)?.type === "entity.too.large") {
      sendError(response, 413, "MEDIA_TOO_LARGE", "Images must be 6 MB or smaller.");
      return;
    }
    if (error instanceof ZodError) {
      sendError(response, 400, "VALIDATION_ERROR", "The request is invalid.", error.issues);
      return;
    }
    if (error instanceof AppError) {
      sendError(response, error.statusCode, error.code, error.message, error.details);
      return;
    }

    console.error(JSON.stringify({
      event: "unhandled_api_error",
      requestId: requestIdOf(response),
      errorType: error instanceof Error ? "Error" : "Unknown",
    }));
    sendError(response, 500, "INTERNAL_ERROR", "The server could not complete the request.");
  });

  return app;
}

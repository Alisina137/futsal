import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import {
  competitionCreateRequestSchema,
  competitionDiscoveryQuerySchema,
  competitionFeeUpdateRequestSchema,
  competitionInviteTeamRequestSchema,
  competitionMediaPostCreateRequestSchema,
  competitionMediaPostStatusRequestSchema,
  competitionMatchResultRequestSchema,
  competitionMatchScheduleRequestSchema,
  competitionRegistrationDecisionRequestSchema,
  competitionRegistrationResponseRequestSchema,
  competitionSeedUpdateRequestSchema,
  competitionStateRequestSchema,
  venueMatchQuerySchema,
  competitionTeamRegisterRequestSchema,
  competitionUpdateRequestSchema,
  competitionRewardsUpdateRequestSchema,
} from "@leaguekick/contracts";
import { requireAuth,requireRole } from "../../middleware/auth.js";
import {errors} from "../../lib/errors.js";
import type { TokenService } from "../auth/token.service.js";
import type { CompetitionService } from "./competition.service.js";

const idSchema = z.string().uuid();
const publicMediaQuerySchema=z.object({
  page:z.coerce.number().int().min(1).max(100000).default(1),
  limit:z.coerce.number().int().min(1).max(24).default(12),
  kind:z.enum(["all","photos"]).default("all"),
  sort:z.enum(["newest","oldest"]).default("newest"),
}).strict();

export function createCompetitionRouter(service: CompetitionService, tokens: TokenService) {
  const router = Router();
  router.use((request,response,next)=>{if(request.path.startsWith("/competitions"))response.set("Cache-Control","no-store");next();});
  const auth = requireAuth(tokens);
  const writeLimiter = rateLimit({
    windowMs: 60_000,
    limit: 40,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  });

  // Public discovery; private scopes must go through the authenticated endpoint.
  router.get("/competitions/discover",async(request,response,next)=>{
    try{
      const filters=competitionDiscoveryQuerySchema.parse(request.query);
      if(["mine","following","ongoingFollowedVenues"].includes(filters.scope))
        throw errors.unauthorized();
      response.json(await service.discoverPublic(filters));
    }catch(error){next(error);}
  });
  router.get("/competitions/discover/private",auth,async(request,response,next)=>{
    try{
      const filters=competitionDiscoveryQuerySchema.parse(request.query);
      response.json(await service.discoverPublic(filters,request.auth!.userId));
    }catch(error){next(error);}
  });

  router.get("/venues/:venueId/competition-matches",async(request,response,next)=>{
    try{
      const venueId=idSchema.parse(request.params.venueId);
      const query=venueMatchQuerySchema.parse(request.query);
      response.json(await service.venueMatches(venueId,query));
    }catch(error){next(error);}
  });

  router.get("/competitions", async (_request, response, next) => {
    try { response.json(await service.listPublic()); }
    catch (error) { next(error); }
  });

  router.get("/competitions/participation",auth,async(request,response,next)=>{
    try{response.json(await service.myParticipations(request.auth!.userId));}
    catch(error){next(error);}
  });
  router.get("/competitions/:competitionId/participation",auth,async(request,response,next)=>{
    try{
      const id=idSchema.parse(request.params.competitionId);
      response.json(await service.myParticipations(request.auth!.userId,id));
    }catch(error){next(error);}
  });

  router.get("/competitions/mine",auth,async(request,response,next)=>{
    try {response.json(await service.listMyPublic(request.auth!.userId));}
    catch(error){next(error);}
  });

  router.post("/competitions/:competitionId/register", auth, writeLimiter, async (request, response, next) => {
    try {
      const competitionId = idSchema.parse(request.params.competitionId);
      const input = competitionTeamRegisterRequestSchema.parse(request.body);
      response.status(201).json({ registration: await service.apply(request.auth!.userId, competitionId, input) });
    } catch (error) { next(error); }
  });

  router.post("/competitions/:competitionId/invitations/:teamId/respond", auth, writeLimiter, async (request, response, next) => {
    try {
      const competitionId = idSchema.parse(request.params.competitionId);
      const teamId = idSchema.parse(request.params.teamId);
      const input = competitionRegistrationResponseRequestSchema.parse(request.body);
      response.json({ registration: await service.respondInvitation(request.auth!.userId, competitionId, teamId, input) });
    } catch (error) { next(error); }
  });

  router.post("/competitions/:competitionId/teams/:teamId/withdraw", auth, writeLimiter, async (request, response, next) => {
    try {
      const competitionId = idSchema.parse(request.params.competitionId);
      const teamId = idSchema.parse(request.params.teamId);
      response.json({ registration: await service.withdraw(request.auth!.userId, competitionId, teamId) });
    } catch (error) { next(error); }
  });

  router.get("/competitions/:competitionId/media", async (request, response, next) => {
    try {
      const competitionId = idSchema.parse(request.params.competitionId);
      const options=Object.keys(request.query).length?
        publicMediaQuerySchema.parse(request.query):undefined;
      response.json(options?await service.listPublicMediaPage(competitionId,options):
        await service.listPublicMedia(competitionId));
    } catch (error) { next(error); }
  });

  router.get("/competitions/:competitionId/matches/:matchId",async(request,response,next)=>{
    try{
      const competitionId=idSchema.parse(request.params.competitionId);
      const matchId=idSchema.parse(request.params.matchId);
      response.json(await service.getPublicMatch(competitionId,matchId));
    }catch(error){next(error);}
  });

  router.get("/competitions/:competitionId", async (request, response, next) => {
    try {
      const competitionId = idSchema.parse(request.params.competitionId);
      response.json({ competition: await service.getPublic(competitionId) });
    } catch (error) { next(error); }
  });

  return router;
}

export function createOwnerCompetitionRouter(service: CompetitionService, tokens: TokenService) {
  const router = Router();
  const auth = requireAuth(tokens);
  const writeLimiter = rateLimit({
    windowMs: 60_000,
    limit: 50,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  });

  router.get("/competitions/:competitionId/admins",auth,requireRole("VENUE_OWNER"),async(req,res,next)=>{
    try{res.set("Cache-Control","no-store");res.json(await service.listAdmins(req.auth!.userId,idSchema.parse(req.params.competitionId)));}catch(e){next(e);}
  });
  router.post("/competitions/:competitionId/admins",auth,requireRole("VENUE_OWNER"),writeLimiter,async(req,res,next)=>{
    try{const {username}=z.object({username:z.string().trim().min(3).max(30)}).strict().parse(req.body);res.set("Cache-Control","no-store");res.json(await service.assignAdmin(req.auth!.userId,idSchema.parse(req.params.competitionId),username));}catch(e){next(e);}
  });
  router.delete("/competitions/:competitionId/admins/:userId",auth,requireRole("VENUE_OWNER"),writeLimiter,async(req,res,next)=>{
    try{res.set("Cache-Control","no-store");res.json(await service.revokeAdmin(req.auth!.userId,idSchema.parse(req.params.competitionId),idSchema.parse(req.params.userId)));}catch(e){next(e);}
  });
  router.get("/competitions", auth, async (request, response, next) => {
    try { response.json(await service.listOwner(request.auth!.userId)); }
    catch (error) { next(error); }
  });

  router.post("/competitions", auth, writeLimiter, async (request, response, next) => {
    try {
      const input = competitionCreateRequestSchema.parse(request.body);
      response.status(201).json({ competition: await service.create(request.auth!.userId, input) });
    } catch (error) { next(error); }
  });

  router.post("/competitions/:competitionId/duplicate", auth, writeLimiter, async (request, response, next) => {
    try {
      const competitionId = idSchema.parse(request.params.competitionId);
      response.status(201).json({ competition: await service.duplicate(request.auth!.userId, competitionId) });
    } catch (error) { next(error); }
  });

  router.get("/competitions/:competitionId", auth, async (request, response, next) => {
    try {
      const competitionId = idSchema.parse(request.params.competitionId);
      response.json({ competition: await service.getOwner(request.auth!.userId, competitionId) });
    } catch (error) { next(error); }
  });

  router.patch("/competitions/:competitionId", auth, writeLimiter, async (request, response, next) => {
    try {
      const competitionId = idSchema.parse(request.params.competitionId);
      const input = competitionUpdateRequestSchema.parse(request.body);
      response.json({ competition: await service.update(request.auth!.userId, competitionId, input) });
    } catch (error) { next(error); }
  });

  router.put("/competitions/:competitionId/rewards",auth,writeLimiter,async(request,response,next)=>{
    try{
      const competitionId=idSchema.parse(request.params.competitionId);
      const {rewards}=competitionRewardsUpdateRequestSchema.parse(request.body);
      response.json({competition:await service.replaceRewards(request.auth!.userId,competitionId,rewards)});
    }catch(error){next(error);}
  });

  router.delete("/competitions/:competitionId", auth, writeLimiter, async (request, response, next) => {
    try {
      const competitionId = idSchema.parse(request.params.competitionId);
      response.json(await service.remove(request.auth!.userId, competitionId));
    } catch (error) { next(error); }
  });

  router.get("/competitions/:competitionId/media", auth, async (request, response, next) => {
    try {
      const competitionId = idSchema.parse(request.params.competitionId);
      response.json(await service.listOwnerMedia(request.auth!.userId, competitionId));
    } catch (error) { next(error); }
  });

  router.post("/competitions/:competitionId/media", auth, writeLimiter, async (request, response, next) => {
    try {
      const competitionId = idSchema.parse(request.params.competitionId);
      const input = competitionMediaPostCreateRequestSchema.parse(request.body);
      response.status(201).json({ post: await service.createMediaPost(request.auth!.userId, competitionId, input) });
    } catch (error) { next(error); }
  });

  router.patch("/competitions/:competitionId/media/:postId", auth, writeLimiter, async (request, response, next) => {
    try {
      const competitionId = idSchema.parse(request.params.competitionId);
      const postId = idSchema.parse(request.params.postId);
      const input = competitionMediaPostStatusRequestSchema.parse(request.body);
      response.json({ post: await service.setMediaStatus(request.auth!.userId, competitionId, postId, input) });
    } catch (error) { next(error); }
  });

  router.post("/competitions/:competitionId/state", auth, writeLimiter, async (request, response, next) => {
    try {
      const competitionId = idSchema.parse(request.params.competitionId);
      const input = competitionStateRequestSchema.parse(request.body);
      response.json({ competition: await service.changeState(request.auth!.userId, competitionId, input) });
    } catch (error) { next(error); }
  });

  router.put("/competitions/:competitionId/matches/:matchId/schedule", auth, writeLimiter, async (request, response, next) => {
    try {
      const competitionId = idSchema.parse(request.params.competitionId);
      const matchId = idSchema.parse(request.params.matchId);
      const input = competitionMatchScheduleRequestSchema.parse(request.body);
      response.json({ competition: await service.scheduleMatch(request.auth!.userId, competitionId, matchId, input) });
    } catch (error) { next(error); }
  });

  router.put("/competitions/:competitionId/matches/:matchId/result", auth, writeLimiter, async (request, response, next) => {
    try {
      const competitionId = idSchema.parse(request.params.competitionId);
      const matchId = idSchema.parse(request.params.matchId);
      const input = competitionMatchResultRequestSchema.parse(request.body);
      response.json(await service.enterResult(request.auth!.userId, competitionId, matchId, input));
    } catch (error) { next(error); }
  });

  router.post("/competitions/:competitionId/invitations", auth, writeLimiter, async (request, response, next) => {
    try {
      const competitionId = idSchema.parse(request.params.competitionId);
      const input = competitionInviteTeamRequestSchema.parse(request.body);
      response.status(201).json({ registration: await service.inviteTeam(request.auth!.userId, competitionId, input) });
    } catch (error) { next(error); }
  });

  router.patch("/competitions/:competitionId/registrations/:teamId", auth, writeLimiter, async (request, response, next) => {
    try {
      const competitionId = idSchema.parse(request.params.competitionId);
      const teamId = idSchema.parse(request.params.teamId);
      const input = competitionRegistrationDecisionRequestSchema.parse(request.body);
      response.json({ registration: await service.decideRegistration(request.auth!.userId, competitionId, teamId, input) });
    } catch (error) { next(error); }
  });

  router.delete("/competitions/:competitionId/registrations/:teamId", auth, writeLimiter, async (request, response, next) => {
    try {
      const competitionId = idSchema.parse(request.params.competitionId);
      const teamId = idSchema.parse(request.params.teamId);
      response.json(await service.removeTeam(request.auth!.userId, competitionId, teamId));
    } catch (error) { next(error); }
  });

  router.patch("/competitions/:competitionId/registrations/:teamId/seed", auth, writeLimiter, async (request, response, next) => {
    try {
      const competitionId = idSchema.parse(request.params.competitionId);
      const teamId = idSchema.parse(request.params.teamId);
      const input = competitionSeedUpdateRequestSchema.parse(request.body);
      response.json({ registration: await service.updateSeed(request.auth!.userId, competitionId, teamId, input) });
    } catch (error) { next(error); }
  });

  router.patch("/competitions/:competitionId/registrations/:teamId/fee", auth, writeLimiter, async (request, response, next) => {
    try {
      const competitionId = idSchema.parse(request.params.competitionId);
      const teamId = idSchema.parse(request.params.teamId);
      const input = competitionFeeUpdateRequestSchema.parse(request.body);
      response.json({ registration: await service.updateFee(request.auth!.userId, competitionId, teamId, input) });
    } catch (error) { next(error); }
  });

  return router;
}

/** Dedicated allowlist: never forward owner-only venue or destructive operations. */
export function createAssignedCompetitionRouter(service:CompetitionService,tokens:TokenService){
 const router=Router();
 router.use(requireAuth(tokens),requireRole("COMPETITION_ADMIN"),(_req,res,next)=>{res.set("Cache-Control","no-store");next();});
 const limit=rateLimit({windowMs:60_000,limit:50,standardHeaders:"draft-8",legacyHeaders:false});
 router.get("/competitions",async(req,res,next)=>{try{res.json(await service.assignedList(req.auth!.userId));}catch(e){next(e);}});
 router.get("/competitions/:id",async(req,res,next)=>{try{res.json(await service.assignedDetail(req.auth!.userId,idSchema.parse(req.params.id)));}catch(e){next(e);}});
 router.post("/competitions/:id/state",limit,async(req,res,next)=>{try{res.json(await service.assignedState(req.auth!.userId,idSchema.parse(req.params.id),competitionStateRequestSchema.parse(req.body)));}catch(e){next(e);}});
 router.patch("/competitions/:id/registrations/:teamId",limit,async(req,res,next)=>{try{res.json(await service.assignedRegistration(req.auth!.userId,idSchema.parse(req.params.id),idSchema.parse(req.params.teamId),competitionRegistrationDecisionRequestSchema.parse(req.body)));}catch(e){next(e);}});
 router.put("/competitions/:id/matches/:matchId/schedule",limit,async(req,res,next)=>{try{res.json(await service.assignedSchedule(req.auth!.userId,idSchema.parse(req.params.id),idSchema.parse(req.params.matchId),competitionMatchScheduleRequestSchema.parse(req.body)));}catch(e){next(e);}});
 router.put("/competitions/:id/matches/:matchId/result",limit,async(req,res,next)=>{try{res.json(await service.assignedResult(req.auth!.userId,idSchema.parse(req.params.id),idSchema.parse(req.params.matchId),competitionMatchResultRequestSchema.parse(req.body)));}catch(e){next(e);}});
 return router;
}

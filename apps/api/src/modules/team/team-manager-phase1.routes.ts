import { Router, type Request, type Response, type NextFunction } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { Database } from "@leaguekick/database";
import { and, asc, eq, gte, inArray, or, sql } from "drizzle-orm";
import { competitionMatches, competitionTeams, competitions, roleSubscriptions,
  teamGuestPlayers, teamManagerProfiles, teamMemberships, teams, venues, socialUserPostImages, users } from "@leaguekick/database";
import { errors } from "../../lib/errors.js";
import {teamLicenseActive,requireTeamLicense} from "./team-slots.js";
import { requireAuth } from "../../middleware/auth.js";
import type { TokenService } from "../auth/token.service.js";

const id=z.string().uuid();
const optionalText=(max:number)=>z.string().trim().max(max).nullable();
// WhatsApp groups are created within WhatsApp. Only their invitation URL is stored here.
export const whatsappGroupUrlSchema=z.string().trim().max(400).nullable().optional().transform((value,context)=>{
  if(!value)return null;
  let parsed:URL;
  try{parsed=new URL(value);}catch{
    context.addIssue({code:z.ZodIssueCode.custom,message:"Enter a valid WhatsApp group invite link."});
    return z.NEVER;
  }
  if(parsed.protocol!=="https:"||parsed.hostname!=="chat.whatsapp.com"||
    parsed.port!==""||parsed.username!==""||parsed.password!==""||parsed.hash!==""||
    !/^\/[A-Za-z0-9]{16,64}\/?$/.test(parsed.pathname)){
    context.addIssue({code:z.ZodIssueCode.custom,message:"Only chat.whatsapp.com group invite links are allowed."});
    return z.NEVER;
  }
  // WhatsApp may add tracking query parameters; do not store or forward them.
  return "https://chat.whatsapp.com/"+parsed.pathname.split("/")[1];
});
const profileInput=z.object({
  province:optionalText(80),
  district:optionalText(80),
  description:optionalText(600),
  foundedOn:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value=>{
    const d=new Date(value+"T00:00:00Z");return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===value;
  }).nullable(),
  primaryColor:z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable(),
  coverImageUrl:z.string().regex(/^\/api\/v1\/social\/post-images\/[0-9a-f-]{36}\/[A-Za-z0-9_-]{32,64}$/).nullable().optional(),
  secondaryColor:z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable(),
  contactPhone:optionalText(24),
  homeVenueId:id.nullable(),
  allowJoinRequests:z.boolean(),
  whatsappGroupUrl:whatsappGroupUrlSchema,
});
// Team logos use only images uploaded by this manager. Arbitrary remote URLs
// remain supported by the separate, existing team profile update endpoint.
export const teamLogoInput=z.object({imageUrl:z.string()
  .regex(/^\/api\/v1\/social\/post-images\/[0-9a-f-]{36}\/[A-Za-z0-9_-]{32,64}$/).nullable()});
const guestInput=z.object({
  name:z.string().trim().min(2).max(100),
  position:z.enum(["UNSPECIFIED","GOALKEEPER","FIXO","ALA","PIVO","UNIVERSAL"]),
  shirtNumber:z.number().int().min(1).max(99).nullable(),
});

type OverviewMatch={
  id:string;competitionId:string;homeTeamId:string|null;awayTeamId:string|null;
  homeScore:number|null;awayScore:number|null;startsAt:Date|null;status:string;
};

/** No friendlies or incomplete games contaminate the manager's official W-D-L.
 * Postponed and live fixtures must not be counted as scheduled upcoming matches. */
export function summarizeOfficialTeamMatches(rows:readonly OverviewMatch[],teamId:string,now:Date){
  const finalized=rows.filter(m=>["COMPLETED","CORRECTED"].includes(m.status)&&
    m.homeScore!==null&&m.awayScore!==null);
  const wins=finalized.filter(m=>m.homeTeamId===teamId?
    m.homeScore!>m.awayScore!:m.awayScore!>m.homeScore!).length;
  const draws=finalized.filter(m=>m.homeScore===m.awayScore).length;
  const losses=finalized.length-wins-draws;
  const future=rows.filter(m=>m.status==="SCHEDULED"&&m.startsAt!==null&&m.startsAt>now)
    .sort((a,b)=>a.startsAt!.getTime()-b.startsAt!.getTime());
  return {played:finalized.length,wins,draws,losses,upcoming:future.length,
    winRate:finalized.length?Math.round(wins*100/finalized.length):0,next:future[0]??null};
}

export class TeamManagerPhase1Service {
  constructor(private readonly db:Database,private readonly now:()=>Date=()=>new Date()){}
  private async team(userId:string,teamId:string,write=false,db:Pick<Database,"select">=this.db){
    const [team]=await db.select({id:teams.id,managerUserId:teams.managerUserId,
      offlineVenueId:teams.offlineVenueId,claimedAt:teams.claimedAt,status:teams.status})
      .from(teams).where(eq(teams.id,teamId)).limit(1);
    if(!team||team.managerUserId!==userId||team.status!=="ACTIVE"||(team.offlineVenueId&&!team.claimedAt)){
      throw errors.forbidden("TEAM_MANAGER_REQUIRED","You do not manage this active team.");
    }
    const [account]=await db.select({status:users.status}).from(users).where(eq(users.id,userId)).limit(1);
    if(account?.status!=="ACTIVE")throw errors.forbidden("TEAM_MANAGER_REQUIRED","An active manager account is required.");
    const canWrite=await teamLicenseActive(db,userId,teamId,this.now());
    if(write&&!canWrite)throw errors.forbidden("TEAM_SUBSCRIPTION_REQUIRED","Renew this team's subscription to manage it.");
    return {canWrite};
  }
  private async guestShirtAvailable(teamId:string,shirtNumber:number|null,excludeId?:string,db:Pick<Database,"select">=this.db){
    if(shirtNumber===null)return;
    const [real]=await db.select({userId:teamMemberships.userId}).from(teamMemberships)
      .where(and(eq(teamMemberships.teamId,teamId),eq(teamMemberships.status,"ACTIVE"),eq(teamMemberships.shirtNumber,shirtNumber))).limit(1);
    const guests=await db.select({id:teamGuestPlayers.id}).from(teamGuestPlayers)
      .where(and(eq(teamGuestPlayers.teamId,teamId),eq(teamGuestPlayers.shirtNumber,shirtNumber)));
    if(real||guests.some(guest=>guest.id!==excludeId))
      throw errors.conflict("TEAM_SHIRT_IN_USE","This jersey number is already in use.");
  }
  private async details(teamId:string,db:Pick<Database,"select">=this.db){
    const [record]=await db.select().from(teamManagerProfiles).where(eq(teamManagerProfiles.teamId,teamId)).limit(1);
    return {
      province:record?.province??null,district:record?.district??null,
      description:record?.description??null,foundedOn:record?.foundedOn??null,
      primaryColor:record?.primaryColor??null,secondaryColor:record?.secondaryColor??null,
      coverImageUrl:record?.coverImageUrl??null,
      contactPhone:record?.contactPhone??null,homeVenueId:record?.homeVenueId??null,
      allowJoinRequests:record?.allowJoinRequests??true,
      whatsappGroupUrl:record?.whatsappGroupUrl??null,
    };
  }
  async publicDetails(teamId:string){
    return this.db.transaction(async tx=>{
    const [team]=await tx.select({id:teams.id,status:teams.status,privacy:teams.privacy,
      offlineVenueId:teams.offlineVenueId,claimedAt:teams.claimedAt})
      .from(teams).where(eq(teams.id,teamId)).limit(1);
    if(!team||team.status!=="ACTIVE"||team.privacy!=="PUBLIC"||(team.offlineVenueId&&!team.claimedAt))
      throw errors.badRequest("TEAM_NOT_FOUND","This team profile is not public.");
    const details=await this.details(teamId,tx);
    // Never expose WhatsApp group invite links through public team profiles.
    const {allowJoinRequests:_,whatsappGroupUrl:_invite,...publicFields}=details;
    return {profile:publicFields};
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }
  async overview(userId:string,teamId:string){
    return this.db.transaction(async tx=>{
    const access=await this.team(userId,teamId,false,tx);
    const [profile,guests,registrations,matches]=await Promise.all([
      this.details(teamId,tx),
      tx.select().from(teamGuestPlayers).where(eq(teamGuestPlayers.teamId,teamId)).orderBy(asc(teamGuestPlayers.name)),
      tx.select({competitionId:competitionTeams.competitionId}).from(competitionTeams)
        .where(and(eq(competitionTeams.teamId,teamId),eq(competitionTeams.status,"ACCEPTED"))),
      tx.select({id:competitionMatches.id,competitionId:competitionMatches.competitionId,
        homeTeamId:competitionMatches.homeTeamId,awayTeamId:competitionMatches.awayTeamId,
        homeScore:competitionMatches.homeScore,awayScore:competitionMatches.awayScore,
        startsAt:competitionMatches.startsAt,status:competitionMatches.status})
        .from(competitionMatches).where(or(eq(competitionMatches.homeTeamId,teamId),eq(competitionMatches.awayTeamId,teamId))),
    ]);
    const record=summarizeOfficialTeamMatches(matches,teamId,this.now());
    const {next}=record;
    let nextMatch:null|{id:string;competitionId:string;competitionName:string;
      opponentName:string;opponentLogoUrl:string|null;venueName:string;startsAt:string}=null;
    if(next){
      const opponentId=next.homeTeamId===teamId?next.awayTeamId:next.homeTeamId;
      const [[c],[opponent]]=await Promise.all([
        tx.select({name:competitions.name,venueId:competitions.venueId})
          .from(competitions).where(eq(competitions.id,next.competitionId)).limit(1),
        opponentId?tx.select({name:teams.name,logoUrl:teams.logoUrl})
          .from(teams).where(eq(teams.id,opponentId)).limit(1):Promise.resolve([]),
      ]);
      const [venue]=c?await tx.select({name:venues.name}).from(venues)
        .where(eq(venues.id,c.venueId)).limit(1):[];
      nextMatch={id:next.id,competitionId:next.competitionId,
        competitionName:c?.name??"",opponentName:opponent?.name??"",
        opponentLogoUrl:opponent?.logoUrl??null,venueName:venue?.name??"",
        startsAt:next.startsAt!.toISOString()};
    }
    return {canWrite:access.canWrite,profile,guests:guests.map(g=>({...g,createdAt:g.createdAt.toISOString()})),
      stats:{competitions:registrations.length,played:record.played,wins:record.wins,
        draws:record.draws,losses:record.losses,upcoming:record.upcoming,winRate:record.winRate},nextMatch};
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }
  async updateProfile(userId:string,teamId:string,input:z.infer<typeof profileInput>){
    await this.team(userId,teamId,true);
    return this.db.transaction(async tx=>{
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}))`);
    await this.team(userId,teamId,true,tx);
    // Only the manager's own uploaded media token can be published as this
    // team's cover. Reject arbitrary remote URLs, unsafe hosts and other users'
    // media even when a caller bypasses the mobile image picker.
    const previous=await this.details(teamId,tx);
    if(input.coverImageUrl&&input.coverImageUrl!==previous.coverImageUrl){
      const match=/^\/api\/v1\/social\/post-images\/([0-9a-f-]{36})\/([A-Za-z0-9_-]{32,64})$/.exec(input.coverImageUrl);
      if(!match)throw errors.badRequest("TEAM_COVER_INVALID","Choose an image uploaded through the app.");
      const [asset]=await tx.select({id:socialUserPostImages.id}).from(socialUserPostImages)
        .where(and(eq(socialUserPostImages.id,match[1]!),eq(socialUserPostImages.publicToken,match[2]!),
          eq(socialUserPostImages.ownerUserId,userId))).limit(1);
      if(!asset)throw errors.forbidden("TEAM_COVER_NOT_OWNED","This photo belongs to another account.");
    }
    const data={...input,updatedAt:this.now()};
    await tx.insert(teamManagerProfiles).values({teamId,...data})
      .onConflictDoUpdate({target:teamManagerProfiles.teamId,set:data});
    return {profile:await this.details(teamId,tx)};
    });
  }

  async updateLogo(userId:string,teamId:string,input:z.infer<typeof teamLogoInput>){
    await this.team(userId,teamId,true);
    return this.db.transaction(async tx=>{
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}))`);
    await this.team(userId,teamId,true,tx);
    if(input.imageUrl){
      const [,imageId,publicToken]=/^\/api\/v1\/social\/post-images\/([0-9a-f-]{36})\/([A-Za-z0-9_-]{32,64})$/
        .exec(input.imageUrl)??[];
      if(!imageId||!publicToken)throw errors.badRequest("TEAM_LOGO_INVALID","Choose an image uploaded through the app.");
      const [asset]=await tx.select({id:socialUserPostImages.id}).from(socialUserPostImages)
        .where(and(eq(socialUserPostImages.id,imageId),eq(socialUserPostImages.publicToken,publicToken),
          eq(socialUserPostImages.ownerUserId,userId))).limit(1);
      if(!asset)throw errors.forbidden("TEAM_LOGO_NOT_OWNED","This photo belongs to another account.");
    }
    await tx.update(teams).set({logoUrl:input.imageUrl,updatedAt:this.now()})
      .where(eq(teams.id,teamId));
    return {logoUrl:input.imageUrl};
    });
  }
  async addGuest(userId:string,teamId:string,input:z.infer<typeof guestInput>){
    await this.team(userId,teamId,true);
    return this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}))`);
      const [current]=await tx.select().from(teams).where(eq(teams.id,teamId)).limit(1);
      if(!current||current.managerUserId!==userId||current.status!=="ACTIVE"||(current.offlineVenueId&&!current.claimedAt))
        throw errors.forbidden("TEAM_MANAGER_REQUIRED","You do not manage this active team.");
    await this.team(userId,teamId,true,tx);
    await this.guestShirtAvailable(teamId,input.shirtNumber,undefined,tx);
    const [guest]=await tx.insert(teamGuestPlayers).values({teamId,...input}).returning();
    return {guest:{...guest!,createdAt:guest!.createdAt.toISOString()}};
    });
  }

  async updateGuest(userId:string,teamId:string,guestId:string,input:z.infer<typeof guestInput>){
    await this.team(userId,teamId,true);
    return this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}))`);
      const [current]=await tx.select().from(teams).where(eq(teams.id,teamId)).limit(1);
      if(!current||current.managerUserId!==userId||current.status!=="ACTIVE"||(current.offlineVenueId&&!current.claimedAt))
        throw errors.forbidden("TEAM_MANAGER_REQUIRED","You do not manage this active team.");
    await this.team(userId,teamId,true,tx);
    await this.guestShirtAvailable(teamId,input.shirtNumber,guestId,tx);
    const [guest]=await tx.update(teamGuestPlayers).set(input)
      .where(and(eq(teamGuestPlayers.id,guestId),eq(teamGuestPlayers.teamId,teamId))).returning();
    if(!guest)throw errors.badRequest("GUEST_NOT_FOUND","Guest player not found.");
    return {guest:{...guest,createdAt:guest.createdAt.toISOString()}};
    });
  }

  async removeGuest(userId:string,teamId:string,guestId:string){
    await this.team(userId,teamId,true);
    return this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}))`);
      const [current]=await tx.select().from(teams).where(eq(teams.id,teamId)).limit(1);
      if(!current||current.managerUserId!==userId||current.status!=="ACTIVE"||(current.offlineVenueId&&!current.claimedAt))
        throw errors.forbidden("TEAM_MANAGER_REQUIRED","You do not manage this active team.");
    await this.team(userId,teamId,true,tx);
    const [guest]=await tx.delete(teamGuestPlayers)
      .where(and(eq(teamGuestPlayers.id,guestId),eq(teamGuestPlayers.teamId,teamId)))
      .returning({id:teamGuestPlayers.id});
    if(!guest)throw errors.badRequest("GUEST_NOT_FOUND","Guest player not found.");
    return {deleted:true};
    });
  }

}

export function createTeamManagerPhase1Router(service:TeamManagerPhase1Service,tokens:TokenService){
  const router=Router();const auth=requireAuth(tokens);
  const limiter=rateLimit({windowMs:60_000,limit:40,standardHeaders:"draft-8",legacyHeaders:false});
  const handle=(fn:(userId:string,teamId:string,req:Request)=>Promise<unknown>,status=200)=>
    async(req:Request,res:Response,next:NextFunction)=>{
      try{res.set("Cache-Control","no-store");res.status(status).json(await fn(req.auth!.userId,id.parse(req.params.teamId),req));}
      catch(e){next(e);}
    };
  router.get("/teams/:teamId/manager/overview",auth,handle((u,t)=>service.overview(u,t)));
  router.put("/teams/:teamId/manager/profile",auth,limiter,
    handle((u,t,req)=>service.updateProfile(u,t,profileInput.parse(req.body))));
  router.put("/teams/:teamId/manager/logo",auth,limiter,
    handle((u,t,req)=>service.updateLogo(u,t,teamLogoInput.parse(req.body))));
  router.post("/teams/:teamId/manager/guests",auth,limiter,
    handle((u,t,req)=>service.addGuest(u,t,guestInput.parse(req.body)),201));
  router.put("/teams/:teamId/manager/guests/:guestId",auth,limiter,
    handle((u,t,req)=>service.updateGuest(u,t,id.parse(req.params.guestId),guestInput.parse(req.body))));
  router.delete("/teams/:teamId/manager/guests/:guestId",auth,limiter,
    handle((u,t,req)=>service.removeGuest(u,t,id.parse(req.params.guestId))));
  router.get("/teams/:teamId/profile-details",async(req,res,next)=>{
    res.set("Cache-Control","no-store");
    try{res.json(await service.publicDetails(id.parse(req.params.teamId)));}
    catch(e){next(e);}
  });
  return router;
}

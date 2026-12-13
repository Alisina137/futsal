import { Router, type Request, type Response, type NextFunction } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import type { Database } from "@leaguekick/database";
import {
  competitionMatches, competitions, competitionTeams, roleSubscriptions,
  teamActivities, teamActivityResponses, teamCompetitionRoster,teamFriendlyChallenges,
  teamMatchLineups, teamMemberships, teams, venues, users,
} from "@leaguekick/database";
import { errors } from "../../lib/errors.js";
import {teamLicenseActive,requireTeamLicense} from "./team-slots.js";
import { requireAuth } from "../../middleware/auth.js";
import type { TokenService } from "../auth/token.service.js";
import type { NotificationPublisher } from "../notifications/notification.types.js";

const uuid=z.string().uuid();
const iso=z.string().datetime({offset:true});
const rosterInput=z.object({playerUserIds:z.array(uuid).max(40).refine(x=>new Set(x).size===x.length,"Duplicate players are not allowed.")});
const lineupInput=z.object({
  starters:z.array(uuid).max(5),
  substitutes:z.array(uuid).max(25),
  captainUserId:uuid.nullable(),
}).superRefine((v,ctx)=>{
  const ids=[...v.starters,...v.substitutes];
  if(new Set(ids).size!==ids.length)ctx.addIssue({code:"custom",message:"A player can only appear once."});
  if(v.captainUserId&&!ids.includes(v.captainUserId))
    ctx.addIssue({code:"custom",message:"The captain must be a selected player."});
});
const activityInput=z.object({
  kind:z.enum(["TRAINING","MEETING","FRIENDLY","OTHER"]),
  title:z.string().trim().min(2).max(120),
  notes:z.string().trim().max(1000).nullable(),
  location:z.string().trim().max(200).nullable(),
  startsAt:iso,endsAt:iso,
}).refine(v=>Date.parse(v.endsAt)>Date.parse(v.startsAt),"End time must follow start time.");

export type RegisteredCompetition={
  status:string;registrationStatus:string;registrationClosesAt:Date|null;startsAt:Date|null;
};

/** Registrar-controlled deadlines and finalized competitions always override manager wishes. */
export function assertRosterEditable(c:RegisteredCompetition,now:Date){
  if(c.registrationStatus!=="ACCEPTED")throw errors.conflict("ROSTER_REGISTRATION_REQUIRED","Your team must be accepted into this competition.");
  if(["IN_PROGRESS","COMPLETED","ARCHIVED","CANCELLED"].includes(c.status))
    throw errors.conflict("ROSTER_LOCKED","The competition has started or closed. Ask the organizer about roster changes.");
  if([c.registrationClosesAt,c.startsAt].some(cutoff=>cutoff!==null&&cutoff<=now))throw errors.conflict("ROSTER_LOCKED","The competition roster deadline has passed.");
}

/** Never allow a player's selection unless they belong to the registered team and competition roster. */
export function assertEligibleSelection(ids:string[],registered:string[],roster:string[]){
  const eligible=new Set(registered.filter(x=>roster.includes(x)));
  if(ids.some(x=>!eligible.has(x)))throw errors.badRequest("PLAYER_NOT_ELIGIBLE","Choose players who are active members of this competition's roster.");
}

export function assertLineupEditable(c:RegisteredCompetition,match:{status:string;startsAt:Date|null},now:Date){
  if(c.registrationStatus!=="ACCEPTED")throw errors.forbidden("MATCH_REGISTRATION_REQUIRED","Team registration must be accepted.");
  if(["COMPLETED","ARCHIVED","CANCELLED"].includes(c.status)||["COMPLETED","CORRECTED","CANCELLED","IN_PROGRESS"].includes(match.status))
    throw errors.conflict("LINEUP_LOCKED","This match or competition has finished or closed.");
  if(match.startsAt&&match.startsAt<=now)throw errors.conflict("LINEUP_LOCKED","The match start time has passed.");
}

export class TeamManagerPhase2Service{
  constructor(private readonly db:Database,private readonly now:()=>Date=()=>new Date(),
    private readonly notifications?:NotificationPublisher){}

  private async access(userId:string,teamId:string,write=false,member=false,db:Pick<Database,"select">=this.db){
    const [team]=await db.select({managerUserId:teams.managerUserId,status:teams.status,
      offlineVenueId:teams.offlineVenueId,claimedAt:teams.claimedAt})
      .from(teams).where(eq(teams.id,teamId)).limit(1);
    if(!team||team.status!=="ACTIVE"||(team.offlineVenueId&&!team.claimedAt))
      throw errors.badRequest("TEAM_NOT_FOUND","Team is not available.");
    const [account]=await db.select({status:users.status}).from(users).where(eq(users.id,userId)).limit(1);
    if(account?.status!=="ACTIVE")throw errors.forbidden("TEAM_MEMBERSHIP_REQUIRED","An active account is required.");
    const manager=team.managerUserId===userId;
    if(!manager&&member){
      const [m]=await db.select({userId:teamMemberships.userId}).from(teamMemberships)
        .where(and(eq(teamMemberships.teamId,teamId),eq(teamMemberships.userId,userId),eq(teamMemberships.status,"ACTIVE"))).limit(1);
      if(!m)throw errors.forbidden("TEAM_MEMBERSHIP_REQUIRED","Only current team members can access team activities.");
    }else if(!manager)throw errors.forbidden("TEAM_MANAGER_REQUIRED","Only this team's manager can access operations.");
    if(write){
      if(!manager)throw errors.forbidden("TEAM_MANAGER_REQUIRED","Only the team manager can change this team.");
      await requireTeamLicense(db,userId,teamId,this.now());
    }
    return {manager};
  }

  private async competition(teamId:string,competitionId:string,db:Pick<Database,"select">=this.db){
    const [row]=await db.select({
      id:competitions.id,name:competitions.name,status:competitions.status,
      registrationStatus:competitionTeams.status,registrationClosesAt:competitions.registrationClosesAt,
      startsAt:competitions.startsAt,
    }).from(competitionTeams).innerJoin(competitions,eq(competitionTeams.competitionId,competitions.id))
      .where(and(eq(competitionTeams.competitionId,competitionId),eq(competitionTeams.teamId,teamId))).limit(1);
    if(!row)throw errors.badRequest("TEAM_NOT_REGISTERED","Your team is not registered for this competition.");
    return row;
  }
  private async activePlayers(teamId:string,db:Pick<Database,"select">=this.db){
    const rows=await db.select({userId:teamMemberships.userId}).from(teamMemberships).innerJoin(users,eq(users.id,teamMemberships.userId))
      .where(and(eq(teamMemberships.teamId,teamId),eq(teamMemberships.status,"ACTIVE"),eq(users.status,"ACTIVE")));
    return rows.map(r=>r.userId);
  }
  private async rosterIds(teamId:string,competitionId:string,db:Pick<Database,"select">=this.db){
    const rows=await db.select({userId:teamCompetitionRoster.userId}).from(teamCompetitionRoster)
      .where(and(eq(teamCompetitionRoster.teamId,teamId),eq(teamCompetitionRoster.competitionId,competitionId)));
    return rows.map(x=>x.userId);
  }
  private async match(teamId:string,matchId:string,db:Pick<Database,"select">=this.db){
    const [record]=await db.select({
      id:competitionMatches.id,competitionId:competitionMatches.competitionId,
      status:competitionMatches.status,startsAt:competitionMatches.startsAt,
      homeTeamId:competitionMatches.homeTeamId,awayTeamId:competitionMatches.awayTeamId,
    }).from(competitionMatches)
      .where(and(eq(competitionMatches.id,matchId),or(eq(competitionMatches.homeTeamId,teamId),eq(competitionMatches.awayTeamId,teamId))))
      .limit(1);
    if(!record)throw errors.badRequest("TEAM_MATCH_NOT_FOUND","This match does not belong to your team.");
    return record;
  }

  async operations(userId:string,teamId:string){
    return this.db.transaction(async tx=>{
    await this.access(userId,teamId,false,false,tx);
    const active=new Set(await this.activePlayers(teamId,tx));
    const [participations,fixtures,rosters,lineups,activities,responses]=await Promise.all([
      tx.select({id:competitions.id,name:competitions.name,format:competitions.format,
        status:competitions.status,published:competitions.published,logoUrl:competitions.logoUrl,
        venueName:venues.name,venueId:competitions.venueId,
        registrationStatus:competitionTeams.status,feeStatus:competitionTeams.feeStatus,
        registrationClosesAt:competitions.registrationClosesAt,startsAt:competitions.startsAt,endsAt:competitions.endsAt})
        .from(competitionTeams).innerJoin(competitions,eq(competitions.id,competitionTeams.competitionId))
        .innerJoin(venues,eq(venues.id,competitions.venueId))
        .where(eq(competitionTeams.teamId,teamId)).orderBy(desc(competitions.createdAt)),
      tx.select({id:competitionMatches.id,competitionId:competitionMatches.competitionId,
        homeTeamId:competitionMatches.homeTeamId,awayTeamId:competitionMatches.awayTeamId,
        status:competitionMatches.status,stage:competitionMatches.stage,round:competitionMatches.roundNumber,
        startsAt:competitionMatches.startsAt,endsAt:competitionMatches.endsAt,
        homeScore:competitionMatches.homeScore,awayScore:competitionMatches.awayScore})
        .from(competitionMatches).where(or(eq(competitionMatches.homeTeamId,teamId),eq(competitionMatches.awayTeamId,teamId))),
      tx.select({competitionId:teamCompetitionRoster.competitionId,userId:teamCompetitionRoster.userId})
        .from(teamCompetitionRoster).where(eq(teamCompetitionRoster.teamId,teamId)),
      tx.select({matchId:teamMatchLineups.matchId,starters:teamMatchLineups.starters,
        substitutes:teamMatchLineups.substitutes,captainUserId:teamMatchLineups.captainUserId})
        .from(teamMatchLineups).where(eq(teamMatchLineups.teamId,teamId)),
      tx.select().from(teamActivities).where(eq(teamActivities.teamId,teamId)).orderBy(asc(teamActivities.startsAt)),
      tx.select({activityId:teamActivityResponses.activityId,userId:teamActivityResponses.userId,
        availability:teamActivityResponses.availability})
        .from(teamActivityResponses).innerJoin(teamActivities,eq(teamActivities.id,teamActivityResponses.activityId))
        .where(eq(teamActivities.teamId,teamId)),
    ]);
    const rivalIds=[...new Set(fixtures.flatMap(f=>[f.homeTeamId,f.awayTeamId]).filter((v):v is string=>Boolean(v)&&v!==teamId))];
    const rivals=rivalIds.length?await tx.select({id:teams.id,name:teams.name,logoUrl:teams.logoUrl}).from(teams).where(inArray(teams.id,rivalIds)):[];
    const rivalsById=new Map(rivals.map(r=>[r.id,r.name]));
    const rivalLogos=new Map(rivals.map(r=>[r.id,r.logoUrl]));
    const venuesByCompetition=new Map(participations.map(c=>[c.id,c.venueName]));
    const compById=new Map(participations.map(c=>[c.id,c.name]));
    const accepted=new Map(participations.map(c=>[c.id,c]));
    const eligibleByCompetition=new Map(participations.map(c=>[c.id,new Set(rosters.filter(r=>r.competitionId===c.id&&active.has(r.userId)).map(r=>r.userId))]));
    return {
      competitions:participations.map(c=>({...c,
        registrationClosesAt:c.registrationClosesAt?.toISOString()??null,
        startsAt:c.startsAt?.toISOString()??null,endsAt:c.endsAt?.toISOString()??null,
        rosterUserIds:rosters.filter(r=>r.competitionId===c.id).map(r=>r.userId),
        rosterLocked:(()=>{
          try{assertRosterEditable({status:c.status,registrationStatus:c.registrationStatus,
            registrationClosesAt:c.registrationClosesAt,startsAt:c.startsAt},this.now());return false;}catch{return true;}
        })(),
      })),
      matches:fixtures.map(f=>({...f,
        competitionName:compById.get(f.competitionId)??"",
        opponentName:rivalsById.get((f.homeTeamId===teamId?f.awayTeamId:f.homeTeamId)??"")??null,
        opponentLogoUrl:rivalLogos.get((f.homeTeamId===teamId?f.awayTeamId:f.homeTeamId)??"")??null,venueName:venuesByCompetition.get(f.competitionId)??null,
        startsAt:f.startsAt?.toISOString()??null,endsAt:f.endsAt?.toISOString()??null,
        lineup:lineups.find(l=>l.matchId===f.id)??null,
        lineupLocked:(()=>{const c=accepted.get(f.competitionId);if(!c)return true;
          try{assertLineupEditable(c,f,this.now());return false;}catch{return true;}})(),
        lineupReady:(()=>{const l=lineups.find(x=>x.matchId===f.id),eligible=eligibleByCompetition.get(f.competitionId);
          if(!l||!eligible||accepted.get(f.competitionId)?.registrationStatus!=="ACCEPTED")return false;
          const ids=[...l.starters,...l.substitutes];
          return l.starters.length===5&&l.substitutes.length<=25&&new Set(ids).size===ids.length&&ids.every(id=>eligible.has(id))&&(!l.captainUserId||ids.includes(l.captainUserId));})(),
      })),
      activeMemberIds:[...active],
      activities:activities.map(a=>({...a,
        startsAt:a.startsAt.toISOString(),endsAt:a.endsAt.toISOString(),
        rsvps:responses.filter(v=>v.activityId===a.id&&active.has(v.userId))})),
    };
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }

  async replaceRoster(userId:string,teamId:string,competitionId:string,ids:string[]){
    rosterInput.parse({playerUserIds:ids});
    return this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}))`);
      await this.access(userId,teamId,true,false,tx);
      // Row locks also serialize against organizer registration/status changes.
      await tx.select({id:competitions.id}).from(competitions).where(eq(competitions.id,competitionId)).for("update");
      await tx.select({id:competitionTeams.teamId}).from(competitionTeams).where(and(eq(competitionTeams.competitionId,competitionId),eq(competitionTeams.teamId,teamId))).for("update");
      const competition=await this.competition(teamId,competitionId,tx);
      assertRosterEditable(competition,this.now());
      const active=await this.activePlayers(teamId,tx);
      if(ids.some(id=>!active.includes(id)))throw errors.badRequest("INVALID_ROSTER","Use active registered team members only. Temporary players are not eligible.");
      // Historical selections are immutable; only editable future lineups block removal.
      const scheduled=await tx.select({matchId:competitionMatches.id,status:competitionMatches.status,startsAt:competitionMatches.startsAt}).from(competitionMatches)
        .where(and(eq(competitionMatches.competitionId,competitionId),or(eq(competitionMatches.homeTeamId,teamId),eq(competitionMatches.awayTeamId,teamId))));
      const editable=scheduled.filter(m=>{try{assertLineupEditable(competition,m,this.now());return true;}catch{return false;}});
      if(editable.length){
        const saved=await tx.select({starters:teamMatchLineups.starters,substitutes:teamMatchLineups.substitutes})
          .from(teamMatchLineups).where(and(eq(teamMatchLineups.teamId,teamId),inArray(teamMatchLineups.matchId,editable.map(x=>x.matchId))));
        const removed=saved.flatMap(x=>[...x.starters,...x.substitutes]).filter(x=>!ids.includes(x)&&active.includes(x));
        if(removed.length)throw errors.conflict("ROSTER_LINEUP_CONFLICT","Remove players from the saved match lineup first.");
      }
      await tx.delete(teamCompetitionRoster).where(and(eq(teamCompetitionRoster.teamId,teamId),eq(teamCompetitionRoster.competitionId,competitionId)));
      if(ids.length)await tx.insert(teamCompetitionRoster).values(ids.map(player=>({teamId,competitionId,userId:player})));
      return {playerUserIds:ids};
    });
  }

  async saveLineup(userId:string,teamId:string,matchId:string,input:z.infer<typeof lineupInput>){
    lineupInput.parse(input);
    return this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}))`);
      await this.access(userId,teamId,true,false,tx);
      const initial=await this.match(teamId,matchId,tx);
      await tx.select({id:competitions.id}).from(competitions).where(eq(competitions.id,initial.competitionId)).for("update");
      await tx.select({id:competitionTeams.teamId}).from(competitionTeams).where(and(eq(competitionTeams.competitionId,initial.competitionId),eq(competitionTeams.teamId,teamId))).for("update");
      await tx.select({id:competitionMatches.id}).from(competitionMatches).where(eq(competitionMatches.id,matchId)).for("update");
      const match=await this.match(teamId,matchId,tx);
      const competition=await this.competition(teamId,match.competitionId,tx);
      assertLineupEditable(competition,match,this.now());
      const [roster,active]=await Promise.all([this.rosterIds(teamId,match.competitionId,tx),this.activePlayers(teamId,tx)]);
      const ids=[...input.starters,...input.substitutes];
      if(!roster.length&&ids.length)throw errors.badRequest("ROSTER_REQUIRED","Choose a competition roster before assigning a lineup.");
      assertEligibleSelection(ids,active,roster);
      await tx.insert(teamMatchLineups).values({matchId,teamId,...input,updatedAt:this.now()})
        .onConflictDoUpdate({target:[teamMatchLineups.matchId,teamMatchLineups.teamId],
          set:{starters:input.starters,substitutes:input.substitutes,captainUserId:input.captainUserId,updatedAt:this.now()}});
      return {saved:true};
    });
  }

  private async activity(teamId:string,id:string,db:Pick<Database,"select">=this.db){
    const [item]=await db.select().from(teamActivities).where(and(eq(teamActivities.id,id),eq(teamActivities.teamId,teamId))).limit(1);
    if(!item)throw errors.badRequest("ACTIVITY_NOT_FOUND","Activity does not belong to this team.");
    return item;
  }
  private async assertActivitySlot(db:Pick<Database,"select">,teamId:string,input:z.infer<typeof activityInput>,excludeId?:string){
    const start=new Date(input.startsAt),end=new Date(input.endsAt);
    if(start<=this.now())throw errors.badRequest("ACTIVITY_IN_PAST","Choose a future start date.");
    const [activities,fixtures,friendlies]=await Promise.all([
      db.select({id:teamActivities.id,startsAt:teamActivities.startsAt,endsAt:teamActivities.endsAt}).from(teamActivities).where(eq(teamActivities.teamId,teamId)),
      db.select({status:competitionMatches.status,startsAt:competitionMatches.startsAt,endsAt:competitionMatches.endsAt})
        .from(competitionMatches).where(or(eq(competitionMatches.homeTeamId,teamId),eq(competitionMatches.awayTeamId,teamId))),
      db.select({proposedAt:teamFriendlyChallenges.proposedAt}).from(teamFriendlyChallenges).where(and(eq(teamFriendlyChallenges.status,"ACCEPTED"),or(eq(teamFriendlyChallenges.fromTeamId,teamId),eq(teamFriendlyChallenges.toTeamId,teamId)))),
    ]);
    const overlaps=(a:Date,b:Date)=>start<b&&end>a;
    if(friendlies.some(f=>f.proposedAt>=start&&f.proposedAt<end)||activities.some(a=>a.id!==excludeId&&overlaps(a.startsAt,a.endsAt))||
      fixtures.some(m=>!["CANCELLED","COMPLETED","CORRECTED"].includes(m.status)&&m.startsAt&&
        (m.endsAt?overlaps(m.startsAt,m.endsAt):m.startsAt>=start&&m.startsAt<end)))
      throw errors.conflict("ACTIVITY_SCHEDULE_CONFLICT","This activity overlaps another activity or official match.");
  }
  async memberActivities(userId:string,teamId:string){
    return this.db.transaction(async tx=>{
      await this.access(userId,teamId,false,true,tx);
      const activities=await tx.select().from(teamActivities)
        .where(eq(teamActivities.teamId,teamId)).orderBy(asc(teamActivities.startsAt));
      const answers=await tx.select({activityId:teamActivityResponses.activityId,
        availability:teamActivityResponses.availability}).from(teamActivityResponses)
        .innerJoin(teamActivities,eq(teamActivities.id,teamActivityResponses.activityId))
        .where(and(eq(teamActivityResponses.userId,userId),eq(teamActivities.teamId,teamId)));
      return {activities:activities.map(a=>({...a,
        startsAt:a.startsAt.toISOString(),endsAt:a.endsAt.toISOString(),
        myAvailability:answers.find(v=>v.activityId===a.id)?.availability??null}))};
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }
  private async notifyActivity(userId:string,teamId:string,activityId:string,title:string,startsAt:string|null,action:string){
    if(!this.notifications)return;
    try{
      const [team]=await this.db.select({name:teams.name}).from(teams).where(eq(teams.id,teamId)).limit(1);
      const members=await this.activePlayers(teamId);
      await this.notifications.teamActivity({teamId,activityId,teamName:team?.name??"Team",
        title,startsAt,userIds:members.filter(id=>id!==userId),
        dedupeKey:`team-activity:${action}:${activityId}:${this.now().getTime()}`});
    }catch{
      // A notification outage must never roll back a successful team activity write.
    }
  }
  async createActivity(userId:string,teamId:string,input:z.infer<typeof activityInput>){
    input=activityInput.parse(input);
    const id=await this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}))`);
      await this.access(userId,teamId,true,false,tx);
      await this.assertActivitySlot(tx,teamId,input);
      const [item]=await tx.insert(teamActivities).values({...input,teamId,
        startsAt:new Date(input.startsAt),endsAt:new Date(input.endsAt)}).returning({id:teamActivities.id});
      if(!item)throw new Error("Activity was not created.");
      return item.id;
    });
    await this.notifyActivity(userId,teamId,id,"New team activity: "+input.title,input.startsAt,"create");
    return {id};
  }
  async updateActivity(userId:string,teamId:string,id:string,input:z.infer<typeof activityInput>){
    input=activityInput.parse(input);
    const reset=await this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}))`);
      await this.access(userId,teamId,true,false,tx);
      const old=await this.activity(teamId,id,tx);
      if(old.startsAt<=this.now())throw errors.conflict("ACTIVITY_STARTED","Cannot reschedule an activity that has started.");
      await this.assertActivitySlot(tx,teamId,input,id);
      const startsAt=new Date(input.startsAt),endsAt=new Date(input.endsAt);
      const changed=old.startsAt.getTime()!==startsAt.getTime()||old.endsAt.getTime()!==endsAt.getTime()||
        (old.location??"")!==(input.location??"");
      await tx.update(teamActivities).set({...input,startsAt,endsAt,updatedAt:this.now()})
        .where(and(eq(teamActivities.id,id),eq(teamActivities.teamId,teamId)));
      // A response to an old time/location is not a response to the revised event.
      if(changed)await tx.delete(teamActivityResponses).where(eq(teamActivityResponses.activityId,id));
      return changed;
    });
    await this.notifyActivity(userId,teamId,id,reset?"Rescheduled team activity — respond again: "+input.title:"Updated team activity: "+input.title,input.startsAt,"update");
    return {id};
  }
  async deleteActivity(userId:string,teamId:string,id:string){
    await this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}))`);
      await this.access(userId,teamId,true,false,tx);
      const old=await this.activity(teamId,id,tx);
      if(old.startsAt<=this.now())throw errors.conflict("ACTIVITY_STARTED","Cannot delete an activity that has started.");
      await tx.delete(teamActivities).where(and(eq(teamActivities.teamId,teamId),eq(teamActivities.id,id)));
    });
    await this.notifyActivity(userId,teamId,id,"A team activity was cancelled",null,"delete");
    return {deleted:true};
  }
  async rsvp(userId:string,teamId:string,id:string,availability:"AVAILABLE"|"UNAVAILABLE"|"UNSURE",expectedUpdatedAt?:string){
    z.enum(["AVAILABLE","UNAVAILABLE","UNSURE"]).parse(availability);
    return this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}))`);
      await this.access(userId,teamId,false,true,tx);
      const activity=await this.activity(teamId,id,tx);
      if(activity.startsAt<=this.now())throw errors.conflict("ACTIVITY_STARTED","Availability closed once an activity starts.");
      if(expectedUpdatedAt&&Date.parse(expectedUpdatedAt)!==activity.updatedAt.getTime())throw errors.conflict("ACTIVITY_CHANGED","This activity changed. Refresh before responding.");
      await tx.insert(teamActivityResponses).values({activityId:id,userId,availability,updatedAt:this.now()})
        .onConflictDoUpdate({target:[teamActivityResponses.activityId,teamActivityResponses.userId],
          set:{availability,updatedAt:this.now()}});
      return {availability};
    });
  }
}

export function createTeamManagerPhase2Router(service:TeamManagerPhase2Service,tokens:TokenService){
  const router=Router(),auth=requireAuth(tokens);
  const limiter=rateLimit({windowMs:60_000,limit:50,standardHeaders:"draft-8",legacyHeaders:false});
  const action=(fn:(userId:string,teamId:string,request:Request)=>Promise<unknown>,status=200)=>
    async(req:Request,res:Response,next:NextFunction)=>{try{
      res.set("Cache-Control","no-store");res.status(status).json(await fn(req.auth!.userId,uuid.parse(req.params.teamId),req));
    }catch(e){next(e);}};
  router.get("/teams/:teamId/manager/operations",auth,action((u,t)=>service.operations(u,t)));
  router.put("/teams/:teamId/manager/competitions/:competitionId/roster",auth,limiter,
    action((u,t,r)=>service.replaceRoster(u,t,uuid.parse(r.params.competitionId),rosterInput.parse(r.body).playerUserIds)));
  router.put("/teams/:teamId/manager/matches/:matchId/lineup",auth,limiter,
    action((u,t,r)=>service.saveLineup(u,t,uuid.parse(r.params.matchId),lineupInput.parse(r.body))));
  router.get("/teams/:teamId/activities",auth,action((u,t)=>service.memberActivities(u,t)));
  router.post("/teams/:teamId/manager/activities",auth,limiter,
    action((u,t,r)=>service.createActivity(u,t,activityInput.parse(r.body)),201));
  router.put("/teams/:teamId/manager/activities/:activityId",auth,limiter,
    action((u,t,r)=>service.updateActivity(u,t,uuid.parse(r.params.activityId),activityInput.parse(r.body))));
  router.delete("/teams/:teamId/manager/activities/:activityId",auth,limiter,
    action((u,t,r)=>service.deleteActivity(u,t,uuid.parse(r.params.activityId))));
  router.post("/teams/:teamId/activities/:activityId/availability",auth,limiter,
    action((u,t,r)=>service.rsvp(u,t,uuid.parse(r.params.activityId),
      z.enum(["AVAILABLE","UNAVAILABLE","UNSURE"]).parse(r.body?.availability),iso.optional().parse(r.body?.expectedUpdatedAt))));
  return router;
}

import {randomUUID} from "node:crypto";
import {Router,type Request,type Response,type NextFunction} from "express";
import {rateLimit} from "express-rate-limit";
import {z} from "zod";
import {and,eq,inArray,ne,sql} from "drizzle-orm";
import type {Database} from "@leaguekick/database";
import {auditLogs,competitionMatches,competitions,refereeMatchReports,refereeMatchResponses,
  teamMemberships,teams,users,venueReferees,venues} from "@leaguekick/database";
import {errors} from "../../lib/errors.js";
import {requireAuth} from "../../middleware/auth.js";
import type {TokenService} from "../auth/token.service.js";
import type {CompetitionService} from "../competition/competition.service.js";
import type {NotificationService} from "../notifications/notification.service.js";

const id=z.string().uuid();
export const refereeChecksSchema=z.object({
  homePresent:z.boolean(),awayPresent:z.boolean(),rosterChecked:z.boolean(),venueReady:z.boolean(),
}).strict();
export const refereeEventSchema=z.object({
  id:z.string().uuid(),
  kind:z.enum(["GOAL","YELLOW_CARD","RED_CARD","FOUL","TIMEOUT","SUBSTITUTION","INCIDENT"]),
  side:z.enum(["HOME","AWAY"]).nullable(),
  playerUserId:id.nullable(),
  assistingUserId:id.nullable().optional(),
  period:z.number().int().min(1).max(2),
  elapsedSeconds:z.number().int().min(0).max(10800).optional(),
  recordedOffline:z.boolean().optional(),
  details:z.string().trim().max(400).default(""),
}).strict();
const updateSchema=z.object({
  checks:refereeChecksSchema.optional(),summary:z.string().trim().max(2000).optional(),
  revision:z.number().int().min(0),
}).strict();
const eventRemoveSchema=z.object({reason:z.string().trim().min(3).max(400)}).strict();
const clockActionSchema=z.object({
  action:z.enum(["START","PAUSE","RESUME","NEXT_PERIOD","FINISH"]),
  revision:z.number().int().min(0),
}).strict();
const submitSchema=z.object({revision:z.number().int().min(0)}).strict();
const reviewSchema=z.object({
  action:z.enum(["APPROVE","RETURN"]),
  feedback:z.string().trim().max(800).default(""),
  confirmImpact:z.boolean().default(false),
  revision:z.number().int().min(0).optional(),
}).strict();

export type RefereeEvent=z.infer<typeof refereeEventSchema> & {elapsedSeconds:number};
type Clock={elapsedSeconds:number;period:number;runningSince:string|null};
type Match=typeof competitionMatches.$inferSelect;
type ReportReader=Pick<Database,"select">;
type ReportWriter=Pick<Database,"select"|"insert">;
const emptyChecks={homePresent:false,awayPresent:false,rosterChecked:false,venueReady:false};
const emptyClock:Clock={elapsedSeconds:0,period:1,runningSince:null};
export function effectiveSeconds(clock:Clock,now:Date){
  return Math.max(0,clock.elapsedSeconds+
    (clock.runningSince?Math.max(0,Math.floor((now.getTime()-Date.parse(clock.runningSince))/1000)):0));
}
export function reportScore(events:ReadonlyArray<RefereeEvent>){
  return {homeScore:events.filter(e=>e.kind==="GOAL"&&e.side==="HOME").length,
    awayScore:events.filter(e=>e.kind==="GOAL"&&e.side==="AWAY").length};
}
export function reportPlayerStats(events:ReadonlyArray<RefereeEvent>,match:Pick<Match,"homeTeamId"|"awayTeamId">){
  const byPlayer=new Map<string,{playerUserId:string;teamId:string;appeared:boolean;goals:number;assists:number;
    yellowCards:number;redCards:number;cleanSheet:boolean;playerOfMatch:boolean}>();
  for(const e of events){
    if(!e.side||!["GOAL","YELLOW_CARD","RED_CARD"].includes(e.kind))continue;
    const teamId=e.side==="HOME"?match.homeTeamId:match.awayTeamId;
    if(!teamId)continue;
    for(const userId of [e.playerUserId,e.kind==="GOAL"?e.assistingUserId??null:null]){
      if(!userId)continue;
      const key=teamId+":"+userId;
      const row=byPlayer.get(key)??{playerUserId:userId,teamId,appeared:true,goals:0,
        assists:0,yellowCards:0,redCards:0,cleanSheet:false,playerOfMatch:false};
      if(e.playerUserId===userId){
        if(e.kind==="GOAL")row.goals++;
        if(e.kind==="YELLOW_CARD")row.yellowCards++;
        if(e.kind==="RED_CARD")row.redCards++;
      }else if(e.kind==="GOAL"&&e.assistingUserId===userId)row.assists++;
      byPlayer.set(key,row);
    }
  }
  return [...byPlayer.values()];
}

function canEdit(status:string){return status==="DRAFT"||status==="CHANGES_REQUESTED";}
function checksComplete(checks:typeof emptyChecks){return Object.values(checks).every(Boolean);}
/** Used after acquiring the per-match transaction lock, never as a replacement
 * for the initial authenticated access check. */
export function refereeMutationAuthorized(actorStatus:string|null|undefined,
  responseStatus:string|null|undefined,hasCurrentVenueGrant:boolean){
  return actorStatus==="ACTIVE"&&responseStatus==="ACCEPTED"&&hasCurrentVenueGrant;
}

export class RefereePhase2Service{
  constructor(private readonly db:Database,private readonly competitionsService:CompetitionService,
    private readonly notifications?:NotificationService,private readonly now:()=>Date=()=>new Date()){}
  private async notify(userId:string,competitionId:string,title:string,body:string,dedupeKey:string){
    try{await this.notifications?.competitionUpdate({competitionId,title,body,userIds:[userId],dedupeKey});}
    catch(error){console.error(JSON.stringify({event:"referee_notification_failed",
      kind:title,errorType:error instanceof Error?error.name:typeof error}));}
  }
  private async access(userId:string,matchId:string,write:boolean,reader:ReportReader=this.db){
    const [record]=await reader.select({match:competitionMatches,competition:competitions,
      ownerUserId:venues.ownerUserId,userStatus:users.status})
      .from(competitionMatches).innerJoin(competitions,eq(competitions.id,competitionMatches.competitionId))
      .innerJoin(venues,eq(venues.id,competitions.venueId))
      .innerJoin(users,eq(users.id,competitionMatches.refereeUserId))
      .where(and(eq(competitionMatches.id,matchId),eq(competitionMatches.refereeUserId,userId))).limit(1);
    if(!record||record.userStatus!=="ACTIVE")throw errors.forbidden("REFEREE_MATCH_REQUIRED","You do not officiate this match.");
    const [response,auth]=await Promise.all([
      reader.select({status:refereeMatchResponses.status}).from(refereeMatchResponses)
        .where(and(eq(refereeMatchResponses.matchId,matchId),eq(refereeMatchResponses.refereeUserId,userId))).limit(1),
      reader.select({id:venueReferees.venueId}).from(venueReferees)
        .where(and(eq(venueReferees.userId,userId),eq(venueReferees.venueId,record.competition.venueId))).limit(1),
    ]);
    if(response[0]?.status!=="ACCEPTED")throw errors.forbidden("REFEREE_NOT_CONFIRMED","Accept the assignment first.");
    if(!auth.length){
      if(write)throw errors.forbidden("REFEREE_VENUE_REQUIRED","Venue authorization was removed.");
      const [oldReport]=await reader.select({status:refereeMatchReports.status})
        .from(refereeMatchReports).where(and(eq(refereeMatchReports.matchId,matchId),
          eq(refereeMatchReports.refereeUserId,userId))).limit(1);
      if(!oldReport||!["SUBMITTED","CHANGES_REQUESTED","APPROVING","APPROVED"].includes(oldReport.status))
        throw errors.forbidden("REFEREE_VENUE_REQUIRED","Venue authorization was removed.");
    }
    if(write&&!["SCHEDULED","IN_PROGRESS"].includes(record.competition.status))
      throw errors.conflict("MATCH_ALREADY_OFFICIAL","Competition is no longer open for officiating.");
    if(write&&!["SCHEDULED","IN_PROGRESS"].includes(record.match.status))
      throw errors.conflict("MATCH_ALREADY_OFFICIAL","Official result is finalized or match is unavailable.");
    return {...record,authorized:auth.length>0};
  }
  private async organizer(userId:string,competitionId:string,reader:ReportReader=this.db){
    const [record]=await reader.select({competitionId:competitions.id})
      .from(competitions).innerJoin(venues,eq(venues.id,competitions.venueId))
      .innerJoin(users,eq(users.id,venues.ownerUserId))
      .where(and(eq(competitions.id,competitionId),eq(venues.ownerUserId,userId),eq(users.status,"ACTIVE"))).limit(1);
    if(!record)throw errors.forbidden("COMPETITION_OWNER_REQUIRED","You do not own this competition.");
  }
  async get(userId:string,matchId:string){
    return this.db.transaction(async tx=>{
    const {match,competition,authorized}=await this.access(userId,matchId,false,tx);
    const [rows,roster]=await Promise.all([
      tx.select().from(refereeMatchReports).where(eq(refereeMatchReports.matchId,matchId)).limit(1),
      authorized?tx.select({teamId:teamMemberships.teamId,userId:teamMemberships.userId,
        name:users.displayName,shirtNumber:teamMemberships.shirtNumber})
        .from(teamMemberships).innerJoin(users,eq(users.id,teamMemberships.userId))
        .where(and(inArray(teamMemberships.teamId,[match.homeTeamId,match.awayTeamId].filter((v):v is string=>!!v)),
          eq(teamMemberships.status,"ACTIVE"),eq(users.status,"ACTIVE"))):Promise.resolve([]),
    ]);
    const row=rows[0];
    // No report is created merely by viewing a match.
    return {report:row&&row.refereeUserId===userId?this.format(row):null,
      match:{id:match.id,competitionId:match.competitionId,homeTeamId:match.homeTeamId,
        awayTeamId:match.awayTeamId,matchStatus:match.status,stage:match.stage,
        authorized:authorized&&["SCHEDULED","IN_PROGRESS"].includes(competition.status)&&["SCHEDULED","IN_PROGRESS"].includes(match.status),
        startsAt:match.startsAt?.toISOString()??null,durationMinutes:competition.matchDurationMinutes},
      roster};
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }
  private format(row:typeof refereeMatchReports.$inferSelect){
    const clock=row.clock??emptyClock;
    const events=row.events as RefereeEvent[];
    return {matchId:row.matchId,status:row.status,events,checks:row.checks,clock,
      currentSeconds:effectiveSeconds(clock,this.now()),score:reportScore(events),
      startedAt:row.startedAt?.toISOString()??null,finishedAt:row.finishedAt?.toISOString()??null,
      summary:row.summary,revision:row.revision,submittedAt:row.submittedAt?.toISOString()??null,
      reviewedAt:row.reviewedAt?.toISOString()??null,feedback:row.feedback};
  }
  // Locking the match serializes event, checklist, clock and submission writes.
  private async mutate(userId:string,matchId:string,revision:number|null,
    fn:(row:typeof refereeMatchReports.$inferSelect,match:Match,tx:ReportWriter)=>
      Partial<typeof refereeMatchReports.$inferInsert> | Promise<Partial<typeof refereeMatchReports.$inferInsert>>){
    const {match}=await this.access(userId,matchId,true);
    const result=await this.db.transaction(async tx=>{
      // Same lock ordering as competition scheduling: competition row, referee, match.
      const [competition]=await tx.select({status:competitions.status,materialPlayStartedAt:competitions.materialPlayStartedAt}).from(competitions)
        .where(eq(competitions.id,match.competitionId)).for("update");
      if(!competition||!["SCHEDULED","IN_PROGRESS"].includes(competition.status))
        throw errors.conflict("MATCH_ALREADY_OFFICIAL","Competition is no longer open for officiating.");
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${matchId}))`);
      const [fresh]=await tx.select().from(competitionMatches)
        .where(eq(competitionMatches.id,matchId)).limit(1);
      if(!fresh||fresh.refereeUserId!==userId||
        !["SCHEDULED","IN_PROGRESS"].includes(fresh.status))
        throw errors.conflict("REFEREE_ASSIGNMENT_CHANGED","This match assignment was changed. Refresh before editing.");
      // Re-check the actor, acceptance and current venue grant inside the
      // serialized mutation, not only in the earlier optimistic access check.
      // An invitation can be withdrawn or a venue grant revoked after preflight.
      const [[actor],[accepted],[venueGrant]]=await Promise.all([
        tx.select({status:users.status}).from(users)
          .where(eq(users.id,userId)).limit(1).for("share"),
        tx.select({status:refereeMatchResponses.status}).from(refereeMatchResponses)
          .where(and(eq(refereeMatchResponses.matchId,matchId),
            eq(refereeMatchResponses.refereeUserId,userId))).limit(1),
        tx.select({venueId:venueReferees.venueId}).from(venueReferees)
          .innerJoin(competitions,eq(competitions.venueId,venueReferees.venueId))
          .where(and(eq(competitions.id,fresh.competitionId),
            eq(venueReferees.userId,userId))).limit(1).for("share",{of:venueReferees}),
      ]);
      if(!refereeMutationAuthorized(actor?.status,accepted?.status,!!venueGrant))
        throw errors.forbidden("REFEREE_AUTHORIZATION_CHANGED",
          "Your authorization to edit this match changed. Refresh before editing.");
      // Do not use the pool outside tx to initialize a report while holding the
      // match advisory lock: all reads/writes belong to this transaction.
      await tx.insert(refereeMatchReports).values({matchId,refereeUserId:userId})
        .onConflictDoNothing({target:refereeMatchReports.matchId});
      const [row]=await tx.select().from(refereeMatchReports)
        .where(eq(refereeMatchReports.matchId,matchId)).limit(1);
      if(!row||row.refereeUserId!==userId)
        throw errors.forbidden("REFEREE_REPORT_OWNERSHIP","This report belongs to another referee.");
      if(!canEdit(row.status))throw errors.conflict("REFEREE_REPORT_LOCKED","This report is under organizer review.");
      if(revision!==null&&row.revision!==revision)throw errors.conflict("REFEREE_REPORT_STALE","Report changed. Refresh before editing.");
      const patch=await fn(row,fresh,tx);
      if(Object.keys(patch).length===0)return row;
      const [updated]=await tx.update(refereeMatchReports).set({...patch,revision:row.revision+1,
        updatedAt:this.now()}).where(and(eq(refereeMatchReports.matchId,matchId),
          eq(refereeMatchReports.refereeUserId,userId),eq(refereeMatchReports.revision,row.revision)))
        .returning();
      if(!updated)throw errors.conflict("REFEREE_REPORT_STALE","Report changed. Refresh before editing.");
      if(!row.startedAt&&updated.startedAt){
        await tx.update(competitionMatches).set({status:"IN_PROGRESS",updatedAt:updated.startedAt})
          .where(eq(competitionMatches.id,matchId));
        await tx.update(competitions).set({status:"IN_PROGRESS",
          materialPlayStartedAt:competition.materialPlayStartedAt??updated.startedAt,updatedAt:updated.startedAt})
          .where(eq(competitions.id,fresh.competitionId));
      }
      return updated;
    });
    return {report:this.format(result)};
  }
  async update(userId:string,matchId:string,input:z.infer<typeof updateSchema>){
    return this.mutate(userId,matchId,input.revision,row=>{
      if(input.checks&&row.startedAt)throw errors.conflict("CHECKS_LOCKED","Pre-match checks cannot be changed after kickoff.");
      return {...(input.checks?{checks:input.checks}:{}),
        ...(input.summary!==undefined?{summary:input.summary}:{})};
    });
  }
  async clockAction(userId:string,matchId:string,input:z.infer<typeof clockActionSchema>){
    return this.mutate(userId,matchId,input.revision,(row,match)=>{
      const old=row.clock??emptyClock,now=this.now(),clock={...old};
      const seconds=effectiveSeconds(clock,now);
      if(input.action==="START"){
        if(row.startedAt)throw errors.conflict("MATCH_STARTED","Match already started.");
        if(!match.startsAt||!match.endsAt||match.endsAt<=match.startsAt||!match.homeTeamId||!match.awayTeamId||match.homeTeamId===match.awayTeamId)
          throw errors.conflict("MATCH_NOT_READY","A valid scheduled fixture is required.");
        if(!checksComplete(row.checks))throw errors.conflict("CHECKLIST_INCOMPLETE","Complete pre-match checks first.");
        if(match.startsAt&&now.getTime()<match.startsAt.getTime()-30*60_000)
          throw errors.conflict("KICKOFF_TOO_EARLY","Match cannot start more than 30 minutes early.");
        return {startedAt:now,clock:{elapsedSeconds:0,period:1,runningSince:now.toISOString()}};
      }
      if(!row.startedAt||row.finishedAt)throw errors.conflict("MATCH_CLOCK_UNAVAILABLE","Match is not live.");
      if(input.action==="PAUSE"){
        if(!clock.runningSince)throw errors.conflict("CLOCK_ALREADY_PAUSED","Clock is already paused.");
        return {clock:{...clock,elapsedSeconds:seconds,runningSince:null}};
      }
      if(input.action==="RESUME"){
        if(clock.runningSince)throw errors.conflict("CLOCK_ALREADY_RUNNING","Clock is already running.");
        return {clock:{...clock,runningSince:now.toISOString()}};
      }
      if(input.action==="NEXT_PERIOD"){
        if(clock.period!==1||clock.runningSince)
          throw errors.conflict("PERIOD_UNAVAILABLE","Pause the first period before starting the second.");
        return {clock:{period:2,elapsedSeconds:0,runningSince:null}};
      }
      return {clock:{...clock,elapsedSeconds:seconds,runningSince:null},finishedAt:now};
    });
  }
  async addEvent(userId:string,matchId:string,input:z.infer<typeof refereeEventSchema>){
    return this.mutate(userId,matchId,null,async(row,match,tx)=>{
      if(!row.startedAt)throw errors.conflict("MATCH_NOT_STARTED","Kick off before recording events.");
      if(row.finishedAt&&row.status!=="CHANGES_REQUESTED")
        throw errors.conflict("MATCH_FINISHED","The match is finished.");
      const duplicate=row.events.find(event=>event.id===input.id);
      if(duplicate){
        if(duplicate.kind!==input.kind||duplicate.side!==input.side||duplicate.playerUserId!==input.playerUserId||
          (duplicate.assistingUserId??null)!==(input.assistingUserId??null)||duplicate.period!==input.period||
          duplicate.details!==input.details||(input.recordedOffline&&input.elapsedSeconds!==undefined&&duplicate.elapsedSeconds!==input.elapsedSeconds))
          throw errors.conflict("EVENT_ID_CONFLICT","This event ID belongs to a different event.");
        return {};
      }
      if(row.events.length>=300)throw errors.conflict("EVENT_LIMIT","Maximum 300 recorded events.");
      if(input.kind!=="INCIDENT"&&!input.side)throw errors.badRequest("EVENT_TEAM_REQUIRED","Choose the team for this event.");
      if(input.side&&!(input.side==="HOME"?match.homeTeamId:match.awayTeamId))
        throw errors.conflict("MATCH_TEAM_MISSING","Team is unavailable.");
      if(input.assistingUserId&&(input.kind!=="GOAL"||!input.side||
          input.assistingUserId===input.playerUserId))
        throw errors.badRequest("EVENT_INVALID_ASSIST","Choose another registered player as the assister of a goal.");
      for(const person of [input.playerUserId,input.assistingUserId]){
        if(!person)continue;
        if(!input.side)throw errors.badRequest("EVENT_TEAM_REQUIRED","Choose the player's team.");
        const teamId=input.side==="HOME"?match.homeTeamId:match.awayTeamId;
        const [member]=await tx.select({id:teamMemberships.userId}).from(teamMemberships)
          .innerJoin(users,eq(users.id,teamMemberships.userId))
          .where(and(eq(users.status,"ACTIVE"),eq(teamMemberships.userId,person),
            eq(teamMemberships.teamId,teamId!),eq(teamMemberships.status,"ACTIVE"))).limit(1);
        if(!member)throw errors.forbidden("EVENT_PLAYER_NOT_ON_TEAM","Player is not on this team's roster.");
      }
      const clock=row.clock??emptyClock;
      const liveSeconds=effectiveSeconds(clock,this.now());
      if(!input.recordedOffline&&!row.finishedAt&&input.period!==clock.period)
        throw errors.conflict("EVENT_PERIOD_IN_FUTURE","Refresh the match period before recording.");
      if(input.period>clock.period)
        throw errors.conflict("EVENT_PERIOD_IN_FUTURE","Refresh the match period before recording.");
      if(input.recordedOffline&&input.elapsedSeconds!==undefined&&
        input.period===clock.period&&input.elapsedSeconds>liveSeconds+30)
        throw errors.badRequest("EVENT_TIME_AHEAD","Offline event time is ahead of the official match clock.");
      const second=input.recordedOffline&&input.elapsedSeconds!==undefined?
        input.elapsedSeconds:row.finishedAt?input.elapsedSeconds??liveSeconds:liveSeconds;
      const {recordedOffline:_,...safeInput}=input;
      const event={...safeInput,elapsedSeconds:second,details:input.details??""};
      const proposed=[...(row.events as RefereeEvent[]),event];
      const score=reportScore(proposed);
      if(score.homeScore>99||score.awayScore>99)throw errors.conflict("SCORE_LIMIT","A score cannot exceed 99.");
      return {events:proposed};
    });
  }
  async deleteEvent(userId:string,matchId:string,eventId:string,reason:string,revision:number){
    const result=await this.mutate(userId,matchId,revision,async(row,_match,tx)=>{
      if(row.finishedAt&&row.status!=="CHANGES_REQUESTED")
        throw errors.conflict("MATCH_FINISHED","The match is finished.");
      if(!row.events.some(x=>x.id===eventId))
        throw errors.badRequest("EVENT_NOT_FOUND","This event does not exist.");
      await tx.insert(auditLogs).values({actorUserId:userId,action:"REFEREE_EVENT_RETRACTED",
        targetType:"competition_match",targetId:matchId,
        metadata:{eventId,reason},createdAt:this.now()});
      return {events:row.events.filter(x=>x.id!==eventId)};
    });
    return result;
  }
  async submit(userId:string,matchId:string,input:z.infer<typeof submitSchema>){
    const result=await this.mutate(userId,matchId,input.revision,async(row,match,tx)=>{
      if(!row.startedAt||!row.finishedAt||!checksComplete(row.checks))
        throw errors.conflict("REPORT_NOT_READY","Start and finish the match after completing the checklist.");
      const score=reportScore(row.events as RefereeEvent[]);
      if(match.stage==="KNOCKOUT"&&score.homeScore===score.awayScore)
        throw errors.conflict("KNOCKOUT_WINNER_REQUIRED","A knockout report requires a winner.");
      await tx.insert(auditLogs).values({actorUserId:userId,
        action:"REFEREE_REPORT_SUBMITTED",targetType:"competition_match",targetId:matchId,
        metadata:{revision:row.revision+1,status:"SUBMITTED"},createdAt:this.now()});
      return {status:"SUBMITTED",submittedAt:this.now(),feedback:null};
    });
    const [match]=await this.db.select({competitionId:competitionMatches.competitionId,
      ownerId:venues.ownerUserId}).from(competitionMatches)
      .innerJoin(competitions,eq(competitions.id,competitionMatches.competitionId))
      .innerJoin(venues,eq(venues.id,competitions.venueId))
      .where(eq(competitionMatches.id,matchId)).limit(1);
    if(match)void this.notify(match.ownerId,match.competitionId,"Referee report submitted",
      "A referee submitted an official match report for your review.",
      "referee-report-submitted:"+matchId+":"+result.report.revision);
    return result;
  }
  async listReports(ownerId:string,competitionId:string){
    return this.db.transaction(async tx=>{
    await this.organizer(ownerId,competitionId,tx);
    const rows=await tx.select({report:refereeMatchReports,
      match:competitionMatches,refereeName:users.displayName})
      .from(refereeMatchReports)
      .innerJoin(competitionMatches,eq(refereeMatchReports.matchId,competitionMatches.id))
      .innerJoin(users,eq(users.id,refereeMatchReports.refereeUserId))
      .where(and(eq(competitionMatches.competitionId,competitionId),
        inArray(refereeMatchReports.status,["SUBMITTED","CHANGES_REQUESTED","APPROVING","APPROVED"])));
    const teamIds=[...new Set(rows.flatMap(x=>[x.match.homeTeamId,x.match.awayTeamId])
      .filter((value):value is string=>!!value))];
    const teamsList=teamIds.length?await tx.select({id:teams.id,name:teams.name})
      .from(teams).where(inArray(teams.id,teamIds)):[];
    const teamNames=new Map(teamsList.map(x=>[x.id,x.name]));
    return {reports:rows.map(({report,match,refereeName})=>({
      ...this.format(report),refereeName,refereeUserId:report.refereeUserId,
      competitionId:match.competitionId,homeTeamId:match.homeTeamId,awayTeamId:match.awayTeamId,
      homeTeamName:teamNames.get(match.homeTeamId??"")??"TBD",
      awayTeamName:teamNames.get(match.awayTeamId??"")??"TBD",
      matchStatus:match.status,
    }))};
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }
  async review(ownerId:string,matchId:string,input:z.infer<typeof reviewSchema>){
    const [source]=await this.db.select({competitionId:competitionMatches.competitionId})
      .from(competitionMatches).where(eq(competitionMatches.id,matchId)).limit(1);
    if(!source)throw errors.badRequest("REFEREE_REPORT_NOT_FOUND","This match has no referee report.");
    const outcome=await this.competitionsService.withRefereeReview(ownerId,source.competitionId,matchId,async(tx,publish)=>{
      const [row]=await tx.select({report:refereeMatchReports,match:competitionMatches})
        .from(refereeMatchReports).innerJoin(competitionMatches,eq(refereeMatchReports.matchId,competitionMatches.id))
        .where(eq(refereeMatchReports.matchId,matchId)).limit(1);
      if(!row)throw errors.badRequest("REFEREE_REPORT_NOT_FOUND","This match has no referee report.");
      if(input.action==="APPROVE"&&row.report.status==="APPROVED")
        return {row:row.report,changed:false};
      if(input.action==="RETURN"&&row.report.status==="CHANGES_REQUESTED"&&row.report.feedback===input.feedback)
        return {row:row.report,changed:false};
      if(input.revision!==undefined&&input.revision!==row.report.revision)
        throw errors.conflict("REPORT_REVIEW_CONFLICT","Refresh the report before reviewing.");
      const legacy=row.report.status==="APPROVING";
      if(legacy&&this.now().getTime()-row.report.updatedAt.getTime()<120_000)
        throw errors.conflict("REPORT_REVIEW_IN_PROGRESS","The result is being published. Try again shortly.");
      if(row.report.status!=="SUBMITTED"&&!legacy)
        throw errors.conflict("REPORT_NOT_SUBMITTED","Only submitted reports can be reviewed.");
      if(!["SCHEDULED","IN_PROGRESS","COMPLETED","CORRECTED"].includes(row.match.status))
        throw errors.conflict("MATCH_ALREADY_OFFICIAL","This match is no longer available for review.");
      const official=["COMPLETED","CORRECTED"].includes(row.match.status);
      if(input.action==="RETURN"){
        if(official)throw errors.conflict("MATCH_ALREADY_OFFICIAL","An official result exists. Review the correction instead.");
        if(input.feedback.length<3)throw errors.badRequest("REVIEW_REASON_REQUIRED","Provide a correction reason.");
      }else{
        if(!row.report.startedAt||!row.report.finishedAt||!checksComplete(row.report.checks))
          throw errors.conflict("REPORT_NOT_READY","The report is incomplete.");
        // Legacy interrupted approvals never infer a complete publication from score alone.
        // An existing official result must be explicitly corrected, including its player statistics.
        if(official&&(!input.confirmImpact||input.feedback.trim().length<3))
          throw errors.conflict("IMPACT_CONFIRMATION_REQUIRED","Confirm the impact and provide a correction reason before replacing an official result.");
        await publish({...reportScore(row.report.events as RefereeEvent[]),
          playerStats:reportPlayerStats(row.report.events as RefereeEvent[],row.match),
          confirmImpact:input.confirmImpact,...(official?{correctionReason:input.feedback.trim()}:{})},row.report.revision);
      }
      const now=this.now();
      const [changed]=await tx.update(refereeMatchReports).set({
        status:input.action==="APPROVE"?"APPROVED":"CHANGES_REQUESTED",
        feedback:input.feedback||null,reviewedAt:now,reviewedByUserId:ownerId,
        revision:row.report.revision+1,updatedAt:now,
      }).where(and(eq(refereeMatchReports.matchId,matchId),
        eq(refereeMatchReports.status,row.report.status),eq(refereeMatchReports.revision,row.report.revision))).returning();
      if(!changed)throw errors.conflict("REPORT_REVIEW_CONFLICT","Refresh the report before reviewing.");
      if(input.action==="APPROVE"){
        await tx.insert(auditLogs).values({actorUserId:ownerId,action:"REFEREE_REPORT_APPROVED",
          targetType:"competition_match",targetId:matchId,
          metadata:{competitionId:row.match.competitionId,refereeUserId:row.report.refereeUserId,
            revision:changed.revision,score:reportScore(changed.events as RefereeEvent[])},createdAt:now});
      }else{
        await tx.insert(auditLogs).values({actorUserId:ownerId,action:"REFEREE_REPORT_RETURNED",
          targetType:"competition_match",targetId:matchId,
          metadata:{revision:changed.revision,feedback:input.feedback},createdAt:now});
      }
      return {row:changed,changed:true};
    });
    if(outcome.changed){
      const approved=input.action==="APPROVE";
      void this.notify(outcome.row.refereeUserId,source.competitionId,
        approved?"Referee report approved":"Referee report correction requested",
        approved?"Your match report was approved and the official result is published.":"The competition organizer returned your report with feedback.",
        (approved?"referee-report-approved:":"referee-report-returned:")+matchId+":"+outcome.row.revision);
    }
    return {report:this.format(outcome.row)};
  }
}

export function createRefereePhase2Router(service:RefereePhase2Service,tokens:TokenService){
  const router=Router(),auth=requireAuth(tokens);
  const limit=rateLimit({windowMs:60_000,limit:100,standardHeaders:"draft-8",legacyHeaders:false});
  const handle=(fn:(u:string,r:Request)=>Promise<unknown>)=>async(req:Request,res:Response,next:NextFunction)=>{
    res.setHeader("Cache-Control","no-store");
    try{res.json(await fn(req.auth!.userId,req));}catch(error){next(error);}
  };
  router.get("/referee/matches/:matchId/report",auth,handle((u,r)=>service.get(u,id.parse(r.params.matchId))));
  router.patch("/referee/matches/:matchId/report",auth,limit,handle((u,r)=>
    service.update(u,id.parse(r.params.matchId),updateSchema.parse(r.body))));
  router.post("/referee/matches/:matchId/clock",auth,limit,handle((u,r)=>
    service.clockAction(u,id.parse(r.params.matchId),clockActionSchema.parse(r.body))));
  router.post("/referee/matches/:matchId/events",auth,limit,handle((u,r)=>
    service.addEvent(u,id.parse(r.params.matchId),refereeEventSchema.parse(r.body))));
  router.delete("/referee/matches/:matchId/events/:eventId",auth,limit,handle((u,r)=>{
    const input=z.object({reason:z.string().trim().min(3).max(400),revision:z.number().int().min(0)}).parse(r.body);
    return service.deleteEvent(u,id.parse(r.params.matchId),id.parse(r.params.eventId),input.reason,input.revision);
  }));
  router.post("/referee/matches/:matchId/submit",auth,limit,handle((u,r)=>
    service.submit(u,id.parse(r.params.matchId),submitSchema.parse(r.body))));
  return router;
}
export function createOwnerRefereePhase2Router(service:RefereePhase2Service,tokens:TokenService){
  const router=Router(),auth=requireAuth(tokens);
  const limit=rateLimit({windowMs:60_000,limit:30,standardHeaders:"draft-8",legacyHeaders:false});
  const handle=(fn:(u:string,r:Request)=>Promise<unknown>)=>async(req:Request,res:Response,next:NextFunction)=>{
    try{res.json(await fn(req.auth!.userId,req));}catch(error){next(error);}
  };
  router.get("/referee-reports/:competitionId",auth,handle((u,r)=>service.listReports(u,id.parse(r.params.competitionId))));
  router.post("/referee-reports/:matchId/review",auth,limit,handle((u,r)=>
    service.review(u,id.parse(r.params.matchId),reviewSchema.parse(r.body))));
  return router;
}

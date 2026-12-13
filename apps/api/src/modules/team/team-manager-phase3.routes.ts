import { Router,raw,type Request,type Response,type NextFunction } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { and,asc,count,desc,eq,inArray,isNull,isNotNull,or,sql,lte,gt } from "drizzle-orm";
import type { Database } from "@leaguekick/database";
import {
  competitions,competitionMatches,competitionTeams,playerMatchStats,playerProfiles,roleSubscriptions,
  socialPosts,socialPostLikes,socialPostComments,socialUserPostImages,teamAnnouncements,teamAnnouncementRecipients,teamAnnouncementAttachments,teamFriendlyChallenges,
  teamMemberships,teams,users,teamActivities,
} from "@leaguekick/database";
import { errors } from "../../lib/errors.js";
import {teamCompetitionOutcome} from "./team-competition-outcomes.js";
import {teamLicenseActive,requireTeamLicense} from "./team-slots.js";
import { requireAuth } from "../../middleware/auth.js";
import type { TokenService } from "../auth/token.service.js";
import type { NotificationPublisher } from "../notifications/notification.types.js";

const uuid=z.string().uuid();
const postInput=z.object({body:z.string().trim().max(2000),imageUrl:z.string().max(300).nullable()})
  .refine(x=>!!x.body||!!x.imageUrl,{message:"Add text or an image."});
const announcementInput=z.object({title:z.string().trim().min(2).max(120),body:z.string().trim().min(2).max(2000),
  category:z.enum(["GENERAL","TRAINING","MATCH","MEETING","FINANCIAL","ADMINISTRATIVE","EMERGENCY"]).optional(),
  priority:z.enum(["NORMAL","IMPORTANT","URGENT"]).optional(),
  status:z.enum(["DRAFT","SCHEDULED","SENT","ARCHIVED"]).optional(),
  pinned:z.boolean().optional(),notifyMembers:z.boolean().optional(),requireAcknowledgment:z.boolean().optional(),
  audience:z.enum(["ALL","PLAYERS","CAPTAINS","SELECTED"]).optional(),selectedRecipientIds:z.array(uuid).max(200).optional(),
  scheduledAt:z.string().datetime({offset:true}).nullable().optional(),
});
type AnnouncementInput=z.infer<typeof announcementInput>;
type AnnouncementRow=typeof teamAnnouncements.$inferSelect;
type AnnouncementDb=Pick<Database,"select"|"insert"|"update"|"execute">;
export function announcementRecipientIds(rows:ReadonlyArray<{userId:string;role:string}>,audience:string,selected:readonly string[],actor:string){
  const target=new Set(selected);
  return [...new Set(rows.filter(r=>r.userId!==actor&&(audience==="ALL"||audience==="PLAYERS"&&["PLAYER","CAPTAIN"].includes(r.role)||audience==="CAPTAINS"&&r.role==="CAPTAIN"||audience==="SELECTED"&&target.has(r.userId))).map(r=>r.userId))];
}
export function announcementPublication(status:string,scheduledAt:Date|null,now:Date){
  if(status==="SCHEDULED"&&(!scheduledAt||scheduledAt.getTime()<=now.getTime()))throw errors.badRequest("ANNOUNCEMENT_SCHEDULE_INVALID","Choose a future publication time.");
  return status==="SCHEDULED"?scheduledAt:null;
}
export function validateAnnouncementAttachment(filename:string,mimeType:string,bytes:Buffer){
  const clean=filename.trim().replace(/[\\/\x00-\x1f\x7f]/g,"_").slice(0,160);
  const valid=mimeType==="image/jpeg"&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff||
    mimeType==="image/png"&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||
    mimeType==="application/pdf"&&bytes.subarray(0,5).toString("ascii")==="%PDF-";
  if(!clean||!valid||!bytes.length||bytes.length>2*1024*1024)throw errors.badRequest("ANNOUNCEMENT_ATTACHMENT_INVALID","Choose a valid JPG, PNG or PDF up to 2 MB.");
  return {filename:clean,mimeType,sizeBytes:bytes.length,contentBase64:bytes.toString("base64")};
}
const attachmentFields={announcementId:teamAnnouncementAttachments.announcementId,filename:teamAnnouncementAttachments.filename,mimeType:teamAnnouncementAttachments.mimeType,sizeBytes:teamAnnouncementAttachments.sizeBytes};
function attachmentSummary(row:{filename:string;mimeType:string;sizeBytes:number}|undefined|null){
  return row?{filename:row.filename,mimeType:row.mimeType,sizeBytes:row.sizeBytes}:null;
}
function announcementDto(a:AnnouncementRow){
  return {id:a.id,teamId:a.teamId,authorId:a.authorId,title:a.title,body:a.body,category:a.category,priority:a.priority,status:a.status,pinned:a.pinned,
    requireAcknowledgment:a.requireAcknowledgment,createdAt:a.createdAt.toISOString(),updatedAt:a.updatedAt.toISOString(),
    scheduledAt:a.scheduledAt?.toISOString()??null,publishedAt:a.publishedAt?.toISOString()??(a.status==="SENT"?a.createdAt.toISOString():null)};
}
const challengeInput=z.object({toTeamId:uuid,proposedAt:z.string().datetime({offset:true}),
  venueName:z.string().trim().max(160).nullable(),message:z.string().trim().max(500).nullable()});
const challengeDecision=z.object({decision:z.enum(["ACCEPTED","DECLINED"])});
const safeImage=/^\/api\/v1\/social\/post-images\/([0-9a-f-]{36})\/([A-Za-z0-9_-]{32,64})$/;

export function assertFriendlyChallengeAllowed(fromTeamId:string,toTeamId:string,proposedAt:Date,now:Date){
  if(fromTeamId===toTeamId)throw errors.badRequest("FRIENDLY_SAME_TEAM","Choose another team.");
  if(proposedAt.getTime()<now.getTime()+30*60_000)
    throw errors.badRequest("FRIENDLY_TIME_INVALID","Choose a time at least 30 minutes in the future.");
}
export function aggregateCompletedMatches(games:Array<{homeTeamId:string|null;awayTeamId:string|null;
  homeScore:number|null;awayScore:number|null;status:string;}>,teamId:string){
  const final=games.filter(g=>["COMPLETED","CORRECTED"].includes(g.status)&&g.homeScore!==null&&g.awayScore!==null);
  let wins=0,draws=0,losses=0,goalsFor=0,goalsAgainst=0;
  for(const game of final){
    const our=game.homeTeamId===teamId?game.homeScore!:game.awayScore!;
    const their=game.homeTeamId===teamId?game.awayScore!:game.homeScore!;
    goalsFor+=our;goalsAgainst+=their;
    if(our>their)wins++;else if(our===their)draws++;else losses++;
  }
  return {played:final.length,wins,draws,losses,goalsFor,goalsAgainst,
    goalDifference:goalsFor-goalsAgainst,winRate:final.length?Math.round(wins*100/final.length):0};
}
/** Only non-private active player profiles and finalized verified competition
 * statistics may appear in a public team leaderboard. */
export function aggregatePublicPlayerStats(rows:ReadonlyArray<{
  userId:string;displayName:string;goals:number;assists:number;appeared:boolean;
  visibility:string;matchStatus:string;
}>){
  const players=new Map<string,{userId:string;displayName:string;appearances:number;goals:number;assists:number}>();
  for(const r of rows){
    if(r.visibility!=="PUBLIC"||!["COMPLETED","CORRECTED"].includes(r.matchStatus))continue;
    const current=players.get(r.userId)??{userId:r.userId,displayName:r.displayName,
      appearances:0,goals:0,assists:0};
    current.appearances+=r.appeared?1:0;
    current.goals+=r.goals;
    current.assists+=r.assists;
    players.set(r.userId,current);
  }
  // A goals-only top-20 slice incorrectly omits top assist/appearance leaders.
  // Return the union of the top 20 for each verified metric (at most 60)
  // while preserving goals-first ordering for existing clients.
  const available=[...players.values()];
  const ranked=(metric:"goals"|"assists"|"appearances")=>
    [...available].sort((a,b)=>b[metric]-a[metric]||b.goals-a.goals||
      b.assists-a.assists||b.appearances-a.appearances||
      a.displayName.localeCompare(b.displayName)||a.userId.localeCompare(b.userId)).slice(0,20);
  const selected=new Map<string,(typeof available)[number]>();
  for(const metric of ["goals","assists","appearances"] as const)
    for(const player of ranked(metric))selected.set(player.userId,player);
  return [...selected.values()].sort((a,b)=>b.goals-a.goals||b.assists-a.assists||
    b.appearances-a.appearances||a.displayName.localeCompare(b.displayName)||
    a.userId.localeCompare(b.userId));
}
export class TeamManagerPhase3Service{
  constructor(private readonly db:Database,private readonly now:()=>Date=()=>new Date(),
    private readonly notifications?:NotificationPublisher){}

  private async access(userId:string,teamId:string,mode:"MANAGER"|"WRITE"|"MEMBER"="MANAGER",db:Pick<Database,"select">=this.db){
    const [record]=await db.select({id:teams.id,name:teams.name,managerUserId:teams.managerUserId,
      status:teams.status,privacy:teams.privacy,offlineVenueId:teams.offlineVenueId,claimedAt:teams.claimedAt})
      .from(teams).where(eq(teams.id,teamId)).limit(1);
    if(!record||record.status!=="ACTIVE"||(record.offlineVenueId&&!record.claimedAt))
      throw errors.badRequest("TEAM_NOT_FOUND","This team is not available.");
    const [account]=await db.select({status:users.status}).from(users).where(eq(users.id,userId)).limit(1);
    if(account?.status!=="ACTIVE")throw errors.forbidden("TEAM_MEMBER_REQUIRED","An active account is required.");
    const manager=record.managerUserId===userId;
    if(!manager){
      if(mode!=="MEMBER")throw errors.forbidden("TEAM_MANAGER_REQUIRED","Only the team manager can access this page.");
      const [membership]=await db.select({id:teamMemberships.userId}).from(teamMemberships)
        .where(and(eq(teamMemberships.teamId,teamId),eq(teamMemberships.userId,userId),eq(teamMemberships.status,"ACTIVE"))).limit(1);
      if(!membership)throw errors.forbidden("TEAM_MEMBER_REQUIRED","This information is for team members only.");
    }
    if(mode==="WRITE"){
      await requireTeamLicense(db,userId,teamId,this.now());
    }
    return record;
  }
  private async notifyChallenge(teamId:string,challengeId:string,actorId:string,title:string){
    if(!this.notifications)return;
    try{
      const [team]=await this.db.select({managerUserId:teams.managerUserId,name:teams.name})
        .from(teams).where(eq(teams.id,teamId)).limit(1);
      if(team&&team.managerUserId!==actorId)await this.notifications.teamChallenge({
        teamId,challengeId,teamName:team.name,title,userIds:[team.managerUserId],
      });
    }catch{/* Delivery is best-effort. */}
  }
  private async ownedImage(userId:string,imageUrl:string|null,db:Pick<Database,"select">=this.db){
    if(!imageUrl)return;
    const match=safeImage.exec(imageUrl);
    if(!match)throw errors.badRequest("POST_IMAGE_INVALID","Choose a photo uploaded through the app.");
    const [image]=await db.select({id:socialUserPostImages.id}).from(socialUserPostImages)
      .where(and(eq(socialUserPostImages.id,match[1]!),eq(socialUserPostImages.publicToken,match[2]!),
        eq(socialUserPostImages.ownerUserId,userId))).limit(1);
    if(!image)throw errors.forbidden("POST_IMAGE_NOT_OWNED","The photo was uploaded by another account.");
  }
  private async postRecord(teamId:string,postId:string,db:Pick<Database,"select">=this.db){
    const [post]=await db.select({id:socialPosts.id,imageUrl:socialPosts.imageUrl}).from(socialPosts)
      .where(and(eq(socialPosts.id,postId),eq(socialPosts.entityType,"TEAM"),eq(socialPosts.entityId,teamId),
        eq(socialPosts.status,"PUBLISHED"))).limit(1);
    if(!post)throw errors.badRequest("TEAM_POST_NOT_FOUND","The team post was not found.");
    return post;
  }
  async workspace(userId:string,teamId:string){
    return this.db.transaction(async tx=>{
    await this.access(userId,teamId,"MANAGER",tx);
    const [posts,announcements,challenges,matches,playerStats,competitionsHistory,analyticsRoster]=await Promise.all([
      tx.select({id:socialPosts.id,body:socialPosts.body,imageUrl:socialPosts.imageUrl,
        publishedAt:socialPosts.publishedAt}).from(socialPosts)
        .where(and(eq(socialPosts.entityType,"TEAM"),eq(socialPosts.entityId,teamId),eq(socialPosts.status,"PUBLISHED")))
        .orderBy(desc(socialPosts.publishedAt)).limit(60),
      tx.select().from(teamAnnouncements).where(eq(teamAnnouncements.teamId,teamId))
        .orderBy(desc(teamAnnouncements.createdAt)).limit(60),
      tx.select().from(teamFriendlyChallenges)
        .where(or(eq(teamFriendlyChallenges.fromTeamId,teamId),eq(teamFriendlyChallenges.toTeamId,teamId)))
        .orderBy(desc(teamFriendlyChallenges.createdAt)).limit(75),
      tx.select({id:competitionMatches.id,competitionId:competitionMatches.competitionId,
        homeTeamId:competitionMatches.homeTeamId,awayTeamId:competitionMatches.awayTeamId,
        status:competitionMatches.status,startsAt:competitionMatches.startsAt,
        homeScore:competitionMatches.homeScore,awayScore:competitionMatches.awayScore,
        stage:competitionMatches.stage,roundNumber:competitionMatches.roundNumber,winnerTeamId:competitionMatches.winnerTeamId})
        .from(competitionMatches).where(or(eq(competitionMatches.homeTeamId,teamId),eq(competitionMatches.awayTeamId,teamId))),
      tx.select({matchId:competitionMatches.id,competitionId:competitionMatches.competitionId,
        startsAt:competitionMatches.startsAt,userId:playerMatchStats.playerUserId,
        goals:playerMatchStats.goals,assists:playerMatchStats.assists,
        yellowCards:playerMatchStats.yellowCards,redCards:playerMatchStats.redCards,
        appeared:playerMatchStats.appeared,cleanSheet:playerMatchStats.cleanSheet,
        playerOfMatch:playerMatchStats.playerOfMatch,matchStatus:competitionMatches.status,
        displayName:playerProfiles.publicDisplayName,position:playerProfiles.position,imageUrl:playerProfiles.imageUrl,visibility:playerProfiles.visibility})
        .from(playerMatchStats).innerJoin(competitionMatches,eq(playerMatchStats.matchId,competitionMatches.id))
        .leftJoin(playerProfiles,eq(playerMatchStats.playerUserId,playerProfiles.userId))
        .where(eq(playerMatchStats.teamId,teamId)),
      tx.select({id:competitions.id,name:competitions.name,status:competitions.status,
        format:competitions.format,startsAt:competitions.startsAt,endsAt:competitions.endsAt,
        rewards:competitions.rewards,registrationStatus:competitionTeams.status,completedAt:competitions.completedAt,winPoints:competitions.winPoints,drawPoints:competitions.drawPoints,lossPoints:competitions.lossPoints,tieBreakOrder:competitions.tieBreakOrder})
        .from(competitionTeams).innerJoin(competitions,eq(competitionTeams.competitionId,competitions.id))
        .where(eq(competitionTeams.teamId,teamId)).orderBy(desc(competitions.createdAt)),
      tx.select({userId:teamMemberships.userId,status:teamMemberships.status,shirtNumber:teamMemberships.shirtNumber,role:teamMemberships.role}).from(teamMemberships).where(eq(teamMemberships.teamId,teamId)),
    ]);
    const opponentIds=[...new Set([...challenges.flatMap(c=>[c.fromTeamId,c.toTeamId]),...matches.flatMap(m=>[m.homeTeamId,m.awayTeamId])].filter((id):id is string=>!!id&&id!==teamId))];
    const rosterById=new Map(analyticsRoster.map(m=>[m.userId,m]));
    const opponents=opponentIds.length?await tx.select({id:teams.id,name:teams.name}).from(teams)
      .where(inArray(teams.id,opponentIds)):[];
    const byId=new Map(opponents.map(x=>[x.id,x.name]));
    const players=new Map<string,{userId:string;displayName:string;matches:number;goals:number;assists:number;
      yellowCards:number;redCards:number;cleanSheets:number;playerOfMatch:number}>();
    for(const p of playerStats){
      if(!["COMPLETED","CORRECTED"].includes(p.matchStatus))continue;
      const entry=players.get(p.userId)??{userId:p.userId,displayName:p.displayName??"Player",
        matches:0,goals:0,assists:0,yellowCards:0,redCards:0,cleanSheets:0,playerOfMatch:0};
      entry.matches+=p.appeared?1:0;entry.goals+=p.goals;entry.assists+=p.assists;
      entry.yellowCards+=p.yellowCards;entry.redCards+=p.redCards;
      entry.cleanSheets+=p.cleanSheet?1:0;entry.playerOfMatch+=p.playerOfMatch?1:0;
      players.set(p.userId,entry);
    }
    const historyIds=competitionsHistory.filter(c=>c.registrationStatus==="ACCEPTED").map(c=>c.id);
    const [historyFixtures,historyTeams]=historyIds.length?await Promise.all([
      tx.select({competitionId:competitionMatches.competitionId,stage:competitionMatches.stage,roundNumber:competitionMatches.roundNumber,
        status:competitionMatches.status,homeTeamId:competitionMatches.homeTeamId,awayTeamId:competitionMatches.awayTeamId,
        homeScore:competitionMatches.homeScore,awayScore:competitionMatches.awayScore,winnerTeamId:competitionMatches.winnerTeamId})
        .from(competitionMatches).where(inArray(competitionMatches.competitionId,historyIds)),
      tx.select({competitionId:competitionTeams.competitionId,id:competitionTeams.teamId,name:teams.name,seed:competitionTeams.seed})
        .from(competitionTeams).innerJoin(teams,eq(competitionTeams.teamId,teams.id))
        .where(and(inArray(competitionTeams.competitionId,historyIds),eq(competitionTeams.status,"ACCEPTED"))),
    ]):[[],[]];
    const titles=competitionsHistory.map(c=>{
      const outcome=teamCompetitionOutcome(c,teamId,historyTeams.filter(t=>t.competitionId===c.id),historyFixtures.filter(m=>m.competitionId===c.id));
      const {completedAt,winPoints,drawPoints,lossPoints,tieBreakOrder,...visible}=c;
      return {...visible,startsAt:c.startsAt?.toISOString()??null,endsAt:c.endsAt?.toISOString()??null,
        completedAt:completedAt?.toISOString()??null,...outcome};
    });
    // Actual aggregate counts; hidden comments must not contribute.
    const postIds=posts.map(p=>p.id);
    const [likes,comments]=postIds.length?await Promise.all([
      tx.select({postId:socialPostLikes.postId,total:count()})
        .from(socialPostLikes).where(inArray(socialPostLikes.postId,postIds))
        .groupBy(socialPostLikes.postId),
      tx.select({postId:socialPostComments.postId,total:count()})
        .from(socialPostComments).where(and(inArray(socialPostComments.postId,postIds),
          isNull(socialPostComments.hiddenAt))).groupBy(socialPostComments.postId),
    ]):[[],[]];
    const likeCounts=new Map(likes.map(v=>[v.postId,v.total]));
    const commentCounts=new Map(comments.map(v=>[v.postId,v.total]));
    const announcementCounts=announcements.length?await tx.select({id:teamAnnouncementRecipients.announcementId,total:count(),
      read:sql<number>`count(*) filter (where ${teamAnnouncementRecipients.readAt} is not null)`.mapWith(Number),
      acknowledged:sql<number>`count(*) filter (where ${teamAnnouncementRecipients.acknowledgedAt} is not null)`.mapWith(Number)})
      .from(teamAnnouncementRecipients).where(and(inArray(teamAnnouncementRecipients.announcementId,announcements.map(a=>a.id)),eq(teamAnnouncementRecipients.deliveryRecipient,true)))
      .groupBy(teamAnnouncementRecipients.announcementId):[];
    const countsById=new Map(announcementCounts.map(a=>[a.id,a]));
    const attachmentRows=announcements.length?await tx.select(attachmentFields).from(teamAnnouncementAttachments).where(inArray(teamAnnouncementAttachments.announcementId,announcements.map(a=>a.id))):[];
    const attachmentsById=new Map(attachmentRows.map(a=>[a.announcementId,a]));
    return {
      posts:posts.map(p=>({...p,publishedAt:p.publishedAt.toISOString(),
        likeCount:likeCounts.get(p.id)??0,commentCount:commentCounts.get(p.id)??0})),
      announcements:announcements.map(a=>({...announcementDto(a),attachment:attachmentSummary(attachmentsById.get(a.id)),audience:a.audience,selectedRecipientIds:a.selectedRecipientIds,
        notifyMembers:a.notifyMembers,recipientTotal:a.recipientSnapshot?(countsById.get(a.id)?.total??0):null,
        readCount:a.recipientSnapshot?(countsById.get(a.id)?.read??0):null,acknowledgedCount:a.recipientSnapshot?(countsById.get(a.id)?.acknowledged??0):null,
        lastRemindedAt:a.lastRemindedAt?.toISOString()??null})),
      challenges:challenges.map(c=>({...c,status:(c.status==="PENDING"&&c.proposedAt<=this.now()||c.status==="CANCELLED"&&c.respondedAt!==null&&c.respondedAt>=c.proposedAt)?"EXPIRED":c.status,opponentName:byId.get(c.fromTeamId===teamId?c.toTeamId:c.fromTeamId)??"",
        proposedAt:c.proposedAt.toISOString(),respondedAt:c.respondedAt?.toISOString()??null,
        createdAt:c.createdAt.toISOString()})),
      stats:{...aggregateCompletedMatches(matches,teamId),
        players:[...players.values()].sort((a,b)=>b.goals-a.goals||b.assists-a.assists),
        competitionHistory:titles,championships:titles.filter(x=>x.champion).length,
        // Manager-only verified fixture and scoring rows for accurate filters.
        analytics:{
          matches:matches.filter(m=>["COMPLETED","CORRECTED"].includes(m.status)&&
            m.homeScore!==null&&m.awayScore!==null).map(m=>({
              id:m.id,competitionId:m.competitionId,
              startsAt:m.startsAt?.toISOString()??null,status:m.status,
              homeTeamId:m.homeTeamId,awayTeamId:m.awayTeamId,
              homeScore:m.homeScore!,awayScore:m.awayScore!,stage:m.stage,roundNumber:m.roundNumber,winnerTeamId:m.winnerTeamId,
              opponentName:byId.get((m.homeTeamId===teamId?m.awayTeamId:m.homeTeamId)??"")??null,
            })),
          players:playerStats.filter(p=>["COMPLETED","CORRECTED"].includes(p.matchStatus))
            .map(p=>({matchId:p.matchId,competitionId:p.competitionId,
              startsAt:p.startsAt?.toISOString()??null,
              userId:p.userId,displayName:p.displayName??"Player",
              position:p.position??null,imageUrl:p.visibility==="PUBLIC"?p.imageUrl:null,
              shirtNumber:rosterById.get(p.userId)?.shirtNumber??null,
              squadStatus:rosterById.get(p.userId)?.status??null,publicProfile:p.visibility==="PUBLIC",
              appeared:p.appeared,goals:p.goals,assists:p.assists,
              yellowCards:p.yellowCards,redCards:p.redCards,
              cleanSheet:p.cleanSheet,playerOfMatch:p.playerOfMatch})),
        }},
    };
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }

  // Public feed pages share the same gate as highlights and cannot reveal draft
  // or non-public team posts. Offset is bounded by the validated route schema.
  async managerMediaPosts(userId:string,teamId:string,query:{offset:number;limit:number;filter:"ALL"|"PHOTOS"|"TEXT";q:string;oldest:boolean}){
    return this.db.transaction(async tx=>{
      await this.access(userId,teamId,"MANAGER",tx);
      const base=and(eq(socialPosts.entityType,"TEAM"),eq(socialPosts.entityId,teamId),eq(socialPosts.status,"PUBLISHED"));
      const where=and(base,query.filter==="PHOTOS"?isNotNull(socialPosts.imageUrl):query.filter==="TEXT"?isNull(socialPosts.imageUrl):undefined,
        query.q?sql<boolean>`position(lower(${query.q}) in lower(${socialPosts.body}))>0`:undefined);
      const order=query.oldest?asc:desc;
      const [rows,totals,filtered]=await Promise.all([
        tx.select({id:socialPosts.id,body:socialPosts.body,imageUrl:socialPosts.imageUrl,publishedAt:socialPosts.publishedAt}).from(socialPosts)
          .where(where).orderBy(order(socialPosts.publishedAt),order(socialPosts.id)).offset(query.offset).limit(query.limit),
        tx.select({posts:count(),photos:sql<number>`count(*) filter (where ${socialPosts.imageUrl} is not null)`.mapWith(Number)}).from(socialPosts).where(base),
        tx.select({total:count()}).from(socialPosts).where(where)
      ]);
      const ids=rows.map(p=>p.id);
      const [likes,comments]=ids.length?await Promise.all([
        tx.select({postId:socialPostLikes.postId,total:count()}).from(socialPostLikes).where(inArray(socialPostLikes.postId,ids)).groupBy(socialPostLikes.postId),
        tx.select({postId:socialPostComments.postId,total:count()}).from(socialPostComments).where(and(inArray(socialPostComments.postId,ids),isNull(socialPostComments.hiddenAt))).groupBy(socialPostComments.postId)
      ]):[[],[]];
      const likeCounts=new Map(likes.map(v=>[v.postId,v.total])),commentCounts=new Map(comments.map(v=>[v.postId,v.total]));
      const total=filtered[0]?.total??0;
      return {posts:rows.map(p=>({...p,publishedAt:p.publishedAt.toISOString(),likeCount:likeCounts.get(p.id)??0,commentCount:commentCounts.get(p.id)??0})),total,postTotal:totals[0]?.posts??0,photoTotal:totals[0]?.photos??0,hasMore:query.offset+rows.length<total};
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }
  async publicPosts(teamId:string,offset:number,limit:number){
    return this.db.transaction(async tx=>{
    const [team]=await tx.select({status:teams.status,offlineVenueId:teams.offlineVenueId,
      claimedAt:teams.claimedAt}).from(teams).where(eq(teams.id,teamId)).limit(1);
    if(!team||team.status!=="ACTIVE"||(team.offlineVenueId&&!team.claimedAt))
      throw errors.badRequest("TEAM_NOT_FOUND","This team is not available.");
    const rows=await tx.select({id:socialPosts.id,body:socialPosts.body,
      imageUrl:socialPosts.imageUrl,publishedAt:socialPosts.publishedAt}).from(socialPosts)
      .where(and(eq(socialPosts.entityType,"TEAM"),eq(socialPosts.entityId,teamId),
        eq(socialPosts.status,"PUBLISHED"),eq(socialPosts.visibility,"PUBLIC")))
      .orderBy(desc(socialPosts.publishedAt),desc(socialPosts.id))
      .offset(offset).limit(limit+1);
    return {posts:rows.slice(0,limit).map(p=>({...p,publishedAt:p.publishedAt.toISOString()})),
      hasMore:rows.length>limit};
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }

  // Public profile snapshot: only published material and confirmed public fixtures.
  // This endpoint never returns member contact, invitations, private announcements,
  // team activities, unpublished competitions, or unclaimed offline-team details.
  async publicHighlights(teamId:string,playerId?:string){
    return this.db.transaction(async tx=>{
    const [team]=await tx.select({id:teams.id,status:teams.status,
      privacy:teams.privacy,offlineVenueId:teams.offlineVenueId,claimedAt:teams.claimedAt})
      .from(teams).where(eq(teams.id,teamId)).limit(1);
    if(!team||team.status!=="ACTIVE"||(team.offlineVenueId&&!team.claimedAt))
      throw errors.badRequest("TEAM_NOT_FOUND","This team is not available.");

    const [posts,registered,matches,statsGames,playerScores]=await Promise.all([
      tx.select({id:socialPosts.id,body:socialPosts.body,imageUrl:socialPosts.imageUrl,
        publishedAt:socialPosts.publishedAt}).from(socialPosts)
        .where(and(eq(socialPosts.entityType,"TEAM"),eq(socialPosts.entityId,teamId),
          eq(socialPosts.status,"PUBLISHED"),eq(socialPosts.visibility,"PUBLIC")))
        .orderBy(desc(socialPosts.publishedAt),desc(socialPosts.id)).limit(50),
      tx.select({id:competitions.id,name:competitions.name,status:competitions.status,
        format:competitions.format,startsAt:competitions.startsAt,endsAt:competitions.endsAt})
        .from(competitionTeams).innerJoin(competitions,eq(competitionTeams.competitionId,competitions.id))
        .where(and(eq(competitionTeams.teamId,teamId),eq(competitionTeams.status,"ACCEPTED"),
          eq(competitions.published,true))).orderBy(desc(competitions.createdAt)).limit(50),
      tx.select({id:competitionMatches.id,competitionId:competitionMatches.competitionId,
        competitionName:competitions.name,homeTeamId:competitionMatches.homeTeamId,
        awayTeamId:competitionMatches.awayTeamId,status:competitionMatches.status,
        stage:competitionMatches.stage,startsAt:competitionMatches.startsAt,
        homeScore:competitionMatches.homeScore,awayScore:competitionMatches.awayScore})
        .from(competitionMatches).innerJoin(competitions,eq(competitionMatches.competitionId,competitions.id))
        .innerJoin(competitionTeams,and(eq(competitionTeams.competitionId,competitionMatches.competitionId),
          eq(competitionTeams.teamId,teamId),eq(competitionTeams.status,"ACCEPTED")))
        .where(and(eq(competitions.published,true),
          or(eq(competitionMatches.homeTeamId,teamId),eq(competitionMatches.awayTeamId,teamId))))
        .orderBy(desc(competitionMatches.startsAt)).limit(100),
      // Stats must cover ALL completed public games, not just the last 100 fixtures.
      tx.select({homeTeamId:competitionMatches.homeTeamId,
        awayTeamId:competitionMatches.awayTeamId,status:competitionMatches.status,
        homeScore:competitionMatches.homeScore,awayScore:competitionMatches.awayScore})
        .from(competitionMatches).innerJoin(competitions,eq(competitionMatches.competitionId,competitions.id))
        .innerJoin(competitionTeams,and(eq(competitionTeams.competitionId,competitionMatches.competitionId),
          eq(competitionTeams.teamId,teamId),eq(competitionTeams.status,"ACCEPTED")))
        .where(and(eq(competitions.published,true),
          inArray(competitionMatches.status,["COMPLETED","CORRECTED"]),
          or(eq(competitionMatches.homeTeamId,teamId),eq(competitionMatches.awayTeamId,teamId)))),
      team.privacy==="PUBLIC"?
        tx.select({userId:playerMatchStats.playerUserId,
          displayName:playerProfiles.publicDisplayName,visibility:playerProfiles.visibility,
          goals:playerMatchStats.goals,assists:playerMatchStats.assists,
          appeared:playerMatchStats.appeared,matchStatus:competitionMatches.status})
          .from(playerMatchStats)
          .innerJoin(competitionMatches,eq(playerMatchStats.matchId,competitionMatches.id))
          .innerJoin(competitions,eq(competitionMatches.competitionId,competitions.id))
          .innerJoin(competitionTeams,and(eq(competitionTeams.competitionId,competitionMatches.competitionId),
            eq(competitionTeams.teamId,teamId),eq(competitionTeams.status,"ACCEPTED")))
          .innerJoin(playerProfiles,eq(playerMatchStats.playerUserId,playerProfiles.userId))
          .innerJoin(users,eq(playerMatchStats.playerUserId,users.id))
          .innerJoin(teamMemberships,and(eq(teamMemberships.teamId,teamId),
            eq(teamMemberships.userId,playerMatchStats.playerUserId)))
          .where(and(eq(playerMatchStats.teamId,teamId),eq(competitions.published,true),
            playerId?eq(playerMatchStats.playerUserId,playerId):undefined,
            inArray(competitionMatches.status,["COMPLETED","CORRECTED"]),
            or(eq(competitionMatches.homeTeamId,teamId),eq(competitionMatches.awayTeamId,teamId)),
            eq(playerProfiles.visibility,"PUBLIC"),eq(teamMemberships.status,"ACTIVE"),
            eq(users.status,"ACTIVE"))):Promise.resolve([]),
    ]);
    const opponents=[...new Set(matches.flatMap(m=>[m.homeTeamId,m.awayTeamId])
      .filter((id):id is string=>!!id&&id!==teamId))];
    // Public team name/logo come from active team rows only; no private
    // membership details are included in the fixture response.
    const matchTeamIds=[...new Set([...opponents,teamId])];
    const matchTeamRows=await tx.select({
      id:teams.id,name:teams.name,logoUrl:teams.logoUrl,
    }).from(teams).where(and(inArray(teams.id,matchTeamIds),eq(teams.status,"ACTIVE")));
    const matchTeams=new Map(matchTeamRows.map(row=>[row.id,row]));
    const publicMatches=matches.map(m=>({...m,
      homeTeamName:matchTeams.get(m.homeTeamId??"")?.name??"",
      awayTeamName:matchTeams.get(m.awayTeamId??"")?.name??"",
      homeLogoUrl:matchTeams.get(m.homeTeamId??"")?.logoUrl??null,
      awayLogoUrl:matchTeams.get(m.awayTeamId??"")?.logoUrl??null,
      startsAt:m.startsAt?.toISOString()??null}));
    return {
      posts:posts.map(p=>({...p,publishedAt:p.publishedAt.toISOString()})),
      competitions:registered.map(c=>({...c,startsAt:c.startsAt?.toISOString()??null,
        endsAt:c.endsAt?.toISOString()??null})),
      matches:publicMatches,
      stats:{...aggregateCompletedMatches(statsGames,teamId),
        players:aggregatePublicPlayerStats(playerScores)},
    };
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }

  private async lockTeams(tx:Pick<Database,"execute">,ids:string[]){
    for(const id of [...new Set(ids)].sort())await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${id}))`);
  }
  private async activeOpponent(db:Pick<Database,"select">,id:string){
    const [other]=await db.select({id:teams.id,status:teams.status,offlineVenueId:teams.offlineVenueId,claimedAt:teams.claimedAt})
      .from(teams).innerJoin(users,eq(users.id,teams.managerUserId)).where(and(eq(teams.id,id),eq(users.status,"ACTIVE"))).limit(1);
    if(!other||other.status!=="ACTIVE"||(other.offlineVenueId&&!other.claimedAt))
      throw errors.badRequest("CHALLENGE_TEAM_NOT_FOUND","Choose a registered active opponent.");
  }
  async createPost(userId:string,teamId:string,input:z.infer<typeof postInput>){
    input=postInput.parse(input);
    return this.db.transaction(async tx=>{
      await this.lockTeams(tx,[teamId]);await this.access(userId,teamId,"WRITE",tx);await this.ownedImage(userId,input.imageUrl,tx);
      const [post]=await tx.insert(socialPosts).values({
        entityType:"TEAM",entityId:teamId,createdByUserId:userId,body:input.body,
        imageUrl:input.imageUrl,visibility:"PUBLIC",status:"PUBLISHED",postType:"GENERAL",
        publishedAt:this.now(),createdAt:this.now(),updatedAt:this.now(),
      }).returning({id:socialPosts.id});
      return {id:post!.id};
    });
  }
  async updatePost(userId:string,teamId:string,postId:string,input:z.infer<typeof postInput>){
    input=postInput.parse(input);
    return this.db.transaction(async tx=>{
      await this.lockTeams(tx,[teamId]);await this.access(userId,teamId,"WRITE",tx);
      const post=await this.postRecord(teamId,postId,tx);
      // A successor can keep an existing team image; replacement must be their own upload.
      if(input.imageUrl!==post.imageUrl)await this.ownedImage(userId,input.imageUrl,tx);
      const [updated]=await tx.update(socialPosts).set({body:input.body,imageUrl:input.imageUrl,updatedAt:this.now()})
        .where(and(eq(socialPosts.id,postId),eq(socialPosts.entityType,"TEAM"),eq(socialPosts.entityId,teamId),eq(socialPosts.status,"PUBLISHED"))).returning({id:socialPosts.id});
      if(!updated)throw errors.conflict("TEAM_POST_NOT_FOUND","The team post is no longer published.");
      return {updated:true};
    });
  }
  async deletePost(userId:string,teamId:string,postId:string){
    return this.db.transaction(async tx=>{
      await this.lockTeams(tx,[teamId]);await this.access(userId,teamId,"WRITE",tx);await this.postRecord(teamId,postId,tx);
      const [updated]=await tx.update(socialPosts).set({status:"UNPUBLISHED",unpublishedAt:this.now(),updatedAt:this.now()})
        .where(and(eq(socialPosts.id,postId),eq(socialPosts.entityType,"TEAM"),eq(socialPosts.entityId,teamId),eq(socialPosts.status,"PUBLISHED"))).returning({id:socialPosts.id});
      if(!updated)throw errors.conflict("TEAM_POST_NOT_FOUND","The team post is no longer published.");
      return {deleted:true};
    });
  }
  private async announcementRoster(db:Pick<Database,"select">,teamId:string){
    return db.select({userId:teamMemberships.userId,role:teamMemberships.role,displayName:users.displayName})
      .from(teamMemberships).innerJoin(users,eq(users.id,teamMemberships.userId))
      .where(and(eq(teamMemberships.teamId,teamId),eq(teamMemberships.status,"ACTIVE"),eq(users.status,"ACTIVE")));
  }
  async managerAnnouncementRoster(userId:string,teamId:string){
    return this.db.transaction(async tx=>{await this.access(userId,teamId,"MANAGER",tx);return {members:await this.announcementRoster(tx,teamId)};},{isolationLevel:"repeatable read",accessMode:"read only"});
  }
  private async announcementRecord(db:Pick<Database,"select">,teamId:string,id:string){
    const [a]=await db.select().from(teamAnnouncements).where(and(eq(teamAnnouncements.teamId,teamId),eq(teamAnnouncements.id,id))).limit(1);
    if(!a)throw errors.badRequest("ANNOUNCEMENT_NOT_FOUND","Announcement not found.");
    return a;
  }
  private async snapshotAnnouncement(db:AnnouncementDb,a:AnnouncementRow,requireRecipients=true){
    const members=await this.announcementRoster(db,a.teamId);
    const ids=announcementRecipientIds(members,a.audience,a.selectedRecipientIds,a.authorId);
    if(!ids.length&&requireRecipients)throw errors.badRequest("ANNOUNCEMENT_RECIPIENTS_REQUIRED","No active members match this audience.");
    if(ids.length)await db.insert(teamAnnouncementRecipients).values(ids.map(userId=>({announcementId:a.id,userId}))).onConflictDoNothing();
    return ids.length;
  }
  private async validateAnnouncementAudience(db:Pick<Database,"select">,teamId:string,actor:string,audience:string,selected:string[]){
    if(audience!=="SELECTED")return [];
    const unique=[...new Set(selected)];
    const members=await this.announcementRoster(db,teamId);
    const allowed=new Set(members.filter(m=>m.userId!==actor).map(m=>m.userId));
    if(!unique.length||unique.some(id=>!allowed.has(id)))throw errors.badRequest("ANNOUNCEMENT_RECIPIENTS_INVALID","Choose active team members.");
    return unique;
  }
  async memberAnnouncements(userId:string,teamId:string){
    return this.db.transaction(async tx=>{
      const team=await this.access(userId,teamId,"MEMBER",tx);
      const manager=team.managerUserId===userId;
      const list=await tx.select({a:teamAnnouncements,readAt:teamAnnouncementRecipients.readAt,acknowledgedAt:teamAnnouncementRecipients.acknowledgedAt,attachment:attachmentFields})
        .from(teamAnnouncements).leftJoin(teamAnnouncementRecipients,and(eq(teamAnnouncementRecipients.announcementId,teamAnnouncements.id),eq(teamAnnouncementRecipients.userId,userId))).leftJoin(teamAnnouncementAttachments,eq(teamAnnouncementAttachments.announcementId,teamAnnouncements.id))
        .where(and(eq(teamAnnouncements.teamId,teamId),eq(teamAnnouncements.status,"SENT"),
          manager?undefined:or(eq(teamAnnouncements.recipientSnapshot,false),eq(teamAnnouncements.audience,"ALL"),eq(teamAnnouncementRecipients.userId,userId))))
        .orderBy(desc(teamAnnouncements.pinned),desc(teamAnnouncements.createdAt),desc(teamAnnouncements.id)).limit(70);
      return {announcements:list.map(({a,readAt,acknowledgedAt,attachment})=>({...announcementDto(a),attachment:attachmentSummary(attachment),readAt:readAt?.toISOString()??null,acknowledgedAt:acknowledgedAt?.toISOString()??null}))};
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }
  async openAnnouncement(userId:string,teamId:string,id:string,acknowledge=false){
    return this.db.transaction(async tx=>{
      await this.lockTeams(tx,[teamId]);const team=await this.access(userId,teamId,"MEMBER",tx);
      const a=await this.announcementRecord(tx,teamId,id);
      if(a.status!=="SENT")throw errors.badRequest("ANNOUNCEMENT_NOT_FOUND","Announcement not found.");
      const [recipient]=await tx.select().from(teamAnnouncementRecipients).where(and(eq(teamAnnouncementRecipients.announcementId,id),eq(teamAnnouncementRecipients.userId,userId))).limit(1);
      if(a.recipientSnapshot&&a.audience!=="ALL"&&!recipient&&team.managerUserId!==userId)throw errors.forbidden("TEAM_ANNOUNCEMENT_RECIPIENT_REQUIRED","This announcement is not addressed to you.");
      if(acknowledge&&!a.requireAcknowledgment)throw errors.badRequest("ANNOUNCEMENT_ACK_NOT_REQUIRED","Acknowledgment is not required.");
      const [attachment]=await tx.select(attachmentFields).from(teamAnnouncementAttachments).where(eq(teamAnnouncementAttachments.announcementId,id)).limit(1);
      if(team.managerUserId===userId&&!recipient)return {announcement:{...announcementDto(a),attachment:attachmentSummary(attachment),readAt:null,acknowledgedAt:null}};
      const now=this.now();
      const [receipt]=await tx.insert(teamAnnouncementRecipients).values({announcementId:id,userId,deliveryRecipient:false,readAt:now,acknowledgedAt:acknowledge?now:null})
        .onConflictDoUpdate({target:[teamAnnouncementRecipients.announcementId,teamAnnouncementRecipients.userId],set:{readAt:recipient?.readAt??now,acknowledgedAt:recipient?.acknowledgedAt??(acknowledge?now:null)}}).returning();
      return {announcement:{...announcementDto(a),attachment:attachmentSummary(attachment),readAt:receipt?.readAt?.toISOString()??null,acknowledgedAt:receipt?.acknowledgedAt?.toISOString()??null}};
    });
  }
  async announcementReceipts(userId:string,teamId:string,id:string){
    return this.db.transaction(async tx=>{
      await this.access(userId,teamId,"MANAGER",tx);const a=await this.announcementRecord(tx,teamId,id);
      if(!a.recipientSnapshot)return {tracked:false,recipients:[]};
      const rows=await tx.select({userId:teamAnnouncementRecipients.userId,displayName:users.displayName,readAt:teamAnnouncementRecipients.readAt,acknowledgedAt:teamAnnouncementRecipients.acknowledgedAt})
        .from(teamAnnouncementRecipients).innerJoin(users,eq(users.id,teamAnnouncementRecipients.userId)).where(and(eq(teamAnnouncementRecipients.announcementId,id),eq(teamAnnouncementRecipients.deliveryRecipient,true)));
      return {tracked:true,recipients:rows.map(r=>({...r,readAt:r.readAt?.toISOString()??null,acknowledgedAt:r.acknowledgedAt?.toISOString()??null}))};
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }
  async createAnnouncement(userId:string,teamId:string,input:AnnouncementInput){
    input=announcementInput.parse(input);
    const id=await this.db.transaction(async tx=>{
      await this.lockTeams(tx,[teamId]);await this.access(userId,teamId,"WRITE",tx);
      const status=input.status??"SENT",audience=input.audience??"ALL";
      if(status==="ARCHIVED")throw errors.badRequest("ANNOUNCEMENT_STATUS_INVALID","Cannot create an archived announcement.");
      const scheduledAt=announcementPublication(status,input.scheduledAt?new Date(input.scheduledAt):null,this.now());
      const selectedRecipientIds=await this.validateAnnouncementAudience(tx,teamId,userId,audience,input.selectedRecipientIds??[]);
      const [row]=await tx.insert(teamAnnouncements).values({teamId,authorId:userId,title:input.title,body:input.body,
        category:input.category??"GENERAL",priority:input.priority??"NORMAL",status,pinned:input.pinned??false,
        requireAcknowledgment:input.requireAcknowledgment??false,notifyMembers:input.notifyMembers??true,audience,selectedRecipientIds,
        recipientSnapshot:true,scheduledAt,publishedAt:status==="SENT"?this.now():null,notificationPending:status==="SENT"&&(input.notifyMembers??true)}).returning();
      if(status==="SENT")await this.snapshotAnnouncement(tx,row!,audience!=="ALL");
      return row!.id;
    });
    // A committed outbox flag remains for the worker if this immediate attempt fails.
    await this.dispatchAnnouncementNotifications(id).catch(()=>{});
    return {id};
  }
  async updateAnnouncement(userId:string,teamId:string,id:string,input:AnnouncementInput){
    input=announcementInput.parse(input);
    await this.db.transaction(async tx=>{
      await this.lockTeams(tx,[teamId]);await this.access(userId,teamId,"WRITE",tx);
      const a=await this.announcementRecord(tx,teamId,id);
      const status=input.status??a.status,alreadySent=a.status==="SENT"||a.status==="ARCHIVED";
      const audience=input.audience??a.audience;
      if(alreadySent&&(!["SENT","ARCHIVED"].includes(status)||audience!==a.audience||
        input.selectedRecipientIds&&JSON.stringify([...input.selectedRecipientIds].sort())!==JSON.stringify([...a.selectedRecipientIds].sort())))
        throw errors.badRequest("ANNOUNCEMENT_STATUS_INVALID","Published recipients cannot change. Duplicate to send to another audience.");
      if(!alreadySent&&status==="ARCHIVED")throw errors.badRequest("ANNOUNCEMENT_STATUS_INVALID","Only published announcements can be archived.");
      const selectedRecipientIds=alreadySent?a.selectedRecipientIds:await this.validateAnnouncementAudience(tx,teamId,userId,audience,input.selectedRecipientIds??a.selectedRecipientIds);
      const scheduledAt=announcementPublication(status,input.scheduledAt?new Date(input.scheduledAt):a.scheduledAt,this.now());
      const newlySent=!alreadySent&&status==="SENT";
      const [row]=await tx.update(teamAnnouncements).set({title:input.title,body:input.body,category:input.category??a.category,
        priority:input.priority??a.priority,status,pinned:input.pinned??a.pinned,requireAcknowledgment:input.requireAcknowledgment??a.requireAcknowledgment,
        notifyMembers:input.notifyMembers??a.notifyMembers,audience,selectedRecipientIds,scheduledAt,
        publishedAt:newlySent?this.now():a.publishedAt,notificationPending:status==="SENT"&&(newlySent?(input.notifyMembers??a.notifyMembers):a.notificationPending),
        updatedAt:this.now()}).where(and(eq(teamAnnouncements.id,id),eq(teamAnnouncements.teamId,teamId))).returning();
      if(newlySent)await this.snapshotAnnouncement(tx,row!,audience!=="ALL");
      else if(alreadySent&&(a.title!==input.title||a.body!==input.body||input.requireAcknowledgment!==undefined&&input.requireAcknowledgment!==a.requireAcknowledgment))
        await tx.update(teamAnnouncementRecipients).set({readAt:null,acknowledgedAt:null}).where(eq(teamAnnouncementRecipients.announcementId,id));
    });
    await this.dispatchAnnouncementNotifications(id).catch(()=>{});
    return {updated:true};
  }
  async dispatchDueAnnouncements(){
    const due=await this.db.select({id:teamAnnouncements.id,teamId:teamAnnouncements.teamId}).from(teamAnnouncements)
      .where(and(eq(teamAnnouncements.status,"SCHEDULED"),lte(teamAnnouncements.scheduledAt,this.now()))).limit(30);
    for(const item of due){
      try{await this.db.transaction(async tx=>{
        await this.lockTeams(tx,[item.teamId]);const a=await this.announcementRecord(tx,item.teamId,item.id);
        if(a.status!=="SCHEDULED"||!a.scheduledAt||a.scheduledAt>this.now())return;
        await this.access(a.authorId,a.teamId,"WRITE",tx);
        const total=await this.snapshotAnnouncement(tx,a,false);
        if(!total&&a.audience!=="ALL"){await tx.update(teamAnnouncements).set({status:"DRAFT",scheduledAt:null,updatedAt:this.now()}).where(eq(teamAnnouncements.id,a.id));return;}
        await tx.update(teamAnnouncements).set({status:"SENT",publishedAt:this.now(),scheduledAt:null,notificationPending:a.notifyMembers,updatedAt:this.now()}).where(eq(teamAnnouncements.id,a.id));
      });}catch{/* Preserve the scheduled record for retry; authorization failures never publish. */}
    }
    await this.dispatchAnnouncementNotifications();
  }
  private async dispatchAnnouncementNotifications(id?:string){
    if(!this.notifications)return;
    const pending=await this.db.select().from(teamAnnouncements).where(and(eq(teamAnnouncements.status,"SENT"),eq(teamAnnouncements.notificationPending,true),id?eq(teamAnnouncements.id,id):undefined)).limit(30);
    for(const a of pending){
      const [team]=await this.db.select({name:teams.name}).from(teams).where(eq(teams.id,a.teamId)).limit(1);
      if(!team)continue;
      const active=new Set((await this.announcementRoster(this.db,a.teamId)).map(m=>m.userId));
      const rows=await this.db.select({userId:teamAnnouncementRecipients.userId}).from(teamAnnouncementRecipients).where(and(eq(teamAnnouncementRecipients.announcementId,a.id),eq(teamAnnouncementRecipients.deliveryRecipient,true)));
      await this.notifications.teamAnnouncement({teamId:a.teamId,announcementId:a.id,teamName:team.name,title:"New private team announcement",userIds:rows.map(r=>r.userId).filter(uid=>active.has(uid))});
      await this.db.update(teamAnnouncements).set({notificationPending:false}).where(and(eq(teamAnnouncements.id,a.id),eq(teamAnnouncements.status,"SENT")));
    }
  }
  async remindAnnouncement(userId:string,teamId:string,id:string){
    const result=await this.db.transaction(async tx=>{
      await this.lockTeams(tx,[teamId]);const team=await this.access(userId,teamId,"WRITE",tx);const a=await this.announcementRecord(tx,teamId,id);
      if(!a.recipientSnapshot||a.status!=="SENT")throw errors.badRequest("ANNOUNCEMENT_REMINDER_INVALID","Only tracked sent announcements can be reminded.");
      const now=this.now();
      if(a.lastRemindedAt&&now.getTime()-a.lastRemindedAt.getTime()<6*3600_000)throw errors.badRequest("ANNOUNCEMENT_REMINDER_LIMIT","Wait six hours before reminding again.");
      const members=new Set((await this.announcementRoster(tx,teamId)).map(m=>m.userId));
      const rows=await tx.select({userId:teamAnnouncementRecipients.userId}).from(teamAnnouncementRecipients)
        .where(and(eq(teamAnnouncementRecipients.announcementId,id),eq(teamAnnouncementRecipients.deliveryRecipient,true),isNull(teamAnnouncementRecipients.readAt)));
      const ids=rows.map(r=>r.userId).filter(uid=>members.has(uid));
      if(!ids.length)return {ids,teamName:team.name,now};
      await tx.update(teamAnnouncements).set({lastRemindedAt:now}).where(eq(teamAnnouncements.id,id));
      return {ids,teamName:team.name,now};
    });
    if(result.ids.length&&this.notifications)await this.notifications.teamAnnouncement({teamId,announcementId:id,teamName:result.teamName,title:"Private team announcement reminder",userIds:result.ids,reminderKey:result.now.toISOString()});
    return {recipientCount:result.ids.length};
  }
  async uploadAnnouncementAttachment(userId:string,teamId:string,id:string,filename:string,mimeType:string,bytes:Buffer){
    const file=validateAnnouncementAttachment(filename,mimeType,bytes);
    return this.db.transaction(async tx=>{
      await this.lockTeams(tx,[teamId]);await this.access(userId,teamId,"WRITE",tx);
      const a=await this.announcementRecord(tx,teamId,id);
      if(!["DRAFT","SCHEDULED"].includes(a.status))throw errors.badRequest("ANNOUNCEMENT_ATTACHMENT_LOCKED","Attachments can only change before publication.");
      await tx.insert(teamAnnouncementAttachments).values({announcementId:id,...file}).onConflictDoUpdate({target:teamAnnouncementAttachments.announcementId,set:{...file,createdAt:this.now()}});
      return {attachment:attachmentSummary(file)};
    });
  }
  async deleteAnnouncementAttachment(userId:string,teamId:string,id:string){
    return this.db.transaction(async tx=>{
      await this.lockTeams(tx,[teamId]);await this.access(userId,teamId,"WRITE",tx);
      const a=await this.announcementRecord(tx,teamId,id);
      if(!["DRAFT","SCHEDULED"].includes(a.status))throw errors.badRequest("ANNOUNCEMENT_ATTACHMENT_LOCKED","Attachments can only change before publication.");
      await tx.delete(teamAnnouncementAttachments).where(eq(teamAnnouncementAttachments.announcementId,id));
      return {deleted:true};
    });
  }
  async downloadAnnouncementAttachment(userId:string,teamId:string,id:string){
    return this.db.transaction(async tx=>{
      const team=await this.access(userId,teamId,"MEMBER",tx);
      const a=await this.announcementRecord(tx,teamId,id);
      if(team.managerUserId!==userId){
        if(a.status!=="SENT")throw errors.badRequest("ANNOUNCEMENT_NOT_FOUND","Announcement not found.");
        if(a.recipientSnapshot&&a.audience!=="ALL"){
          const [recipient]=await tx.select({userId:teamAnnouncementRecipients.userId}).from(teamAnnouncementRecipients).where(and(eq(teamAnnouncementRecipients.announcementId,id),eq(teamAnnouncementRecipients.userId,userId))).limit(1);
          if(!recipient)throw errors.forbidden("TEAM_ANNOUNCEMENT_RECIPIENT_REQUIRED","This announcement is not addressed to you.");
        }
      }
      const [file]=await tx.select().from(teamAnnouncementAttachments).where(eq(teamAnnouncementAttachments.announcementId,id)).limit(1);
      if(!file)throw errors.badRequest("ANNOUNCEMENT_ATTACHMENT_NOT_FOUND","Attachment not found.");
      return {attachment:{filename:file.filename,mimeType:file.mimeType,sizeBytes:file.sizeBytes,contentBase64:file.contentBase64}};
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }
  async deleteAnnouncement(userId:string,teamId:string,id:string){
    return this.db.transaction(async tx=>{
      await this.lockTeams(tx,[teamId]);await this.access(userId,teamId,"WRITE",tx);
      const [row]=await tx.delete(teamAnnouncements)
        .where(and(eq(teamAnnouncements.id,id),eq(teamAnnouncements.teamId,teamId)))
        .returning({id:teamAnnouncements.id});
      if(!row)throw errors.badRequest("ANNOUNCEMENT_NOT_FOUND","Announcement not found.");
      return {deleted:true};
    });
  }
  async createChallenge(userId:string,teamId:string,input:z.infer<typeof challengeInput>){
    input=challengeInput.parse(input);
    const id=await this.db.transaction(async tx=>{
      await this.lockTeams(tx,[teamId,input.toTeamId]);
      await this.access(userId,teamId,"WRITE",tx);
      assertFriendlyChallengeAllowed(teamId,input.toTeamId,new Date(input.proposedAt),this.now());
      await this.activeOpponent(tx,input.toTeamId);
      const pair=or(and(eq(teamFriendlyChallenges.fromTeamId,teamId),eq(teamFriendlyChallenges.toTeamId,input.toTeamId)),
        and(eq(teamFriendlyChallenges.fromTeamId,input.toTeamId),eq(teamFriendlyChallenges.toTeamId,teamId)));
      // The existing database constraint permits CANCELLED, not EXPIRED.
      // A cancellation recorded at/after the proposed time is presented as expired.
      await tx.update(teamFriendlyChallenges).set({status:"CANCELLED",respondedAt:this.now()})
        .where(and(pair,eq(teamFriendlyChallenges.status,"PENDING"),lte(teamFriendlyChallenges.proposedAt,this.now())));
      const [pending]=await tx.select({id:teamFriendlyChallenges.id}).from(teamFriendlyChallenges)
        .where(and(pair,eq(teamFriendlyChallenges.status,"PENDING"))).limit(1);
      if(pending)throw errors.conflict("CHALLENGE_ALREADY_PENDING","A challenge between these teams is already pending.");
      const [created]=await tx.insert(teamFriendlyChallenges).values({
        fromTeamId:teamId,toTeamId:input.toTeamId,proposedAt:new Date(input.proposedAt),
        venueName:input.venueName,message:input.message,
      }).returning({id:teamFriendlyChallenges.id});
      return created!.id;
    });
    await this.notifyChallenge(input.toTeamId,id,userId,"New friendly match challenge");
    return {id};
  }
  async answerChallenge(userId:string,teamId:string,id:string,decision:"ACCEPTED"|"DECLINED"){
    z.enum(["ACCEPTED","DECLINED"]).parse(decision);
    await this.access(userId,teamId,"WRITE");
    const [initial]=await this.db.select().from(teamFriendlyChallenges).where(and(eq(teamFriendlyChallenges.id,id),eq(teamFriendlyChallenges.toTeamId,teamId))).limit(1);
    if(!initial)throw errors.conflict("CHALLENGE_UNAVAILABLE","Challenge is not available.");
    const from=await this.db.transaction(async tx=>{
      await this.lockTeams(tx,[teamId,initial.fromTeamId]);await this.access(userId,teamId,"WRITE",tx);
      const [item]=await tx.select().from(teamFriendlyChallenges)
        .where(and(eq(teamFriendlyChallenges.id,id),eq(teamFriendlyChallenges.toTeamId,teamId))).limit(1);
      if(!item||item.status!=="PENDING"||item.proposedAt<=this.now())
        throw errors.conflict("CHALLENGE_UNAVAILABLE","Challenge is expired or already decided.");
      if(decision==="ACCEPTED"){
        await this.activeOpponent(tx,item.fromTeamId);
        const [conflict]=await tx.select({id:teamFriendlyChallenges.id}).from(teamFriendlyChallenges)
          .where(and(eq(teamFriendlyChallenges.status,"ACCEPTED"),eq(teamFriendlyChallenges.proposedAt,item.proposedAt),
            or(inArray(teamFriendlyChallenges.fromTeamId,[teamId,item.fromTeamId]),inArray(teamFriendlyChallenges.toTeamId,[teamId,item.fromTeamId])))).limit(1);
        if(conflict)throw errors.conflict("CHALLENGE_TIME_CONFLICT","One of the teams already has an accepted friendly at that time.");
        const participants=[teamId,item.fromTeamId];
        const [activity]=await tx.select({id:teamActivities.id}).from(teamActivities).where(and(inArray(teamActivities.teamId,participants),lte(teamActivities.startsAt,item.proposedAt),gt(teamActivities.endsAt,item.proposedAt))).limit(1);
        const [fixture]=await tx.select({id:competitionMatches.id}).from(competitionMatches).where(and(inArray(competitionMatches.status,["SCHEDULED","IN_PROGRESS"]),or(inArray(competitionMatches.homeTeamId,participants),inArray(competitionMatches.awayTeamId,participants)),lte(competitionMatches.startsAt,item.proposedAt),or(gt(competitionMatches.endsAt,item.proposedAt),and(isNull(competitionMatches.endsAt),eq(competitionMatches.startsAt,item.proposedAt))))).limit(1);
        if(activity||fixture)throw errors.conflict("CHALLENGE_TIME_CONFLICT","A participating team already has an activity or official match at that time.");
      }
      const [updated]=await tx.update(teamFriendlyChallenges).set({status:decision,respondedAt:this.now()})
        .where(and(eq(teamFriendlyChallenges.id,id),eq(teamFriendlyChallenges.toTeamId,teamId),
          eq(teamFriendlyChallenges.status,"PENDING"),gt(teamFriendlyChallenges.proposedAt,this.now()))).returning({id:teamFriendlyChallenges.id});
      if(!updated)throw errors.conflict("CHALLENGE_UNAVAILABLE","Challenge already handled.");
      return item.fromTeamId;
    });
    await this.notifyChallenge(from,id,userId,decision==="ACCEPTED"?"Friendly match challenge accepted":"Friendly match challenge declined");
    return {status:decision};
  }
  async cancelChallenge(userId:string,teamId:string,id:string){
    await this.access(userId,teamId,"WRITE");
    const [initial]=await this.db.select().from(teamFriendlyChallenges).where(and(eq(teamFriendlyChallenges.id,id),
      or(eq(teamFriendlyChallenges.fromTeamId,teamId),eq(teamFriendlyChallenges.toTeamId,teamId)))).limit(1);
    if(!initial)throw errors.conflict("CHALLENGE_UNAVAILABLE","This challenge cannot be cancelled.");
    const other=initial.fromTeamId===teamId?initial.toTeamId:initial.fromTeamId;
    await this.db.transaction(async tx=>{
      await this.lockTeams(tx,[teamId,other]);await this.access(userId,teamId,"WRITE",tx);
      const [item]=await tx.update(teamFriendlyChallenges).set({status:"CANCELLED",respondedAt:this.now()})
        .where(and(eq(teamFriendlyChallenges.id,id),gt(teamFriendlyChallenges.proposedAt,this.now()),
          or(and(eq(teamFriendlyChallenges.fromTeamId,teamId),inArray(teamFriendlyChallenges.status,["PENDING","ACCEPTED"])),
             and(eq(teamFriendlyChallenges.toTeamId,teamId),eq(teamFriendlyChallenges.status,"ACCEPTED")))))
        .returning({id:teamFriendlyChallenges.id});
      if(!item)throw errors.conflict("CHALLENGE_UNAVAILABLE","This challenge cannot be cancelled.");
    });
    await this.notifyChallenge(other,id,userId,"Friendly match challenge cancelled");
    return {status:"CANCELLED"};
  }
}
export function createTeamManagerPhase3Router(service:TeamManagerPhase3Service,tokens:TokenService){
  const router=Router(),auth=requireAuth(tokens);
  const limit=rateLimit({windowMs:60_000,limit:35,standardHeaders:"draft-8",legacyHeaders:false});
  const respond=(fn:(userId:string,teamId:string,req:Request)=>Promise<unknown>,status=200)=>
    async(req:Request,res:Response,next:NextFunction)=>{
      try{res.set("Cache-Control","no-store");res.status(status).json(await fn(req.auth!.userId,uuid.parse(req.params.teamId),req));}
      catch(error){next(error);}
    };
  router.get("/teams/:teamId/public-posts",async(req,res,next)=>{
    res.set("Cache-Control","no-store");
    try{
      const teamId=uuid.parse(req.params.teamId);
      const query=z.object({offset:z.coerce.number().int().min(0).max(1000).default(0),
        limit:z.coerce.number().int().min(1).max(50).default(20)}).parse(req.query);
      res.json(await service.publicPosts(teamId,query.offset,query.limit));
    }catch(error){next(error);}
  });
  router.get("/teams/:teamId/public-highlights",async(req,res,next)=>{
    res.set("Cache-Control","no-store");
    try{const query=z.object({playerId:uuid.optional()}).parse(req.query);
      res.json(await service.publicHighlights(uuid.parse(req.params.teamId),query.playerId));}
    catch(error){next(error);}
  });
  router.get("/teams/:teamId/manager/growth",auth,respond((u,t)=>service.workspace(u,t)));
  router.get("/teams/:teamId/manager/media-posts",auth,respond((u,t,r)=>service.managerMediaPosts(u,t,z.object({offset:z.coerce.number().int().min(0).max(100000).default(0),limit:z.coerce.number().int().min(1).max(50).default(24),filter:z.enum(["ALL","PHOTOS","TEXT"]).default("ALL"),q:z.string().trim().max(100).default(""),oldest:z.enum(["true","false"]).default("false").transform(v=>v==="true")}).parse(r.query))));
  router.post("/teams/:teamId/manager/posts",auth,limit,respond((u,t,r)=>service.createPost(u,t,postInput.parse(r.body)),201));
  router.put("/teams/:teamId/manager/posts/:id",auth,limit,
    respond((u,t,r)=>service.updatePost(u,t,uuid.parse(r.params.id),postInput.parse(r.body))));
  router.delete("/teams/:teamId/manager/posts/:id",auth,limit,
    respond((u,t,r)=>service.deletePost(u,t,uuid.parse(r.params.id))));
  router.get("/teams/:teamId/announcements",auth,respond((u,t)=>service.memberAnnouncements(u,t)));
  router.post("/teams/:teamId/announcements/:id/open",auth,limit,respond((u,t,r)=>service.openAnnouncement(u,t,uuid.parse(r.params.id),false)));
  router.post("/teams/:teamId/announcements/:id/acknowledge",auth,limit,respond((u,t,r)=>service.openAnnouncement(u,t,uuid.parse(r.params.id),true)));
  router.get("/teams/:teamId/manager/announcement-roster",auth,respond((u,t)=>service.managerAnnouncementRoster(u,t)));
  router.get("/teams/:teamId/announcements/:id/attachment",auth,limit,respond((u,t,r)=>service.downloadAnnouncementAttachment(u,t,uuid.parse(r.params.id))));
  router.post("/teams/:teamId/manager/announcements/:id/attachment",auth,limit,raw({type:["image/jpeg","image/png","application/pdf"],limit:"2mb"}),respond((u,t,r)=>{
    let filename:string;try{filename=decodeURIComponent(r.get("X-Attachment-Name")??"");}catch{throw errors.badRequest("ANNOUNCEMENT_ATTACHMENT_INVALID","Invalid attachment name.");}
    if(!Buffer.isBuffer(r.body))throw errors.badRequest("ANNOUNCEMENT_ATTACHMENT_INVALID","Choose a valid attachment.");
    return service.uploadAnnouncementAttachment(u,t,uuid.parse(r.params.id),filename,r.get("Content-Type")?.split(";")[0]?.toLowerCase()??"",r.body);
  }));
  router.delete("/teams/:teamId/manager/announcements/:id/attachment",auth,limit,respond((u,t,r)=>service.deleteAnnouncementAttachment(u,t,uuid.parse(r.params.id))));
  router.get("/teams/:teamId/manager/announcements/:id/receipts",auth,respond((u,t,r)=>service.announcementReceipts(u,t,uuid.parse(r.params.id))));
  router.post("/teams/:teamId/manager/announcements/:id/remind",auth,limit,respond((u,t,r)=>service.remindAnnouncement(u,t,uuid.parse(r.params.id))));
  router.post("/teams/:teamId/manager/announcements",auth,limit,
    respond((u,t,r)=>service.createAnnouncement(u,t,announcementInput.parse(r.body)),201));
  router.put("/teams/:teamId/manager/announcements/:id",auth,limit,
    respond((u,t,r)=>service.updateAnnouncement(u,t,uuid.parse(r.params.id),announcementInput.parse(r.body))));
  router.delete("/teams/:teamId/manager/announcements/:id",auth,limit,
    respond((u,t,r)=>service.deleteAnnouncement(u,t,uuid.parse(r.params.id))));
  router.post("/teams/:teamId/manager/challenges",auth,limit,
    respond((u,t,r)=>service.createChallenge(u,t,challengeInput.parse(r.body)),201));
  router.post("/teams/:teamId/manager/challenges/:id/decision",auth,limit,
    respond((u,t,r)=>service.answerChallenge(u,t,uuid.parse(r.params.id),challengeDecision.parse(r.body).decision)));
  router.post("/teams/:teamId/manager/challenges/:id/cancel",auth,limit,
    respond((u,t,r)=>service.cancelChallenge(u,t,uuid.parse(r.params.id))));
  return router;
}

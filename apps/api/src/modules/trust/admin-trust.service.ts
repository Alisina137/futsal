import type {Database} from "@leaguekick/database";
import {and,asc,desc,eq,gt,ilike,inArray,isNull,lt,or,sql} from "drizzle-orm";
import {
  auditLogs,communityReports,notificationDeliveries,notifications,
  platformAnnouncements,platformAnnouncementRecipients,
  socialPostComments,socialPosts,supportTicketEvents,supportTickets,
  userRoles,users,venuePosts,venuePromotions,venues,venueReviews,venueReviewDetails,
  bookings,teams,competitions,roleSubscriptions,teamExtraSubscriptions,sessions,teamMemberships,socialFollows,playerProfiles,notificationPreferences,socialPostLikes,socialPostCommentLikes,venueFollows,
  competitionAdminAssignments,
} from "@leaguekick/database";
import type {AdminPhase6Page,UserDto} from "@leaguekick/contracts";
import {errors} from "../../lib/errors.js";

type ModerationKind="POST"|"COMMENT"|"PROMOTION"|"REVIEW"|"USER";
type ReportTarget="USER"|"VENUE"|"POST"|"COMMENT"|"PROMOTION"|"REVIEW";
type ReportStatus="OPEN"|"REVIEWING"|"RESOLVED"|"DISMISSED";
type TicketState="OPEN"|"IN_PROGRESS"|"WAITING_FOR_USER"|"RESOLVED"|"CLOSED";
type TicketPriority="LOW"|"NORMAL"|"HIGH"|"URGENT";
type Audience="ALL"|"USER"|"ROLE"|"CITY";
const paging=(p:AdminPhase6Page)=>({limit:p.pageSize,offset:(p.page-1)*p.pageSize});
function okType(t:string, values:readonly string[]){
  if(!values.includes(t))throw errors.badRequest("INVALID_FILTER","Invalid filter value.");
}
function limitPage<T>(items:T[],total:number,p:AdminPhase6Page){
  return {items,total,page:p.page,pageSize:p.pageSize,hasMore:p.page*p.pageSize<total};
}
function conflict(e:unknown){
  const v=e as {code?:string;cause?:{code?:string}};
  return v?.code==="23505"||v?.cause?.code==="23505";
}
export class AdminTrustService{
  constructor(private readonly db:Database,private readonly now:()=>Date=()=>new Date()){}

  private async lockAdmin(tx:Pick<Database,"select">,actor:string){
    const [account]=await tx.select({status:users.status}).from(users).where(eq(users.id,actor)).for("update").limit(1);
    const [grant]=await tx.select({id:userRoles.userId}).from(userRoles).where(and(eq(userRoles.userId,actor),eq(userRoles.role,"PLATFORM_ADMIN"))).for("share").limit(1);
    if(account?.status!=="ACTIVE"||!grant)throw errors.forbidden("ADMIN_ACCESS_REVOKED","Administrator privileges have been revoked.");
  }
  private async lockActiveUser(tx:Pick<Database,"select">,actor:string){
    const [account]=await tx.select({status:users.status}).from(users).where(eq(users.id,actor)).for("update").limit(1);
    if(account?.status!=="ACTIVE")throw errors.forbidden("ACCOUNT_UNAVAILABLE","An active account is required.");
  }
  /** Bounded moderation inventory: image URLs, post body, comments and discounts.
   * Private content stays exclusively in this PLATFORM_ADMIN-guarded endpoint. */
  async moderation(p:AdminPhase6Page){
    return this.db.transaction(tx=>new AdminTrustService(tx as unknown as Database,this.now).moderationSnapshot(p),{isolationLevel:"repeatable read",accessMode:"read only"});
  }
  private async moderationSnapshot(p:AdminPhase6Page){
    if(p.kind)okType(p.kind,["POST","COMMENT","PROMOTION","REVIEW"]);
    const ready=(await this.db.execute(sql`select to_regclass('public.venue_review_details') is not null as ready`)).rows[0]?.ready===true;
    if(p.status)okType(p.status,["PUBLISHED","UNPUBLISHED","HIDDEN","ACTIVE","CLOSED","EXPIRED"]);
    const condition=sql.join([
      sql`true`,p.kind?sql`kind=${p.kind}`:sql`true`,
      p.status?sql`status=${p.status}`:sql`true`,
      p.q?sql`(body ILIKE ${"%"+p.q+"%"} OR author ILIKE ${"%"+p.q+"%"})`:sql`true`,
    ],sql` AND `);
    const base=sql`WITH moderation_items AS (
      SELECT sp.id,'POST'::text kind,sp.body::text body,sp.image_url::text "imageUrl",
        sp.status::text status,u.display_name::text author,sp.created_by_user_id "authorUserId",
        sp.created_at "createdAt"
      FROM social_posts sp INNER JOIN users u ON u.id=sp.created_by_user_id
      UNION ALL
      SELECT c.id,'COMMENT',c.body,NULL::text,
        CASE WHEN c.hidden_at IS NULL THEN 'PUBLISHED' ELSE 'HIDDEN' END,
        u.display_name,c.user_id,c.created_at
      FROM social_post_comments c INNER JOIN users u ON u.id=c.user_id
      UNION ALL
      SELECT pr.id,'PROMOTION',pr.title::text, NULL::text,pr.status::text,
        v.name::text,pr.created_by_user_id,pr.created_at
      FROM venue_promotions pr INNER JOIN venues v ON v.id=pr.venue_id
      ${ready?sql`UNION ALL SELECT r.id,'REVIEW',concat(r.rating,'/5 · ',r.body,case when d.owner_reply is not null then concat(' · Owner reply: ',d.owner_reply) else '' end),NULL::text,case when d.hidden_at is null then 'PUBLISHED' else 'HIDDEN' end,u.display_name,r.user_id,r.created_at FROM venue_reviews r INNER JOIN users u ON u.id=r.user_id LEFT JOIN venue_review_details d ON d.review_id=r.id`:sql``}
    )`;
    const [rows,totals]=await Promise.all([
      this.db.execute(sql`${base} SELECT * FROM moderation_items WHERE ${condition}
        ORDER BY "createdAt" DESC,id DESC LIMIT ${p.pageSize} OFFSET ${paging(p).offset}`),
      this.db.execute(sql`${base} SELECT count(*)::int total FROM moderation_items WHERE ${condition}`),
    ]);
    return limitPage(rows.rows,Number(totals.rows[0]?.total??0),p);
  }
  async moderate(actor:string,kind:ModerationKind,id:string,action:"HIDE"|"CLOSE"|"WARN",reason:string){
    const now=this.now();
    await this.db.transaction(async tx=>{
      await this.lockAdmin(tx,actor);
      if(kind==="USER"&&action==="WARN"){
        const [target]=await tx.select({id:users.id,status:users.status}).from(users)
          .where(eq(users.id,id)).for("update").limit(1);
        if(!target||target.status!=="ACTIVE")
          throw errors.badRequest("USER_NOT_FOUND","Only active users can be warned.");
        // Account warnings are direct, deduplicated in-app notices, never role changes.
        const [notice]=await tx.insert(notifications).values({
          userId:id,type:"ADMIN_ANNOUNCEMENT",title:"Account notice",body:reason,
          deepLink:"/support",dedupeKey:"admin-warning:"+actor+":"+id+":"+now.getTime(),
          data:{moderation:true,action:"WARN"},createdAt:now,
        }).onConflictDoNothing().returning({id:notifications.id});
        if(!notice)throw errors.conflict("WARNING_ALREADY_SENT","This warning was already recorded.");
        await tx.insert(notificationDeliveries).values({
          notificationId:notice.id,channel:"IN_APP",status:"SENT",
          attempts:1,lastAttemptAt:now,
        }).onConflictDoNothing();
      }else if(kind==="POST"&&action==="HIDE"){
        const [post]=await tx.select().from(socialPosts)
          .where(eq(socialPosts.id,id)).for("update").limit(1);
        if(!post)throw errors.badRequest("POST_NOT_FOUND","Post not found.");
        if(post.status!=="PUBLISHED")throw errors.conflict("ALREADY_HIDDEN","Post is not published.");
        await tx.update(socialPosts).set({status:"UNPUBLISHED",unpublishedAt:now,updatedAt:now})
          .where(eq(socialPosts.id,id));
        if(post.legacyVenuePostId)await tx.update(venuePosts).set({
          status:"UNPUBLISHED",unpublishedAt:now,updatedAt:now,
        }).where(eq(venuePosts.id,post.legacyVenuePostId));
      }else if(kind==="COMMENT"&&action==="HIDE"){
        const [comment]=await tx.select().from(socialPostComments)
          .where(eq(socialPostComments.id,id)).for("update").limit(1);
        if(!comment)throw errors.badRequest("COMMENT_NOT_FOUND","Comment not found.");
        if(comment.hiddenAt)throw errors.conflict("ALREADY_HIDDEN","Comment is hidden.");
        await tx.update(socialPostComments).set({hiddenAt:now}).where(eq(socialPostComments.id,id));
      }else if(kind==="REVIEW"&&action==="HIDE"){
        const [review]=await tx.select().from(venueReviews).where(eq(venueReviews.id,id)).for("update").limit(1);
        if(!review)throw errors.badRequest("REVIEW_NOT_FOUND","Review not found.");
        const [detail]=await tx.select().from(venueReviewDetails).where(eq(venueReviewDetails.reviewId,id));
        if(detail?.hiddenAt)throw errors.conflict("ALREADY_HIDDEN","Review is hidden.");
        await tx.insert(venueReviewDetails).values({reviewId:id,hiddenAt:now}).onConflictDoUpdate({target:venueReviewDetails.reviewId,set:{hiddenAt:now}});
      }else if(kind==="PROMOTION"&&action==="CLOSE"){
        const [promotion]=await tx.select().from(venuePromotions)
          .where(eq(venuePromotions.id,id)).for("update").limit(1);
        if(!promotion)throw errors.badRequest("PROMOTION_NOT_FOUND","Promotion not found.");
        if(promotion.status!=="ACTIVE")throw errors.conflict("PROMOTION_INACTIVE","Promotion is not active.");
        await tx.update(venuePromotions).set({status:"CLOSED",closedAt:now,
          closeReason:"ADMIN_MODERATION",updatedAt:now}).where(eq(venuePromotions.id,id));
      }else throw errors.badRequest("INVALID_MODERATION_ACTION","This action is not allowed on that target.");
      await tx.insert(auditLogs).values({actorUserId:actor,
        action:"ADMIN_MODERATION_"+action,targetType:kind,targetId:id,
        metadata:{reason},createdAt:now});
    });
  }
  private async targetExists(kind:ReportTarget,id:string,actor:string){
    const visiblePost=and(eq(socialPosts.status,"PUBLISHED"),or(eq(socialPosts.visibility,"PUBLIC"),and(eq(socialPosts.visibility,"FOLLOWERS"),sql`exists(select 1 from ${socialFollows} where ${socialFollows.userId}=${actor} and ${socialFollows.entityType}=${socialPosts.entityType} and ${socialFollows.entityId}=${socialPosts.entityId})`)),sql`((social_posts.entity_type=\'USER\' and exists(select 1 from users u where u.id=social_posts.entity_id and u.status=\'ACTIVE\')) or (social_posts.entity_type=\'VENUE\' and exists(select 1 from venues v where v.id=social_posts.entity_id and v.status=\'ACTIVE\')) or (social_posts.entity_type=\'TEAM\' and exists(select 1 from teams t where t.id=social_posts.entity_id and t.status=\'ACTIVE\' and (t.offline_venue_id is null or t.claimed_at is not null))) or (social_posts.entity_type=\'COMPETITION\' and exists(select 1 from competitions c where c.id=social_posts.entity_id and c.published=true)))`);
    if(kind==="REVIEW"&&(await this.db.execute(sql`select to_regclass('public.venue_review_details') is not null as ready`)).rows[0]?.ready!==true)return false;
    if(kind==="REVIEW")return (await this.db.select({id:venueReviews.id}).from(venueReviews).leftJoin(venueReviewDetails,eq(venueReviewDetails.reviewId,venueReviews.id)).where(and(eq(venueReviews.id,id),isNull(venueReviewDetails.hiddenAt))).limit(1)).length>0;
    if(kind==="USER")return (await this.db.select({id:users.id}).from(users).where(eq(users.id,id)).limit(1)).length>0;
    if(kind==="VENUE")return (await this.db.select({id:venues.id}).from(venues).where(eq(venues.id,id)).limit(1)).length>0;
    if(kind==="POST")return (await this.db.select({id:socialPosts.id}).from(socialPosts).where(and(eq(socialPosts.id,id),visiblePost)).limit(1)).length>0;
    if(kind==="COMMENT")return (await this.db.select({id:socialPostComments.id}).from(socialPostComments).innerJoin(socialPosts,eq(socialPosts.id,socialPostComments.postId)).where(and(eq(socialPostComments.id,id),isNull(socialPostComments.hiddenAt),visiblePost)).limit(1)).length>0;
    return (await this.db.select({id:venuePromotions.id}).from(venuePromotions).where(eq(venuePromotions.id,id)).limit(1)).length>0;
  }
  async submitReport(actor:string,input:{targetType:ReportTarget;targetId:string;category:string;description:string}){
    try{
      return await this.db.transaction(async tx=>{
      await this.lockActiveUser(tx,actor);
      const scoped=new AdminTrustService(tx as unknown as Database,this.now);
      if(!await scoped.targetExists(input.targetType,input.targetId,actor))throw errors.badRequest("TARGET_NOT_FOUND","Reported record not found.");
      const [row]=await tx.insert(communityReports).values({
        reporterUserId:actor,...input,createdAt:this.now(),updatedAt:this.now(),
      }).returning({id:communityReports.id});
      return {id:row!.id,status:"OPEN"};
      });
    }catch(e){if(conflict(e))throw errors.conflict("REPORT_EXISTS","You have an open report for this item.");throw e;}
  }
  async reports(p:AdminPhase6Page){
    return this.db.transaction(tx=>new AdminTrustService(tx as unknown as Database,this.now).reportsSnapshot(p),{isolationLevel:"repeatable read",accessMode:"read only"});
  }
  private async reportsSnapshot(p:AdminPhase6Page){
    if(p.status)okType(p.status,["OPEN","REVIEWING","RESOLVED","DISMISSED"]);
    if(p.kind)okType(p.kind,["USER","VENUE","POST","COMMENT","PROMOTION","REVIEW"]);
    const where=and(p.status?eq(communityReports.status,p.status):undefined,
      p.kind?eq(communityReports.targetType,p.kind):undefined,
      p.q?or(ilike(communityReports.description,`%${p.q}%`),sql`cast(${communityReports.id} as text) ilike ${"%"+p.q+"%"}`,sql`cast(${communityReports.targetId} as text) ilike ${"%"+p.q+"%"}`):undefined);
    const [rows,totals]=await Promise.all([
      this.db.select().from(communityReports).where(where)
        .orderBy(desc(communityReports.createdAt),desc(communityReports.id))
        .limit(p.pageSize).offset(paging(p).offset),
      this.db.select({total:sql<number>`count(*)::int`}).from(communityReports).where(where),
    ]);
    return limitPage(rows,Number(totals[0]?.total??0),p);
  }
  async myReports(actor:string,p:AdminPhase6Page){
    return this.db.transaction(async tx=>{
      const where=eq(communityReports.reporterUserId,actor);
      const items=await tx.select({id:communityReports.id,targetType:communityReports.targetType,targetId:communityReports.targetId,category:communityReports.category,description:communityReports.description,status:communityReports.status,createdAt:communityReports.createdAt,updatedAt:communityReports.updatedAt}).from(communityReports).where(where).orderBy(desc(communityReports.createdAt),desc(communityReports.id)).limit(p.pageSize).offset(paging(p).offset);
      const [total]=await tx.select({n:sql<number>`count(*)::int`}).from(communityReports).where(where);
      return limitPage(items,total?.n??0,p);
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }
  async reviewReport(actor:string,id:string,status:Exclude<ReportStatus,"OPEN">,note:string,expectedUpdatedAt?:string){
    let now=this.now();
    return this.db.transaction(async tx=>{
      await this.lockAdmin(tx,actor);
      const [r]=await tx.select().from(communityReports)
        .where(eq(communityReports.id,id)).for("update").limit(1);
      if(!r)throw errors.badRequest("REPORT_NOT_FOUND","Report not found.");
      if(r.status==="RESOLVED"||r.status==="DISMISSED")
        throw errors.conflict("REPORT_CLOSED","Closed reports cannot be reopened.");
      if(expectedUpdatedAt&&Date.parse(expectedUpdatedAt)!==r.updatedAt.getTime())throw errors.conflict("REPORT_STALE","Report changed. Refresh before reviewing.");
      now=new Date(Math.max(now.getTime(),r.updatedAt.getTime()+1));
      if(status==="REVIEWING"&&r.status==="REVIEWING")
        throw errors.conflict("REPORT_UNCHANGED","Report is already being reviewed.");
      const [updated]=await tx.update(communityReports).set({
        status,resolutionNote:note,reviewedByUserId:actor,updatedAt:now,
      }).where(eq(communityReports.id,id)).returning();
      await tx.insert(auditLogs).values({
        actorUserId:actor,action:"ADMIN_REPORT_"+status,targetType:r.targetType,
        targetId:r.targetId,metadata:{reportId:id,reason:note,previousStatus:r.status},createdAt:now});
      return updated!;
    });
  }
  async privacyStatus(actor:string){
    const now=this.now();
    const [future,ownedVenue,ownedTeam,paid,extraPaid,roles,activeSessions,requests,assignments]=await Promise.all([
      this.db.select({id:bookings.id}).from(bookings).where(and(eq(bookings.playerUserId,actor),inArray(bookings.status,["PENDING","CONFIRMED"]),gt(bookings.endsAt,now))).limit(1),
      this.db.select({id:venues.id}).from(venues).where(eq(venues.ownerUserId,actor)).limit(1),
      this.db.select({id:teams.id}).from(teams).where(and(eq(teams.managerUserId,actor),eq(teams.status,"ACTIVE"))).limit(1),
      this.db.select({role:roleSubscriptions.role}).from(roleSubscriptions).where(and(eq(roleSubscriptions.userId,actor),eq(roleSubscriptions.status,"ACTIVE"),gt(roleSubscriptions.activeUntil,now))).limit(1),
      this.db.select({id:teamExtraSubscriptions.id}).from(teamExtraSubscriptions).where(and(eq(teamExtraSubscriptions.userId,actor),eq(teamExtraSubscriptions.status,"ACTIVE"),gt(teamExtraSubscriptions.activeUntil,now))).limit(1),
      this.db.select({role:userRoles.role}).from(userRoles).where(and(eq(userRoles.userId,actor),eq(userRoles.role,"PLATFORM_ADMIN"))).limit(1),
      this.db.select({id:sessions.id,deviceLabel:sessions.deviceLabel,lastSeenAt:sessions.lastSeenAt,expiresAt:sessions.expiresAt}).from(sessions).where(and(eq(sessions.userId,actor),isNull(sessions.revokedAt),gt(sessions.expiresAt,now))).orderBy(desc(sessions.lastSeenAt)).limit(100),
      this.db.select({id:supportTickets.id,status:supportTickets.status,createdAt:supportTickets.createdAt}).from(supportTickets).innerJoin(supportTicketEvents,and(eq(supportTicketEvents.ticketId,supportTickets.id),eq(supportTicketEvents.action,"PRIVACY_IDENTITY_VERIFIED"))).where(and(eq(supportTickets.requesterUserId,actor),eq(supportTickets.subject,"Verified account deletion request"))).orderBy(desc(supportTickets.createdAt)).limit(1),
      this.db.select({id:competitionAdminAssignments.competitionId}).from(competitionAdminAssignments).where(eq(competitionAdminAssignments.userId,actor)).limit(1),
    ]);
    const blockers:string[]=[];
    if(future.length)blockers.push("ACTIVE_BOOKINGS");
    if(ownedVenue.length||ownedTeam.length)blockers.push("OWNERSHIP");
    if(paid.length||extraPaid.length)blockers.push("ACTIVE_SUBSCRIPTION");
    if(roles.length||assignments.length)blockers.push("ADMIN_ROLE");
    return {blockers,sessions:activeSessions,deletionRequest:requests[0]??null};
  }

  async privacyExport(actor:string,user:UserDto){
    if(actor!==user.id)throw errors.forbidden("PRIVACY_ACCESS_DENIED","You cannot export another account.");
    // Explicit projection: never export credentials, tokens, payment references,
    // private contact details of other people or internal moderation notes.
    const limit=501;
    const [bookingRows,posts,comments,follows,venueFollowRows,likes,commentLikes,memberships,player,preferences,subscriptions,tickets,sessionRows]=await Promise.all([
      this.db.select({id:bookings.id,venueId:bookings.venueId,areaId:bookings.areaId,status:bookings.status,startsAt:bookings.startsAt,endsAt:bookings.endsAt,priceAfn:bookings.priceAfn,currency:bookings.currency,createdAt:bookings.createdAt}).from(bookings).where(eq(bookings.playerUserId,actor)).orderBy(desc(bookings.createdAt)).limit(limit),
      this.db.select({id:socialPosts.id,body:socialPosts.body,status:socialPosts.status,visibility:socialPosts.visibility,createdAt:socialPosts.createdAt}).from(socialPosts).where(and(eq(socialPosts.createdByUserId,actor),eq(socialPosts.entityType,"USER"),eq(socialPosts.entityId,actor))).orderBy(desc(socialPosts.createdAt)).limit(limit),
      this.db.select({id:socialPostComments.id,postId:socialPostComments.postId,body:socialPostComments.body,createdAt:socialPostComments.createdAt}).from(socialPostComments).where(eq(socialPostComments.userId,actor)).orderBy(desc(socialPostComments.createdAt)).limit(limit),
      this.db.select().from(socialFollows).where(eq(socialFollows.userId,actor)).orderBy(desc(socialFollows.createdAt)).limit(limit),
      this.db.select().from(venueFollows).where(eq(venueFollows.userId,actor)).orderBy(desc(venueFollows.createdAt)).limit(limit),
      this.db.select().from(socialPostLikes).where(eq(socialPostLikes.userId,actor)).limit(limit),
      this.db.select().from(socialPostCommentLikes).where(eq(socialPostCommentLikes.userId,actor)).limit(limit),
      this.db.select().from(teamMemberships).where(eq(teamMemberships.userId,actor)).limit(limit),
      this.db.select({userId:playerProfiles.userId,publicDisplayName:playerProfiles.publicDisplayName,position:playerProfiles.position,visibility:playerProfiles.visibility,createdAt:playerProfiles.createdAt,updatedAt:playerProfiles.updatedAt}).from(playerProfiles).where(eq(playerProfiles.userId,actor)).limit(1),
      this.db.select().from(notificationPreferences).where(eq(notificationPreferences.userId,actor)).limit(1),
      this.db.select({role:roleSubscriptions.role,status:roleSubscriptions.status,monthlyPriceAfn:roleSubscriptions.monthlyPriceAfn,requestedAt:roleSubscriptions.requestedAt,activeUntil:roleSubscriptions.activeUntil}).from(roleSubscriptions).where(eq(roleSubscriptions.userId,actor)).limit(limit),
      this.db.select({id:supportTickets.id,category:supportTickets.category,subject:supportTickets.subject,description:supportTickets.description,status:supportTickets.status,createdAt:supportTickets.createdAt}).from(supportTickets).where(eq(supportTickets.requesterUserId,actor)).orderBy(desc(supportTickets.createdAt)).limit(limit),
      this.db.select({id:sessions.id,deviceLabel:sessions.deviceLabel,createdAt:sessions.createdAt,lastSeenAt:sessions.lastSeenAt,expiresAt:sessions.expiresAt,revokedAt:sessions.revokedAt}).from(sessions).where(eq(sessions.userId,actor)).orderBy(desc(sessions.createdAt)).limit(limit),
    ]);
    const sections={bookings:bookingRows,posts,comments,follows,venueFollows:venueFollowRows,likes,commentLikes,memberships,playerProfile:player,notificationPreferences:preferences,subscriptions,supportTickets:tickets,sessions:sessionRows};
    return {version:1,exportedAt:this.now().toISOString(),profile:{id:user.id,displayName:user.displayName,username:user.username,phone:user.phone,email:user.email,emailVerified:user.emailVerified,age:user.age,city:user.city,bio:user.bio,defaultLatitude:user.defaultLatitude,defaultLongitude:user.defaultLongitude,preferredLanguage:user.preferredLanguage,roles:user.roles,status:user.status,profileImageUrl:null},sections:Object.fromEntries(Object.entries(sections).map(([key,rows])=>[key,rows.slice(0,500)])),truncatedSections:Object.entries(sections).filter(([,rows])=>rows.length>500).map(([key])=>key),scope:"Account data snapshot; media, complete support history and operational records require a support request."};
  }

  async requestPrivacyDeletion(actor:string){
    const status=await this.privacyStatus(actor);
    if(status.blockers.length)throw errors.conflict("PRIVACY_DELETION_BLOCKED","Resolve account obligations before requesting deletion.",{blockers:status.blockers});
    const now=this.now();
    return this.db.transaction(async tx=>{
      const [user]=await tx.select({id:users.id,status:users.status,emailVerifiedAt:users.emailVerifiedAt}).from(users).where(eq(users.id,actor)).for("update").limit(1);
      if(!user||user.status!=="ACTIVE"||!user.emailVerifiedAt)throw errors.forbidden("EMAIL_VERIFICATION_REQUIRED","An active verified account is required.");
      const [prior]=await tx.select({id:supportTickets.id,status:supportTickets.status}).from(supportTickets).innerJoin(supportTicketEvents,and(eq(supportTicketEvents.ticketId,supportTickets.id),eq(supportTicketEvents.action,"PRIVACY_IDENTITY_VERIFIED"))).where(and(eq(supportTickets.requesterUserId,actor),eq(supportTickets.subject,"Verified account deletion request"),inArray(supportTickets.status,["OPEN","IN_PROGRESS","WAITING_FOR_USER"]))).limit(1);
      if(prior)return prior;
      const [ticket]=await tx.insert(supportTickets).values({requesterUserId:actor,category:"ACCOUNT",subject:"Verified account deletion request",description:"Identity checked by current password and verified email. Operator must recheck obligations and apply approved retention/deletion policy before fulfilment.",createdAt:now,updatedAt:now}).returning({id:supportTickets.id,status:supportTickets.status});
      await tx.insert(supportTicketEvents).values([{ticketId:ticket!.id,actorUserId:actor,action:"CREATED",note:"Account deletion requested. Review progress in Support.",nextStatus:"OPEN",createdAt:now},{ticketId:ticket!.id,actorUserId:actor,action:"PRIVACY_IDENTITY_VERIFIED",visibility:"INTERNAL",note:"Current password and verified email checked by server.",nextStatus:"OPEN",createdAt:now}]);
      return ticket!;
    });
  }

  async revokePrivacySessions(actor:string){
    const now=this.now();
    await this.db.transaction(async tx=>{
      await tx.update(users).set({sessionsRevokedAt:now,updatedAt:now}).where(eq(users.id,actor));
      await tx.update(sessions).set({revokedAt:now,lastSeenAt:now}).where(and(eq(sessions.userId,actor),isNull(sessions.revokedAt)));
      await tx.insert(auditLogs).values({actorUserId:actor,action:"USER_SESSIONS_REVOKED",targetType:"USER",targetId:actor,metadata:{reason:"Self-service security action"},createdAt:now});
    });
  }

  async createTicket(actor:string,input:{category:string;subject:string;description:string}){
    const now=this.now();
    return this.db.transaction(async tx=>{
      await this.lockActiveUser(tx,actor);
      const [row]=await tx.insert(supportTickets).values({
        requesterUserId:actor,...input,createdAt:now,updatedAt:now,
      }).returning();
      await tx.insert(supportTicketEvents).values({
        ticketId:row!.id,actorUserId:actor,action:"CREATED",
        note:input.description,nextStatus:"OPEN",createdAt:now,
      });
      return row!;
    });
  }
  async tickets(p:AdminPhase6Page,requesterId?:string){
    return this.db.transaction(tx=>new AdminTrustService(tx as unknown as Database,this.now).ticketsSnapshot(p,requesterId),{isolationLevel:"repeatable read",accessMode:"read only"});
  }
  private async ticketsSnapshot(p:AdminPhase6Page,requesterId?:string){
    if(p.status)okType(p.status,["OPEN","IN_PROGRESS","WAITING_FOR_USER","RESOLVED","CLOSED"]);
    if(p.kind)okType(p.kind,["TECHNICAL","BOOKINGS","PAYMENTS","ACCOUNT","SAFETY","OTHER"]);
    const where=and(requesterId?eq(supportTickets.requesterUserId,requesterId):undefined,
      p.status?eq(supportTickets.status,p.status):undefined,
      p.kind?eq(supportTickets.category,p.kind):undefined,
      p.q?or(ilike(supportTickets.subject,`%${p.q}%`),sql`cast(${supportTickets.id} as text) ilike ${"%"+p.q+"%"}`):undefined);
    const [rows,count]=await Promise.all([
      this.db.select().from(supportTickets).where(where)
        .orderBy(desc(supportTickets.updatedAt),desc(supportTickets.id))
        .limit(p.pageSize).offset(paging(p).offset),
      this.db.select({total:sql<number>`count(*)::int`}).from(supportTickets).where(where),
    ]);
    return limitPage(requesterId?rows.map(row=>({...row,assignedToUserId:null})):rows,Number(count[0]?.total??0),p);
  }
  async ticketDetail(id:string,viewerId:string,admin:boolean,eventPage=1){
    return this.db.transaction(async tx=>{
    const [ticket]=await tx.select().from(supportTickets)
      .where(eq(supportTickets.id,id)).limit(1);
    if(!ticket||(!admin&&ticket.requesterUserId!==viewerId))
      throw errors.badRequest("TICKET_NOT_FOUND","Support ticket not found.");
    const where=and(eq(supportTicketEvents.ticketId,id),admin?undefined:eq(supportTicketEvents.visibility,"PUBLIC"));
    const events=await tx.select().from(supportTicketEvents).where(where)
      .orderBy(desc(supportTicketEvents.createdAt),desc(supportTicketEvents.id)).limit(50).offset((eventPage-1)*50);
    const [count]=await tx.select({n:sql<number>`count(*)::int`}).from(supportTicketEvents).where(where);
    return {ticket:admin?ticket:{...ticket,assignedToUserId:null},events:events.reverse().map(e=>admin?e:{...e,actorUserId:e.actorUserId===viewerId?viewerId:null}),eventPage,eventTotal:count?.n??0,hasOlderEvents:eventPage*50<(count?.n??0)};
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }
  async replyTicket(actor:string,id:string,note:string,isAdmin=false){
    let now=this.now();
    return this.db.transaction(async tx=>{
      if(isAdmin)await this.lockAdmin(tx,actor);else await this.lockActiveUser(tx,actor);
      const [t]=await tx.select().from(supportTickets).where(eq(supportTickets.id,id)).for("update").limit(1);
      if(!t||(!isAdmin&&t.requesterUserId!==actor))
        throw errors.badRequest("TICKET_NOT_FOUND","Support ticket not found.");
      if(t.status==="CLOSED")throw errors.conflict("TICKET_CLOSED","Closed tickets cannot be replied to.");
      now=new Date(Math.max(now.getTime(),t.updatedAt.getTime()+1));
      const next:TicketState=!isAdmin&&["WAITING_FOR_USER","RESOLVED"].includes(t.status)
        ?"IN_PROGRESS":t.status as TicketState;
      await tx.update(supportTickets).set({status:next,updatedAt:now}).where(eq(supportTickets.id,id));
      await tx.insert(supportTicketEvents).values({ticketId:id,actorUserId:actor,
        action:"REPLY",visibility:"PUBLIC",note,previousStatus:t.status,nextStatus:next,createdAt:now});
      if(isAdmin)await tx.insert(auditLogs).values({actorUserId:actor,action:"SUPPORT_TICKET_REPLIED",targetType:"SUPPORT_TICKET",targetId:id,metadata:{previousStatus:t.status,nextStatus:next},createdAt:now});
      return {updated:true};
    });
  }
  async updateTicket(actor:string,id:string,input:{
    status:TicketState;priority:TicketPriority;assignedToUserId:string|null;note:string;expectedUpdatedAt?:string|undefined;
  }){
    let now=this.now();
    return this.db.transaction(async tx=>{
      await this.lockAdmin(tx,actor);
      const [prior]=await tx.select().from(supportTickets).where(eq(supportTickets.id,id))
        .for("update").limit(1);
      if(!prior)throw errors.badRequest("TICKET_NOT_FOUND","Support ticket not found.");
      if(prior.status==="CLOSED")throw errors.conflict("TICKET_CLOSED","Closed tickets are immutable.");
      // Identity-verified deletion is not a generic ticket resolution. No approved destructive fulfillment exists yet.
      if(input.status==="RESOLVED"||input.status==="CLOSED"){
        const [verified]=await tx.select({id:supportTicketEvents.id}).from(supportTicketEvents).where(and(eq(supportTicketEvents.ticketId,id),eq(supportTicketEvents.action,"PRIVACY_IDENTITY_VERIFIED"))).limit(1);
        if(verified)throw errors.conflict("PRIVACY_FULFILLMENT_REVIEW_REQUIRED","Verified deletion requests require an approved privacy fulfillment procedure before closure.");
      }
      if(input.expectedUpdatedAt&&Date.parse(input.expectedUpdatedAt)!==prior.updatedAt.getTime())throw errors.conflict("TICKET_STALE","Ticket changed. Refresh before editing.");
      now=new Date(Math.max(now.getTime(),prior.updatedAt.getTime()+1));
      if(input.status==="OPEN"&&prior.status!=="OPEN")
        throw errors.conflict("INVALID_TICKET_TRANSITION","Tickets cannot return to Open.");
      if(input.status==="WAITING_FOR_USER"&&!["IN_PROGRESS","WAITING_FOR_USER"].includes(prior.status))
        throw errors.conflict("INVALID_TICKET_TRANSITION","Ticket must be in progress first.");
      if(input.status==="CLOSED"&&prior.status!=="RESOLVED")
        throw errors.conflict("INVALID_TICKET_TRANSITION","Resolve a ticket before closing it.");
      if(input.assignedToUserId){
        const [assigned]=await tx.select({id:userRoles.userId}).from(userRoles)
          .innerJoin(users,eq(users.id,userRoles.userId))
          .where(and(eq(userRoles.userId,input.assignedToUserId),
            eq(userRoles.role,"PLATFORM_ADMIN"),eq(users.status,"ACTIVE"))).for("share").limit(1);
        if(!assigned)throw errors.badRequest("ASSIGNEE_NOT_ADMIN","Assignee must be a platform administrator.");
      }
      const [updated]=await tx.update(supportTickets).set({
        status:input.status,priority:input.priority,assignedToUserId:input.assignedToUserId,
        updatedAt:now,closedAt:input.status==="CLOSED"?now:null,
      }).where(eq(supportTickets.id,id)).returning();
      await tx.insert(supportTicketEvents).values({
        ticketId:id,actorUserId:actor,action:"UPDATED",visibility:"INTERNAL",note:input.note,
        previousStatus:prior.status,nextStatus:input.status,createdAt:now,
      });
      await tx.insert(auditLogs).values({actorUserId:actor,action:"SUPPORT_TICKET_UPDATED",
        targetType:"SUPPORT_TICKET",targetId:id,
        metadata:{reason:input.note,previousStatus:prior.status,nextStatus:input.status,
          previousPriority:prior.priority,nextPriority:input.priority,
          assignedToUserId:input.assignedToUserId},createdAt:now});
      return updated!;
    });
  }
  async announce(actor:string,input:{
    title:string;body:string;audience:Audience;audienceValue:string|null;scheduledAt:string;
  }){
    const scheduledAt=new Date(input.scheduledAt),now=this.now();
    if(!Number.isFinite(scheduledAt.getTime()))
      throw errors.badRequest("INVALID_SCHEDULE","Invalid scheduled time.");
    if(scheduledAt.getTime()<now.getTime()-60_000||
       scheduledAt.getTime()>now.getTime()+365*86400000)
      throw errors.badRequest("INVALID_SCHEDULE","Schedule must be now through one year ahead.");
    if(input.audience==="USER"){
      const [u]=await this.db.select({id:users.id}).from(users).where(eq(users.id,input.audienceValue!)).limit(1);
      if(!u)throw errors.badRequest("USER_NOT_FOUND","Target user not found.");
    }
    if(input.audience==="ROLE")okType(input.audienceValue!,["PLAYER","VENUE_OWNER","TEAM_MANAGER","REFEREE","PLATFORM_ADMIN"]);
    const created=await this.db.transaction(async tx=>{
      await this.lockAdmin(tx,actor);
      const [a]=await tx.insert(platformAnnouncements).values({
        title:input.title,body:input.body,audience:input.audience,audienceValue:input.audienceValue,
        scheduledAt,createdByUserId:actor,createdAt:now,
      }).returning();
      await tx.insert(auditLogs).values({actorUserId:actor,action:"ADMIN_ANNOUNCEMENT_CREATED",
        targetType:"ANNOUNCEMENT",targetId:a!.id,
        metadata:{audience:input.audience,audienceValue:input.audienceValue,
          scheduledAt:scheduledAt.toISOString()},createdAt:now});
      return a!;
    });
    // Tick starts immediately for now announcements; scheduled announcements
    // are processed by the production interval (not a user notification promise).
    if(scheduledAt<=now){
      // A campaign may be committed even if immediate notification dispatch
      // fails. Never encourage a duplicate campaign by returning HTTP 500;
      // the periodic worker safely resumes SCHEDULED/SENDING campaigns.
      try{await this.dispatchDue();}
      catch{console.error(JSON.stringify({event:"admin_announcement_immediate_dispatch_failed",
        reason:"DISPATCH_FAILED"}));}
    }
    return created;
  }
  async listAnnouncements(p:AdminPhase6Page){
    return this.db.transaction(tx=>new AdminTrustService(tx as unknown as Database,this.now).listAnnouncementsSnapshot(p),{isolationLevel:"repeatable read",accessMode:"read only"});
  }
  private async listAnnouncementsSnapshot(p:AdminPhase6Page){
    if(p.status)okType(p.status,["SCHEDULED","SENDING","SENT","CANCELLED"]);
    const where=p.status?eq(platformAnnouncements.status,p.status):undefined;
    const [records,totals]=await Promise.all([
      this.db.select().from(platformAnnouncements).where(where)
        .orderBy(desc(platformAnnouncements.createdAt),desc(platformAnnouncements.id)).limit(p.pageSize).offset(paging(p).offset),
      this.db.select({n:sql<number>`count(*)::int`}).from(platformAnnouncements).where(where),
    ]);
    const items=await Promise.all(records.map(async a=>{
      const counts=await this.db.select({total:sql<number>`count(*)::int`,
        delivered:sql<number>`count(delivered_at)::int`}).from(platformAnnouncementRecipients)
        .where(eq(platformAnnouncementRecipients.announcementId,a.id));
      return {...a,totalRecipients:counts[0]?.total??0,deliveredRecipients:counts[0]?.delivered??0};
    }));
    return limitPage(items,Number(totals[0]?.n??0),p);
  }
  async cancelAnnouncement(actor:string,id:string,reason:string){
    const now=this.now();
    await this.db.transaction(async tx=>{
      await this.lockAdmin(tx,actor);
      const [a]=await tx.select().from(platformAnnouncements)
        .where(eq(platformAnnouncements.id,id)).for("update").limit(1);
      if(!a)throw errors.badRequest("ANNOUNCEMENT_NOT_FOUND","Campaign not found.");
      if(a.status!=="SCHEDULED")throw errors.conflict("CAMPAIGN_STARTED","Only unsent announcements can be cancelled.");
      await tx.update(platformAnnouncements).set({status:"CANCELLED",completedAt:now})
        .where(eq(platformAnnouncements.id,id));
      await tx.insert(auditLogs).values({actorUserId:actor,action:"ADMIN_ANNOUNCEMENT_CANCELLED",
        targetType:"ANNOUNCEMENT",targetId:id,metadata:{reason},createdAt:now});
    });
  }

  /** Durable audience snapshot + per-user dedupe. Each tick commits <=150
   * notifications per campaign. Parallel API instances coordinate by row lock. */
  async processDueAsAdmin(actor:string){
    await this.db.transaction(tx=>this.lockAdmin(tx,actor));
    await this.dispatchDue();
  }
  async dispatchDue(){
    const now=this.now();
    const due=await this.db.select({id:platformAnnouncements.id}).from(platformAnnouncements)
      .where(and(sql`${platformAnnouncements.status} IN ('SCHEDULED','SENDING')`,
        lt(platformAnnouncements.scheduledAt,new Date(now.getTime()+1000))))
      .orderBy(asc(platformAnnouncements.scheduledAt)).limit(6);
    for(const dueId of due){
      await this.db.transaction(async tx=>{
        const [a]=await tx.select().from(platformAnnouncements)
          .where(eq(platformAnnouncements.id,dueId.id)).for("update").limit(1);
        if(!a||!["SCHEDULED","SENDING"].includes(a.status))return;
        if(a.status==="SCHEDULED"){
          const audience= a.audience==="USER"?sql`u.id::text=${a.audienceValue}`
            :a.audience==="CITY"?sql`u.city=${a.audienceValue}`
            :a.audience==="ROLE"?sql`EXISTS (SELECT 1 FROM user_roles ur
              WHERE ur.user_id=u.id AND ur.role::text=${a.audienceValue})`
            :sql`true`;
          await tx.execute(sql`INSERT INTO platform_announcement_recipients
            (announcement_id,user_id) SELECT ${a.id},u.id FROM users u
            LEFT JOIN notification_preferences np ON np.user_id=u.id
            WHERE u.status='ACTIVE' AND (np.in_app_enabled IS NULL OR np.in_app_enabled=true)
              AND ${audience}
            ON CONFLICT DO NOTHING`);
          await tx.update(platformAnnouncements).set({status:"SENDING",startedAt:now})
            .where(eq(platformAnnouncements.id,a.id));
        }
        const recipients=await tx.select({userId:platformAnnouncementRecipients.userId})
          .from(platformAnnouncementRecipients)
          .where(and(eq(platformAnnouncementRecipients.announcementId,a.id),
            isNull(platformAnnouncementRecipients.deliveredAt)))
          .orderBy(asc(platformAnnouncementRecipients.userId)).limit(150);
        for(const recipient of recipients){
          const key="admin-announcement:"+a.id;
          const [notice]=await tx.insert(notifications).values({
            userId:recipient.userId,type:"ADMIN_ANNOUNCEMENT",title:a.title,body:a.body,
            deepLink:"/notifications",data:{announcementId:a.id},dedupeKey:key,createdAt:now,
          }).onConflictDoNothing().returning({id:notifications.id});
          if(notice)await tx.insert(notificationDeliveries).values({
            notificationId:notice.id,channel:"IN_APP",status:"SENT",
            attempts:1,lastAttemptAt:now,
          }).onConflictDoNothing();
          await tx.update(platformAnnouncementRecipients).set({deliveredAt:now})
            .where(and(eq(platformAnnouncementRecipients.announcementId,a.id),
              eq(platformAnnouncementRecipients.userId,recipient.userId)));
        }
        if(recipients.length<150){
          await tx.update(platformAnnouncements).set({status:"SENT",completedAt:now})
            .where(eq(platformAnnouncements.id,a.id));
        }
      });
    }
  }

  async deliveries(p:AdminPhase6Page){
    return this.db.transaction(tx=>new AdminTrustService(tx as unknown as Database,this.now).deliveriesSnapshot(p),{isolationLevel:"repeatable read",accessMode:"read only"});
  }
  private async deliveriesSnapshot(p:AdminPhase6Page){
    if(p.status)okType(p.status,["PENDING","FAILED","SENT","SKIPPED"]);
    if(p.kind)okType(p.kind,["IN_APP","PUSH"]);
    const where=and(p.status?eq(notificationDeliveries.status,p.status as "PENDING"|"FAILED"|"SENT"|"SKIPPED"):undefined,
      p.kind?eq(notificationDeliveries.channel,p.kind as "IN_APP"|"PUSH"):undefined);
    const [rows,totals,summary]=await Promise.all([
      this.db.select({notificationId:notificationDeliveries.notificationId,
        channel:notificationDeliveries.channel,status:notificationDeliveries.status,
        attempts:notificationDeliveries.attempts,lastAttemptAt:notificationDeliveries.lastAttemptAt,
        error:notificationDeliveries.error,userId:notifications.userId,
        title:notifications.title,createdAt:notifications.createdAt})
        .from(notificationDeliveries).innerJoin(notifications,eq(notifications.id,notificationDeliveries.notificationId))
        .where(where).orderBy(desc(notifications.createdAt),desc(notifications.id),asc(notificationDeliveries.channel))
        .limit(p.pageSize).offset(paging(p).offset),
      this.db.select({n:sql<number>`count(*)::int`}).from(notificationDeliveries).where(where),
      this.db.execute(sql`SELECT channel,status,count(*)::int total FROM notification_deliveries GROUP BY channel,status`),
    ]);
    return {...limitPage(rows,Number(totals[0]?.n??0),p),summary:summary.rows};
  }
  async requeuePush(actor:string,id:string,reason:string){
    const now=this.now();
    await this.db.transaction(async tx=>{
      await this.lockAdmin(tx,actor);
      const [d]=await tx.select().from(notificationDeliveries)
        .where(and(eq(notificationDeliveries.notificationId,id),eq(notificationDeliveries.channel,"PUSH")))
        .for("update").limit(1);
      if(!d)throw errors.badRequest("DELIVERY_NOT_FOUND","Push delivery not found.");
      if(d.status!=="FAILED"||d.attempts>=3)
        throw errors.conflict("RETRY_NOT_ALLOWED","Only failed push deliveries below three attempts can be requeued.");
      await tx.update(notificationDeliveries).set({status:"PENDING",error:null})
        .where(and(eq(notificationDeliveries.notificationId,id),eq(notificationDeliveries.channel,"PUSH")));
      await tx.insert(auditLogs).values({
        actorUserId:actor,action:"NOTIFICATION_DELIVERY_REQUEUED",
        targetType:"NOTIFICATION",targetId:id,metadata:{reason,attempts:d.attempts},createdAt:now,
      });
    });
    // Requeue is not proof of successful push delivery. A configured push worker
    // must actually process PENDING rows before they become SENT.
  }
}

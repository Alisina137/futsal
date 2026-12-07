import type {
  NotificationDto,
  NotificationListFilter,
  NotificationPreferences,
  NotificationPreferencesUpdate,
  PushDeviceRegisterRequest,
} from "@leaguekick/contracts";
import type { Database } from "@leaguekick/database";
import {
  notificationDeliveries,
  notificationPreferences,
  notifications,
  pushDevices,sessions,users,
} from "@leaguekick/database";
import { and, count, desc, eq, gt, inArray, isNull, isNotNull, lt, or, sql } from "drizzle-orm";
import {errors,AppError} from "../../lib/errors.js";
import type { NotificationCreateInput, NotificationRepository } from "./notification.types.js";

function dto(row: typeof notifications.$inferSelect): NotificationDto {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    deepLink: row.deepLink,
    data: row.data,
    readAt: row.readAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

const DEFAULTS: NotificationPreferences = {
  inAppEnabled: true,
  pushEnabled: true,
  promotionsEnabled: true,
  venuePostsEnabled: true,
  teamInvitesEnabled: true,
};

export class DrizzleNotificationRepository implements NotificationRepository {
  constructor(private readonly db: Database) {}

  async getPreferences(userId: string): Promise<NotificationPreferences> {
    const [row] = await this.db.select().from(notificationPreferences)
      .where(eq(notificationPreferences.userId, userId))
      .limit(1);
    return row ? {
      inAppEnabled: row.inAppEnabled,
      pushEnabled: row.pushEnabled,
      promotionsEnabled: row.promotionsEnabled,
      venuePostsEnabled: row.venuePostsEnabled,
      teamInvitesEnabled: row.teamInvitesEnabled,
    } : { ...DEFAULTS };
  }

  async updatePreferences(
    userId: string,
    input: NotificationPreferencesUpdate,
    updatedAt: Date,
  ): Promise<NotificationPreferences> {
    const current = await this.getPreferences(userId);
    const next: NotificationPreferences = {
      inAppEnabled: input.inAppEnabled ?? current.inAppEnabled,
      pushEnabled: input.pushEnabled ?? current.pushEnabled,
      promotionsEnabled: input.promotionsEnabled ?? current.promotionsEnabled,
      venuePostsEnabled: input.venuePostsEnabled ?? current.venuePostsEnabled,
      teamInvitesEnabled: input.teamInvitesEnabled ?? current.teamInvitesEnabled,
    };
    await this.db.insert(notificationPreferences).values({
      userId,
      ...next,
      updatedAt,
    }).onConflictDoUpdate({
      target: notificationPreferences.userId,
      set: { ...next, updatedAt },
    });
    return next;
  }

  private filtered(userId:string,filter:NotificationListFilter="ALL"){
    const visible=sql`EXISTS (SELECT 1 FROM notification_deliveries nd WHERE nd.notification_id=${notifications.id} AND nd.channel='IN_APP')`;
    const kind=filter==="BOOKINGS"?["BOOKING_CONFIRMED","BOOKING_CANCELLED","BOOKING_REQUEST"] as const:
      filter==="VENUES"?["SLOT_PROMOTION","SLOT_AVAILABLE","VENUE_POST"] as const:
      filter==="TEAMS"?["TEAM_INVITATION","TEAM_JOIN_REQUEST","TEAM_JOIN_DECISION","TEAM_ACTIVITY","TEAM_CHALLENGE","TEAM_ANNOUNCEMENT"] as const:
      filter==="COMPETITIONS"?["COMPETITION_UPDATE"] as const:null;
    return and(eq(notifications.userId,userId),visible,
      filter==="UNREAD"?isNull(notifications.readAt):undefined,
      kind?inArray(notifications.type,[...kind]):undefined);
  }

  async listNotifications(userId:string,limit:number,offset=0,filter:NotificationListFilter="ALL",cursor?:{createdAt:string;id:string}){
    const position=cursor?or(lt(notifications.createdAt,new Date(cursor.createdAt)),
      and(eq(notifications.createdAt,new Date(cursor.createdAt)),lt(notifications.id,cursor.id))):undefined;
    const rows=await this.db.select().from(notifications)
      .where(and(this.filtered(userId,filter),position))
      .orderBy(desc(notifications.createdAt),desc(notifications.id))
      .limit(limit).offset(cursor?0:offset);
    return rows.map(dto);
  }

  async listVenueNotifications(userId:string,venueId:string,page:number,limit:number){
    // Both userId and IN_APP delivery are required, even for public venues.
    // Notification data stores the venueId for post, promotion, and slot alerts.
    const visible=sql`EXISTS (SELECT 1 FROM notification_deliveries nd WHERE nd.notification_id=${notifications.id} AND nd.channel='IN_APP')`;
    const scope=and(eq(notifications.userId,userId),visible,
      inArray(notifications.type,["VENUE_POST","SLOT_PROMOTION","SLOT_AVAILABLE"]),
      sql`${notifications.data}->>'venueId' = ${venueId}`)!;
    const [rows,countRows,unreadRows]=await Promise.all([
      this.db.select().from(notifications).where(scope)
        .orderBy(desc(notifications.createdAt),desc(notifications.id))
        .limit(limit).offset((page-1)*limit),
      this.db.select({value:count()}).from(notifications).where(scope),
      this.db.select({value:count()}).from(notifications)
        .where(and(scope,isNull(notifications.readAt))),
    ]);
    return {notifications:rows.map(dto),total:Number(countRows[0]?.value??0),
      unreadCount:Number(unreadRows[0]?.value??0)};
  }

  async countNotifications(userId:string,filter:NotificationListFilter="ALL"){
    const [row]=await this.db.select({value:count()}).from(notifications)
      .where(this.filtered(userId,filter));
    return Number(row?.value??0);
  }

  async countUnreadNotifications(userId:string){
    const [row]=await this.db.select({value:count()}).from(notifications)
      .where(and(eq(notifications.userId,userId),isNull(notifications.readAt),
        sql`EXISTS (SELECT 1 FROM notification_deliveries nd WHERE nd.notification_id=${notifications.id} AND nd.channel='IN_APP')`));
    return Number(row?.value??0);
  }

  async markAllRead(userId:string,readAt:Date){
    const rows=await this.db.update(notifications).set({readAt})
      .where(and(eq(notifications.userId,userId),isNull(notifications.readAt),
        sql`EXISTS (SELECT 1 FROM notification_deliveries nd WHERE nd.notification_id=${notifications.id} AND nd.channel='IN_APP')`))
      .returning({id:notifications.id});
    return rows.length;
  }

  async deleteNotification(userId:string,notificationId:string){
    const rows=await this.db.delete(notifications)
      .where(and(this.filtered(userId,"ALL"),eq(notifications.id,notificationId)))
      .returning({id:notifications.id});
    return rows.length>0;
  }

  async clearRead(userId:string){
    const rows=await this.db.delete(notifications)
      .where(and(eq(notifications.userId,userId),isNotNull(notifications.readAt),
        sql`EXISTS (SELECT 1 FROM notification_deliveries nd WHERE nd.notification_id=${notifications.id} AND nd.channel='IN_APP')`))
      .returning({id:notifications.id});
    return rows.length;
  }

  async getNotification(userId: string, notificationId: string) {
    const [row] = await this.db.select().from(notifications)
      .where(and(this.filtered(userId,"ALL"),eq(notifications.id,notificationId)))
      .limit(1);
    return row ? dto(row) : null;
  }

  async getPushNotification(userId:string,notificationId:string){
    const [row]=await this.db.select().from(notifications).where(and(eq(notifications.userId,userId),eq(notifications.id,notificationId),sql`exists(select 1 from ${notificationDeliveries} where ${notificationDeliveries.notificationId}=${notifications.id} and ${notificationDeliveries.channel}=\'PUSH\')`)).limit(1);
    return row?dto(row):null;
  }

  async markRead(userId: string, notificationId: string, readAt: Date) {
    // Only a visible IN_APP notice can be marked. Replays must not overwrite
    // the original readAt value or count as a second read.
    const [row] = await this.db.update(notifications).set({ readAt })
      .where(and(this.filtered(userId,"ALL"),eq(notifications.id, notificationId),
        isNull(notifications.readAt)))
      .returning();
    return row ? dto(row) : this.getNotification(userId,notificationId);
  }

  async countRecentMarketingNotifications(userId: string, since: Date) {
    const [row] = await this.db.select({ value: count() }).from(notifications)
      .where(and(
        eq(notifications.userId, userId),
        inArray(notifications.type, ["SLOT_PROMOTION", "VENUE_POST"]),
        gt(notifications.createdAt, since),
      ));
    return Number(row?.value ?? 0);
  }

  async createNotification(input: NotificationCreateInput, createdAt: Date) {
    try {
      const [created] = await this.db.insert(notifications).values({
        userId: input.userId,
        type: input.type,
        title: input.title,
        body: input.body,
        deepLink: input.deepLink,
        data: input.data ?? {},
        dedupeKey: input.dedupeKey,
        createdAt,
      }).returning();
      if (!created) throw new Error("Notification could not be created.");
      return { notification: dto(created), created: true };
    } catch (error) {
      if ((error as { code?: string }).code !== "23505") throw error;
      const [existing] = await this.db.select().from(notifications)
        .where(and(
          eq(notifications.userId, input.userId),
          eq(notifications.dedupeKey, input.dedupeKey),
        ))
        .limit(1);
      if (!existing) throw error;
      return { notification: dto(existing), created: false };
    }
  }

  private async bindingReady(){
    const r=await this.db.execute(sql`select exists(select 1 from information_schema.columns where table_schema='public' and table_name='push_devices' and column_name='session_id') as ready`);
    return r.rows[0]?.ready===true;
  }
  async registerDevice(userId: string,input:PushDeviceRegisterRequest,seenAt:Date,sessionId?:string){
    if(!sessionId)throw errors.unauthorized("INVALID_ACCESS_TOKEN","Refresh your session.");
    if(!await this.bindingReady())throw new AppError(503,"PUSH_BINDING_NOT_READY","Push registration is temporarily unavailable.");
    await this.db.transaction(async tx=>{
      // Serialize by physical push token, then check the authenticated session again.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"push:"+input.expoPushToken}))`);
      const [account]=await tx.select({status:users.status}).from(users).where(eq(users.id,userId)).for("share").limit(1);
      const [session]=await tx.select({id:sessions.id,createdAt:sessions.createdAt}).from(sessions).where(and(eq(sessions.id,sessionId),eq(sessions.userId,userId),isNull(sessions.revokedAt),gt(sessions.expiresAt,new Date()))).for("update").limit(1);
      if(account?.status!=="ACTIVE"||!session)throw errors.unauthorized("SESSION_REVOKED","Your session has been revoked.");
      const [old]=await tx.select({sid:pushDevices.sessionId,createdAt:sessions.createdAt}).from(pushDevices).leftJoin(sessions,eq(pushDevices.sessionId,sessions.id)).where(eq(pushDevices.expoPushToken,input.expoPushToken)).limit(1);
      if(old?.sid&&old.sid!==sessionId&&old.createdAt&&(old.createdAt>session.createdAt||(old.createdAt.getTime()===session.createdAt.getTime()&&old.sid>sessionId)))throw errors.conflict("PUSH_DEVICE_SUPERSEDED","This device is registered to a newer sign-in.");
      await tx.insert(pushDevices).values({userId,sessionId,expoPushToken:input.expoPushToken,platform:input.platform,active:true,createdAt:seenAt,lastSeenAt:seenAt}).onConflictDoUpdate({target:pushDevices.expoPushToken,set:{userId,sessionId,platform:input.platform,active:true,lastSeenAt:seenAt}});
      // One device token per session. The old token cannot receive subsequent notifications.
      await tx.update(pushDevices).set({active:false}).where(and(eq(pushDevices.sessionId,sessionId),sql`${pushDevices.expoPushToken} <> ${input.expoPushToken}`));
    });
  }

  async unregisterDevice(userId:string,expoPushToken:string,sessionId?:string){
    if(!sessionId||!await this.bindingReady())return;
    await this.db.update(pushDevices).set({active:false}).where(and(eq(pushDevices.userId,userId),eq(pushDevices.sessionId,sessionId),eq(pushDevices.expoPushToken,expoPushToken)));
  }

  async hasActivePushDevice(userId:string){
    if(!await this.bindingReady())return false;
    const [row]=await this.db.select({id:pushDevices.id}).from(pushDevices).innerJoin(sessions,and(eq(sessions.id,pushDevices.sessionId),eq(sessions.userId,pushDevices.userId))).where(and(eq(pushDevices.userId,userId),eq(pushDevices.active,true),isNull(sessions.revokedAt),gt(sessions.expiresAt,new Date()))).limit(1);
    return Boolean(row);
  }

  async ensureDeliveries(notificationId: string, channels: Array<"IN_APP" | "PUSH">) {
    if (channels.length === 0) return;
    await this.db.insert(notificationDeliveries).values(
      channels.map((channel) => ({
        notificationId,
        channel,
        status: channel === "IN_APP" ? "SENT" as const : "PENDING" as const,
        attempts: channel === "IN_APP" ? 1 : 0,
        lastAttemptAt: channel === "IN_APP" ? new Date() : null,
      })),
    ).onConflictDoNothing();
  }
}

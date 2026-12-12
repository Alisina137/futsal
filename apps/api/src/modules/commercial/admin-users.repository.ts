import type { Database } from "@leaguekick/database";
import { auditLogs, bookings, playerProfiles, roleSubscriptions, sessions, teamExtraSubscriptions, teamMemberships, teams, userRoles, users, venueReferees, venueSubscriptions, venues } from "@leaguekick/database";
import { and, asc, desc, eq, gt, ilike, isNull, or, sql } from "drizzle-orm";
import { adminUserDetailDtoSchema } from "@leaguekick/contracts";
import type { AdminUserDirectoryFilter, AdminUserDto, UserRole } from "@leaguekick/contracts";
import { errors } from "../../lib/errors.js";
import {rolesWithActiveTeamPlayer} from "../auth/player-role-from-teams.js";
import {restrictMetadata} from "./admin-governance.repository.js";

/** Read-only role diagnostics: role authority remains with the existing owner,
 * team, billing, and platform-admin workflows. Never auto-repair conflicts. */
export class DrizzleAdminUsersRepository {
  constructor(private readonly db: Database) {}

  private roleWhere(role:AdminUserDirectoryFilter["role"]){
    const explicit=(value:string)=>sql`exists (select 1 from user_roles ur where ur.user_id="users"."id" and ur.role::text=${value})`;
    const referee=sql`(${explicit("REFEREE")} or exists (select 1 from venue_referees vr where vr.user_id="users"."id"))`;
    const membership=sql`exists (select 1 from team_memberships tm join teams t on t.id=tm.team_id
      where tm.user_id="users"."id" and tm.status='ACTIVE' and tm.role in ('PLAYER','CAPTAIN')
      and t.status='ACTIVE' and (t.offline_venue_id is null or t.claimed_at is not null))`;
    const player=sql`(${explicit("PLAYER")} or (${membership} and not ${referee} and not ${explicit("PLATFORM_ADMIN")}))`;
    const paid=(value:string)=>sql`(${explicit(value)} and exists (select 1 from role_subscriptions rs where rs.user_id="users"."id"
      and rs.role::text=${value} and rs.status='ACTIVE' and rs.active_until > now()))`;
    if(role==="NORMAL_USER")return sql`not (${player} or ${referee} or ${paid("VENUE_OWNER")} or ${paid("TEAM_MANAGER")}
      or ${explicit("VENUE_STAFF")} or ${paid("COMPETITION_ADMIN")} or ${explicit("PLATFORM_ADMIN")})`;
    if(role==="REFEREE")return referee;
    if(role==="PLAYER")return player;
    if(role==="VENUE_OWNER"||role==="TEAM_MANAGER"||role==="COMPETITION_ADMIN")return paid(role);
    return explicit(role??"");
  }
  private where(query:string|undefined,filters:AdminUserDirectoryFilter){
    const q=query?.trim();
    return and(
      q?or(ilike(users.displayName,`%${q}%`),ilike(users.username,`%${q}%`),ilike(users.phoneE164,`%${q}%`)):undefined,
      filters.status?eq(users.status,filters.status):undefined,
      filters.city?ilike(users.city,`%${filters.city}%`):undefined,
      filters.role?this.roleWhere(filters.role):undefined,
    );
  }
  async countUsers(query:string|undefined,filters:AdminUserDirectoryFilter){
    const [row]=await this.db.select({total:sql<number>`count(*)::int`})
      .from(users).where(this.where(query,filters));
    return row?.total??0;
  }
  async listUsers(query:string|undefined,page:number,pageSize:number,sort:"newest"|"oldest",filters:AdminUserDirectoryFilter):Promise<AdminUserDto[]>{
    const roleKeys:UserRole[]=["PLAYER","REFEREE","VENUE_OWNER","TEAM_MANAGER","VENUE_STAFF","COMPETITION_ADMIN","PLATFORM_ADMIN"];
    // Project only directory fields. Derive role labels with the same predicate as filtering.
    const rows=await this.db.select({id:users.id,displayName:users.displayName,username:users.username,
      phone:users.phoneE164,status:users.status,createdAt:users.createdAt,
      roles:sql<UserRole[]>`array_remove(array[${sql.join(roleKeys.map(role=>sql`case when ${this.roleWhere(role)} then ${role}::text else null end`),sql`,`)}],null)`,
    }).from(users).where(this.where(query,filters))
      .orderBy(sort==="oldest"?asc(users.createdAt):desc(users.createdAt),asc(users.id))
      .limit(pageSize).offset((page-1)*pageSize);
    return rows.map(row=>({...row,phone:row.phone??"",createdAt:row.createdAt.toISOString()}));
  }

  async page(query:string|undefined,page:number,pageSize:number,sort:"newest"|"oldest",filters:AdminUserDirectoryFilter){
    return this.db.transaction(async tx=>{
      const repo=new DrizzleAdminUsersRepository(tx as unknown as Database);
      const users=await repo.listUsers(query,page,pageSize,sort,filters);
      const total=await repo.countUsers(query,filters);
      return {users,total,page,pageSize,hasMore:page*pageSize<total};
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }

  async detail(userId:string){
    return this.db.transaction(async tx=>{
    const [user]=await tx.select({id:users.id,displayName:users.displayName,username:users.username,phoneE164:users.phoneE164,status:users.status,createdAt:users.createdAt,updatedAt:users.updatedAt,city:users.city}).from(users).where(eq(users.id,userId)).limit(1);
    if(!user)return null;
    const [stored,paid,extras,owned,managed,members,refs,profile,reservations,activity,sessionRows,activePlayers]=[
      await tx.select().from(userRoles).where(eq(userRoles.userId,userId)),
      await tx.select().from(roleSubscriptions).where(eq(roleSubscriptions.userId,userId)),
      await tx.select().from(teamExtraSubscriptions).where(eq(teamExtraSubscriptions.userId,userId)).limit(60),
      await tx.select({id:venues.id,name:venues.name,status:venues.status,subscription:venueSubscriptions.status,
        activeUntil:venueSubscriptions.activeUntil}).from(venues)
        .leftJoin(venueSubscriptions,eq(venues.id,venueSubscriptions.venueId))
        .where(eq(venues.ownerUserId,userId)).limit(60),
      await tx.select({id:teams.id,name:teams.name,status:teams.status})
        .from(teams).where(eq(teams.managerUserId,userId)).limit(60),
      await tx.select({id:teams.id,name:teams.name,status:teamMemberships.status,role:teamMemberships.role})
        .from(teamMemberships).innerJoin(teams,eq(teamMemberships.teamId,teams.id))
        .where(eq(teamMemberships.userId,userId)).limit(60),
      await tx.select({venueId:venueReferees.venueId,assignedAt:venueReferees.assignedAt,name:venues.name})
        .from(venueReferees).innerJoin(venues,eq(venueReferees.venueId,venues.id))
        .where(eq(venueReferees.userId,userId)).limit(50),
      await tx.select({userId:playerProfiles.userId}).from(playerProfiles).where(eq(playerProfiles.userId,userId)).limit(1),
      await tx.select({id:bookings.id,venueName:venues.name,startsAt:bookings.startsAt,
        source:bookings.source,status:bookings.status,priceAfn:bookings.priceAfn})
        .from(bookings).innerJoin(venues,eq(bookings.venueId,venues.id))
        .where(or(eq(bookings.playerUserId,userId),eq(bookings.createdByUserId,userId)))
        .orderBy(desc(bookings.startsAt)).limit(40),
      await tx.select().from(auditLogs)
        .where(and(eq(auditLogs.targetType,"USER"),eq(auditLogs.targetId,userId)))
        .orderBy(desc(auditLogs.createdAt)).limit(60),
      await tx.select({active:sql<number>`count(*) filter(where ${sessions.revokedAt} is null and ${sessions.expiresAt}>now())::int`,total:sql<number>`count(*)::int`})
        .from(sessions).where(eq(sessions.userId,userId)),
      await tx.select({id:teams.id}).from(teamMemberships).innerJoin(teams,eq(teamMemberships.teamId,teams.id))
        .where(and(eq(teamMemberships.userId,userId),eq(teamMemberships.status,"ACTIVE"),or(eq(teamMemberships.role,"PLAYER"),eq(teamMemberships.role,"CAPTAIN")),eq(teams.status,"ACTIVE"),sql`(${teams.offlineVenueId} is null or ${teams.claimedAt} is not null)`)).limit(1),
    ];
    const now=(await tx.select({at:sql<Date>`now()`}).from(users).where(eq(users.id,userId)).limit(1))[0]?.at;
    const evaluationTime=now?new Date(now).getTime():Date.now();
    const activePaid=new Set(paid.filter(p=>p.status==="ACTIVE"&&!!p.activeUntil&&p.activeUntil.getTime()>evaluationTime).map(p=>p.role));
    const grantedRoles=stored.map(s=>s.role)
      .filter(r=>(r!=="VENUE_OWNER"&&r!=="TEAM_MANAGER"&&r!=="COMPETITION_ADMIN")||activePaid.has(r));
    if(refs.length&&!grantedRoles.includes("REFEREE"))grantedRoles.push("REFEREE");
    const effectiveRoles=rolesWithActiveTeamPlayer(grantedRoles,activePlayers.length>0);
    const provenance=[
      ...stored.map(s=>({role:s.role,source:"EXPLICIT" as const,detail:null,assignedAt:s.assignedAt.toISOString()})),
      ...refs.map(ref=>({role:"REFEREE" as const,source:"VENUE_ASSIGNMENT" as const,
        detail:ref.name,assignedAt:ref.assignedAt.toISOString()})),
      ...paid.filter(p=>activePaid.has(p.role)).map(p=>({role:p.role,source:"PAID_SUBSCRIPTION" as const,
        detail:p.status,assignedAt:p.activatedAt?.toISOString()??null})),
    ];
    const conflicts:string[]=[];
    const activeMember=members.some(m=>m.status==="ACTIVE");
    if(refs.length||effectiveRoles.includes("REFEREE")){
      if(profile.length||activeMember||managed.length||owned.length||
        stored.some(r=>r.role!=="REFEREE")||activePaid.size)
        conflicts.push("REFEREE_ACCOUNT_HAS_OTHER_ROLE_OR_PLAYER_TEAM_VENUE_ASSIGNMENT");
      if(!refs.length)conflicts.push("REFEREE_ROLE_WITHOUT_VENUE_ASSIGNMENT");
    }
    for(const role of ["TEAM_MANAGER","VENUE_OWNER","COMPETITION_ADMIN"] as const){
      if(stored.some(r=>r.role===role)&&!activePaid.has(role))
        conflicts.push(role+"_GRANT_WITHOUT_ACTIVE_PAID_SUBSCRIPTION");
    }
    const teamMap=new Map<string,{id:string;name:string;relationship:string;status:string}>();
    for(const team of managed)teamMap.set(team.id,{id:team.id,name:team.name,relationship:"MANAGER",status:team.status});
    for(const team of members)if(!teamMap.has(team.id))teamMap.set(team.id,{
      id:team.id,name:team.name,relationship:team.role,status:team.status});
    const result={
      user:{id:user.id,displayName:user.displayName,username:user.username,phone:user.phoneE164??"",
        status:user.status,roles:effectiveRoles,createdAt:user.createdAt.toISOString(),
        city:user.city,updatedAt:user.updatedAt.toISOString()},
      effectiveRoles,roleProvenance:provenance,conflicts,
      subscriptions:[
        ...paid.map(p=>({kind:"PAID_ROLE",role:p.role,status:p.status,activeUntil:p.activeUntil?.toISOString()??null})),
        ...extras.map(e=>({kind:"EXTRA_TEAM",role:"TEAM_MANAGER",status:e.status,activeUntil:e.activeUntil?.toISOString()??null})),
        ...owned.map(v=>({kind:"VENUE",role:v.name,status:v.subscription??"NOT_STARTED",activeUntil:v.activeUntil?.toISOString()??null})),
      ],
      teams:[...teamMap.values()],
      reservations:reservations.map(b=>({...b,startsAt:b.startsAt.toISOString()})),
      activity:activity.map(a=>({id:a.id,action:a.action,actorUserId:a.actorUserId,
        createdAt:a.createdAt.toISOString(),metadata:{...restrictMetadata(a.metadata),...(["USER_NOTE_ADDED","USER_SUSPENDED","USER_RESTORED","USER_SESSIONS_REVOKED"].includes(a.action)?Object.fromEntries(Object.entries(a.metadata).filter(([key,value])=>["reason","note"].includes(key)&&typeof value==="string")):{})}})),
      sessions:{active:sessionRows[0]?.active??0,total:sessionRows[0]?.total??0},
    };
    return adminUserDetailDtoSchema.parse(result);
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }

  private async lockAdminTarget(tx:Pick<Database,"select">,actorUserId:string,userId:string){
    // Stable order prevents mutual administrator suspension/revocation deadlocks.
    for(const id of [...new Set([actorUserId,userId])].sort()){
      await tx.select({id:users.id}).from(users).where(eq(users.id,id)).for("update").limit(1);
    }
    const [actor]=await tx.select({status:users.status}).from(users).where(eq(users.id,actorUserId)).limit(1);
    const [grant]=await tx.select({id:userRoles.userId}).from(userRoles)
      .where(and(eq(userRoles.userId,actorUserId),eq(userRoles.role,"PLATFORM_ADMIN"))).for("share").limit(1);
    if(actor?.status!=="ACTIVE"||!grant)throw errors.forbidden("ADMIN_ACCESS_REVOKED","Administrator privileges have been revoked.");
  }

  async setStatus(actorUserId:string,userId:string,status:"ACTIVE"|"SUSPENDED",reason:string,now:Date){
    if(actorUserId===userId&&status==="SUSPENDED")
      throw errors.badRequest("ADMIN_SELF_SUSPEND","You cannot suspend your own admin account.");
    await this.db.transaction(async tx=>{
      await this.lockAdminTarget(tx,actorUserId,userId);
      const [prior]=await tx.select({status:users.status}).from(users).where(eq(users.id,userId)).for("update").limit(1);
      if(!prior)throw errors.badRequest("USER_NOT_FOUND","User not found.");
      if(prior.status==="DELETED")throw errors.badRequest("USER_DELETED","Deleted accounts cannot be restored.");
      if(prior.status===status)throw errors.badRequest("NO_STATUS_CHANGE","Account already has this status.");
      await tx.update(users).set({status,updatedAt:now,...(status==="SUSPENDED"?{sessionsRevokedAt:sql`greatest(${users.sessionsRevokedAt},clock_timestamp())`}:{})})
        .where(eq(users.id,userId));
      if(status==="SUSPENDED")await tx.update(sessions).set({revokedAt:now,lastSeenAt:now})
        .where(and(eq(sessions.userId,userId),isNull(sessions.revokedAt)));
      await tx.insert(auditLogs).values({actorUserId,action:status==="SUSPENDED"?"USER_SUSPENDED":"USER_RESTORED",
        targetType:"USER",targetId:userId,metadata:{reason,previousStatus:prior.status,sessionsRevoked:status==="SUSPENDED"},
        createdAt:now});
    });
  }

  async revokeSessions(actorUserId:string,userId:string,reason:string,now:Date){
    await this.db.transaction(async tx=>{
      await this.lockAdminTarget(tx,actorUserId,userId);
      const [target]=await tx.select({id:users.id,status:users.status}).from(users).where(eq(users.id,userId)).for("update").limit(1);
      if(!target)throw errors.badRequest("USER_NOT_FOUND","User not found.");
      if(target.status==="DELETED")throw errors.badRequest("USER_DELETED","Deleted accounts cannot be modified.");
      await tx.update(users).set({sessionsRevokedAt:sql`greatest(${users.sessionsRevokedAt},clock_timestamp())`,updatedAt:now}).where(eq(users.id,userId));
      await tx.update(sessions).set({revokedAt:now,lastSeenAt:now})
        .where(and(eq(sessions.userId,userId),isNull(sessions.revokedAt)));
      await tx.insert(auditLogs).values({actorUserId,action:"USER_SESSIONS_REVOKED",
        targetType:"USER",targetId:userId,metadata:{reason},createdAt:now});
    });
  }

  async addNote(actorUserId:string,userId:string,note:string,reason:string,now:Date){
    await this.db.transaction(async tx=>{
      await this.lockAdminTarget(tx,actorUserId,userId);
      const [target]=await tx.select({id:users.id,status:users.status}).from(users).where(eq(users.id,userId)).limit(1);
      if(!target)throw errors.badRequest("USER_NOT_FOUND","User not found.");
      if(target.status==="DELETED")throw errors.badRequest("USER_DELETED","Deleted accounts cannot be modified.");
      await tx.insert(auditLogs).values({actorUserId,action:"USER_NOTE_ADDED",
        targetType:"USER",targetId:userId,metadata:{reason,note},createdAt:now});
    });
  }
}

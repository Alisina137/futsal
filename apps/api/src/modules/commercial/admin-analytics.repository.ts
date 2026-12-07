import type {AdminAnalyticsDays,AdminAnalyticsResponse} from "@leaguekick/contracts";
import type {Database} from "@leaguekick/database";
import {sql} from "drizzle-orm";

import {businessAnalytics} from "./business-analytics.js";

type Snapshot=Omit<AdminAnalyticsResponse,"generatedAt">;
type DailyPoint=AdminAnalyticsResponse["daily"][number];
type SeriesKey=Exclude<keyof DailyPoint,"date">;
const tz="Asia/Kabul" as const;
function num(value:unknown){const n=Number(value??0);return Number.isFinite(n)?n:0;}
function dateOnly(now:Date){
  const parts=new Intl.DateTimeFormat("en-GB",{
    timeZone:tz,year:"numeric",month:"2-digit",day:"2-digit",
  }).formatToParts(now);
  const value=Object.fromEntries(parts.map(part=>[part.type,part.value]));
  return [value.year,value.month,value.day].join("-");
}
function moveDay(day:string,offset:number){
  const at=new Date(day+"T00:00:00.000Z");
  at.setUTCDate(at.getUTCDate()+offset);
  return at.toISOString().slice(0,10);
}
function kabulMidnight(day:string){
  // Afghanistan time is UTC+04:30 all year (no daylight saving).
  return new Date(Date.parse(day+"T00:00:00.000Z")-270*60*1000);
}
function timeline(from:string,days:AdminAnalyticsDays){
  return Array.from({length:days},(_,i)=>({
    date:moveDay(from,i),newUsers:0,newVenues:0,newTeams:0,
    newCompetitions:0,confirmedBookings:0,bookingGmvAfn:0,
    recordedVenuePaymentsAfn:0,
  }));
}

export class DrizzleAdminAnalyticsRepository{
  constructor(private readonly db:Database){}

  async snapshot(now:Date,days:AdminAnalyticsDays):Promise<Snapshot>{
    return this.db.transaction(async tx=>{
    const today=dateOnly(now);
    const from=moveDay(today,1-days);
    const after=moveDay(today,1);
    const fromAt=kabulMidnight(from),beforeAt=kabulMidnight(after);
    const soon=new Date(now.getTime()+7*86400000);

    // Single round trip for the legacy dashboard snapshot. Each aggregate keeps
    // its original filter and exact Kabul-day boundaries; no cross-request cache.
    const result=await tx.execute(sql`
      SELECT
        (SELECT jsonb_build_object('total',count(*),'active',count(*) filter(where status='ACTIVE')) FROM users) AS users,
        (SELECT jsonb_build_object('total',count(*),'active',count(*) filter(where status='ACTIVE'),'verified',count(*) filter(where verification_status='VERIFIED'),'pending',count(*) filter(where verification_status='PENDING')) FROM venues) AS venues,
        (SELECT count(*) FROM teams) AS teams,
        (SELECT count(*) FROM competitions WHERE status IN ('IN_PROGRESS','REGISTRATION_OPEN','REGISTRATION_CLOSED','SCHEDULED')) AS competitions,
        (SELECT count(*) FROM venue_subscriptions WHERE status='ACTIVE' AND (active_until is null OR active_until>${now})) AS "activeVenuePaying",
        (SELECT count(*) FROM role_subscriptions WHERE role='TEAM_MANAGER' AND status='ACTIVE' AND active_until>${now}) AS "activeManagerPaying",
        (SELECT count(*) FROM team_extra_subscriptions WHERE status='ACTIVE' AND active_until>${now}) AS "extraSlots",
        (SELECT jsonb_build_object('started',count(*) filter(where trial_started_at is not null),'converted',count(*) filter(where trial_started_at is not null AND exists(select 1 from subscription_payments sp where sp.venue_id=vs.venue_id AND sp.status='RECORDED'))) FROM venue_subscriptions vs) AS trials,
        (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) FROM (SELECT to_char(created_at AT TIME ZONE 'Asia/Kabul','YYYY-MM-DD') AS day,count(*) AS count FROM users WHERE created_at>=${fromAt} AND created_at<${beforeAt} GROUP BY 1) q) AS "userDaily",
        (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) FROM (SELECT to_char(created_at AT TIME ZONE 'Asia/Kabul','YYYY-MM-DD') AS day,count(*) AS count FROM venues WHERE created_at>=${fromAt} AND created_at<${beforeAt} GROUP BY 1) q) AS "venueDaily",
        (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) FROM (SELECT to_char(created_at AT TIME ZONE 'Asia/Kabul','YYYY-MM-DD') AS day,count(*) AS count FROM teams WHERE created_at>=${fromAt} AND created_at<${beforeAt} GROUP BY 1) q) AS "teamDaily",
        (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) FROM (SELECT to_char(created_at AT TIME ZONE 'Asia/Kabul','YYYY-MM-DD') AS day,count(*) AS count FROM competitions WHERE created_at>=${fromAt} AND created_at<${beforeAt} GROUP BY 1) q) AS "competitionDaily",
        (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) FROM (SELECT to_char(starts_at AT TIME ZONE 'Asia/Kabul','YYYY-MM-DD') AS day,count(*) AS count,count(*) filter(where source='ONLINE') AS online,coalesce(sum(price_afn),0) AS gmv FROM bookings WHERE status='CONFIRMED' AND starts_at>=${fromAt} AND starts_at<${beforeAt} GROUP BY 1) q) AS "bookingDaily",
        (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) FROM (SELECT to_char(created_at AT TIME ZONE 'Asia/Kabul','YYYY-MM-DD') AS day,count(*) AS count,coalesce(sum(amount_afn),0) AS amount FROM subscription_payments WHERE status='RECORDED' AND created_at>=${fromAt} AND created_at<${beforeAt} GROUP BY 1) q) AS "paymentDaily",
        (SELECT coalesce(jsonb_agg(to_jsonb(q) order by q.count desc,q.role),'[]'::jsonb) FROM (SELECT role,count(*) AS count FROM user_roles GROUP BY role) q) AS roles,
        (SELECT coalesce(jsonb_agg(to_jsonb(q) order by q.venues desc,q.province),'[]'::jsonb) FROM (SELECT province,count(*) AS venues FROM venues GROUP BY province ORDER BY count(*) desc,province LIMIT 8) q) AS provinces,
        (SELECT count(*) FROM role_subscriptions WHERE status='PENDING') AS "pendingRole",
        (SELECT count(*) FROM team_extra_subscriptions WHERE status='PENDING') AS "pendingExtras",
        (SELECT count(*) FROM bookings WHERE status='PENDING') AS "pendingBookings",
        (SELECT count(*) FROM venue_subscriptions WHERE status='ACTIVE' AND active_until>${now} AND active_until<=${soon}) AS "expiringPaid"
    `);
    type DayCount={day:string;count:number};
    const r=result.rows[0];if(!r)throw Error("Missing dashboard aggregate");
    const userSummary=[r.users as {total:number;active:number}],venueSummary=[r.venues as {total:number;active:number;verified:number;pending:number}];
    const teamSummary=[{total:r.teams}],competitionSummary=[{total:r.competitions}],activeVenuePaying=[{total:r.activeVenuePaying}],activeManagerPaying=[{total:r.activeManagerPaying}],extraSlots=[{total:r.extraSlots}],trialCohorts=[r.trials as {started:number;converted:number}];
    const userDaily=r.userDaily as DayCount[],venueDaily=r.venueDaily as DayCount[],teamDaily=r.teamDaily as DayCount[],competitionDaily=r.competitionDaily as DayCount[];
    const bookingDaily=r.bookingDaily as (DayCount&{online:number;gmv:number})[],paymentDaily=r.paymentDaily as (DayCount&{amount:number})[];
    const roles=r.roles as Snapshot["roleGrants"],provinces=r.provinces as Snapshot["topProvinces"];
    const pendingRole=[{total:r.pendingRole}],pendingExtras=[{total:r.pendingExtras}],pendingBookings=[{total:r.pendingBookings}],expiringPaid=[{total:r.expiringPaid}];
    const daily=timeline(from,days);
    const map=new Map(daily.map(point=>[point.date,point]));
    function apply(rows:readonly {day:string;count:number}[],key:SeriesKey){
      for(const row of rows){
        const point=map.get(row.day);
        if(point)point[key]+=num(row.count);
      }
    }
    apply(userDaily,"newUsers");apply(venueDaily,"newVenues");
    apply(teamDaily,"newTeams");apply(competitionDaily,"newCompetitions");
    apply(bookingDaily,"confirmedBookings");
    for(const row of bookingDaily){
      const point=map.get(row.day);
      if(point)point.bookingGmvAfn+=num(row.gmv);
    }
    for(const row of paymentDaily){
      const point=map.get(row.day);
      if(point)point.recordedVenuePaymentsAfn+=num(row.amount);
    }
    const sum=(key:SeriesKey)=>daily.reduce((total,row)=>total+row[key],0);
    return {
      business:await businessAnalytics(tx,from,today,days,now),
      period:{from,to:today,days,timezone:tz},
      totals:{
        users:num(userSummary[0]?.total),
        activeAccounts:num(userSummary[0]?.active),
        venues:num(venueSummary[0]?.total),
        activeVenues:num(venueSummary[0]?.active),
        verifiedVenues:num(venueSummary[0]?.verified),
        payingVenues:num(activeVenuePaying[0]?.total),
        payingTeamManagers:num(activeManagerPaying[0]?.total),
        activeExtraTeamSlots:num(extraSlots[0]?.total),
        trialStartedVenues:num(trialCohorts[0]?.started),
        trialConvertedVenues:num(trialCohorts[0]?.converted),
        teams:num(teamSummary[0]?.total),
        activeCompetitions:num(competitionSummary[0]?.total),
      },
      metrics:{
        newUsers:sum("newUsers"),newVenues:sum("newVenues"),
        newTeams:sum("newTeams"),newCompetitions:sum("newCompetitions"),
        confirmedBookings:sum("confirmedBookings"),
        onlineConfirmedBookings:bookingDaily.reduce((total,row)=>total+num(row.online),0),
        bookingGmvAfn:sum("bookingGmvAfn"),
        recordedVenuePaymentsAfn:sum("recordedVenuePaymentsAfn"),
        recordedVenuePaymentsCount:paymentDaily.reduce((total,row)=>total+num(row.count),0),
      },
      daily,
      roleGrants:roles.map(row=>({role:row.role,count:num(row.count)})),
      topProvinces:provinces.map(row=>({province:row.province,venues:num(row.venues)})),
      attention:{
        pendingVenueVerifications:num(venueSummary[0]?.pending),
        pendingRoleSubscriptions:num(pendingRole[0]?.total),
        pendingExtraTeamSlots:num(pendingExtras[0]?.total),
        pendingBookings:num(pendingBookings[0]?.total),
        expiringPaidVenues7d:num(expiringPaid[0]?.total),
      },
      revenueScope:"RECORDED_VENUE_PAYMENTS_ONLY",
      gmvScope:"CONFIRMED_BOOKING_VALUE_NOT_CASH",
    };
    },{isolationLevel:"repeatable read",accessMode:"read only"});
  }
}

import type {Database} from "@leaguekick/database";
import {sql} from "drizzle-orm";
import {adminBusinessAnalyticsSchema,type AdminBusinessAnalytics} from "@leaguekick/contracts";

type Period=AdminBusinessAnalytics["current"];
const keys=["newUsers","newVerifiedUsers","engagedUsers","newBookings","confirmedBookings","cancelledBookings","pendingBookings","onlineBookings","posts","likes","comments","follows","reviews","recordedRevenueAfn","voidedReceiptsAfn","venueRevenueAfn","roleRevenueAfn","extraTeamRevenueAfn"] as const;
function integer(value:unknown){const n=Number(value??0);if(!Number.isSafeInteger(n)||n<0)throw Error("Invalid business metric");return n;}
function shift(day:string,offset:number){const d=new Date(day+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10);}
function midnight(day:string){return new Date(day+"T00:00:00+04:30");}

/** Read only: caller owns the repeatable-read transaction. All returns are aggregate counts. */
export async function businessAnalytics(db:Pick<Database,"execute">,from:string,today:string,days:number,now:Date):Promise<AdminBusinessAnalytics>{
  const previousFrom=shift(from,-days),previousTo=shift(from,-1);
  const start=midnight(previousFrom),cut=midnight(from);
  const result=await db.execute(sql`
    WITH
    events AS MATERIALIZED (
      SELECT created_at AS at,id AS actor,'signup' AS kind,email_verified_at<=${now} AS verified,NULL::text AS booking_status,NULL::text AS booking_source FROM users WHERE created_at>=${start} AND created_at<=${now}
      UNION ALL SELECT created_at,player_user_id,'booking',false,status::text,source::text FROM bookings WHERE created_at>=${start} AND created_at<=${now}
      UNION ALL SELECT created_at,created_by_user_id,'post',false,NULL,NULL FROM social_posts WHERE created_at>=${start} AND created_at<=${now} AND status='PUBLISHED' AND visibility='PUBLIC'
      UNION ALL SELECT l.created_at,l.user_id,'like',false,NULL,NULL FROM social_post_likes l JOIN social_posts p ON p.id=l.post_id WHERE l.created_at>=${start} AND l.created_at<=${now} AND p.status='PUBLISHED' AND p.visibility='PUBLIC'
      UNION ALL SELECT c.created_at,c.user_id,'comment',false,NULL,NULL FROM social_post_comments c JOIN social_posts p ON p.id=c.post_id WHERE c.created_at>=${start} AND c.created_at<=${now} AND c.hidden_at IS NULL AND p.status='PUBLISHED' AND p.visibility='PUBLIC'
      UNION ALL SELECT created_at,user_id,'follow',false,NULL,NULL FROM social_follows WHERE created_at>=${start} AND created_at<=${now}
      UNION ALL SELECT r.created_at,r.user_id,'review',false,NULL,NULL FROM venue_reviews r LEFT JOIN venue_review_details d ON d.review_id=r.id WHERE r.created_at>=${start} AND r.created_at<=${now} AND d.hidden_at IS NULL
    ), receipts AS MATERIALIZED (
      SELECT created_at AS at,amount_afn AS amount,status::text,'VENUE' AS kind FROM subscription_payments WHERE created_at>=${start} AND created_at<=${now}
      UNION ALL SELECT created_at,amount_afn,status::text,kind FROM paid_entitlement_payments WHERE created_at>=${start} AND created_at<=${now}
    ), buckets AS (SELECT 'previous' AS period,${start}::timestamptz AS lo,${cut}::timestamptz AS hi UNION ALL SELECT 'current',${cut}::timestamptz,${now}::timestamptz+interval '1 microsecond'),
    activity AS (
      SELECT b.period,count(*) FILTER(WHERE e.kind='signup') AS "newUsers",count(*) FILTER(WHERE e.kind='signup' AND e.verified) AS "newVerifiedUsers",
      count(DISTINCT e.actor) FILTER(WHERE e.kind<>'signup') AS "engagedUsers",
      count(*) FILTER(WHERE e.kind='booking') AS "newBookings",count(*) FILTER(WHERE e.kind='booking' AND e.booking_status='CONFIRMED') AS "confirmedBookings",
      count(*) FILTER(WHERE e.kind='booking' AND e.booking_status='CANCELLED') AS "cancelledBookings",count(*) FILTER(WHERE e.kind='booking' AND e.booking_status='PENDING') AS "pendingBookings",
      count(*) FILTER(WHERE e.kind='booking' AND e.booking_source='ONLINE') AS "onlineBookings",
      count(*) FILTER(WHERE e.kind='post') AS posts,count(*) FILTER(WHERE e.kind='like') AS likes,count(*) FILTER(WHERE e.kind='comment') AS comments,
      count(*) FILTER(WHERE e.kind='follow') AS follows,count(*) FILTER(WHERE e.kind='review') AS reviews
      FROM buckets b LEFT JOIN events e ON e.at>=b.lo AND e.at<b.hi GROUP BY b.period
    ), finance AS (
      SELECT p.period,coalesce(sum(r.amount) FILTER(WHERE r.status='RECORDED'),0) AS "recordedRevenueAfn",
      coalesce(sum(r.amount) FILTER(WHERE r.status='VOIDED'),0) AS "voidedReceiptsAfn",
      coalesce(sum(r.amount) FILTER(WHERE r.status='RECORDED' AND r.kind='VENUE'),0) AS "venueRevenueAfn",
      coalesce(sum(r.amount) FILTER(WHERE r.status='RECORDED' AND r.kind='PAID_ROLE'),0) AS "roleRevenueAfn",
      coalesce(sum(r.amount) FILTER(WHERE r.status='RECORDED' AND r.kind='EXTRA_TEAM'),0) AS "extraTeamRevenueAfn"
      FROM buckets p LEFT JOIN receipts r ON r.at>=p.lo AND r.at<p.hi GROUP BY p.period
    ), daily_events AS (
      SELECT at,0::bigint AS revenue,case when kind='booking' then 1 else 0 end AS bookings,case when actor is not null then 1 else 0 end AS actions FROM events WHERE at>=${cut} AND kind<>'signup'
      UNION ALL SELECT at,amount,0,0 FROM receipts WHERE at>=${cut} AND status='RECORDED'
    ), daily AS (
      SELECT to_char(at AT TIME ZONE 'Asia/Kabul','YYYY-MM-DD') AS day,sum(revenue) AS revenue,sum(bookings) AS bookings,sum(actions) AS actions FROM daily_events GROUP BY 1
    ), periods AS (
      SELECT a.*,f."recordedRevenueAfn",f."voidedReceiptsAfn",f."venueRevenueAfn",f."roleRevenueAfn",f."extraTeamRevenueAfn" FROM activity a JOIN finance f USING(period)
    )
    SELECT (select jsonb_agg(to_jsonb(p)) from periods p) AS periods,(select coalesce(jsonb_agg(to_jsonb(d)),'[]'::jsonb) from daily d) AS daily
  `);
  const row=result.rows[0];if(!row)throw Error("Missing business aggregate");
  const periods=row.periods as Array<Record<string,unknown>>;
  const period=(name:string):Period=>{
    const r=periods.find(p=>p.period===name);
    return Object.fromEntries(keys.map(k=>[k,integer(r?.[k])])) as Period;
  };
  // Daily additive series and period totals share the same source scan.
  const map=new Map((row.daily as Array<Record<string,unknown>>).map(r=>[r.day,r]));
  const daily=Array.from({length:days},(_,i)=>{const date=shift(from,i),r=map.get(date);return {date,recordedRevenueAfn:integer(r?.revenue),newBookings:integer(r?.bookings),engagementActions:integer(r?.actions)};});
  const attendance=await db.execute(sql`WITH elapsed AS (
      SELECT coalesce((SELECT e.state FROM booking_attendance_events e WHERE e.booking_id=b.id AND e.recorded_at<=${now} ORDER BY e.revision DESC LIMIT 1),'UNKNOWN') AS attendance
      FROM bookings b WHERE b.status='CONFIRMED' AND b.starts_at>=${cut} AND b.ends_at<=${now}
    ) SELECT count(*) FILTER(WHERE attendance='COMPLETED') AS completed,count(*) FILTER(WHERE attendance='NO_SHOW') AS "noShow",count(*) FILTER(WHERE attendance='UNKNOWN') AS unknown,count(*) FILTER(WHERE attendance='CHECKED_IN') AS "checkedIn" FROM elapsed`);
  const a=attendance.rows[0];
  return adminBusinessAnalyticsSchema.parse({previousPeriod:{from:previousFrom,to:previousTo},current:period("current"),previous:period("previous"),daily,attendance:{completed:integer(a?.completed),noShow:integer(a?.noShow),unknown:integer(a?.unknown),checkedIn:integer(a?.checkedIn)},revenueScope:"ALL_MANUAL_RECORDED_RECEIPTS",engagementScope:"RETAINED_USER_ACTIONS_NOT_APP_SESSIONS",comparisonScope:"EQUAL_KABUL_CALENDAR_WINDOWS_CURRENT_DAY_PARTIAL"});
}

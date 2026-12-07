// Test-only reference implementation from Phase 65 (132e2be527ee82b7525bf6dfcd69947c246eb171). Never used by the API runtime.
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
    events AS (
      SELECT created_at AS at, id AS actor,'signup' AS kind FROM users WHERE created_at>=${start} AND created_at<=${now}
      UNION ALL SELECT created_at,id,'verified_signup' FROM users WHERE created_at>=${start} AND created_at<=${now} AND email_verified_at<=${now}
      UNION ALL SELECT created_at,player_user_id,'booking' FROM bookings WHERE created_at>=${start} AND created_at<=${now}
      UNION ALL SELECT created_at,created_by_user_id,'post' FROM social_posts WHERE created_at>=${start} AND created_at<=${now} AND status='PUBLISHED' AND visibility='PUBLIC'
      UNION ALL SELECT l.created_at,l.user_id,'like' FROM social_post_likes l JOIN social_posts p ON p.id=l.post_id WHERE l.created_at>=${start} AND l.created_at<=${now} AND p.status='PUBLISHED' AND p.visibility='PUBLIC'
      UNION ALL SELECT c.created_at,c.user_id,'comment' FROM social_post_comments c JOIN social_posts p ON p.id=c.post_id WHERE c.created_at>=${start} AND c.created_at<=${now} AND c.hidden_at IS NULL AND p.status='PUBLISHED' AND p.visibility='PUBLIC'
      UNION ALL SELECT created_at,user_id,'follow' FROM social_follows WHERE created_at>=${start} AND created_at<=${now}
      UNION ALL SELECT r.created_at,r.user_id,'review' FROM venue_reviews r LEFT JOIN venue_review_details d ON d.review_id=r.id WHERE r.created_at>=${start} AND r.created_at<=${now} AND d.hidden_at IS NULL
    ), receipts AS (
      SELECT created_at AS at,amount_afn AS amount,status::text,'VENUE' AS kind FROM subscription_payments WHERE created_at>=${start} AND created_at<=${now}
      UNION ALL SELECT created_at,amount_afn,status::text,kind FROM paid_entitlement_payments WHERE created_at>=${start} AND created_at<=${now}
    ), buckets AS (SELECT 'previous' AS period,${start}::timestamptz AS lo,${cut}::timestamptz AS hi UNION ALL SELECT 'current',${cut}::timestamptz,${now}::timestamptz+interval '1 microsecond'),
    activity AS (
      SELECT b.period,count(*) FILTER(WHERE e.kind='signup') AS "newUsers",count(*) FILTER(WHERE e.kind='verified_signup') AS "newVerifiedUsers",
      count(DISTINCT e.actor) FILTER(WHERE e.kind NOT IN ('signup','verified_signup')) AS "engagedUsers",
      count(*) FILTER(WHERE e.kind='post') AS posts,count(*) FILTER(WHERE e.kind='like') AS likes,count(*) FILTER(WHERE e.kind='comment') AS comments,
      count(*) FILTER(WHERE e.kind='follow') AS follows,count(*) FILTER(WHERE e.kind='review') AS reviews
      FROM buckets b LEFT JOIN events e ON e.at>=b.lo AND e.at<b.hi GROUP BY b.period
    ), demand AS (
      SELECT p.period,count(b.id) AS "newBookings",count(*) FILTER(WHERE b.status='CONFIRMED') AS "confirmedBookings",
      count(*) FILTER(WHERE b.status='CANCELLED') AS "cancelledBookings",count(*) FILTER(WHERE b.status='PENDING') AS "pendingBookings",
      count(*) FILTER(WHERE b.source='ONLINE') AS "onlineBookings"
      FROM buckets p LEFT JOIN bookings b ON b.created_at>=p.lo AND b.created_at<p.hi GROUP BY p.period
    ), finance AS (
      SELECT p.period,coalesce(sum(r.amount) FILTER(WHERE r.status='RECORDED'),0) AS "recordedRevenueAfn",
      coalesce(sum(r.amount) FILTER(WHERE r.status='VOIDED'),0) AS "voidedReceiptsAfn",
      coalesce(sum(r.amount) FILTER(WHERE r.status='RECORDED' AND r.kind='VENUE'),0) AS "venueRevenueAfn",
      coalesce(sum(r.amount) FILTER(WHERE r.status='RECORDED' AND r.kind='PAID_ROLE'),0) AS "roleRevenueAfn",
      coalesce(sum(r.amount) FILTER(WHERE r.status='RECORDED' AND r.kind='EXTRA_TEAM'),0) AS "extraTeamRevenueAfn"
      FROM buckets p LEFT JOIN receipts r ON r.at>=p.lo AND r.at<p.hi GROUP BY p.period
    )
    SELECT a.*,d."newBookings",d."confirmedBookings",d."cancelledBookings",d."pendingBookings",d."onlineBookings",
    f."recordedRevenueAfn",f."voidedReceiptsAfn",f."venueRevenueAfn",f."roleRevenueAfn",f."extraTeamRevenueAfn"
    FROM activity a JOIN demand d USING(period) JOIN finance f USING(period)
  `);
  const period=(name:string):Period=>{
    const row=result.rows.find(r=>r.period===name);
    return Object.fromEntries(keys.map(k=>[k,integer(row?.[k])])) as Period;
  };
  // Daily additive series. Distinct users are counted over the full period, never summed from daily uniques.
  const dailyResult=await db.execute(sql`
    WITH daily_events AS (
      SELECT created_at AS at,0::bigint AS revenue,1 AS bookings,CASE WHEN player_user_id IS NOT NULL THEN 1 ELSE 0 END AS actions FROM bookings WHERE created_at>=${cut} AND created_at<=${now}
      UNION ALL SELECT created_at,0,0,1 FROM social_posts WHERE created_at>=${cut} AND created_at<=${now} AND status='PUBLISHED' AND visibility='PUBLIC'
      UNION ALL SELECT l.created_at,0,0,1 FROM social_post_likes l JOIN social_posts p ON p.id=l.post_id WHERE l.created_at>=${cut} AND l.created_at<=${now} AND p.status='PUBLISHED' AND p.visibility='PUBLIC'
      UNION ALL SELECT c.created_at,0,0,1 FROM social_post_comments c JOIN social_posts p ON p.id=c.post_id WHERE c.created_at>=${cut} AND c.created_at<=${now} AND c.hidden_at IS NULL AND p.status='PUBLISHED' AND p.visibility='PUBLIC'
      UNION ALL SELECT created_at,0,0,1 FROM social_follows WHERE created_at>=${cut} AND created_at<=${now}
      UNION ALL SELECT r.created_at,0,0,1 FROM venue_reviews r LEFT JOIN venue_review_details d ON d.review_id=r.id WHERE r.created_at>=${cut} AND r.created_at<=${now} AND d.hidden_at IS NULL
      UNION ALL SELECT created_at,amount_afn,0,0 FROM subscription_payments WHERE status='RECORDED' AND created_at>=${cut} AND created_at<=${now}
      UNION ALL SELECT created_at,amount_afn,0,0 FROM paid_entitlement_payments WHERE status='RECORDED' AND created_at>=${cut} AND created_at<=${now}
    )
    SELECT to_char(at AT TIME ZONE 'Asia/Kabul','YYYY-MM-DD') AS day,sum(revenue) AS revenue,sum(bookings) AS bookings,sum(actions) AS actions FROM daily_events GROUP BY 1
  `);
  const map=new Map(dailyResult.rows.map(r=>[r.day,r]));
  const daily=Array.from({length:days},(_,i)=>{const date=shift(from,i),r=map.get(date);return {date,recordedRevenueAfn:integer(r?.revenue),newBookings:integer(r?.bookings),engagementActions:integer(r?.actions)};});
  const attendance=await db.execute(sql`WITH elapsed AS (
      SELECT coalesce((SELECT e.state FROM booking_attendance_events e WHERE e.booking_id=b.id AND e.recorded_at<=${now} ORDER BY e.revision DESC LIMIT 1),'UNKNOWN') AS attendance
      FROM bookings b WHERE b.status='CONFIRMED' AND b.starts_at>=${cut} AND b.ends_at<=${now}
    ) SELECT count(*) FILTER(WHERE attendance='COMPLETED') AS completed,count(*) FILTER(WHERE attendance='NO_SHOW') AS "noShow",count(*) FILTER(WHERE attendance='UNKNOWN') AS unknown,count(*) FILTER(WHERE attendance='CHECKED_IN') AS "checkedIn" FROM elapsed`);
  const a=attendance.rows[0];
  return adminBusinessAnalyticsSchema.parse({previousPeriod:{from:previousFrom,to:previousTo},current:period("current"),previous:period("previous"),daily,attendance:{completed:integer(a?.completed),noShow:integer(a?.noShow),unknown:integer(a?.unknown),checkedIn:integer(a?.checkedIn)},revenueScope:"ALL_MANUAL_RECORDED_RECEIPTS",engagementScope:"RETAINED_USER_ACTIONS_NOT_APP_SESSIONS",comparisonScope:"EQUAL_KABUL_CALENDAR_WINDOWS_CURRENT_DAY_PARTIAL"});
}

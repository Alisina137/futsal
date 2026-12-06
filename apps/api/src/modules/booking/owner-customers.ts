import type {Database} from "@leaguekick/database";
import type {OwnerCustomerDirectory,OwnerCustomerDetail,OwnerCustomerHistoryQuery,OwnerCustomerQuery,OwnerCustomerKind,OwnerCustomerRow,OwnerCustomerSummary,OwnerCustomerHistoryItem} from "@leaguekick/contracts";
import {sql} from "drizzle-orm";
import {errors} from "../../lib/errors.js";

/** No identity matching on phone/name. Account rows are grouped by actual
 * online booking owner; all other records remain separate manual records.
 * No email, phone, booking notes or private review identity is projected. */
function scoped(owner:string,venue:string,now:Date){
 const at=now.toISOString(),risk=new Date(now.getTime()-30*86400000).toISOString(),lapsed=new Date(now.getTime()-60*86400000).toISOString();
 return sql`WITH scoped AS (
   SELECT b.id,b.area_id,b.source,b.status,b.starts_at,b.ends_at,b.price_afn,
   CASE WHEN b.source='ONLINE' AND b.player_user_id IS NOT NULL THEN 'ACCOUNT' ELSE 'MANUAL' END AS kind,
   CASE WHEN b.source='ONLINE' AND b.player_user_id IS NOT NULL THEN b.player_user_id ELSE b.id END AS customer_id,
   CASE WHEN b.source='ONLINE' AND b.player_user_id IS NOT NULL THEN u.display_name ELSE b.customer_name END AS name,
   coalesce(a.state,'UNKNOWN') AS attendance,
   (b.status='CONFIRMED' AND b.ends_at<=${at}::timestamptz AND coalesce(a.state,'UNKNOWN')<>'NO_SHOW') AS qualifying,
   (b.status='CONFIRMED' AND b.starts_at>${at}::timestamptz) AS upcoming
   FROM bookings b JOIN venues v ON v.id=b.venue_id
   LEFT JOIN users u ON u.id=b.player_user_id AND b.source='ONLINE'
   LEFT JOIN LATERAL (SELECT e.state FROM booking_attendance_events e WHERE e.booking_id=b.id ORDER BY e.revision DESC LIMIT 1) a ON true
   WHERE b.venue_id=${venue}::uuid AND v.owner_user_id=${owner}::uuid AND v.status<>'SUSPENDED'
 ), grouped AS (
   SELECT customer_id AS id,kind,max(name) AS name,
     count(*)::int AS "bookingCount",
     count(*) filter(where qualifying)::int AS "qualifyingCount",
     count(*) filter(where qualifying AND attendance='COMPLETED')::int AS "attendedCount",
     count(*) filter(where attendance='NO_SHOW')::int AS "noShowCount",
     count(*) filter(where status='CANCELLED')::int AS "cancelledCount",
     count(*) filter(where status='PENDING')::int AS "pendingCount",
     count(*) filter(where upcoming)::int AS "upcomingCount",
     coalesce(sum(price_afn) filter(where status<>'CANCELLED'),0)::bigint AS "bookingValueAfn",
     min(starts_at) AS "firstBookingAt",max(starts_at) AS "lastBookingAt",
     max(ends_at) filter(where qualifying) AS "lastQualifyingAt",
     min(starts_at) filter(where upcoming) AS "nextBookingAt"
   FROM scoped GROUP BY kind,customer_id
 ), classified AS (
   SELECT *,CASE WHEN kind='MANUAL' THEN 'MANUAL'
      WHEN "qualifyingCount"=0 THEN 'PROSPECTIVE'
      WHEN "upcomingCount"=0 AND "pendingCount"=0 AND "lastQualifyingAt"<=${lapsed}::timestamptz THEN 'LAPSED'
      WHEN "upcomingCount"=0 AND "pendingCount"=0 AND "lastQualifyingAt"<=${risk}::timestamptz THEN 'AT_RISK'
      WHEN "qualifyingCount">=5 THEN 'LOYAL'
      WHEN "qualifyingCount">=2 THEN 'REPEAT' ELSE 'NEW' END AS segment
   FROM grouped
 )`;
}
function row(value:unknown):OwnerCustomerRow{
 const r=value as OwnerCustomerRow;
 return {...r,bookingValueAfn:Number(r.bookingValueAfn),firstBookingAt:new Date(r.firstBookingAt).toISOString(),lastBookingAt:new Date(r.lastBookingAt).toISOString(),lastQualifyingAt:r.lastQualifyingAt?new Date(r.lastQualifyingAt).toISOString():null,nextBookingAt:r.nextBookingAt?new Date(r.nextBookingAt).toISOString():null};
}
export async function customerDirectory(db:Database,owner:string,venue:string,query:OwnerCustomerQuery,now:Date):Promise<OwnerCustomerDirectory>{
 const order=query.sort==="loyalty"?sql`"qualifyingCount" DESC,"lastBookingAt" DESC,kind,id`:query.sort==="retention"?sql`CASE segment WHEN 'LAPSED' THEN 0 WHEN 'AT_RISK' THEN 1 WHEN 'PROSPECTIVE' THEN 2 ELSE 3 END,"lastQualifyingAt" ASC NULLS LAST,kind,id`:sql`"lastBookingAt" DESC,kind,id`;
 const result=await db.execute(sql`${scoped(owner,venue,now)}, filtered AS (
   SELECT * FROM classified WHERE (${query.segment??null}::text IS NULL OR segment=${query.segment??null}) AND (${query.q}='' OR strpos(lower(coalesce(name,'')),lower(${query.q}))>0)
 ), paged AS (
   SELECT *,row_number() over(order by ${order}) AS ordinal FROM filtered ORDER BY ${order} LIMIT ${query.pageSize} OFFSET ${(query.page-1)*query.pageSize}
 ), totals AS (
   SELECT count(*) filter(where kind='ACCOUNT')::int accounts,
     count(*) filter(where kind='MANUAL')::int "manualRecords",
     count(*) filter(where kind='ACCOUNT' AND "qualifyingCount">0)::int "qualifyingAccounts",
     count(*) filter(where kind='ACCOUNT' AND "qualifyingCount">=2)::int "repeatAccounts",
     count(*) filter(where kind='ACCOUNT' AND "qualifyingCount">=5)::int "loyalAccounts",
     count(*) filter(where segment='AT_RISK')::int "atRiskAccounts",
     count(*) filter(where segment='LAPSED')::int "lapsedAccounts",
     count(*) filter(where segment='NEW')::int "newAccounts",
     count(*) filter(where segment='PROSPECTIVE')::int "prospectiveAccounts",
     count(*) filter(where kind='ACCOUNT' AND "upcomingCount">0)::int "upcomingAccounts"
   FROM classified
 )
 SELECT (SELECT count(*)::int FROM filtered) AS total,
   (SELECT to_jsonb(totals) FROM totals) AS summary,
   coalesce((SELECT jsonb_agg(to_jsonb(paged)-'ordinal' ORDER BY ordinal) FROM paged),'[]'::jsonb) AS items`);
 const r=result.rows[0]!;
 const total=Number(r.total);
 return {venueId:venue,generatedAt:now.toISOString(),items:(r.items as unknown[]).map(row),summary:r.summary as OwnerCustomerSummary,page:query.page,pageSize:query.pageSize,total,hasMore:query.page*query.pageSize<total};
}
export async function customerDetail(db:Database,owner:string,venue:string,kind:OwnerCustomerKind,id:string,query:OwnerCustomerHistoryQuery,now:Date):Promise<OwnerCustomerDetail>{
 const result=await db.execute(sql`${scoped(owner,venue,now)}, selected AS (
    SELECT * FROM classified WHERE kind=${kind} AND id=${id}::uuid
 ), history AS (
   SELECT s.id,va.name AS "areaName",s.source,s.status,s.starts_at AS "startsAt",s.ends_at AS "endsAt",s.price_afn AS "priceAfn",s.attendance
   FROM scoped s JOIN venue_areas va ON va.id=s.area_id WHERE s.kind=${kind} AND s.customer_id=${id}::uuid
 ), paged AS (
   SELECT * FROM history ORDER BY "startsAt" DESC,id DESC LIMIT ${query.pageSize} OFFSET ${(query.page-1)*query.pageSize}
 )
 SELECT (SELECT to_jsonb(selected) FROM selected) AS customer,
 (SELECT count(*)::int FROM history) AS total,
 coalesce((SELECT jsonb_agg(to_jsonb(paged) ORDER BY "startsAt" DESC,id DESC) FROM paged),'[]'::jsonb) AS history`);
 const r=result.rows[0]!;
 if(!r.customer)throw errors.forbidden("CUSTOMER_ACCESS_DENIED","Customer is not available for this venue.");
 const total=Number(r.total);
 const history=(r.history as OwnerCustomerHistoryItem[]).map(h=>({...h,startsAt:new Date(h.startsAt).toISOString(),endsAt:new Date(h.endsAt).toISOString()}));
 return {venueId:venue,generatedAt:now.toISOString(),customer:row(r.customer),history,page:query.page,pageSize:query.pageSize,total,hasMore:query.page*query.pageSize<total};
}

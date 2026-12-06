/** Disposable PostgreSQL only: real series transaction, migration gate and concurrent bookings. */
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createDatabase} from "@leaguekick/database";
import type {RecurringBookingPreview,RecurringBookingPlan} from "@leaguekick/contracts";
import {DrizzleBookingRepository} from "../src/modules/booking/booking.repository.js";
import {BookingService} from "../src/modules/booking/booking.service.js";
import {AdminTrustService} from "../src/modules/trust/admin-trust.service.js";
const url=process.env.DATABASE_URL??"";
const parsed=url?new URL(url):null;
if(process.env.CI!=="true"||parsed?.pathname!=="/futsal_ci"||!["127.0.0.1","localhost"].includes(parsed?.hostname))
 throw Error("Recurring booking tests refuse non-disposable CI databases.");
const {db,pool}=createDatabase(url);
const q=async(s:string,p:unknown[]=[])=> (await pool.query(s,p)).rows;
const one=async(s:string,p:unknown[]=[])=> (await q(s,p))[0];
const stamp=randomUUID().replace(/-/g,"").slice(0,12);
const user=async(n:string)=> (await one("insert into users(display_name,username,username_normalized,password_hash,preferred_language) values($1,$1,$1,'CI_ONLY','en') returning id",["qa22b"+n+stamp])).id as string;
const day=(n:number)=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
const quote=(p:RecurringBookingPreview)=>p.occurrences.map(s=>({startsAt:s.startsAt,endsAt:s.endsAt!,priceAfn:s.priceAfn!}));
try{
 const [owner,a,b]=await Promise.all([user("owner"),user("a"),user("b")]);
 const venue=(await one("insert into venues(owner_user_id,name,public_phone,province,city,address,timezone,booking_mode,status,verification_status,setup_completed_at) values($1,$2,'0000000000','Kabul','Kabul','CI only','Asia/Kabul','APPROVAL','ACTIVE','VERIFIED',now()) returning id",[owner,"QA recurring "+stamp])).id as string;
 const area=(await one("insert into venue_areas(venue_id,name,default_session_duration_minutes,base_price_afn,active) values($1,'Court',60,1000,true) returning id",[venue])).id as string;
 await q("insert into venue_subscriptions(venue_id,status,active_until) values($1,'ACTIVE',now()+interval '1 year')",[venue]);
 await q("insert into venue_opening_hours(venue_id,day_of_week,is_closed,opens_at,closes_at) select $1,d,false,'08:00','22:00' from generate_series(0,6) d",[venue]);
 const repo=new DrizzleBookingRepository(db);
 const clock={now:new Date()};
 const service=new BookingService(repo,()=>clock.now);
 const slots=(await service.getAvailability(venue,day(2))).slots;
 const first=slots[0]!,second=slots[1]!,third=slots[2]!;
 assert.ok(first&&second&&third);
 const plan:RecurringBookingPlan={areaId:area,startsAt:first.startsAt,frequency:"DAILY",endDate:day(4)};
 const preview=await service.previewRecurring(plan);assert.equal(preview.canBook,true);
 const input={...plan,quotes:quote(preview),idempotencyKey:"qa-series-a"};
 const retry=await Promise.all([service.createRecurring(a,input),service.createRecurring(a,input)]);
 assert.equal(retry[0]!.series.id,retry[1]!.series.id);
 assert.equal(retry[0]!.bookings.length,3);
 assert.ok(retry[0]!.bookings.every(x=>x.status==="PENDING"&&x.seriesId===retry[0]!.series.id));
 assert.equal((await one("select count(*)::int n from booking_series_entries where series_id=$1",[retry[0]!.series.id])).n,3);
 assert.equal((await one("select count(*)::int n from bookings where venue_id=$1",[venue])).n,3);
 await assert.rejects(service.seriesDetail(b,retry[0]!.series.id),{code:"BOOKING_ACCESS_DENIED"});
 assert.equal((await service.seriesDetail(owner,retry[0]!.series.id,true)).bookings.length,3);
 const directory=await service.ownerSeriesDirectory(owner,{scope:"UPCOMING",q:"",page:1,pageSize:15});
 assert.equal(directory.series.length,1);assert.equal(directory.series[0]!.id,retry[0]!.series.id);assert.equal(directory.series[0]!.futurePending,3);assert.equal(directory.series[0]!.nonCancelledValueAfn,3000);
 assert.equal((await service.ownerSeriesDirectory(owner,{scope:"HISTORY",q:"",page:1,pageSize:15})).series.length,0);
 assert.equal((await service.ownerSeriesDirectory(owner,{scope:"ALL",q:"no-match-"+stamp,page:1,pageSize:15})).series.length,0);
 await assert.rejects(service.ownerSeriesDirectory(b,{scope:"ALL",q:"",page:1,pageSize:15}),{code:"VENUE_REQUIRED"});
 await service.confirmOwnerBooking(owner,retry[0]!.bookings[0]!.id);
 assert.equal((await repo.getBooking(retry[0]!.bookings[0]!.id))?.status,"CONFIRMED");
 const [occA,occB,occC]=retry[0]!.bookings;
 assert.ok(occA&&occB&&occC);
 const selectedSeries=retry[0]!.series.id;
 const expectedPending={id:occB.id,expectedStatus:"PENDING" as const};
 await assert.rejects(service.actOnSeriesOccurrences(a,selectedSeries,false,{action:"APPROVE",occurrences:[expectedPending]}),{code:"BOOKING_ACCESS_DENIED"});
 await assert.rejects(service.actOnSeriesOccurrences(b,selectedSeries,false,{action:"CANCEL",occurrences:[expectedPending]}),{code:"BOOKING_ACCESS_DENIED"});
 await assert.rejects(service.actOnSeriesOccurrences(owner,selectedSeries,true,{action:"CANCEL",occurrences:[expectedPending,{id:occA.id,expectedStatus:"PENDING"}]}),{code:"SERIES_SELECTION_CHANGED"});
 assert.equal((await repo.getBooking(occB.id))?.status,"PENDING","Stale batch must roll back completely");
 await q("update venues set status='SUSPENDED' where id=$1",[venue]);
 try{
  await assert.rejects(service.confirmOwnerBooking(owner,occB.id),{code:"VENUE_SUSPENDED"});
  await assert.rejects(service.actOnSeriesOccurrences(owner,selectedSeries,true,{action:"APPROVE",occurrences:[expectedPending]}),{code:"VENUE_SUSPENDED"});
 }finally{await q("update venues set status='ACTIVE' where id=$1",[venue]);}
 const expiryClock=clock.now;clock.now=new Date(occB.startsAt);
 try{
  await assert.rejects(service.cancelOwnerBooking(owner,occB.id),{code:"SERIES_SELECTION_CHANGED"});
  await assert.rejects(service.cancelPlayerBooking(a,occB.id),{code:"CANCELLATION_CLOSED"});
 }finally{clock.now=expiryClock;}
 const approved=await service.actOnSeriesOccurrences(owner,selectedSeries,true,{action:"APPROVE",occurrences:[expectedPending,{id:occC.id,expectedStatus:"PENDING"}]});
 assert.ok(approved.bookings.every(x=>x.status==="CONFIRMED"));
 const changed=await service.actOnSeriesOccurrences(a,selectedSeries,false,{action:"CANCEL",occurrences:[{id:occC.id,expectedStatus:"CONFIRMED"}],reason:"Selected cancellation"});
 assert.equal(changed.bookings.find(x=>x.id===occC.id)?.cancellationReason,"Selected cancellation");
 assert.equal(changed.bookings.find(x=>x.id===occB.id)?.status,"CONFIRMED");
 await assert.rejects(service.actOnSeriesOccurrences(owner,selectedSeries,true,{action:"CANCEL",occurrences:[{id:occC.id,expectedStatus:"CONFIRMED"}],reason:"Do not overwrite"}),{code:"SERIES_SELECTION_CHANGED"});
 assert.equal((await repo.getBooking(occC.id))?.cancellationReason,"Selected cancellation");
 const notices:string[]=[];
 const notifying=new BookingService(repo,()=>clock.now,{
  bookingCancelled:async({bookingId}:{bookingId:string})=>{notices.push(bookingId);throw Error("Simulated notification failure");},
 } as unknown as import("../src/modules/notifications/notification.types.js").NotificationPublisher);
 const concurrent=await Promise.allSettled([
  notifying.cancelPlayerBooking(a,occB.id,"single race"),
  notifying.actOnSeriesOccurrences(owner,selectedSeries,true,{action:"CANCEL",occurrences:[{id:occB.id,expectedStatus:"CONFIRMED"}],reason:"batch race"})
 ]);
 assert.ok(concurrent.some(x=>x.status==="fulfilled"));
 assert.equal((await repo.getBooking(occB.id))?.status,"CANCELLED");
 assert.deepEqual(notices,[occB.id],"Only the committed transition emits a cancellation event");
 const winningReason=(await repo.getBooking(occB.id))?.cancellationReason;
 await notifying.cancelPlayerBooking(a,occB.id,"retry");
 assert.equal((await repo.getBooking(occB.id))?.cancellationReason,winningReason);
 assert.deepEqual(notices,[occB.id]);
 const competing={...plan,startsAt:second.startsAt};
 const preview2=await service.previewRecurring(competing);assert.equal(preview2.canBook,true);
 const race=await Promise.allSettled([
  service.createRecurring(a,{...competing,quotes:quote(preview2),idempotencyKey:"qa-series-race"}),
  service.createOnlineBooking(b,{areaId:area,startsAt:preview2.occurrences[1]!.startsAt,idempotencyKey:"qa-single-race"}),
 ]);
 assert.equal(race.filter(r=>r.status==="fulfilled").length,1);
 const total=(await one("select count(*)::int n from bookings where venue_id=$1",[venue])).n;
 assert.equal(total,race[0]!.status==="fulfilled"?6:4,"No partial series may commit");
 const trust=new AdminTrustService(db);
 assert.ok((await trust.privacyStatus(a)).blockers.includes("ACTIVE_BOOKINGS"));
 assert.ok((await trust.privacyStatus(owner)).blockers.includes("OWNERSHIP"));
 const firstBooking=retry[0]!.bookings[0]!;
 await repo.cancelBooking({bookingId:firstBooking.id,cancelledByUserId:a,reason:"first cancellation",cancelledAt:new Date()});
 await repo.cancelBooking({bookingId:firstBooking.id,cancelledByUserId:owner,reason:"later retry",cancelledAt:new Date()});
 assert.equal((await repo.getBooking(firstBooking.id))?.cancellationReason,"first cancellation");
 const ownerCancel=await service.cancelRecurring(owner,retry[0]!.series.id,true);
 assert.ok(ownerCancel.bookings.every(x=>x.status==="CANCELLED"));
 const history=await service.ownerSeriesDirectory(owner,{scope:"HISTORY",q:"",page:1,pageSize:15});
 assert.equal(history.series.find(s=>s.id===retry[0]!.series.id)?.cancelled,3);
 assert.equal(history.series.find(s=>s.id===retry[0]!.series.id)?.nonCancelledValueAfn,0);
 // Simulate pre-migration schema without touching any non-CI database.
 await q("alter table booking_series_entries rename to booking_series_entries_ci_hidden");
 await q("alter table booking_series rename to booking_series_ci_hidden");
 try{
  await assert.rejects(service.previewRecurring(plan),{code:"SERIES_NOT_READY"});
  const single=await service.createOnlineBooking(b,{areaId:area,startsAt:third.startsAt,idempotencyKey:"qa-before-migration"});
  assert.equal(single.seriesId,null);
  assert.ok((await service.listPlayerBookings(b)).bookings.some(x=>x.id===single.id));
 }finally{
  await q("alter table booking_series_ci_hidden rename to booking_series");
  await q("alter table booking_series_entries_ci_hidden rename to booking_series_entries");
 }
 console.log("Phase 22B PostgreSQL passed: migration compatibility, parallel idempotency, single/series race, owner approval, scoped detail, atomic cancellation.");
}finally{await pool.end();}

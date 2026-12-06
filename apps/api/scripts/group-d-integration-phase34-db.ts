/** Integration races; never run against production. */
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createDatabase} from "@leaguekick/database";
import {DrizzleBookingRepository} from "../src/modules/booking/booking.repository.js";
import {BookingService} from "../src/modules/booking/booking.service.js";
import {DrizzleMarketingRepository} from "../src/modules/marketing/marketing.repository.js";
import {MarketingService} from "../src/modules/marketing/marketing.service.js";
import {DrizzleTimetableRepository} from "../src/modules/timetable/timetable.repository.js";
import {TimetableService} from "../src/modules/timetable/timetable.service.js";
import type {CreateBookingRecordInput,CreateBookingSeriesInput} from "../src/modules/booking/booking.types.js";
const url=process.env.DATABASE_URL??"",parsed=url?new URL(url):null;
if(process.env.CI!=="true"||parsed?.pathname!=="/futsal_ci"||!["127.0.0.1","localhost"].includes(parsed?.hostname))throw Error("Group D integration requires disposable CI database.");
const {db,pool}=createDatabase(url);
const one=async(s:string,p:unknown[]=[])=> (await pool.query(s,p)).rows[0];
const stamp=randomUUID().slice(0,10);
const user=async(n:string)=>(await one("insert into users(display_name,username,username_normalized,password_hash,preferred_language) values($1,$1,$1,'CI_ONLY','en') returning id",["qa34"+n+stamp])).id as string;
let change: (()=>Promise<unknown>)|null=null;
class InterleavingRepository extends DrizzleBookingRepository {
  async createBookingAtomic(input:CreateBookingRecordInput,clock?:()=>Date){
    const action=change;change=null;if(action)await action();
    return super.createBookingAtomic(input,clock);
  }
  async createSeriesAtomic(input:CreateBookingSeriesInput,clock?:()=>Date){
    const action=change;change=null;if(action)await action();
    return super.createSeriesAtomic(input,clock);
  }
}
try{
 const [owner,player,other]=await Promise.all([user("owner"),user("player"),user("other")]);
 const venue=(await one("insert into venues(owner_user_id,name,public_phone,province,city,address,timezone,booking_mode,status,verification_status,setup_completed_at) values($1,$2,'0000000000','Kabul','Kabul','CI only','Asia/Kabul','INSTANT','ACTIVE','VERIFIED',now()) returning id",[owner,"QA integration "+stamp])).id as string;
 const area=(await one("insert into venue_areas(venue_id,name,default_session_duration_minutes,base_price_afn,active) values($1,'Court',60,1000,true) returning id",[venue])).id as string;
 await pool.query("insert into venue_subscriptions(venue_id,status,active_until) values($1,'ACTIVE',now()+interval '1 year')",[venue]);
 await pool.query("insert into venue_opening_hours(venue_id,day_of_week,is_closed,opens_at,closes_at) select $1,d,false,'08:00','22:00' from generate_series(0,6) d",[venue]);
 const now=new Date(),day=(n:number)=>new Date(now.getTime()+n*86400000).toISOString().slice(0,10);
 const repo=new InterleavingRepository(db),service=new BookingService(repo,()=>now,undefined,new TimetableService(new DrizzleTimetableRepository(db),()=>now));
 const marketing=new MarketingService(new DrizzleMarketingRepository(db),service,()=>now);
 const slots=(await service.getAvailability(venue,day(2))).slots;assert.ok(slots.length>=5);
 const input=(index:number,key:string)=>({areaId:area,startsAt:slots[index]!.startsAt,expectedEndsAt:slots[index]!.endsAt,expectedPriceAfn:slots[index]!.priceAfn,idempotencyKey:key});
 const count=async()=>Number((await one("select count(*)::int n from bookings where venue_id=$1",[venue])).n);
 change=()=>pool.query("update venue_areas set base_price_afn=1200 where id=$1",[area]);
 await assert.rejects(service.createOnlineBooking(player,input(0,"phase34-price")), {code:"BOOKING_QUOTE_CHANGED"});assert.equal(await count(),0);
 await pool.query("update venue_areas set base_price_afn=1000 where id=$1",[area]);
 change=()=>pool.query("update venues set online_booking_enabled=false where id=$1",[venue]);
 await assert.rejects(service.createOnlineBooking(player,input(0,"phase34-pause")),{code:"BOOKING_QUOTE_CHANGED"});assert.equal(await count(),0);
 await pool.query("update venues set online_booking_enabled=true where id=$1",[venue]);
 const offer=await marketing.createPromotion(owner,{areaId:area,startsAt:slots[0]!.startsAt,discountedPriceAfn:800,expectedOriginalPriceAfn:1000,expectedEndsAt:slots[0]!.endsAt,title:"QA offer",notifyFollowers:false});
 change=()=>marketing.closePromotion(owner,offer.id);
 await assert.rejects(service.createOnlineBooking(player,{...input(0,"phase34-promo"),expectedPriceAfn:800}),{code:"BOOKING_QUOTE_CHANGED"});assert.equal(await count(),0);
 const plan={areaId:area,startsAt:slots[1]!.startsAt,frequency:"DAILY" as const,endDate:day(4)};
 const preview=await service.previewRecurring(plan);assert.equal(preview.canBook,true);
 const series={...plan,quotes:preview.occurrences.map(s=>({startsAt:s.startsAt,endsAt:s.endsAt!,priceAfn:s.priceAfn!})),idempotencyKey:"phase34-series"};
 change=()=>pool.query("update venues set booking_mode='APPROVAL' where id=$1",[venue]);
 await assert.rejects(service.createRecurring(player,series),{code:"BOOKING_QUOTE_CHANGED"});assert.equal(await count(),0);
 assert.equal((await one("select count(*)::int n from booking_series where venue_id=$1",[venue])).n,0);
 await pool.query("update venues set booking_mode='INSTANT' where id=$1",[venue]);
 const race=await Promise.allSettled([service.createOnlineBooking(player,input(2,"phase34-same-key")),service.createOnlineBooking(player,input(3,"phase34-same-key"))]);
 assert.equal(race.filter(x=>x.status==="fulfilled").length,1);
 assert.equal(race.filter(x=>x.status==="rejected"&&x.reason?.code==="BOOKING_KEY_REUSED").length,1);
 assert.equal(await count(),1);
 const slot=slots[4]!;
 const same=await Promise.allSettled([service.createOnlineBooking(player,{...input(4,"phase34-player")}),service.createOnlineBooking(other,{...input(4,"phase34-other")})]);
 assert.equal(same.filter(x=>x.status==="fulfilled").length,1);assert.equal(await count(),2);
 assert.ok(slot.startsAt);
 console.log("Phase 34 PostgreSQL passed: late price/pause/promotion/series-mode changes rolled back; cross-slot key reuse and concurrent occupancy prevented.");
}finally{await pool.end();}

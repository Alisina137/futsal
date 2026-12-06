import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createDatabase} from "@leaguekick/database";
import {DrizzleBookingRepository} from "../src/modules/booking/booking.repository.js";
import {BookingService} from "../src/modules/booking/booking.service.js";
const url=process.env.DATABASE_URL??"",parsed=url?new URL(url):null;
if(process.env.CI!=="true"||parsed?.pathname!=="/futsal_ci"||!["127.0.0.1","localhost"].includes(parsed?.hostname))throw Error("Attendance tests require disposable CI database.");
const {db,pool}=createDatabase(url);
const one=async(s:string,p:unknown[]=[])=> (await pool.query(s,p)).rows[0];
const stamp=randomUUID().slice(0,12);
const user=async(n:string)=>(await one("insert into users(display_name,username,username_normalized,password_hash,preferred_language) values($1,$1,$1,'CI_ONLY','en') returning id",["qa27"+n+stamp])).id as string;
try{
 const [owner,player,other]=await Promise.all([user("owner"),user("player"),user("other")]);
 const venue=(await one("insert into venues(owner_user_id,name,public_phone,province,city,address,timezone,booking_mode,status,verification_status,setup_completed_at) values($1,$2,'0000000000','Kabul','Kabul','CI only','Asia/Kabul','INSTANT','ACTIVE','VERIFIED',now()) returning id",[owner,"QA attendance "+stamp])).id as string;
 const area=(await one("insert into venue_areas(venue_id,name,default_session_duration_minutes,base_price_afn,active) values($1,'Court',60,1000,true) returning id",[venue])).id as string;
 const start=new Date("2026-12-06T10:00:00Z"),end=new Date("2026-12-06T11:00:00Z");
 const id=(await one("insert into bookings(venue_id,area_id,player_user_id,created_by_user_id,source,status,starts_at,ends_at,price_afn,cancellation_policy_snapshot) values($1,$2,$3,$3,'ONLINE','CONFIRMED',$4,$5,1000,'CI only') returning id",[venue,area,player,start,end])).id as string;
 const clock={now:new Date(start)};
 const repo=new DrizzleBookingRepository(db),service=new BookingService(repo,()=>clock.now);
 assert.equal((await service.ownerAttendance(owner,id)).state,"UNKNOWN");
 await assert.rejects(service.playerAttendance(other,id),{code:"BOOKING_ACCESS_DENIED"});
 await assert.rejects(service.updateOwnerAttendance(other,id,{action:"CHECK_IN",expectedRevision:0}),{code:"BOOKING_ACCESS_DENIED"});
 const race=await Promise.allSettled([service.updateOwnerAttendance(owner,id,{action:"CHECK_IN",expectedRevision:0}),service.updateOwnerAttendance(owner,id,{action:"CHECK_IN",expectedRevision:0})]);
 assert.equal(race.filter(x=>x.status==="fulfilled").length,1);
 assert.equal((await service.playerAttendance(player,id)).revision,1);
 clock.now=end;
 const complete=await service.updateOwnerAttendance(owner,id,{action:"COMPLETE",expectedRevision:1});
 assert.equal(complete.state,"COMPLETED");
 const corrected=await service.updateOwnerAttendance(owner,id,{action:"CORRECT",target:"NO_SHOW",reason:"Incorrect initial record",expectedRevision:2});
 assert.equal(corrected.history.length,3);
 assert.equal(corrected.state,"NO_SHOW");
 assert.equal((await repo.getBooking(id))?.status,"CONFIRMED");
 assert.equal((await repo.getBooking(id))?.priceAfn,1000);
 assert.equal(Object.keys(await service.playerAttendance(player,id)).includes("history"),false);
 await pool.query("alter table booking_attendance_events rename to booking_attendance_events_ci_hidden");
 try{await assert.rejects(service.ownerAttendance(owner,id),{code:"ATTENDANCE_NOT_READY"});assert.equal((await repo.getBooking(id))?.status,"CONFIRMED");}
 finally{await pool.query("alter table booking_attendance_events_ci_hidden rename to booking_attendance_events");}
 console.log("Phase 27 PostgreSQL: locked concurrent revision, scoped history, customer privacy, correction, unchanged booking status/price and pre-migration compatibility passed.");
}finally{await pool.end();}

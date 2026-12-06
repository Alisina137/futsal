import type {AttendanceAction,AttendanceEvent,AttendanceState,AttendanceUpdate,AttendanceSummary} from "@leaguekick/contracts";
import {errors} from "../../lib/errors.js";
export type AttendanceBooking={id:string;status:string;startsAt:Date|string;endsAt:Date|string};
export type AttendanceWrite={bookingId:string;venueId:string;actorUserId:string;input:AttendanceUpdate;now:Date};
export function attendanceSummary(bookingId:string,history:readonly AttendanceEvent[]):AttendanceSummary{
 const last=history.at(-1);
 return {bookingId,state:last?.state??"UNKNOWN",revision:last?.revision??0,recordedAt:last?.recordedAt??null};
}
/** No early check-in, no inferred attendance, and no no-show before the session ends. */
export function attendanceOptions(booking:AttendanceBooking,history:readonly AttendanceEvent[],now:Date){
 const current=attendanceSummary(booking.id,history);
 const allowed:AttendanceAction[]=[],correctionTargets:AttendanceState[]=[];
 const start=new Date(booking.startsAt).getTime(),end=new Date(booking.endsAt).getTime(),at=now.getTime();
 if(booking.status!=="CONFIRMED"||current.revision>=100||!Number.isFinite(start)||!Number.isFinite(end)||at<start)return {allowed,correctionTargets};
 const ended=at>=end;
 if(current.state==="UNKNOWN"){
   if(!ended)allowed.push("CHECK_IN");
   if(ended)allowed.push("COMPLETE","NO_SHOW");
 }
 if(current.state==="CHECKED_IN"&&ended)allowed.push("COMPLETE");
 if(current.revision>0){
   const targets:AttendanceState[]=ended?["UNKNOWN","COMPLETED","NO_SHOW"]:["UNKNOWN","CHECKED_IN"];
   correctionTargets.push(...targets.filter(x=>x!==current.state));
   if(correctionTargets.length)allowed.push("CORRECT");
 }
 return {allowed,correctionTargets};
}
export function nextAttendanceEvent(booking:AttendanceBooking,history:readonly AttendanceEvent[],write:AttendanceWrite):AttendanceEvent{
 const current=attendanceSummary(booking.id,history);
 if(current.revision!==write.input.expectedRevision)throw errors.conflict("ATTENDANCE_STALE","Attendance was changed. Refresh and try again.");
 const {allowed,correctionTargets}=attendanceOptions(booking,history,write.now);
 const {action,target}=write.input;
 if(!allowed.includes(action)||(action==="CORRECT"&&(!target||!correctionTargets.includes(target))))throw errors.badRequest("ATTENDANCE_INVALID_TRANSITION","This attendance action is not currently available.");
 const reason=write.input.reason?.trim()||null;
 if((action==="CORRECT"||action==="NO_SHOW")&&(!reason||reason.length<3))throw errors.badRequest("ATTENDANCE_REASON_REQUIRED","Enter a reason.");
 const state:AttendanceState=action==="CHECK_IN"?"CHECKED_IN":action==="COMPLETE"?"COMPLETED":action==="NO_SHOW"?"NO_SHOW":target!;
 return {revision:current.revision+1,action,previous:current.state,state,reason,recordedAt:write.now.toISOString(),actorUserId:write.actorUserId};
}

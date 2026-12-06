import {describe,it,expect,vi} from "vitest";
import {TimetableService} from "../src/modules/timetable/timetable.service.js";
import type {TimetableRepository,TimetableRecord,TimetableVenueRecord,TimetableOccupancyRecord} from "../src/modules/timetable/timetable.types.js";

const now=new Date("2026-12-06T08:00:00Z");
const venue:TimetableVenueRecord={id:"venue",ownerUserId:"owner",timezone:"Asia/Kabul",areas:[{id:"court",name:"Court",active:true,basePriceAfn:500,defaultSessionDurationMinutes:60}]};
const draft:TimetableRecord={id:"draft",venueId:venue.id,name:"Test",status:"DRAFT",effectiveFrom:"2026-12-07",effectiveUntil:"2026-12-07",defaultSlotDurationMinutes:60,bufferMinutes:0,createdByUserId:"owner",publishedAt:null,archivedAt:null,createdAt:now,updatedAt:now,periods:[{areaId:"court",dayOfWeek:1,startsAt:"09:00",endsAt:"12:00",priceAfn:500}]};
const occupancy=(type:TimetableOccupancyRecord["type"],start:string,end:string):TimetableOccupancyRecord=>({id:type,areaId:"court",areaName:"Court",type,startsAt:new Date(start),endsAt:new Date(end),title:type,priceAfn:100});
function setup(items:TimetableOccupancyRecord[]){
  const repo={getVenueByOwner:vi.fn(async()=>venue),listExceptions:vi.fn(async()=>[]),listOccupancies:vi.fn(async()=>items),getTimetable:vi.fn(async()=>draft),listTimetables:vi.fn(async()=>[draft]),publishTimetable:vi.fn(async()=>({...draft,status:"PUBLISHED" as const})),truncatePublishedTimetable:vi.fn()};
  return {repo,service:new TimetableService(repo as unknown as TimetableRepository,()=>now)};
}
describe("Phase 28 publication preview",()=>{
  it("checks bookings, blocks and competition occupancy but not promotions, without writes",async()=>{
    const {repo,service}=setup([occupancy("BOOKING","2026-12-07T02:00:00Z","2026-12-07T03:00:00Z"),occupancy("BLOCK","2026-12-07T07:30:00Z","2026-12-07T08:30:00Z"),occupancy("COMPETITION_MATCH","2026-12-07T02:00:00Z","2026-12-07T03:00:00Z"),occupancy("PROMOTION","2026-12-07T02:00:00Z","2026-12-07T03:00:00Z")]);
    expect((await service.previewDraft("owner",draft)).conflicts.map(x=>x.type)).toEqual(["BOOKING","BLOCK","COMPETITION_MATCH"]);
    expect(repo.publishTimetable).not.toHaveBeenCalled();expect(repo.truncatePublishedTimetable).not.toHaveBeenCalled();
  });
  it("rechecks occupancy on publication and blocks new conflicts",async()=>{
    const {repo,service}=setup([]);
    expect((await service.previewDraft("owner",draft)).conflicts).toHaveLength(0);
    repo.listOccupancies.mockResolvedValueOnce([occupancy("BOOKING","2026-12-07T02:00:00Z","2026-12-07T03:00:00Z")]);
    expect((await service.publish("owner","draft",now.toISOString())).conflicts).toHaveLength(1);
    expect(repo.publishTimetable).not.toHaveBeenCalled();
  });
  it("rejects an updated draft revision",async()=>{
    const {repo,service}=setup([]);
    await expect(service.publish("owner","draft","2026-12-05T08:00:00.000Z")).rejects.toThrow();
    expect(repo.publishTimetable).not.toHaveBeenCalled();
  });
  it("rejects a foreign court in an unsaved preview",async()=>{
    const {repo,service}=setup([]);
    await expect(service.previewDraft("owner",{...draft,periods:[{...draft.periods[0]!,areaId:"foreign"}]})).rejects.toThrow();
    expect(repo.listOccupancies).not.toHaveBeenCalled();
  });
});

describe("Phase 28 special-schedule preview and write coordination",()=>{
  it("previews a closure without writing",async()=>{
    const {repo,service}=setup([occupancy("BOOKING","2026-12-07T05:00:00Z","2026-12-07T06:00:00Z")]);
    repo.listTimetables.mockResolvedValueOnce([{...draft,status:"PUBLISHED"}]);
    const input={areaId:null,date:"2026-12-07",isClosed:true,periods:[],note:"Closure"};
    expect((await service.previewException("owner",input)).conflicts).toHaveLength(1);
    expect(repo.publishTimetable).not.toHaveBeenCalled();
  });
  it("rejects occupancy outside a published schedule during the final check",async()=>{
    const {repo,service}=setup([]);
    repo.listTimetables.mockResolvedValue([{...draft,status:"PUBLISHED"}]);
    await expect(service.assertPublishedIntervalIfPresent({venueId:venue.id,areaId:"court",timeZone:venue.timezone,startsAt:new Date("2026-12-07T02:00:00Z"),endsAt:new Date("2026-12-07T03:00:00Z")})).rejects.toThrow();
  });
  it("runs owner writes through the repository transaction callback",async()=>{
    const {repo}=setup([]);
    const scoped={...repo};
    const wrap=vi.fn(async(_owner:string,run:(r:TimetableRepository)=>Promise<unknown>)=>run(scoped as unknown as TimetableRepository));
    const service=new TimetableService({...repo,withOwnerScheduleWrite:wrap} as unknown as TimetableRepository,()=>now);
    await service.withOwnerWrite("owner",s=>s.publish("owner","draft"));
    expect(wrap).toHaveBeenCalledOnce();
    expect(repo.publishTimetable).toHaveBeenCalledOnce();
  });
});

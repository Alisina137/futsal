export type VenueViewMode="list"|"map";
export const venueViewPreferenceKey=(userId:string|null|undefined)=>"futsal.venue-view.v1:"+(userId?"user:"+userId:"guest");
export function readVenueViewPreference(raw:string|null):VenueViewMode{
  return raw==="map"?"map":"list";
}
/** A stored preference may hydrate only if no explicit choice happened since reading began. */
export function resolveVenueViewPreference(raw:string|null,startedRevision:number,currentRevision:number):VenueViewMode|null{
  return startedRevision===currentRevision?readVenueViewPreference(raw):null;
}

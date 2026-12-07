import type {VenueDirectoryFilters} from "@leaguekick/contracts";

/** Key only the actual server query, never the draft, UI mode or locale. */
export function venueDirectoryCriteriaKey(criteria:VenueDirectoryFilters):string {
  return JSON.stringify([
    criteria.date,criteria.q?.trim()??"",criteria.province??"",
    criteria.startTime??null,criteria.endTime??null,
    criteria.minPriceAfn??null,criteria.maxPriceAfn??null,
    criteria.availableOnly,criteria.sort,criteria.latitude??null,criteria.longitude??null,
    [...new Set(criteria.amenities??[])].sort(),
  ]);
}

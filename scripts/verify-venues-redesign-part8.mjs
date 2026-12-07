import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {normalizeVenuePriceInput,validVenueFilterRange} from "../apps/mobile/src/lib/venue-filter-actions.ts";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const page=read("apps/mobile/app/(app)/(tabs)/venues.tsx");
const api=read("apps/mobile/src/lib/api.ts");
const filters=read("apps/mobile/src/components/venues/VenueAdvancedFilters.tsx");
const card=read("apps/mobile/src/components/venues/VenueResultCard.tsx");
const slots=read("apps/mobile/src/components/venues/VenueSlotShortcuts.tsx");
assert.equal(normalizeVenuePriceInput("۱۲۳۴"),"1234");
assert.equal(normalizeVenuePriceInput("١٢٣٤"),"1234");
assert.equal(normalizeVenuePriceInput("AFN ۱,٢00"),"1200");
assert.equal(normalizeVenuePriceInput("۱۲۳۴۵۶۷۸"),"1234567");
const draft={date:"2026-12-07",period:"any",startTime:"06:00",endTime:"23:00",availableOnly:false,minPrice:"100",maxPrice:"500",sort:"recommended"};
assert.ok(validVenueFilterRange({...draft,minPrice:normalizeVenuePriceInput("۱۰۰")}));
assert.ok(!validVenueFilterRange({...draft,minPrice:normalizeVenuePriceInput("۹۰۰")}));
for(const marker of ["draftSearch.current.query=nextQuery","handledLocation.current===geo.attempt","draftSearch.current.province","inFlight.current?.controller.abort()","venueApi.search(criteria,controller.signal)","controller.abort();clearTimeout(timer)",'showResults&&viewMode==="map"?','venues.length===0?"booking.noVenues":"booking.mapNoPins"','accessibilityViewIsModal','hasSavedLocation={Boolean(geo.point||defaultPoint)}','mappedVenues.slice(0,25).some'])assert.ok(page.includes(marker),marker);
assert.ok(page.indexOf('<NearbyDeviceLocation key={geo.attempt}')<page.indexOf('testID="venue-followed-strip"'));
assert.ok(api.includes("search: (filters:VenueDirectoryFilters,signal?:AbortSignal)")&&api.includes('cache:"no-store",...(signal?{signal}:{})'));
assert.ok(filters.includes('stack=width<340||fontScale>1.3')&&filters.includes('normalizeVenuePriceInput(s)')&&filters.includes('useMemo(()=>Array.from({length:61}'));
assert.ok(card.includes('cardWidth<520||fontScale>1.3')&&card.includes('numberOfLines={fontScale>1.3?undefined:2}')&&!card.includes('lowestPriceAfn'));
assert.ok(slots.includes('stackSlots=width<340||fontScale>1.3')&&slots.includes('venueApi.availabilityLive')&&slots.includes('priceAfn:String(match.priceAfn)')&&!slots.includes('bookingApi.create'));
for(const name of ["NearbyVenuesMap.tsx","NearbyVenuesMap.web.tsx"]){
  const map=read("apps/mobile/src/components/venues/"+name);
  assert.ok(map.includes("safeMapImageUrl(resolveMediaImageUrl(v.imageUrl))")&&map.includes(".slice(0,Math.min(25,Math.max(1,"));
  assert.ok(map.includes('label.textContent=venue.name')&&map.includes('button.textContent=item.v.name'));
  if(name.endsWith(".web.tsx"))assert.ok(map.includes('event.source!==iframe.current?.contentWindow')&&map.includes('sandbox:"allow-scripts"'));
  else assert.ok(map.includes('allowFileAccess={false}')&&map.includes('onShouldStartLoadWithRequest=')&&map.includes('mixedContentMode="never"'));
}
console.log("Venues Part 8: multilingual numeric input, responsive controls, stale-request abort, location recovery, bounded map bridge and live slot safety verified.");

const carousel=page.slice(page.indexOf('testID="venue-results-carousel"'),page.indexOf('      />:null}',page.indexOf('testID="venue-results-carousel"')));
for(const marker of ['horizontal inverted={isRTL} nestedScrollEnabled','getItemLayout={getVenueItemLayout}','decelerationRate="normal"','renderItem={renderVenueCard}','ItemSeparatorComponent={VenueCardSeparator}','keyExtractor={venueKey}','windowSize={9}','updateCellsBatchingPeriod={32}'])assert.ok(carousel.includes(marker),marker);
assert.ok(!carousel.includes("snapToInterval")&&!carousel.includes("pagingEnabled"));
assert.ok(page.includes('offset:index*(resultCardWidth+spacing.sm)')&&page.includes('const renderVenueCard=useCallback')&&page.includes('const followByVenue=useMemo')&&page.includes('knownWidth={resultCardWidth}'));
assert.ok(card.includes('VenueResultCard=memo(')&&card.includes('onLayout={knownWidth===undefined?')&&slots.includes('previewDateFormatter(locale)')&&slots.includes('const clock=formatAppClock('));
assert.ok(read("apps/mobile/src/components/venues/FollowedVenueTile.tsx").includes("FollowedVenueTile=memo("));
console.log("Venue carousel: free momentum, known cell geometry, stable render callbacks, memoized cards, bounded render window and reused date formatters verified.");

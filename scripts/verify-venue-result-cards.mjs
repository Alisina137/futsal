import { readFileSync } from "node:fs";
const read=p=>readFileSync(new URL(`../${p}`,import.meta.url),"utf8");
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const card=read("apps/mobile/src/components/venues/VenueResultCard.tsx");
const listing=read("apps/mobile/app/(app)/(tabs)/venues.tsx");
const following=read("apps/mobile/app/(app)/venues/following.tsx");
const detail=read("apps/mobile/app/(app)/venues/[venueId].tsx");
const screen=read("apps/mobile/src/components/ui/Screen.tsx");
const locales=read("packages/localization/src/index.ts");

assert(card.includes('cardWidth<520')&&card.includes('imageColumnStacked')&&card.includes('imageButtonStacked')&&card.includes('styles.identityRow'),
  "Narrow venue cards stack the photo above the information while wide cards retain a horizontal identity row.");
assert(card.includes('styles.divider')&&card.indexOf('<VenueSlotShortcuts')<card.indexOf('styles.actions'),
  "Live availability must appear after the divider and before the bottom action row.");
assert(card.includes('styles.statusDot')&&card.includes('styles.ratingRow')&&card.includes('rating!.reviewCount'),
  "Booking status and actual review aggregate must be presented without invented ratings.");
assert(card.includes('styles.actions')&&card.includes('flexDirection:isRTL?"row-reverse":"row"'),
  "Details and reserve buttons must be horizontal and RTL-aware.");
assert(card.includes('minHeight:46')&&card.includes('styles.reserveButton')&&card.includes('styles.detailsButton'),
  "Buttons must be touch-friendly and distinguish primary vs secondary actions.");
assert(card.includes('onlineBookingEnabled!==false')&&card.includes('disabled={!canReserve}'),
  "Do not allow booking shortcuts from known paused venues.");
assert(card.includes('focusAvailability:"1"')&&card.includes('venueId:id'),
  "Reserve Online must open the selected venue's availability section, not place an order.");
const detailSections=read("apps/mobile/src/components/venues/VenueDetailSections.tsx");
const venueNavigation=read("apps/mobile/src/lib/venue-detail-navigation.ts");
assert(detail.includes('focusAvailability==="1"')&&
  detail.includes('switchVenueMain(current,"reserve","slots")')&&
  venueNavigation.includes('reserve:"slots"')&&detail.includes("<VenueReserveContent")
  &&detailSections.includes('venueApi.availability(')&&screen.includes("scrollRef"),
  "Reserve Online must open Reserve > Available Slots and load real availability, never silently scroll to Media.");
assert(listing.includes('renderItem={({item:venue})=><View style={{width:resultCardWidth}}><VenueResultCard')
  &&listing.includes('imageUrl={venue.pageCoverImageUrl??venue.pageProfileImageUrl}')
  &&listing.includes('onlineBookingEnabled={venue.onlineBookingEnabled}'),
  "Venue search must use real cover images with profile fallback and booking status.");
assert(following.includes('venues.map(venue=><VenueResultCard')
  &&following.includes('imageUrl={venue.imageUrl}'),
  "Followed-venue directory must reuse the same card without modifying the top carousel.");
const slotPreviews=read("apps/mobile/src/components/venues/VenueSlotShortcuts.tsx");
assert(!card.includes("lowestPriceAfn")&&!card.includes("booking.filter.fromPrice")&&!listing.includes("lowestPriceAfn={"),
  "Explore venue list and map cards must not show a base or From price summary.");
assert(card.includes("<VenueSlotShortcuts")&&slotPreviews.includes("{slot.priceAfn} AFN")&&slotPreviews.includes("priceAfn:String(match.priceAfn)"),
  "Real selected-slot prices and confirmed booking quotes must remain unchanged.");
for(const key of ["booking.venueDetails","booking.reserveOnline","booking.onlineBookingUnavailable"]){
  assert(locales.split(`"${key}"`).length-1===3,`Missing English, Dari or Pashto for ${key}`);
}
console.log("Venue result cards verified: approved photo-first layout, live slots before actions, live-booking shortcut, RTL, source images, localization and reuse.");

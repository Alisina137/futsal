import {readFileSync} from "node:fs";
const read=(p)=>readFileSync(new URL(`../${p}`,import.meta.url),"utf8");
const check=(valid,message)=>{if(!valid)throw new Error(message);};
const page=read("apps/mobile/app/(app)/(tabs)/venues.tsx");
const api=read("apps/mobile/src/lib/api.ts");
const schema=read("packages/contracts/src/index.ts");
const routes=read("apps/api/src/modules/booking/booking.routes.ts");
const service=read("apps/api/src/modules/booking/booking.service.ts");
const repo=read("apps/api/src/modules/booking/booking.repository.ts");
const pure=read("apps/api/src/modules/booking/venue-discovery.ts");
const tests=read("apps/api/test/booking.test.ts");
const l10n=read("packages/localization/src/index.ts");

check(page.includes('testID="venue-followed-strip"'),"Followed venue cards must stay above filters.");
check(page.includes('testID="venue-province-select"')&&page.includes('venueApi.discovery()'),
  "Province options must be a select-style control sourced from live subscribed venues.");
check(page.includes('["",...provinceOptions]')&&page.includes('booking.allProvinces'),
  "Province selector must keep All as an available choice.");
check(page.includes('const DEFAULT_PROVINCE="Kabul"')
  &&page.includes('const [province,setProvince]=useNavigationViewState("/venues","province",DEFAULT_PROVINCE)')
  &&page.includes('const draftSearch=useRef({query,province})')
  &&page.includes('void load(draftSearch.current.query,draftSearch.current.province,fresh)'),
  "Kabul is the fresh default; restored filters must be applied to the first query on return.");
check(page.includes('onPress={()=>selectProvince(option)}')&&page.includes('applySearch(query,nextProvince)'),
  "Selecting a province should immediately filter venue results.");
check(!page.includes('t("booking.cityFilter")'),
  "Manual city input should be replaced with dynamic province selector.");
check(page.indexOf('testID="venue-province-select"')<page.indexOf('testID="venue-name-location-search"'),
  "Province selector should appear before the venue search input.");
check(!page.includes('hint={t("booking.searchVenueHint")}'),
  "Venue search input must not show the redundant instructional detail line.");
check(page.includes('testID="venue-name-location-search"')
  &&page.includes('testID="venue-search-suggestions"')
  &&page.includes('item.kind==="VENUE"?"football-outline":"location-outline"'),
  "Search must offer venue name or place suggestions with correct icons.");
check(page.includes('setTimeout(()=>')&&page.includes("clearTimeout(timer)")
  &&page.includes("if(active){setSuggestions"),
  "Suggestions must debounce typing and reject stale results.");
check(page.includes('onPress={()=>selectSuggestion(item)}')&&page.includes("applySearch(suggestion.query,province)"),
  "Suggestions must be tappable and apply search.");
check(page.includes('onSubmitEditing={()=>{history.remember(query);applySearch();}}'),
  "Keyboard search action must apply the query.");
check(api.includes('request<VenueDiscoveryResponse>')&&schema.includes("venueDiscoveryResponseSchema"),
  "Typed API and contract are required for suggestion/province requests.");
check(routes.includes('router.get("/discovery"')&&routes.indexOf('router.get("/discovery"')<
  routes.indexOf('router.get("/:venueId"'),
  "Discovery route must not collide with /:venueId.");
check(service.includes("async venueDiscovery(")&&repo.includes("listVenueDiscoveryRecords")
  &&repo.includes("ilike(venues.address,match)")&&repo.includes("ilike(venues.city,match)")
  &&repo.includes("ilike(venues.province,match)")&&repo.includes("ilike(venues.name,match)"),
  "Backend must use lightweight metadata and match name, city, province, address.");
check(pure.includes("hasPremiumWriteAccess(")&&pure.includes("items.length>=8")
  &&pure.includes("filter(row=>!filters.province"),
  "Discovery suggestions must be limited, subscribe-scoped and province-filtered.");
check(tests.includes("lists provinces dynamically from active subscribed venues")
  &&tests.includes('q:"Kart-e"')&&tests.includes('province:"Herat"'),
  "Tests must cover real dynamic provinces and venue/location search.");
const rowStart=page.indexOf('testID="venue-primary-search-row"');
const rowEnd=page.indexOf("{optionsError?",rowStart);
const row=page.slice(rowStart,rowEnd);
check(rowStart>=0&&rowEnd>rowStart&&row.includes('testID="venue-province-select"')&&row.includes('testID="venue-name-location-search"'),"Province and search must share the primary row.");
check(row.includes('flexDirection:stackSearch?"column":isRTL?"row-reverse":"row"')&&page.includes("windowWidth<340||fontScale>1.3"),"Primary row must mirror RTL and stack for narrow or enlarged text.");
check(row.includes('name="location-outline"')&&row.includes('name="search-outline"')&&row.includes('accessibilityLabel={t("booking.venueNameLocation")}')&&row.includes('onSubmitEditing={()=>{history.remember(query);applySearch();}}'),"Primary fields require icons, accessible labels and keyboard submission.");
check(!page.includes('<Button label={t("booking.search")}'),"Auto search must not display a duplicate large Search button.");
check(page.includes("provinceWidth:{flex:2,minWidth:0}")&&page.includes("searchWidth:{flex:3,minWidth:0}"),"Search field should receive more space than the province.");
for(const key of [
  "booking.venueSearchHeading","booking.compactSearchPlaceholder",
  "booking.venueNameLocation","booking.searchVenueHint","booking.searchVenuePlaceholder",
  "booking.provinceFilter","booking.allProvinces","booking.chooseProvince",
  "booking.provinceOptionsError","booking.suggestionVenue","booking.suggestionLocation",
]){
  check(l10n.split(`"${key}"`).length-1===3,
    `Missing English, Dari or Pashto translation for ${key}`);
}
console.log("Venues discovery verified: Kabul default, retained All option, subscribed province picker, name/location search, debounced suggestions, scoped metadata, RTL, and search filters.");

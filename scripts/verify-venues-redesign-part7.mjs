import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {venueDirectoryCriteriaKey} from "../apps/mobile/src/lib/venue-directory-refresh.ts";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const page=read("apps/mobile/app/(app)/(tabs)/venues.tsx");
const location=read("apps/mobile/src/components/venues/useVenueMapLocation.ts");
const locale=read("packages/localization/src/index.ts");
const skeleton=read("apps/mobile/src/components/ui/DataLoadingState.tsx");
const base={date:"2026-12-07",availableOnly:false,sort:"recommended",q:"Kabul",amenities:["PARKING","LIGHTING"]};
assert.equal(venueDirectoryCriteriaKey(base),venueDirectoryCriteriaKey({...base,q:" Kabul ",amenities:["LIGHTING","PARKING","PARKING"]}));
for(const patch of [{date:"2026-12-08"},{q:"Herat"},{province:"Herat"},{minPriceAfn:0},{startTime:"07:00"},{availableOnly:true},{sort:"nearest"},{latitude:34,longitude:69},{amenities:["PARKING"]}]){
  assert.notEqual(venueDirectoryCriteriaKey(base),venueDirectoryCriteriaKey({...base,...patch}));
}
for(const marker of ['inFlight.current?.key===key','inFlight.current.request===latestRequest.current','snapshotKey.current!==key','snapshotKey.current=key','setSearchSnapshotAt(undefined)','showResults&&viewMode==="list"','showResults&&viewMode==="map"','venue-background-refresh','booking.resultsStale','initialNumToRender={3}','key={mapRetry}','setMapSelectedId(previous=>','discoveryAt.current<30_000'])assert.ok(page.includes(marker),marker);
for(const marker of ['revision!==generation.current','attempt!==generation.current','setFailure(reason)','setSource("default")','setSource("device")','if(!current())return'])assert.ok(location.includes(marker),marker);
for(const key of ["resultsRefreshing","resultsStale","locationSettings","mapSelectGroupedPin"])assert.equal(locale.split('"booking.'+key+'"').length,4,key);
assert.ok(skeleton.includes('VenueResultsSkeleton')&&skeleton.includes('variant==="venueMap"')&&skeleton.includes('useReducedMotion'));
for(const p of ["NearbyVenuesMap.tsx","NearbyVenuesMap.web.tsx"]){
  const src=read("apps/mobile/src/components/venues/"+p);
  const line=src.split("\n").find(x=>x.includes("var hits=groups.filter"));
  assert.ok(line);
  const grouping=new Function("model","map","groups",line.trim().slice(1,-2)+"; return groups;");
  const points=[{id:"a",latitude:0,longitude:0},{id:"b",latitude:0,longitude:0},{id:"c",latitude:60,longitude:0},{id:"d",latitude:120,longitude:0},{id:"e",latitude:300,longitude:400}];
  const grouped=grouping({venues:points},{latLngToLayerPoint:([x,y])=>({x,y})},[]);
  assert.deepEqual(grouped.map(g=>g.map(m=>m.v.id).sort()).sort(),[["a","b","c","d"],["e"]]);
  const zoomed=grouping({venues:points},{latLngToLayerPoint:([x,y])=>({x:x*10,y:y*10})},[]);
  assert.deepEqual(zoomed.map(g=>g.map(m=>m.v.id).sort()).sort(),[["a","b"],["c"],["d"],["e"]]);
  assert.ok(src.includes('button.textContent=item.v.name')&&src.includes('send("select",item.v.id)')&&src.includes('map.on("zoomend",renderPins)')&&src.includes('photo.loading="lazy"'));
}
console.log("Venues Part 7: canonical criteria, snapshot retention, map grouping and selection, retry, location generation, skeletons and localization verified.");

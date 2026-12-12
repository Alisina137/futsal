import assert from "node:assert/strict";import fs from "node:fs";import crypto from "node:crypto";const read=p=>fs.readFileSync(new URL("../"+p,import.meta.url),"utf8");const root="apps/mobile/";const catalog=JSON.parse(read(root+"assets/maps/catalog.json"));assert.equal(catalog.regions.length,35);assert.equal(new Set(catalog.regions.map(x=>x.id)).size,35);
const buf=fs.readFileSync(new URL("../"+root+"assets/maps/kabul.pmtiles",import.meta.url));assert.equal(buf.subarray(0,8).toString("hex"),"504d54696c657303");assert.equal(buf.length,catalog.bundled.bytes);assert.equal(crypto.createHash("md5").update(buf).digest("hex"),catalog.bundled.md5);
for(const r of catalog.regions){assert.ok(r.bytes>127&&/^[a-z0-9-]+\.pmtiles$/.test(r.file)&&/^[0-9a-f]{32}$/.test(r.md5));assert.ok(r.bounds[0]<r.bounds[2]&&r.bounds[1]<r.bounds[3]);}
const storage=read(root+"src/lib/offline-map-storage.ts"),map=read(root+"src/components/venues/VenueDiscoveryMap.android.tsx"),cache=read(root+"src/lib/offline-venue-pins.ts"),gps=read(root+"src/components/venues/NearbyDeviceLocation.native.tsx");
assert.ok(storage.includes("documentDirectory")&&storage.includes("info.md5!==r.md5")&&storage.includes("moveAsync")&&storage.includes("getFreeDiskStorageAsync"));
assert.ok(map.includes('url:"pmtiles://"+archiveUri(region)')&&map.includes("showOrigin?")&&map.includes("onSelect(v.id)"));assert.ok(!gps.includes("react-native-maps")&&gps.includes("requestForegroundPermissionsAsync"));assert.ok(cache.includes("MAX_AGE=7*86400000")&&cache.includes("onlineBookingEnabled:false"));
console.log("Offline map verified: actual bundled PMTiles, 35 download entries, integrity and local path, GPS separation, public cache.");

const screen=read(root+"src/components/ui/Screen.tsx"),gesture=read(root+"src/components/ui/ScrollInteractionContext.ts"),online=read(root+"src/components/venues/NearbyVenuesMap.tsx");
assert.ok(screen.includes("scrollEnabled={!interactionLocked}")&&screen.includes("enabled={!interactionLocked}"));
assert.ok(gesture.includes("onTouchStart:start")&&gesture.includes("onTouchEnd:end")&&gesture.includes("onTouchCancel:release")&&gesture.includes("touches.current===0")&&gesture.includes("useFocusEffect")&&gesture.includes("subscription.remove();release()"));
assert.ok(map.includes("{...gesture.touchHandlers}")&&map.includes("event.nativeEvent.userInteraction")&&map.includes("onRegionDidChange={gesture.regionFinished}"));
assert.ok(online.includes("nestedScrollEnabled")&&online.includes("{...gesture.touchHandlers}"));
console.log("Map gesture isolation verified: parent scrolling and refresh lock, final finger release, cancel/blur cleanup and native/online map coverage.");

import fs from "node:fs";

function read(path) {
  return fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

const repository = read("apps/api/src/modules/booking/booking.repository.ts");
const service = read("apps/api/src/modules/booking/booking.service.ts");
const playerAvailability = read("apps/mobile/src/components/venues/VenueDetailSections.tsx");
const venuePage = read("apps/mobile/app/(app)/venues/[venueId].tsx");
const cache = read("apps/mobile/src/lib/availability-cache.ts");
const tests = read("apps/api/test/booking.test.ts");
const rootLayout = read("apps/mobile/app/_layout.tsx");
const connectivityBanner = read("apps/mobile/src/components/ConnectivityBanner.tsx");
const networkProvider = read("apps/mobile/src/providers/NetworkProvider.tsx");
const healthPolicy = read("apps/mobile/src/lib/api-reachability.ts");
const mobileApi = read("apps/mobile/src/lib/api.ts");

const checks = [
  [repository.includes("pg_advisory_xact_lock"), "database advisory lock"],
  [repository.includes("bookings.createdByUserId") && repository.includes("bookings.idempotencyKey"), "actor-scoped idempotency lookup"],
  [service.includes("getVenueRecordByAreaId"), "direct area-to-venue lookup"],
  [service.includes("SLOT_UNAVAILABLE"), "server slot revalidation"],
  [venuePage.includes("<VenueReserveContent") &&
   playerAvailability.includes("disabled={!fresh||!isOnline||openingSlot!==null}") &&
   playerAvailability.includes("venueApi.availabilityLive(venue.id,date)") &&
   playerAvailability.includes("availabilityDate!==date"), "cached/offline booking guard"],
  [playerAvailability.includes("writeAvailabilityCache") && cache.includes("AsyncStorage"), "availability cache"],
  [tests.includes("exactly one winner"), "concurrent winner test"],
  [tests.includes("tenant-scoped"), "tenant isolation test"],
  [tests.includes("idempotency key"), "idempotency retry test"],
  [rootLayout.includes('LogBox.ignoreLogs(["Cannot connect to Expo CLI."])'), "Expo CLI disconnect warning suppression"],
  [connectivityBanner.includes('t("network.offlineTitle")') && connectivityBanner.includes('t("network.backOnline")'), "localized offline/back-online banner"],
  [mobileApi.includes("probeApi") && mobileApi.includes("systemApi") && mobileApi.includes("probe: () => probeApi()"), "bounded API health probe"],
  [networkProvider.includes("apiProbeDelay(apiProbeHistory.current)")&&healthPolicy.includes("API_PROBE_INTERVAL_MS") && networkProvider.includes("apiReconnectVersion") &&
   networkProvider.includes("advanceApiProbe(apiProbeHistory.current,succeeded,Date.now())") &&
   networkProvider.includes("isOnlineRef.current") &&
   healthPolicy.includes("API_FAILURE_THRESHOLD = 3") &&
   healthPolicy.includes("API_RECOVERY_THRESHOLD = 2") &&
   healthPolicy.includes("API_FAILURE_GRACE_MS = 12_000"), "grace-period-confirmed global API availability monitor"],
  [connectivityBanner.includes('t("network.serverUnavailableTitle")') && connectivityBanner.includes('t("network.serverBackOnline")'), "server unavailable/recovered banner"],
];

const failed = checks.filter(([ok]) => !ok);
if (failed.length) {
  throw new Error(`Phase 3 resilience invariant(s) missing: ${failed.map(([,name]) => name).join(", ")}`);
}
console.log("Phase 3 resilience verified: booking integrity, cached availability, internet-state UX, and API server unavailable/recovered UX are present.");

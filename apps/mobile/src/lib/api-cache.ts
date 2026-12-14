import AsyncStorage from "@react-native-async-storage/async-storage";
import type {PlayerDashboardOverview,RefereeOverview} from "./api";
import {CACHE_LIMITS,cacheAge,canonicalReadPath,estimateCacheBytes,rememberBounded,touchCacheEntry,type ReadCacheEntry} from "./api-cache-core";

type CachePolicy = {
  ttlMs: number;
  persist: boolean;
};

type CacheEntry<T> = ReadCacheEntry<T>;

const STORAGE_PREFIX = "futsal.api-read-cache.v2";
const LEGACY_PREFIX="futsal.api-read-cache.v1";
const MAX_PERSISTENT_ENTRIES=CACHE_LIMITS.persistentEntries,MAX_STALE_MS=CACHE_LIMITS.maxStaleMs;
let activeAccessToken:string|null=null;
let storageQueue=Promise.resolve();
function storageTask<T>(action:()=>Promise<T>):Promise<T>{const pending=storageQueue.then(action);storageQueue=pending.then(()=>undefined,()=>undefined);return pending;}
function remember(key:string,entry:CacheEntry<unknown>){return rememberBounded(memoryCache,key,entry);}
const memoryCache = new Map<string, CacheEntry<unknown>>();
const inFlightReads = new Map<string, Promise<unknown>>();
const inFlightRequestIds = new Map<string, number>();
let nextInFlightRequestId = 0;
let activeUserId: string | null = null;
let cacheEpoch = 0;
// Invalidation detaches every old flight immediately. Its callers still reject
// on the epoch guard, but a new read must never join a superseded promise.
function advanceCacheEpoch(){cacheEpoch++;inFlightReads.clear();inFlightRequestIds.clear();}
type PublicInvalidationListener=(prefixes:readonly string[])=>void;
const publicInvalidationListeners=new Set<PublicInvalidationListener>();
export function subscribePublicCacheInvalidation(listener:PublicInvalidationListener){
 publicInvalidationListeners.add(listener);return ()=>{publicInvalidationListeners.delete(listener);};
}
function publishPublicInvalidation(prefixes:readonly string[]){
 if(!prefixes.length)return;
 for(const listener of [...publicInvalidationListeners]){try{listener(prefixes);}catch{/* UI observers cannot break a successful mutation. */}}
}
export function publicCachePathMatches(path:string,prefixes:readonly string[]){
 const name=pathOnly(path);return prefixes.some(prefix=>name===prefix||name.startsWith(prefix+"/"));
}

let scopeInitialized=false;
export function setApiCacheUserScope(userId: string | null,accessToken:string|null=null) {
  if(scopeInitialized&&activeUserId===userId&&activeAccessToken===accessToken)return;
  scopeInitialized=true;
  if(activeUserId!==userId||activeAccessToken!==accessToken){cacheEpoch++;memoryCache.clear();inFlightReads.clear();inFlightRequestIds.clear();}
  activeUserId = userId;activeAccessToken=accessToken;
  // v1 persisted authenticated feed records; remove all legacy cache on upgrade.
  void storageTask(async()=>{const keys=(await AsyncStorage.getAllKeys()).filter(k=>k.startsWith(LEGACY_PREFIX+"|")||k.startsWith(STORAGE_PREFIX+"|user:"));if(keys.length)await AsyncStorage.multiRemove(keys);}).catch(()=>undefined);
}

function scopeFor(accessToken?: string) {
  if (!accessToken) return "public";
  return activeUserId&&accessToken===activeAccessToken ? `user:${activeUserId}` : null;
}

function pathOnly(path: string) {
  return path.split("?")[0] ?? path;
}

function cachePolicy(path: string, accessToken?: string): CachePolicy | null {
  const pathname = pathOnly(path);

  // Security- and identity-sensitive reads must always come from the server.
  if (
    pathname === "/health"
    || pathname === "/ready"
    || pathname.startsWith("/api/v1/auth/")
    || pathname === "/api/v1/users/me"
    || pathname.startsWith("/api/v1/admin/")
  ) return null;

  // Availability is intentionally excluded: booking inventory must remain live.
  // Its existing dedicated cache is read-only fallback/orientation data.
  if (pathname.includes("/availability")) return null;
  // User booking ownership/cancellation must never rely on stale cached data.
  if (pathname === "/api/v1/bookings/me") return null;
  if (pathname === "/api/v1/teams/discover") return null;
  // Approval requests and live owner calendar are changed by other accounts.
  // An in-memory 20s cache here hid newly requested slots from the owner.
  if(pathname==="/api/v1/owner/bookings/pending"
    ||pathname==="/api/v1/owner/timetable-calendar"
    ||pathname==="/api/v1/owner/schedule"
    ||pathname==="/api/v1/owner/onboarding"
    ||pathname==="/api/v1/owner/analytics"
    ||pathname==="/api/v1/owner/competitions"
    ||pathname==="/api/v1/owner/bookings")return null;

  // Public/read-mostly data can survive app restarts.
  if (pathname === "/api/v1/venues") return { ttlMs: 5 * 60_000, persist: true };
  if (/^\/api\/v1\/venues\/[^/]+$/.test(pathname)) return { ttlMs: 2 * 60_000, persist: true };
  if (pathname === "/api/v1/competitions/mine" || pathname.startsWith("/api/v1/competitions/discover") || pathname.endsWith("/participation")) return null;
  // Detail, media and match player visibility can be revoked by another account.
  if (pathname.startsWith("/api/v1/competitions/")) return null;
  if (pathname === "/api/v1/competitions") {
    return { ttlMs: 60_000, persist: true };
  }
  // Public visibility and membership can be revoked by another account.
  if (/^\/api\/v1\/players\/[^/]+$/.test(pathname)) return null;
  if (pathname === "/api/v1/teams/mine") return null;
  if (pathname === "/api/v1/teams/mine" || pathname.includes("/invitations")) return null;
  if (/^\/api\/v1\/teams\/[^/]+$/.test(pathname)) return null;
  // Legacy directory includes viewer membership and join-request status.
  if (pathname === "/api/v1/teams") return null;
  if (pathname === "/api/v1/feed/following")return null;
  if (pathname === "/api/v1/feed") {
    return { ttlMs: 45_000, persist: true };
  }

  // Personalized social content is public-style content plus viewer interaction
  // state. It is safe to persist only inside the authenticated user's scope.
  if (pathname === "/api/v1/social/feed" && accessToken) {
    return null; // Follower visibility may change on another device.
  }

  // Owner operations require live authorization and state; no stale fallback.
  if (pathname.startsWith("/api/v1/owner/")) return null;
  if (pathname.startsWith("/api/v1/notifications")) return null;
  return null;
}

function storageKey(scope: string, path: string) {
  return `${STORAGE_PREFIX}|${scope}|${canonicalReadPath(path)}`;
}

export type ApiReadSnapshot<T>={value:T;cachedAt:number;fresh:boolean};
/** Synchronous, scoped snapshots for upcoming dashboard/detail migrations. Never exposes live-only reads. */
export function getApiReadSnapshot<T>(path:string,accessToken?:string):ApiReadSnapshot<T>|null{
 const policy=cachePolicy(path,accessToken),scope=scopeFor(accessToken);if(!policy||!scope)return null;
 const entry=memoryCache.get(storageKey(scope,path)) as CacheEntry<T>|undefined;if(!entry)return null;
 const age=cacheAge(entry,Date.now());const fresh=age<=policy.ttlMs;
 if(!fresh&&(!!accessToken||age>MAX_STALE_MS))return null;
 return {value:entry.value,cachedAt:entry.cachedAt,fresh};
}
/** Expose classification without permitting arbitrary endpoints to opt into cache. */
// Memory-only UI preview for already published competition list DTOs. Every
// directory revalidation remains live. No private discovery or detail snapshot.
export function publicCompetitionPreview<T>(key:string):T|null{
 const entry=touchCacheEntry(memoryCache,storageKey("public","/api/v1/competitions/preview?"+key)) as CacheEntry<T>|undefined;
 return entry&&cacheAge(entry,Date.now())<=30_000?entry.value:null;
}
export function publicCompetitionPreviewEpoch(){return cacheEpoch;}
export function savePublicCompetitionPreview<T>(key:string,value:T,epoch:number){
 if(epoch===cacheEpoch)remember(storageKey("public","/api/v1/competitions/preview?"+key),{value,cachedAt:Date.now()});
}
export function dropPublicCompetitionPreview(key:string){memoryCache.delete(storageKey("public","/api/v1/competitions/preview?"+key));}
export function apiReadPolicy(path:string,accessToken?:string){const policy=cachePolicy(path,accessToken);return policy?{ttlMs:policy.ttlMs,persist:policy.persist&&!accessToken}:null;}

function isNetworkFailure(error: unknown) {
  const code = typeof error === "object" && error !== null && "code" in error
    ? String((error as { code?: unknown }).code ?? "")
    : "";
  return code === "NETWORK_ERROR" || code === "TIMEOUT";
}

async function readPersistent<T>(key: string): Promise<CacheEntry<T> | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CacheEntry<T>>;
    if (typeof parsed.cachedAt !== "number" || !("value" in parsed) || estimateCacheBytes(parsed.value)>CACHE_LIMITS.entryBytes) return null;
    return { value: parsed.value as T, cachedAt: parsed.cachedAt };
  } catch {
    await AsyncStorage.removeItem(key).catch(() => undefined);
    return null;
  }
}

async function writePersistent<T>(key: string, entry: CacheEntry<T>) {
  if(estimateCacheBytes(entry.value)>CACHE_LIMITS.entryBytes)return;
  await AsyncStorage.setItem(key, JSON.stringify(entry)).catch(() => undefined);
  const keys=(await AsyncStorage.getAllKeys().catch(()=>[] as string[])).filter(k=>k.startsWith(STORAGE_PREFIX+"|public|"));
  if(keys.length>MAX_PERSISTENT_ENTRIES)await AsyncStorage.multiRemove(keys.filter(k=>k!==key).slice(0,keys.length-MAX_PERSISTENT_ENTRIES)).catch(()=>undefined);
}

async function removeKeysMatching(predicate: (key: string) => boolean) {
  for (const key of [...memoryCache.keys()]) {
    if (predicate(key)) memoryCache.delete(key);
  }
  for (const key of [...inFlightReads.keys()]) {
    if (predicate(key)) {
      inFlightReads.delete(key);
      inFlightRequestIds.delete(key);
    }
  }
  await storageTask(async()=>{const keys = (await AsyncStorage.getAllKeys().catch(() => [] as string[])).filter((key) =>
    key.startsWith(`${STORAGE_PREFIX}|`) && predicate(key)
  );
  if (keys.length) await AsyncStorage.multiRemove(keys).catch(() => undefined);});
}

async function clearScope(scope: string) {
  advanceCacheEpoch();
  const prefix = `${STORAGE_PREFIX}|${scope}|`;
  await removeKeysMatching((key) => key.startsWith(prefix));
}

async function clearPublicPrefixes(prefixes: string[]) {
  if (!prefixes.length) return;
  advanceCacheEpoch();
  const base = `${STORAGE_PREFIX}|public|`;
  await removeKeysMatching((key) =>
    key.startsWith(base) && publicCachePathMatches(key.slice(base.length),prefixes)
  );
}

export function publicPrefixesAffectedBy(path: string):string[] {
  const pathname = pathOnly(path);
  const prefixes = new Set<string>();
  const under=(prefix:string)=>pathname===prefix||pathname.startsWith(prefix+"/");
  const venues=()=>prefixes.add("/api/v1/venues");
  const feed=()=>prefixes.add("/api/v1/feed");
  const competitions=()=>prefixes.add("/api/v1/competitions");
  // Unknown administrative/identity changes can affect public visibility.
  if(under("/api/v1/admin")||under("/api/v1/trust")||under("/api/v1/users/me")){
    venues();feed();competitions();
  }
  if(under("/api/v1/teams")){prefixes.add("/api/v1/teams");competitions();}
  if(pathname.includes("/competitions"))competitions();
  if(under("/api/v1/notifications"))prefixes.add("/api/v1/notifications");
  if(under("/api/v1/owner")||under("/api/v1/staff")||under("/api/v1/bookings"))venues();
  if(under("/api/v1/owner")||under("/api/v1/staff")||under("/api/v1/promotions")||under("/api/v1/posts"))feed();
  if(under("/api/v1/social")){feed();venues();competitions();}
  if(under("/api/v1/venues")){venues();feed();}
  return [...prefixes];
}

/** Public live-only discovery: share overlapping reads, never retain results or bypass a fresh visibility check. */
export async function coalescedPublicLiveRead<T>(path:string,loader:()=>Promise<T>):Promise<T>{
 return coalescedScopedLiveRead(path,undefined,loader);
}

/** Share only simultaneous identical live reads, with exact active-account scope.
 * No data is retained, persisted or returned before the server authorizes it.
 * Abortable requests stay independent so one screen cannot cancel another.
 */
export async function coalescedScopedLiveRead<T>(path:string,token:string|undefined,loader:()=>Promise<T>):Promise<T>{
 const scope=scopeFor(token);if(!scope)throw Object.assign(Error("Request superseded"),{code:"REQUEST_CANCELLED"});
 const epoch=cacheEpoch,key="scoped-live:"+epoch+":"+scope+":"+canonicalReadPath(path);
 const existing=inFlightReads.get(key) as Promise<T>|undefined;
 if(existing)return existing;
 const pending=Promise.resolve().then(loader).then(value=>{
  if(epoch!==cacheEpoch||scopeFor(token)!==scope)throw Object.assign(Error("Request superseded"),{code:"REQUEST_CANCELLED"});
  return value;
 }).finally(()=>{if(inFlightReads.get(key)===pending)inFlightReads.delete(key);});
 inFlightReads.set(key,pending);return pending;
}

export async function cachedApiRead<T>(
  path: string,
  accessToken: string | undefined,
  loader: () => Promise<T>,
  options: {force?:boolean} = {},
): Promise<T> {
  const policy = cachePolicy(path, accessToken);
  const scope = scopeFor(accessToken);
  if (!policy) return loader();
  if(!scope)throw Object.assign(Error("Request superseded"),{code:"REQUEST_CANCELLED"});

  const requestEpoch=cacheEpoch;
  const current=()=>cacheEpoch===requestEpoch&&scopeFor(accessToken)===scope;
  const persist=policy.persist&&!accessToken;
  const key = storageKey(scope, path);
  let cached = touchCacheEntry(memoryCache,key) as CacheEntry<T> | undefined;

  if (!cached && persist && !options.force) {
    const persisted = await storageTask(()=>readPersistent<T>(key));
    if(!current())throw Object.assign(Error("Request superseded"),{code:"REQUEST_CANCELLED"});
    if (persisted&&Date.now()-persisted.cachedAt<=MAX_STALE_MS&&persisted.cachedAt<=Date.now()) {
      cached = persisted;
      remember(key,persisted);
    }
  }
  if(!current())throw Object.assign(Error("Request superseded"),{code:"REQUEST_CANCELLED"});

  if (!options.force && cached && cacheAge(cached,Date.now())<=policy.ttlMs) {
    return cached.value;
  }

  const existing = inFlightReads.get(key) as Promise<T> | undefined;
  if (existing) return existing;

  const requestId = ++nextInFlightRequestId;
  const request = (async () => {
    try {
      const next = await Promise.resolve().then(loader);
      if(!current())throw Object.assign(Error("Request superseded"),{code:"REQUEST_CANCELLED"});
      const value=cached?dashboardSameData(cached.value,next):next;
      const entry: CacheEntry<T> = { value, cachedAt: Date.now() };
      const retained=remember(key,entry);
      if(persist&&retained)void storageTask(async()=>{if(current())await writePersistent(key,entry);}).catch(()=>undefined);
      if(!current())throw Object.assign(Error("Request superseded"),{code:"REQUEST_CANCELLED"});
      return value;
    } catch (error) {
      // Stale cache is a network-only fallback. Authorization, suspension,
      // validation, and server business-rule errors are never hidden.
      if (current()&&!accessToken&&cached&&cached.cachedAt<=Date.now()&&Date.now()-cached.cachedAt<=MAX_STALE_MS&&isNetworkFailure(error)) return cached.value;
      // Denial, deletion and other non-network failures revoke the cached view.
      if(current()&&!isNetworkFailure(error)){
        memoryCache.delete(key);
        if(persist)void storageTask(()=>AsyncStorage.removeItem(key)).catch(()=>undefined);
      }
      throw error;
    } finally {
      if (inFlightRequestIds.get(key) === requestId) {
        inFlightRequestIds.delete(key);
        inFlightReads.delete(key);
      }
    }
  })();

  inFlightRequestIds.set(key, requestId);
  inFlightReads.set(key, request);
  return request;
}


// Dashboard snapshots share the bounded cache, auth scope and mutation epoch.
// Protected records are retained only for structural reuse AFTER a fresh live read.
// Only explicitly self-owned read models can be restored before network validation.
const SELF_DASHBOARD_KEYS=new Set(["player-career"]);
const DASHBOARD_TTL_MS=30_000;
function dashboardKey(token:string,key:string){const scope=scopeFor(token);return scope?storageKey(scope,"dashboard:"+key):null;}
export function getDashboardSnapshot<T>(token:string|undefined,key:string):T|null{
 if(!token||!SELF_DASHBOARD_KEYS.has(key))return null;
 const id=dashboardKey(token,key);if(!id)return null;
 const entry=touchCacheEntry(memoryCache,id) as CacheEntry<T>|undefined;
 return entry&&cacheAge(entry,Date.now())<=DASHBOARD_TTL_MS?entry.value:null;
}
/** Restore a private read-only view only immediately after a current live access check. */
export function dashboardSnapshotAfterAccess<T,P>(token:string,key:string,proofKey:string,proof:P,authorized:(value:P)=>boolean):T|null{
 const id=dashboardKey(token,key),proofId=dashboardKey(token,proofKey);
 if(!id||!proofId)return null;
 const gate=memoryCache.get(proofId) as CacheEntry<P>|undefined;
 if(!gate||gate.value!==proof||cacheAge(gate,Date.now())>5000||!authorized(gate.value))return null;
 const entry=touchCacheEntry(memoryCache,id) as CacheEntry<T>|undefined;
 return entry&&cacheAge(entry,Date.now())<=DASHBOARD_TTL_MS?entry.value:null;
}
function retainedOwn<T>(token:string|undefined,key:string):T|null{
 if(!token)return null;const id=dashboardKey(token,key);if(!id)return null;
 const e=memoryCache.get(id) as CacheEntry<T>|undefined;
 return e&&cacheAge(e,Date.now())<=DASHBOARD_TTL_MS?e.value:null;
}
// Own summary only: no team membership, assignments, private messages or booking data.
export function getPlayerOverviewPreview(token:string|undefined):PlayerDashboardOverview|null{
 const v=retainedOwn<PlayerDashboardOverview>(token,"player-overview");if(!v)return null;
 return {...v,profile:{...v.profile,teams:[]},teams:[],selectedTeamId:null,selectedShirtNumber:null,whatsappGroups:{},requests:[],invitations:[],nextMatch:null,activities:[],recentMatches:[],preferences:{...v.preferences,defaultTeamId:null}};
}
export function getRefereeOwnPreview(token:string|undefined):{id:string;name:string;completed:number}|null{
 const v=retainedOwn<RefereeOverview>(token,"referee-overview");return v?{id:v.person.id,name:v.person.name,completed:v.stats.completed}:null;
}
export function hasRetainedDashboard(token:string,key:string):boolean{return retainedOwn(token,key)!==null;}
export function dashboardSameData<T>(previous:T,next:T):T{
 if(previous===next)return previous;
 try{return JSON.stringify(previous)===JSON.stringify(next)?previous:next;}catch{return next;}
}
/** Always performs live authorization for protected workspaces; only simultaneous identical reads coalesce. */
export async function dashboardLiveRead<T>(token:string,key:string,loader:()=>Promise<T>,retain=true):Promise<T>{
 const id=dashboardKey(token,key);if(!id)throw Object.assign(Error("Request superseded"),{code:"REQUEST_CANCELLED"});
 const epoch=cacheEpoch,current=()=>cacheEpoch===epoch&&dashboardKey(token,key)===id;
 const existing=inFlightReads.get(id) as Promise<T>|undefined;if(existing)return existing;
 const requestId=++nextInFlightRequestId;
 const flight=(async()=>{
  try{
   const next=await Promise.resolve().then(loader);
   if(!current())throw Object.assign(Error("Request superseded"),{code:"REQUEST_CANCELLED"});
   const old=memoryCache.get(id) as CacheEntry<T>|undefined;
   const value=old?dashboardSameData(old.value,next):next;
   if(retain)remember(id,{value,cachedAt:Date.now()});else memoryCache.delete(id);return value;
  }catch(error){if(current())memoryCache.delete(id);throw error;}
  finally{if(inFlightRequestIds.get(id)===requestId){inFlightRequestIds.delete(id);inFlightReads.delete(id);}}
 })();
 inFlightRequestIds.set(id,requestId);inFlightReads.set(id,flight);return flight;
}

export async function invalidateApiCacheAfterMutation(path: string, accessToken?: string) {
  const scope = scopeFor(accessToken);

  // Any successful authenticated write can affect the current user's views.
  // Clearing that user's cached reads is deliberately broad and correctness-first.
  const publicPrefixes = publicPrefixesAffectedBy(path);
  // Both invalidations start synchronously before any asynchronous disk work.
  const publicCleanup=clearPublicPrefixes(publicPrefixes);
  if (scope && scope !== "public") await clearScope(scope);
  await publicCleanup;
  publishPublicInvalidation(publicPrefixes);
}

export async function clearActiveUserApiCache() {
  const userId = activeUserId;
  activeUserId = null;activeAccessToken=null;cacheEpoch++;memoryCache.clear();inFlightReads.clear();inFlightRequestIds.clear();
  if (userId) await clearScope(`user:${userId}`);
}

export async function clearAllApiReadCache() {
  activeUserId = null;activeAccessToken=null;
  cacheEpoch += 1;
  inFlightReads.clear();
  inFlightRequestIds.clear();
  await removeKeysMatching((key) => key.startsWith(`${STORAGE_PREFIX}|`));
}

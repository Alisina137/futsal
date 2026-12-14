import {useNavigationViewState} from "../../../src/hooks/useNavigationViewState";
import {usePublicCacheRevalidation} from "../../../src/hooks/usePublicCacheRevalidation";
import {dashboardSameData} from "../../../src/lib/api-cache";
import {useBackOverlay} from "../../../src/hooks/useSmartBackGuard";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {venueViewPreferenceKey,resolveVenueViewPreference,type VenueViewMode} from "../../../src/lib/venue-view-preference";
import {useVenueRecentSearches} from "../../../src/lib/use-venue-recent-searches";
import {groupCText} from "../../../src/lib/group-c-text";
import {venueDirectoryCriteriaKey} from "../../../src/lib/venue-directory-refresh";
import {validVenueFilterRange} from "../../../src/lib/venue-filter-actions";
import {readSavedVenueFilters,savedVenueFiltersKey} from "../../../src/lib/discovery-preferences";
import Ionicons from "@expo/vector-icons/Ionicons";
import { spacing, colors, radius, layout } from "@leaguekick/design-tokens";
import type { FollowedVenueDto, PublicVenueDto, NearbyVenueDto, VenueSearchSuggestion, VenueDirectoryResult, VenueDirectoryFilters } from "@leaguekick/contracts";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions, type ListRenderItemInfo } from "react-native";
import { marketingApi, venueApi } from "../../../src/lib/api";
import { FollowedVenueTile } from "../../../src/components/venues/FollowedVenueTile";
import { NearbyVenuesMap } from "../../../src/components/venues/VenueDiscoveryMap";
import {CachedVenueMap} from "../../../src/components/venues/CachedVenueMap";
import {rememberPublicVenuePins} from "../../../src/lib/offline-venue-pins";
import {KABUL_CENTER} from "../../../src/lib/offline-map-model";
import { NearbyDeviceLocation } from "../../../src/components/venues/NearbyDeviceLocation";
import { useVenueMapLocation, type VenueMapPoint } from "../../../src/components/venues/useVenueMapLocation";
import { VenueResultCard } from "../../../src/components/venues/VenueResultCard";
import { VenueAdvancedFilters,newVenueFilters,venueToday,
  type VenueFilterDraft } from "../../../src/components/venues/VenueAdvancedFilters";
import { AppText } from "../../../src/components/ui/AppText";
import { Card } from "../../../src/components/ui/Card";
import { DataLoadingState } from "../../../src/components/ui/DataLoadingState";
import { Screen } from "../../../src/components/ui/Screen";
import { Button } from "../../../src/components/ui/Button";
import { pagePadding } from "../../../src/lib/responsive-layout";
import { useAuth } from "../../../src/providers/AuthProvider";
import { useLocale } from "../../../src/providers/LocaleProvider";

const MAX_VISIBLE_FOLLOWS=10;
const DEFAULT_PROVINCE="Kabul";
const venueKey=(venue:PublicVenueDto)=>venue.id;
function VenueCardSeparator(){return <View style={{width:spacing.sm}}/>;}

export default function VenuesScreen(){
  const {session}=useAuth();
  return <VenueDirectory key={session?.user.id??"anonymous"}/>;
}
function VenueDirectory(){
  const {t,isRTL,language}=useLocale();
  const copy=groupCText[language];
  const {quick,searchNonce}=useLocalSearchParams<{quick?:string;searchNonce?:string}>();
  const handledQuick=useRef<string|null>(null);
  const [savedNotice,setSavedNotice]=useState<string|null>(null);
  const [savedBusy,setSavedBusy]=useState(false);
  const savedLock=useRef(false);
  const {session}=useAuth();
  const token=session?.accessToken;
  const {width:windowWidth,fontScale}=useWindowDimensions();
  const stackSearch=windowWidth<340||fontScale>1.3;
  const [searchFocused,setSearchFocused]=useState(false);
  const resultsContentWidth=Math.min(windowWidth,layout.contentMaxWidth)-2*pagePadding(windowWidth);
  // Leave a visible edge of the next card so horizontal scrolling is discoverable.
  const resultCardWidth=Math.min(420,Math.max(0,resultsContentWidth-(resultsContentWidth>320?28:16)));
  const [viewMode,setViewMode]=useState<VenueViewMode>("list");
  const viewRevision=useRef(0);
  const viewStorageQueue=useRef<Promise<unknown>>(Promise.resolve());
  const viewKey=venueViewPreferenceKey(session?.user.id);
  useEffect(()=>{
    let active=true;
    const revision=viewRevision.current;
    void AsyncStorage.getItem(viewKey).then(raw=>{
      const restored=resolveVenueViewPreference(raw,revision,viewRevision.current);
      if(active&&restored!==null&&revision===0)setViewMode(restored);
    }).catch(()=>{});
    return ()=>{active=false;};
  },[viewKey]);
  const [mapSelectedId,setMapSelectedId]=useState<string|null>(null);
  const [mapFailed,setMapFailed]=useState(false);
  const [mapRetry,setMapRetry]=useState(0);
  const [directionsError,setDirectionsError]=useState(false);
  function chooseView(mode:VenueViewMode){
    ++viewRevision.current;
    setViewMode(mode);setDirectionsError(false);
    // Serialize writes so rapid toggles cannot persist an older choice.
    viewStorageQueue.current=viewStorageQueue.current.catch(()=>{}).then(()=>AsyncStorage.setItem(viewKey,mode)).catch(()=>{});
  }
  const defaultPoint=useMemo<VenueMapPoint|null>(()=>{
    const latitude=session?.user.defaultLatitude,longitude=session?.user.defaultLongitude;
    return typeof latitude==="number"&&typeof longitude==="number"&&
      Number.isFinite(latitude)&&Number.isFinite(longitude)&&
      Math.abs(latitude)<=90&&Math.abs(longitude)<=180?{latitude,longitude}:null;
  },[session?.user.defaultLatitude,session?.user.defaultLongitude]);
  const geo=useVenueMapLocation(defaultPoint);
  const activePoint=useRef<VenueMapPoint|null>(null);
  const [query,setQuery]=useNavigationViewState("/venues","query","");
  const history=useVenueRecentSearches(session?.user.id);
  const [suggestionStatus,setSuggestionStatus]=useState<"idle"|"loading"|"ready"|"error">("idle");
  const [province,setProvince]=useNavigationViewState("/venues","province",DEFAULT_PROVINCE);
  const draftSearch=useRef({query,province});
  const [provinceOptions,setProvinceOptions]=useState<string[]>([]);
  const discoveryAt=useRef(0);
  const [provincePickerOpen,setProvincePickerOpen]=useState(false);
  const [optionsError,setOptionsError]=useState(false);
  const [suggestions,setSuggestions]=useState<VenueSearchSuggestion[]>([]);
  const [suggestionsVisible,setSuggestionsVisible]=useState(false);
  useBackOverlay(suggestionsVisible,()=>{setSuggestionsVisible(false);setSuggestions([]);});
  const [venues,setVenues]=useState<PublicVenueDto[]>([]);
  const [metrics,setMetrics]=useState<Record<string,VenueDirectoryResult>>({});
  const [searchSnapshotAt,setSearchSnapshotAt]=useState<string|undefined>();
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState<string|null>(null);
  const [followed,setFollowed]=useState<FollowedVenueDto[]>([]);
  const [followsLoading,setFollowsLoading]=useState(true);
  const [followsError,setFollowsError]=useState<string|null>(null);
  const [followRefresh,setFollowRefresh]=useState(0);
  const followRevision=useRef(0);
  const followLock=useRef(false);
  const [followBusy,setFollowBusy]=useState<string|null>(null);
  const [followActionError,setFollowActionError]=useState<string|null>(null);
  const followMounted=useRef(true);
  useEffect(()=>{followMounted.current=true;return()=>{followMounted.current=false;};},[]);
  const [filters,setFilters]=useNavigationViewState<VenueFilterDraft>("/venues","filters",newVenueFilters);
  const [filterError,setFilterError]=useState<string|null>(null);
  const filtersRef=useRef<VenueFilterDraft>(filters);
  // Venue/name/location edits wait exactly two seconds; select selections search
  // immediately. A separate short delay coalesces numeric price keystrokes.
  const nameSearchTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const priceSearchTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const cancelScheduledSearch=useCallback(()=>{
    if(nameSearchTimer.current!==null){
      clearTimeout(nameSearchTimer.current);nameSearchTimer.current=null;
    }
    if(priceSearchTimer.current!==null){
      clearTimeout(priceSearchTimer.current);priceSearchTimer.current=null;
    }
  },[]);
  useEffect(()=>()=>cancelScheduledSearch(),[cancelScheduledSearch]);
  const latestRequest=useRef(0);
  const snapshotKey=useRef<string|null>(null);
  const inFlight=useRef<{key:string;request:number;controller:AbortController}|null>(null);
  useEffect(()=>()=>{++latestRequest.current;inFlight.current?.controller.abort();inFlight.current=null;},[]);
  const lastSearchRef=useRef({query,province,filters});
  const [lastSearch,setLastSearch]=useState({query,province,filters});
  const [silentRefresh,setSilentRefresh]=useState(false);

  // Search requests can overlap when filters change quickly. Only the newest
  // response is allowed to replace the visible directory or its loading state.
  const load=useCallback(async(nextQuery:string,nextProvince:string,
    nextFilters:VenueFilterDraft=filtersRef.current,silent=false)=>{
    const activeFilters={...nextFilters};
    const min=activeFilters.minPrice?Number(activeFilters.minPrice):undefined;
    const max=activeFilters.maxPrice?Number(activeFilters.maxPrice):undefined;
    const times:Partial<Pick<VenueDirectoryFilters,"startTime"|"endTime">>=
      activeFilters.period==="morning"?{startTime:"06:00",endTime:"11:59"}:
      activeFilters.period==="afternoon"?{startTime:"12:00",endTime:"17:59"}:
      activeFilters.period==="evening"?{startTime:"18:00",endTime:"23:59"}:
      activeFilters.period==="custom"?{startTime:activeFilters.startTime,endTime:activeFilters.endTime}:{};
    if(!validVenueFilterRange(activeFilters)){
      const request=++latestRequest.current;
      inFlight.current?.controller.abort();inFlight.current=null;snapshotKey.current=null;setError(null);
      if(latestRequest.current===request){
        setFilterError(t("booking.filter.invalidRange"));setLoading(false);
        setVenues([]);setMetrics({});setSearchSnapshotAt(undefined);setMapSelectedId(null);
      }
      return;
    }
    // Only exact, normalized server criteria can reuse a visible snapshot.
    const location=activePoint.current??defaultPoint??{};
    const criteria:VenueDirectoryFilters={
        date:activeFilters.date,
        ...(nextQuery.trim()?{q:nextQuery.trim()}:{}),
        ...(nextProvince?{province:nextProvince}:{}),
        ...times,
        ...(activeFilters.amenities?.length?{amenities:activeFilters.amenities}:{}),
        ...(min!==undefined?{minPriceAfn:min}:{}),
        ...(max!==undefined?{maxPriceAfn:max}:{}),
        availableOnly:activeFilters.availableOnly,sort:activeFilters.sort,...location,
      };
    const key=venueDirectoryCriteriaKey(criteria);
    if(inFlight.current?.key===key&&inFlight.current.request===latestRequest.current)return;
    const request=++latestRequest.current;
    inFlight.current?.controller.abort();
    const controller=new AbortController();
    inFlight.current={key,request,controller};
    setSilentRefresh(silent&&snapshotKey.current===key);setLoading(true);setError(null);setFilterError(null);
    if(snapshotKey.current!==key){
      snapshotKey.current=null;setVenues([]);setMetrics({});setSearchSnapshotAt(undefined);
      setMapSelectedId(null);setMapFailed(false);setDirectionsError(false);
    }
    lastSearchRef.current={query:nextQuery,province:nextProvince,filters:activeFilters};
    setLastSearch(lastSearchRef.current);
    try{
      const result=await venueApi.search(criteria,controller.signal);
      if(latestRequest.current===request){
        snapshotKey.current=key;
        setVenues(previous=>dashboardSameData(previous,result.results.map(x=>x.venue)));
        setMetrics(previous=>dashboardSameData(previous,Object.fromEntries(result.results.map(x=>[x.venue.id,x]))));
        setSearchSnapshotAt(result.generatedAt);
        setMapSelectedId(previous=>result.results.some(x=>x.venue.id===previous&&x.venue.latitude!==null&&x.venue.longitude!==null)?previous:null);setDirectionsError(false);
      }
    }catch{
      if(latestRequest.current===request)setError(t("booking.loadVenuesError"));
    }finally{
      if(latestRequest.current===request){setLoading(false);inFlight.current=null;}
    }
  },[t,defaultPoint]);



  const handledLocation=useRef(0);
  // A successful foreground-only location lookup also updates distance sorting
  // for the exact same applied query, date and price filters.
  useEffect(()=>{
    if((!geo.point&&!geo.failure)||handledLocation.current===geo.attempt)return;
    handledLocation.current=geo.attempt;
    cancelScheduledSearch();
    if(!geo.point){
      if(geo.failure){
        activePoint.current=null;
        const current=draftSearch.current;
        void load(current.query,current.province,filtersRef.current);
      }
      return;
    }
    activePoint.current=geo.point;
    const {query:activeQuery}=draftSearch.current;
    const applied=filtersRef.current;
    // "Use my location" means discover nearest across provinces, while
    // retaining the same chosen date/time/price and availability filters.
    const sorted={...applied,sort:"nearest" as const};
    filtersRef.current=sorted;setFilters(sorted);setProvince("");draftSearch.current.province="";
    void load(activeQuery,"",sorted);
  },[geo.point,geo.failure,geo.attempt,load,cancelScheduledSearch]);

  // Screen state remains mounted while opening a venue profile. Refresh real
  // results on return without resetting the selected province/query or scroll.
  const initialFocus=useRef(true);
  useFocusEffect(useCallback(()=>{
    if(quick==="tonight"&&searchNonce&&handledQuick.current!==searchNonce){
      handledQuick.current=searchNonce;initialFocus.current=false;cancelScheduledSearch();
      const next:VenueFilterDraft={...newVenueFilters(),period:"evening",availableOnly:true,sort:"availableSoonest"};
      filtersRef.current=next;setFilters(next);setQuery("");setProvince(DEFAULT_PROVINCE);draftSearch.current={query:"",province:DEFAULT_PROVINCE};
      setSuggestionsVisible(false);setSuggestions([]);void load("",DEFAULT_PROVINCE,next);return;
    }
    if(initialFocus.current){initialFocus.current=false;const current=filtersRef.current;const fresh=current.date<venueToday()?{...current,date:venueToday()}:current;filtersRef.current=fresh;if(fresh!==current)setFilters(fresh);void load(draftSearch.current.query,draftSearch.current.province,fresh);return;}
    cancelScheduledSearch();
    const {query:activeQuery,province:activeProvince}=draftSearch.current;
    const applied=filtersRef.current;
    const updated=applied.date<venueToday()?{...applied,date:venueToday()}:applied;
    if(updated!==applied){filtersRef.current=updated;setFilters(updated);}
    void load(activeQuery,activeProvince,updated,true);
  },[load,quick,searchNonce,cancelScheduledSearch]));

  // Provinces are provided by subscribed, currently discoverable venue pages;
  // never maintain an outdated hard-coded Afghanistan province list.
  useFocusEffect(useCallback(()=>{
    let active=true;
    // Briefly reuse metadata, never slot availability or booking quotes.
    if(Date.now()-discoveryAt.current<30_000)return ()=>{active=false;};
    void venueApi.discovery().then(result=>{
      if(active){discoveryAt.current=Date.now();setProvinceOptions(result.provinces);setOptionsError(false);}
    }).catch(()=>{if(active)setOptionsError(true);});
    return ()=>{active=false;};
  },[]));

  // Debounced, server-backed suggestions. Cancel older requests on every edit
  // so that slower responses cannot overwrite suggestions for newer text.
  useEffect(()=>{
    if(!suggestionsVisible||!query.trim()){
      setSuggestionStatus("idle");setSuggestions([]);
      return;
    }
    let active=true;
    const controller=new AbortController();
    setSuggestionStatus("loading");
    const timer=setTimeout(()=>{
      void venueApi.discovery({q:query.trim(),...(province?{province}:{})},controller.signal)
        .then(result=>{if(active){setSuggestions(result.suggestions);setSuggestionStatus("ready");}})
        .catch(()=>{if(active){setSuggestions([]);setSuggestionStatus("error");}});
    },260);
    return ()=>{active=false;controller.abort();clearTimeout(timer);};
  },[query,province,suggestionsVisible]);

  function applySearch(nextQuery=query,nextProvince=province,
    nextFilters:VenueFilterDraft=filtersRef.current){
    cancelScheduledSearch();
    draftSearch.current={query:nextQuery,province:nextProvince};
    setSuggestionsVisible(false);
    setSuggestions([]);
    void load(nextQuery,nextProvince,nextFilters);
  }

  function changeVenueQuery(nextQuery:string){
    setQuery(nextQuery);
    draftSearch.current.query=nextQuery;
    setSuggestionsVisible(true);
    setSuggestions([]);
    cancelScheduledSearch();
    // A previous search for older text must not replace newer typed criteria.
    ++latestRequest.current;
    inFlight.current?.controller.abort();inFlight.current=null;snapshotKey.current=null;
    setVenues([]);setMetrics({});setSearchSnapshotAt(undefined);setMapSelectedId(null);
    setLoading(true);
    setError(null);setFilterError(null);
    nameSearchTimer.current=setTimeout(()=>{
      nameSearchTimer.current=null;
      history.remember(nextQuery);
      applySearch(nextQuery,province,filtersRef.current);
    },2000);
  }

  function selectSuggestion(suggestion:VenueSearchSuggestion){
    setQuery(suggestion.query);
    history.remember(suggestion.query);
    applySearch(suggestion.query,province);
  }

  function selectProvince(nextProvince:string){
    setProvincePickerOpen(false);
    setProvince(nextProvince);
    applySearch(query,nextProvince);
  }

  // Refetch on return from any venue profile. Following/unfollowing immediately
  // updates this rail without relying on stale publicly cached venue lists.
  useFocusEffect(useCallback(()=>{
    let active=true;
    if(!token){setFollowed([]);setFollowsLoading(false);return ()=>{active=false;};}
    setFollowsLoading(true);setFollowsError(null);
    const revision=++followRevision.current;
    void marketingApi.followedVenues(token).then(({venues:next})=>{
      if(active&&revision===followRevision.current)setFollowed(next);
    }).catch(()=>{
      if(active&&revision===followRevision.current)setFollowsError(t("booking.followedLoadError"));
    }).finally(()=>{if(active&&revision===followRevision.current)setFollowsLoading(false);});
    return ()=>{active=false;};
  },[token,t,followRefresh]));

  // Map pins derive exclusively from the SAME server-filtered result list.
  // Missing/invalid venue coordinates never produce invented markers.
  const mappedVenues=useMemo<NearbyVenueDto[]>(()=>venues.flatMap(venue=>{
    if(venue.latitude===null||venue.longitude===null||
      !Number.isFinite(venue.latitude)||!Number.isFinite(venue.longitude)||
      Math.abs(venue.latitude)>90||Math.abs(venue.longitude)>180)return [];
    return [{id:venue.id,name:venue.name,city:venue.city,province:venue.province,
      imageUrl:venue.pageProfileImageUrl??venue.pageCoverImageUrl,
      onlineBookingEnabled:venue.onlineBookingEnabled,
      latitude:venue.latitude,longitude:venue.longitude,
      distanceKm:metrics[venue.id]?.distanceKm??0}];
  }),[venues,metrics]);
  useEffect(()=>{if(searchSnapshotAt&&mappedVenues.length)void rememberPublicVenuePins(mappedVenues);},[searchSnapshotAt,mappedVenues]);
  const center=geo.point??defaultPoint??(mappedVenues[0]?
    {latitude:mappedVenues[0].latitude,longitude:mappedVenues[0].longitude}:KABUL_CENTER);
  const mapSelected=venues.find(venue=>venue.id===mapSelectedId&&mappedVenues.slice(0,25).some(pin=>pin.id===venue.id));
  const showResults=Boolean(searchSnapshotAt)&&!filterError;
  const initialLoading=loading&&!showResults;
  async function openDirections(latitude:number,longitude:number){
    setDirectionsError(false);
    try{
      await Linking.openURL("https://www.google.com/maps/dir/?api=1&destination="+
        encodeURIComponent(latitude+","+longitude));
    }catch{setDirectionsError(true);}
  }

  const toggleVenueFollow=useCallback(async(venue:PublicVenueDto)=>{
    if(!token||followLock.current||followsLoading||followsError)return;
    followLock.current=true;setFollowBusy(venue.id);setFollowActionError(null);
    ++followRevision.current;
    const following=followed.some(item=>item.id===venue.id);
    try{
      const result=following?await marketingApi.socialUnfollow(token,"VENUE",venue.id):
        await marketingApi.socialFollow(token,"VENUE",venue.id);
      if(!followMounted.current)return;
      if(result.entityId!==venue.id||result.entityType!=="VENUE")throw Error("Follow response mismatch");
      setFollowed(previous=>result.following?
        [{id:venue.id,name:venue.name,city:venue.city,province:venue.province,imageUrl:venue.pageProfileImageUrl??venue.pageCoverImageUrl},...previous.filter(item=>item.id!==venue.id)]:
        previous.filter(item=>item.id!==venue.id));
    }catch{if(followMounted.current)setFollowActionError(venue.id);}
    finally{
      followLock.current=false;
      if(followMounted.current){
        setFollowBusy(null);
        // Reconcile even an ambiguous network failure with authoritative server state.
        setFollowsLoading(true);setFollowRefresh(n=>n+1);
      }
    }
  },[token,followsLoading,followsError,followed]);
  const followByVenue=useMemo(()=>{
    const followedIds=new Set(followed.map(item=>item.id));
    return new Map(venues.map(venue=>[venue.id,{
      following:followedIds.has(venue.id),busy:followBusy===venue.id,
      disabled:followsLoading||Boolean(followsError)||followBusy!==null,
      onPress:()=>void toggleVenueFollow(venue),
      error:followActionError===venue.id?t("feed.followError"):undefined,
    }] as const));
  },[venues,followed,followBusy,followsLoading,followsError,followActionError,t,toggleVenueFollow]);
  const followProps=useCallback((venue:PublicVenueDto)=>token?followByVenue.get(venue.id):undefined,[token,followByVenue]);
  const preview=useMemo(()=>followed.slice(0,MAX_VISIBLE_FOLLOWS),[followed]);
  const refreshResults=useCallback(()=>{
    const {query:activeQuery,province:activeProvince,filters:activeFilters}=lastSearchRef.current;
    void load(activeQuery,activeProvince,activeFilters);
  },[load]);
  usePublicCacheRevalidation("/api/v1/venues",90_000,async()=>{
    if(nameSearchTimer.current!==null||priceSearchTimer.current!==null||inFlight.current)return;
    const active=lastSearchRef.current;
    if(active.filters.date<venueToday())return; // existing focus flow handles date rollover
    await load(active.query,active.province,active.filters,true);
  });
  // All carousel cells have a known horizontal size; no need to measure each
  // cell before the virtualized list can calculate the visible window.
  const getVenueItemLayout=useCallback((_data:ArrayLike<PublicVenueDto>|null|undefined,index:number)=>({
    length:resultCardWidth,offset:index*(resultCardWidth+spacing.sm),index,
  }),[resultCardWidth]);
  const renderVenueCard=useCallback(({item:venue}:ListRenderItemInfo<PublicVenueDto>)=><View style={{width:resultCardWidth}}><VenueResultCard
          knownWidth={resultCardWidth}
          id={venue.id}
          name={venue.name}
          city={venue.city}
          province={venue.province}
          address={venue.address} rating={metrics[venue.id]?.rating} follow={followProps(venue)}
          imageUrl={venue.pageCoverImageUrl??venue.pageProfileImageUrl}
          onlineBookingEnabled={venue.onlineBookingEnabled}
          availableCount={metrics[venue.id]?.availableCount}
          distanceKm={metrics[venue.id]?.distanceKm}
          nextSlots={metrics[venue.id]?.nextSlots}
          availabilityDate={lastSearch.filters.date}
          timeZone={venue.timezone}
          snapshotAt={searchSnapshotAt}
          onRefreshResults={refreshResults}
        /></View>,[resultCardWidth,metrics,followProps,lastSearch.filters.date,searchSnapshotAt,refreshResults]);

  async function saveFilters(){
    if(!session||savedLock.current)return;
    if(!validVenueFilterRange(filtersRef.current)){setSavedNotice(t("booking.filter.invalidRange"));return;}
    savedLock.current=true;setSavedBusy(true);
    try{await AsyncStorage.setItem(savedVenueFiltersKey(session.user.id),JSON.stringify({province,filters:filtersRef.current}));setSavedNotice(copy.savedFilters);}
    catch{setSavedNotice(t("common.retry"));}
    finally{savedLock.current=false;setSavedBusy(false);}
  }
  async function restoreFilters(){
    if(!session||savedLock.current)return;
    savedLock.current=true;setSavedBusy(true);
    const revision=latestRequest.current;
    try{const raw=await AsyncStorage.getItem(savedVenueFiltersKey(session.user.id));const saved=readSavedVenueFilters(raw,venueToday());
      if(revision!==latestRequest.current){setSavedNotice(t("booking.filter.restoreChanged"));return;}
      if(!saved){setSavedNotice(t("booking.filter.noSaved"));return;}
      filtersRef.current=saved.filters;setFilters(saved.filters);setProvince(saved.province);setSavedNotice(null);applySearch(query,saved.province,saved.filters);
    }catch{setSavedNotice(t("common.retry"));}
    finally{savedLock.current=false;setSavedBusy(false);}
  }
  function applyFilterAction(next:VenueFilterDraft){
    filtersRef.current=next;setFilters(next);setFilterError(null);setSavedNotice(null);
    applySearch(query,province,next);
  }
  function resetSearch(){
    const fresh=newVenueFilters();
    filtersRef.current=fresh;setFilters(fresh);
    setQuery("");setProvince(DEFAULT_PROVINCE);
    applySearch("",DEFAULT_PROVINCE,fresh);
  }
  function editFilters(next:VenueFilterDraft){
    const previous=filtersRef.current;
    if((Object.keys(next) as Array<keyof VenueFilterDraft>).every(key=>
      next[key]===previous[key]))return;
    filtersRef.current=next;setFilters(next);setFilterError(null);
    // Date and preferred-time selections, availability switches and sorting
    // should refilter immediately after a selection.
    // Price TextInput edits coalesce rather than querying on every digit.
    const priceChanged=next.minPrice!==previous.minPrice||next.maxPrice!==previous.maxPrice;
    if(priceChanged){
      cancelScheduledSearch();
      ++latestRequest.current;
      inFlight.current?.controller.abort();inFlight.current=null;snapshotKey.current=null;
      setVenues([]);setMetrics({});setSearchSnapshotAt(undefined);setMapSelectedId(null);
      setLoading(true);setError(null);
      priceSearchTimer.current=setTimeout(()=>{
        priceSearchTimer.current=null;
        applySearch(query,province,next);
      },500);
    }else{
      applySearch(query,province,next);
    }
  }

  return <Screen showHeader publicNav style={styles.page}>
    {geo.state==="locating"?<NearbyDeviceLocation key={geo.attempt}
      onLocation={geo.onLocation} onError={geo.onError}/>:null}
    <View testID="venue-followed-strip" style={styles.followedSection}>
      <View style={[styles.followedHeading,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <AppText variant="bodyLarge" weight="bold" style={{flex:1}}>{t("booking.followedVenues")}</AppText>
        {session?<Pressable testID="venue-followed-view-all" accessibilityRole="button"
          accessibilityLabel={t("booking.followedViewAll")} onPress={()=>router.push("/venues/following")}
          style={({pressed})=>[styles.viewAll,{flexDirection:isRTL?"row-reverse":"row"},pressed&&styles.pressed]}>
          <AppText variant="caption" weight="semibold" style={{color:colors.primary}}>{t("booking.followedViewAll")}</AppText>
          <Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={17} color={colors.primary}/>
        </Pressable>:null}
      </View>

      {followsLoading&&followed.length===0?<DataLoadingState variant="followedVenues" minHeight={122}/>:null}
      {!followsLoading&&followsError?<View style={styles.inlineError}>
        <AppText variant="caption" style={{color:colors.danger,flex:1}}>{followsError}</AppText>
        <Pressable accessibilityRole="button" onPress={()=>setFollowRefresh(value=>value+1)}
          accessibilityLabel={t("common.retry")} style={styles.inlineRetry}>
          <Ionicons name="refresh" size={20} color={colors.primary}/>
          <AppText weight="semibold" variant="caption" style={{color:colors.primary}}>{t("common.retry")}</AppText>
        </Pressable>
      </View>:null}

      {!followsLoading&&!followsError&&followed.length===0?
        <AppText muted variant="caption" style={styles.emptyFollowed}>{t("booking.followedVenuesEmpty")}</AppText>:null}

      {followed.length>0?<ScrollView
        testID="venue-followed-carousel"
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.followedRow,{flexDirection:isRTL?"row-reverse":"row"}]}
      >
        {preview.map(venue=><FollowedVenueTile key={venue.id} venue={venue}/>)}
      </ScrollView>:null}

      <View testID="venue-discovery-shortcuts" style={[styles.discoveryShortcuts,{flexDirection:stackSearch?"column":isRTL?"row-reverse":"row"}]}>
        <Pressable testID="venue-most-followed-button" accessibilityRole="button"
          accessibilityLabel={t("booking.mostFollowed")}
          onPress={()=>router.push("/venues/popular")}
          style={({pressed})=>[styles.discoveryShortcut,{flexDirection:isRTL?"row-reverse":"row"},pressed&&styles.pressed]}>
          <View style={styles.shortcutIcon}><Ionicons name="trending-up-outline" size={21} color={colors.primary}/></View>
          <View style={styles.shortcutCopy}>
            <AppText variant="caption" weight="bold" style={styles.discoveryShortcutText}>{t("booking.mostFollowed")}</AppText>
            <AppText variant="caption" muted style={styles.shortcutHint}>{t("booking.popularShortcutHint")}</AppText>
          </View>
          <Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={16} color={colors.primary}/>
        </Pressable>
        <Pressable testID="venue-nearby-button" accessibilityRole="button"
          accessibilityLabel={t("booking.venuesNearby")}
          onPress={()=>router.push("/venues/nearby")}
          style={({pressed})=>[styles.discoveryShortcut,{flexDirection:isRTL?"row-reverse":"row"},pressed&&styles.pressed]}>
          <View style={styles.shortcutIcon}><Ionicons name="navigate-outline" size={21} color={colors.primary}/></View>
          <View style={styles.shortcutCopy}>
            <AppText variant="caption" weight="bold" style={styles.discoveryShortcutText}>{t("booking.venuesNearby")}</AppText>
            <AppText variant="caption" muted style={styles.shortcutHint}>{t("booking.nearbyShortcutHint")}</AppText>
          </View>
          <Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={16} color={colors.primary}/>
        </Pressable>
      </View>
    </View>

    <View testID="venue-search-panel" style={styles.searchSection}>
      <View style={[styles.sectionHeading,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <AppText variant="bodyLarge" weight="bold" style={{flex:1}}>{t("booking.venueSearchHeading")}</AppText>
      </View>
      <View testID="venue-primary-search-row" style={[styles.primarySearchRow,{flexDirection:stackSearch?"column":isRTL?"row-reverse":"row"}]}>
        <Pressable testID="venue-province-select" accessibilityRole="button"
          accessibilityLabel={t("booking.provinceFilter")}
          accessibilityValue={{text:province||t("booking.allProvinces")}}
          accessibilityHint={t("booking.chooseProvince")}
          accessibilityState={{expanded:provincePickerOpen}}
          onPress={()=>setProvincePickerOpen(true)}
          style={[styles.selectButton,stackSearch?styles.stackedField:styles.provinceWidth,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <Ionicons name="location-outline" size={19} color={colors.textMuted}/>
          <View style={styles.provinceCopy}>
            <AppText variant="caption" muted style={styles.provinceLabel}>{t("booking.provinceFilter")}</AppText>
            <AppText weight="semibold" numberOfLines={2} style={styles.provinceValue}>{province||t("booking.allProvinces")}</AppText>
          </View>
          <Ionicons name="chevron-down" size={16} color={colors.textMuted}/>
        </Pressable>
        <View style={[styles.searchInputShell,stackSearch?styles.stackedField:styles.searchWidth,
          {flexDirection:isRTL?"row-reverse":"row"},searchFocused&&styles.searchInputFocused]}>
          <Ionicons name="search-outline" size={20} color={colors.textMuted}/>
          <TextInput
            testID="venue-name-location-search"
            accessibilityLabel={t("booking.venueNameLocation")}
            placeholder={t("booking.compactSearchPlaceholder")}
            placeholderTextColor={colors.textMuted}
            selectionColor={colors.primary}
            style={[styles.searchInput,{textAlign:isRTL?"right":"left",writingDirection:isRTL?"rtl":"ltr",
              fontFamily:isRTL?"Vazirmatn_400Regular":undefined}]}
            value={query}
            maxLength={120}
            autoCorrect={false}
            returnKeyType="search"
            onFocus={()=>{setSearchFocused(true);setSuggestionsVisible(true);}}
            onBlur={()=>setSearchFocused(false)}
            onSubmitEditing={()=>{history.remember(query);applySearch();}}
            onChangeText={changeVenueQuery}
          />
          {query.length>0?<Pressable testID="venue-clear-query" accessibilityRole="button" accessibilityLabel={t("booking.history.clearQuery")}
            onPress={()=>{setQuery("");applySearch("",province);setSuggestionsVisible(true);}} style={styles.clearQuery}>
            <Ionicons name="close-circle" size={18} color={colors.textMuted}/>
          </Pressable>:null}
        </View>
      </View>
      {optionsError?<AppText variant="caption" accessibilityLiveRegion="polite" style={{color:colors.danger}}>{t("booking.provinceOptionsError")}</AppText>:null}

      {suggestionsVisible&&!query.trim()&&history.items.length>0?<View testID="venue-recent-searches" style={styles.suggestionsBox}>
        <View style={[styles.historyHeading,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <AppText weight="semibold" variant="caption" style={{flex:1}}>{t("booking.history.title")}</AppText>
          <Pressable accessibilityRole="button" onPress={history.clear} style={styles.historyClear}>
            <AppText variant="caption" weight="semibold" style={{color:colors.primary}}>{t("booking.history.clear")}</AppText>
          </Pressable>
        </View>
        {history.items.map(item=><View key={item} style={[styles.historyRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <Pressable accessibilityRole="button" accessibilityLabel={item}
            onPress={()=>{setQuery(item);history.remember(item);applySearch(item,province);}}
            style={[styles.historySelect,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <Ionicons name="time-outline" size={18} color={colors.textMuted}/>
            <AppText style={{flex:1}}>{item}</AppText>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t("booking.history.remove")+": "+item}
            onPress={()=>history.remove(item)} style={styles.historyRemove}>
            <Ionicons name="close" size={20} color={colors.textMuted}/>
          </Pressable>
        </View>)}
      </View>:null}
      {history.failed&&suggestionsVisible?<AppText variant="caption" style={{color:colors.danger}} accessibilityLiveRegion="polite">{t("booking.history.storageError")}</AppText>:null}
      {suggestionsVisible&&query.trim()&&suggestionStatus!=="idle"&&suggestions.length===0?
        <AppText variant="caption" muted accessibilityLiveRegion="polite">{t(suggestionStatus==="loading"?"booking.history.suggesting":suggestionStatus==="error"?"booking.history.suggestionsError":"booking.history.noSuggestions")}</AppText>:null}
      {suggestionsVisible&&query.trim().length>0&&suggestions.length>0?
        <View testID="venue-search-suggestions" style={styles.suggestionsBox}>
          {suggestions.map((item,index)=><Pressable
            key={`${item.kind}-${item.query}-${index}`}
            accessibilityRole="button"
            accessibilityLabel={`${item.label}, ${item.detail}`}
            onPress={()=>selectSuggestion(item)}
            style={({pressed})=>[styles.suggestionRow,{flexDirection:isRTL?"row-reverse":"row"},pressed&&styles.pressed]}
          >
            <Ionicons name={item.kind==="VENUE"?"football-outline":"location-outline"}
              size={20} color={colors.primary}/>
            <View style={{flex:1,alignItems:isRTL?"flex-end":"flex-start",gap:2}}>
              <AppText weight="medium" numberOfLines={1}>{item.label}</AppText>
              <AppText variant="caption" muted numberOfLines={1}>{item.detail}</AppText>
            </View>
            <AppText variant="caption" muted>{t(item.kind==="VENUE"?"booking.suggestionVenue":"booking.suggestionLocation")}</AppText>
          </Pressable>)}
        </View>:null}


      <VenueAdvancedFilters value={filters} onChange={editFilters} onApply={applyFilterAction}
        hasSavedLocation={Boolean(geo.point||defaultPoint)} error={filterError}
        savedActions={session?{busy:savedBusy,saveLabel:copy.saveFilters,restoreLabel:copy.restoreFilters,
          onSave:()=>void saveFilters(),onRestore:()=>void restoreFilters()}:undefined}/>
      {savedNotice?<AppText muted variant="caption" accessibilityLiveRegion="polite">{savedNotice}</AppText>:null}
    </View>

    <Modal visible={provincePickerOpen} transparent animationType="fade"
      onRequestClose={()=>setProvincePickerOpen(false)}>
      <View style={styles.modalRoot}>
        <Pressable style={styles.modalBackdrop} accessibilityRole="button"
          accessibilityLabel={t("common.cancel")} onPress={()=>setProvincePickerOpen(false)}/>
        <View accessibilityViewIsModal style={styles.provincePanel}>
          <View style={[styles.pickerHeader,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <AppText weight="bold" variant="bodyLarge" style={{flex:1}}>{t("booking.chooseProvince")}</AppText>
            <Pressable accessibilityRole="button" accessibilityLabel={t("common.cancel")}
              onPress={()=>setProvincePickerOpen(false)} style={styles.pickerClose}>
              <Ionicons name="close" size={22} color={colors.text}/>
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled">
            {["",...provinceOptions].map(option=><Pressable key={option||"all"}
              testID={option?`venue-province-${option}`:"venue-province-all"}
              accessibilityRole="button"
              accessibilityState={{selected:province===option}}
              onPress={()=>selectProvince(option)}
              style={[styles.provinceOption,{flexDirection:isRTL?"row-reverse":"row"}]}>
              <AppText weight={province===option?"bold":"regular"} style={{flex:1}}>
                {option||t("booking.allProvinces")}
              </AppText>
              {province===option?<Ionicons name="checkmark-circle" size={21} color={colors.primary}/>:null}
            </Pressable>)}
          </ScrollView>
        </View>
      </View>
    </Modal>

    <View testID="venue-results-section" style={styles.resultsSection}>
      <View testID="venue-explore-heading" style={[styles.resultsHeading,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <AppText variant="bodyLarge" weight="bold" style={styles.resultsTitle}>{t("booking.resultsHeading")}</AppText>
        {(!loading||silentRefresh)&&!error&&!filterError&&searchSnapshotAt?<View testID="venue-results-count" style={styles.resultsCount}>
          <AppText variant="caption" weight="medium" muted accessibilityLiveRegion="polite">
            {t("booking.resultsCount",{count:venues.length})}
          </AppText>
        </View>:null}
      </View>
      <View testID="venue-explore-toolbar" style={[styles.resultsToolbar,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <View testID="venue-list-map-toggle" accessibilityRole="tablist" style={[styles.mapToggleRow,
          {flexDirection:isRTL?"row-reverse":"row"}]}>
          {(["list","map"] as const).map(mode=><Pressable key={mode}
            testID={`venue-view-${mode}`} accessibilityRole="tab"
            accessibilityLabel={t(mode==="map"?"booking.mapView":"booking.listView")}
            accessibilityState={{selected:viewMode===mode}}
            onPress={()=>chooseView(mode)}
            style={({pressed})=>[styles.mapToggleButton,{flexDirection:isRTL?"row-reverse":"row"},
              viewMode===mode&&styles.mapToggleSelected,pressed&&styles.pressed]}>
            <Ionicons name={mode==="map"?"map-outline":"list-outline"} size={18}
              color={viewMode===mode?"#FFFFFF":colors.textMuted}/>
            <AppText variant="caption" weight={viewMode===mode?"bold":"medium"}
              style={[styles.mapToggleLabel,{color:viewMode===mode?"#FFFFFF":colors.textMuted}]}>
              {t(mode==="map"?"booking.mapView":"booking.listView")}
            </AppText>
          </Pressable>)}
        </View>
        <Pressable testID="venue-refresh-results" accessibilityRole="button"
          accessibilityLabel={t("booking.refreshVenueResults")} accessibilityState={{disabled:loading,busy:loading}} disabled={loading}
          onPress={()=>applySearch(query,province,filtersRef.current)}
          style={({pressed})=>[styles.refreshButton,loading&&styles.refreshDisabled,pressed&&styles.pressed]}>
          <Ionicons name="refresh-outline" color={colors.primary} size={21}/>
        </Pressable>
      </View>
      {loading&&!silentRefresh&&showResults?<View testID="venue-background-refresh" style={styles.mapNotice}>
        <ActivityIndicator size="small" color={colors.primary}/>
        <AppText muted variant="caption" accessibilityLiveRegion="polite" style={{flex:1}}>{t("booking.resultsRefreshing")}</AppText>
      </View>:null}
      {error?<Card style={styles.resultsMessage}>
        <Ionicons name="cloud-offline-outline" size={28} color={colors.danger}/>
        <AppText style={{color:colors.danger}} accessibilityLiveRegion="polite">{error}</AppText>
        {showResults?<AppText muted variant="caption">{t("booking.resultsStale")}</AppText>:null}
        <Button label={t("common.retry")} onPress={()=>applySearch(query,province,filtersRef.current)}/>
      </Card>:null}
      {initialLoading?<DataLoadingState variant={viewMode==="map"?"venueMap":"venueResults"} minHeight={viewMode==="map"?420:370}/>:null}
      {!loading&&!error&&!filterError&&venues.length===0&&viewMode==="list"?<Card style={styles.resultsMessage}>
        <Ionicons name="search-outline" size={30} color={colors.primary}/>
        <AppText weight="medium" style={{textAlign:"center"}}>{t("booking.noVenues")}</AppText>
        <Button variant="secondary" label={t("booking.resetSearch")} onPress={resetSearch}/>
      </Card>:null}
      {!showResults&&viewMode==="map"&&Platform.OS==="android"?<CachedVenueMap province={province}/>:null}
      {showResults&&viewMode==="map"?<View testID="venue-directory-map"
        style={styles.mapSection}>
        <View style={[styles.mapActions,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <View style={{flex:1,gap:3}}>
            <AppText weight="semibold">{t("booking.mapFilteredResults")}</AppText>
            <AppText variant="caption" muted>
              {t("booking.mapPinCount",{count:Math.min(25,mappedVenues.length)})}
            </AppText>
          </View>
          <Button variant="secondary" label={t("booking.tryLiveLocation")}
            disabled={geo.state==="asking"||geo.state==="locating"}
            onPress={geo.locate}/>
        </View>
        {(geo.state==="asking"||geo.state==="locating")?<View style={[styles.mapNotice,{flexDirection:stackSearch?"column":isRTL?"row-reverse":"row"}]}>
          <Ionicons name="navigate-circle-outline" size={21} color={colors.primary}/>
          <AppText variant="caption" muted style={{flex:1}}>{t("booking.nearbyLocating")}</AppText>
        </View>:null}

        {geo.failure?<View style={[styles.mapNotice,{flexDirection:stackSearch?"column":isRTL?"row-reverse":"row"}]}>
          <AppText variant="caption" style={{color:colors.danger,flex:1}}>
            {t(geo.failure==="denied"?"booking.nearbyPermissionDenied":"booking.nearbyTimeout")}
          </AppText>
          <View style={{gap:spacing.xs}}>
            {geo.failure==="denied"&&Platform.OS!=="web"?<Button variant="secondary" label={t("booking.locationSettings")}
              onPress={()=>{void Linking.openSettings().catch(()=>{});}}/>:null}
            <Button variant="secondary" label={t("booking.setDefaultLocation")}
              onPress={()=>router.push("/profile/account")}/>
          </View>
        </View>:null}
        {(geo.source==="default"||(defaultPoint&&!geo.point))?<AppText variant="caption" muted>
          {t("booking.mapProfilePosition")}
        </AppText>:null}
        {mappedVenues.length===0||!center?<Card style={styles.resultsMessage}>
          <Ionicons name="location-outline" size={26} color={colors.textMuted}/>
          <AppText muted style={{textAlign:"center"}}>{t(venues.length===0?"booking.noVenues":"booking.mapNoPins")}</AppText>
          <Button variant="secondary" label={t("booking.listView")}
            onPress={()=>chooseView("list")}/>
          {venues.length===0?<Button variant="secondary" label={t("booking.resetSearch")} onPress={resetSearch}/>:null}
          {Platform.OS==="android"?<NearbyVenuesMap position={center} venues={[]} showOrigin={Boolean(geo.point||defaultPoint)} onSelect={()=>{}} onReady={()=>{}} onFailed={()=>{}}/>:null}
        </Card>:<>
          <NearbyVenuesMap key={mapRetry} position={center} venues={mappedVenues}
            maxPins={25} showOrigin={Boolean(geo.point||defaultPoint)}
            onSelect={id=>{setMapSelectedId(id);setDirectionsError(false);}}
            onFailed={()=>setMapFailed(true)} onReady={()=>setMapFailed(false)}/>
          {mapFailed?<View style={[styles.mapNotice,{flexDirection:stackSearch?"column":isRTL?"row-reverse":"row"}]}>
            <AppText variant="caption" style={{color:colors.danger,flex:1}}>
              {t("booking.nearbyMapUnavailable")}
            </AppText>
            <View style={{gap:spacing.xs}}>
              <Button variant="secondary" label={t("common.retry")} onPress={()=>{setMapFailed(false);setMapRetry(n=>n+1);}}/>
              <Button variant="secondary" label={t("booking.listView")} onPress={()=>chooseView("list")}/>
            </View>
          </View>:<AppText variant="caption" muted>{t("booking.mapSelectGroupedPin")}</AppText>}
          {mappedVenues.length>25?<AppText variant="caption" muted>
            {t("booking.mapPinLimit")}
          </AppText>:null}
          {mapSelected?<View testID="venue-map-selected-card" style={styles.mapSelected}>
            <VenueResultCard id={mapSelected.id} name={mapSelected.name}
              city={mapSelected.city} province={mapSelected.province} address={mapSelected.address}
              rating={metrics[mapSelected.id]?.rating} follow={followProps(mapSelected)}
              imageUrl={mapSelected.pageCoverImageUrl??mapSelected.pageProfileImageUrl}
              onlineBookingEnabled={mapSelected.onlineBookingEnabled}
              availableCount={metrics[mapSelected.id]?.availableCount}
              distanceKm={metrics[mapSelected.id]?.distanceKm}
              nextSlots={metrics[mapSelected.id]?.nextSlots}
              availabilityDate={lastSearch.filters.date} timeZone={mapSelected.timezone}
              snapshotAt={searchSnapshotAt}
              onRefreshResults={refreshResults}/>
            {mapSelected.latitude!==null&&mapSelected.longitude!==null?
              <Button variant="secondary" label={t("booking.mapDirections")}
                icon={<Ionicons name="navigate-outline" size={18} color={colors.primary}/>}
                onPress={()=>void openDirections(mapSelected.latitude!,mapSelected.longitude!)}/>:null}
            {directionsError?<AppText variant="caption" style={{color:colors.danger}}>
              {t("booking.mapDirectionsError")}
            </AppText>:null}
          </View>:null}
        </>}
      </View>:null}
      {showResults&&viewMode==="list"&&venues.length>0?<FlatList
        testID="venue-results-carousel"
        horizontal inverted={isRTL} nestedScrollEnabled
        data={venues} keyExtractor={venueKey}
        initialNumToRender={3} maxToRenderPerBatch={6} windowSize={9}
        updateCellsBatchingPeriod={32} getItemLayout={getVenueItemLayout}
        showsHorizontalScrollIndicator={false}
        decelerationRate="normal" removeClippedSubviews={false}
        ItemSeparatorComponent={VenueCardSeparator}
        renderItem={renderVenueCard}
      />:null}
    </View>
  </Screen>;
}

const styles=StyleSheet.create({
  page:{paddingTop:spacing.sm,gap:12},
  followedSection:{gap:spacing.sm},
  followedHeading:{alignItems:"center",gap:spacing.sm},
  viewAll:{minHeight:44,alignItems:"center",gap:spacing.xs,paddingHorizontal:spacing.xs},
  followedRow:{gap:spacing.sm,alignItems:"stretch"},
  emptyFollowed:{paddingVertical:spacing.sm},
  inlineError:{flexDirection:"row",alignItems:"center",gap:spacing.sm},
  inlineRetry:{flexDirection:"row",gap:spacing.xs,alignItems:"center",minHeight:44},
  discoveryShortcuts:{gap:spacing.sm},
  discoveryShortcut:{flex:1,minHeight:50,paddingHorizontal:spacing.xs,paddingVertical:spacing.xs,minWidth:0,borderRadius:radius.md,
    borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface,alignItems:"center",gap:6},
  shortcutIcon:{width:32,height:32,borderRadius:16,backgroundColor:colors.primarySoft,alignItems:"center",justifyContent:"center"},
  shortcutCopy:{flex:1,minWidth:0,gap:1},
  discoveryShortcutText:{color:colors.text},
  shortcutHint:{fontSize:10,lineHeight:15},
  searchSection:{gap:spacing.sm,backgroundColor:colors.surface,borderWidth:1,
    borderColor:colors.border,borderRadius:radius.lg,padding:12},
  sectionHeading:{alignItems:"center",gap:spacing.xs,marginBottom:spacing.xs},
  resultsSection:{gap:12},
  resultsHeading:{alignItems:"center",flexWrap:"wrap",gap:spacing.sm},
  resultsTitle:{flexShrink:1},
  resultsCount:{borderRadius:radius.pill,backgroundColor:colors.surfaceMuted,paddingHorizontal:spacing.sm,paddingVertical:spacing.xs},
  resultsToolbar:{alignItems:"center",gap:spacing.sm},
  refreshButton:{width:44,height:44,borderWidth:1,borderColor:colors.border,
    backgroundColor:colors.surface,borderRadius:radius.md,alignItems:"center",justifyContent:"center"},
  mapToggleRow:{flex:1,minWidth:0,gap:3,padding:3,alignItems:"stretch",borderRadius:radius.md,
    backgroundColor:colors.surfaceMuted,borderWidth:1,borderColor:colors.border},
  mapToggleButton:{flex:1,minWidth:0,alignItems:"center",justifyContent:"center",gap:spacing.xs,
    minHeight:44,paddingHorizontal:spacing.xs,paddingVertical:spacing.xs,borderRadius:radius.sm},
  mapToggleSelected:{backgroundColor:colors.primary},
  mapToggleLabel:{flexShrink:1,textAlign:"center"},
  refreshDisabled:{opacity:.45},
  mapSection:{gap:spacing.md},
  mapActions:{alignItems:"center",gap:spacing.sm,flexWrap:"wrap"},
  mapNotice:{flexDirection:"row",alignItems:"center",gap:spacing.sm,
    borderWidth:1,borderColor:colors.border,borderRadius:radius.md,
    padding:spacing.sm,backgroundColor:colors.surfaceMuted},
  mapSelected:{gap:spacing.sm,backgroundColor:colors.surface,borderRadius:radius.lg,
    padding:spacing.sm,borderWidth:1,borderColor:colors.border},
  resultsMessage:{gap:spacing.md,alignItems:"center",padding:spacing.lg},
  historyHeading:{alignItems:"center",paddingHorizontal:spacing.sm,gap:spacing.sm},
  historyClear:{minHeight:44,justifyContent:"center",paddingHorizontal:spacing.xs},
  historyRow:{alignItems:"center",borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border},
  historySelect:{flex:1,minHeight:44,alignItems:"center",gap:spacing.sm,paddingHorizontal:spacing.sm},
  historyRemove:{width:44,minHeight:44,alignItems:"center",justifyContent:"center"},
  suggestionsBox:{backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,
    borderRadius:radius.md,overflow:"hidden"},
  suggestionRow:{alignItems:"center",gap:spacing.sm,minHeight:54,
    paddingHorizontal:spacing.md,paddingVertical:spacing.sm,
    borderBottomWidth:1,borderBottomColor:colors.border},
  primarySearchRow:{gap:spacing.sm,alignItems:"stretch"},
  stackedField:{width:"100%"},
  provinceWidth:{flex:2,minWidth:0},
  searchWidth:{flex:3,minWidth:0},
  selectButton:{minHeight:50,borderWidth:1,borderColor:colors.controlBorder,
    borderRadius:radius.md,backgroundColor:colors.surface,alignItems:"center",paddingHorizontal:spacing.sm,gap:spacing.xs},
  provinceCopy:{flex:1,minWidth:0,paddingVertical:spacing.xs},
  provinceLabel:{fontSize:11,lineHeight:15},
  provinceValue:{fontSize:13,lineHeight:18},
  searchInputShell:{minHeight:50,borderWidth:1,borderColor:colors.controlBorder,borderRadius:radius.md,
    backgroundColor:colors.surface,alignItems:"center",paddingHorizontal:spacing.sm,gap:spacing.xs},
  clearQuery:{width:44,minHeight:44,alignItems:"center",justifyContent:"center"},
  searchInputFocused:{borderColor:colors.primary,backgroundColor:colors.fieldFocused},
  searchInput:{flex:1,minWidth:0,minHeight:48,paddingVertical:spacing.xs,paddingHorizontal:0,color:colors.text,fontSize:13},
  modalRoot:{flex:1,justifyContent:"center",alignItems:"center",padding:spacing.md},
  modalBackdrop:{position:"absolute",top:0,bottom:0,left:0,right:0,
    backgroundColor:"rgba(0,0,0,.55)"},
  provincePanel:{backgroundColor:colors.surface,width:"100%",maxWidth:520,
    maxHeight:"75%",borderRadius:radius.lg,overflow:"hidden"},
  pickerHeader:{minHeight:58,paddingHorizontal:spacing.md,alignItems:"center",
    borderBottomWidth:1,borderBottomColor:colors.border},
  pickerClose:{height:44,width:44,alignItems:"center",justifyContent:"center"},
  provinceOption:{minHeight:49,paddingHorizontal:spacing.lg,paddingVertical:spacing.sm,
    alignItems:"center",borderBottomWidth:1,borderBottomColor:colors.border},
  pressed:{opacity:.8},
});

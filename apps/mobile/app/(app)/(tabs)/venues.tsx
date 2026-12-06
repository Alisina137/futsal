import AsyncStorage from "@react-native-async-storage/async-storage";
import {groupCText} from "../../../src/lib/group-c-text";
import {readSavedVenueFilters,savedVenueFiltersKey} from "../../../src/lib/discovery-preferences";
import Ionicons from "@expo/vector-icons/Ionicons";
import { spacing, colors, radius } from "@leaguekick/design-tokens";
import type { FollowedVenueDto, PublicVenueDto, NearbyVenueDto, VenueSearchSuggestion, VenueDirectoryResult, VenueDirectoryFilters } from "@leaguekick/contracts";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Linking, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { marketingApi, venueApi } from "../../../src/lib/api";
import { FollowedVenueTile } from "../../../src/components/venues/FollowedVenueTile";
import { NearbyVenuesMap } from "../../../src/components/venues/NearbyVenuesMap";
import { NearbyDeviceLocation } from "../../../src/components/venues/NearbyDeviceLocation";
import { useVenueMapLocation, type VenueMapPoint } from "../../../src/components/venues/useVenueMapLocation";
import { VenueResultCard } from "../../../src/components/venues/VenueResultCard";
import { VenueAdvancedFilters,newVenueFilters,venueToday,
  type VenueFilterDraft } from "../../../src/components/venues/VenueAdvancedFilters";
import { AppText } from "../../../src/components/ui/AppText";
import { Card } from "../../../src/components/ui/Card";
import { DataLoadingState } from "../../../src/components/ui/DataLoadingState";
import { Screen } from "../../../src/components/ui/Screen";
import { TextField } from "../../../src/components/ui/TextField";
import { Button } from "../../../src/components/ui/Button";
import { useAuth } from "../../../src/providers/AuthProvider";
import { useLocale } from "../../../src/providers/LocaleProvider";

const MAX_VISIBLE_FOLLOWS=10;
const DEFAULT_PROVINCE="Kabul";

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
  const {session}=useAuth();
  const token=session?.accessToken;
  const {width:windowWidth}=useWindowDimensions();
  const twoColumns=windowWidth>=670;
  const [viewMode,setViewMode]=useState<"list"|"map">("list");
  const [mapSelectedId,setMapSelectedId]=useState<string|null>(null);
  const [mapFailed,setMapFailed]=useState(false);
  const [directionsError,setDirectionsError]=useState(false);
  const defaultPoint=useMemo<VenueMapPoint|null>(()=>{
    const latitude=session?.user.defaultLatitude,longitude=session?.user.defaultLongitude;
    return typeof latitude==="number"&&typeof longitude==="number"&&
      Number.isFinite(latitude)&&Number.isFinite(longitude)&&
      Math.abs(latitude)<=90&&Math.abs(longitude)<=180?{latitude,longitude}:null;
  },[session?.user.defaultLatitude,session?.user.defaultLongitude]);
  const geo=useVenueMapLocation(defaultPoint);
  const activePoint=useRef<VenueMapPoint|null>(null);
  const [query,setQuery]=useState("");
  const [province,setProvince]=useState(DEFAULT_PROVINCE);
  const [provinceOptions,setProvinceOptions]=useState<string[]>([]);
  const [provincePickerOpen,setProvincePickerOpen]=useState(false);
  const [optionsError,setOptionsError]=useState(false);
  const [suggestions,setSuggestions]=useState<VenueSearchSuggestion[]>([]);
  const [suggestionsVisible,setSuggestionsVisible]=useState(false);
  const [venues,setVenues]=useState<PublicVenueDto[]>([]);
  const [metrics,setMetrics]=useState<Record<string,VenueDirectoryResult>>({});
  const [searchSnapshotAt,setSearchSnapshotAt]=useState<string|undefined>();
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState<string|null>(null);
  const [followed,setFollowed]=useState<FollowedVenueDto[]>([]);
  const [followsLoading,setFollowsLoading]=useState(true);
  const [followsError,setFollowsError]=useState<string|null>(null);
  const [followRefresh,setFollowRefresh]=useState(0);
  const [filters,setFilters]=useState<VenueFilterDraft>(newVenueFilters);
  const [filterError,setFilterError]=useState<string|null>(null);
  const filtersRef=useRef<VenueFilterDraft>(filters);
  // Venue/name/location edits wait exactly two seconds; chip selections search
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
  const lastSearchRef=useRef({query:"",province:DEFAULT_PROVINCE,filters});
  const [lastSearch,setLastSearch]=useState({query:"",province:DEFAULT_PROVINCE,filters});

  // Search requests can overlap when filters change quickly. Only the newest
  // response is allowed to replace the visible directory or its loading state.
  const load=useCallback(async(nextQuery:string,nextProvince:string,
    nextFilters:VenueFilterDraft=filtersRef.current)=>{
    const request=++latestRequest.current;
    const activeFilters={...nextFilters};
    lastSearchRef.current={query:nextQuery,province:nextProvince,filters:activeFilters};
    setLastSearch(lastSearchRef.current);
    setLoading(true);setError(null);setFilterError(null);
    const min=activeFilters.minPrice?Number(activeFilters.minPrice):undefined;
    const max=activeFilters.maxPrice?Number(activeFilters.maxPrice):undefined;
    const times:Partial<Pick<VenueDirectoryFilters,"startTime"|"endTime">>=
      activeFilters.period==="morning"?{startTime:"06:00",endTime:"11:59"}:
      activeFilters.period==="afternoon"?{startTime:"12:00",endTime:"17:59"}:
      activeFilters.period==="evening"?{startTime:"18:00",endTime:"23:59"}:
      activeFilters.period==="custom"?{startTime:activeFilters.startTime,endTime:activeFilters.endTime}:{};
    if((min!==undefined&&max!==undefined&&min>max)||
      (activeFilters.period==="custom"&&activeFilters.startTime>activeFilters.endTime)){
      if(latestRequest.current===request){
        setFilterError(t("booking.filter.invalidRange"));setLoading(false);
      }
      return;
    }
    try{
      // Use GPS only after explicit permission; otherwise use actual saved
      // profile coordinates. Never pass a venue map center as user location.
      const location=activePoint.current??defaultPoint??{};
      const result=await venueApi.search({
        date:activeFilters.date,
        ...(nextQuery.trim()?{q:nextQuery.trim()}:{}),
        ...(nextProvince?{province:nextProvince}:{}),
        ...times,
        ...(min!==undefined?{minPriceAfn:min}:{}),
        ...(max!==undefined?{maxPriceAfn:max}:{}),
        availableOnly:activeFilters.availableOnly,sort:activeFilters.sort,...location,
      });
      if(latestRequest.current===request){
        setVenues(result.results.map(x=>x.venue));
        setMetrics(Object.fromEntries(result.results.map(x=>[x.venue.id,x])));
        setSearchSnapshotAt(result.generatedAt);
        setMapSelectedId(null);setDirectionsError(false);
      }
    }catch{
      if(latestRequest.current===request)setError(t("booking.loadVenuesError"));
    }finally{
      if(latestRequest.current===request)setLoading(false);
    }
  },[t,defaultPoint]);



  // A successful foreground-only location lookup also updates distance sorting
  // for the exact same applied query, date and price filters.
  useEffect(()=>{
    if(!geo.point)return;
    activePoint.current=geo.point;
    const {query:activeQuery,filters:applied}=lastSearchRef.current;
    // "Use my location" means discover nearest across provinces, while
    // retaining the same chosen date/time/price and availability filters.
    const sorted={...applied,sort:"nearest" as const};
    filtersRef.current=sorted;setFilters(sorted);setProvince("");
    void load(activeQuery,"",sorted);
  },[geo.point,load]);

  // Screen state remains mounted while opening a venue profile. Refresh real
  // results on return without resetting the selected province/query or scroll.
  const initialFocus=useRef(true);
  useFocusEffect(useCallback(()=>{
    if(quick==="tonight"&&searchNonce&&handledQuick.current!==searchNonce){
      handledQuick.current=searchNonce;initialFocus.current=false;cancelScheduledSearch();
      const next:VenueFilterDraft={...newVenueFilters(),period:"evening",availableOnly:true,sort:"availableSoonest"};
      filtersRef.current=next;setFilters(next);setQuery("");setProvince(DEFAULT_PROVINCE);
      setSuggestionsVisible(false);setSuggestions([]);void load("",DEFAULT_PROVINCE,next);return;
    }
    if(initialFocus.current){initialFocus.current=false;void load("",DEFAULT_PROVINCE);return;}
    const {query:activeQuery,province:activeProvince,filters:applied}=lastSearchRef.current;
    const updated=applied.date<venueToday()?{...applied,date:venueToday()}:applied;
    if(updated!==applied){filtersRef.current=updated;setFilters(updated);}
    void load(activeQuery,activeProvince,updated);
  },[load,quick,searchNonce,cancelScheduledSearch]));

  // Provinces are provided by subscribed, currently discoverable venue pages;
  // never maintain an outdated hard-coded Afghanistan province list.
  useFocusEffect(useCallback(()=>{
    let active=true;
    void venueApi.discovery().then(result=>{
      if(active){setProvinceOptions(result.provinces);setOptionsError(false);}
    }).catch(()=>{if(active)setOptionsError(true);});
    return ()=>{active=false;};
  },[]));

  // Debounced, server-backed suggestions. Cancel older requests on every edit
  // so that slower responses cannot overwrite suggestions for newer text.
  useEffect(()=>{
    if(!suggestionsVisible||!query.trim()){
      setSuggestions([]);
      return;
    }
    let active=true;
    const timer=setTimeout(()=>{
      void venueApi.discovery({q:query.trim(),...(province?{province}:{})})
        .then(result=>{if(active)setSuggestions(result.suggestions);})
        .catch(()=>{if(active)setSuggestions([]);});
    },260);
    return ()=>{active=false;clearTimeout(timer);};
  },[query,province,suggestionsVisible]);

  function applySearch(nextQuery=query,nextProvince=province,
    nextFilters:VenueFilterDraft=filtersRef.current){
    cancelScheduledSearch();
    setSuggestionsVisible(false);
    setSuggestions([]);
    void load(nextQuery,nextProvince,nextFilters);
  }

  function changeVenueQuery(nextQuery:string){
    setQuery(nextQuery);
    setSuggestionsVisible(true);
    setSuggestions([]);
    cancelScheduledSearch();
    // A previous search for older text must not replace newer typed criteria.
    ++latestRequest.current;
    setLoading(false);
    setError(null);
    nameSearchTimer.current=setTimeout(()=>{
      nameSearchTimer.current=null;
      applySearch(nextQuery,province,filtersRef.current);
    },2000);
  }

  function selectSuggestion(suggestion:VenueSearchSuggestion){
    setQuery(suggestion.query);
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
    void marketingApi.followedVenues(token).then(({venues:next})=>{
      if(active)setFollowed(next);
    }).catch(()=>{
      if(active)setFollowsError(t("booking.followedLoadError"));
    }).finally(()=>{
      if(active)setFollowsLoading(false);
    });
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
  const center=geo.point??defaultPoint??(mappedVenues[0]?
    {latitude:mappedVenues[0].latitude,longitude:mappedVenues[0].longitude}:null);
  const mapSelected=venues.find(venue=>venue.id===mapSelectedId);
  async function openDirections(latitude:number,longitude:number){
    setDirectionsError(false);
    try{
      await Linking.openURL("https://www.google.com/maps/dir/?api=1&destination="+
        encodeURIComponent(latitude+","+longitude));
    }catch{setDirectionsError(true);}
  }

  const preview=followed.slice(0,MAX_VISIBLE_FOLLOWS);
  const additionalCount=followed.length-MAX_VISIBLE_FOLLOWS;

  async function saveFilters(){
    if(!session)return;
    try{await AsyncStorage.setItem(savedVenueFiltersKey(session.user.id),JSON.stringify({province,filters:filtersRef.current}));setSavedNotice(copy.savedFilters);}
    catch{setSavedNotice(t("common.retry"));}
  }
  async function restoreFilters(){
    if(!session)return;
    try{const raw=await AsyncStorage.getItem(savedVenueFiltersKey(session.user.id));const saved=readSavedVenueFilters(raw,venueToday());
      if(!saved){setSavedNotice(copy.noResults);return;}
      filtersRef.current=saved.filters;setFilters(saved.filters);setProvince(saved.province);setSavedNotice(null);applySearch(query,saved.province,saved.filters);
    }catch{setSavedNotice(t("common.retry"));}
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
    // Today/Tomorrow/selected calendar day, Any/Morning/Afternoon/Evening,
    // availability switches and sort chips should refilter with one tap.
    // Price TextInput edits coalesce rather than querying on every digit.
    const priceChanged=next.minPrice!==previous.minPrice||next.maxPrice!==previous.maxPrice;
    if(priceChanged){
      cancelScheduledSearch();
      ++latestRequest.current;
      setLoading(false);
      priceSearchTimer.current=setTimeout(()=>{
        priceSearchTimer.current=null;
        applySearch(query,province,next);
      },500);
    }else{
      applySearch(query,province,next);
    }
  }

  return <Screen showHeader publicNav style={styles.page}>
    <View testID="venue-followed-strip" style={styles.followedSection}>
      <View style={[styles.followedHeading,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <Ionicons name="heart-circle-outline" size={21} color={colors.primary}/>
        <AppText weight="bold" style={{flex:1}}>{t("booking.followedVenues")}</AppText>
      </View>

      {followsLoading?<DataLoadingState variant="list" minHeight={120}/>:null}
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

      {!followsLoading&&followed.length>0?<ScrollView
        testID="venue-followed-carousel"
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.followedRow,{flexDirection:isRTL?"row-reverse":"row"}]}
      >
        {preview.map(venue=><FollowedVenueTile key={venue.id} venue={venue}/>)}
        {additionalCount>0?<Pressable
          testID="venue-followed-show-more"
          accessibilityRole="button"
          accessibilityLabel={t("booking.followedShowMore")}
          onPress={()=>router.push("/venues/following")}
          style={({pressed})=>[styles.showMore,pressed&&styles.pressed]}
        >
          <View style={styles.showMoreIcon}><Ionicons name={isRTL?"arrow-back":"arrow-forward"} size={26} color={colors.primary}/></View>
          <AppText weight="semibold" variant="caption" numberOfLines={2} style={styles.showMoreLabel}>
            {t("booking.followedShowMore")}
          </AppText>
          <AppText variant="caption" muted>+{additionalCount}</AppText>
        </Pressable>:null}
      </ScrollView>:null}
      <View testID="venue-divider-shortcuts" accessible={false} style={{height:StyleSheet.hairlineWidth,backgroundColor:colors.border,opacity:0.65}}/>
      <View testID="venue-discovery-shortcuts" style={[styles.discoveryShortcuts,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <Pressable testID="venue-most-followed-button" accessibilityRole="button"
          accessibilityLabel={t("booking.mostFollowed")}
          onPress={()=>router.push("/venues/popular")}
          style={({pressed})=>[styles.discoveryShortcut,pressed&&styles.pressed]}>
          <Ionicons name="trending-up-outline" size={20} color={colors.primary}/>
          <AppText variant="caption" weight="semibold" numberOfLines={2} style={styles.discoveryShortcutText}>
            {t("booking.mostFollowed")}
          </AppText>
        </Pressable>
        <Pressable testID="venue-nearby-button" accessibilityRole="button"
          accessibilityLabel={t("booking.venuesNearby")}
          onPress={()=>router.push("/venues/nearby")}
          style={({pressed})=>[styles.discoveryShortcut,pressed&&styles.pressed]}>
          <Ionicons name="navigate-outline" size={20} color={colors.primary}/>
          <AppText variant="caption" weight="semibold" numberOfLines={2} style={styles.discoveryShortcutText}>
            {t("booking.venuesNearby")}
          </AppText>
        </Pressable>
      </View>
    </View>

    <View testID="venue-divider-search-panel" accessible={false} style={{height:StyleSheet.hairlineWidth,backgroundColor:colors.border,opacity:0.65}}/>
    <View testID="venue-search-panel" style={styles.searchSection}>
      <View style={[styles.sectionHeading,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <Ionicons name="options-outline" size={21} color={colors.primary}/>
        <AppText weight="bold" style={{flex:1}}>{t("booking.search")}</AppText>
      </View>
      <View style={styles.selectField}>
        <AppText weight="medium">{t("booking.provinceFilter")}</AppText>
        <Pressable testID="venue-province-select" accessibilityRole="button"
          accessibilityLabel={t("booking.provinceFilter")}
          accessibilityHint={t("booking.chooseProvince")}
          accessibilityState={{expanded:provincePickerOpen}}
          onPress={()=>setProvincePickerOpen(true)}
          style={[styles.selectButton,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <Ionicons name="location-outline" size={19} color={colors.primary}/>
          <AppText style={{flex:1}} weight="medium" numberOfLines={1}>
            {province||t("booking.allProvinces")}
          </AppText>
          <Ionicons name="chevron-down" size={19} color={colors.textMuted}/>
        </Pressable>
        {optionsError?<AppText variant="caption" style={{color:colors.danger}}>{t("booking.provinceOptionsError")}</AppText>:null}
      </View>


      <TextField
        testID="venue-name-location-search"
        label={t("booking.venueNameLocation")}
        placeholder={t("booking.searchVenuePlaceholder")}
        value={query}
        maxLength={120}
        autoCorrect={false}
        returnKeyType="search"
        onFocus={()=>setSuggestionsVisible(true)}
        onSubmitEditing={()=>applySearch()}
        onChangeText={changeVenueQuery}
      />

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


      <VenueAdvancedFilters value={filters} onChange={editFilters}
        hasSavedLocation={typeof session?.user.defaultLatitude==="number"&&
          typeof session?.user.defaultLongitude==="number"} error={filterError}/>
      {session?<View style={{flexDirection:isRTL?"row-reverse":"row",flexWrap:"wrap",gap:spacing.sm}}>
        <Button variant="secondary" style={{flexGrow:1,flexBasis:140}} label={copy.saveFilters} onPress={()=>void saveFilters()}/>
        <Button variant="secondary" style={{flexGrow:1,flexBasis:140}} label={copy.restoreFilters} onPress={()=>void restoreFilters()}/>
      </View>:null}
      {savedNotice?<AppText muted variant="caption" accessibilityLiveRegion="polite">{savedNotice}</AppText>:null}
      <Button label={t("booking.search")} onPress={()=>applySearch()} loading={loading}/>
    </View>

    <Modal visible={provincePickerOpen} transparent animationType="fade"
      onRequestClose={()=>setProvincePickerOpen(false)}>
      <View style={styles.modalRoot}>
        <Pressable style={styles.modalBackdrop} accessibilityRole="button"
          accessibilityLabel={t("common.cancel")} onPress={()=>setProvincePickerOpen(false)}/>
        <View style={styles.provincePanel}>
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

    <View testID="venue-divider-results-section" accessible={false} style={{height:StyleSheet.hairlineWidth,backgroundColor:colors.border,opacity:0.65}}/>
    <View testID="venue-results-section" style={styles.resultsSection}>
      <View style={[styles.resultsHeading,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <View style={styles.resultsIdentity}>
          <AppText variant="bodyLarge" weight="bold">{t("booking.resultsHeading")}</AppText>
          {!loading&&!error?<AppText variant="caption" muted>
            {t("booking.resultsCount",{count:venues.length})}
          </AppText>:null}
        </View>
        <Pressable testID="venue-refresh-results" accessibilityRole="button"
          accessibilityLabel={t("common.retry")} disabled={loading}
          onPress={()=>applySearch(query,province,filtersRef.current)}
          style={({pressed})=>[styles.refreshButton,pressed&&styles.pressed]}>
          <Ionicons name="refresh-outline" color={colors.primary} size={21}/>
        </Pressable>
      </View>
      <View testID="venue-list-map-toggle" style={[styles.mapToggleRow,
        {flexDirection:isRTL?"row-reverse":"row"}]}>
        {(["list","map"] as const).map(mode=><Pressable key={mode}
          testID={`venue-view-${mode}`} accessibilityRole="tab"
          accessibilityState={{selected:viewMode===mode}}
          onPress={()=>{setViewMode(mode);setDirectionsError(false);}}
          style={[styles.mapToggleButton,viewMode===mode&&styles.mapToggleSelected]}>
          <Ionicons name={mode==="map"?"map-outline":"list-outline"} size={17}
            color={viewMode===mode?"#FFFFFF":colors.primary}/>
          <AppText variant="caption" weight="bold"
            style={{color:viewMode===mode?"#FFFFFF":colors.primary}}>
            {t(mode==="map"?"booking.mapView":"booking.listView")}
          </AppText>
        </Pressable>)}
      </View>
      {error?<Card style={styles.resultsMessage}>
        <Ionicons name="cloud-offline-outline" size={28} color={colors.danger}/>
        <AppText style={{color:colors.danger}}>{error}</AppText>
        <Button label={t("common.retry")} onPress={()=>applySearch(query,province,filtersRef.current)}/>
      </Card>:null}
      {loading?<DataLoadingState variant="list" minHeight={370}/>:null}
      {!loading&&!error&&venues.length===0?<Card style={styles.resultsMessage}>
        <Ionicons name="search-outline" size={30} color={colors.primary}/>
        <AppText weight="medium" style={{textAlign:"center"}}>{t("booking.noVenues")}</AppText>
        <Button variant="secondary" label={t("booking.resetSearch")} onPress={resetSearch}/>
      </Card>:null}
      {!loading&&!error&&viewMode==="map"?<View testID="venue-directory-map"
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
        {(geo.state==="asking"||geo.state==="locating")?<View style={styles.mapNotice}>
          <Ionicons name="navigate-circle-outline" size={21} color={colors.primary}/>
          <AppText variant="caption" muted style={{flex:1}}>{t("booking.nearbyLocating")}</AppText>
        </View>:null}
        {geo.state==="locating"?<NearbyDeviceLocation key={geo.attempt}
          onLocation={geo.onLocation} onError={geo.onError}/>:null}
        {(geo.state==="denied"||geo.state==="timeout")?<View style={styles.mapNotice}>
          <AppText variant="caption" style={{color:colors.danger,flex:1}}>
            {t(geo.state==="denied"?"booking.nearbyPermissionDenied":"booking.nearbyTimeout")}
          </AppText>
          <Button variant="secondary" label={t("booking.setDefaultLocation")}
            onPress={()=>router.push("/profile/account")}/>
        </View>:null}
        {(geo.source==="default"||(defaultPoint&&!geo.point))?<AppText variant="caption" muted>
          {t("booking.mapProfilePosition")}
        </AppText>:null}
        {mappedVenues.length===0||!center?<Card style={styles.resultsMessage}>
          <Ionicons name="location-outline" size={26} color={colors.textMuted}/>
          <AppText muted style={{textAlign:"center"}}>{t("booking.mapNoPins")}</AppText>
          <Button variant="secondary" label={t("booking.listView")}
            onPress={()=>setViewMode("list")}/>
        </Card>:<>
          <NearbyVenuesMap position={center} venues={mappedVenues}
            maxPins={25} showOrigin={Boolean(geo.point||defaultPoint)}
            onSelect={id=>{setMapSelectedId(id);setDirectionsError(false);}}
            onFailed={()=>setMapFailed(true)} onReady={()=>setMapFailed(false)}/>
          {mapFailed?<View style={styles.mapNotice}>
            <AppText variant="caption" style={{color:colors.danger,flex:1}}>
              {t("booking.nearbyMapUnavailable")}
            </AppText>
            <Button variant="secondary" label={t("booking.listView")}
              onPress={()=>setViewMode("list")}/>
          </View>:<AppText variant="caption" muted>{t("booking.nearbySelectPin")}</AppText>}
          {mappedVenues.length>25?<AppText variant="caption" muted>
            {t("booking.mapPinLimit")}
          </AppText>:null}
          {mapSelected?<View testID="venue-map-selected-card" style={styles.mapSelected}>
            <VenueResultCard id={mapSelected.id} name={mapSelected.name}
              city={mapSelected.city} province={mapSelected.province}
              imageUrl={mapSelected.pageCoverImageUrl??mapSelected.pageProfileImageUrl}
              onlineBookingEnabled={mapSelected.onlineBookingEnabled}
              availableCount={metrics[mapSelected.id]?.availableCount}
              lowestPriceAfn={metrics[mapSelected.id]?.lowestPriceAfn}
              distanceKm={metrics[mapSelected.id]?.distanceKm}
              nextSlots={metrics[mapSelected.id]?.nextSlots}
              availabilityDate={lastSearch.filters.date} timeZone={mapSelected.timezone}
              snapshotAt={searchSnapshotAt}
              onRefreshResults={()=>{
                const current=lastSearchRef.current;
                void load(current.query,current.province,current.filters);
              }}/>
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
      {!loading&&!error&&viewMode==="list"?<View testID="venue-results-grid" style={[styles.resultsGrid,{flexDirection:isRTL?"row-reverse":"row"}]}>
        {venues.map(venue=><VenueResultCard
          key={venue.id}
          id={venue.id}
          name={venue.name}
          city={venue.city}
          province={venue.province}
          imageUrl={venue.pageCoverImageUrl??venue.pageProfileImageUrl}
          onlineBookingEnabled={venue.onlineBookingEnabled}
          availableCount={metrics[venue.id]?.availableCount}
          lowestPriceAfn={metrics[venue.id]?.lowestPriceAfn}
          distanceKm={metrics[venue.id]?.distanceKm}
          nextSlots={metrics[venue.id]?.nextSlots}
          availabilityDate={lastSearch.filters.date}
          timeZone={venue.timezone}
          snapshotAt={searchSnapshotAt}
          onRefreshResults={()=>{
            const {query:activeQuery,province:activeProvince,filters:activeFilters}=lastSearchRef.current;
            void load(activeQuery,activeProvince,activeFilters);
          }}
          twoColumn={twoColumns}
        />)}
      </View>:null}
    </View>
  </Screen>;
}

const styles=StyleSheet.create({
  page:{paddingTop:spacing.sm,gap:spacing.md},
  followedSection:{gap:spacing.sm,backgroundColor:colors.surface,borderRadius:radius.lg,
    paddingVertical:spacing.md,paddingHorizontal:spacing.sm,borderWidth:1,borderColor:colors.border},
  followedHeading:{alignItems:"center",gap:spacing.xs,paddingHorizontal:spacing.sm},
  followedRow:{gap:spacing.sm,paddingHorizontal:spacing.xs,paddingVertical:spacing.xs,alignItems:"stretch"},
  emptyFollowed:{paddingHorizontal:spacing.sm,paddingVertical:spacing.md},
  showMore:{width:148,minHeight:208,borderWidth:1,borderColor:colors.border,borderRadius:radius.md,
    backgroundColor:colors.primarySoft,alignItems:"center",justifyContent:"center",
    paddingVertical:spacing.sm,paddingHorizontal:spacing.xs,gap:spacing.xs},
  showMoreIcon:{width:54,height:54,borderRadius:27,backgroundColor:colors.surface,alignItems:"center",justifyContent:"center"},
  showMoreLabel:{textAlign:"center",color:colors.primary,width:"100%"},
  inlineError:{flexDirection:"row",alignItems:"center",gap:spacing.sm,paddingHorizontal:spacing.sm},
  inlineRetry:{flexDirection:"row",gap:spacing.xs,alignItems:"center",minHeight:44},
  discoveryShortcuts:{gap:spacing.sm,marginTop:spacing.xs},
  discoveryShortcut:{
    flex:1,minHeight:50,paddingHorizontal:spacing.xs,paddingVertical:spacing.xs,
    borderRadius:radius.md,borderWidth:1,borderColor:colors.primary,
    backgroundColor:colors.primarySoft,flexDirection:"row",
    alignItems:"center",justifyContent:"center",gap:6,
  },
  discoveryShortcutText:{color:colors.primary,textAlign:"center",flexShrink:1},
  searchSection:{gap:spacing.sm,backgroundColor:colors.surface,borderWidth:1,
    borderColor:colors.border,borderRadius:radius.lg,padding:spacing.md},
  sectionHeading:{alignItems:"center",gap:spacing.xs,marginBottom:spacing.xs},
  resultsSection:{gap:spacing.md},
  resultsHeading:{alignItems:"center",justifyContent:"space-between",gap:spacing.sm},
  resultsIdentity:{flex:1,gap:2},
  refreshButton:{width:44,height:44,borderWidth:1,borderColor:colors.border,
    backgroundColor:colors.surface,borderRadius:radius.md,alignItems:"center",justifyContent:"center"},
  resultsGrid:{flexWrap:"wrap",gap:spacing.sm,alignItems:"stretch"},
  mapToggleRow:{gap:spacing.sm,alignItems:"center",alignSelf:"flex-start"},
  mapToggleButton:{flexDirection:"row",alignItems:"center",gap:spacing.xs,
    minHeight:44,paddingHorizontal:spacing.md,borderRadius:radius.md,
    borderWidth:1,borderColor:colors.primary,backgroundColor:colors.surface},
  mapToggleSelected:{backgroundColor:colors.primary},
  mapSection:{gap:spacing.md},
  mapActions:{alignItems:"center",gap:spacing.sm,flexWrap:"wrap"},
  mapNotice:{flexDirection:"row",alignItems:"center",gap:spacing.sm,
    borderWidth:1,borderColor:colors.border,borderRadius:radius.md,
    padding:spacing.sm,backgroundColor:colors.surfaceMuted},
  mapSelected:{gap:spacing.sm,backgroundColor:colors.surface,borderRadius:radius.lg,
    padding:spacing.sm,borderWidth:1,borderColor:colors.border},
  resultsMessage:{gap:spacing.md,alignItems:"center",padding:spacing.lg},
  suggestionsBox:{backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,
    borderRadius:radius.md,overflow:"hidden"},
  suggestionRow:{alignItems:"center",gap:spacing.sm,minHeight:54,
    paddingHorizontal:spacing.md,paddingVertical:spacing.sm,
    borderBottomWidth:1,borderBottomColor:colors.border},
  selectField:{gap:spacing.sm},
  selectButton:{minHeight:51,borderWidth:1,borderColor:colors.border,
    borderRadius:radius.md,backgroundColor:colors.surface,
    alignItems:"center",paddingHorizontal:spacing.md,gap:spacing.sm},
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

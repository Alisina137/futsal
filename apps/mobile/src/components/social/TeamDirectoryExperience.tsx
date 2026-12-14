import {Platform} from "react-native";
import {useNavigationViewState} from "../../hooks/useNavigationViewState";
import {useBackOverlay} from "../../hooks/useSmartBackGuard";
import {useDirectoryBackScroll} from "../../hooks/useDirectoryBackScroll";
import {usePublicCacheRevalidation} from "../../hooks/usePublicCacheRevalidation";
import {dashboardSameData} from "../../lib/api-cache";
import {refreshDirectoryWindow} from "../../lib/directory-refresh";
import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import type {TeamDiscoveryItem,TeamDiscoveryQuery,TeamDiscoveryResponse} from "@leaguekick/contracts";
import {router,useFocusEffect} from "expo-router";
import {useCallback,useEffect,useRef,useState} from "react";
import {FlatList,Pressable,ScrollView,StyleSheet,TextInput,View,useWindowDimensions} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {layout,typography} from "@leaguekick/design-tokens";
import {teamApi} from "../../lib/api";
import {useAuth} from "../../providers/AuthProvider";
import {useLocale} from "../../providers/LocaleProvider";
import {useNetwork} from "../../providers/NetworkProvider";
import {mergeTeamPage,validTeamPage,phase36Copy} from "../../lib/team-directory-phase36";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {Card} from "../ui/Card";
import {DataLoadingState} from "../ui/DataLoadingState";
import {AppHeader} from "../ui/AppHeader";
import {PublicTopNavigation} from "../ui/PublicTopNavigation";
import {pagePadding} from "../../lib/responsive-layout";
import {TeamDirectoryCard,TeamFollowedTile,TeamCardSkeleton} from "./TeamDirectoryCard";
import {DirectoryFilterSelect} from "./DirectoryFilterSelect";

type Mode="directory"|"popular"|"following"|"mine";
const emptyFacets:TeamDiscoveryResponse["facets"]={provinces:[],cities:[],districts:[]};
const defaults:TeamDiscoveryQuery={
  q:"",province:"",city:"",district:"",searchBy:"name",sort:"recommended",scope:"all",page:1,limit:20,
};
const open=(id:string)=>router.push({pathname:"/teams/[teamId]",params:{teamId:id}});

export function TeamDirectoryExperience({mode}:{mode:Mode}){
  const {session}=useAuth();
  return <DirectoryContent key={(session?.user.id??"anonymous")+":"+(session?.accessToken??"anonymous")+":"+mode} mode={mode}/>;
}
function DirectoryContent({mode}:{mode:Mode}){
  const {session}=useAuth();
  const {t,isRTL,language}=useLocale();const c=phase36Copy[language];
  const {isOnline,hasResolved,reconnectVersion,apiReconnectVersion}=useNetwork();
  const {width:windowWidth,fontScale}=useWindowDimensions();
  const twoColumns=windowWidth>=720&&fontScale<=1.3;
  const compactFilters=windowWidth>=340&&fontScale<=1.3;
  const token=session?.accessToken;
  const canRequestTeamJoin=session?.user.emailVerified===true&&session.user.roles.length===0;
  const [teams,setTeams]=useState<TeamDiscoveryItem[]>([]);
  const [followed,setFollowed]=useState<TeamDiscoveryItem[]>([]);
  const [followedTotal,setFollowedTotal]=useState(0);
  const [facets,setFacets]=useState(emptyFacets);
  const [total,setTotal]=useState(0);
  const [hasMore,setHasMore]=useState(false);
  const [currentPage,setCurrentPage]=useState(1);
  const [rememberedPage,setRememberedPage]=useNavigationViewState("/teams/:"+mode,"page",1);
  const pageRef=useRef(rememberedPage);
  const restoring=useRef(false);
  const [loading,setLoading]=useState(true);
  const [loadingMore,setLoadingMore]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const [retry,setRetry]=useState(0);
  const [joiningId,setJoiningId]=useState<string|null>(null);
  const [province,setProvince]=useNavigationViewState("/teams/:"+mode,"province","");
  const [sort,setSort]=useNavigationViewState<TeamDiscoveryQuery["sort"]>("/teams/:"+mode,"sort","recommended");
  const [query,setQuery]=useNavigationViewState("/teams/:"+mode,"query","");
  const [search,setSearch]=useNavigationViewState("/teams/:"+mode,"search","");
  const [suggestions,setSuggestions]=useState<TeamDiscoveryItem[]>([]);
  const [suggestionsOpen,setSuggestionsOpen]=useState(false);
  useBackOverlay(suggestionsOpen,()=>{setSuggestionsOpen(false);setSuggestions([]);});
  const applied=useRef<TeamDiscoveryQuery>({...defaults,q:search,province,sort});
  const requestId=useRef(0);
  const resultsAbort=useRef<AbortController|null>(null),followAbort=useRef<AbortController|null>(null);
  const writeLock=useRef(false),active=useRef(false),pagingLock=useRef(false);
  const [railState,setRailState]=useState<"loading"|"ready"|"error">("loading");
  const [pageError,setPageError]=useState(false),[actionError,setActionError]=useState<string|null>(null);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const listRef=useRef<FlatList<TeamDiscoveryItem>>(null);

  const modeScope=mode==="popular"?"popular":mode==="following"?"following":
    mode==="mine"?"mine":"all";
  function clearTimer(){
    if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}
  }

  const load=useCallback(async(filters:TeamDiscoveryQuery,page=1,append=false)=>{
    if(append&&pagingLock.current)return;
    pagingLock.current=append;
    resultsAbort.current?.abort();
    const id=++requestId.current;
    if(!token||!isOnline||!hasResolved){pagingLock.current=false;setLoading(false);setLoadingMore(false);setTeams([]);setTotal(0);setHasMore(false);return;}
    const controller=new AbortController();resultsAbort.current=controller;
    setPageError(false);
    if(append)setLoadingMore(true);
    else{setLoading(true);setLoadingMore(false);setError(null);setHasMore(false);}
    try{
      const result=await teamApi.discover(token,{...filters,scope:modeScope,page},controller.signal);
      if(requestId.current!==id)return;
      if(controller.signal.aborted||!validTeamPage(result,page,filters.limit))throw Error("DIRECTORY_PAGE_MISMATCH");
      setTeams(previous=>append?mergeTeamPage(previous,result.teams):dashboardSameData(previous,result.teams));
      setTotal(result.total);setHasMore(result.hasMore);setCurrentPage(page);if(!restoring.current){pageRef.current=page;setRememberedPage(page);}
      setFacets(result.facets);
    }catch{
      if(requestId.current===id&&!controller.signal.aborted){if(append)setPageError(true);else setError(t("teams.directoryLoadError"));}
    }finally{
      if(requestId.current===id){pagingLock.current=false;setLoading(false);setLoadingMore(false);}
    }
  },[token,modeScope,t,isOnline,hasResolved]);

  const loadFollowed=useCallback(async()=>{
    followAbort.current?.abort();setFollowed([]);setFollowedTotal(0);
    if(!token||!isOnline||!hasResolved){setRailState("error");return;}
    const controller=new AbortController();followAbort.current=controller;setRailState("loading");
    try{
      const response=await teamApi.discover(token,{...defaults,scope:"following",limit:11},controller.signal);
      if(controller.signal.aborted)return;
      if(!validTeamPage(response,1,11))throw Error("DIRECTORY_PAGE_MISMATCH");
      setFollowed(response.teams);setFollowedTotal(response.total);setRailState("ready");
    }catch{if(!controller.signal.aborted)setRailState("error");}
  },[token,isOnline,hasResolved]);

  const [restoreVersion,setRestoreVersion]=useState(0);
  const scrollState=useDirectoryBackScroll("/teams/:"+mode,listRef,restoreVersion,restoring);
  useFocusEffect(useCallback(()=>{
    active.current=true;pagingLock.current=false;
    const activeFilters=applied.current;
    let live=true;const target=Platform.OS==="android"?Math.max(1,Math.min(8,pageRef.current)):1;restoring.current=true;
    // Fetch the complete previously viewed window together, rather than replacing
    // page one and replaying every page serially. Membership results stay live.
    const refreshId=++requestId.current;
    resultsAbort.current?.abort();const controller=new AbortController();resultsAbort.current=controller;
    const valid=()=>live&&restoring.current&&active.current&&requestId.current===refreshId&&!controller.signal.aborted;
    setLoading(true);setError(null);setPageError(false);setLoadingMore(false);setHasMore(false);
    void (async()=>{try{
      if(!token||!isOnline||!hasResolved){if(valid()){setTeams([]);setTotal(0);setHasMore(false);}return;}
      const result=await refreshDirectoryWindow(target,async page=>{
        const r=await teamApi.discover(token,{...activeFilters,scope:modeScope,page},controller.signal);
        if(!validTeamPage(r,page,activeFilters.limit))throw Error("DIRECTORY_PAGE_MISMATCH");return r;
      },r=>r.teams,r=>r.id,valid);
      if(!result||!valid())return;
      const first=result.pages[0]!,last=result.pages[result.pages.length-1]!;
      setTeams(previous=>dashboardSameData(previous,result.items));setTotal(first.total);setFacets(first.facets);setHasMore(last.hasMore);
      setCurrentPage(last.page);pageRef.current=last.page;setRememberedPage(last.page);
    }catch{if(valid()){setTeams([]);setError(t("teams.directoryLoadError"));}}
    finally{if(valid()){restoring.current=false;setLoading(false);setRestoreVersion(v=>v+1);}}})();
    if(mode==="directory")void loadFollowed();
    return()=>{live=false;restoring.current=false;active.current=false;clearTimer();++requestId.current;resultsAbort.current?.abort();followAbort.current?.abort();};
  },[loadFollowed,mode,modeScope,token,isOnline,hasResolved,t,retry,reconnectVersion,apiReconnectVersion,setRememberedPage]));

  usePublicCacheRevalidation(token?"/api/v1/teams":null,90_000,async()=>{
    if(!active.current||currentPage!==1||restoring.current||writeLock.current||pagingLock.current||loading||loadingMore||timer.current!==null||suggestionsOpen)return;
    // Membership-bearing records still require a live authorization check.
    await Promise.all([load(applied.current,1),mode==="directory"?loadFollowed():Promise.resolve()]);
  });
  useEffect(()=>()=>{
    clearTimer();
    ++requestId.current;
  },[]);

  // Suggestions are also server filtered; their 300 ms debounce is separate
  // from the 450 ms results debounce and stale suggestions are ignored.
  useEffect(()=>{
    if(mode!=="directory"||!token||!isOnline||!hasResolved||!suggestionsOpen||!query.trim()){
      setSuggestions([]);return;
    }
    const controller=new AbortController();let active=true;
    const work=setTimeout(()=>{
      const filters={...applied.current,q:query.trim(),page:1,limit:8,scope:"all" as const};
      void teamApi.discover(token,filters,controller.signal).then(response=>{
        if(active&&validTeamPage(response,1,8))setSuggestions(response.teams);
      }).catch(()=>{if(active)setSuggestions([]);});
    },300);
    return()=>{active=false;controller.abort();clearTimeout(work);};
  },[mode,token,query,province,suggestionsOpen,isOnline,hasResolved]);

  function apply(next:TeamDiscoveryQuery){
    pageRef.current=1;setRememberedPage(1);restoring.current=false;scrollState.reset();
    clearTimer();setSuggestionsOpen(false);setSuggestions([]);
    applied.current={...next,scope:"all",page:1};
    setSearch(next.q);
    void load(applied.current,1);
  }
  function submit(value=query){
    apply({...applied.current,q:value.trim()});
  }
  function typing(text:string){
    setQuery(text);setSuggestionsOpen(true);setSuggestions([]);
    clearTimer();
    // Old results cannot overwrite a newer input while the debounce runs.
    ++requestId.current;resultsAbort.current?.abort();setLoading(true);setLoadingMore(false);setHasMore(false);setPageError(false);setError(null);
    timer.current=setTimeout(()=>{
      timer.current=null;submit(text);
    },450);
  }
  function provinceSelected(value:string){
    setProvince(value);
    apply({...applied.current,province:value,city:"",district:"",q:query.trim()});
  }
  function sortSelected(value:TeamDiscoveryQuery["sort"]){
    setSort(value);
    apply({...applied.current,sort:value,q:query.trim()});
  }
  function clearFilters(){
    setProvince("");setSort("recommended");setQuery("");
    apply({...defaults});
  }
  async function cancel(id:string){
    if(!token||!isOnline||!hasResolved||writeLock.current||joiningId)return;
    writeLock.current=true;setJoiningId(id);setActionError(null);
    try{
      await teamApi.cancelJoin(token,id);
      if(active.current){void load(applied.current,1);if(mode==="directory")void loadFollowed();}
    }catch{
      if(active.current){setActionError(t("teams.phase4.cancelRequestError"));void load(applied.current,1);if(mode==="directory")void loadFollowed();}
    }finally{writeLock.current=false;setJoiningId(null);}
  }
  async function join(id:string){
    if(!token||!isOnline||!hasResolved||writeLock.current||joiningId||!canRequestTeamJoin)return;
    writeLock.current=true;setJoiningId(id);setActionError(null);
    try{
      await teamApi.requestJoin(token,id);
      if(active.current){void load(applied.current,1);if(mode==="directory")void loadFollowed();}
    }catch{if(active.current){setActionError(t("teams.joinRequestError"));void load(applied.current,1);if(mode==="directory")void loadFollowed();}}
    finally{writeLock.current=false;setJoiningId(null);}
  }
  function action(team:TeamDiscoveryItem){
    return team.myMembershipRole?{
      label:t("teams.alreadyMemberSelf"),disabled:true,
      status:t(`teams.role.${team.myMembershipRole}` as never),
      tone:"success" as const,
    }:team.joinRequestStatus==="PENDING"?{
      label:t("teams.phase4.cancelRequest"),disabled:false,
      status:t("teams.phase4.pendingReview"),tone:"warning" as const,
    }:!canRequestTeamJoin?{
      label:t(session?.user.emailVerified?"teams.invitationOnly":"settings.joinTeamVerifyHint"),
      disabled:true,status:null,tone:"muted" as const,
    }:!team.allowJoinRequests?{
      label:t("teams.invitationOnly"),disabled:true,
      status:t("teams.invitationOnly"),tone:"muted" as const,
    }:{
      label:t("teams.requestToJoin"),disabled:false,
      status:null,tone:"muted" as const,
    };
  }
  function render(team:TeamDiscoveryItem,index:number){
    const a=action(team);
    const manager=team.myMembershipRole==="MANAGER"&&team.managerUserId===session?.user.id&&session?.user.roles.includes("TEAM_MANAGER")===true;
    const pending=team.joinRequestStatus==="PENDING"&&!team.myMembershipRole;
    const joinable=canRequestTeamJoin&&team.allowJoinRequests&&!team.myMembershipRole&&!pending;
    const status=team.myMembershipRole||pending?a.status:!team.allowJoinRequests?t("teams.invitationOnly"):null;
    return <View style={[styles.item,twoColumns&&styles.itemGrid]}>
      <TeamDirectoryCard team={team} location={team.province||team.city} rank={mode==="popular"?index+1:undefined}
        detailsLabel={t("teams.viewTeam")} memberLabel={t("teams.members",{count:team.rosterCount})}
        followerLabel={t("social.followers",{count:team.followerCount})} status={status} tone={a.tone}
        actionLabel={manager?t("teams.manage"):pending||joinable?a.label:undefined}
        disabled={!token||!isOnline||!hasResolved||(!manager&&joiningId!==null)} busy={joiningId===team.id}
        onDetails={()=>open(team.id)} onAction={()=>{if(manager)router.push({pathname:"/teams/[teamId]/manage",params:{teamId:team.id}});
          else if(pending||joinable)void (team.joinRequestStatus==="PENDING"?cancel(team.id):join(team.id));}}/>
    </View>;
  }
  function loadNext(){
    if(!active.current||!isOnline||!hasResolved||loading||loadingMore||!hasMore||pagingLock.current||currentPage>=500)return;
    void load(applied.current,currentPage+1,true);
  }
  const title=mode==="popular"?t("teams.mostFollowed"):mode==="mine"?t("teams.myTeams"):
    mode==="following"?t("teams.followedTeams"):t("teams.title");
  const direction=isRTL?"row-reverse":"row";
  const divider=<View accessible={false} style={styles.divider}/>;
  const header=<View style={styles.header}>
    {mode!=="directory"?<View style={[styles.heading,{flexDirection:direction}]}>
      <Pressable accessibilityRole="button" accessibilityLabel={t("teams.backToTeams")} onPress={()=>router.navigate("/teams")} style={styles.iconButton}>
        <Ionicons name={isRTL?"arrow-forward":"arrow-back"} size={21} color={colors.primary}/>
      </Pressable>
      <AppText variant="bodyLarge" weight="bold" style={{flex:1}}>{title}</AppText>
    </View>:<>
      <View testID="teams-quick-access" style={styles.section}>
        <AppText variant="bodyLarge" weight="bold">{t("teams.phase1.quickAccess")}</AppText>
        <View style={[styles.quickRow,{flexDirection:direction}]}>
          <Pressable testID="teams-my-teams-button" accessibilityRole="button" onPress={()=>router.push("/teams/my")} style={styles.shortcut}>
            <Ionicons name="people-circle-outline" size={21} color={colors.primary}/>
            <AppText variant="caption" weight="semibold" style={styles.center}>{t("teams.myTeams")}</AppText>
          </Pressable>
          <Pressable testID="teams-invitations-shortcut" accessibilityRole="button" onPress={()=>router.push("/teams/invitations")} style={styles.shortcut}>
            <Ionicons name="mail-unread-outline" size={21} color={colors.primary}/>
            <AppText variant="caption" weight="semibold" style={styles.center}>{t("teams.invitationsTitle")}</AppText>
          </Pressable>
          <Pressable testID="teams-most-followed-button" accessibilityRole="button" onPress={()=>router.push("/teams/popular")} style={styles.shortcut}>
            <Ionicons name="trending-up-outline" size={21} color={colors.primary}/>
            <AppText variant="caption" weight="semibold" style={styles.center}>{t("teams.mostFollowed")}</AppText>
          </Pressable>
        </View>
      </View>
      <View testID="teams-divider-followed-strip">{divider}</View>
      <View testID="teams-followed-strip" style={styles.section}>
        <View style={[styles.heading,{flexDirection:direction}]}>
          <AppText variant="bodyLarge" weight="bold" style={{flex:1}}>{t("teams.followedTeams")}</AppText>
          {followedTotal>0?<Pressable testID="teams-followed-all" accessibilityRole="button" onPress={()=>router.push("/teams/following")} style={[styles.headerAction,{flexDirection:direction}]}>
            <AppText variant="caption" weight="semibold" style={styles.accent}>{t("teams.phase1.viewFollowing")}</AppText>
            <Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={17} color={colors.primary}/>
          </Pressable>:null}
        </View>
        {!isOnline||!hasResolved?<AppText muted variant="caption">{c.offline}</AppText>:
          railState==="loading"?<DataLoadingState variant="list" minHeight={96}/>:
          railState==="error"?<View style={styles.section}><AppText muted>{c.railError}</AppText><Button label={t("common.retry")} variant="secondary" onPress={()=>void loadFollowed()}/></View>:
          followed.length===0?<AppText variant="caption" muted>{t("teams.followedEmpty")}</AppText>:
          <ScrollView horizontal showsHorizontalScrollIndicator={false} testID="teams-followed-carousel" contentContainerStyle={[styles.quickRow,{flexDirection:direction}]}>
            {followed.slice(0,10).map(team=><TeamFollowedTile key={team.id} team={team} detailsLabel={t("teams.viewTeam")} onDetails={()=>open(team.id)}/>)}
            {followedTotal>10?<Pressable testID="teams-followed-more" accessibilityRole="button" onPress={()=>router.push("/teams/following")} style={styles.more}>
              <Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={22} color={colors.primary}/>
              <AppText variant="caption" weight="semibold" style={styles.center}>{t("booking.followedShowMore")}</AppText>
              <AppText variant="caption" muted>+{followedTotal-10}</AppText>
            </Pressable>:null}
          </ScrollView>}
      </View>
      <View testID="teams-divider-search-panel">{divider}</View>
      <View testID="teams-search-panel" style={styles.section}>
        <AppText variant="bodyLarge" weight="bold">{t("teams.phase1.exploreTeams")}</AppText>
        <View style={[styles.searchBox,{flexDirection:direction}]}>
          <Ionicons name="search-outline" size={21} color={colors.textMuted}/>
          <TextInput testID="teams-name-search" accessibilityLabel={t("teams.searchName")} placeholder={t("teams.searchPlaceholder")}
            placeholderTextColor={colors.textMuted} value={query} maxLength={120} returnKeyType="search"
            onFocus={()=>setSuggestionsOpen(true)} onChangeText={typing} onSubmitEditing={()=>submit()}
            style={[styles.searchInput,{textAlign:isRTL?"right":"left",writingDirection:isRTL?"rtl":"ltr",
              fontFamily:isRTL?"Vazirmatn_400Regular":undefined}]}/>
          {query?<Pressable accessibilityRole="button" accessibilityLabel={t("teams.phase1.clearFilters")} onPress={()=>{setQuery("");submit("");}} style={styles.iconButton}>
            <Ionicons name="close-circle-outline" size={20} color={colors.textMuted}/>
          </Pressable>:null}
        </View>
        {isOnline&&hasResolved&&suggestionsOpen&&suggestions.length>0?<View style={styles.suggestions}>
          {suggestions.map(item=><Pressable key={item.id} accessibilityRole="button" onPress={()=>{setQuery(item.name);submit(item.name);}} style={styles.suggestion}>
            <AppText numberOfLines={1}>{item.name}</AppText><AppText muted variant="caption" numberOfLines={1}>{item.province||item.city}</AppText>
          </Pressable>)}
        </View>:null}
        <View style={[styles.quickRow,{flexDirection:compactFilters?direction:"column"}]}>
          <View style={compactFilters?styles.filterCell:undefined}>
            <DirectoryFilterSelect compact testID="teams-province-select" label={t("teams.phase2.province")} value={province}
              allLabel={t("teams.phase2.allProvinces")} options={facets.provinces.map(name=>({value:name,label:name}))} onSelect={provinceSelected}/>
          </View>
          <View style={compactFilters?styles.filterCell:undefined}>
            <DirectoryFilterSelect compact includeAll={false} testID="teams-sort-select" label={t("teams.phase2.sortBy")} value={sort}
              allLabel={t("teams.phase2.sort.recommended")}
              options={["recommended","mostFollowed","mostMembers","newest","alphabetical"].map(value=>({value,label:t(`teams.phase2.sort.${value}` as never)}))}
              onSelect={value=>sortSelected(value as TeamDiscoveryQuery["sort"])}/>
          </View>
        </View>
        {province||search||sort!=="recommended"?<Pressable accessibilityRole="button" onPress={clearFilters} style={styles.headerAction}>
          <AppText variant="caption" weight="semibold" style={styles.accent}>{t("teams.phase1.clearFilters")}</AppText>
        </Pressable>:null}
        {session?.user.roles.includes("TEAM_MANAGER")?<Button label={t("teams.create")} variant="secondary" onPress={()=>router.push("/teams/create")}/>:null}
      </View>
      <View testID="teams-divider-results">{divider}</View>
    </>}
    <View testID="teams-results-section" style={styles.section}>
      {!isOnline||!hasResolved?<Card><AppText muted>{hasResolved?c.offline:c.checking}</AppText></Card>:null}
      {actionError?<Card><AppText style={{color:colors.danger}}>{actionError}</AppText></Card>:null}
      <View style={[styles.heading,{flexDirection:direction}]}>
        <View style={{flex:1}}>
          {isOnline&&hasResolved&&!loading&&!error?<AppText variant="caption" muted>{t("teams.phase1.resultsCount",{count:total})}</AppText>:null}
        </View>
        <Pressable testID="teams-refresh-results" accessibilityRole="button" accessibilityLabel={t("teams.phase1.refresh")} disabled={loading}
          onPress={()=>setRetry(v=>v+1)} style={styles.iconButton}><Ionicons name="refresh-outline" size={20} color={colors.primary}/></Pressable>
      </View>
      {loading?<TeamCardSkeleton/>:null}
      {error?<Card style={styles.message}><AppText style={{color:colors.danger}}>{error}</AppText>
        <Button label={t("common.retry")} onPress={()=>setRetry(n=>n+1)} variant="secondary"/></Card>:null}
      {isOnline&&hasResolved&&!loading&&!error&&teams.length===0?<Card style={styles.message}>
        <Ionicons name="people-outline" size={30} color={colors.primary}/><AppText weight="medium">{t("teams.noMatches")}</AppText>
        {mode==="directory"&&(province||search||sort!=="recommended")?<Button label={t("teams.phase1.clearFilters")} variant="secondary" onPress={clearFilters}/>:null}
      </Card>:null}
    </View>
  </View>;
  const footer=isOnline&&hasResolved&&!loading&&!error&&hasMore&&currentPage<500?<View testID="teams-load-more" style={styles.footer}>
    {pageError?<AppText muted>{c.pageError}</AppText>:null}
    <Button label={pageError?t("common.retry"):t("teams.phase2.showMore")} variant="secondary" disabled={loadingMore} loading={loadingMore} onPress={loadNext}/>
  </View>:null;
  return <SafeAreaView style={styles.safe} edges={["top","left","right","bottom"]}>
    <AppHeader/><PublicTopNavigation/>
    <FlatList ref={listRef} onScroll={scrollState.onScroll} onContentSizeChange={scrollState.onContentSizeChange} scrollEventThrottle={32} onLayout={scrollState.onLayout} onScrollBeginDrag={scrollState.onScrollBeginDrag} onScrollEndDrag={scrollState.onScrollEndDrag} onMomentumScrollEnd={scrollState.onMomentumScrollEnd} key={twoColumns?"two":"one"} testID="teams-results-grid"
      data={isOnline&&hasResolved&&!loading&&!error?teams:[]} keyExtractor={team=>team.id} numColumns={twoColumns?2:1}
      renderItem={({item,index})=>render(item,index)} ListHeaderComponent={header} ListFooterComponent={footer}
      contentContainerStyle={[styles.page,{paddingHorizontal:pagePadding(windowWidth)}]}
      columnWrapperStyle={twoColumns?{gap:spacing.sm,flexDirection:direction}:undefined}
      ItemSeparatorComponent={TeamListSeparator} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false} initialNumToRender={8} maxToRenderPerBatch={8} windowSize={7}
      refreshing={loading&&teams.length>0} onRefresh={()=>setRetry(v=>v+1)}
      onEndReached={()=>{if(!pageError&&!restoring.current)loadNext();}} onEndReachedThreshold={0.4}/>
  </SafeAreaView>;
}
function TeamListSeparator(){return <View style={{height:spacing.sm}}/>;}
const styles=StyleSheet.create({
  safe:{flex:1,backgroundColor:colors.background},
  page:{width:"100%",maxWidth:layout.contentMaxWidth,alignSelf:"center",paddingTop:spacing.sm,paddingBottom:layout.bottomPadding},
  header:{gap:spacing.sm,paddingBottom:spacing.sm},section:{gap:spacing.sm},
  heading:{alignItems:"center",justifyContent:"space-between",gap:spacing.sm},
  divider:{height:StyleSheet.hairlineWidth,backgroundColor:colors.border,marginVertical:spacing.xs},
  quickRow:{gap:spacing.sm,alignItems:"stretch"},
  shortcut:{flex:1,minWidth:0,minHeight:62,borderRadius:radius.sm,padding:spacing.xs,gap:4,
    backgroundColor:colors.surface,borderColor:colors.border,borderWidth:1,alignItems:"center",justifyContent:"center"},
  center:{textAlign:"center"},accent:{color:colors.primary,textAlign:"center"},
  headerAction:{minHeight:44,gap:spacing.xs,alignItems:"center",justifyContent:"center"},
  more:{width:88,minHeight:100,backgroundColor:colors.primarySoft,alignItems:"center",justifyContent:"center",borderRadius:radius.sm,gap:spacing.xs},
  filterCell:{flex:1,minWidth:0},
  searchBox:{minHeight:50,borderRadius:radius.sm,borderWidth:1,borderColor:colors.controlBorder,backgroundColor:colors.surface,
    alignItems:"center",paddingHorizontal:spacing.sm,gap:spacing.sm},
  searchInput:{flex:1,minWidth:0,minHeight:48,color:colors.text,fontSize:typography.size.body,paddingVertical:spacing.xs},
  iconButton:{width:44,height:44,alignItems:"center",justifyContent:"center"},
  suggestions:{borderWidth:1,borderColor:colors.border,borderRadius:radius.sm,overflow:"hidden",backgroundColor:colors.surface},
  suggestion:{minHeight:52,justifyContent:"center",paddingHorizontal:spacing.md,borderBottomWidth:1,borderBottomColor:colors.border,gap:3},
  message:{gap:spacing.sm,alignItems:"center",padding:spacing.lg},
  item:{width:"100%"},itemGrid:{flex:1,minWidth:0,maxWidth:"49%"},
  footer:{paddingTop:spacing.sm,gap:spacing.xs},
});

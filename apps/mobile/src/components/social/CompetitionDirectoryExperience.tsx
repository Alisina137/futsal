import {Platform} from "react-native";
import {useNavigationViewState} from "../../hooks/useNavigationViewState";
import {useBackOverlay} from "../../hooks/useSmartBackGuard";
import {useDirectoryBackScroll} from "../../hooks/useDirectoryBackScroll";
import {usePublicCacheRevalidation} from "../../hooks/usePublicCacheRevalidation";
import {dashboardSameData,publicCompetitionPreview,publicCompetitionPreviewEpoch,savePublicCompetitionPreview,dropPublicCompetitionPreview} from "../../lib/api-cache";
import {refreshDirectoryWindow} from "../../lib/directory-refresh";
import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing,layout,typography} from "@leaguekick/design-tokens";
import type {CompetitionDiscoveryItem,CompetitionDiscoveryQuery,CompetitionDiscoveryResponse,CompetitionParticipationDto} from "@leaguekick/contracts";
import {router,useFocusEffect} from "expo-router";
import {useCallback,useEffect,useRef,useState} from "react";
import {FlatList,Pressable,ScrollView,StyleSheet,TextInput,View,useWindowDimensions} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {competitionApi} from "../../lib/api";
import {useAuth} from "../../providers/AuthProvider";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {Card} from "../ui/Card";
import {DataLoadingState} from "../ui/DataLoadingState";
import {AppHeader} from "../ui/AppHeader";
import {PublicTopNavigation} from "../ui/PublicTopNavigation";
import {pagePadding} from "../../lib/responsive-layout";
import {CompetitionDirectoryCard,CompetitionFollowedTile,CompetitionCardSkeleton} from "./CompetitionDirectoryCard";
import {CompetitionParticipationPanel} from "../competition/CompetitionParticipationPanel";
import {DirectoryFilterSelect} from "./DirectoryFilterSelect";

type Mode="directory"|"following"|"popular"|"ongoing"|"registration"|"live"|"mine";
type Scope=CompetitionDiscoveryQuery["scope"];
const MAX_FOLLOWED=10;
const defaults:CompetitionDiscoveryQuery={
  q:"",province:"",city:"",fee:"any",sort:"recommended",scope:"all",phase:"all",page:1,limit:12,
};
const scopes:Record<Mode,Scope>={
  directory:"all",following:"following",popular:"popular",
  ongoing:"ongoingFollowedVenues",registration:"registration",live:"ongoing",mine:"mine",
};
const emptyFacets:CompetitionDiscoveryResponse["facets"]={provinces:[],cities:[]};
const open=(id:string)=>router.push({pathname:"/competitions/[competitionId]",params:{competitionId:id}});
const action=(item:CompetitionDiscoveryItem,t:(key:any)=>string,canRegister:boolean)=>{
  if(item.status==="REGISTRATION_OPEN"&&canRegister&&item.acceptedTeams<item.maxTeams&&
    (!item.registrationClosesAt||Date.parse(item.registrationClosesAt)>Date.now()))return{
    label:t("competition.register"),to:()=>router.push({pathname:"/competitions/[competitionId]",params:{competitionId:item.id,tab:"TEAMS",focusRegistration:"1"}})};
  if(item.status==="REGISTRATION_OPEN")return{label:t(item.acceptedTeams>=item.maxTeams?
    "competition.phase3.fullShort":"competition.phase1.viewRegistration"),to:()=>open(item.id)};
  if(item.status==="IN_PROGRESS")return{
    label:t("competition.standings"),to:()=>router.push({pathname:"/competitions/[competitionId]",params:{competitionId:item.id,tab:"STANDINGS"}})};
  if(item.status==="COMPLETED")return{
    label:t("competition.phase1.results"),to:()=>router.push({pathname:"/competitions/[competitionId]",params:{competitionId:item.id,tab:"RESULTS"}})};
  if(item.status==="SCHEDULED")return{
    label:t("competition.phase1.fixtures"),to:()=>router.push({pathname:"/competitions/[competitionId]",params:{competitionId:item.id,tab:"MATCHES"}})};
  return {label:t("competition.viewCompetition"),to:()=>open(item.id)};
};
export function CompetitionDirectoryExperience({mode}:{mode:Mode}){
  const {session}=useAuth();
  const {t,isRTL}=useLocale();
  const {width,fontScale}=useWindowDimensions();
  const twoColumns=width>=720&&fontScale<=1.3&&mode!=="mine";
  const compactFilters=width>=340&&fontScale<=1.3;
  const token=session?.accessToken;
  const canRegister=Boolean(session?.user.roles.includes("TEAM_MANAGER"));
  const modeScope=scopes[mode];
  const [items,setItems]=useState<CompetitionDiscoveryItem[]>([]);
  const [followed,setFollowed]=useState<CompetitionDiscoveryItem[]>([]);
  const [followedTotal,setFollowedTotal]=useState(0);
  const [participations,setParticipations]=useState<CompetitionParticipationDto[]>([]);
  const [participationError,setParticipationError]=useState(false);
  const [registrationBusy,setRegistrationBusy]=useState(false);
  const [registrationIntent,setRegistrationIntent]=useState<{
    kind:"accept"|"decline"|"withdraw";competitionId:string;teamId:string;
  }|null>(null);
  const [registrationMessage,setRegistrationMessage]=useState<string|null>(null);
  const [myPhase,setMyPhase]=useNavigationViewState<"all"|"active"|"upcoming"|"history">("/competitions/:"+mode,"myPhase","all");
  const participationRequestId=useRef(0);

  const [facets,setFacets]=useState(emptyFacets);
  const [total,setTotal]=useState(0);
  const [hasMore,setHasMore]=useState(false);
  const [currentPage,setCurrentPage]=useState(1);
  const [rememberedPage,setRememberedPage]=useNavigationViewState("/competitions/:"+mode,"page",1);
  const pageRef=useRef(rememberedPage);
  const restoring=useRef(false);
  const [loading,setLoading]=useState(true);
  const [loadingMore,setLoadingMore]=useState(false);
  const [loadMoreError,setLoadMoreError]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const [retry,setRetry]=useState(0);
  const [query,setQuery]=useNavigationViewState("/competitions/:"+mode,"query","");
  const [suggestions,setSuggestions]=useState<CompetitionDiscoveryItem[]>([]);
  const [suggestionsOpen,setSuggestionsOpen]=useState(false);
  useBackOverlay(suggestionsOpen,()=>{setSuggestionsOpen(false);setSuggestions([]);});
  const [province,setProvince]=useNavigationViewState("/competitions/:"+mode,"province","");
  const [status,setStatus]=useNavigationViewState<CompetitionDiscoveryQuery["status"]| "">("/competitions/:"+mode,"status","");
  const [format,setFormat]=useNavigationViewState<CompetitionDiscoveryQuery["format"]| "">("/competitions/:"+mode,"format","");
  const [fee,setFee]=useNavigationViewState<CompetitionDiscoveryQuery["fee"]>("/competitions/:"+mode,"fee","any");
  const [sort,setSort]=useNavigationViewState<CompetitionDiscoveryQuery["sort"]>("/competitions/:"+mode,"sort","recommended");
  const applied=useRef<CompetitionDiscoveryQuery>({...defaults,q:query,province,sort,fee,status:status||undefined,format:format||undefined});
  const requestId=useRef(0);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const followedRequestId=useRef(0);
  const followPage={...defaults,scope:"following" as const,limit:11};
  const privateScope=["following","mine","ongoingFollowedVenues"].includes(modeScope);
  const mainToken=privateScope?token:undefined;
  const scope=mode+":"+(token??"anonymous");
  const scopeRef=useRef(scope);scopeRef.current=scope;
  const [loadedScope,setLoadedScope]=useState<string|null>(null);
  const [followedScope,setFollowedScope]=useState<string|null>(null);
  const [participationScope,setParticipationScope]=useState<string|null>(null);
  const [followedLoading,setFollowedLoading]=useState(false);
  const [followedError,setFollowedError]=useState(false);
  const mutationRef=useRef(false);
  const generation=useRef(0);
  const pagingLock=useRef(false),focused=useRef(false);
  const listRef=useRef<FlatList<CompetitionDiscoveryItem>>(null);
  const [previewing,setPreviewing]=useState(false);
  const confirmedCriteria=useRef<string|null>(null);

  function clearTimer(){
    if(timer.current){clearTimeout(timer.current);timer.current=null;}
  }
  const load=useCallback(async(filters:CompetitionDiscoveryQuery,page=1,append=false,silent=false)=>{
    if(scopeRef.current!==scope||!focused.current||(append&&pagingLock.current))return;
    pagingLock.current=append;
    const id=++requestId.current;
    const criteria=JSON.stringify([scope,filters]),epoch=publicCompetitionPreviewEpoch();
    const warm=silent&&!append&&!privateScope&&confirmedCriteria.current===criteria;
    if(append){setLoadingMore(true);setLoadMoreError(false);}
    else{setPreviewing(warm);setLoading(!warm);if(!warm)setLoadedScope(null);setError(null);setLoadMoreError(false);setLoadingMore(false);}
    if(privateScope&&!token){
      if(requestId.current===id&&scopeRef.current===scope){
        pagingLock.current=false;setItems([]);setTotal(0);setHasMore(false);setLoading(false);setLoadingMore(false);setLoadedScope(scope);
      }
      return;
    }
    try{
      const result=await competitionApi.discover({...filters,scope:modeScope,page},mainToken);
      if(requestId.current!==id||scopeRef.current!==scope)return;
      if(result.page!==page||result.limit!==filters.limit||new Set(result.competitions.map(x=>x.id)).size!==result.competitions.length)throw Error("COMPETITION_PAGE_MISMATCH");
      setItems(previous=>append?[...new Map([...previous,...result.competitions].map(x=>[x.id,x])).values()]:dashboardSameData(previous,result.competitions));
      setTotal(result.total);setCurrentPage(page);if(!restoring.current){pageRef.current=page;setRememberedPage(page);}setHasMore(result.hasMore);
      setFacets(result.facets);setLoadedScope(scope);confirmedCriteria.current=criteria;
      if(!privateScope&&!append&&result.competitions.every(item=>item.published&&item.status!=="DRAFT"&&item.status!=="CANCELLED"))savePublicCompetitionPreview(JSON.stringify([modeScope,filters,1]),{pages:[result],items:result.competitions},epoch);
    }catch{
      if(requestId.current===id&&scopeRef.current===scope){
        // A failed next page must never erase already-loaded competitions.
        if(append)setLoadMoreError(true);
        else{confirmedCriteria.current=null;setItems([]);setLoadedScope(null);if(!privateScope)dropPublicCompetitionPreview(JSON.stringify([modeScope,filters,1]));setError(t("competition.loadError"));}
      }
    }finally{
      if(requestId.current===id&&scopeRef.current===scope){pagingLock.current=false;setPreviewing(false);setLoading(false);setLoadingMore(false);}
    }
  },[mainToken,modeScope,privateScope,token,t,scope]);

  const loadFollowed=useCallback(async()=>{
    if(scopeRef.current!==scope)return;
    const id=++followedRequestId.current;
    setFollowedScope(null);setFollowedError(false);setFollowedLoading(true);
    if(!token){setFollowed([]);setFollowedTotal(0);setFollowedScope(scope);setFollowedLoading(false);return;}
    try{
      const result=await competitionApi.discover(followPage,token);
      if(id!==followedRequestId.current||scopeRef.current!==scope)return;
      setFollowed(result.competitions);setFollowedTotal(result.total);setFollowedScope(scope);
    }catch{
      if(id===followedRequestId.current&&scopeRef.current===scope){setFollowed([]);setFollowedTotal(0);setFollowedError(true);setFollowedScope(scope);}
    }finally{if(id===followedRequestId.current&&scopeRef.current===scope)setFollowedLoading(false);}
  },[token,scope]);

  const loadParticipations=useCallback(async()=>{
    if(scopeRef.current!==scope)return;
    const id=++participationRequestId.current;setParticipationScope(null);
    if(!token){setParticipations([]);setParticipationError(false);setParticipationScope(scope);return;}
    try{
      const result=await competitionApi.myParticipations(token);
      if(id===participationRequestId.current&&scopeRef.current===scope){
        setParticipations(result.participations);setParticipationError(false);setParticipationScope(scope);
      }
    }catch{
      if(id===participationRequestId.current&&scopeRef.current===scope){
        setParticipations([]);setParticipationError(true);
      }
    }
  },[token,scope]);

  useEffect(()=>{if(registrationIntent)listRef.current?.scrollToOffset({offset:0,animated:true});},[registrationIntent]);

  async function confirmRegistrationIntent(){
    if(!registrationIntent||!token||registrationBusy||mutationRef.current||participationError||participationScope!==scope||loadedScope!==scope)return;
    mutationRef.current=true;const actionGeneration=generation.current;
    const current=()=>scopeRef.current===scope&&generation.current===actionGeneration;
    const request=registrationIntent;
    setRegistrationBusy(true);setRegistrationMessage(null);
    try{
      if(request.kind==="withdraw"){
        await competitionApi.withdraw(token,request.competitionId,request.teamId);
      }else{
        await competitionApi.respondInvitation(token,request.competitionId,request.teamId,{
          status:request.kind==="accept"?"ACCEPTED":"REJECTED",
        });
      }
      if(!current())return;
      setRegistrationIntent(null);
      await Promise.all([load(applied.current,1),loadParticipations()]);
      if(current())setRegistrationMessage(t("competition.phase3.actionCompleted"));
    }catch(e){
      if(!current())return;
      setError(e instanceof Error?e.message:t("competition.phase3.actionError"));
      setRegistrationIntent(null);
      await loadParticipations();
    }finally{if(current()){mutationRef.current=false;setRegistrationBusy(false);}}
  }

  const [restoreVersion,setRestoreVersion]=useState(0);
  const scrollState=useDirectoryBackScroll("/competitions/:"+mode,listRef,restoreVersion,restoring);
  useFocusEffect(useCallback(()=>{
    focused.current=true;pagingLock.current=false;
    generation.current++;mutationRef.current=false;setRegistrationBusy(false);setRegistrationIntent(null);setRegistrationMessage(null);
    setParticipationScope(null);setFollowedScope(null);
    let live=true;const target=Platform.OS==="android"?Math.max(1,Math.min(8,pageRef.current)):1;restoring.current=true;
    const filters={...applied.current},refreshId=++requestId.current;
    const key=JSON.stringify([modeScope,filters,target]),epoch=publicCompetitionPreviewEpoch();
    const preview=privateScope?null:publicCompetitionPreview<{pages:CompetitionDiscoveryResponse[];items:CompetitionDiscoveryItem[]}>(key);
    const valid=()=>live&&restoring.current&&focused.current&&requestId.current===refreshId&&scopeRef.current===scope;
    setPreviewing(!!preview);setLoading(!preview);setLoadedScope(preview?scope:null);setError(null);setLoadMoreError(false);setLoadingMore(false);
    if(preview){const first=preview.pages[0]!,last=preview.pages[preview.pages.length-1]!;setItems(previous=>dashboardSameData(previous,preview.items));setTotal(first.total);setFacets(first.facets);setHasMore(false);setCurrentPage(last.page);}
    void (async()=>{try{
      if(privateScope&&!token){if(valid()){setItems([]);setTotal(0);setHasMore(false);setLoadedScope(scope);}return;}
      const result=await refreshDirectoryWindow(target,async page=>{
        const r=await competitionApi.discover({...filters,scope:modeScope,page},mainToken);
        if(r.page!==page||r.limit!==filters.limit||new Set(r.competitions.map(x=>x.id)).size!==r.competitions.length)throw Error("COMPETITION_PAGE_MISMATCH");return r;
      },r=>r.competitions,r=>r.id,valid);
      if(!result||!valid())return;
      const first=result.pages[0]!,last=result.pages[result.pages.length-1]!;
      setItems(previous=>dashboardSameData(previous,result.items));setTotal(first.total);setFacets(first.facets);setHasMore(last.hasMore);
      if(epoch!==publicCompetitionPreviewEpoch())throw Error("DIRECTORY_SUPERSEDED");
      setCurrentPage(last.page);pageRef.current=last.page;setRememberedPage(last.page);setLoadedScope(scope);confirmedCriteria.current=JSON.stringify([scope,filters]);
      if(!privateScope&&result.items.every(item=>item.published&&item.status!=="DRAFT"&&item.status!=="CANCELLED"))savePublicCompetitionPreview(key,result,epoch);
    }catch{if(valid()){confirmedCriteria.current=null;if(!privateScope)dropPublicCompetitionPreview(key);setItems([]);setLoadedScope(null);setError(t("competition.loadError"));}}
    finally{if(valid()){restoring.current=false;setPreviewing(false);setLoading(false);setRestoreVersion(v=>v+1);}}})();
    if(mode==="directory")void loadFollowed();
    if(mode==="mine")void loadParticipations();
    return()=>{live=false;restoring.current=false;focused.current=false;pagingLock.current=false;generation.current++;clearTimer();++requestId.current;++followedRequestId.current;++participationRequestId.current;};
  },[loadFollowed,loadParticipations,mode,modeScope,mainToken,privateScope,token,scope,t,retry,setRememberedPage]));

  usePublicCacheRevalidation("/api/v1/competitions",90_000,async()=>{
    if(!focused.current||currentPage!==1||restoring.current||mutationRef.current||pagingLock.current||loading||loadingMore||timer.current||suggestionsOpen||registrationIntent)return;
    await Promise.all([load(applied.current,1,false,true),mode==="directory"?loadFollowed():Promise.resolve(),mode==="mine"?loadParticipations():Promise.resolve()]);
  });
  useEffect(()=>()=>{clearTimer();++requestId.current;++followedRequestId.current;},[]);

  // Suggestions are a separate 300ms server query. Out-of-date answers are ignored.
  useEffect(()=>{
    if(mode!=="directory"||!suggestionsOpen||!query.trim()){
      setSuggestions([]);return;
    }
    let active=true;
    const work=setTimeout(()=>{
      void competitionApi.discover({...applied.current,q:query.trim(),page:1,limit:8,scope:"all"})
        .then(result=>{if(active)setSuggestions(result.competitions);})
        .catch(()=>{if(active)setSuggestions([]);});
    },300);
    return()=>{active=false;clearTimeout(work);};
  },[mode,query,suggestionsOpen,province,status,format,fee]);

  function apply(next:CompetitionDiscoveryQuery){
    pageRef.current=1;setRememberedPage(1);restoring.current=false;scrollState.reset();
    clearTimer();setSuggestionsOpen(false);setSuggestions([]);
    applied.current={...next,scope:"all",page:1};
    void load(applied.current,1);
  }
  function submit(value=query){apply({...applied.current,q:value.trim()});}
  function typing(value:string){
    setQuery(value);setSuggestionsOpen(true);setSuggestions([]);
    clearTimer();
    // Typing must invalidate an older response even before the debounce fires.
    ++requestId.current;setPreviewing(false);setLoadedScope(null);pagingLock.current=false;setHasMore(false);setLoading(false);setLoadingMore(false);setError(null);
    timer.current=setTimeout(()=>{timer.current=null;submit(value);},450);
  }
  function pickProvince(value:string){
    setProvince(value);
    apply({...applied.current,province:value,city:"",q:query.trim()});
  }
  function pickStatus(value:string){
    setStatus(value as typeof status);
    apply({...applied.current,status:value?value as CompetitionDiscoveryQuery["status"]:undefined,q:query.trim()});
  }
  function pickFormat(value:string){
    setFormat(value as typeof format);
    apply({...applied.current,format:value?value as CompetitionDiscoveryQuery["format"]:undefined,q:query.trim()});
  }
  function pickFee(value:string){
    const next=value as CompetitionDiscoveryQuery["fee"];setFee(next);
    apply({...applied.current,fee:next,q:query.trim()});
  }
  function pickSort(value:string){
    const next=value as CompetitionDiscoveryQuery["sort"];setSort(next);
    apply({...applied.current,sort:next,q:query.trim()});
  }
  function clearFilters(){
    setQuery("");setProvince("");setStatus("");setFormat("");setFee("any");setSort("recommended");
    apply({...defaults});
  }
  const filtersActive=Boolean(query||province||status||format||fee!=="any"||sort!=="recommended");

  const title=mode==="popular"?t("competition.mostFollowed")
    :mode==="ongoing"?t("competition.ongoingFollowedVenues")
    :mode==="following"?t("competition.followedCompetitions")
    :mode==="registration"?t("competition.phase1.registrationOpen")
    :mode==="live"?t("competition.phase1.ongoing")
    :mode==="mine"?t("competition.phase1.myCompetitions"):t("competition.title");
  const shortcuts=[
    {id:"registration",label:t("competition.phase1.registrationOpen"),icon:"person-add-outline" as const,
      to:"/competitions/registration" as const},
    {id:"live",label:t("competition.phase1.ongoing"),icon:"play-circle-outline" as const,
      to:"/competitions/live" as const},
    {id:"mine",label:t("competition.phase1.myCompetitions"),icon:"trophy-outline" as const,
      to:"/competitions/my" as const},
    {id:"popular",label:t("competition.mostFollowed"),icon:"trending-up-outline" as const,
      to:"/competitions/popular" as const},
  ];
  function loadNext(){
    if(!focused.current||previewing||loading||loadingMore||!hasMore||pagingLock.current||loadedScope!==scope||currentPage>=500||timer.current)return;
    void load(applied.current,currentPage+1,true);
  }
  function render(item:CompetitionDiscoveryItem,index:number){
    const next=action(item,t,canRegister&&!previewing);
    return <View style={[styles.result,twoColumns&&styles.gridItem]}>
      {mode==="popular"?<AppText variant="caption" weight="semibold" style={styles.accent}>
        #{index+1} · {t("social.followers",{count:item.followerCount})}
      </AppText>:null}
      <CompetitionDirectoryCard competition={item} location={item.city||item.province}
        detailsLabel={t("competition.viewCompetition")}
        actionLabel={next.label} onDetails={()=>open(item.id)} onAction={next.to}/>
      {mode==="mine"?<CompetitionParticipationPanel compact
        participations={participationScope===scope?participations.filter(x=>x.competitionId===item.id):[]}
        busy={registrationBusy||participationError||participationScope!==scope}
        onAccept={teamId=>setRegistrationIntent({kind:"accept",competitionId:item.id,teamId})}
        onDecline={teamId=>setRegistrationIntent({kind:"decline",competitionId:item.id,teamId})}
        onWithdraw={teamId=>setRegistrationIntent({kind:"withdraw",competitionId:item.id,teamId})}
      />:null}
    </View>;
  }
  const header=<View style={styles.headerContent}>
    {mode!=="directory"?<View style={[styles.row,{flexDirection:isRTL?"row-reverse":"row"}]}>
      <Pressable accessibilityRole="button" accessibilityLabel={t("competition.backToCompetitions")}
        onPress={()=>router.navigate("/competitions")} style={styles.back}>
        <Ionicons name={isRTL?"arrow-forward":"arrow-back"} size={21} color={colors.primary}/>
      </Pressable>
      <AppText variant="bodyLarge" weight="bold" style={{flex:1}}>{title}</AppText>
    </View>:null}
    {mode==="directory"?<>
      <View testID="competitions-quick-access" style={styles.quickSection}>
        <View style={styles.titleCopy}>
          <AppText variant="bodyLarge" weight="bold">{t("competition.phase1.quickAccess")}</AppText>
        </View>
        <View style={[styles.quickGrid,{flexDirection:isRTL?"row-reverse":"row"}]}>
          {shortcuts.map(item=><Pressable key={item.id}
            testID={`competitions-quick-${item.id}`}
            accessibilityRole="button" onPress={()=>router.push(item.to)}
            style={({pressed})=>[styles.shortcut,{flexDirection:isRTL?"row-reverse":"row",width:compactFilters?"48.5%":"100%"},pressed&&styles.pressed]}>
            <Ionicons name={item.icon} size={21} color={colors.primary}/>
            <AppText variant="caption" weight="semibold" numberOfLines={2}
              style={[styles.accent,{flex:1,textAlign:isRTL?"right":"left"}]}>{item.label}</AppText>
            <Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={15} color={colors.primary}/>
          </Pressable>)}
        </View>
        <Pressable testID="competitions-ongoing-followed-button" accessibilityRole="button"
          onPress={()=>router.push("/competitions/ongoing")} style={[styles.followedVenues,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <Ionicons name="location-outline" size={17} color={colors.primary}/>
          <AppText variant="caption" weight="semibold" style={styles.accent}>
            {t("competition.ongoingFollowedVenues")}
          </AppText>
        </Pressable>
      </View>
      <View testID="competitions-divider-followed-strip" accessible={false} style={{height:StyleSheet.hairlineWidth,backgroundColor:colors.border,opacity:0.65}}/>
      <View testID="competitions-followed-strip" style={styles.panel}>
        <View style={[styles.heading,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <View style={styles.titleCopy}>
            <AppText variant="bodyLarge" weight="bold">{t("competition.followedCompetitions")}</AppText>
          </View>
          {followedScope===scope&&followedTotal>0?<Pressable accessibilityRole="button"
            testID="competitions-followed-all" onPress={()=>router.push("/competitions/following")}
            style={[styles.headerAction,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <AppText variant="caption" weight="semibold" style={styles.accent}>
              {t("competition.phase1.viewAll")}
            </AppText>
            <Ionicons name={isRTL?"arrow-back":"arrow-forward"} size={17} color={colors.primary}/>
          </Pressable>:null}
        </View>
        {followedLoading||followedScope!==scope?<DataLoadingState variant="list" minHeight={112}/>:
        followedError?<Card style={styles.message}><AppText muted>{t("competition.loadError")}</AppText><Button label={t("common.retry")} variant="secondary" onPress={()=>void loadFollowed()}/></Card>:
        followedTotal===0?<AppText muted variant="caption">{t("competition.followedEmpty")}</AppText>:
          <ScrollView horizontal showsHorizontalScrollIndicator={false} testID="competitions-followed-carousel"
            contentContainerStyle={[styles.row,{flexDirection:isRTL?"row-reverse":"row"}]}>
            {followed.slice(0,10).map(item=><CompetitionFollowedTile key={item.id} competition={item}
              detailsLabel={t("competition.viewCompetition")} onDetails={()=>open(item.id)}/>)}
            {followedTotal>MAX_FOLLOWED?<Pressable testID="competitions-followed-more"
              accessibilityRole="button" onPress={()=>router.push("/competitions/following")} style={styles.more}>
              <Ionicons name={isRTL?"arrow-back":"arrow-forward"} size={24} color={colors.primary}/>
              <AppText variant="caption" weight="semibold">{t("competition.phase1.viewAll")}</AppText>
              <AppText variant="caption" muted>+{followedTotal-MAX_FOLLOWED}</AppText>
            </Pressable>:null}
          </ScrollView>}
      </View>
      <View testID="competitions-divider-search-panel" accessible={false} style={{height:StyleSheet.hairlineWidth,backgroundColor:colors.border,opacity:0.65}}/>
      <View testID="competitions-search-panel" style={styles.filters}>
        <View style={styles.titleCopy}>
          <AppText variant="bodyLarge" weight="bold">{t("competition.phase1.explore")}</AppText>
        </View>
        <View style={[styles.searchBox,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <Ionicons name="search-outline" size={21} color={colors.textMuted}/>
          <TextInput testID="competition-name-search" accessibilityLabel={t("competition.phase2.searchLabel")}
            placeholder={t("competition.phase2.searchPlaceholder")} placeholderTextColor={colors.textMuted}
            value={query} maxLength={120} autoCorrect={false} returnKeyType="search" onFocus={()=>setSuggestionsOpen(true)}
            onChangeText={typing} onSubmitEditing={()=>submit()}
            style={[styles.searchInput,{textAlign:isRTL?"right":"left",writingDirection:isRTL?"rtl":"ltr",
              fontFamily:isRTL?"Vazirmatn_400Regular":undefined}]}/>
          {query?<Pressable accessibilityRole="button" accessibilityLabel={t("competition.phase1.clearFilters")}
            onPress={()=>{setQuery("");submit("");}} style={styles.refresh}><Ionicons name="close-circle-outline" size={20} color={colors.textMuted}/></Pressable>:null}
        </View>
        {suggestionsOpen&&suggestions.length>0?<View style={styles.suggestions}>
          {suggestions.map(item=><Pressable key={item.id} accessibilityRole="button"
            onPress={()=>{setQuery(item.name);submit(item.name);}} style={styles.suggestion}>
            <AppText weight="medium" numberOfLines={1}>{item.name}</AppText>
            <AppText variant="caption" muted numberOfLines={1}>{item.venueName} · {item.city}</AppText>
          </Pressable>)}
        </View>:null}
        {/* Four selectors, exactly two columns and two rows on phones/tablets;
            keep the first logical column on the reading side in RTL and LTR. */}
        <View testID="competitions-primary-filter-grid" style={styles.filterGrid}>
          <View testID="competitions-primary-filter-row-1"
            style={[styles.filterRow,{flexDirection:compactFilters?(isRTL?"row-reverse":"row"):"column"}]}>
            <View style={compactFilters?styles.filterCell:undefined}>
              <DirectoryFilterSelect compact testID="competition-province-select"
                label={t("competition.phase2.province")} value={province}
                allLabel={t("competition.phase2.allProvinces")}
                options={facets.provinces.map(value=>({value,label:value}))} onSelect={pickProvince}/>
            </View>
            <View style={compactFilters?styles.filterCell:undefined}>
              <DirectoryFilterSelect compact testID="competition-status-select"
                label={t("competition.filterStatus")} value={status??""}
                allLabel={t("competition.allStatuses")}
                options={(["REGISTRATION_OPEN","REGISTRATION_CLOSED","SCHEDULED","IN_PROGRESS","COMPLETED","ARCHIVED"] as const)
                  .map(value=>({value,label:t(`competition.status.${value}` as never)}))} onSelect={pickStatus}/>
            </View>
          </View>
          <View testID="competitions-primary-filter-row-2"
            style={[styles.filterRow,{flexDirection:compactFilters?(isRTL?"row-reverse":"row"):"column"}]}>
            <View style={compactFilters?styles.filterCell:undefined}>
              <DirectoryFilterSelect compact testID="competition-format-select"
                label={t("competition.format")} value={format??""}
                allLabel={t("competition.phase2.allFormats")}
                options={(["LEAGUE","KNOCKOUT","GROUP_KNOCKOUT"] as const)
                  .map(value=>({value,label:t(`competition.format.${value}` as never)}))} onSelect={pickFormat}/>
            </View>
            <View style={compactFilters?styles.filterCell:undefined}>
              <DirectoryFilterSelect compact testID="competition-fee-select"
                label={t("competition.registrationFee")} value={fee}
                allLabel={t("competition.phase2.anyFee")}
                options={["free","paid"].map(value=>({value,label:t(`competition.phase2.fee.${value}` as never)}))}
                onSelect={pickFee}/>
            </View>
          </View>
        </View>
        {filtersActive?<Pressable accessibilityRole="button" onPress={clearFilters} style={styles.clearFilters}>
          <AppText variant="caption" weight="semibold" style={styles.accent}>{t("competition.phase1.clearFilters")}</AppText>
        </Pressable>:null}
      </View>
    </>:null}
    {mode==="mine"?<View testID="competitions-my-filters" style={styles.filters}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.sortRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
        {(["all","active","upcoming","history"] as const).map(phase=>
          <Pressable key={phase} testID={`competitions-mine-${phase}`}
            accessibilityRole="tab" accessibilityState={{selected:myPhase===phase}}
            onPress={()=>{setMyPhase(phase);apply({...applied.current,phase});}}
            style={[styles.sortChip,myPhase===phase&&styles.sortActive]}>
            <AppText variant="caption" weight="semibold"
              style={{color:myPhase===phase?colors.primary:colors.textMuted}}>
              {t(`competition.phase3.${phase}` as never)}
            </AppText>
          </Pressable>)}
      </ScrollView>
      {participationError?<Card style={styles.message}>
        <AppText style={{color:colors.danger}}>{t("competition.phase3.reloadError")}</AppText>
        <Button label={t("common.retry")} variant="secondary" onPress={()=>void loadParticipations()}/>
      </Card>:null}
      {registrationMessage&&loadedScope===scope?<AppText style={{color:colors.success}}>{registrationMessage}</AppText>:null}
      {registrationIntent&&participationScope===scope&&loadedScope===scope?<Card style={styles.advanced}>
        <AppText weight="bold">{t("competition.phase3.confirmTitle")}</AppText>
        <AppText>{t(registrationIntent.kind==="accept"?"competition.phase3.confirmAccept":
          registrationIntent.kind==="decline"?"competition.phase3.confirmDecline":
          "competition.phase3.confirmWithdraw")}</AppText>
        <Button label={t("competition.phase3.confirm")} loading={registrationBusy}
          onPress={()=>void confirmRegistrationIntent()}/>
        <Button label={t("competition.phase3.cancel")} variant="secondary"
          disabled={registrationBusy} onPress={()=>setRegistrationIntent(null)}/>
      </Card>:null}
    </View>:null}
    {mode==="directory"?<View testID="competitions-divider-results" accessible={false} style={{height:StyleSheet.hairlineWidth,backgroundColor:colors.border,opacity:0.65}}/>:null}
    <View testID="competitions-results-section" style={styles.resultsSection}>
      <View style={[styles.heading,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <View style={styles.titleCopy}>
          
          {!loading&&!error&&loadedScope===scope?<AppText variant="caption" muted>
            {t("competition.phase1.resultsCount",{count:total})}
          </AppText>:null}
        </View>
        {mode==="directory"?<View style={styles.sortCell}><DirectoryFilterSelect compact includeAll={false} testID="competition-sort-select"
          label={t("competition.directory.sortBy")} value={sort} allLabel={t("competition.phase2.sort.recommended")}
          options={["recommended","starting","popular","newest","closing","feeLow"].map(value=>({value,label:t(`competition.phase2.sort.${value}` as never)}))}
          onSelect={pickSort}/></View>:null}
        <Pressable testID="competitions-refresh-results" accessibilityRole="button"
          accessibilityLabel={t("competition.phase1.refresh")} disabled={loading}
          onPress={()=>setRetry(n=>n+1)} style={styles.refresh}>
          <Ionicons name="refresh-outline" size={20} color={colors.primary}/>
        </Pressable>
      </View>
      {loading?<CompetitionCardSkeleton/>:null}
      {error?<Card style={styles.message}>
        <Ionicons name="alert-circle-outline" size={28} color={colors.danger}/>
        <AppText style={{color:colors.danger,textAlign:"center"}}>{error}</AppText>
        <Button label={t("common.retry")} variant="secondary" onPress={()=>setRetry(n=>n+1)}/>
      </Card>:null}
      {!loading&&!error&&loadedScope===scope&&total===0?<Card style={styles.message}>
        <Ionicons name="trophy-outline" size={30} color={colors.primary}/>
        <AppText style={{textAlign:"center"}}>{mode==="ongoing"?
          t("competition.noOngoingFollowed"):privateScope&&!token?
          t("competition.phase1.signIn"):t("competition.noMatches")}</AppText>
        {mode==="directory"&&filtersActive?<Button
          label={t("competition.phase1.clearFilters")} variant="secondary" onPress={clearFilters}/>:null}
      </Card>:null}
    </View>
  </View>;
  const footer=!loading&&!error&&loadedScope===scope&&hasMore&&currentPage<500?<View testID="competitions-show-more" style={styles.footer}>
    {loadMoreError?<Card testID="competitions-pagination-error"><AppText style={{color:colors.danger}} accessibilityLiveRegion="polite">
      {t("competition.loadError")}</AppText></Card>:null}
    <Button variant="secondary" label={loadMoreError?t("common.retry"):t("competition.phase1.showMore")}
      loading={loadingMore} disabled={loadingMore} onPress={loadNext}/>
  </View>:null;
  return <SafeAreaView style={styles.safe} edges={["top","left","right","bottom"]}>
    <AppHeader/><PublicTopNavigation/>
    <FlatList ref={listRef} onScroll={scrollState.onScroll} onContentSizeChange={scrollState.onContentSizeChange} scrollEventThrottle={32} onLayout={scrollState.onLayout} onScrollBeginDrag={scrollState.onScrollBeginDrag} onScrollEndDrag={scrollState.onScrollEndDrag} onMomentumScrollEnd={scrollState.onMomentumScrollEnd} key={twoColumns?"two":"one"} testID="competitions-results-grid"
      data={!loading&&!error&&loadedScope===scope?items:[]} keyExtractor={item=>item.id} numColumns={twoColumns?2:1}
      renderItem={({item,index})=>render(item,index)} ListHeaderComponent={header} ListFooterComponent={footer}
      contentContainerStyle={[styles.page,{paddingHorizontal:pagePadding(width)}]}
      columnWrapperStyle={twoColumns?{gap:spacing.sm,flexDirection:isRTL?"row-reverse":"row"}:undefined}
      ItemSeparatorComponent={CompetitionListSeparator}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}
      initialNumToRender={6} maxToRenderPerBatch={6} windowSize={7}
      refreshing={loading&&items.length>0} onRefresh={()=>setRetry(n=>n+1)}
      onEndReached={()=>{if(!loadMoreError&&!restoring.current)loadNext();}} onEndReachedThreshold={0.4}/>
  </SafeAreaView>;
}
function CompetitionListSeparator(){return <View style={{height:spacing.sm}}/>;}
const styles=StyleSheet.create({
  safe:{flex:1,backgroundColor:colors.background},
  page:{width:"100%",maxWidth:layout.contentMaxWidth,alignSelf:"center",paddingTop:spacing.sm,paddingBottom:layout.bottomPadding},
  headerContent:{gap:spacing.sm,paddingBottom:spacing.sm},
  row:{flexDirection:"row",alignItems:"center",gap:spacing.sm},
  heading:{alignItems:"center",justifyContent:"space-between",gap:spacing.sm},
  titleCopy:{flex:1,minWidth:0,gap:3},
  panel:{gap:spacing.sm},
  headerAction:{flexDirection:"row",alignItems:"center",minHeight:44,gap:spacing.xs},
  accent:{color:colors.primary,flexShrink:1},
  quickSection:{gap:spacing.sm},
  quickGrid:{flexWrap:"wrap",gap:spacing.sm},
  shortcut:{width:"48.5%",minHeight:48,borderRadius:radius.sm,backgroundColor:colors.surface,
    borderWidth:1,borderColor:colors.border,padding:spacing.sm,flexDirection:"row",alignItems:"center",gap:spacing.xs},
  followedVenues:{minHeight:44,flexDirection:"row",alignItems:"center",gap:spacing.sm,paddingHorizontal:spacing.sm,
    backgroundColor:colors.primarySoft,borderRadius:radius.sm},
  filters:{gap:spacing.sm},
  filterGrid:{gap:spacing.sm,width:"100%"},
  filterRow:{gap:spacing.sm,width:"100%",alignItems:"stretch"},
  filterCell:{flex:1,minWidth:0},
  searchBox:{minHeight:50,borderRadius:radius.sm,borderWidth:1,borderColor:colors.controlBorder,backgroundColor:colors.surface,
    alignItems:"center",paddingHorizontal:spacing.sm,gap:spacing.sm},
  searchInput:{flex:1,minWidth:0,minHeight:48,color:colors.text,fontSize:typography.size.body,paddingVertical:spacing.xs},
  clearFilters:{minHeight:44,alignItems:"center",justifyContent:"center"},
  sortCell:{flex:1,minWidth:0,maxWidth:180},
  suggestions:{borderWidth:1,borderColor:colors.border,borderRadius:radius.sm,overflow:"hidden",backgroundColor:colors.surface},
  suggestion:{minHeight:48,justifyContent:"center",paddingHorizontal:spacing.md,borderBottomWidth:1,borderBottomColor:colors.border},
  sortRow:{gap:spacing.xs,padding:spacing.xs,backgroundColor:colors.surfaceMuted,borderRadius:radius.sm},
  sortChip:{borderRadius:radius.sm,paddingHorizontal:spacing.md,minHeight:44,alignItems:"center",justifyContent:"center"},
  sortActive:{backgroundColor:colors.surface},
  advanced:{gap:spacing.sm},resultsSection:{gap:spacing.sm},
  gridItem:{flex:1,minWidth:0,maxWidth:"49%"},
  result:{width:"100%",gap:spacing.xs},
  message:{alignItems:"center",justifyContent:"center",gap:spacing.sm,padding:spacing.lg},
  refresh:{width:44,height:44,alignItems:"center",justifyContent:"center",borderRadius:radius.sm},
  back:{width:44,height:44,alignItems:"center",justifyContent:"center",backgroundColor:colors.primarySoft,borderRadius:22},
  more:{width:112,minHeight:112,backgroundColor:colors.primarySoft,alignItems:"center",justifyContent:"center",borderRadius:radius.sm,gap:spacing.xs},
  footer:{paddingTop:spacing.sm,gap:spacing.xs},pressed:{opacity:.7},
});

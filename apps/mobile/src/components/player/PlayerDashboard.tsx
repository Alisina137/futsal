import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import type {TeamDiscoveryItem,TeamInvitationDto,PlayerPosition} from "@leaguekick/contracts";
import {router,useFocusEffect} from "expo-router";
import {useCallback,useEffect,useRef,useState} from "react";
import {Alert,Image,Modal,Pressable,ScrollView,StyleSheet,View,useWindowDimensions,type LayoutChangeEvent} from "react-native";
import {ApiRequestError,playerDashboardApi,teamApi,resolveMediaImageUrl,
  type PlayerDashboardOverview,type PlayerDashboardPreferences} from "../../lib/api";
import {formatCompetitionDateTime} from "../../lib/date-time";
import {careerDateTime} from "../../lib/player-career-view";
import {useAuth} from "../../providers/AuthProvider";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {Card} from "../ui/Card";
import {DataLoadingState} from "../ui/DataLoadingState";
import {Screen} from "../ui/Screen";
import {TextField} from "../ui/TextField";
import {PlayerActivityTabs} from "./PlayerActivityTabs";
import {PlayerCareerTabs} from "./PlayerCareerTabs";
import {WhatsAppGroupButton,isWhatsAppGroupInviteLink} from "../ui/WhatsAppGroupButton";
import {OptionSelect} from "../ui/OptionSelect";
import {useBackInterceptor} from "../../hooks/useSmartBackGuard";
import {useVisibleTab} from "../../hooks/useVisibleTab";
import {normalizePlayerPreferences,playerPreferencesChanged,playerPreferencesValid}
  from "../../lib/player-preferences";

type Section="overview"|"teams"|"activity"|"career"|"settings";
type ActivityTab="competitions"|"matches"|"schedule"|"bookings";
type CareerTab="statistics"|"achievements"|"history";
type NestedTab=ActivityTab|CareerTab;
const activityTabs:{id:ActivityTab;icon:keyof typeof Ionicons.glyphMap}[]=[
  {id:"competitions",icon:"trophy-outline"},{id:"matches",icon:"football-outline"},
  {id:"schedule",icon:"calendar-outline"},{id:"bookings",icon:"location-outline"},
];
const careerTabs:{id:CareerTab;icon:keyof typeof Ionicons.glyphMap}[]=[
  {id:"statistics",icon:"stats-chart-outline"},{id:"achievements",icon:"ribbon-outline"},
  {id:"history",icon:"time-outline"},
];
const sections:{id:Section;icon:keyof typeof Ionicons.glyphMap}[]=[
  {id:"overview",icon:"grid-outline"},{id:"teams",icon:"shield-outline"},
  {id:"activity",icon:"calendar-outline"},{id:"career",icon:"bar-chart-outline"},
  {id:"settings",icon:"settings-outline"},
];
const emptyPreferences:PlayerDashboardPreferences={
  defaultTeamId:null,biography:null,province:null,district:null,secondaryPosition:null,preferredFoot:null,publicCareerDetails:false,
};
const positions:PlayerPosition[]=["UNSPECIFIED","GOALKEEPER","FIXO","ALA","PIVO","UNIVERSAL"];
type TeamPanel="MINE"|"INVITES"|"REQUESTS"|"FIND";
function TeamPanelNavigation({items,selected,onSelect}:{items:{id:TeamPanel;label:string;count?:number}[];selected:TeamPanel;onSelect:(value:TeamPanel)=>void}){
  const {isRTL}=useLocale();const {width,fontScale}=useWindowDimensions();
  return <View testID="player-team-summary" accessibilityRole="tablist"
    style={[styles.teamPanelNav,{flexDirection:isRTL?"row-reverse":"row",flexWrap:"wrap"}]}>
    {items.map(item=><Pressable key={item.id} testID={"player-team-subtab-"+item.id}
      accessibilityRole="tab" accessibilityLabel={item.label+(item.count===undefined?"":" ("+item.count+")")}
      accessibilityState={{selected:selected===item.id}} onPress={()=>onSelect(item.id)}
      style={({pressed})=>[styles.teamPanelItem,(width<350||fontScale>1.25)&&styles.teamPanelWide,selected===item.id&&styles.teamPanelActive,pressed&&styles.optionPressed]}>
      <AppText variant="caption" weight="semibold" style={{textAlign:"center",color:selected===item.id?colors.onPrimary:colors.text}}>{item.label}{item.count!==undefined?" ("+item.count+")":""}</AppText>
    </Pressable>)}
  </View>;
}
function SectionNavigation<T extends NestedTab>({kind,items,selected,onSelect}:{
  kind:"activity"|"career";items:{id:T;icon:keyof typeof Ionicons.glyphMap}[];
  selected:T;onSelect:(id:T)=>void;
}){
  const {t,isRTL}=useLocale();
  const nav=useVisibleTab<T>(selected);
  return <View testID={"player-"+kind+"-subnavigation"} style={styles.moreNavFrame}>
    <ScrollView ref={nav.scrollRef} onLayout={nav.onViewport}
      onContentSizeChange={nav.onContentSize} horizontal nestedScrollEnabled
      showsHorizontalScrollIndicator={false} style={styles.moreNavScroll}
      contentContainerStyle={[styles.moreNavRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
      {items.map(item=><Pressable key={item.id}
        testID={"player-"+kind+"-subtab-"+item.id} accessibilityRole="tab"
        accessibilityLabel={t(`pd1.tab.${item.id}` as never)}
        accessibilityState={{selected:selected===item.id}}
        onLayout={event=>nav.cellLayout(item.id,event)}
        onPress={()=>{onSelect(item.id);nav.focus(item.id,true);}}
        style={({pressed})=>[styles.moreNavItem,selected===item.id&&styles.moreNavActive,
          pressed&&styles.optionPressed]}>
        <Ionicons name={item.icon} color={selected===item.id?colors.primary:colors.textMuted} size={18}/>
        <AppText variant="caption" weight="semibold" numberOfLines={2}
          style={{color:selected===item.id?colors.primary:colors.text,textAlign:"center"}}>
          {t(`pd1.tab.${item.id}` as never)}
        </AppText>
      </Pressable>)}
    </ScrollView>
  </View>;
}
function SettingRow({label,value,icon,onPress}:{label:string;value?:string|undefined;icon:keyof typeof Ionicons.glyphMap;onPress:()=>void}){
  const {isRTL}=useLocale();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={({pressed})=>[styles.settingLink,{flexDirection:isRTL?"row-reverse":"row"},pressed&&styles.optionPressed]}>
    <Ionicons name={icon} size={20} color={colors.primary}/>
    <AppText weight="medium" style={{flex:1}}>{label}</AppText>
    {value?<AppText variant="caption" muted numberOfLines={2} style={{maxWidth:"36%"}}>{value}</AppText>:null}
    <Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={18} color={colors.textMuted}/>
  </Pressable>;
}
function Stat({value,label,icon}:{value:number;label:string;icon:keyof typeof Ionicons.glyphMap}){
  return <View style={styles.stat}>
    <View style={styles.statIcon}><Ionicons name={icon} size={19} color={colors.primary}/></View>
    <AppText variant="title" weight="bold" forceLtr style={styles.statValue}>{value}</AppText>
    <AppText variant="caption" muted weight="medium" style={styles.statLabel}>{label}</AppText>
  </View>;
}
function OverviewTitle({icon,label}:{icon:keyof typeof Ionicons.glyphMap;label:string}){
  const {isRTL}=useLocale();
  return <View style={[styles.overviewHeading,{flexDirection:isRTL?"row-reverse":"row"}]}>
    <View style={styles.headingIcon}><Ionicons name={icon} color={colors.primary} size={20}/></View>
    <AppText variant="bodyLarge" weight="bold" style={{flex:1}}>{label}</AppText>
  </View>;
}
export function PlayerDashboard(){
  const {session}=useAuth(),{t,isRTL,language}=useLocale();
  const {height:viewportHeight,width,fontScale}=useWindowDimensions();
  const compactTabs=width>=360&&fontScale<=1.15&&!isRTL;
  const token=session?.accessToken;
  const tokenRef=useRef(token);tokenRef.current=token;
  const actionRef=useRef(false);
  const tr=(key:string)=>t(`pd1.${key}` as never);
  const date=(s:string)=>language==="en"?formatCompetitionDateTime(s,language):careerDateTime(s,language);
  const [tab,setTab]=useState<Section>("overview");
  const [activityTab,setActivityTab]=useState<ActivityTab>("schedule");
  const [careerTab,setCareerTab]=useState<CareerTab>("statistics");
  const [storedData,setData]=useState<PlayerDashboardOverview|null>(null);
  const [loadedActor,setLoadedActor]=useState<string|null>(null);
  const data=loadedActor===session?.user.id?storedData:null;
  const [preferences,setPreferences]=useState<PlayerDashboardPreferences>(emptyPreferences);
  const [savedPreferences,setSavedPreferences]=useState<PlayerDashboardPreferences>(emptyPreferences);
  const preferencesDirtyRef=useRef(false);
  const actorIdRef=useRef(session?.user.id);
  actorIdRef.current=session?.user.id;
  const [settingsError,setSettingsError]=useState<string|null>(null);
  const [settingsMessage,setSettingsMessage]=useState<string|null>(null);
  const [directory,setDirectory]=useState<TeamDiscoveryItem[]>([]);
  const [directoryProvinces,setDirectoryProvinces]=useState<string[]>([]);
  const [directoryPage,setDirectoryPage]=useState(1);
  const [directoryHasMore,setDirectoryHasMore]=useState(false);
  const [directoryReadyKey,setDirectoryReadyKey]=useState("");
  const [directoryMoreLoading,setDirectoryMoreLoading]=useState(false);
  const directoryAbort=useRef<AbortController|null>(null);
  const directoryPaging=useRef(false);
  const [teamQuery,setTeamQuery]=useState("");
  const [memberQuery,setMemberQuery]=useState("");
  const [requestFilter,setRequestFilter]=useState<"ALL"|"PENDING"|"RESOLVED">("ALL");
  const [directoryLoading,setDirectoryLoading]=useState(false);
  const [directoryError,setDirectoryError]=useState<string|null>(null);
  const [provinceFilter,setProvinceFilter]=useState("");
  const [teamPanel,setTeamPanel]=useState<TeamPanel>("MINE");
  const [busy,setBusy]=useState<string|null>(null),[loading,setLoading]=useState(true);
  const [error,setError]=useState<string|null>(null),[message,setMessage]=useState<string|null>(null);
  const [teamMenu,setTeamMenu]=useState<string|null>(null);
  const [settingsEditor,setSettingsEditor]=useState<"biography"|"location"|"playing"|null>(null);
  const [confirmLeave,setConfirmLeave]=useState<string|null>(null);
  const [confirmDecline,setConfirmDecline]=useState<string|null>(null);
  const [confirmCancelRequest,setConfirmCancelRequest]=useState<string|null>(null);
  const [refresh,setRefresh]=useState(0);
  const navRef=useRef<ScrollView|null>(null),navViewport=useRef(0),navWidth=useRef(0);
  const cells=useRef<Partial<Record<Section,{x:number;width:number}>>>({});
  const focusTab=useCallback((id:Section,animated=false)=>{
    const layout=cells.current[id];if(!layout||!navViewport.current)return;
    const x=Math.max(0,Math.min(Math.max(0,navWidth.current-navViewport.current),
      layout.x+layout.width/2-navViewport.current/2));
    navRef.current?.scrollTo({x,y:0,animated});
  },[]);
  useEffect(()=>{const id=requestAnimationFrame(()=>focusTab(tab));return()=>cancelAnimationFrame(id);},[tab,focusTab]);
  const choose=(id:Section)=>{
    if(id!==tab)setTab(id);
    focusTab(id,true);setConfirmLeave(null);setTeamMenu(null);
  };
  // Restore the previous nested section when returning from another tab.
  useEffect(()=>{
    setBusy(null);actionRef.current=false;
    // Reset the section when another player signs in.
    setTab("overview");
    setLoadedActor(null);setData(null);setDirectory([]);
    preferencesDirtyRef.current=false;
    setPreferences(emptyPreferences);setSavedPreferences(emptyPreferences);
    setSettingsError(null);setSettingsMessage(null);setTeamPanel("MINE");
    setTeamQuery("");setMemberQuery("");setRequestFilter("ALL");
    setProvinceFilter("");setDirectoryProvinces([]);setDirectoryReadyKey("");setDirectoryPage(1);setDirectoryHasMore(false);setDirectoryMoreLoading(false);setConfirmLeave(null);setTeamMenu(null);setSettingsEditor(null);setConfirmDecline(null);
    setConfirmCancelRequest(null);setDirectoryError(null);setDirectoryLoading(false);
    setActivityTab("schedule");setCareerTab("statistics");
    setError(null);setMessage(null);
  },[session?.user.id,token]);

  useFocusEffect(useCallback(()=>{
    let mounted=true;
    if(!token){setLoading(false);return()=>{mounted=false;};}
    setLoading(true);setError(null);setLoadedActor(null);
    void playerDashboardApi.overview(token).then(v=>{
      if(mounted){
        setData(v);setLoadedActor(session?.user.id??null);
        setSavedPreferences(v.preferences);
        if(!preferencesDirtyRef.current)setPreferences(v.preferences);
      }
    }).catch(e=>{if(mounted){setData(null);setError(e instanceof ApiRequestError?e.message:t("pd1.loadError"));}})
      .finally(()=>{if(mounted)setLoading(false);});
    return()=>{mounted=false;};
  },[token,session?.user.id,refresh,t]));

  const directoryKey=JSON.stringify([token,teamQuery.trim(),provinceFilter,refresh,tab,teamPanel]);
  const directoryKeyRef=useRef(directoryKey);directoryKeyRef.current=directoryKey;
  const discoveryInput=(page:number)=>({q:teamQuery.trim(),searchBy:"name" as const,province:provinceFilter,city:"",district:"",sort:"alphabetical" as const,scope:"all" as const,page,limit:20});
  useEffect(()=>{
    directoryAbort.current?.abort();directoryPaging.current=false;
    if(tab!=="teams"||teamPanel!=="FIND"||!token)return;
    const controller=new AbortController();directoryAbort.current=controller;
    setDirectoryLoading(true);setDirectoryMoreLoading(false);setDirectoryError(null);setDirectory([]);setDirectoryPage(1);setDirectoryHasMore(false);
    const timer=setTimeout(()=>{
      void teamApi.discover(token,discoveryInput(1),controller.signal).then(v=>{
        if(controller.signal.aborted||directoryKeyRef.current!==directoryKey)return;
        setDirectory(v.teams);setDirectoryProvinces(v.facets.provinces);setDirectoryPage(v.page);setDirectoryHasMore(v.hasMore);setDirectoryReadyKey(directoryKey);
      }).catch(e=>{
        if(!controller.signal.aborted&&directoryKeyRef.current===directoryKey){setDirectoryError(e instanceof ApiRequestError?e.message:t("pd1.teamLoadError"));setDirectoryReadyKey(directoryKey);}
      }).finally(()=>{if(!controller.signal.aborted&&directoryKeyRef.current===directoryKey)setDirectoryLoading(false);});
    },250);
    return()=>{clearTimeout(timer);controller.abort();directoryAbort.current?.abort();directoryPaging.current=false;};
  },[directoryKey,t]);
  async function loadMoreTeams(){
    if(!token||directoryReadyKey!==directoryKey||!directoryHasMore||directoryLoading||directoryPaging.current||directoryPage>=500)return;
    const controller=new AbortController();directoryAbort.current=controller;directoryPaging.current=true;setDirectoryMoreLoading(true);
    try{
      const v=await teamApi.discover(token,discoveryInput(directoryPage+1),controller.signal);
      if(controller.signal.aborted||directoryKeyRef.current!==directoryKey)return;
      setDirectory(previous=>[...previous,...v.teams.filter(item=>!previous.some(old=>old.id===item.id))]);
      setDirectoryPage(v.page);setDirectoryHasMore(v.hasMore);setDirectoryError(null);
    }catch(e){if(!controller.signal.aborted&&directoryKeyRef.current===directoryKey)setDirectoryError(e instanceof ApiRequestError?e.message:t("pd1.teamLoadError"));}
    finally{if(!controller.signal.aborted&&directoryKeyRef.current===directoryKey){directoryPaging.current=false;setDirectoryMoreLoading(false);}}
  }

  async function perform(key:string,operation:()=>Promise<unknown>,after?:()=>void){
    if(busy||actionRef.current||!token||loading||!data)return;
    actionRef.current=true;
    const actorId=session?.user.id;
    const stillCurrent=()=>actorIdRef.current===actorId&&tokenRef.current===token;
    setBusy(key);setError(null);setMessage(null);
    try{
      await operation();
      if(!stillCurrent())return;
      after?.();setMessage(t("pd1.saved"));setRefresh(v=>v+1);
    }catch(e){
      if(stillCurrent())setError(e instanceof ApiRequestError?e.message:t("pd1.actionFailed"));
    }finally{if(stillCurrent()){actionRef.current=false;setBusy(null);}}
  }
  const settingsDirty=playerPreferencesChanged(preferences,savedPreferences);
  const closeSettingsEditor=()=>{
    if(busy)return;
    if(!settingsDirty){setSettingsEditor(null);return;}
    Alert.alert(t("phase88.discardTitle"),t("phase88.discardBody"),[
      {text:t("phase88.keepEditing"),style:"cancel"},
      {text:t("phase88.discard"),style:"destructive",onPress:()=>{discardPreferences();setSettingsEditor(null);}}
    ]);
  };
  useBackInterceptor(60,()=>{
    if(busy)return true;
    if(confirmLeave||confirmDecline||confirmCancelRequest||teamMenu){
      setConfirmLeave(null);setConfirmDecline(null);setConfirmCancelRequest(null);setTeamMenu(null);return true;
    }
    if(tab==="teams"&&teamPanel!=="MINE"){setTeamPanel("MINE");return true;}
    if(tab!=="overview"){choose("overview");return true;}
    return false;
  });
  const editPreferences=(patch:Partial<PlayerDashboardPreferences>)=>{
    preferencesDirtyRef.current=true;
    setPreferences(current=>({...current,...patch}));
    setSettingsError(null);setSettingsMessage(null);
  };
  const discardPreferences=()=>{
    preferencesDirtyRef.current=false;
    setPreferences(savedPreferences);
    setSettingsError(null);setSettingsMessage(null);
  };
  async function savePreferences(){
    if(busy||actionRef.current||!token||loading||!data||!settingsDirty)return;
    if(!playerPreferencesValid(preferences)){
      setSettingsError(t("pd1.preferencesInvalid"));return;
    }
    const actorId=session?.user.id;
    const next=normalizePlayerPreferences(preferences);actionRef.current=true;
    setBusy("preferences");setSettingsError(null);setSettingsMessage(null);
    try{
      const result=await playerDashboardApi.updatePreferences(token,next);
      if(actorIdRef.current!==actorId||tokenRef.current!==token)return;
      preferencesDirtyRef.current=false;
      setSavedPreferences(result.preferences);
      setPreferences(result.preferences);
      setSettingsMessage(t("pd1.saved"));
      setSettingsEditor(null);
      setRefresh(value=>value+1);
    }catch(e){
      if(actorIdRef.current===actorId&&tokenRef.current===token)
        setSettingsError(e instanceof ApiRequestError?e.message:t("pd1.actionFailed"));
    }finally{if(actorIdRef.current===actorId&&tokenRef.current===token){actionRef.current=false;setBusy(null);}}
  }
  async function saveDefaultTeam(id:string){
    if(busy||actionRef.current||!token||loading||!data||preferences.defaultTeamId=== (id||null))return;
    actionRef.current=true;
    const actorId=session?.user.id;
    setBusy("default:"+id);setSettingsError(null);setSettingsMessage(null);
    try{
      const result=await playerDashboardApi.updatePreferences(token!,{defaultTeamId:id||null});
      if(actorIdRef.current!==actorId||tokenRef.current!==token)return;
      setSavedPreferences(result.preferences);
      setPreferences(draft=>({...draft,defaultTeamId:result.preferences.defaultTeamId}));
      setSettingsMessage(t("pd1.saved"));
      setRefresh(value=>value+1);
    }catch(e){
      if(actorIdRef.current===actorId&&tokenRef.current===token){
        const message=e instanceof ApiRequestError?e.message:t("pd1.actionFailed");
        setSettingsError(message);
        setError(message);
      }
    }finally{if(actorIdRef.current===actorId&&tokenRef.current===token){actionRef.current=false;setBusy(null);}}
  }
  const teams=data?.teams??[];
  const selected=teams.find(x=>x.id===data?.selectedTeamId)??teams[0]??null;
  const selectedRole=data?.profile.teams.find(x=>x.id===selected?.id)?.role??null;
  const pendingInvites=(data?.invitations??[])
    .filter(x=>x.status==="PENDING"&&Date.parse(x.expiresAt)>Date.now())
    .sort((a,b)=>Date.parse(a.expiresAt)-Date.parse(b.expiresAt));
  const pendingRequests=data?.requests.filter(x=>x.status==="PENDING")??[];
  const memberTeams=teams.filter(x=>x.name.toLocaleLowerCase().includes(memberQuery.trim().toLocaleLowerCase()))
    .sort((a,b)=>Number(b.id===selected?.id)-Number(a.id===selected?.id));
  const visibleRequests=(data?.requests??[]).filter(x=>
    requestFilter==="ALL"||(requestFilter==="PENDING"?x.status==="PENDING":x.status!=="PENDING"));
  // The API permits a new join request only for verified basic accounts without a role.
  const canRequestJoin=session?.user.emailVerified===true&&(session?.user.roles.length??0)===0;
  const matches=data?.recentMatches??[];
  const discover=directoryReadyKey===directoryKey?directory.filter(x=>x.status==="ACTIVE"):[];
  const provinces=[...new Set([...directoryProvinces,...(provinceFilter?[provinceFilter]:[])])].sort();
  const chooseTeamPanel=(value:TeamPanel)=>{
    setTeamPanel(value);setConfirmDecline(null);setConfirmCancelRequest(null);setConfirmLeave(null);setTeamMenu(null);
  };
  const renderInvitation=(invite:TeamInvitationDto)=><Card key={invite.id} testID={"player-team-invite-"+invite.id} style={styles.memberTeamCard}>
    <View style={[styles.memberTeamHeader,{flexDirection:isRTL?"row-reverse":"row"}]}>
      <View style={styles.inviteLogo}><Ionicons name="mail-outline" size={24} color={colors.primary}/></View>
      <View style={styles.memberTeamInfo}>
        <AppText weight="bold">{invite.teamName}</AppText>
        <AppText variant="caption" muted>{t("teams.invitedAs",{role:t(`teams.role.${invite.role}` as never)})}</AppText>
        <AppText variant="caption" muted>{tr("expires")}: {date(invite.expiresAt)}</AppText>
      </View>
      <AppText variant="caption" style={{color:colors.warning}}>{tr("filterPending")}</AppText>
    </View>
    <View style={styles.teamDivider}/>
    {confirmDecline===invite.id?<View style={styles.teamConfirmBox}>
      <AppText>{tr("confirmDecline")}</AppText>
      <View style={[styles.teamActionGrid,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <Button style={styles.teamActionButton} label={t("teams.decline")} variant="danger"
          disabled={busy!==null} loading={busy===invite.id} onPress={()=>void perform(invite.id,
            ()=>teamApi.declineInvitation(token!,invite.id),()=>setConfirmDecline(null))}/>
        <Button style={styles.teamActionButton} label={t("common.cancel")} variant="secondary" disabled={busy!==null} onPress={()=>setConfirmDecline(null)}/>
      </View>
    </View>:<View style={[styles.teamActionGrid,{flexDirection:isRTL?"row-reverse":"row"}]}>
      <Button style={styles.teamActionButton} label={t("teams.accept")} loading={busy===invite.id}
        disabled={busy!==null} onPress={()=>void perform(invite.id,()=>teamApi.acceptInvitation(token!,invite.id),()=>chooseTeamPanel("MINE"))}/>
      <Button style={styles.teamActionButton} label={t("teams.decline")} variant="secondary" disabled={busy!==null} onPress={()=>setConfirmDecline(invite.id)}/>
    </View>}
  </Card>;
  const profile=data?.profile;
  const hasManager=session?.user.roles.includes("TEAM_MANAGER")??false;
  const hasOwner=session?.user.roles.includes("VENUE_OWNER")??false;

  return <Screen showHeader fixedContent={<>
    <View style={[styles.identityRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
      <View style={styles.identityAvatar}>
        {profile?.imageUrl?<Image source={{uri:resolveMediaImageUrl(profile.imageUrl)??profile.imageUrl}} style={styles.avatarImage}/>:
          <Ionicons name="person-outline" size={24} color={colors.primary}/>}
      </View>
      <View style={{flex:1,alignItems:isRTL?"flex-end":"flex-start"}}>
        <AppText weight="bold" numberOfLines={1}>{profile?.publicDisplayName??session?.user.displayName??tr("playerDashboard")}</AppText>
        <AppText variant="caption" muted>{selected?.name??tr("noCurrentTeam")}</AppText>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={t("pd1.refreshDashboard")}
        accessibilityState={{disabled:loading||busy!==null}}
        testID="player-refresh-dashboard" disabled={loading||busy!==null}
        onPress={()=>{setError(null);setMessage(null);setRefresh(value=>value+1);}}
        style={styles.alertButton}>
        <Ionicons name="refresh-outline" size={23}
          color={loading||busy!==null?colors.textMuted:colors.primary}/>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={t("notifications.title")}
        onPress={()=>router.push("/notifications")} style={styles.alertButton}>
        <Ionicons name="notifications-outline" size={24} color={colors.primary}/>
      </Pressable>
    </View>

    <ScrollView ref={navRef} horizontal showsHorizontalScrollIndicator={false} style={styles.nav}
      onLayout={e=>{navViewport.current=e.nativeEvent.layout.width;focusTab(tab);}}
      onContentSizeChange={width=>{navWidth.current=width;focusTab(tab);}}
      contentContainerStyle={{flexDirection:isRTL?"row-reverse":"row",gap:spacing.sm,
        paddingHorizontal:0,paddingVertical:spacing.xs,alignItems:"center",flexGrow:1}}>
      {sections.map(item=><Pressable key={item.id} accessibilityRole="tab"
        accessibilityState={{selected:tab===item.id}}
        onLayout={(e:LayoutChangeEvent)=>{cells.current[item.id]=e.nativeEvent.layout;if(tab===item.id)focusTab(tab);}}
        onPress={()=>choose(item.id)} style={[styles.navTab,compactTabs&&[styles.navTabCompact,{width:Math.floor((Math.min(width,720)-64)/5)}],tab===item.id&&styles.navActive]}>
        <Ionicons name={item.icon} color={tab===item.id?colors.primary:colors.textMuted} size={18}/>
        <AppText variant="caption" weight="semibold" numberOfLines={2} style={[{textAlign:"center",fontSize:11},tab===item.id?{color:colors.primary}:undefined]}>
          {tr("tab."+item.id)}
        </AppText>
      </Pressable>)}
    </ScrollView>
    {tab==="teams"&&data?<TeamPanelNavigation selected={teamPanel} onSelect={chooseTeamPanel} items={[
      {id:"MINE",label:tr("teamPanel.MINE"),count:teams.length},
      {id:"INVITES",label:tr("teamPanel.INVITES"),count:pendingInvites.length},
      {id:"REQUESTS",label:tr("teamPanel.REQUESTS"),count:pendingRequests.length},
      {id:"FIND",label:tr("teamPanel.FIND")}
    ]}/>:null}
    {tab==="activity"?<SectionNavigation kind="activity" items={activityTabs}
      selected={activityTab} onSelect={setActivityTab}/>:null}
    {tab==="career"?<SectionNavigation kind="career" items={careerTabs}
      selected={careerTab} onSelect={setCareerTab}/>:null}
    </>} style={{paddingTop:spacing.sm}}>
    {error?<Card><AppText style={{color:colors.danger}}>{error}</AppText>
      <Button label={t("common.retry")} variant="secondary" onPress={()=>setRefresh(x=>x+1)}/></Card>:null}
    {message?<Card style={{backgroundColor:colors.primarySoft}}>
      <AppText style={{color:colors.primary}}>{message}</AppText></Card>:null}
    {/* Keep the outer ScrollView from clamping upward when switching between
        tabs with very different content heights. */}
    <View testID="player-dashboard-tab-content" style={{minHeight:viewportHeight,gap:spacing.md}}>
    {loading?<DataLoadingState variant="dashboard" minHeight={440}/>:data?<>
      {tab==="overview"?<View testID="player-overview-content" style={styles.overview}>
        <View style={styles.overviewHero}>
          <View style={[styles.overviewChips,{flexDirection:isRTL?"row-reverse":"row"}]}>
            {profile?.position?<View style={styles.overviewChip}>
              <Ionicons name="football-outline" size={14} color={colors.primary}/>
              <AppText variant="caption" weight="semibold">{t(`teams.position.${profile.position}` as never)}</AppText>
            </View>:null}
            {selectedRole?<View style={styles.overviewChip}>
              <AppText variant="caption" weight="semibold">{t(`teams.role.${selectedRole}` as never)}</AppText>
            </View>:null}
            <Button label={tr("editProfile")} variant="ghost" style={{flex:1}} onPress={()=>router.push("/profile/player")}/>
          </View>
          {selected&&data.whatsappGroups?.[selected.id]?<WhatsAppGroupButton url={data.whatsappGroups[selected.id]!}/>:null}
        </View>
        <Card style={styles.overviewSection}>
          <OverviewTitle icon="calendar-outline" label={tr("nextMatch")}/>
          {data.nextMatch?<View style={styles.sectionBody}>
            <View style={styles.matchBanner}>
              <AppText variant="bodyLarge" weight="bold" numberOfLines={2}
                style={styles.matchTeamName}>{data.nextMatch.homeTeamName}</AppText>
              <View style={styles.vsCircle}><AppText weight="bold" forceLtr
                style={styles.vsLabel}>VS</AppText></View>
              <AppText variant="bodyLarge" weight="bold" numberOfLines={2}
                style={styles.matchTeamName}>{data.nextMatch.awayTeamName}</AppText>
            </View>
            {data.nextMatch.startsAt?<View style={[styles.overviewLine,{flexDirection:isRTL?"row-reverse":"row"}]}>
              <Ionicons name="time-outline" size={17} color={colors.textMuted}/>
              <AppText muted variant="caption">{date(data.nextMatch.startsAt)}</AppText>
            </View>:null}
            <Button label={tr("matchDetails")} onPress={()=>router.push({
              pathname:"/competitions/[competitionId]/matches/[matchId]",
              params:{competitionId:data.nextMatch!.competitionId,matchId:data.nextMatch!.id},
            })}/>
          </View>:<View style={[styles.overviewEmpty,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <Ionicons name="calendar-clear-outline" size={22} color={colors.textMuted}/>
            <AppText muted style={{flex:1}}>{tr("noNextMatch")}</AppText>
          </View>}
        </Card>
        <View testID="player-overview-stats" style={styles.stats}>
          <Stat label={tr("matchesPlayed")} value={data.stats.matches} icon="football-outline"/>
          <Stat label={tr("goals")} value={data.stats.goals} icon="radio-button-on-outline"/>
          <Stat label={tr("assists")} value={data.stats.assists} icon="git-merge-outline"/>
          <Stat label={tr("awards")} value={data.stats.awards} icon="trophy-outline"/>
        </View>
        <Card testID="player-dashboard-quick-actions" style={styles.overviewSection}>
          <OverviewTitle icon="flash-outline" label={tr("quickActions")}/>
          <View style={[styles.overviewActions,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <Button label={tr("openProgram")} variant="secondary" style={styles.overviewAction}
              onPress={()=>{setActivityTab("schedule");choose("activity");}}/>
            <Button label={tr("openCareer")} variant="secondary" style={styles.overviewAction}
              onPress={()=>{setCareerTab("statistics");choose("career");}}/>
            <Button label={tr("openNotifications")} variant="secondary"
              style={styles.overviewAction} onPress={()=>router.push("/notifications")}/>
          </View>
        </Card>
        <Card style={styles.overviewSection}>
          <OverviewTitle icon="notifications-outline" label={tr("needsAttention")}/>
          {pendingInvites.length===0&&pendingRequests.length===0&&
            data.activities.filter(a=>!a.availability&&Date.parse(a.startsAt)>Date.now()).length===0?
            <View style={[styles.overviewEmpty,{flexDirection:isRTL?"row-reverse":"row"}]}>
              <Ionicons name="checkmark-circle-outline" size={22} color={colors.success}/>
              <AppText muted style={{flex:1}}>{tr("noUrgentItems")}</AppText>
            </View>:null}
          {pendingInvites.length>0?<Button variant="secondary"
            label={tr("pendingInvitations")+" ("+pendingInvites.length+")"}
            onPress={()=>{setTeamPanel("INVITES");choose("teams");}}/>:null}
          {pendingRequests.length>0?<Button variant="secondary"
            label={tr("pendingRequestsCount")+" ("+pendingRequests.length+")"}
            onPress={()=>{setTeamPanel("REQUESTS");choose("teams");}}/>:null}
          {data.activities.filter(a=>!a.availability).slice(0,3).map(a=>
            <View key={a.id} style={styles.overviewItem}>
              <AppText weight="semibold">{a.title}</AppText>
              <View style={[styles.overviewLine,{flexDirection:isRTL?"row-reverse":"row"}]}>
                <Ionicons name="time-outline" size={15} color={colors.textMuted}/>
                <AppText variant="caption" muted>{date(a.startsAt)}</AppText>
              </View>
              <Button label={tr("respondToActivity")} variant="secondary"
                onPress={()=>router.push({pathname:"/teams/[teamId]/activities",
                  params:{teamId:a.teamId}})}/>
            </View>)}
        </Card>
        <Card style={styles.overviewSection}>
          <OverviewTitle icon="calendar-number-outline" label={tr("upcomingActivities")}/>
          {data.activities.length===0?<View style={[styles.overviewEmpty,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <Ionicons name="calendar-outline" size={22} color={colors.textMuted}/>
            <AppText muted style={{flex:1}}>{tr("noUpcomingActivities")}</AppText>
          </View>:null}
          {data.activities.slice(0,3).map(a=><View key={a.id} style={styles.overviewItem}>
            <AppText weight="semibold">{a.title}</AppText>
            <View style={[styles.overviewLine,{flexDirection:isRTL?"row-reverse":"row"}]}>
              <Ionicons name="time-outline" size={15} color={colors.textMuted}/>
              <AppText variant="caption" muted>{date(a.startsAt)}</AppText>
            </View>
            <Button label={tr("openActivity")} variant="secondary"
              onPress={()=>router.push({pathname:"/teams/[teamId]/activities",
                params:{teamId:a.teamId}})}/>
          </View>)}
        </Card>
        <Card style={styles.overviewSection}>
          <OverviewTitle icon="stats-chart-outline" label={tr("recentPerformance")}/>
          <Button label={tr("openCareer")} variant="ghost" onPress={()=>{setCareerTab("history");choose("career");}}/>
          {matches.length===0?<View style={[styles.overviewEmpty,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <Ionicons name="stats-chart-outline" size={22} color={colors.textMuted}/>
            <AppText muted style={{flex:1}}>{tr("noRecentMatches")}</AppText>
          </View>:null}
          {matches.slice(0,3).map(match=><View key={match.matchId} style={styles.overviewItem}>
            <AppText variant="caption" muted>
              {match.startsAt?date(match.startsAt):tr("unscheduled")}</AppText>
            <View style={[styles.performanceRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
              <View style={styles.performancePill}>
                <Ionicons name="football-outline" size={15} color={colors.primary}/>
                <AppText weight="semibold">{tr("goals")}: {match.goals}</AppText>
              </View>
              <View style={styles.performancePill}>
                <Ionicons name="git-merge-outline" size={15} color={colors.primary}/>
                <AppText weight="semibold">{tr("assists")}: {match.assists}</AppText>
              </View>
            </View>
          </View>)}
        </Card>
      </View>:null}

      {tab==="teams"?<>
        {teamPanel==="MINE"?<>
          {teams.length>0?<TextField label={tr("filterMyTeams")} value={memberQuery} onChangeText={setMemberQuery}/>:null}
          {teams.length>0&&memberTeams.length===0?<Card>
            <AppText muted>{tr("noFilteredTeams")}</AppText>
          </Card>:null}
          {!teams.length?<Card><AppText muted>{tr("noTeams")}</AppText>
            <Button label={tr("findTeam")} onPress={()=>setTeamPanel("FIND")}/></Card>:null}
          {memberTeams.map(team=>{
            const member=data.profile.teams.find(x=>x.id===team.id);
            const isDefault=team.id===selected?.id;
            return <Card key={team.id} testID={"player-team-card-"+team.id}
              style={[styles.memberTeamCard,isDefault&&styles.defaultMemberCard]}>
              <View style={[styles.memberTeamHeader,{flexDirection:isRTL?"row-reverse":"row"}]}>
                <View style={styles.memberTeamLogo}>
                  {team.logoUrl?<Image source={{uri:resolveMediaImageUrl(team.logoUrl)??team.logoUrl}}
                    style={styles.avatarImage} resizeMode="cover"/>:
                    <Ionicons name="shield-outline" size={29} color={colors.primary}/>}
                </View>
                <View style={styles.memberTeamInfo}>
                  <AppText variant="bodyLarge" weight="bold" numberOfLines={2}>
                    {team.name}</AppText>
                  <View style={[styles.memberTeamLocation,{flexDirection:isRTL?"row-reverse":"row"}]}>
                    <Ionicons name="location-outline" size={15} color={colors.textMuted}/>
                    <AppText variant="caption" muted numberOfLines={1} style={{flexShrink:1}}>
                      {team.city} · {member?.role?t(`teams.role.${member.role}` as never):tr("member")}</AppText>
                  </View>
                  {isDefault?<View testID="player-default-team-badge" style={styles.defaultTeamBadge}>
                    <Ionicons name="checkmark-circle" size={13} color={colors.primary}/>
                    <AppText variant="caption" weight="semibold" style={styles.defaultTeamText}>{tr("defaultTeam")}</AppText>
                  </View>:null}
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel={tr("tab.more")}
                  accessibilityState={{expanded:teamMenu===team.id}} style={styles.alertButton}
                  onPress={()=>{setTeamMenu(teamMenu===team.id?null:team.id);setConfirmLeave(null);}}>
                  <Ionicons name="ellipsis-vertical" size={20} color={colors.textMuted}/>
                </Pressable>
              </View>
              <View style={styles.teamDivider}/>
              <View style={[styles.teamActionGrid,{flexDirection:isRTL?"row-reverse":"row"}]}>
                <Button style={styles.teamActionButton} label={tr("viewTeam")}
                  variant="secondary"
                  labelStyle={{fontSize:13}}
                  onPress={()=>router.push({pathname:"/teams/[teamId]",params:{teamId:team.id}})}/>
                <Button style={styles.teamActionButton} label={tr("teamActivities")}
                  variant="secondary"
                  labelStyle={{fontSize:13}}
                  onPress={()=>router.push({pathname:"/teams/[teamId]/activities",params:{teamId:team.id}})}/>
                {data.whatsappGroups?.[team.id]&&isWhatsAppGroupInviteLink(data.whatsappGroups[team.id]!)?<WhatsAppGroupButton compact url={data.whatsappGroups[team.id]!}/>:null}
              </View>
              {!isDefault&&teamMenu===team.id?<Button label={tr("makeDefault")} variant="secondary"
                style={styles.teamFullButton} icon={<Ionicons name="star-outline" size={18}
                  color={colors.primary}/>} disabled={busy!==null}
                loading={busy==="default:"+team.id}
                onPress={()=>{setTeamMenu(null);void saveDefaultTeam(team.id);}}/>:null}
              {team.managerUserId!==session?.user.id&&teamMenu===team.id?<View style={styles.teamFooter}>
                {confirmLeave===team.id?<View style={styles.leaveConfirm}>
                  <AppText style={{color:colors.danger}}>{tr("confirmLeave")}</AppText>
                  <View style={[styles.teamActionGrid,{flexDirection:isRTL?"row-reverse":"row"}]}>
                    <Button style={styles.teamActionButton} variant="danger"
                      label={tr("leaveTeam")} loading={busy==="leave:"+team.id}
                      disabled={busy!==null}
                      onPress={()=>void perform("leave:"+team.id,
                        ()=>playerDashboardApi.leaveTeam(token!,team.id),
                        ()=>{setConfirmLeave(null);setTeamMenu(null);})}/>
                    <Button style={styles.teamActionButton} variant="secondary"
                      label={t("common.cancel")} disabled={busy!==null}
                      onPress={()=>setConfirmLeave(null)}/>
                  </View>
                </View>:<Pressable accessibilityRole="button"
                  testID="player-leave-team-trigger"
                  accessibilityLabel={tr("leaveTeam")}
                  accessibilityState={{disabled:busy!==null}}
                  disabled={busy!==null}
                  style={({pressed})=>[styles.leaveControl,pressed&&styles.optionPressed]}
                  onPress={()=>setConfirmLeave(team.id)}>
                  <Ionicons name="exit-outline" size={17} color={colors.danger}/>
                  <AppText weight="semibold" style={styles.leaveText}>
                    {tr("leaveTeam")}</AppText>
                </Pressable>}
              </View>:null}
            </Card>;
          })}
        </>:null}
        {teamPanel==="MINE"&&pendingInvites.length>0?<View testID="player-team-invitation-preview" style={{gap:spacing.sm}}>
          <View style={[styles.teamListHeading,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <AppText weight="bold" style={{flex:1}}>{tr("pendingInvitations")}</AppText>
            <Button label={t("competition.redesign.viewAll")} variant="ghost" onPress={()=>chooseTeamPanel("INVITES")}/>
          </View>
          {pendingInvites.slice(0,2).map(renderInvitation)}
        </View>:null}
        {teamPanel==="INVITES"?<>
          {!pendingInvites.length?<Card><AppText muted>{tr("noInvites")}</AppText></Card>:null}
          {pendingInvites.map(renderInvitation)}
        </>:null}
        {teamPanel==="REQUESTS"?<>
          <OptionSelect<"ALL"|"PENDING"|"RESOLVED"> testID="player-team-request-filter" label={tr("requestFilter")} value={requestFilter} onChange={v=>{setRequestFilter(v);setConfirmCancelRequest(null);}}
            options={[{value:"ALL",label:tr("filterAll")},{value:"PENDING",label:tr("filterPending")},{value:"RESOLVED",label:tr("filterHistory")}]}/>
          {!data.requests.length?<Card><AppText muted>{tr("noRequests")}</AppText></Card>:null}
          {data.requests.length>0&&visibleRequests.length===0?<Card>
            <AppText muted>{tr("noFilteredRequests")}</AppText>
          </Card>:null}
          {visibleRequests.map(req=><Card key={req.id} style={styles.memberTeamCard}>
            <View style={[styles.memberTeamHeader,{flexDirection:isRTL?"row-reverse":"row"}]}><View style={styles.inviteLogo}><Ionicons name="shield-outline" size={22} color={colors.primary}/></View><AppText weight="bold" style={{flex:1}}>{req.teamName}</AppText></View>
            <View style={[styles.requestStatusRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
              <View style={[styles.requestStatusBadge,
                req.status==="PENDING"&&styles.requestStatusPending]}>
                <AppText variant="caption" weight="semibold"
                  style={{color:req.status==="PENDING"?colors.primary:colors.textMuted}}>
                  {tr("requestStatus."+req.status)}</AppText>
              </View>
              <AppText variant="caption" muted>{date(req.createdAt)}</AppText>
            </View>
            {req.respondedAt?<AppText variant="caption" muted>
              {tr("respondedAt")}: {date(req.respondedAt)}</AppText>:null}
            <View style={styles.actions}>
              <Button label={tr("viewTeam")} variant="secondary" onPress={()=>router.push({
                pathname:"/teams/[teamId]",params:{teamId:req.teamId}})}/>
              {req.status==="PENDING"?(confirmCancelRequest===req.id?
                <View style={styles.teamConfirmBox}>
                  <AppText>{tr("confirmCancelRequest")}</AppText>
                  <View style={[styles.actions,{flexDirection:isRTL?"row-reverse":"row"}]}>
                    <Button label={tr("cancelRequest")} variant="danger"
                      disabled={busy!==null} loading={busy===req.id}
                      onPress={()=>void perform(req.id,
                        ()=>playerDashboardApi.cancelRequest(token!,req.id),
                        ()=>setConfirmCancelRequest(null))}/>
                    <Button label={t("common.cancel")} variant="secondary"
                      disabled={busy!==null} onPress={()=>setConfirmCancelRequest(null)}/>
                  </View>
                </View>:
                <Button label={tr("cancelRequest")} variant="ghost"
                  disabled={busy!==null} onPress={()=>setConfirmCancelRequest(req.id)}/>):null}
            </View>
          </Card>)}
        </>:null}
        {teamPanel==="FIND"?<>
          <Card>
            <TextField label={tr("searchTeams")} value={teamQuery} maxLength={120} onChangeText={setTeamQuery}/>
            <OptionSelect label={tr("province")} value={provinceFilter} onChange={setProvinceFilter}
              options={[{value:"",label:tr("allProvinces")},...provinces.map(province=>({value:province,label:province}))]}/>
            <AppText variant="caption" muted>{tr("findHint")}</AppText>
            {!canRequestJoin?<View style={styles.teamNotice}>
              <Ionicons name="information-circle-outline" color={colors.primary} size={20}/>
              <AppText variant="caption" style={{flex:1}}>{tr("findPlayerNotice")}</AppText>
            </View>:null}
          </Card>
          {directoryReadyKey===directoryKey&&directoryError?<Card>
            <AppText style={{color:colors.danger}}>{directoryError}</AppText>
            <Button variant="secondary" label={t("common.retry")}
              onPress={()=>discover.length&&directoryHasMore?void loadMoreTeams():setRefresh(x=>x+1)}/>
          </Card>:null}
          {directoryLoading||directoryReadyKey!==directoryKey?<DataLoadingState variant="list" minHeight={180}/>:null}
          {!directoryLoading&&directoryReadyKey===directoryKey&&!directoryError&&!discover.length?
            <Card><AppText muted>{tr("noResults")}</AppText></Card>:null}
          {!directoryLoading&&directoryReadyKey===directoryKey?discover.map(team=><Card key={team.id} style={styles.memberTeamCard}>
            <View style={[styles.memberTeamHeader,{flexDirection:isRTL?"row-reverse":"row"}]}>
              <View style={styles.directoryTeamLogo}>
                {team.logoUrl?<Image source={{uri:resolveMediaImageUrl(team.logoUrl)??team.logoUrl}} style={styles.avatarImage} resizeMode="cover"/>:<Ionicons name="shield-outline" size={25} color={colors.primary}/>}
              </View>
              <View style={styles.memberTeamInfo}>
                <AppText variant="bodyLarge" weight="bold" numberOfLines={2}>{team.name}</AppText>
                <View style={[styles.memberTeamLocation,{flexDirection:isRTL?"row-reverse":"row"}]}>
                  <Ionicons name="location-outline" size={15} color={colors.textMuted}/>
                  <AppText variant="caption" muted numberOfLines={1}>
                    {team.province||team.city}</AppText>
                </View>
                <AppText variant="caption" muted>
                  {tr("members")}: {team.rosterCount}</AppText>
              </View>
            </View>
            <View style={styles.teamDivider}/>
            <View style={[styles.teamActionGrid,{flexDirection:isRTL?"row-reverse":"row"}]}>
              <Button style={styles.teamActionButton} label={tr("viewTeam")}
                variant="secondary"
                onPress={()=>router.push({pathname:"/teams/[teamId]",params:{teamId:team.id}})}/>
              {canRequestJoin?<Button style={styles.teamActionButton}
                label={team.myMembershipRole?tr("alreadyMember"):
                  team.joinRequestStatus==="PENDING"?tr("requested"):
                  !team.allowJoinRequests?tr("requestClosed"):tr("requestJoin")}
                disabled={busy!==null||Boolean(team.myMembershipRole)||
                  team.joinRequestStatus==="PENDING"||!team.allowJoinRequests}
                loading={busy===team.id} onPress={()=>void perform(team.id,
                  ()=>teamApi.requestJoin(token!,team.id))}/>:null}
            </View>
          </Card>):null}
          {directoryReadyKey===directoryKey&&directoryHasMore&&!directoryLoading&&directoryPage<500?<Button label={t("teams.phase2.showMore")} variant="secondary" loading={directoryMoreLoading} disabled={directoryMoreLoading} onPress={()=>void loadMoreTeams()}/>:null}
        </>:null}
      </>:null}

      {tab==="settings"?<View testID="player-settings-panel" style={styles.settingsPanel}>
        <Card style={styles.settingsCard}>
          <OverviewTitle icon="person-circle-outline" label={tr("playerProfile")}/>
          <SettingRow icon="person-outline" label={tr("editProfile")} onPress={()=>router.push("/profile/player")}/>
          <SettingRow icon="eye-outline" label={tr("privacyStatus")}
            value={t(`teams.profileVisibility.${profile?.visibility??"PUBLIC"}` as never)}
            onPress={()=>router.push("/profile/player")}/>
          <SettingRow icon="document-text-outline" label={tr("biography")} onPress={()=>setSettingsEditor("biography")}/>
          <SettingRow icon="location-outline" label={tr("province")} value={preferences.province??undefined} onPress={()=>setSettingsEditor("location")}/>
          <SettingRow icon="options-outline" label={tr("careerPreferences")} onPress={()=>setSettingsEditor("playing")}/>
          <SettingRow icon="eye-outline" label={t("phase96.publicCareerDetails")} value={t(preferences.publicCareerDetails?"phase96.publicDetailsOn":"phase96.publicDetailsOff")} onPress={()=>setSettingsEditor("playing")}/>
          <OptionSelect label={tr("defaultTeam")} value={preferences.defaultTeamId??""}
            onChange={id=>{if(!busy)void saveDefaultTeam(id);}}
            options={[{value:"",label:tr("automatic")},...teams.map(x=>({value:x.id,label:x.name}))]}/>
        </Card>
        {settingsEditor?<Modal transparent visible animationType="fade" onRequestClose={closeSettingsEditor}>
          <View style={styles.editorBackdrop}>
            <Pressable accessibilityRole="button" accessibilityLabel={t("common.cancel")}
              style={StyleSheet.absoluteFill} onPress={closeSettingsEditor}/>
            <View accessibilityViewIsModal style={styles.editorSheet}>
              <ScrollView keyboardShouldPersistTaps="handled" style={{flexGrow:0}} contentContainerStyle={{gap:spacing.sm}}>
                <View testID="player-preference-editor" style={{gap:spacing.sm}}>
                  <OverviewTitle icon="options-outline" label={tr(settingsEditor==="biography"?"biography":settingsEditor==="location"?"province":"careerPreferences")}/>
                  <AppText variant="caption" muted>{settingsDirty?tr("unsavedPreferences"):tr("preferencesCurrent")}</AppText>
                  {settingsEditor==="biography"?<><TextField label={tr("biography")} multiline value={preferences.biography??""}
                    onChangeText={v=>editPreferences({biography:v})} maxLength={500}/>
                    <AppText variant="caption" muted forceLtr>{(preferences.biography??"").length}/500</AppText></>:null}
                  {settingsEditor==="location"?<>
                    <TextField label={tr("province")} value={preferences.province??""} maxLength={80} onChangeText={v=>editPreferences({province:v})}/>
                    <TextField label={tr("district")} value={preferences.district??""} maxLength={80} onChangeText={v=>editPreferences({district:v})}/>
                  </>:null}
                  {settingsEditor==="playing"?<>
                    <OptionSelect label={tr("secondaryPosition")} value={preferences.secondaryPosition??""}
                      onChange={v=>editPreferences({secondaryPosition:v?v as PlayerPosition:null})}
                      options={[{value:"",label:tr("none")},...positions.map(id=>({value:id,label:t(`teams.position.${id}` as never)}))]}/>
                    <OptionSelect label={tr("preferredFoot")} value={preferences.preferredFoot??""}
                      onChange={v=>editPreferences({preferredFoot:v?v as "LEFT"|"RIGHT"|"BOTH":null})}
                      options={["","LEFT","RIGHT","BOTH"].map(id=>({value:id,label:tr(id?"foot."+id:"none")}))}/>
                  </>:null}
                  {settingsEditor==="playing"?<OptionSelect compact label={t("phase96.publicCareerDetails")} value={preferences.publicCareerDetails?"PUBLIC":"PRIVATE"} onChange={v=>editPreferences({publicCareerDetails:v==="PUBLIC"})} options={[{value:"PRIVATE",label:t("phase96.publicDetailsOff")},{value:"PUBLIC",label:t("phase96.publicDetailsOn")}]}/>:null}
                  <AppText variant="caption" muted>{t("phase96.consentHint")}</AppText>
                  {settingsError?<AppText accessibilityRole="alert" style={{color:colors.danger}}>{settingsError}</AppText>:null}
                  <View style={[styles.settingsActions,{flexDirection:isRTL?"row-reverse":"row"}]}>
                    <Button label={tr("savePreferences")} style={styles.settingsAction}
                      loading={busy==="preferences"} disabled={busy!==null||!settingsDirty} onPress={()=>void savePreferences()}/>
                    <Button label={settingsDirty?tr("discardPreferences"):t("common.cancel")} variant="secondary"
                      style={styles.settingsAction} disabled={busy!==null} onPress={closeSettingsEditor}/>
                  </View>
                </View>
              </ScrollView>
            </View>
          </View>
        </Modal>:null}
        {settingsError?<Card testID="player-settings-error">
          <AppText accessibilityRole="alert" style={{color:colors.danger}}>{settingsError}</AppText>
          <Button variant="secondary" label={t("common.retry")}
            onPress={()=>setSettingsError(null)}/>
        </Card>:null}
        {settingsMessage?<Card style={{backgroundColor:colors.primarySoft}}>
          <AppText accessibilityLiveRegion="polite" style={{color:colors.primary}}>
            {settingsMessage}</AppText>
        </Card>:null}
        <Card style={styles.settingsCard}>
          <OverviewTitle icon="lock-closed-outline" label={tr("accountSecurity")}/>
          <View style={[styles.settingsRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <Ionicons name={session?.user.emailVerified?"shield-checkmark-outline":"warning-outline"}
              size={20} color={session?.user.emailVerified?colors.success:colors.warning}/>
            <AppText variant="caption" style={{flex:1}}>
              {session?.user.emailVerified?t("security.emailVerified"):t("security.emailUnverified")}
            </AppText>
          </View>
          <SettingRow icon="mail-outline" label={session?.user.emailVerified?t("security.emailChange"):t("security.emailAdd")} onPress={()=>router.push("/profile/email")}/>
          <SettingRow icon="lock-closed-outline" label={t("security.credentials")} onPress={()=>router.push("/profile/credentials")}/>
          <SettingRow icon="person-circle-outline" label={tr("accountPreferences")} onPress={()=>router.push("/profile/account")}/>
        </Card>
        <Card style={styles.settingsCard}>
          <OverviewTitle icon="notifications-outline" label={tr("notificationSettings")}/>
          <SettingRow icon="notifications-outline" label={tr("openNotificationPreferences")} onPress={()=>router.push("/notifications/preferences")}/>
          <SettingRow icon="mail-unread-outline" label={tr("openNotifications")} onPress={()=>router.push("/notifications")}/>
        </Card>
        {(hasManager||hasOwner)?<Button label={tr("otherRoleDashboard")} variant="secondary"
          onPress={()=>router.push(hasManager?"/dashboard":"/owner/competitions")}/>:null}
      </View>:null}

      {tab==="activity"?<PlayerActivityTabs tab={activityTab} token={token!} teams={teams}/>:null}
      {tab==="career"?<PlayerCareerTabs tab={careerTab} token={token!}/>:null}
    </>:null}
    </View>
  </Screen>;
}
const styles=StyleSheet.create({
  teamPanelNav:{gap:4,alignItems:"stretch"},
  teamPanelItem:{flex:1,minWidth:0,minHeight:44,borderRadius:radius.sm,padding:4,alignItems:"center",justifyContent:"center",backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border},
  teamPanelWide:{flexBasis:"46%"},
  teamPanelActive:{backgroundColor:colors.primary,borderColor:colors.primary},
  defaultMemberCard:{borderColor:colors.primaryBorder},
  inviteLogo:{width:42,height:42,backgroundColor:colors.primarySoft,borderRadius:radius.md,alignItems:"center",justifyContent:"center"},
  settingLink:{minHeight:50,alignItems:"center",gap:spacing.sm,borderTopWidth:1,borderColor:colors.border,paddingVertical:spacing.xs},
  editorBackdrop:{flex:1,justifyContent:"center",padding:spacing.md,backgroundColor:colors.overlay},
  editorSheet:{maxHeight:"85%",width:"100%",maxWidth:480,alignSelf:"center",backgroundColor:colors.surface,borderRadius:radius.lg,padding:spacing.md},
  settingsPanel:{gap:spacing.sm},
  settingsCard:{gap:spacing.xs,padding:spacing.sm},
  settingsRow:{alignItems:"center",gap:spacing.sm},
  settingsActions:{gap:spacing.sm,flexWrap:"wrap"},
  settingsAction:{flexGrow:1,flexBasis:150,minWidth:125},
  identityRow:{alignItems:"center",gap:spacing.md},
  identityAvatar:{height:44,width:44,borderRadius:22,alignItems:"center",
    justifyContent:"center",backgroundColor:colors.primarySoft,overflow:"hidden"},
  avatarImage:{width:"100%",height:"100%"},
  alertButton:{width:44,height:44,alignItems:"center",justifyContent:"center"},
  badge:{position:"absolute",top:5,right:6,width:8,height:8,borderRadius:4,backgroundColor:colors.danger},
  nav:{borderBottomWidth:1,borderColor:colors.border,backgroundColor:colors.background,flexGrow:0,flexShrink:0},
  navTabCompact:{minWidth:0,paddingHorizontal:2},
  navTab:{alignItems:"center",gap:2,paddingVertical:spacing.xs,paddingHorizontal:spacing.sm,
    borderBottomWidth:2,borderBottomColor:"transparent",minWidth:65,minHeight:48,
    borderTopLeftRadius:radius.sm,borderTopRightRadius:radius.sm},
  navActive:{backgroundColor:colors.primarySoft,borderBottomColor:colors.primary,borderRadius:radius.sm},
  optionPressed:{opacity:.78},
  playerPhoto:{width:76,height:76,borderRadius:radius.lg},
  teamListHeading:{alignItems:"center",justifyContent:"space-between",
    paddingHorizontal:spacing.xs},
  teamCountBadge:{minWidth:30,height:30,paddingHorizontal:spacing.sm,borderRadius:radius.pill,
    backgroundColor:colors.primarySoft,alignItems:"center",justifyContent:"center"},
  teamCountText:{color:colors.primary,textAlign:"center"},
  memberTeamCard:{gap:spacing.sm,padding:12,borderRadius:radius.md},
  memberTeamHeader:{alignItems:"center",gap:spacing.sm},
  memberTeamLogo:{width:52,height:52,borderRadius:radius.md,
    backgroundColor:colors.primarySoft,alignItems:"center",justifyContent:"center",
    overflow:"hidden",borderWidth:1,borderColor:colors.border},
  directoryTeamLogo:{width:48,height:48,borderRadius:radius.md,overflow:"hidden",
    backgroundColor:colors.primarySoft,alignItems:"center",justifyContent:"center"},
  memberTeamInfo:{flex:1,minWidth:0,gap:2},
  memberTeamLocation:{alignItems:"center",gap:spacing.xs},
  defaultTeamBadge:{alignSelf:"flex-start",flexDirection:"row",alignItems:"center",gap:3,paddingVertical:2},
  defaultTeamText:{color:colors.primary},
  teamDivider:{height:1,backgroundColor:colors.border},
  teamActionGrid:{gap:spacing.sm,flexWrap:"wrap",alignItems:"stretch"},
  teamActionButton:{flexGrow:1,flexBasis:90,minWidth:80,minHeight:44,paddingHorizontal:spacing.xs,paddingVertical:spacing.xs},
  teamFullButton:{width:"100%",minHeight:50},
  teamFooter:{borderTopWidth:1,borderTopColor:colors.border,paddingTop:spacing.xs},
  leaveControl:{alignSelf:"center",minHeight:44,flexDirection:"row",gap:spacing.xs,
    alignItems:"center",justifyContent:"center",paddingHorizontal:spacing.md},
  leaveText:{color:colors.danger},
  leaveConfirm:{gap:spacing.sm,paddingTop:spacing.sm},
  actions:{flexDirection:"row",flexWrap:"wrap",gap:spacing.sm,alignItems:"center"},
  teamSummary:{gap:spacing.sm,flexWrap:"wrap"},
  teamSummaryCard:{flex:1,flexBasis:"28%",minWidth:92,alignItems:"center",
    justifyContent:"center",gap:spacing.xs,minHeight:94,padding:spacing.sm,
    borderRadius:radius.md,backgroundColor:colors.surface,
    borderWidth:1,borderColor:colors.border},
  teamSummaryActive:{backgroundColor:colors.primarySoft,borderColor:colors.primary},
  teamSummaryNumber:{color:colors.primary,textAlign:"center"},
  teamSummaryLabel:{textAlign:"center"},
  teamConfirmBox:{flex:1,gap:spacing.sm,width:"100%",padding:spacing.sm,
    borderRadius:radius.md,backgroundColor:colors.surfaceMuted},
  requestStatusRow:{gap:spacing.sm,alignItems:"center",flexWrap:"wrap"},
  requestStatusBadge:{borderRadius:radius.pill,paddingVertical:spacing.xs,
    paddingHorizontal:spacing.md,backgroundColor:colors.surfaceMuted},
  requestStatusPending:{backgroundColor:colors.primarySoft},
  teamNotice:{flexDirection:"row",alignItems:"center",gap:spacing.sm,
    padding:spacing.sm,backgroundColor:colors.primarySoft,borderRadius:radius.md},
  moreNavFrame:{backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,
    borderRadius:radius.md,overflow:"hidden"},
  moreNavScroll:{flexGrow:0,minHeight:56},
  moreNavRow:{alignItems:"center",gap:spacing.xs,padding:spacing.xs},
  moreNavItem:{flexShrink:0,minWidth:78,minHeight:48,alignItems:"center",justifyContent:"center",
    gap:3,borderRadius:radius.sm,borderWidth:1,borderColor:colors.border,
    backgroundColor:colors.surface,paddingHorizontal:spacing.md,paddingVertical:spacing.xs},
  moreNavActive:{backgroundColor:colors.primarySoft,borderColor:colors.primary},
  overview:{gap:spacing.sm},
  overviewHero:{gap:spacing.xs,padding:spacing.xs,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,borderRadius:radius.md},
  overviewIdentity:{alignItems:"center",gap:spacing.md},
  overviewAvatar:{height:72,width:72,borderRadius:radius.lg,overflow:"hidden"},
  overviewAvatarEmpty:{alignItems:"center",justifyContent:"center",backgroundColor:colors.surface,
    borderWidth:1,borderColor:colors.border},
  overviewIdentityText:{flex:1,minWidth:0,gap:spacing.xs},
  overviewLine:{flexDirection:"row",alignItems:"center",gap:spacing.xs,flexWrap:"wrap"},
  overviewChips:{gap:spacing.xs,flexWrap:"wrap"},
  overviewChip:{flexDirection:"row",alignItems:"center",gap:spacing.xs,
    backgroundColor:colors.surface,borderColor:colors.border,borderWidth:1,
    borderRadius:radius.sm,paddingVertical:spacing.xs,paddingHorizontal:spacing.sm},
  overviewActions:{gap:spacing.sm,flexWrap:"wrap"},
  overviewAction:{flexGrow:1,flexBasis:88,minWidth:80,paddingHorizontal:spacing.xs},
  stats:{flexDirection:"row",flexWrap:"wrap",gap:spacing.sm},
  stat:{flexGrow:1,flexBasis:"20%",minWidth:68,backgroundColor:colors.surface,
    borderWidth:1,borderColor:colors.border,borderRadius:radius.md,minHeight:88,
    alignItems:"center",gap:spacing.xs,padding:spacing.xs},
  statIcon:{width:35,height:35,backgroundColor:colors.primarySoft,
    borderRadius:radius.md,alignItems:"center",justifyContent:"center"},
  statValue:{color:colors.primary,textAlign:"center"},
  statLabel:{textAlign:"center"},
  overviewSection:{gap:spacing.sm,padding:12,borderRadius:radius.md},
  overviewHeading:{flexDirection:"row",alignItems:"center",gap:spacing.sm},
  headingIcon:{width:30,height:30,alignItems:"center",justifyContent:"center",
    backgroundColor:colors.primarySoft,borderRadius:radius.md},
  sectionBody:{gap:spacing.md},
  matchBanner:{flexDirection:"row",alignItems:"center",gap:spacing.sm,padding:spacing.sm,
    backgroundColor:"#F4F7FF",borderRadius:radius.md},
  matchTeamName:{flex:1,minWidth:0,textAlign:"center"},
  vsCircle:{width:37,height:37,borderRadius:radius.pill,backgroundColor:colors.primarySoft,
    alignItems:"center",justifyContent:"center"},
  vsLabel:{fontSize:12,color:colors.primary},
  overviewEmpty:{flexDirection:"row",alignItems:"center",gap:spacing.sm,padding:spacing.md,
    borderRadius:radius.md,backgroundColor:colors.surfaceMuted},
  overviewItem:{borderTopWidth:1,borderColor:colors.border,paddingTop:spacing.sm,
    gap:spacing.sm},
  performanceRow:{gap:spacing.sm,flexWrap:"wrap"},
  performancePill:{flexDirection:"row",gap:spacing.xs,alignItems:"center",
    backgroundColor:colors.primarySoft,borderRadius:radius.sm,
    paddingHorizontal:spacing.sm,paddingVertical:spacing.xs},
  item:{borderTopWidth:1,borderColor:colors.border,marginTop:spacing.sm,paddingTop:spacing.sm,
    gap:spacing.sm},
});

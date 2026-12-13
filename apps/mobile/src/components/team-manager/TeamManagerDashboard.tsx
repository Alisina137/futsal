import Ionicons from "@expo/vector-icons/Ionicons";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { colors, radius, spacing } from "@leaguekick/design-tokens";
import type { RoleSubscriptionOfferDto, TeamDto, TeamInvitationDto, TeamJoinRequestDto, TeamListItemDto, TeamPrivacy, PublicVenueDto } from "@leaguekick/contracts";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState, type ComponentProps } from "react";
import { Alert, Image, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { ApiRequestError, authApi, notificationApi, marketingApi, resolveMediaImageUrl, teamApi, teamManagerApi, venueApi,
  teamOperationsApi,type TeamOperations,type TeamGuestPlayer, type TeamManagerOverview, type TeamManagerProfileDetails, type TeamCapacity } from "../../lib/api";
import { formatCompetitionDateTime } from "../../lib/date-time";
import { useAuth } from "../../providers/AuthProvider";
import { useLocale } from "../../providers/LocaleProvider";
import { AppText } from "../ui/AppText";
import { Button as BaseButton } from "../ui/Button";
import { Card } from "../ui/Card";
import { DataLoadingState } from "../ui/DataLoadingState";
import { Screen } from "../ui/Screen";
import {OptionSelect} from "../ui/OptionSelect";
import {useBackInterceptor,useSmartBackGuard} from "../../hooks/useSmartBackGuard";
import {teamManagerMobileLayout} from "../../lib/team-manager-mobile-layout";
import {SafeAreaView} from "react-native-safe-area-context";
import { TextField } from "../ui/TextField";
import {CompactActionEditor,CompactActionButton} from "../ui/CompactActionEditor";
import {takeBookingActivity,pendingBookingTeam,type BookingActivityDraft} from "../../lib/team-manager-booking";
import {takeManagerLineup,pendingLineupTeam} from "../../lib/team-manager-lineup";
import {InvitePlayerFields} from "./InvitePlayerFields";
import {inviteShirtNumber} from "../../lib/team-manager-overview-editors";
import { TeamCompetitionOps } from "./TeamCompetitionOps";
import { TeamGrowthPanel } from "./TeamGrowthPanel";
import {TeamManagerOverviewPanel} from "./TeamManagerOverviewPanel";
import {WhatsAppGroupButton,isWhatsAppGroupInviteLink} from "../ui/WhatsAppGroupButton";

// Keep the existing Section IDs: this is a navigation-only regrouping, not a data/workflow change.
type Section="overview"|"players"|"competitions"|"matches"|"schedule"|"media"|"statistics"|"settings";
type MainSection="overview"|"aboutTeam"|"media"|"statistics"|"settings";
type AboutTeamSection="players"|"competitions"|"matches"|"schedule";
type SettingsSection="PROFILE"|"MEMBERSHIP"|"CONTACT"|"SUBSCRIPTION"|"PERMISSIONS";
function SettingsButton(props:ComponentProps<typeof BaseButton>){return <BaseButton {...props} style={{minHeight:44,paddingHorizontal:6,paddingVertical:4,borderRadius:6,borderWidth:1,...props.style}} labelStyle={{fontSize:13,lineHeight:18,...props.labelStyle}}/>;}
const Button=BaseButton;
type SettingsField="IDENTITY"|"IMAGES"|"DESCRIPTION"|"LOCATION"|"FOUNDED"|"COLORS"|"PRIVACY"|"CONTACT"|"VENUE";
type TeamDetailsDraft={name:string;city:string;logoUrl:string;privacy:TeamPrivacy};
const mainTabs=[
  {id:"overview",icon:"grid-outline",key:"tmnav.overall"},
  {id:"aboutTeam",icon:"shield-checkmark-outline",key:"tmnav.aboutTeam"},
  {id:"media",icon:"images-outline",key:"tmnav.media"},
  {id:"statistics",icon:"stats-chart-outline",key:"tmnav.analytics"},
  {id:"settings",icon:"settings-outline",key:"tmnav.settings"},
] as const satisfies ReadonlyArray<{id:MainSection;icon:keyof typeof Ionicons.glyphMap;key:string}>;
const aboutTeamTabs=[
  {id:"players",icon:"people-outline",key:"tmnav.players"},
  {id:"competitions",icon:"trophy-outline",key:"tmnav.competitions"},
  {id:"matches",icon:"football-outline",key:"tmnav.matches"},
  // The requested Program tab uses the existing, fully functional Schedule page.
  {id:"schedule",icon:"calendar-outline",key:"tmnav.program"},
] as const satisfies ReadonlyArray<{id:AboutTeamSection;icon:keyof typeof Ionicons.glyphMap;key:string}>;
function isAboutTeamSection(id:Section):id is AboutTeamSection{
  return id==="players"||id==="competitions"||id==="matches"||id==="schedule";
}
function mainSectionFor(id:Section):MainSection{
  return isAboutTeamSection(id)?"aboutTeam":id;
}
const positions=["UNSPECIFIED","GOALKEEPER","FIXO","ALA","PIVO","UNIVERSAL"] as const;
type Position=(typeof positions)[number];
const initialProfile:TeamManagerProfileDetails={
  province:null,district:null,description:null,foundedOn:null,
  primaryColor:null,secondaryColor:null,contactPhone:null,homeVenueId:null,allowJoinRequests:true,
  coverImageUrl:null,
  whatsappGroupUrl:null,
};

function SettingsHeader({id,expanded,label,summary,icon,onPress,dirty=false,field}:{
  id:SettingsSection;expanded:boolean;label:string;summary:string;
  icon:keyof typeof Ionicons.glyphMap;onPress:()=>void;dirty?:boolean;field?:SettingsField;
}){
  const {isRTL,t}=useLocale();
  return <Pressable testID={`tm8-section-${id}${field&&field!=="IDENTITY"&&field!=="CONTACT"?"-"+field:""}`} accessibilityRole="button"
    accessibilityState={{expanded}} onPress={onPress}
    style={[styles.settingsHeader,expanded&&styles.settingsHeaderActive,
      {flexDirection:isRTL?"row-reverse":"row"}]}>
    <View style={styles.settingsIcon}>
      <Ionicons name={icon} size={16} color={colors.primary}/>
    </View>
    <View style={{flex:1,minWidth:0}}><AppText weight="medium" style={{fontSize:13,lineHeight:18}}>{label}{dirty?` · ${t("tm8.unsaved")}`:""}</AppText></View>
    {summary?<AppText variant="caption" muted numberOfLines={1} style={{maxWidth:"30%"}}>{summary}</AppText>:null}
    <Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={14} color={colors.textMuted}/>
  </Pressable>;
}

export function TeamManagerDashboard(){
  const {session}=useAuth();
  const {t,isRTL,language}=useLocale();
  const {width,fontScale}=useWindowDimensions();
  const {compactNav,inlineFilters}=teamManagerMobileLayout(width,fontScale);
  const [playerEditor,setPlayerEditor]=useState<"INVITE"|"GUEST"|null>(null);
  const [guestMenu,setGuestMenu]=useState<string|null>(null);
  const [newActivityFocus,setNewActivityFocus]=useState(false);
  const token=session?.accessToken;
  const userId=session?.user.id;
  const [tab,setTab]=useState<Section>("overview");
  // Returning to About Team restores the last selected subtab.
  const [lastAboutTeamTab,setLastAboutTeamTab]=useState<AboutTeamSection>("players");
  const activeMain=mainSectionFor(tab);
  const [teams,setTeams]=useState<TeamListItemDto[]>([]);
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const [team,setTeam]=useState<TeamDto|null>(null);
  const [overview,setOverview]=useState<TeamManagerOverview|null>(null);
  const [overviewOps,setOverviewOps]=useState<TeamOperations|null>(null);
  const [overviewOpsKey,setOverviewOpsKey]=useState<string|null>(null);
  const [overviewOpsErrorKey,setOverviewOpsErrorKey]=useState<string|null>(null);
  const [overviewOpsReload,setOverviewOpsReload]=useState(0);
  const [lineupFocus,setLineupFocus]=useState<string|null>(null);
  const [bookingActivity,setBookingActivity]=useState<BookingActivityDraft|null>(null);
  const [matchSection,setMatchSection]=useState<"OFFICIAL"|"FRIENDLIES"|"LINEUPS">("OFFICIAL");
  const [programSection,setProgramSection]=useState<"CALENDAR"|"ACTIVITIES"|"AVAILABILITY">("CALENDAR");
  const [competitionFocus,setCompetitionFocus]=useState<"MINE"|"INVITATIONS"|null>(null);
  // Loaded data is scoped to the current account and selected team.
  const [teamsActor,setTeamsActor]=useState<string|null>(null);
  const [loadedTeamKey,setLoadedTeamKey]=useState<string|null>(null);
  const [listError,setListError]=useState<string|null>(null);
  const [detailsError,setDetailsError]=useState<{key:string;message:string}|null>(null);
  const [metadataError,setMetadataError]=useState(false);
  const [attentionKey,setAttentionKey]=useState<string|null>(null);
  const [attentionError,setAttentionError]=useState(false);
  const [attentionLoaded,setAttentionLoaded]=useState({
    requests:false,invitations:false,notifications:false,
  });
  const [offer,setOffer]=useState<RoleSubscriptionOfferDto|null>(null);
  const [capacity,setCapacity]=useState<TeamCapacity|null>(null);
  const [paymentRef,setPaymentRef]=useState("");
  const [slotBusy,setSlotBusy]=useState(false);
  const [requests,setRequests]=useState<TeamJoinRequestDto[]>([]);
  const [joinAction,setJoinAction]=useState<{requestId:string;accept:boolean}|null>(null);
  const [joinActionError,setJoinActionError]=useState<{requestId:string;message:string}|null>(null);
  const [invitations,setInvitations]=useState<TeamInvitationDto[]>([]);
  const [unread,setUnread]=useState(0);
  const [venues,setVenues]=useState<PublicVenueDto[]>([]);
  const [venueSearch,setVenueSearch]=useState("");
  const [showVenues,setShowVenues]=useState(false);
  const [loadingTeams,setLoadingTeams]=useState(true);
  const [loading,setLoading]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const [message,setMessage]=useState<string|null>(null);
  const [refresh,setRefresh]=useState(0);
  const [teamListRefresh,setTeamListRefresh]=useState(0);
  const [name,setName]=useState("");
  const [city,setCity]=useState("");
  const [logoUrl,setLogoUrl]=useState("");
  const [privacy,setPrivacy]=useState<TeamPrivacy>("PUBLIC");
  const [profile,setProfile]=useState<TeamManagerProfileDetails>(initialProfile);
  const [coverBusy,setCoverBusy]=useState(false);
  const [logoBusy,setLogoBusy]=useState(false);
  const [removeLogoConfirm,setRemoveLogoConfirm]=useState(false);
  const [savedTeamDetails,setSavedTeamDetails]=useState<TeamDetailsDraft|null>(null);
  const [savedProfile,setSavedProfile]=useState<TeamManagerProfileDetails|null>(null);
  const [settingsSection,setSettingsSection]=useState<SettingsSection|null>(null);
  const [settingsField,setSettingsField]=useState<SettingsField>("IDENTITY");
  const [pendingTeamSwitch,setPendingTeamSwitch]=useState<string|null>(null);
  const [coverPreview,setCoverPreview]=useState<{url:string;uri:string}|null>(null);
  const selectedTeamRef=useRef(selectedId);
  const actorRef=useRef(userId);actorRef.current=userId;
  const mutationRef=useRef(false);
  const [focused,setFocused]=useState(false);
  selectedTeamRef.current=selectedId;
  const [inviteIdentifier,setInviteIdentifier]=useState("");
  const [inviteRole,setInviteRole]=useState<"PLAYER"|"CAPTAIN">("PLAYER");
  const [inviteJersey,setInviteJersey]=useState("");
  const inviteNumber=inviteShirtNumber(inviteJersey);
  const [guestName,setGuestName]=useState("");
  const [guestPosition,setGuestPosition]=useState<Position>("UNSPECIFIED");
  const [guestJersey,setGuestJersey]=useState("");
  const [editingGuest,setEditingGuest]=useState<string|null>(null);
  const [playerSection,setPlayerSection]=useState<"ROSTER"|"REQUESTS"|"INVITATIONS"|"GUESTS">("ROSTER");
  const [playerSearch,setPlayerSearch]=useState("");
  const [playerPosition,setPlayerPosition]=useState<Position|"ALL">("ALL");
  const [requestHistory,setRequestHistory]=useState(false);
  const [inviteHistory,setInviteHistory]=useState(false);
  const [guestToRemove,setGuestToRemove]=useState<string|null>(null);
  const chooseTab=(section:Section)=>{
    if(section!=="matches")setLineupFocus(null);
    if(isAboutTeamSection(section))setLastAboutTeamTab(section);
    setTab(section);
    if(section!=="schedule"){setNewActivityFocus(false);setBookingActivity(null);}
  };
  const openCompetitionSection=(section:"MINE"|"INVITATIONS")=>{
    setCompetitionFocus(section);
    chooseTab("competitions");
  };
  const chooseMainTab=(section:MainSection)=>{
    chooseTab(section==="aboutTeam"?lastAboutTeamTab:section);
  };
  const date=(value:string|null)=>value?formatCompetitionDateTime(value,language):t("tm1.notScheduled");

  useFocusEffect(useCallback(()=>{
    setFocused(true);
    setLoadedTeamKey(null);setRefresh(value=>value+1);
    let active=true;
    if(!token||!userId){
      setTeams([]);setTeamsActor(null);setLoadingTeams(false);
      return()=>{active=false;};
    }
    setLoadingTeams(true);setListError(null);
    // Essential team discovery runs independently of optional billing details.
    void teamApi.mine(token).then(mine=>{
      if(!active)return;
      const owned=mine.teams.filter(item=>item.managerUserId===userId);
      setTeams(owned);setTeamsActor(token);
      setSelectedId(previous=>{const target=pendingBookingTeam(userId)??pendingLineupTeam(userId);return owned.some(item=>item.id===target)?target:owned.some(item=>item.id===previous)?previous:owned[0]?.id??null;});
    }).catch(e=>{
      if(active)setListError(e instanceof ApiRequestError?e.message:t("teams.loadError"));
    }).finally(()=>{if(active)setLoadingTeams(false);});
    setMetadataError(false);
    void Promise.allSettled([
      authApi.roleSubscriptions(token),
      teamApi.capacity(token),
    ]).then(([offers,quota])=>{
      if(!active)return;
      setOffer(offers.status==="fulfilled"
        ?offers.value.offers.find(item=>item.role==="TEAM_MANAGER")??null:null);
      setCapacity(quota.status==="fulfilled"?quota.value:null);
      setMetadataError(offers.status==="rejected"||quota.status==="rejected");
    });
    return()=>{active=false;setFocused(false);setLoadedTeamKey(null);};
  },[token,userId,teamListRefresh,t]));

  // Prevent previous-account identity, private data and form drafts from leaking.
  useEffect(()=>{
    setTeams([]);setTeamsActor(null);setSelectedId(null);
    setTeam(null);setOverview(null);setLoadedTeamKey(null);
    setRequests([]);setInvitations([]);setUnread(0);
    setOffer(null);setCapacity(null);
    setListError(null);setDetailsError(null);
    setMetadataError(false);setAttentionError(false);setAttentionKey(null);
    setAttentionLoaded({requests:false,invitations:false,notifications:false});
    setTab("overview");setLastAboutTeamTab("players");setPaymentRef("");
    mutationRef.current=false;setBusy(false);setSlotBusy(false);setCoverBusy(false);
    setSettingsSection(null);setSavedTeamDetails(null);setSavedProfile(null);
    setRemoveLogoConfirm(false);setLogoBusy(false);setPendingTeamSwitch(null);
    setOverviewOps(null);setOverviewOpsKey(null);setOverviewOpsErrorKey(null);
    setLineupFocus(null);setMatchSection("OFFICIAL");setCompetitionFocus(null);
    setPlayerSection("ROSTER");setPlayerSearch("");setPlayerPosition("ALL");
    setRequestHistory(false);setInviteHistory(false);setGuestToRemove(null);setPlayerEditor(null);setGuestMenu(null);setNewActivityFocus(false);setBookingActivity(null);
  },[userId]);

  // Reset per-team drafts while preserving the chosen dashboard destination.
  useEffect(()=>{
    setTeam(null);setOverview(null);setLoadedTeamKey(null);
    setOverviewOps(null);setOverviewOpsKey(null);setOverviewOpsErrorKey(null);
    setLineupFocus(null);setMatchSection("OFFICIAL");setCompetitionFocus(null);
    setRequests([]);setInvitations([]);setUnread(0);
    setAttentionLoaded({requests:false,invitations:false,notifications:false});
    setAttentionError(false);setAttentionKey(null);setDetailsError(null);
    setJoinAction(null);setJoinActionError(null);
    setInviteIdentifier("");setInviteRole("PLAYER");setInviteJersey("");
    setCoverPreview(null);setShowVenues(false);setVenueSearch("");setVenues([]);
    setLogoBusy(false);setRemoveLogoConfirm(false);setSettingsSection(null);
    setPendingTeamSwitch(null);
    setSavedTeamDetails(null);setSavedProfile(null);
    setName("");setCity("");setLogoUrl("");setPrivacy("PUBLIC");setProfile(initialProfile);
    setError(null);setMessage(null);resetGuest();
    setPlayerSection("ROSTER");setPlayerSearch("");setPlayerPosition("ALL");
    setRequestHistory(false);setInviteHistory(false);setGuestToRemove(null);setPlayerEditor(null);setGuestMenu(null);setNewActivityFocus(false);setBookingActivity(null);
  },[selectedId]);

  useEffect(()=>{
    let active=true;
    if(!token||!selectedId||!focused){
      setLoadedTeamKey(null);setLoading(false);
      return()=>{active=false;};
    }
    const key=token+":"+selectedId;
    setLoading(true);setDetailsError(null);setLoadedTeamKey(null);
    // Rosters and overview are necessary for the team dashboard. Failure is
    // explicitly recoverable, rather than leaving a permanent loading skeleton.
    void Promise.allSettled([
      teamApi.roster(token,selectedId),
      teamManagerApi.overview(token,selectedId),
    ]).then(([roster,summary])=>{
      if(!active)return;
      if(roster.status!=="fulfilled"||summary.status!=="fulfilled"){
        const cause=roster.status==="rejected"?roster.reason:
          summary.status==="rejected"?summary.reason:null;
        setTeam(null);setOverview(null);setLoadedTeamKey(null);
        setDetailsError({key,message:cause instanceof ApiRequestError?cause.message:t("tm1.loadError")});
        return;
      }
      if(roster.value.team.id!==selectedId||roster.value.team.managerUserId!==userId){
        setTeam(null);setOverview(null);setLoadedTeamKey(null);
        setDetailsError({key,message:t("tm1.loadError")});return;
      }
      // Keep unsaved form fields across a token renewal, locale switch or
      // unrelated dashboard refresh. Changing teams still resets drafts.
      const keepTeamDraft=team?.id===selectedId&&teamDirty;
      const keepProfileDraft=team?.id===selectedId&&profileDirty;
      setTeam(roster.value.team);setOverview(summary.value);
      if(!keepProfileDraft)setProfile(summary.value.profile);
      setSavedProfile(summary.value.profile);
      setSavedTeamDetails({name:roster.value.team.name,city:roster.value.team.city,
        logoUrl:roster.value.team.logoUrl??"",privacy:roster.value.team.privacy});
      if(!keepTeamDraft){
        setName(roster.value.team.name);setCity(roster.value.team.city);
        setLogoUrl(roster.value.team.logoUrl??"");setPrivacy(roster.value.team.privacy);
      }
      setLoadedTeamKey(key);
    }).finally(()=>{if(active)setLoading(false);});

    // Notifications, requests and invitations do not gate team management.
    setAttentionLoaded({requests:false,invitations:false,notifications:false});
    setAttentionError(false);setAttentionKey(null);
    void Promise.allSettled([
      teamApi.joinRequests(token,selectedId),
      teamApi.teamInvitations(token,selectedId),
      notificationApi.list(token,{limit:5}),
    ]).then(([joined,invited,notifications])=>{
      if(!active)return;
      setRequests(joined.status==="fulfilled"?joined.value.requests:[]);
      setInvitations(invited.status==="fulfilled"?invited.value.invitations:[]);
      setUnread(notifications.status==="fulfilled"?notifications.value.unreadCount:0);
      setAttentionLoaded({
        requests:joined.status==="fulfilled",
        invitations:invited.status==="fulfilled",
        notifications:notifications.status==="fulfilled",
      });
      setAttentionError([joined,invited,notifications].some(item=>item.status==="rejected"));
      setAttentionKey(key);
    });
    return()=>{active=false;};
  },[token,selectedId,refresh,t,focused,userId]);

  // Overview operations support the action center; failure must not block
  // identity, official record, next-match metadata or roster management.
  useEffect(()=>{
    let active=true;
    if(!token||!selectedId||tab!=="overview")return()=>{active=false;};
    const key=token+":"+selectedId;
    setOverviewOps(null);setOverviewOpsKey(null);setOverviewOpsErrorKey(null);
    void teamOperationsApi.list(token,selectedId).then(value=>{
      if(!active)return;
      setOverviewOps(value);setOverviewOpsKey(key);
    }).catch(()=>{
      if(active)setOverviewOpsErrorKey(key);
    });
    return()=>{active=false;};
  },[token,selectedId,tab,refresh,overviewOpsReload]);

  useEffect(()=>{
    if(!showVenues)return;
    let active=true;
    void venueApi.list(venueSearch?{q:venueSearch}:undefined).then(result=>{if(active)setVenues(result.venues);})
      .catch(()=>{if(active)setVenues([]);});
    return()=>{active=false;};
  },[showVenues,venueSearch]);

  async function respondToPlayerRequest(requestId:string,accept:boolean){
    if(!token||!team||busy||!canWrite||mutationRef.current)return;
    mutationRef.current=true;const actorAtStart=userId;
    setBusy(true);
    setJoinAction({requestId,accept});
    setJoinActionError(null);
    setError(null);
    setMessage(null);
    const teamIdAtStart=team.id;
    try{
      const {request:updated}=await teamApi.respondJoinRequest(token,teamIdAtStart,requestId,accept);
      if(selectedTeamRef.current!==teamIdAtStart||actorRef.current!==actorAtStart)return;
      setRequests(current=>current.map(item=>item.id===updated.id?updated:item));
      setMessage(t("tm1.saved"));
      setRefresh(v=>v+1);
    }catch(e){
      if(selectedTeamRef.current===teamIdAtStart&&actorRef.current===actorAtStart)
        setJoinActionError({requestId,message:e instanceof ApiRequestError?e.message:t("tm1.actionFailed")});
    }finally{
      if(actorRef.current===actorAtStart){mutationRef.current=false;setBusy(false);setJoinAction(null);}
    }
  }

  async function perform(fn:()=>Promise<unknown>,after?:()=>void){
    if(busy||!canWrite||mutationRef.current)return;
    mutationRef.current=true;const actorAtStart=userId;
    const teamIdAtStart=selectedTeamRef.current;
    setBusy(true);setError(null);setMessage(null);
    try{
      await fn();
      if(selectedTeamRef.current!==teamIdAtStart||actorRef.current!==actorAtStart)return;
      after?.();setMessage(t("tm1.saved"));setRefresh(value=>value+1);
    }catch(e){
      if(selectedTeamRef.current===teamIdAtStart&&actorRef.current===actorAtStart)
        setError(e instanceof ApiRequestError?e.message:t("tm1.actionFailed"));
    }finally{if(actorRef.current===actorAtStart){mutationRef.current=false;setBusy(false);}}
  }
  async function requestSlot(slotId?:string){
    if(!token||slotBusy)return;
    const actorAtStart=userId;
    setSlotBusy(true);setError(null);
    try{
      await teamApi.requestSlot(token,paymentRef.trim(),slotId);
      const nextCapacity=await teamApi.capacity(token);
      if(actorRef.current!==actorAtStart)return;
      setMessage(t("tmBilling.requestSent"));setCapacity(nextCapacity);
    }catch(e){if(actorRef.current===actorAtStart)setError(e instanceof ApiRequestError?e.message:t("tmBilling.requestError"));}
    finally{if(actorRef.current===actorAtStart)setSlotBusy(false);}
  }
  // The team-scoped server license is authoritative, even if billing read fails.
  const teamKey=token&&selectedId?token+":"+selectedId:null;
  const canWrite=loadedTeamKey===teamKey&&overview?.canWrite===true&&focused&&!loading;
  useEffect(()=>{
    if(!canWrite||!userId||!selectedId)return;
    const draft=takeBookingActivity(userId,selectedId);
    if(draft){setBookingActivity(draft);setNewActivityFocus(true);chooseTab("schedule");return;}
    const match=takeManagerLineup(userId,selectedId);
    if(match){setLineupFocus(match);setMatchSection("LINEUPS");chooseTab("matches");}
  },[canWrite,userId,selectedId]);
  const visibleTeams=teamsActor===token?teams:[];
  const selectedTeam=visibleTeams.find(item=>item.id===selectedId);
  const attentionReady=attentionKey===teamKey;
  const pending=requests.filter(item=>item.status==="PENDING");
  const outstanding=invitations.filter(item=>item.status==="PENDING");
  const playersMatching=team?.members.filter(member=>
    (playerPosition==="ALL"||member.position===playerPosition)&&
    (member.publicDisplayName.toLocaleLowerCase().includes(playerSearch.trim().toLocaleLowerCase())||
      (member.shirtNumber!==null&&String(member.shirtNumber).includes(playerSearch.trim())))
  )??[];
  const requestRows=requestHistory?requests.filter(item=>item.status!=="PENDING"):pending;
  const invitationRows=inviteHistory?invitations.filter(item=>item.status!=="PENDING"):outstanding;
  const openPlayerSection=(section:typeof playerSection)=>{
    setPlayerSection(section);
    chooseTab("players");
  };
  const updateProfile=(key:keyof TeamManagerProfileDetails,value:string|boolean|null)=>
    setProfile(previous=>({...previous,[key]:value}));
  const resetGuest=()=>{setGuestName("");setGuestPosition("UNSPECIFIED");setGuestJersey("");setEditingGuest(null);};
  const editGuest=(guest:TeamGuestPlayer)=>{setEditingGuest(guest.id);setGuestName(guest.name);
    setGuestPosition(guest.position as Position);setGuestJersey(guest.shirtNumber===null?"":String(guest.shirtNumber));};
  const startInvite=()=>{setInviteIdentifier("");setInviteRole("PLAYER");setInviteJersey("");setError(null);setPlayerEditor("INVITE");};
  const startGuest=(guest?:TeamGuestPlayer)=>{resetGuest();if(guest)editGuest(guest);setGuestMenu(null);setError(null);setPlayerEditor("GUEST");};
  const closePlayerEditor=()=>{
    if(busy)return;
    const discard=()=>{setPlayerEditor(null);setInviteIdentifier("");setInviteRole("PLAYER");setInviteJersey("");resetGuest();setError(null);};
    if(playerEditor==="INVITE"?!!inviteIdentifier.trim()||inviteRole!=="PLAYER"||!!inviteJersey.trim():!!guestName.trim()||!!guestJersey||guestPosition!=="UNSPECIFIED"||!!editingGuest){
      Alert.alert(t("phase88.discardTitle"),t("phase88.discardBody"),[{text:t("phase88.keepEditing"),style:"cancel"},{text:t("phase88.discard"),style:"destructive",onPress:discard}]);
    }else discard();
  };
  const parsedJersey=guestJersey.trim()===""?null:Number(guestJersey);
  const validJersey=parsedJersey===null||(/^\d{1,2}$/.test(guestJersey.trim())&&Number.isInteger(parsedJersey)&&parsedJersey>=1&&parsedJersey<=99);
  const foundedOk=!profile.foundedOn||/^\d{4}-\d{2}-\d{2}$/.test(profile.foundedOn)&&
    !Number.isNaN(Date.parse(profile.foundedOn+"T00:00:00Z"))&&
    new Date(profile.foundedOn+"T00:00:00Z").toISOString().slice(0,10)===profile.foundedOn;
  const colorOk=(value:string|null)=>!value||/^#[0-9a-fA-F]{6}$/.test(value);
  const whatsappOk=!profile.whatsappGroupUrl||isWhatsAppGroupInviteLink(profile.whatsappGroupUrl);
  const profileDirty=!!savedProfile&&JSON.stringify(profile)!==JSON.stringify(savedProfile);
  const teamDirty=!!savedTeamDetails&&JSON.stringify({
    name:name.trim(),city:city.trim(),logoUrl:logoUrl.trim(),privacy,
  })!==JSON.stringify(savedTeamDetails);
  useSmartBackGuard(teamDirty||profileDirty,busy||logoBusy||coverBusy||slotBusy);
  const isManagedImage=(value:string)=>value.startsWith("/api/v1/social/post-images/");
  const logoUrlOk=!logoUrl.trim()||logoUrl.trim()===savedTeamDetails?.logoUrl||
    /^https:\/\/[^\s]+$/i.test(logoUrl.trim());
  const selectedLicense=capacity?.slots.find(slot=>slot.teamId===team?.id);
  const closeSettings=()=>{
    if(busy||logoBusy||coverBusy||slotBusy)return;
    if(!teamDirty&&!profileDirty){setSettingsSection(null);setError(null);setShowVenues(false);return;}
    Alert.alert(t("phase88.discardTitle"),t("phase88.discardBody"),[
      {text:t("phase88.keepEditing"),style:"cancel"},
      {text:t("phase88.discard"),style:"destructive",onPress:()=>{
        if(savedTeamDetails){setName(savedTeamDetails.name);setCity(savedTeamDetails.city);setLogoUrl(savedTeamDetails.logoUrl);setPrivacy(savedTeamDetails.privacy);}
        if(savedProfile)setProfile(savedProfile);
        setCoverPreview(null);setRemoveLogoConfirm(false);setSettingsSection(null);setError(null);setShowVenues(false);
      }}
    ]);
  };
  useBackInterceptor(70,()=>{
    if(tab==="settings"&&settingsSection!==null){closeSettings();return true;}
    return false;
  });
  const toggleSettings=(section:SettingsSection,field:SettingsField="IDENTITY")=>{
    setSettingsField(field);setError(null);setMessage(null);setShowVenues(false);setSettingsSection(value=>value===section?null:section);
  };
  const switchTeam=(nextId:string)=>{
    if(nextId===selectedId||busy||logoBusy||coverBusy||mutationRef.current)return;
    if(teamDirty||profileDirty){
      setPendingTeamSwitch(nextId);return;
    }
    setSelectedId(nextId);
  };
  async function chooseCover(){
    if(!token||!selectedId||!canWrite||coverBusy)return;
    const teamIdAtStart=selectedId,actorAtStart=userId;
    setCoverBusy(true);setError(null);
    try{
      const permission=await ImagePicker.requestMediaLibraryPermissionsAsync();
      if(!permission.granted){if(actorRef.current===actorAtStart)setError(t("teams.phase3.coverPermission"));return;}
      const picked=await ImagePicker.launchImageLibraryAsync({
        mediaTypes:["images"],allowsEditing:true,aspect:[16,6],
        quality:.82,selectionLimit:1,
      });
      if(picked.canceled||!picked.assets[0]||actorRef.current!==actorAtStart||selectedTeamRef.current!==teamIdAtStart)return;
      setCoverBusy(true);
      const asset=picked.assets[0];
      const result=await marketingApi.uploadUserPostImage(token,{
        uri:asset.uri,mimeType:asset.mimeType??"image/jpeg",
        ...(asset.fileSize!==undefined?{size:asset.fileSize}:{}),
      });
      if(selectedTeamRef.current!==teamIdAtStart||actorRef.current!==actorAtStart)return;
      setProfile(previous=>({...previous,coverImageUrl:result.imageUrl}));
      setCoverPreview({url:result.imageUrl,uri:asset.uri});
    }catch(cause){
      if(selectedTeamRef.current===teamIdAtStart&&actorRef.current===actorAtStart)setError(cause instanceof ApiRequestError?
        cause.message:t("teams.phase3.coverError"));
    }finally{if(actorRef.current===actorAtStart&&selectedTeamRef.current===teamIdAtStart)setCoverBusy(false);}
  }
  // Identity and profile are independent API writes. Never report a combined
  // success when only one persisted, or refetch away unrelated unsaved edits.
  async function saveTeamDetails(){
    if(!token||!selectedId||!canWrite||busy||!logoUrlOk)return;
    const target=selectedId,actorAtStart=userId;
    if(mutationRef.current)return;mutationRef.current=true;
    setBusy(true);setError(null);setMessage(null);
    try{
      const {team:updated}=await teamApi.update(token,target,{
        name:name.trim(),city:city.trim(),privacy,
        // Locally uploaded logos are saved via the licensed logo endpoint.
        ...(isManagedImage(logoUrl)?{}:{logoUrl:logoUrl.trim()}),
      });
      if(selectedTeamRef.current!==target||actorRef.current!==actorAtStart)return;
      if(updated.id!==target||updated.managerUserId!==actorAtStart)throw new Error("Team response mismatch");
      setTeam(updated);
      setTeams(list=>list.map(item=>item.id===target?
        {...item,name:updated.name,logoUrl:updated.logoUrl,city:updated.city,privacy:updated.privacy}:item));
      setSavedTeamDetails({name:updated.name,city:updated.city,logoUrl:updated.logoUrl??"",
        privacy:updated.privacy});
      setMessage(t("tm8.teamSaved"));
    }catch(e){if(selectedTeamRef.current===target&&actorRef.current===actorAtStart)
      setError(e instanceof ApiRequestError?e.message:t("tm1.actionFailed"));}
    finally{if(actorRef.current===actorAtStart){mutationRef.current=false;setBusy(false);}}
  }
  async function saveProfileSettings(){
    if(!token||!selectedId||!canWrite||busy||!foundedOk||
      !colorOk(profile.primaryColor)||!colorOk(profile.secondaryColor)||!whatsappOk)return;
    const target=selectedId,draft=profile,actorAtStart=userId;
    if(mutationRef.current)return;mutationRef.current=true;
    setBusy(true);setError(null);setMessage(null);
    try{
      const {profile:updated}=await teamManagerApi.updateProfile(token,target,draft);
      if(selectedTeamRef.current!==target||actorRef.current!==actorAtStart)return;
      setSavedProfile(updated);
      setProfile(previous=>JSON.stringify(previous)===JSON.stringify(draft)?updated:previous);
      setOverview(previous=>previous?{...previous,profile:updated}:previous);
      setMessage(t("tm8.profileSaved"));
    }catch(e){if(selectedTeamRef.current===target&&actorRef.current===actorAtStart)
      setError(e instanceof ApiRequestError?e.message:t("tm1.actionFailed"));}
    finally{if(actorRef.current===actorAtStart){mutationRef.current=false;setBusy(false);}}
  }
  async function persistLogo(imageUrl:string|null){
    if(!token||!selectedId||!canWrite||logoBusy||busy)return;
    const target=selectedId,actorAtStart=userId;
    setLogoBusy(true);setError(null);setMessage(null);
    try{
      const result=await teamManagerApi.updateLogo(token,target,imageUrl);
      if(selectedTeamRef.current!==target||actorRef.current!==actorAtStart)return;
      setLogoUrl(result.logoUrl??"");
      setSavedTeamDetails(previous=>previous?{...previous,logoUrl:result.logoUrl??""}:previous);
      setTeam(previous=>previous?{...previous,logoUrl:result.logoUrl}:previous);
      setTeams(previous=>previous.map(item=>item.id===target?
        {...item,logoUrl:result.logoUrl}:item));
      setRemoveLogoConfirm(false);
      setMessage(t("tm8.logoSaved"));
    }catch(e){if(selectedTeamRef.current===target&&actorRef.current===actorAtStart)
      setError(e instanceof ApiRequestError?e.message:t("tm8.logoError"));}
    finally{if(selectedTeamRef.current===target&&actorRef.current===actorAtStart)setLogoBusy(false);}
  }
  async function chooseLogo(source:"GALLERY"|"FILES"){
    if(!token||!selectedId||!canWrite||logoBusy||busy)return;
    const target=selectedId,actorAtStart=userId;
    setLogoBusy(true);
    try{
      let asset:{uri:string;mimeType?:string|null;size?:number}|null=null;
      if(source==="GALLERY"){
        const permission=await ImagePicker.requestMediaLibraryPermissionsAsync();
        if(!permission.granted){if(selectedTeamRef.current===target&&actorRef.current===actorAtStart)
          setError(t("teams.phase3.coverPermission"));return;}
        const picked=await ImagePicker.launchImageLibraryAsync({
          mediaTypes:["images"],allowsEditing:true,aspect:[1,1],quality:.8,selectionLimit:1,
        });
        if(!picked.canceled&&picked.assets[0])
          asset={uri:picked.assets[0].uri,
            ...(picked.assets[0].mimeType?{mimeType:picked.assets[0].mimeType}:{}),
            ...(picked.assets[0].fileSize!==undefined?{size:picked.assets[0].fileSize}:{})};
      }else{
        const picked=await DocumentPicker.getDocumentAsync({
          type:"image/*",multiple:false,copyToCacheDirectory:true,
        });
        if(!picked.canceled&&picked.assets[0])
          asset={uri:picked.assets[0].uri,
            ...(picked.assets[0].mimeType?{mimeType:picked.assets[0].mimeType}:{}),
            ...(picked.assets[0].size!==undefined?{size:picked.assets[0].size}:{})};
      }
      if(!asset||selectedTeamRef.current!==target||actorRef.current!==actorAtStart)return;
      setLogoBusy(true);setError(null);
      const image=await marketingApi.uploadUserPostImage(token,{
        uri:asset.uri,mimeType:asset.mimeType??"image/jpeg",
        ...(asset.size!==undefined?{size:asset.size}:{}),
      });
      if(selectedTeamRef.current!==target||actorRef.current!==actorAtStart)return;
      const result=await teamManagerApi.updateLogo(token,target,image.imageUrl);
      if(selectedTeamRef.current!==target||actorRef.current!==actorAtStart)return;
      setLogoUrl(result.logoUrl??"");
      setSavedTeamDetails(previous=>previous?{...previous,logoUrl:result.logoUrl??""}:previous);
      setTeam(previous=>previous?{...previous,logoUrl:result.logoUrl}:previous);
      setTeams(previous=>previous.map(item=>item.id===target?
        {...item,logoUrl:result.logoUrl}:item));
      setRemoveLogoConfirm(false);
      setMessage(t("tm8.logoSaved"));
    }catch(e){if(selectedTeamRef.current===target&&actorRef.current===actorAtStart)setError(
      e instanceof ApiRequestError?e.message:t("tm8.logoError"));}
    finally{if(selectedTeamRef.current===target&&actorRef.current===actorAtStart)setLogoBusy(false);}
  }
  const saveGuest=()=>perform(async()=>{
    const input={name:guestName.trim(),position:guestPosition,shirtNumber:parsedJersey};
    if(editingGuest)await teamManagerApi.updateGuest(token!,selectedId!,editingGuest,input);
    else await teamManagerApi.addGuest(token!,selectedId!,input);
  },()=>{resetGuest();setPlayerEditor(null);});

  if(loadingTeams&&teamsActor!==token)return <Screen showHeader compact><DataLoadingState variant="dashboard" minHeight={500}/></Screen>;
  return <Screen showHeader compact fixedContent={<>
    {visibleTeams.length>0?<View style={[styles.teamSelector,{flexDirection:isRTL?"row-reverse":"row"}]}>
      {selectedTeam?.logoUrl?<Image source={{uri:resolveMediaImageUrl(selectedTeam.logoUrl)??selectedTeam.logoUrl}} style={styles.teamIcon}/>:<Ionicons name="shield-outline" size={22} color={colors.primary}/>}
      <View style={{flex:1,minWidth:0,gap:0}}>
        <OptionSelect label={t("tmnav.team")} hideLabel compact value={selectedId??""}
          onChange={switchTeam} options={visibleTeams.map(item=>({value:item.id,label:item.name}))}/>
        {team&&team.id===selectedId&&loadedTeamKey===teamKey&&overview?<View style={[styles.identityMeta,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <AppText variant="caption" muted numberOfLines={1} style={{flexShrink:1,fontSize:11,lineHeight:15}}>{team.city}</AppText>
          <AppText variant="caption" weight="medium" style={{fontSize:11,lineHeight:15,color:overview.canWrite?colors.success:colors.warning}}>{overview.canWrite?t("tmOverview.active"):t("tmOverview.readOnly")}</AppText>
        </View>:null}
      </View>
      {team&&team.id===selectedId&&loadedTeamKey===teamKey?<Pressable accessibilityRole="button" accessibilityLabel={t("tm1.publicProfile")} style={styles.teamHeaderAction} onPress={()=>router.push({pathname:"/teams/[teamId]",params:{teamId:team.id}})}><Ionicons name="open-outline" size={17} color={colors.primary}/></Pressable>:null}
      <Pressable accessibilityRole="button" accessibilityLabel={t("tm1.notifications")} style={styles.teamHeaderAction} onPress={()=>router.push("/notifications")}><Ionicons name="notifications-outline" size={18} color={colors.primary}/></Pressable>
    </View>:null}
    <View testID="tm93-main-tabs" accessibilityRole="tablist" accessibilityLabel={t("tmnav.mainNavigation")} style={[styles.nav,{flexDirection:isRTL?"row-reverse":"row",flexWrap:compactNav?"nowrap":"wrap"}]}>
      {mainTabs.map(item=><Pressable key={item.id} accessibilityRole="tab"
        accessibilityLabel={t(item.key)} accessibilityState={{selected:activeMain===item.id}}
        onPress={()=>chooseMainTab(item.id)} style={[styles.navItem,!compactNav&&styles.wideTab,activeMain===item.id&&styles.navActive]}>
        <Ionicons name={item.icon} size={16} color={activeMain===item.id?colors.primary:colors.textMuted}/>
        <AppText variant="caption" weight="medium" style={[styles.navLabel,activeMain===item.id&&{color:colors.primary}]}>{t(item.key)}</AppText>
      </Pressable>)}
    </View>
    {activeMain==="aboutTeam"?<View testID="tm93-about-tabs" accessibilityRole="tablist" accessibilityLabel={t("tmnav.subNavigation")} style={[styles.subNav,{flexDirection:isRTL?"row-reverse":"row",flexWrap:compactNav?"nowrap":"wrap"}]}>
      {aboutTeamTabs.map(item=><Pressable key={item.id} accessibilityRole="tab"
        accessibilityLabel={t(item.key)} accessibilityState={{selected:tab===item.id}}
        onPress={()=>chooseTab(item.id)} style={[styles.subItem,!compactNav&&styles.wideTab,tab===item.id&&styles.subActive]}>
        
        <AppText variant="caption" weight="medium" style={[styles.navLabel,tab===item.id&&{color:colors.primary}]}>{t(item.key)}</AppText>
      </Pressable>)}
    </View>:null}
    </>} restoreScrollKey={tab==="players"&&selectedId?selectedId+":players:"+playerSection:tab==="competitions"&&selectedId?selectedId+":competitions":tab==="matches"&&selectedId?selectedId+":matches:"+matchSection:tab==="schedule"&&selectedId?selectedId+":program:"+programSection:undefined} restoreScrollReady={!loading&&loadedTeamKey===teamKey&&(tab==="competitions"||tab==="matches"||tab==="schedule"||playerSection==="ROSTER"||playerSection==="GUESTS"||attentionReady)} style={{paddingTop:spacing.sm}}>
    {listError?<Card style={styles.problemCard}>
      <AppText style={{color:colors.danger}}>{listError}</AppText>
      <Button variant="secondary" label={t("common.retry")} onPress={()=>setTeamListRefresh(x=>x+1)}/>
    </Card>:null}
    {(metadataError||attentionError)&&!listError?<Card style={styles.noticeCard}>
      <AppText variant="caption" muted>{t("tm1.partialData")}</AppText>
      <Button variant="secondary" label={t("common.retry")}
        onPress={()=>{setTeamListRefresh(x=>x+1);setRefresh(x=>x+1);}}/>
    </Card>:null}
    {error?<Card><AppText style={{color:colors.danger}}>{error}</AppText>
      <Button variant="secondary" label={t("common.retry")} onPress={()=>{setTeamListRefresh(x=>x+1);setRefresh(x=>x+1);}}/></Card>:null}
    {message?<Card style={{backgroundColor:colors.primarySoft}}><AppText style={{color:colors.primary}}>{message}</AppText></Card>:null}

    {visibleTeams.length===0&&!error&&!listError&&teamsActor===token?<Card style={{paddingVertical:spacing.xxl,alignItems:"center",gap:spacing.md}}>
      <Ionicons name="shield-checkmark-outline" size={54} color={colors.primary}/>
      <AppText variant="title" weight="bold" style={{textAlign:"center"}}>{t("tm1.welcome")}</AppText>
      <AppText muted style={{textAlign:"center"}}>{t("tm1.noTeam")}</AppText>
      <Button label={t("teams.createAction")} onPress={()=>router.push("/teams/create")}/>
      <Button variant="secondary" label={t("teams.invitationsTitle")} onPress={()=>router.push("/teams/invitations")}/>
      <Button variant="ghost" label={t("teams.title")} onPress={()=>router.push("/teams")}/>
    </Card>:null}
    {visibleTeams.length>0?<View style={{gap:spacing.sm}}>
      {pendingTeamSwitch?<Card testID="tm8-switch-confirm" style={styles.settingsDanger}>
        <AppText weight="semibold">{t("tm8.switchWarning")}</AppText>
        <View style={[styles.actions,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <Button variant="danger" label={t("tm8.discardAndSwitch")}
            disabled={busy||logoBusy||coverBusy}
            onPress={()=>{const next=pendingTeamSwitch;setPendingTeamSwitch(null);setSelectedId(next);}}/>
          <Button variant="secondary" label={t("common.cancel")}
            onPress={()=>setPendingTeamSwitch(null)}/>
        </View>
      </Card>:null}
      {!canWrite&&!loading?<Card style={{borderColor:colors.warning}}>
        <AppText weight="bold" style={{color:colors.warning}}>{t("tm1.readOnly")}</AppText>
        <Button variant="secondary" label={t("tm1.manageSubscription")} onPress={()=>router.push("/role-subscriptions/team-owner")}/>
      </Card>:null}
    </View>:null}

    {detailsError?.key===teamKey&&visibleTeams.length>0?<Card style={styles.problemCard}>
      <AppText style={{color:colors.danger}}>{detailsError.message}</AppText>
      <Button variant="secondary" label={t("common.retry")} onPress={()=>setRefresh(x=>x+1)}/>
    </Card>:(loading||team?.id!==selectedId||loadedTeamKey!==teamKey||!overview)&&visibleTeams.length>0?
      <DataLoadingState variant="dashboard" minHeight={400}/>:team&&overview?<>
      {tab==="overview"?<TeamManagerOverviewPanel
        team={team} overview={overview}
        operations={overviewOpsKey===teamKey?overviewOps:null}
        operationsReady={overviewOpsKey===teamKey&&overviewOps!==null}
        operationsFailed={overviewOpsErrorKey===teamKey}
        onRetryOperations={()=>setOverviewOpsReload(value=>value+1)}
        pendingRequests={attentionReady&&attentionLoaded.requests?pending.length:null}
        pendingInvites={attentionReady&&attentionLoaded.invitations?outstanding.length:null}
        unreadNotifications={attentionReady&&attentionLoaded.notifications?unread:null}
        canWrite={canWrite} subscriptionStatus={selectedLicense?selectedLicense.status:offer?.status??null}
        subscriptionUntil={selectedLicense?selectedLicense.activeUntil:offer?.activeUntil??null}
        onOpen={chooseTab}
        onPlayersSection={openPlayerSection}
        onCompetitionSection={openCompetitionSection}
        onInvite={startInvite} onNewActivity={()=>{setNewActivityFocus(true);chooseTab("schedule");}}
        onLineup={id=>{setLineupFocus(id);setMatchSection("LINEUPS");chooseTab("matches");}}
      />:null}

      {tab==="players"?<View testID="tm-players-workspace" style={styles.playersWorkspace}>
        <View testID="tm-players-subtabs" accessibilityRole="tablist" accessibilityLabel={t("tmPlayers.navigation")}
          style={[styles.playersTabs,{flexDirection:isRTL?"row-reverse":"row",flexWrap:compactNav?"nowrap":"wrap"}]}>
          {([
            {id:"ROSTER",icon:"people-outline",label:t("tmPlayers.roster"),count:team.rosterCount},
            {id:"REQUESTS",icon:"person-add-outline",label:t("tmPlayers.requests"),
              count:attentionReady&&attentionLoaded.requests?pending.length:null},
            {id:"INVITATIONS",icon:"mail-outline",label:t("tm93.invites"),
              count:attentionReady&&attentionLoaded.invitations?outstanding.length:null},
            {id:"GUESTS",icon:"people-circle-outline",label:t("tm93.guests"),count:overview.guests.length},
          ] as const).map(item=><Pressable key={item.id}
            testID={`tm-players-tab-${item.id}`} accessibilityRole="tab"
            accessibilityState={{selected:playerSection===item.id}}
            onPress={()=>setPlayerSection(item.id)}
            style={[styles.playersTab,!compactNav&&styles.wideTab,playerSection===item.id&&styles.playersTabActive]}>
            <AppText weight="medium" variant="caption" style={[styles.navLabel,{color:playerSection===item.id?colors.primary:colors.text}]}>{item.label}</AppText>
            <AppText variant="caption" style={[styles.navLabel,{color:playerSection===item.id?colors.primary:colors.textMuted}]}>{item.count??"—"}</AppText>
          </Pressable>)}
        </View>

        {playerSection==="ROSTER"?<Card testID="tm-players-roster" style={styles.playersCard}>
          <View style={[styles.row,{flexDirection:isRTL?"row-reverse":"row"}]}>
              <AppText weight="semibold" style={{flex:1,fontSize:15,lineHeight:20}}>{t("tmPlayers.roster")} ({team.rosterCount})</AppText>
              <Button label={t("teams.invite")} variant="ghost" style={styles.smallButton} labelStyle={styles.smallLabel} onPress={startInvite} disabled={!canWrite}/>
            </View>
          <Pressable testID="tm95-manage-roster-link" accessibilityRole="button" accessibilityLabel={t("tm1.manageMembers")} onPress={()=>router.push({pathname:"/teams/[teamId]/manage",params:{teamId:team.id,returnTo:"team-players"}})} style={[styles.rosterManageLink,{flexDirection:isRTL?"row-reverse":"row"}]}><Ionicons name="people-outline" size={16} color={colors.primary}/><AppText weight="medium" style={{flex:1,minWidth:0,fontSize:13,lineHeight:18}}>{t("tm1.manageMembers")}</AppText><Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={15} color={colors.textMuted}/></Pressable>
          <View testID="tm93-roster-filters" style={{gap:6,flexDirection:inlineFilters?(isRTL?"row-reverse":"row"):"column"}}>
            <TextField testID="tm-players-search" label={t("tmPlayers.searchHint")} hideLabel compact
              placeholder={t("tmPlayers.search")} value={playerSearch} containerStyle={inlineFilters?{flex:1.2}: {}}
              onChangeText={setPlayerSearch} maxLength={100}/>
            <OptionSelect label={t("tmPlayers.positionFilter")} hideLabel compact value={playerPosition} onChange={setPlayerPosition}
              containerStyle={inlineFilters?{flex:1}: {}} options={[{value:"ALL" as const,label:t("tmPlayers.allPositions")},...positions.map(id=>({value:id,label:t(`teams.position.${id}` as never)}))]}/>
          </View>
          <AppText variant="caption" muted>{t("tmPlayers.results",{count:playersMatching.length})}</AppText>
          {!playersMatching.length?<View style={styles.playersEmpty}>
            <Ionicons name="search-outline" color={colors.textMuted} size={18}/>
            <AppText muted>{t("tmPlayers.noMatches")}</AppText>
            <Button label={t("tmPlayers.clearFilters")} variant="secondary"
              onPress={()=>{setPlayerSearch("");setPlayerPosition("ALL");}}/>
          </View>:null}
          {playersMatching.map(member=><Pressable key={member.userId} accessibilityRole="button" accessibilityLabel={member.publicDisplayName} onPress={()=>router.push({pathname:"/players/[playerId]",params:{playerId:member.userId,returnTo:"team-players"}})} style={styles.playerRow}>
            <View style={[styles.row,{flexDirection:isRTL?"row-reverse":"row"}]}>
              {member.imageUrl?<Image style={styles.avatar}
                source={{uri:resolveMediaImageUrl(member.imageUrl)??member.imageUrl}}/>:
                <View style={styles.avatar}><Ionicons name="person-outline" size={16} color={colors.primary}/></View>}
              <View style={{flex:1,minWidth:0,gap:1}}>
                <AppText weight="semibold" style={styles.smallLabel}>{member.publicDisplayName}</AppText>
                <AppText variant="caption" muted>
                  {t(`teams.position.${member.position}` as never)} · {t(`teams.role.${member.role}` as never)}
                </AppText>
              </View>
              {member.shirtNumber!==null?<AppText weight="bold" style={styles.shirtNumber}>#{member.shirtNumber}</AppText>:null}
              {team.captainUserId===member.userId?<Ionicons name="star" size={15} color={colors.primary}/>:null}
              <Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={14} color={colors.textMuted}/>
            </View>
          </Pressable>)}

        </Card>:null}

        {playerSection==="REQUESTS"?<Card testID="tm-players-requests" style={styles.playersCard}>
          <AppText weight="semibold" style={{fontSize:15,lineHeight:20}}>{t("tmPlayers.requests")}</AppText>

          <OptionSelect label={t("tm93.status")} hideLabel compact value={requestHistory?"HISTORY":"PENDING"} onChange={v=>setRequestHistory(v==="HISTORY")} options={[{value:"PENDING",label:t("tmPlayers.pending")},{value:"HISTORY",label:t("tmPlayers.history")}]}/>
          {!(attentionReady&&attentionLoaded.requests)?<AppText muted>{t("tm1.partialData")}</AppText>:null}
          {attentionReady&&attentionLoaded.requests&&requestRows.length===0?
            <AppText muted>{requestHistory?t("tmPlayers.noHistory"):t("tm1.noRequests")}</AppText>:null}
          {requestRows.map(request=><View key={request.id} style={styles.divider}>
            <View style={[styles.row,{flexDirection:isRTL?"row-reverse":"row"}]}><View style={styles.avatar}><Ionicons name="person-outline" size={15} color={colors.primary}/></View><View style={{flex:1,minWidth:0,gap:1}}><AppText weight="semibold" style={styles.smallLabel}>{request.requesterDisplayName}</AppText><AppText variant="caption" muted>{formatCompetitionDateTime(request.createdAt,language)}</AppText></View></View>
            {request.status!=="PENDING"?<AppText variant="caption"
              style={{color:request.status==="ACCEPTED"?colors.success:request.status==="REJECTED"?colors.danger:colors.textMuted}}>{t(`tmPlayers.requestStatus.${request.status}` as never)}</AppText>:null}
            {request.status==="PENDING"?<View style={[styles.actions,{flexDirection:isRTL?"row-reverse":"row"}]}>
              <Button label={t("teams.accept")} style={styles.compactAction} labelStyle={styles.smallLabel} disabled={!canWrite||busy}
                loading={joinAction?.requestId===request.id&&joinAction.accept}
                onPress={()=>void respondToPlayerRequest(request.id,true)}/>
              <Button label={t("teams.decline")} style={styles.compactAction} labelStyle={styles.smallLabel} variant="secondary" disabled={!canWrite||busy}
                loading={joinAction?.requestId===request.id&&!joinAction.accept}
                onPress={()=>void respondToPlayerRequest(request.id,false)}/>
            </View>:null}
            {joinActionError?.requestId===request.id?
              <AppText style={{color:colors.danger}}>{joinActionError.message}</AppText>:null}
          </View>)}
        </Card>:null}

        {playerSection==="INVITATIONS"?<Card testID="tm-players-invitations" style={styles.playersCard}>
          <View style={[styles.row,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText weight="semibold" style={{flex:1,fontSize:15,lineHeight:20}}>{t("tmPlayers.invitations")}</AppText><Button label={t("teams.invite")} variant="ghost" style={styles.smallButton} labelStyle={styles.smallLabel} disabled={!canWrite||busy} onPress={startInvite}/></View>
          <OptionSelect label={t("tm93.status")} hideLabel compact value={inviteHistory?"HISTORY":"PENDING"} onChange={v=>setInviteHistory(v==="HISTORY")} options={[{value:"PENDING",label:t("tmPlayers.pending")},{value:"HISTORY",label:t("tmPlayers.history")}]}/>
          {!(attentionReady&&attentionLoaded.invitations)?<AppText muted>{t("tm1.partialData")}</AppText>:null}
          {attentionReady&&attentionLoaded.invitations&&invitationRows.length===0?
            <AppText muted>{inviteHistory?t("tmPlayers.noHistory"):t("tm1.noInvites")}</AppText>:null}
          {invitationRows.map(inv=><View key={inv.id} style={styles.divider}>
            <View style={[styles.row,{flexDirection:isRTL?"row-reverse":"row"}]}><View style={styles.avatar}><Ionicons name="mail-outline" size={15} color={colors.primary}/></View><View style={{flex:1,minWidth:0,gap:1}}><AppText weight="semibold" style={styles.smallLabel}>{inv.invitedPublicDisplayName}</AppText><AppText variant="caption" muted>{t(`teams.role.${inv.role}` as never)} · {formatCompetitionDateTime(inv.createdAt,language)}</AppText></View></View>
            <AppText variant="caption" style={{color:inv.status==="ACCEPTED"?colors.success:inv.status==="PENDING"?colors.warning:colors.textMuted}}>
              {t(`tmPlayers.invitationStatus.${inv.status}` as never)}
            </AppText>
            {inv.status==="PENDING"?<>
              <AppText variant="caption" muted>{t("tmPlayers.expires")}: {formatCompetitionDateTime(inv.expiresAt,language)}</AppText>
              <Button label={t("tm1.revoke")} variant="ghost" style={styles.smallButton} labelStyle={styles.smallLabel} disabled={!canWrite||busy}
                onPress={()=>Alert.alert(t("teams.revokeInvitation"),inv.invitedPublicDisplayName,[{text:t("common.cancel"),style:"cancel"},{text:t("teams.revokeInvitation"),style:"destructive",onPress:()=>void perform(()=>teamApi.revokeInvitation(token!,team.id,inv.id))}])}/>
            </>:null}
          </View>)}
        </Card>:null}

        {playerSection==="GUESTS"?<Card testID="tm-players-guests" style={styles.playersCard}>
          <View style={[styles.row,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText weight="semibold" style={{flex:1,fontSize:15,lineHeight:20}}>{t("tm1.temporaryPlayers")} ({overview.guests.length})</AppText><Button label={t("tm1.addGuest")} variant="ghost" style={styles.smallButton} labelStyle={styles.smallLabel} disabled={!canWrite||busy} onPress={()=>startGuest()}/></View>
          <AppText variant="caption" muted>{t("tm1.guestHint")}</AppText>
          {overview.guests.length===0?<AppText muted>{t("tmPlayers.noGuests")}</AppText>:null}
          {overview.guests.map(guest=><View key={guest.id} style={styles.divider}>
            <View style={[styles.row,{flexDirection:isRTL?"row-reverse":"row"}]}><View style={styles.avatar}><Ionicons name="person-outline" size={16} color={colors.primary}/></View><View style={{flex:1,minWidth:0}}><AppText weight="medium" style={styles.smallLabel}>{guest.name}</AppText><AppText variant="caption" muted>{t(`teams.position.${guest.position}` as never)}</AppText></View>{guest.shirtNumber!==null?<AppText style={styles.shirtNumber}>#{guest.shirtNumber}</AppText>:null}<Pressable accessibilityRole="button" accessibilityLabel={t("tm1.edit")} accessibilityState={{expanded:guestMenu===guest.id}} style={styles.teamHeaderAction} onPress={()=>setGuestMenu(guestMenu===guest.id?null:guest.id)}><Ionicons name="ellipsis-vertical" size={16} color={colors.textMuted}/></Pressable></View>
            {guestMenu===guest.id?<View style={[styles.actions,{flexDirection:isRTL?"row-reverse":"row"}]}>
              <Button label={t("tm1.edit")} variant="secondary" style={styles.action}
                disabled={!canWrite||busy} onPress={()=>startGuest(guest)}/>
              <Button label={t("tm1.remove")} variant="ghost" style={styles.action}
                disabled={!canWrite||busy} onPress={()=>{setGuestMenu(null);setGuestToRemove(guest.id);}}/>
            </View>:null}
            {guestToRemove===guest.id?<View testID="tm-guest-delete-confirm" style={styles.playersConfirmation}>
              <AppText weight="semibold">{t("tmPlayers.confirmRemoveGuest")}</AppText>
              <View style={[styles.actions,{flexDirection:isRTL?"row-reverse":"row"}]}>
                <Button label={t("tm1.remove")} variant="danger" style={styles.action}
                  loading={busy} disabled={!canWrite||busy}
                  onPress={()=>void perform(()=>teamManagerApi.deleteGuest(token!,team.id,guest.id),
                    ()=>{setGuestToRemove(null);if(editingGuest===guest.id)resetGuest();})}/>
                <Button label={t("common.cancel")} variant="secondary" style={styles.action}
                  onPress={()=>setGuestToRemove(null)}/>
              </View>
            </View>:null}
          </View>)}
        </Card>:null}
        {playerEditor==="GUEST"?<CompactActionEditor title={editingGuest?t("tmPlayers.editGuest"):t("tm1.addGuest")} busy={busy} error={error} onClose={closePlayerEditor} footer={<CompactActionButton label={editingGuest?t("common.save"):t("tm1.addGuest")} loading={busy} disabled={!canWrite||busy||guestName.trim().length<2||!validJersey} onPress={()=>void saveGuest()}/>}>
          <TextField compact label={t("tm1.playerName")} value={guestName} onChangeText={setGuestName} maxLength={100} editable={!busy}/>
          <OptionSelect compact label={t("tm1.position")} value={guestPosition} onChange={setGuestPosition} disabled={busy} options={positions.map(id=>({value:id,label:t(`teams.position.${id}` as never)}))}/>
          <TextField compact label={t("teams.shirtNumber")} value={guestJersey} onChangeText={setGuestJersey} keyboardType="number-pad" forceLtr maxLength={2} editable={!busy}/>
          {!validJersey?<AppText variant="caption" style={{color:colors.danger}}>{t("teams.shirtNumberInvalid")}</AppText>:null}
        </CompactActionEditor>:null}
      </View>:null}

      {playerEditor==="INVITE"?<CompactActionEditor title={t("tm1.invitePlayer")} busy={busy} error={error} onClose={closePlayerEditor} footer={<CompactActionButton testID="tm-players-send-invite" label={t("teams.sendInvite")} loading={busy} disabled={!canWrite||busy||inviteIdentifier.trim().length<3||inviteNumber===undefined} onPress={()=>{if(inviteNumber===undefined)return;void perform(()=>teamApi.invite(token!,team.id,{identifier:inviteIdentifier.trim(),role:inviteRole,shirtNumber:inviteNumber}),()=>{setInviteIdentifier("");setInviteJersey("");setPlayerEditor(null);});}}/>}>
        <InvitePlayerFields teamName={team.name} logo={resolveMediaImageUrl(team.logoUrl)} identifier={inviteIdentifier} role={inviteRole} shirtNumber={inviteJersey} onIdentifier={setInviteIdentifier} onRole={setInviteRole} onShirtNumber={setInviteJersey} busy={busy}/>
      </CompactActionEditor>:null}

      {(tab==="competitions"||tab==="matches"||tab==="schedule")&&token?<TeamCompetitionOps
        tab={tab} team={team} token={token} canWrite={canWrite} onSelectTab={chooseTab} onProgramSectionChange={setProgramSection}
        matchSection={matchSection} onMatchSectionChange={setMatchSection}
        focusMatchId={lineupFocus} onConsumedFocus={()=>setLineupFocus(null)} onOverviewLineupDone={()=>{chooseTab("overview");setRefresh(value=>value+1);}}
        focusCompetitionSection={competitionFocus} onConsumedCompetitionFocus={()=>setCompetitionFocus(null)} focusNewActivity={newActivityFocus} activityPrefill={bookingActivity} onConsumedNewActivity={()=>{setNewActivityFocus(false);setBookingActivity(null);}} onOverviewActivityDone={()=>{chooseTab("overview");setRefresh(value=>value+1);}}/>:null}

      {(tab==="media"||tab==="statistics"||tab==="matches"&&matchSection==="FRIENDLIES")&&token?
        <TeamGrowthPanel tab={tab} team={team} token={token} canWrite={canWrite}/>:null}

      {tab==="settings"?<View testID="tm8-settings" style={styles.settingsRoot}>
        <View style={[styles.row,{flexDirection:isRTL?"row-reverse":"row"}]}>{team.logoUrl?<Image source={{uri:resolveMediaImageUrl(team.logoUrl)??team.logoUrl}} style={styles.settingsIdentityLogo}/>:<Ionicons name="shield-outline" size={24} color={colors.primary}/>}<View style={{flex:1,minWidth:0}}><AppText weight="semibold" style={{fontSize:15,lineHeight:20}}>{team.name}</AppText><AppText variant="caption" muted>{team.city}</AppText></View><Pressable accessibilityRole="button" accessibilityLabel={t("tm1.publicProfile")} style={styles.teamHeaderAction} onPress={()=>router.push({pathname:"/teams/[teamId]",params:{teamId:team.id}})}><Ionicons name="open-outline" size={16} color={colors.primary}/></Pressable></View>
        <AppText variant="caption" muted>{t("tm8.section.PROFILE")}</AppText>
        <Card style={styles.settingsList}>
          <SettingsHeader id="PROFILE" field="IDENTITY" expanded={false} icon="shield-outline" label={t("tm1.teamIdentity")} summary="" onPress={()=>toggleSettings("PROFILE","IDENTITY")}/>
          <SettingsHeader id="PROFILE" field="IMAGES" expanded={false} icon="image-outline" label={t("tm93.logoCover")} summary="" onPress={()=>toggleSettings("PROFILE","IMAGES")}/>
          <SettingsHeader id="PROFILE" field="DESCRIPTION" expanded={false} icon="document-text-outline" label={t("tm1.description")} summary="" onPress={()=>toggleSettings("PROFILE","DESCRIPTION")}/>
          <SettingsHeader id="PROFILE" field="LOCATION" expanded={false} icon="location-outline" label={t("tm93.location")} summary={team.city} onPress={()=>toggleSettings("PROFILE","LOCATION")}/>
          <SettingsHeader id="PROFILE" field="FOUNDED" expanded={false} icon="calendar-outline" label={t("tm93.founded")} summary={profile.foundedOn??""} onPress={()=>toggleSettings("PROFILE","FOUNDED")}/>
          <SettingsHeader id="PROFILE" field="COLORS" expanded={false} icon="color-palette-outline" label={t("tm93.colors")} summary="" onPress={()=>toggleSettings("PROFILE","COLORS")}/>
          <SettingsHeader id="PROFILE" field="PRIVACY" expanded={false} icon="eye-outline" label={t("teams.privacy")} summary={t(`teams.privacy.${privacy}` as never)} onPress={()=>toggleSettings("PROFILE","PRIVACY")}/>
        </Card>
        <AppText variant="caption" muted>{t("tm93.membersContact")}</AppText>
        <Card style={styles.settingsList}>
          <SettingsHeader id="MEMBERSHIP" expanded={false} icon="people-outline" label={t("tm1.membershipSettings")} summary="" onPress={()=>toggleSettings("MEMBERSHIP")}/>
          <SettingsHeader id="CONTACT" field="CONTACT" expanded={false} icon="call-outline" label={t("tm8.section.CONTACT")} summary="" onPress={()=>toggleSettings("CONTACT","CONTACT")}/>
          <SettingsHeader id="CONTACT" field="VENUE" expanded={false} icon="football-outline" label={t("tm1.homeVenue")} summary="" onPress={()=>toggleSettings("CONTACT","VENUE")}/>
          <SettingsHeader id="PERMISSIONS" expanded={false} icon="lock-closed-outline" label={t("tm1.permissions")} summary="" onPress={()=>toggleSettings("PERMISSIONS")}/>
        </Card>
        <AppText variant="caption" muted>{t("tm1.subscription")}</AppText>
        <Card style={styles.settingsSummary}><View style={[styles.row,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText weight="bold" style={{flex:1,color:colors.primary,fontSize:18,lineHeight:24}}>{capacity?.monthlyPriceAfn??300} AFN/{t("roles.month")}</AppText><AppText variant="caption" muted>{selectedLicense?.status??t("tm8.noLicense")}</AppText></View><AppText variant="caption" muted>{t("tm8.selectedTeamExpiry")}: {date(selectedLicense?.activeUntil??null)}</AppText><SettingsHeader id="SUBSCRIPTION" expanded={false} icon="card-outline" label={t("tm1.manageSubscription")} summary="" onPress={()=>toggleSettings("SUBSCRIPTION")}/></Card>
        {settingsSection!==null?<Modal visible animationType="slide" onRequestClose={closeSettings}><SafeAreaView style={styles.editorScreen}>
          <View style={[styles.editorHeader,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText weight="semibold" style={{flex:1,fontSize:15,lineHeight:20}}>{settingsSection==="PROFILE"?t((({IDENTITY:"tm1.teamIdentity",IMAGES:"tm93.logoCover",DESCRIPTION:"tm1.description",LOCATION:"tm93.location",FOUNDED:"tm93.founded",COLORS:"tm93.colors",PRIVACY:"teams.privacy",CONTACT:"tm8.section.CONTACT",VENUE:"tm1.homeVenue"}) as const)[settingsField]):settingsSection==="CONTACT"&&settingsField==="VENUE"?t("tm1.homeVenue"):t(`tm8.section.${settingsSection}` as never)}</AppText><Pressable accessibilityRole="button" accessibilityLabel={t("common.cancel")} disabled={busy||logoBusy||coverBusy||slotBusy} onPress={closeSettings} style={styles.teamHeaderAction}><Ionicons name="close" size={18} color={colors.textMuted}/></Pressable></View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:10,gap:8}}>
          {error?<AppText accessibilityRole="alert" style={{color:colors.danger}}>{error}</AppText>:null}
          {message?<AppText accessibilityLiveRegion="polite" style={{color:colors.success}}>{message}</AppText>:null}
        {settingsSection==="PROFILE"?<View testID="tm8-content-PROFILE" style={styles.settingsContent}>
        <Card style={styles.settingsSummary}>
          {settingsField==="IDENTITY"?<TextField compact label={t("teams.name")} value={name} onChangeText={setName}/>:null}
          {settingsField==="LOCATION"?<TextField compact label={t("teams.city")} value={city} onChangeText={setCity}/>:null}
          {settingsField==="IMAGES"?<>
          <AppText variant="caption" muted>{t("tm8.logoHint")}</AppText>
          {logoUrl?<View testID="tm8-logo-preview" style={[styles.row,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <Image source={{uri:resolveMediaImageUrl(logoUrl)??logoUrl}}
              style={styles.settingsLogo} resizeMode="cover"/>
            <AppText variant="caption" muted style={{flex:1}}>{t("tm8.logoCurrent")}</AppText>
          </View>:null}
          <View style={[styles.actions,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <SettingsButton testID="tm8-logo-gallery" label={t("tm8.chooseGallery")}
              variant="secondary" disabled={!canWrite||busy||logoBusy} loading={logoBusy}
              onPress={()=>void chooseLogo("GALLERY")}/>
            <SettingsButton testID="tm8-logo-files" label={t("tm8.chooseFiles")}
              variant="secondary" disabled={!canWrite||busy||logoBusy} loading={logoBusy}
              onPress={()=>void chooseLogo("FILES")}/>
            {logoUrl?<SettingsButton label={t("tm8.removeLogo")} variant="ghost"
              disabled={!canWrite||busy||logoBusy} onPress={()=>setRemoveLogoConfirm(true)}/>:null}
          </View>
          {removeLogoConfirm?<View testID="tm8-logo-remove-confirm" style={styles.settingsDanger}>
            <AppText style={{color:colors.danger}}>{t("tm8.removeLogoConfirm")}</AppText>
            <View style={[styles.actions,{flexDirection:isRTL?"row-reverse":"row"}]}>
              <SettingsButton label={t("tm8.removeLogo")} variant="danger" disabled={!canWrite||logoBusy||busy}
                loading={logoBusy} onPress={()=>void persistLogo(null)}/>
              <SettingsButton label={t("common.cancel")} variant="secondary" onPress={()=>setRemoveLogoConfirm(false)}/>
            </View>
          </View>:null}
          <TextField compact label={t("teams.logoUrl")} value={logoUrl} onChangeText={setLogoUrl}
            autoCapitalize="none" forceLtr placeholder="https://..."/>
          {!logoUrlOk?<AppText variant="caption" style={{color:colors.danger}}>
            {t("tm8.logoUrlInvalid")}
          </AppText>:null}
          <View testID="team-cover-settings" style={styles.coverSettings}>
            <AppText weight="semibold">{t("teams.phase3.coverTitle")}</AppText>
            <View style={styles.coverPreview}>
              {profile.coverImageUrl?<Image
                source={{uri:coverPreview?.url===profile.coverImageUrl?coverPreview.uri:
                  resolveMediaImageUrl(profile.coverImageUrl)??""}}
                resizeMode="cover" style={{width:"100%",height:"100%"}}/>:
                <View style={styles.coverEmpty}>
                  <Ionicons name="image-outline" size={29} color={colors.textMuted}/>
                  <AppText variant="caption" muted>{t("teams.phase3.coverEmpty")}</AppText>
                </View>}
            </View>
            <View style={[styles.row,{flexDirection:isRTL?"row-reverse":"row",flexWrap:"wrap"}]}>
              <SettingsButton label={t("teams.phase3.chooseCover")} variant="secondary"
                disabled={!canWrite||coverBusy||busy} loading={coverBusy}
                onPress={()=>void chooseCover()}/>
              {profile.coverImageUrl?<SettingsButton label={t("teams.phase3.removeCover")} variant="secondary"
                disabled={!canWrite||coverBusy||busy} onPress={()=>{
                  setProfile(v=>({...v,coverImageUrl:null}));setCoverPreview(null);
                }}/>:null}
            </View>
            <AppText variant="caption" muted>{t("teams.phase3.coverHint")}</AppText>
          </View>
          </>:null}
          {settingsField==="LOCATION"?<><TextField compact label={t("tm1.province")} value={profile.province??""} onChangeText={v=>updateProfile("province",v||null)}/>
          <TextField compact label={t("tm1.district")} value={profile.district??""} onChangeText={v=>updateProfile("district",v||null)}/>
          </>:null}
          {settingsField==="DESCRIPTION"?<TextField compact label={t("tm1.description")} value={profile.description??""} onChangeText={v=>updateProfile("description",v||null)} multiline/>:null}
          {settingsField==="FOUNDED"?<TextField compact label={t("tm1.foundedOn")} value={profile.foundedOn??""}
            onChangeText={v=>updateProfile("foundedOn",v||null)} placeholder="YYYY-MM-DD" forceLtr/>:null}
          {settingsField==="COLORS"?<><TextField compact label={t("tm1.primaryColor")} value={profile.primaryColor??""}
            onChangeText={v=>updateProfile("primaryColor",v||null)} placeholder="#155EEF" forceLtr/>
          <TextField compact label={t("tm1.secondaryColor")} value={profile.secondaryColor??""}
            onChangeText={v=>updateProfile("secondaryColor",v||null)} placeholder="#FFFFFF" forceLtr/>
          </>:null}
          {settingsField==="PRIVACY"?<OptionSelect compact label={t("teams.privacy")} value={privacy} onChange={setPrivacy} options={["PUBLIC","PRIVATE"].map(id=>({value:id as TeamPrivacy,label:t(`teams.privacy.${id}` as never)}))}/>:null}
          {settingsField==="LOCATION"||settingsField==="IMAGES"?<AppText variant="caption" muted>{t("tm8.saveHint")}</AppText>:null}
          {["IDENTITY","LOCATION","PRIVACY","IMAGES"].includes(settingsField)?<SettingsButton testID="tm8-save-team-details" label={t("tm8.saveTeam")}
            loading={busy} disabled={!canWrite||busy||logoBusy||name.trim().length<2||
              city.trim().length<2||!logoUrlOk||!teamDirty}
            onPress={()=>void saveTeamDetails()}/>:null}
          {["IMAGES","LOCATION","DESCRIPTION","FOUNDED","COLORS"].includes(settingsField)?<SettingsButton testID="tm8-save-profile" label={t("tm8.saveProfile")} variant="secondary"
            loading={busy} disabled={!canWrite||busy||coverBusy||logoBusy||!profileDirty||
              !foundedOk||!colorOk(profile.primaryColor)||!colorOk(profile.secondaryColor)||!whatsappOk}
            onPress={()=>void saveProfileSettings()}/>:null}
        </Card>
        </View>:null}

        {settingsSection==="MEMBERSHIP"?<View testID="tm8-content-MEMBERSHIP" style={styles.settingsContent}>
        <Card><AppText weight="semibold" style={{fontSize:15,lineHeight:20}}>{t("tm1.membershipSettings")}</AppText>
          <AppText variant="caption" muted>{t("tm1.allowRequestsHint")}</AppText>
          <OptionSelect compact label={t("tm1.membershipSettings")} value={profile.allowJoinRequests?"YES":"NO"} onChange={v=>updateProfile("allowJoinRequests",v==="YES")} options={[{value:"YES",label:t("tm1.allowRequests")},{value:"NO",label:t("tm1.invitationOnly")}]}/>
          <SettingsButton label={t("tm8.saveProfile")} loading={busy}
            disabled={!canWrite||busy||coverBusy||logoBusy||!profileDirty||
              !foundedOk||!colorOk(profile.primaryColor)||!colorOk(profile.secondaryColor)||!whatsappOk}
            onPress={()=>void saveProfileSettings()}/>
        </Card>
        </View>:null}

        {settingsSection==="CONTACT"?<View testID="tm8-content-CONTACT" style={styles.settingsContent}>
        {settingsField==="CONTACT"?<Card style={styles.settingsSummary}>
          <AppText weight="semibold" style={{fontSize:15,lineHeight:20}}>{t("teamWhatsApp.title")}</AppText>
          <AppText variant="caption" muted>{t("teamWhatsApp.managerHint")}</AppText>
          <TextField compact label={t("tm1.contactPhone")} value={profile.contactPhone??""} keyboardType="phone-pad"
            onChangeText={v=>updateProfile("contactPhone",v||null)} forceLtr/>
          <TextField compact label={t("teamWhatsApp.groupInviteUrl")}
            placeholder="https://chat.whatsapp.com/..."
            value={profile.whatsappGroupUrl??""}
            onChangeText={value=>updateProfile("whatsappGroupUrl",value.trim()?value:null)}
            maxLength={400} autoCapitalize="none" forceLtr/>
          {!whatsappOk?<AppText variant="caption" style={{color:colors.danger}}>
            {t("teamWhatsApp.invalid")}</AppText>:null}
          <AppText variant="caption" muted>{t("teamWhatsApp.privacyHint")}</AppText>
          <SettingsButton label={t("tm8.saveProfile")} disabled={!canWrite||!whatsappOk||busy||
              logoBusy||coverBusy||!profileDirty||!foundedOk||
              !colorOk(profile.primaryColor)||!colorOk(profile.secondaryColor)}
            loading={busy} onPress={()=>void saveProfileSettings()}/>
          {overview.profile.whatsappGroupUrl?<WhatsAppGroupButton url={overview.profile.whatsappGroupUrl}/>:null}
        </Card>:null}
        {settingsField==="VENUE"?<Card style={styles.settingsSummary}><AppText weight="semibold" style={{fontSize:15,lineHeight:20}}>{t("tm1.homeVenue")}</AppText>
          <AppText variant="caption" muted>{t("tm1.homeVenueHint")}</AppText>
          <SettingsButton variant="secondary" label={t("tm1.chooseVenue")} onPress={()=>setShowVenues(v=>!v)}/>
          {showVenues?<View style={{gap:spacing.sm}}>
            <TextField compact label={t("tm1.searchVenue")} value={venueSearch} onChangeText={setVenueSearch}/>
            <SettingsButton variant="ghost" label={t("tm1.clearVenue")} onPress={()=>updateProfile("homeVenueId",null)}/>
            {venues.slice(0,18).map(venue=><Pressable key={venue.id}
              accessibilityRole="button" style={[styles.option,venue.id===profile.homeVenueId&&styles.optionActive]}
              onPress={()=>{updateProfile("homeVenueId",venue.id);setShowVenues(false);}}>
              <AppText weight="semibold">{venue.name}</AppText>
              <AppText variant="caption" muted>{venue.city} · {venue.province}</AppText>
            </Pressable>)}
          </View>:null}
          <SettingsButton label={t("tm8.saveProfile")} disabled={!canWrite||busy||logoBusy||coverBusy||
              !profileDirty||!foundedOk||!colorOk(profile.primaryColor)||
              !colorOk(profile.secondaryColor)||!whatsappOk} loading={busy}
            onPress={()=>void saveProfileSettings()}/>
        </Card>:null}
        </View>:null}

        {settingsSection==="SUBSCRIPTION"?<View testID="tm8-content-SUBSCRIPTION" style={styles.settingsContent}>
        <Card>
          <AppText weight="semibold" style={{fontSize:15,lineHeight:20}}>{t("tmBilling.subscriptionPerTeam")}</AppText>
          <AppText variant="caption" muted>{t("tmBilling.policy")}</AppText>
          <AppText weight="semibold">{t("tm8.selectedTeamStatus")}: {selectedLicense?.status??t("tm8.noLicense")}</AppText>
          <AppText variant="caption" muted>{t("tm8.selectedTeamExpiry")}: {date(selectedLicense?.activeUntil??null)}</AppText>
          <AppText variant="caption" muted>{t("tmBilling.ownedTeams")}: {capacity?.ownedTeams??visibleTeams.length}</AppText>
          <AppText variant="title" weight="bold" style={{color:colors.primary}}>{capacity?.monthlyPriceAfn??300} AFN/{t("roles.month")}</AppText>
          {(capacity?.slots??[]).filter(slot=>slot.teamId).map(slot=><View key={slot.id} style={styles.divider}>
            <AppText weight="semibold">{slot.teamName??t("tmBilling.additionalTitle")}</AppText>
            <AppText variant="caption" muted>{t("tmBilling.status")}: {slot.status}</AppText>
            <AppText variant="caption" muted>{t("tm1.expires")}: {date(slot.activeUntil)}</AppText>
            {slot.status==="EXPIRED"||slot.status==="CANCELLED"?<SettingsButton
              label={t("tmBilling.renew")} disabled={slotBusy} loading={slotBusy}
              onPress={()=>void requestSlot(slot.id)}/>:null}
          </View>)}
          {(capacity?.slots??[]).filter(slot=>!slot.teamId).map(slot=><View key={slot.id} style={styles.divider}>
            <AppText variant="caption" muted>{t("tmBilling.status")}: {slot.status}</AppText>
            <AppText variant="caption" muted>{t("tm1.expires")}: {date(slot.activeUntil)}</AppText>
          </View>)}
          <TextField compact label={t("roles.paymentReference")} value={paymentRef} onChangeText={setPaymentRef}/>
          <SettingsButton label={t("tmBilling.requestExtra")} variant="secondary"
            disabled={!capacity?.baseActive||slotBusy} loading={slotBusy}
            onPress={()=>void requestSlot()}/>
          <SettingsButton label={t("tm1.newTeam")} onPress={()=>router.push("/teams/create")}/>
          <AppText variant="caption" muted>{t("tmBilling.approvalHint")}</AppText>
        </Card>

        <Card><AppText weight="semibold" style={{fontSize:15,lineHeight:20}}>{t("tm1.subscription")}</AppText>
          <AppText>{t("tm1.status")}: {offer?.status??"—"}</AppText>
          <AppText variant="caption" muted>{t("tm1.expires")}: {date(offer?.activeUntil??null)}</AppText>
          <SettingsButton label={t("tm1.manageSubscription")} onPress={()=>router.push("/role-subscriptions/team-owner")}/>
        </Card>
        </View>:null}

        {settingsSection==="PERMISSIONS"?<View testID="tm8-content-PERMISSIONS" style={styles.settingsContent}>
        <Card><AppText weight="semibold" style={{fontSize:15,lineHeight:20}}>{t("tm1.permissions")}</AppText>
          <AppText variant="caption" muted>{t("tm1.permissionsHint")}</AppText>
          <SettingsButton label={t("tm1.manageMembers")} variant="secondary" onPress={()=>router.push({
            pathname:"/teams/[teamId]/manage",params:{teamId:team.id,returnTo:"team-players"},
          })}/>
          <SettingsButton label={t("tm1.notifications")} variant="secondary" onPress={()=>router.push("/settings")}/>
        </Card>
        </View>:null}

          </ScrollView></SafeAreaView></Modal>:null}
      </View>:null}

    </>:null}
  </Screen>;
}
const styles=StyleSheet.create({
  teamSelector:{paddingVertical:2,gap:4,alignItems:"center"},
  identityMeta:{alignItems:"center",gap:4,paddingHorizontal:4,flexWrap:"wrap"},
  navLabel:{fontSize:11,lineHeight:15,textAlign:"center"},
  wideTab:{flexBasis:"30%"},
  smallLabel:{fontSize:13,lineHeight:18},
  compactAction:{flex:1,minWidth:0,minHeight:44,paddingHorizontal:6,paddingVertical:4,borderRadius:6},
  smallButton:{minHeight:44,paddingHorizontal:6,paddingVertical:4,borderWidth:0,borderRadius:6},
  rosterManageLink:{minHeight:44,gap:6,alignItems:"center",paddingHorizontal:8,borderRadius:6,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border,backgroundColor:colors.primarySoft},
  playerRow:{minHeight:44,paddingVertical:4,borderTopWidth:StyleSheet.hairlineWidth,borderColor:colors.border},
  editorScreen:{flex:1,backgroundColor:colors.background},
  editorHeader:{paddingHorizontal:10,alignItems:"center",borderBottomWidth:1,borderColor:colors.border},
  teamHeaderAction:{minWidth:44,minHeight:44,alignItems:"center",justifyContent:"center"},
  shirtNumber:{color:colors.primary,backgroundColor:colors.primarySoft,borderRadius:radius.sm,padding:spacing.xs},
  settingsRoot:{gap:spacing.sm},
  settingsHeader:{minHeight:44,gap:6,paddingHorizontal:6,paddingVertical:3,alignItems:"center",borderBottomWidth:StyleSheet.hairlineWidth,borderColor:colors.border,backgroundColor:colors.surface},
  settingsIdentityLogo:{width:34,height:34,borderRadius:8},
  settingsList:{padding:0,gap:0,borderRadius:8,overflow:"hidden"},
  settingsSummary:{padding:10,gap:6,borderRadius:8},
  settingsHeaderActive:{borderColor:colors.primary,backgroundColor:colors.primarySoft},
  settingsIcon:{width:24,height:24,alignItems:"center",justifyContent:"center"},
  settingsContent:{gap:6,paddingBottom:4},
  settingsLogo:{width:48,height:48,borderRadius:radius.md,backgroundColor:colors.primarySoft},
  settingsDanger:{gap:spacing.sm,padding:spacing.md,borderWidth:1,
    borderColor:colors.danger,borderRadius:radius.md},
  playersWorkspace:{gap:8},
  playersTabs:{gap:3,alignItems:"stretch",padding:2,borderRadius:8,backgroundColor:colors.surfaceMuted},
  playersTab:{flex:1,minWidth:0,minHeight:44,borderRadius:6,backgroundColor:colors.surface,padding:2,justifyContent:"center",alignItems:"center"},
  playersTabActive:{backgroundColor:colors.primarySoft},
  playersCard:{gap:6,padding:10,borderRadius:8},
  playersEmpty:{alignItems:"center",gap:6,paddingVertical:12},
  playersSegment:{gap:spacing.sm},
  playersSegmentButton:{flex:1,minWidth:0,paddingHorizontal:spacing.xs},
  playersInviteForm:{gap:spacing.sm,padding:spacing.md,borderRadius:radius.md,
    borderWidth:1,borderColor:colors.border,backgroundColor:colors.surfaceMuted},
  playersGuestForm:{gap:spacing.sm},
  playersGuestNotice:{flexDirection:"row",alignItems:"center",gap:spacing.sm,
    padding:spacing.md,borderWidth:1,borderColor:colors.border,borderRadius:radius.md,
    backgroundColor:colors.primarySoft},
  playersConfirmation:{gap:spacing.sm,borderWidth:1,borderColor:colors.danger,
    borderRadius:radius.md,padding:spacing.md},
  problemCard:{gap:spacing.sm,borderColor:colors.danger},
  noticeCard:{gap:spacing.sm,borderColor:colors.warning},
  coverSettings:{gap:spacing.sm,paddingVertical:spacing.sm},
  coverPreview:{height:112,borderRadius:radius.md,overflow:"hidden",backgroundColor:colors.surfaceMuted},
  coverEmpty:{flex:1,alignItems:"center",justifyContent:"center",gap:spacing.sm},
  nav:{borderTopWidth:1,borderBottomWidth:1,borderColor:colors.border,gap:0,alignItems:"stretch"},
  navItem:{flex:1,minWidth:0,minHeight:48,alignItems:"center",justifyContent:"center",gap:2,paddingVertical:3,borderBottomWidth:2,borderBottomColor:"transparent"},
  navActive:{borderBottomColor:colors.primary},
  subNav:{borderBottomWidth:1,borderColor:colors.border,gap:0,alignItems:"stretch"},
  subItem:{flex:1,minWidth:0,minHeight:44,alignItems:"center",justifyContent:"center",gap:2,paddingVertical:3,borderBottomWidth:2,borderBottomColor:"transparent"},
  subActive:{borderBottomColor:colors.primary},
  option:{borderWidth:1,borderColor:colors.border,borderRadius:radius.md,
    padding:spacing.md,backgroundColor:colors.surface,minHeight:40,justifyContent:"center"},
  optionActive:{borderColor:colors.primary,backgroundColor:colors.primarySoft},
  teamItem:{flexDirection:"row",alignItems:"center",gap:spacing.sm,padding:spacing.sm,
    borderWidth:1,borderColor:colors.border,borderRadius:radius.pill,backgroundColor:colors.surface},
  teamSelected:{borderColor:colors.primary,backgroundColor:colors.primarySoft},
  teamIcon:{width:30,height:30,borderRadius:15},
  teamLogo:{width:64,height:64,borderRadius:radius.lg,backgroundColor:colors.primarySoft,
    alignItems:"center",justifyContent:"center"},
  avatar:{width:32,height:32,borderRadius:16,backgroundColor:colors.primarySoft,
    alignItems:"center",justifyContent:"center"},
  row:{flexDirection:"row",gap:6,alignItems:"center"},
  divider:{paddingTop:6,marginTop:2,borderTopWidth:1,borderColor:colors.border,gap:spacing.xs},
  actions:{flexDirection:"row",flexWrap:"wrap",gap:spacing.sm},
  action:{flexGrow:1,flexBasis:"40%"},
});

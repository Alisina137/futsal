import {dashboardLiveRead} from "../../lib/api-cache";
import {useConfirmationToast} from "../../providers/ConfirmationToastProvider";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, spacing, radius } from "@leaguekick/design-tokens";
import type { CompetitionDiscoveryItem, CompetitionParticipationDto, TeamDto } from "@leaguekick/contracts";
import { router } from "expo-router";
import {CompetitionRosterFields} from "./CompetitionRosterFields";
import {competitionRosterEligibility,managerRosterEditable,registrationAvailability,rosterDeadline,rosterSelectionChanged,sortManagerCompetitions,validCompetitionRoster} from "../../lib/team-manager-competitions";
import {navigationViewKey,readNavigationView,writeNavigationView} from "../../lib/navigation-view-state";
import {useAuth} from "../../providers/AuthProvider";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Image, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import type {ReactNode,ComponentProps} from "react";
import {
  ApiRequestError, competitionApi, teamOperationsApi, resolveMediaImageUrl,
  type TeamActivityInput,type TeamOpsActivity,type TeamOpsCompetition,type TeamOpsMatch,
  type TeamOperations,type TeamAvailability,
} from "../../lib/api";
import { formatCompetitionDateTime, formatLocalDateTimeParts, formatRefereeCalendarPeriod } from "../../lib/date-time";
import {advanceCalendarDate,findScheduleConflicts,
  overlapsCalendarPeriod,kabulDay,calendarWeekStart,matchFilterAllows,managerMonthGrid,groupByManagerDay,managerAttendanceCounts} from "../../lib/team-manager-schedule";
import { useLocale } from "../../providers/LocaleProvider";
import { AppText } from "../ui/AppText";
import { Button as BaseButton } from "../ui/Button";
import { Card } from "../ui/Card";
import {CompactActionEditor,CompactActionButton} from "../ui/CompactActionEditor";
import {replaceLineupStarter} from "../../lib/team-manager-lineup";
import {lineupCanEdit,lineupDirectoryState,tacticalLineupValid,tacticalStarterSwap} from "../../lib/team-manager-matches";
import {rosterMatches} from "../../lib/team-manager-roster";
import type {BookingActivityDraft} from "../../lib/team-manager-booking";
import {activityKabulDay,activityOnDay} from "../../lib/team-manager-overview-editors";
import { DateTimePickerField } from "../ui/DateTimePickerField";
import { DirectoryFilterSelect } from "../social/DirectoryFilterSelect";
import { DataLoadingState } from "../ui/DataLoadingState";
import {OptionSelect} from "../ui/OptionSelect";
import {useSmartBackGuard,useBackInterceptor} from "../../hooks/useSmartBackGuard";
import {programDraftForDay,validProgramDay,programActivityTimesValid,validProgramActivity,programCanModify,programActivities,programAvailabilitySelection,activityAttendanceRows,programDayIndicators,attendanceStatuses,type ProgramSection,type ProgramActivityFilter,type AttendanceStatus} from "../../lib/team-manager-program";
import {ProgramActivityIdentity,ProgramAttendanceSummary,ProgramAttendancePlayer,ProgramActivityActions} from "./ProgramActivityParts";
import {recordProgramBooking,programBookingFor} from "../../lib/team-manager-booking";
import {careerCalendarDate,careerCalendarDayLabel} from "../../lib/player-career-view";
import { TextField } from "../ui/TextField";

type Tab="competitions"|"matches"|"schedule";
const upcoming=(match:TeamOpsMatch)=>match.status==="SCHEDULED"&&!!match.startsAt&&Date.parse(match.startsAt)>Date.now();
const emptyActivity:TeamActivityInput={kind:"TRAINING",title:"",notes:null,location:null,startsAt:"",endsAt:""};
function Button(props:ComponentProps<typeof BaseButton>){
  return <BaseButton {...props} style={{minHeight:44,paddingHorizontal:6,paddingVertical:4,borderRadius:6,borderWidth:1,...props.style}} labelStyle={{fontSize:13,lineHeight:18,...props.labelStyle}}/>;
}
function Options({options,current,set,label}:{options:{id:string;label:string}[];current:string;set:(id:string)=>void;label?:string}){
  const {isRTL}=useLocale();
  if(label)return <OptionSelect compact label={label} value={current} onChange={set} options={options.map(x=>({value:x.id,label:x.label}))}/>;
  return <View style={{gap:4,alignItems:"stretch",flexWrap:"wrap",flexDirection:isRTL?"row-reverse":"row"}}>
    {options.map(item=><Pressable key={item.id} accessibilityRole="button"
      accessibilityState={{selected:current===item.id}} onPress={()=>set(item.id)}
      style={[styles.chip,current===item.id&&styles.chipActive]}>
      <AppText variant="caption" weight="semibold" style={current===item.id?{color:colors.primary}:undefined}>{item.label}</AppText>
    </Pressable>)}
  </View>;
}
function OperationEditor({title,busy,error,onClose,children}:{title:string;busy:boolean;error:string|null;onClose:()=>void;children:ReactNode}){
  const {t,isRTL}=useLocale();
  return <Modal visible animationType="slide" onRequestClose={onClose}>
    <SafeAreaView style={styles.editorScreen}>
      <View style={[styles.editorHeading,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText weight="semibold" style={{flex:1,fontSize:15}}>{title}</AppText><Pressable accessibilityRole="button" accessibilityLabel={t("common.cancel")} disabled={busy} onPress={onClose} style={styles.iconAction}><Ionicons name="close" size={20} color={colors.textMuted}/></Pressable></View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:10,gap:8}}>{error?<AppText accessibilityRole="alert" style={{color:colors.danger}}>{error}</AppText>:null}{children}</ScrollView>
    </SafeAreaView>
  </Modal>;
}
function CompetitionLink({id,label,tab,teamId}:{id:string;label:string;tab?:string;teamId?:string}){
  return <Button label={label} variant="secondary" style={{flex:1,minWidth:0,minHeight:44,borderRadius:7,paddingHorizontal:6,paddingVertical:4,borderWidth:1,backgroundColor:colors.surface,borderColor:colors.border}} labelStyle={{fontSize:13,lineHeight:18}}
    onPress={()=>teamId?router.push({pathname:"/competitions/[competitionId]/team-manager",params:{competitionId:id,teamId}}):router.push({pathname:"/competitions/[competitionId]",params:{competitionId:id,...(tab?{tab}:{})}})}/>;
}
function CompetitionCrest({logo}:{logo?:string|null|undefined}){const uri=resolveMediaImageUrl(logo);return <View style={styles.compCrest}>{uri?<Image source={{uri}} style={{width:32,height:32,borderRadius:6}}/>:<Ionicons name="trophy-outline" size={19} color={colors.primary}/>}</View>;}
function SmallStatus({status,tone="neutral",checked=false}:{status:string;tone?:"neutral"|"success"|"warning"|"danger";checked?:boolean}){
 const {isRTL}=useLocale();const color=tone==="success"?colors.success:tone==="warning"?colors.warning:tone==="danger"?colors.danger:colors.primary;
 return <View style={{flexDirection:isRTL?"row-reverse":"row",alignItems:"center",gap:4,minWidth:0}}>{checked?<Ionicons name="checkmark-circle-outline" size={14} color={color}/>:<View style={{width:6,height:6,borderRadius:3,backgroundColor:color}}/>}<AppText variant="caption" weight="medium" style={{color,fontSize:12,lineHeight:17}}>{status.replaceAll("_"," ")}</AppText></View>;
}

export function TeamCompetitionOps({tab,team,token,canWrite:parentCanWrite,visible=true,readEnabled=true,refreshVersion=0,onMutation,focusMatchId,onConsumedFocus,
  focusCompetitionSection,onConsumedCompetitionFocus,matchSection,onMatchSectionChange,focusNewActivity,onConsumedNewActivity,onOverviewActivityDone,activityPrefill,onOverviewLineupDone,embeddedLineup=false,onProgramSectionChange}:{
  tab:Tab;team:TeamDto;token:string;canWrite:boolean;visible?:boolean;readEnabled?:boolean;refreshVersion?:number;onMutation?:()=>void;onSelectTab:(tab:Tab)=>void;
  focusMatchId?:string|null;onConsumedFocus?:()=>void;
  focusCompetitionSection?:"MINE"|"INVITATIONS"|null;onConsumedCompetitionFocus?:()=>void;
  focusNewActivity?:boolean;onConsumedNewActivity?:()=>void;onOverviewActivityDone?:()=>void;activityPrefill?:BookingActivityDraft|null;onOverviewLineupDone?:()=>void;
  embeddedLineup?:boolean;onProgramSectionChange?:(section:ProgramSection)=>void;
  matchSection:"OFFICIAL"|"FRIENDLIES"|"LINEUPS";
  onMatchSectionChange:(section:"OFFICIAL"|"FRIENDLIES"|"LINEUPS")=>void;
}){
  const {t,language,isRTL}=useLocale();
  const {session}=useAuth();
  const viewKey=navigationViewKey(session?.user.id??"anonymous","/dashboard","competition:"+team.id);
  const savedView=()=>readNavigationView(viewKey,{section:"MINE" as "MINE"|"INVITATIONS"|"DISCOVER",filter:"ALL",search:"",province:"ALL"});
  const {fontScale}=useWindowDimensions();
  const [competitionMenu,setCompetitionMenu]=useState<string|null>(null);
  const [data,setData]=useState<TeamOperations|null>(null);
  const [available,setAvailable]=useState<CompetitionDiscoveryItem[]>([]);
  const [discoveryProvinces,setDiscoveryProvinces]=useState<string[]>([]);
  const [discoveryPage,setDiscoveryPage]=useState(1);
  const [discoveryHasMore,setDiscoveryHasMore]=useState(false);
  const [discoveryTotal,setDiscoveryTotal]=useState(0);
  const [discoveryLoading,setDiscoveryLoading]=useState(false);
  const [discoveryError,setDiscoveryError]=useState(false);
  const [confirmedDiscoveryKey,setConfirmedDiscoveryKey]=useState<string|null>(null);
  const [discoveryRetry,setDiscoveryRetry]=useState(0);
  const [appliedSearch,setAppliedSearch]=useState("");
  const [participations,setParticipations]=useState<CompetitionParticipationDto[]>([]);
  const [participationReady,setParticipationReady]=useState(false);
  const [withdrawId,setWithdrawId]=useState<string|null>(null);
  const [competitionSection,setCompetitionSection]=useState<"MINE"|"INVITATIONS"|"DISCOVER">(()=>savedView().section);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const [note,setNote]=[null,useConfirmationToast()] as const;
  const [reload,setReload]=useState(0);
  const [filter,setFilter]=useState(()=>savedView().filter);
  const [search,setSearch]=useState(()=>savedView().search);
  const searchRef=useRef("");
  const scope=token+":"+team.id;
  const scopeRef=useRef(scope);scopeRef.current=scope;
  const actionRef=useRef(false);
  const [loadedScope,setLoadedScope]=useState<string|null>(null);
  const [confirmedVersion,setConfirmedVersion]=useState<string|null>(null);
  const version=JSON.stringify([scope,refreshVersion,reload]);
  const canWrite=parentCanWrite&&visible&&readEnabled&&!loading&&loadedScope===scope&&confirmedVersion===version;
  const writeRef=useRef(canWrite);writeRef.current=canWrite;
  searchRef.current=search.trim();
  const [province,setProvince]=useState(()=>savedView().province);
  const discoveryKey=JSON.stringify([scope,appliedSearch,province]);
  const matchViewKey=navigationViewKey(session?.user.id??"anonymous","/dashboard","matches:"+team.id);
  type SavedMatchView={status:string;competition:string;lineupStatus:string;lineupCompetition:string};
  const matchView=()=>readNavigationView<SavedMatchView>(matchViewKey+":v2",{status:"UPCOMING",competition:"ALL",lineupStatus:"UPCOMING",lineupCompetition:"ALL"});
  const [matchFilter,setMatchFilter]=useState(()=>matchView().status);
  const [matchCompetitionFilter,setMatchCompetitionFilter]=useState(()=>matchView().competition);
  const [lineupFilter,setLineupFilter]=useState(()=>matchView().lineupStatus);
  const [lineupCompetitionFilter,setLineupCompetitionFilter]=useState(()=>matchView().lineupCompetition);
  type CalendarView="DAY"|"WEEK"|"MONTH";
  type ProgramReturn={section:"CALENDAR"|"ACTIVITIES";detailId:string|null};
  type SavedProgram={section:ProgramSection;day:string;view:CalendarView;activityFilter:ProgramActivityFilter;kind:string;focused:string|null;statusFilter:AttendanceStatus|"ALL";query:string;returnTo:ProgramReturn|null;detailId?:string|null};
  const programViewKey=navigationViewKey(session?.user.id??"anonymous","/dashboard","program:"+team.id);
  const savedProgram=()=>readNavigationView<SavedProgram>(programViewKey,{section:"CALENDAR",day:kabulDay(new Date().toISOString()),view:"WEEK",activityFilter:"UPCOMING",kind:"ALL",focused:null,statusFilter:"ALL",query:"",returnTo:null});
  const [programSection,setProgramSection]=useState<ProgramSection>(()=>savedProgram().section);
  const [deleteActivityId,setDeleteActivityId]=useState<string|null>(null);
  const [focusedActivity,setFocusedActivity]=useState<string|null>(()=>savedProgram().focused);
  const [activityFilter,setActivityFilter]=useState<ProgramActivityFilter>(()=>savedProgram().activityFilter);
  const [activityKind,setActivityKind]=useState(()=>savedProgram().kind);
  const [activityDetailId,setActivityDetailId]=useState<string|null>(()=>savedProgram().detailId??null);
  const [activityMenuId,setActivityMenuId]=useState<string|null>(null);
  const [attendanceFilter,setAttendanceFilter]=useState<AttendanceStatus|"ALL">(()=>savedProgram().statusFilter);
  const [attendanceSearch,setAttendanceSearch]=useState(()=>savedProgram().query);
  const [availabilityReturn,setAvailabilityReturn]=useState<ProgramReturn|null>(()=>savedProgram().returnTo);
  const detailAfterEditor=useRef<string|null>(null);
  const activityBaseline=useRef<TeamActivityInput>(emptyActivity);
  const bookingDraft=useRef<BookingActivityDraft|null>(null);
  const [clock,setClock]=useState(()=>Date.now());
  useEffect(()=>{if(!visible)return;setClock(Date.now());const timer=setInterval(()=>setClock(Date.now()),15000);return()=>clearInterval(timer);},[visible]);
  const [focusedCompetition,setFocusedCompetition]=useState<string|null>(null);
  const [rosterIds,setRosterIds]=useState<string[]>([]);
  const [focusedMatch,setFocusedMatch]=useState<string|null>(null);
  const [lineupPicker,setLineupPicker]=useState<number|"BENCH"|null>(null);
  const [lineupQuery,setLineupQuery]=useState("");
  const overviewLineup=useRef(false);
  const [starters,setStarters]=useState<string[]>([]);
  const [substitutes,setSubstitutes]=useState<string[]>([]);
  const [captainId,setCaptainId]=useState<string|null>(null);
  const [view,setView]=useState<CalendarView>(()=>savedProgram().view);
  const [cursor,setCursor]=useState(()=>{const day=savedProgram().day;return validProgramDay(day)?new Date(day+"T12:00:00Z"):new Date();});
  const [activity,setActivity]=useState<TeamActivityInput>(emptyActivity);
  const [editingActivity,setEditingActivity]=useState<string|null>(null);
  const [showActivity,setShowActivity]=useState(false);
  const [separateEndDate,setSeparateEndDate]=useState(false);
  const overviewActivity=useRef(false);
  const {width}=useWindowDimensions();
  const date=(value:string|null)=>value?formatCompetitionDateTime(value,language):t("tm2.unscheduled");
  const tr=(key:string)=>t(`tm2.${key}` as never);
  const reloadData=useCallback(()=>setReload(x=>x+1),[]);

  useEffect(()=>{
    if(!readEnabled)return;
    let active=true;setLoading(true);setError(null);
    void dashboardLiveRead(token,"manager-operations:"+team.id,()=>teamOperationsApi.list(token,team.id)).then(result=>{if(active){setData(result);setLoadedScope(scope);setConfirmedVersion(version);}})
      .catch(e=>{if(active){setError(e instanceof ApiRequestError?e.message:t("tm2.loadFailed"));setData(null);setLoadedScope(null);}})
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[token,team.id,reload,t,scope,readEnabled,refreshVersion,version]);

  // Search the server instead of downloading every competition/venue into the
  // manager dashboard. Results are paginated and scoped to open registration.
  useEffect(()=>{
    const timer=setTimeout(()=>{
      setAppliedSearch(search.trim());setDiscoveryPage(1);
      // Re-request even when the user edits then restores the same query.
      setDiscoveryRetry(v=>v+1);
    },350);
    return()=>clearTimeout(timer);
  },[search]);
  useEffect(()=>{
    if(!visible||!readEnabled||tab!=="competitions"||competitionSection!=="DISCOVER")return;
    let active=true;
    setDiscoveryLoading(true);setDiscoveryError(false);
    void competitionApi.discover({
      q:appliedSearch,province:province==="ALL"?"":province,city:"",
      fee:"any",sort:"starting",scope:"registration",phase:"all",
      page:discoveryPage,limit:12,
    }).then(result=>{
      if(!active||searchRef.current!==appliedSearch)return;
      setAvailable(previous=>discoveryPage===1?result.competitions:[
        ...previous.filter(item=>!result.competitions.some(next=>next.id===item.id)),
        ...result.competitions,
      ]);
      setDiscoveryProvinces(result.facets.provinces);
      setDiscoveryTotal(result.total);setDiscoveryHasMore(result.hasMore);setConfirmedDiscoveryKey(discoveryKey);
    }).catch(()=>{
      if(active&&searchRef.current===appliedSearch){setDiscoveryError(true);setAvailable([]);setConfirmedDiscoveryKey(null);setDiscoveryHasMore(false);}
    }).finally(()=>{if(active&&searchRef.current===appliedSearch)setDiscoveryLoading(false);});
    return()=>{active=false;};
  },[tab,competitionSection,appliedSearch,province,discoveryPage,reload,discoveryRetry,visible,readEnabled,refreshVersion,discoveryKey]);

  // Withdraw controls must only be shown when the server grants permission;
  // if participation data is unavailable, no speculative withdrawal is shown.
  useEffect(()=>{
    if(!visible||!readEnabled||tab!=="competitions")return;
    let active=true;
    setParticipationReady(false);
    void competitionApi.myParticipations(token).then(result=>{
      if(!active)return;
      setParticipations(result.participations.filter(item=>item.teamId===team.id));
      setParticipationReady(true);
    }).catch(()=>{if(active){setParticipations([]);setParticipationReady(false);}});
    return()=>{active=false;};
  },[tab,token,team.id,reload,visible,readEnabled,refreshVersion]);
  useEffect(()=>{
    const saved=savedView();setCompetitionSection(saved.section);setFilter(saved.filter);setSearch(saved.search);
    setAppliedSearch(saved.search.trim());setProvince(saved.province);setDiscoveryPage(1);
    setAvailable([]);setWithdrawId(null);setCompetitionMenu(null);setFocusedCompetition(null);setFocusedMatch(null);
    setRosterIds([]);setStarters([]);setSubstitutes([]);setCaptainId(null);
    setNote(null);setError(null);setBusy(false);actionRef.current=false;
  },[team.id,token]);
  useEffect(()=>{
    if(tab!=="competitions"||!focusCompetitionSection)return;
    setCompetitionSection(focusCompetitionSection);
    setFocusedCompetition(null);setWithdrawId(null);
    onConsumedCompetitionFocus?.();
  },[tab,focusCompetitionSection,onConsumedCompetitionFocus]);

  useEffect(()=>{if(tab==="competitions"&&loadedScope===scope&&!loading)writeNavigationView(viewKey,{section:competitionSection,filter,search,province});},[tab,loadedScope,scope,loading,viewKey,competitionSection,filter,search,province]);
  const confirmCompetition=(title:string,name:string,fn:()=>Promise<unknown>,destructive=false,detail="")=>Alert.alert(title,name+" · "+team.name+(detail?"\n"+detail:""),[{text:t("common.cancel"),style:"cancel"},{text:title,style:destructive?"destructive":"default",onPress:()=>void execute(fn)}]);
  async function execute(fn:()=>Promise<unknown>,after?:()=>void){
    if(busy||actionRef.current||!canWrite||!writeRef.current||loading||loadedScope!==scope)return;
    actionRef.current=true;
    setBusy(true);setError(null);setNote(null);
    try{await fn();if(scopeRef.current!==scope)return;after?.();setNote(t("tm2.saved"));if(onMutation)onMutation();else reloadData();}
    catch(e){if(scopeRef.current===scope){setError(e instanceof ApiRequestError?e.message:t("tm2.actionFailed"));}}
    finally{if(scopeRef.current===scope){actionRef.current=false;setBusy(false);}}
  }
  const scopedData=loadedScope===scope?data:null;
  const registrations=scopedData?.competitions??[];
  const matches=scopedData?.matches??[];
  const allActivity=scopedData?.activities??[];
  const requestedCompetition=registrations.find(x=>x.id===focusedCompetition);
  const requestedMatch=matches.find(x=>x.id===focusedMatch);
  const matchCompetition=registrations.find(x=>x.id===requestedMatch?.competitionId);
  const today=kabulDay(new Date(clock).toISOString());
  const discovery=(confirmedDiscoveryKey===discoveryKey&&search.trim()===appliedSearch?available:[]).filter(c=>c.published&&c.status==="REGISTRATION_OPEN"&&
    !registrations.some(r=>r.id===c.id));
  const registrationsShown=registrations.filter(c=>c.registrationStatus!=="INVITED").filter(c=>filter==="ALL"||
    filter==="INVITED"&&c.registrationStatus==="INVITED"||
    filter==="PENDING"&&["APPLIED","PENDING"].includes(c.registrationStatus)||
    filter==="UPCOMING"&&c.registrationStatus==="ACCEPTED"&&["REGISTRATION_OPEN","REGISTRATION_CLOSED","SCHEDULED"].includes(c.status)||
    filter==="IN_PROGRESS"&&c.status==="IN_PROGRESS"||
    filter==="COMPLETED"&&["COMPLETED","ARCHIVED"].includes(c.status));
  const invitations=registrations.filter(c=>c.registrationStatus==="INVITED");
  const openRosters=registrations.filter(c=>c.registrationStatus==="ACCEPTED"&&!c.rosterLocked&&c.rosterUserIds.length===0);
  const closingSoon=(value:string|null)=>{
    if(!value)return false;
    const remaining=Date.parse(value)-Date.now();
    return remaining>0&&remaining<=3*24*60*60*1000;
  };
  const registrationStatus=(status:string)=>t(`tm4.registrationStatus.${status}` as never);
  const competitionStatus=(status:string)=>t(`competition.status.${status}` as never);
  const canWithdraw=(id:string)=>participationReady&&participations.some(item=>item.competitionId===id&&item.canWithdraw);
  const visibleMatches=matches.filter(m=>(matchCompetitionFilter==="ALL"||m.competitionId===matchCompetitionFilter)&&(matchFilter==="ALL"||
    matchFilterAllows(m.status,matchFilter,m.startsAt,today)));
  const sortedMatches=[...visibleMatches].sort((a,b)=>(a.startsAt??"9999").localeCompare(b.startsAt??"9999"));
  function openRoster(c:TeamOpsCompetition){setFocusedCompetition(c.id);setRosterIds(c.rosterUserIds);}
  function openLineup(m:TeamOpsMatch){setLineupPicker(null);setLineupQuery("");setFocusedMatch(m.id);setStarters(m.lineup?.starters??[]);
    setSubstitutes(m.lineup?.substitutes??[]);setCaptainId(m.lineup?.captainUserId??null);}
  // The Overview action center opens the intended fixture's lineup directly,
  // rather than landing on an unrelated date or competition.
  useEffect(()=>{
    if(tab!=="matches"||!focusMatchId||!scopedData||loading)return;
    const match=scopedData.matches.find(value=>value.id===focusMatchId);
    if(!match||focusedMatch===match.id)return;
    overviewLineup.current=true;openLineup(match);
    onConsumedFocus?.();
  },[tab,focusMatchId,scopedData,loading,onConsumedFocus,focusedMatch]);
  function setLineupMember(id:string,role:"START"|"SUB"|"NONE"){
    const isStart=starters.includes(id),isSub=substitutes.includes(id);
    if(!lineupEditable||busy||!eligibleIds.has(id))return;
    if(role==="SUB"&&!isSub&&substitutes.length>=25)return;
    if(role==="START"&&!isStart&&starters.length>=5){setError(t("tm2.fiveLimit"));return;}
    setStarters(old=>role==="START"?isStart?old:[...old,id]:old.filter(x=>x!==id));
    setSubstitutes(old=>role==="SUB"?isSub?old:[...old,id]:old.filter(x=>x!==id));
    if(role==="NONE"&&captainId===id)setCaptainId(null);
  }
  const lineupEligible=team.members.filter(x=>scopedData?.activeMemberIds?.includes(x.userId)&&matchCompetition?.rosterUserIds.includes(x.userId));
  const lineupSelected=[...starters,...substitutes];
  const memberIds=competitionRosterEligibility(team.members,scopedData?.activeMemberIds);
  const eligibleIds=new Set(lineupEligible.map(x=>x.userId));
  const invalidRoster=rosterIds.filter(id=>!memberIds.has(id));
  const rosterEditable=!!requestedCompetition&&Array.isArray(scopedData?.activeMemberIds)&&managerRosterEditable(requestedCompetition,canWrite,clock);
  const invalidLineup=lineupSelected.filter(id=>!eligibleIds.has(id));
  const lineupValid=tacticalLineupValid(starters,substitutes,captainId,eligibleIds);
  const dateKey=kabulDay(cursor.toISOString());
  const monthWeeks=view==="MONTH"?managerMonthGrid(cursor.toISOString(),language):[];
  function moveCursor(delta:number){
    setCursor(value=>advanceCalendarDate(value.toISOString(),view,delta,language));
  }
  function showOnCalendar(iso:string,end:string|null){
    return overlapsCalendarPeriod(iso,end,cursor.toISOString(),"DAY",language);
  }
  const schedule=allActivity.filter(a=>showOnCalendar(a.startsAt,a.endsAt));
  const scheduledMatches=matches.filter(m=>!!m.startsAt&&m.status!=="CANCELLED"&&showOnCalendar(m.startsAt,m.endsAt));
  const activityItems=programActivities(allActivity,activityFilter,activityKind,clock);
  const selectedDayDraft=programDraftForDay(dateKey,clock);
  const saveConflicts=findScheduleConflicts({...activity,excludeActivityId:editingActivity},
    allActivity,matches);
  const validActivityTimes=programActivityTimesValid(activity,clock);
  useSmartBackGuard(visible&&Boolean(showActivity||requestedMatch&&JSON.stringify([starters,substitutes,captainId])!==JSON.stringify([requestedMatch.lineup?.starters??[],requestedMatch.lineup?.substitutes??[],requestedMatch.lineup?.captainUserId??null])||requestedCompetition&&rosterSelectionChanged(requestedCompetition.rosterUserIds,rosterIds)),visible&&busy);
  const lineupEditable=!!requestedMatch&&upcoming(requestedMatch)&&lineupCanEdit(requestedMatch,matchCompetition,canWrite,scopedData?.activeMemberIds,clock);
  const lineupDirty=!!requestedMatch&&JSON.stringify([starters,substitutes,captainId])!==JSON.stringify([requestedMatch.lineup?.starters??[],requestedMatch.lineup?.substitutes??[],requestedMatch.lineup?.captainUserId??null]);
  const lineupMatches=matches.filter(m=>(lineupCompetitionFilter==="ALL"||m.competitionId===lineupCompetitionFilter)&&(lineupFilter==="ALL"?!!m.lineup||upcoming(m):lineupFilter==="UPCOMING"?upcoming(m):lineupDirectoryState(m,clock)===lineupFilter&&(lineupFilter!=="LOCKED"||!!m.lineup))).sort((a,b)=>(a.startsAt??"9999").localeCompare(b.startsAt??"9999"));
  const lineupReady=lineupValid&&starters.length===5&&
    new Set([...starters,...substitutes]).size===starters.length+substitutes.length&&
    (captainId===null||[...starters,...substitutes].includes(captainId));

  const edited=allActivity.find(a=>a.id===editingActivity);
  const attendanceReset=!!edited&&(Date.parse(edited.startsAt)!==Date.parse(activity.startsAt)||Date.parse(edited.endsAt)!==Date.parse(activity.endsAt)||(edited.location??"")!==(activity.location??""));
  const activeMembers=team.members.filter(m=>scopedData?.activeMemberIds?.includes(m.userId));
  const attendanceVerified=Array.isArray(scopedData?.activeMemberIds)&&new Set(activeMembers.map(m=>m.userId)).size===new Set(scopedData.activeMemberIds).size;
  const attendanceCounts=(item:TeamOpsActivity)=>attendanceVerified?managerAttendanceCounts(activeMembers.map(m=>m.userId),item.rsvps):null;
  const availabilityItem=programAvailabilitySelection(allActivity,focusedActivity,clock);
  const attendanceRows=availabilityItem?activityAttendanceRows(team.members,scopedData?.activeMemberIds,availabilityItem.rsvps):null;
  const shownAttendance=attendanceRows?.filter(m=>(attendanceFilter==="ALL"||m.availability===attendanceFilter)&&rosterMatches(m,attendanceSearch))??[];
  const selectedActivityDetail=allActivity.find(a=>a.id===activityDetailId);
  const selectedBooking=selectedActivityDetail&&session?.user.id?programBookingFor(session.user.id,team.id,selectedActivityDetail):null;
  const openAvailability=(item:TeamOpsActivity,fromDetail=false)=>{
    setAvailabilityReturn({section:programSection==="CALENDAR"?"CALENDAR":"ACTIVITIES",detailId:fromDetail?item.id:null});
    setActivityDetailId(null);setActivityMenuId(null);setDeleteActivityId(null);
    setFocusedActivity(item.id);setAttendanceFilter("ALL");setAttendanceSearch("");setProgramSection("AVAILABILITY");
  };
  const returnFromAvailability=()=>{
    if(!availabilityReturn)return;
    setProgramSection(availabilityReturn.section);setActivityDetailId(availabilityReturn.detailId);setAvailabilityReturn(null);setAttendanceFilter("ALL");setAttendanceSearch("");
  };
  useBackInterceptor(80,()=>{if(!visible||tab!=="schedule"||programSection!=="AVAILABILITY"||!availabilityReturn||showActivity||activityDetailId)return false;if(!busy&&!actionRef.current)returnFromAvailability();return true;});
  function startActivity(item?:TeamOpsActivity,day?:string){
    if(!canWrite||busy||actionRef.current||item&&!programCanModify(item,canWrite))return;
    const prefill=day?programDraftForDay(day):null;if(day&&!prefill)return;
    const initial:TeamActivityInput=item?{kind:item.kind,title:item.title,notes:item.notes,location:item.location,startsAt:item.startsAt,endsAt:item.endsAt}:{...emptyActivity,...(prefill??{})};
    setError(null);setSeparateEndDate(!!initial.startsAt&&!!initial.endsAt&&activityKabulDay(initial.startsAt)!==activityKabulDay(initial.endsAt));
    detailAfterEditor.current=activityDetailId;setActivityDetailId(null);setActivityMenuId(null);setDeleteActivityId(null);
    bookingDraft.current=null;setEditingActivity(item?.id??null);activityBaseline.current=initial;
    setActivity(initial);setShowActivity(true);
  }
  const submitActivity=()=>{
    if(!validProgramActivity(activity)||saveConflicts.length>0||editingActivity&&(!edited||!programCanModify(edited,canWrite)))return;
    const draft=bookingDraft.current;
    void execute(async()=>{
      if(editingActivity)await teamOperationsApi.updateActivity(token,team.id,editingActivity,activity);
      else {const result=await teamOperationsApi.createActivity(token,team.id,activity);if(draft&&scopeRef.current===scope&&session?.user.id)recordProgramBooking(session.user.id,team.id,result.id,draft,activity);}
    },finishActivity);
  };
  useEffect(()=>{
    const saved=savedProgram();setProgramSection(saved.section);setDeleteActivityId(null);setFocusedActivity(saved.focused);setActivityFilter(saved.activityFilter);setActivityKind(saved.kind);setView(saved.view);setCursor(validProgramDay(saved.day)?new Date(saved.day+"T12:00:00Z"):new Date());setAttendanceFilter(saved.statusFilter);setAttendanceSearch(saved.query);setAvailabilityReturn(saved.returnTo);
    setActivityDetailId(saved.detailId??null);setActivityMenuId(null);detailAfterEditor.current=null;activityBaseline.current=emptyActivity;bookingDraft.current=null;
    overviewActivity.current=false;setSeparateEndDate(false);setShowActivity(false);setEditingActivity(null);setActivity(emptyActivity);
    const savedMatch=matchView();setMatchFilter(savedMatch.status);setMatchCompetitionFilter(savedMatch.competition);setLineupFilter(savedMatch.lineupStatus);setLineupCompetitionFilter(savedMatch.lineupCompetition);
  },[team.id,token]);
  useEffect(()=>{if(tab==="schedule"&&!embeddedLineup&&loadedScope===scope&&!loading)writeNavigationView(programViewKey,{section:programSection,day:dateKey,view,activityFilter,kind:activityKind,focused:focusedActivity,statusFilter:attendanceFilter,query:attendanceSearch,returnTo:availabilityReturn,detailId:activityDetailId});},[tab,embeddedLineup,loadedScope,scope,loading,programViewKey,programSection,dateKey,view,activityFilter,activityKind,focusedActivity,attendanceFilter,attendanceSearch,availabilityReturn,activityDetailId]);
  useEffect(()=>{if(tab==="schedule")onProgramSectionChange?.(programSection);},[tab,programSection,onProgramSectionChange]);
  useEffect(()=>{if(tab==="schedule"&&loadedScope===scope&&!loading){if(focusedActivity&&!allActivity.some(a=>a.id===focusedActivity))setFocusedActivity(null);if(activityDetailId&&!allActivity.some(a=>a.id===activityDetailId))setActivityDetailId(null);}},[tab,loadedScope,scope,loading,focusedActivity,activityDetailId,allActivity]);
  useEffect(()=>{if(tab==="matches"&&!embeddedLineup&&loadedScope===scope)writeNavigationView(matchViewKey+":v2",{status:matchFilter,competition:matchCompetitionFilter,lineupStatus:lineupFilter,lineupCompetition:lineupCompetitionFilter});},[tab,embeddedLineup,loadedScope,scope,matchViewKey,matchFilter,matchCompetitionFilter,lineupFilter,lineupCompetitionFilter]);
  useEffect(()=>{if(loadedScope!==scope)return;if(matchCompetitionFilter!=="ALL"&&!registrations.some(c=>c.id===matchCompetitionFilter))setMatchCompetitionFilter("ALL");if(lineupCompetitionFilter!=="ALL"&&!registrations.some(c=>c.id===lineupCompetitionFilter))setLineupCompetitionFilter("ALL");},[loadedScope,scope,registrations,matchCompetitionFilter,lineupCompetitionFilter]);
  useEffect(()=>{
    if(tab!=="schedule"||!focusNewActivity||!canWrite||loading||loadedScope!==scope)return;
    const fromProgram=activityPrefill?.origin==="PROGRAM"&&activityPrefill.teamId===team.id;overviewActivity.current=!fromProgram;
    if(!fromProgram){setProgramSection("ACTIVITIES");setAvailabilityReturn(null);}
    startActivity();onConsumedNewActivity?.();
    if(activityPrefill&&activityPrefill.teamId===team.id&&activityPrefill.actorId===session?.user.id){const initial:TeamActivityInput={...emptyActivity,title:t("tm94.bookedTraining"),location:activityPrefill.location,startsAt:activityPrefill.startsAt,endsAt:activityPrefill.endsAt};bookingDraft.current=activityPrefill;activityBaseline.current=initial;setActivity(initial);setSeparateEndDate(activityKabulDay(activityPrefill.startsAt)!==activityKabulDay(activityPrefill.endsAt));if(fromProgram&&programSection==="CALENDAR")setCursor(new Date(activityPrefill.startsAt));}
  },[tab,focusNewActivity,canWrite,loading,loadedScope,scope,onConsumedNewActivity,activityPrefill,team.id,t,session?.user.id]);
  const finishLineup=()=>{setFocusedMatch(null);setLineupPicker(null);setLineupQuery("");const back=overviewLineup.current;overviewLineup.current=false;if(back||embeddedLineup)onOverviewLineupDone?.();};
  const finishActivity=()=>{const returnToOverview=overviewActivity.current,returnDetail=detailAfterEditor.current;overviewActivity.current=false;detailAfterEditor.current=null;bookingDraft.current=null;activityBaseline.current=emptyActivity;setShowActivity(false);setEditingActivity(null);setActivity(emptyActivity);setSeparateEndDate(false);if(returnDetail)setActivityDetailId(returnDetail);if(returnToOverview)onOverviewActivityDone?.();};
  const closeEditor=(kind:"ROSTER"|"LINEUP"|"ACTIVITY")=>{
    if(busy||actionRef.current)return;
    if(kind==="LINEUP"&&lineupPicker!==null){setLineupPicker(null);setLineupQuery("");return;}
    const dismiss=()=>{setError(null);if(kind==="ROSTER")setFocusedCompetition(null);else if(kind==="LINEUP")finishLineup();else finishActivity();};
    const dirty=kind==="ROSTER"?rosterSelectionChanged(requestedCompetition?.rosterUserIds??[],rosterIds):kind==="LINEUP"?JSON.stringify([starters,substitutes,captainId])!==JSON.stringify([requestedMatch?.lineup?.starters??[],requestedMatch?.lineup?.substitutes??[],requestedMatch?.lineup?.captainUserId??null]):JSON.stringify(activity)!==JSON.stringify(activityBaseline.current);
    if(!dirty){dismiss();return;}Alert.alert(t("phase88.discardTitle"),t("phase88.discardBody"),[{text:t("phase88.keepEditing"),style:"cancel"},{text:t("phase88.discard"),style:"destructive",onPress:dismiss}]);
  };
  const setActivityValue=<K extends keyof TeamActivityInput,>(key:K,value:TeamActivityInput[K])=>
    setActivity(old=>({...old,[key]:value}));

  const changeActivityStart=(value:string)=>{if(!Number.isFinite(Date.parse(value)))return;let end=separateEndDate?activity.endsAt:activity.endsAt?activityOnDay(activity.endsAt,value):"";if(!end||Date.parse(end)<=Date.parse(value))end=new Date(Date.parse(value)+60*60_000).toISOString();setActivity(old=>({...old,startsAt:value,endsAt:end}));setSeparateEndDate(activityKabulDay(value)!==activityKabulDay(end));};
  const changeEndDateMode=()=>{if(busy)return;if(separateEndDate){setActivity(old=>({...old,endsAt:activityOnDay(old.endsAt,old.startsAt)}));}setSeparateEndDate(v=>!v);};
  const teamLogo=resolveMediaImageUrl(team.logoUrl);
  const calendarEvents=[...scheduledMatches.map(m=>({type:"MATCH" as const,at:m.startsAt!,m})),...schedule.map(a=>({type:"ACTIVITY" as const,at:a.startsAt,a}))].sort((a,b)=>a.at.localeCompare(b.at));
  const hasEvent=(day:string)=>programDayIndicators(day,allActivity,matches);
  const chooseProgramSection=(section:ProgramSection)=>{setProgramSection(section);setDeleteActivityId(null);setActivityMenuId(null);setAvailabilityReturn(null);setActivityDetailId(null);if(section==="AVAILABILITY"&&availabilityItem)setFocusedActivity(availabilityItem.id);};
  const openProgramBooking=()=>router.push({pathname:"/booking/team",params:{teamId:team.id,programOrigin:"PROGRAM",...(programSection==="CALENDAR"&&selectedDayDraft?{programDate:dateKey}:{})}});
  const openMatchDetails=(m:TeamOpsMatch)=>router.push({pathname:"/competitions/[competitionId]/matches/[matchId]",params:{competitionId:m.competitionId,matchId:m.id,managerTeamId:team.id}});
  const activityActions=(item:TeamOpsActivity)=><ProgramActivityActions canEdit={programCanModify(item,canWrite,clock)} onDetails={()=>{setActivityDetailId(item.id);setActivityMenuId(null);setDeleteActivityId(null);}} onAvailability={()=>openAvailability(item)} onMenu={()=>{setActivityMenuId(previous=>previous===item.id?null:item.id);setDeleteActivityId(null);}}/>;
  const activityMenu=(item:TeamOpsActivity)=>activityMenuId===item.id&&programCanModify(item,canWrite,clock)?<View style={[styles.programActions,{flexDirection:isRTL?"row-reverse":"row"}]}><Button label={tr("edit")} variant="secondary" onPress={()=>startActivity(item)}/><Button label={tr("delete")} variant="ghost" onPress={()=>{setDeleteActivityId(item.id);setActivityMenuId(null);}}/></View>:null;
  const deleteConfirmation=(item:TeamOpsActivity)=>deleteActivityId===item.id?<View testID="tm5-delete-confirm" style={styles.compDanger}><AppText style={{color:colors.danger}}>{t("tm5.confirmDelete")}</AppText><AppText variant="caption" muted>{item.title}</AppText><View style={[styles.programActions,{flexDirection:isRTL?"row-reverse":"row"}]}><Button label={tr("delete")} variant="danger" disabled={!programCanModify(item,canWrite,clock)||busy} loading={busy} onPress={()=>{if(programCanModify(item,canWrite))void execute(()=>teamOperationsApi.deleteActivity(token,team.id,item.id),()=>{setDeleteActivityId(null);setActivityDetailId(null);if(focusedActivity===item.id)setFocusedActivity(null);});}}/><Button label={t("common.cancel")} variant="secondary" disabled={busy} onPress={()=>setDeleteActivityId(null)}/></View></View>:null;
  const eventDots=(day:string)=>{const kinds=hasEvent(day);return <View style={styles.calendarDots}><View style={[styles.eventDot,{backgroundColor:kinds.activity?colors.primary:"transparent"}]}/><View style={[styles.eventDot,{backgroundColor:kinds.match?colors.success:"transparent"}]}/></View>;};
  const lineupEditor=tab==="matches"&&matchSection!=="FRIENDLIES"&&requestedMatch?<CompactActionEditor title={tr("lineup")} busy={busy} error={error} onClose={()=>closeEditor("LINEUP")} footer={lineupEditable?<CompactActionButton label={t(lineupReady?"tm95c.saveLineup":"tm95c.saveDraft")} loading={busy} disabled={busy||!lineupValid||!lineupDirty||lineupPicker!==null} onPress={()=>{if(lineupCanEdit(requestedMatch,matchCompetition,canWrite,scopedData?.activeMemberIds)&&tacticalLineupValid(starters,substitutes,captainId,eligibleIds))void execute(()=>teamOperationsApi.lineup(token,team.id,requestedMatch.id,{starters,substitutes,captainUserId:captainId}),finishLineup);}}/>:undefined}><Card testID="tm5-lineup-editor" style={styles.compCard}>

          <View style={[styles.flexRow,{flexDirection:isRTL?"row-reverse":"row",flexWrap:"nowrap"}]}><AppText weight="semibold" style={{flex:1,fontSize:14}}>{requestedMatch.opponentName??tr("unknownOpponent")}</AppText><AppText variant="caption" muted>{starters.length}/5</AppText></View><AppText variant="caption" muted>{date(requestedMatch.startsAt)}</AppText>
          <AppText variant="caption" muted>{requestedMatch.competitionName}</AppText>
          <View style={[styles.lineupBanner,{borderColor:lineupReady?colors.success:colors.warning}]}>
            <Ionicons name={lineupReady?"checkmark-circle-outline":"alert-circle-outline"}
              color={lineupReady?colors.success:colors.warning} size={16}/>
            <AppText variant="caption" weight="semibold">
              {lineupReady?t("tm5.lineupReady"):t("tm5.lineupDraft")}
            </AppText>
          </View>
          <View style={[styles.flexRow,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText weight="semibold" style={{fontSize:13,flex:1}}>{t("tm95c.startingFive")}</AppText><AppText variant="caption" muted>{t("tm95c.tacticalLayout")}</AppText></View>
          <View testID="tm91-lineup-preview" style={styles.pitch}>
            <View style={styles.pitchLine}/><View style={styles.pitchCircle}/>
            {[0,1,2,3,4].map((index)=>{
              const member=team.members.find(p=>p.userId===starters[index]);
              const locations=[{left:"36%",top:"74%"},{left:"36%",top:"48%"},{left:"5%",top:"25%"},{left:"67%",top:"25%"},{left:"36%",top:"3%"}] as const;
              const slots=["GOALKEEPER","FIXO","ALA","ALA","PIVO"] as const;
              return <Pressable key={index} accessibilityRole="button" accessibilityLabel={member?.publicDisplayName??t("tm94.selectPlayer")} disabled={!lineupEditable||busy||index>starters.length} onPress={()=>{setLineupPicker(index);setLineupQuery("");}} style={[styles.pitchSlot,locations[index],{minHeight:44,justifyContent:"center"}]}>
                <View style={[styles.pitchNumber,lineupPicker===index&&{borderWidth:2,borderColor:"#F9D86D"}]}><AppText weight="bold" style={{color:colors.primary,fontSize:12}}>{member?.shirtNumber??(member?"—":"+")}</AppText>{member&&member.userId===captainId?<View style={styles.captainDot}><AppText forceLtr style={{fontSize:9,color:"#143525",fontWeight:"700"}}>C</AppText></View>:null}</View>
                <AppText variant="caption" numberOfLines={1} style={styles.pitchName}>{member?.publicDisplayName??t(`teams.position.${slots[index]}` as never)}</AppText>
              </Pressable>;
            })}
          </View>
          <View style={[styles.flexRow,{flexDirection:isRTL?"row-reverse":"row",justifyContent:"space-between"}]}><AppText variant="caption" muted>{t(lineupEditable?"tm95c.tapSlot":"tmOverview.readOnly")}</AppText><AppText variant="caption" muted>{starters.length}/5</AppText></View>
          {invalidLineup.length>0?<View style={styles.item}><AppText style={{color:colors.warning}}>{t("tm40.ineligible")}</AppText>
            <Button label={t("tm40.removeIneligible")} variant="secondary" disabled={!lineupEditable||busy||requestedMatch.lineupLocked===true}
              onPress={()=>{setStarters(old=>old.filter(id=>eligibleIds.has(id)));setSubstitutes(old=>old.filter(id=>eligibleIds.has(id)));if(captainId&&!eligibleIds.has(captainId))setCaptainId(null);}}/></View>:null}
          {!lineupEditable?<AppText variant="caption" muted>{requestedMatch.lineupLocked?t("tm40.lineupLocked"):t("tmOverview.readOnly")}</AppText>:null}
          {!matchCompetition?.rosterUserIds.length?<AppText style={{color:colors.danger}}>{tr("rosterFirst")}</AppText>:null}
          {lineupPicker!==null&&lineupEditable&&!busy?<View testID="tm94-lineup-picker" style={{gap:5,padding:8,borderWidth:1,borderColor:colors.border,borderRadius:8}}>
            <View style={[styles.flexRow,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText weight="semibold" style={{flex:1,fontSize:13}}>{lineupPicker==="BENCH"?tr("substitutes"):t("tm94.selectPlayer")}</AppText><Pressable accessibilityRole="button" accessibilityLabel={t("common.cancel")} onPress={()=>{setLineupPicker(null);setLineupQuery("");}} style={styles.iconAction}><Ionicons name="close" size={18} color={colors.textMuted}/></Pressable></View>
            <TextField compact hideLabel label={t("tmPlayers.search")} placeholder={t("tmPlayers.search")} value={lineupQuery} onChangeText={setLineupQuery}/>
            {lineupEligible.filter(p=>rosterMatches(p,lineupQuery)).map(p=>{
              const bench=lineupPicker==="BENCH",checked=bench?substitutes.includes(p.userId):starters[lineupPicker as number]===p.userId;
              const swap=!bench&&typeof lineupPicker==="number"?tacticalStarterSwap(starters,lineupPicker,p.userId,eligibleIds):null;
              const disabled=bench?starters.includes(p.userId)||!checked&&substitutes.length>=25:starters.some((s,i)=>s===p.userId&&i!==lineupPicker)&&!swap;
              return <Pressable key={p.userId} accessibilityRole={bench?"checkbox":"radio"} accessibilityState={{checked,disabled}} disabled={disabled} onPress={()=>{if(bench){setLineupMember(p.userId,checked?"NONE":"SUB");return;}if(swap){setStarters(swap);setLineupPicker(null);setLineupQuery("");return;}const next=replaceLineupStarter(starters,substitutes,captainId,lineupPicker as number,p.userId,eligibleIds);if(next){setStarters(next.starters);setSubstitutes(next.substitutes);setCaptainId(next.captain);setLineupPicker(null);setLineupQuery("");setError(null);}}} style={[styles.rowCell,{flexDirection:isRTL?"row-reverse":"row",minHeight:44,borderTopWidth:StyleSheet.hairlineWidth,borderColor:colors.border,opacity:disabled?0.45:1}]}>
                <Ionicons name={checked?"checkmark-circle":"ellipse-outline"} size={18} color={checked?colors.primary:colors.textMuted}/><View style={{flex:1,minWidth:0,gap:1}}><AppText style={{fontSize:13}}>{p.publicDisplayName}</AppText><AppText variant="caption" muted>{t(`teams.position.${p.position}` as never)}{swap?" · "+t("tm95c.swap"):substitutes.includes(p.userId)?" · "+tr("lineup.SUB"):""}</AppText></View><AppText variant="caption" muted>{p.shirtNumber??"—"}</AppText>
              </Pressable>;
            })}
            {typeof lineupPicker==="number"&&starters[lineupPicker]?<CompactActionButton variant="ghost" label={t("tm94.removeStarter")} onPress={()=>{const next=replaceLineupStarter(starters,substitutes,captainId,lineupPicker,null,eligibleIds);if(next){setStarters(next.starters);setSubstitutes(next.substitutes);setCaptainId(next.captain);}setLineupPicker(null);}}/>:null}
            <CompactActionButton label={t("tm95c.done")} variant="secondary" onPress={()=>{setLineupPicker(null);setLineupQuery("");}}/>
          </View>:null}
          <View style={[styles.flexRow,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText weight="medium" style={{flex:1,fontSize:13}}>{tr("substitutes")} ({substitutes.length})</AppText>{lineupEditable?<CompactActionButton variant="ghost" disabled={busy} label={t("tm94.selectPlayer")} onPress={()=>{setLineupPicker("BENCH");setLineupQuery("");}}/>:null}</View>
          {substitutes.map(id=>{const p=team.members.find(m=>m.userId===id);return <View key={id} style={[styles.benchRow,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText variant="caption" forceLtr muted>{p?.shirtNumber??"—"}</AppText><AppText style={{flex:1,fontSize:13}}>{p?.publicDisplayName??t("tm95b.ineligiblePlayer")}{id===captainId?" (C)":""}</AppText>{lineupEditable?<Pressable accessibilityRole="button" accessibilityLabel={t("tm95c.removeSubstitute")} disabled={busy} style={styles.iconAction} onPress={()=>{setSubstitutes(old=>old.filter(v=>v!==id));if(captainId===id)setCaptainId(null);}}><Ionicons name="close-outline" size={17} color={colors.textMuted}/></Pressable>:null}</View>;})}
          <AppText variant="caption" muted>{tr("selected")}: {starters.length}/5 · {tr("substitutes")}: {substitutes.length}</AppText>
          {lineupEditable?<OptionSelect compact disabled={busy} label={tr("captain")} value={captainId??"NONE"} onChange={id=>setCaptainId(id==="NONE"?null:id)} options={[{value:"NONE",label:tr("lineup.NONE")},...team.members.filter(x=>lineupSelected.includes(x.userId)&&eligibleIds.has(x.userId)).map(x=>({value:x.userId,label:x.publicDisplayName}))]}/>:<AppText variant="caption" muted>{tr("captain")}: {team.members.find(p=>p.userId===captainId)?.publicDisplayName??"—"}</AppText>}
          {!lineupSelected.length&&matchCompetition?.registrationStatus==="ACCEPTED"?<Button disabled={busy||lineupDirty} label={tr("goToRoster")} variant="secondary" onPress={()=>{const competitionId=requestedMatch.competitionId;finishLineup();router.push({pathname:"/competitions/[competitionId]/team-manager",params:{competitionId,teamId:team.id,roster:"1"}});}}/>:null}
        </Card></CompactActionEditor>:null;
  if(!visible)return null;
  if(embeddedLineup)return <>{lineupEditor??<CompactActionEditor title={tr("lineup")} busy={busy} error={error} onClose={()=>{if(!busy&&!actionRef.current)finishLineup();}}>{loading||!!focusMatchId&&matches.some(m=>m.id===focusMatchId)?<DataLoadingState variant="list" minHeight={180}/>:<><AppText muted>{tr("noMatches")}</AppText>{error?<CompactActionButton variant="secondary" label={t("common.retry")} onPress={reloadData}/>:null}</>}</CompactActionEditor>}</>;
  return <View style={{gap:8}}>
    {error?<Card><AppText style={{color:colors.danger}}>{error}</AppText>
      <Button label={t("common.retry")} variant="secondary" onPress={reloadData}/></Card>:null}
    {note?<Card style={{backgroundColor:colors.primarySoft}}><AppText style={{color:colors.primary}}>{note}</AppText></Card>:null}
    {tab==="matches"?<View testID="tm5-matches-subtabs" accessibilityRole="tablist" style={[styles.compTabs,{flexDirection:isRTL?"row-reverse":"row",flexWrap:fontScale>1.25?"wrap":"nowrap"}]}>
      {([
        {id:"OFFICIAL",icon:"football-outline",name:t("tm5.officialMatches")},
        {id:"FRIENDLIES",icon:"people-outline",name:t("tm5.friendlies")},
        {id:"LINEUPS",icon:"list-outline",name:t("tm5.lineups")},
      ] as const).map(item=><Pressable key={item.id} testID={`tm5-match-${item.id}`}
        accessibilityRole="tab" accessibilityState={{selected:matchSection===item.id}}
        onPress={()=>{onMatchSectionChange(item.id);setFocusedMatch(null);}}
        style={[styles.compTab,fontScale>1.25&&{flexBasis:"30%"},matchSection===item.id&&styles.compTabSelected]}>
        
        <AppText variant="caption" weight="semibold"
          style={[styles.tabLabel,matchSection===item.id&&{color:colors.primary}]}>{item.name}</AppText>
      </Pressable>)}
    </View>:null}
    {tab==="schedule"?<View testID="tm5-program-subtabs" accessibilityRole="tablist" style={[styles.compTabs,{flexDirection:isRTL?"row-reverse":"row",flexWrap:fontScale>1.25?"wrap":"nowrap"}]}>
      {([
        {id:"CALENDAR",icon:"calendar-outline",name:t("tm5.calendar")},
        {id:"ACTIVITIES",icon:"create-outline",name:t("tm5.activities")},
        {id:"AVAILABILITY",icon:"checkbox-outline",name:t("tm5.availability")},
      ] as const).map(item=><Pressable key={item.id} testID={`tm5-program-${item.id}`}
        accessibilityRole="tab" accessibilityState={{selected:programSection===item.id}}
        onPress={()=>chooseProgramSection(item.id)}
        style={[styles.compTab,fontScale>1.25&&{flexBasis:"30%"},programSection===item.id&&styles.compTabSelected]}>
        
        <AppText variant="caption" weight="semibold"
          style={[styles.tabLabel,programSection===item.id&&{color:colors.primary}]}>{item.name}</AppText>
      </Pressable>)}
    </View>:null}
    {loading&&!scopedData?<DataLoadingState variant="list" minHeight={350}/>:scopedData?<>
      {tab==="competitions"?<>
        <View testID="tm4-competition-tabs" style={styles.compSection}>
          <View accessibilityRole="tablist" style={[styles.compTabs,{flexDirection:isRTL?"row-reverse":"row",flexWrap:fontScale>1.25?"wrap":"nowrap"}]}>
            {([
              {id:"MINE",icon:"shield-checkmark-outline",title:t("tm4.myCompetitions"),
                count:registrations.filter(c=>c.registrationStatus!=="INVITED").length},
              {id:"INVITATIONS",icon:"mail-unread-outline",title:t("tm4.invitations"),
                count:invitations.length},
              {id:"DISCOVER",icon:"search-outline",title:t("tm4.discover"),count:null},
            ] as const).map(item=><Pressable key={item.id}
              testID={`tm4-tab-${item.id}`} accessibilityRole="tab"
              accessibilityState={{selected:competitionSection===item.id}}
              onPress={()=>{setCompetitionSection(item.id);setFocusedCompetition(null);setWithdrawId(null);}}
              style={[styles.compTab,fontScale>1.25&&{flexBasis:"30%"},competitionSection===item.id&&styles.compTabSelected]}>
              
              <AppText weight="semibold" variant="caption"
                style={[styles.tabLabel,competitionSection===item.id&&{color:colors.primary}]}>{item.title}{item.count!==null?" ("+item.count+")":""}</AppText>
            </Pressable>)}
          </View>

          {competitionSection==="MINE"?<View testID="tm4-my-competitions" style={styles.compSection}>
            {openRosters.length?<AppText variant="caption" style={{color:colors.warning}}>{t("tm4.incompleteRosters")}: {openRosters.length}</AppText>:null}
            <View style={[styles.directoryFilter,{flexDirection:isRTL?"row-reverse":"row",flexWrap:fontScale>1.25?"wrap":"nowrap"}]}><AppText variant="caption" weight="medium" style={{flex:1,minWidth:90}}>{t("phase96.competitionCount",{count:registrationsShown.length})}</AppText><OptionSelect compact hideLabel label={t("phase96.statusFilter")} value={filter} onChange={setFilter} containerStyle={{flex:1,minWidth:130}} options={["ALL","PENDING","UPCOMING","IN_PROGRESS","COMPLETED"].map(value=>({value,label:value==="ALL"?t("phase96.allStatuses"):tr("filter."+value)}))}/></View>
            {!registrationsShown.length?<View style={styles.compEmpty}>
              <Ionicons name="trophy-outline" size={28} color={colors.textMuted}/>
              <AppText muted>{tr("noRegistrations")}</AppText>
              <Button label={t("tm4.discover")} variant="secondary" onPress={()=>setCompetitionSection("DISCOVER")}/>
            </View>:null}
            {sortManagerCompetitions(registrationsShown).map(c=>{
              const deadline=rosterDeadline(c);
              const incomplete=c.registrationStatus==="ACCEPTED"&&c.rosterUserIds.length===0;
              return <View key={c.id} style={styles.compItem}>
                <View style={[styles.flexRow,{flexDirection:isRTL?"row-reverse":"row",flexWrap:"nowrap"}]}><CompetitionCrest logo={c.logoUrl}/><View style={{flex:1,minWidth:0}}><AppText weight="semibold" style={styles.smallLabel}>{c.name}</AppText><AppText variant="caption" muted>{t(`competition.format.${c.format}` as never)} · {c.venueName}</AppText></View>{canWithdraw(c.id)?<Pressable accessibilityRole="button" accessibilityLabel={t("tm4.withdraw")} accessibilityState={{expanded:competitionMenu===c.id}} onPress={()=>setCompetitionMenu(competitionMenu===c.id?null:c.id)} style={styles.iconAction}><Ionicons name="ellipsis-vertical" size={16} color={colors.textMuted}/></Pressable>:null}</View>
                <View style={[styles.flexRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
                  <SmallStatus status={competitionStatus(c.status)} tone={c.status==="CANCELLED"?"danger":c.status==="COMPLETED"||c.status==="ARCHIVED"?"success":"neutral"}/><View style={{flex:1}}/><SmallStatus status={registrationStatus(c.registrationStatus)} tone={c.registrationStatus==="ACCEPTED"?"success":c.registrationStatus==="REJECTED"||c.registrationStatus==="WITHDRAWN"?"danger":"warning"} checked={c.registrationStatus==="ACCEPTED"}/>
                </View>
                <View style={[styles.compFacts,{flexDirection:isRTL?"row-reverse":"row",flexWrap:fontScale>1.25?"wrap":"nowrap"}]}><View style={styles.directoryFact}><AppText variant="caption" muted>{t("phase96.startDate")}</AppText><AppText weight="medium" style={{fontSize:12,lineHeight:17}}>{date(c.startsAt)}</AppText></View><View style={styles.directoryFact}><AppText variant="caption" muted>{t("phase96.roster")}</AppText><AppText weight="semibold" style={styles.smallLabel}>{c.rosterUserIds.length}</AppText></View><View style={styles.directoryFact}><AppText variant="caption" muted>{t("tm4.feeStatus")}</AppText><AppText weight="medium" style={{fontSize:13,color:["PAID","WAIVED"].includes(c.feeStatus)?colors.success:colors.warning}}>{t(`tm4.fee.${c.feeStatus}` as never)}</AppText></View></View>
                {!c.rosterLocked&&deadline?<AppText variant="caption" muted>{tr("deadline")}: {date(deadline)}</AppText>:null}
                {incomplete&&!c.rosterLocked?<AppText variant="caption" style={{color:colors.warning}}>
                  {t("tm4.rosterRequired")}
                </AppText>:null}
                {incomplete&&!c.rosterLocked&&closingSoon(deadline)?<AppText variant="caption" style={{color:colors.danger}}>
                  {t("tm4.deadlineSoon")}
                </AppText>:null}
                {c.rosterLocked?<View style={[styles.flexRow,{flexDirection:isRTL?"row-reverse":"row",gap:4}]}><Ionicons name="lock-closed-outline" size={13} color={colors.textMuted}/><AppText variant="caption" muted>{t("phase96.rosterLocked")}</AppText></View>:null}
                <View style={[styles.controls,{flexDirection:isRTL?"row-reverse":"row"}]}>
                  <CompetitionLink id={c.id} teamId={team.id} label={tr("details")}/>
                  {c.registrationStatus==="ACCEPTED"?<Button
                    style={{flex:1,minWidth:0,minHeight:44,paddingHorizontal:6,paddingVertical:4,borderRadius:7,borderWidth:1}} labelStyle={{fontSize:13,lineHeight:18}} label={c.rosterLocked?t("tm4.viewRoster"):incomplete?t("tm4.completeRoster"):tr("competitionRoster")}
                    variant={c.rosterLocked?"secondary":"primary"} onPress={()=>openRoster(c)}/>:null}
                  {canWithdraw(c.id)&&competitionMenu===c.id?<Button variant="ghost" style={styles.smallButton} labelStyle={styles.smallLabel} label={t("tm4.withdraw")}
                    disabled={!canWrite||busy} onPress={()=>{setWithdrawId(c.id);setCompetitionMenu(null);}}/>:null}
                </View>
                {withdrawId===c.id?<View testID="tm4-withdraw-confirm" style={styles.compDanger}>
                  <AppText weight="semibold">{t("tm4.withdrawConfirm")}</AppText>
                  <View style={[styles.controls,{flexDirection:isRTL?"row-reverse":"row"}]}>
                    <Button label={t("tm4.withdraw")} variant="danger" disabled={!canWrite||busy}
                      loading={busy} onPress={()=>void execute(
                        ()=>competitionApi.withdraw(token,c.id,team.id),()=>setWithdrawId(null))}/>
                    <Button label={t("common.cancel")} variant="secondary"
                      onPress={()=>setWithdrawId(null)}/>
                  </View>
                </View>:null}
              </View>;
            })}
          </View>:null}

          {competitionSection==="INVITATIONS"?<View testID="tm4-invitations" style={styles.compSection}>
            <AppText variant="caption" muted>{t("tm4.invitationsHint")}</AppText>
            {!invitations.length?<View style={styles.compEmpty}>
              <Ionicons name="mail-outline" size={29} color={colors.textMuted}/>
              <AppText muted>{t("tm4.noInvitations")}</AppText>
            </View>:null}
            {invitations.map(c=><View key={c.id} style={styles.compItem}>
              <View style={[styles.flexRow,{flexDirection:isRTL?"row-reverse":"row",flexWrap:"nowrap"}]}><CompetitionCrest logo={c.logoUrl}/><View style={{flex:1,minWidth:0}}><AppText weight="semibold" style={styles.smallLabel}>{c.name}</AppText><AppText variant="caption" muted>{t(`competition.format.${c.format}` as never)} · {c.venueName}</AppText></View></View><AppText variant="caption" muted>{date(c.startsAt)}</AppText>
              <SmallStatus status={registrationStatus(c.registrationStatus)} tone="warning"/>
              <AppText variant="caption" muted>{tr("deadline")}: {date(rosterDeadline(c))}</AppText>
              <View style={[styles.controls,{flexDirection:isRTL?"row-reverse":"row"}]}>
                <CompetitionLink id={c.id} teamId={team.id} label={tr("details")}/>
                <Button label={tr("accept")} disabled={!canWrite||busy||!participationReady||!participations.some(p=>p.competitionId===c.id&&p.canRespond)} loading={busy}
                  onPress={()=>confirmCompetition(tr("accept"),c.name,()=>competitionApi.respondInvitation(token,c.id,team.id,{status:"ACCEPTED"}))}/>
                <Button label={tr("decline")} variant="secondary" disabled={!canWrite||busy||!participationReady||!participations.some(p=>p.competitionId===c.id&&p.canRespond)}
                  onPress={()=>confirmCompetition(tr("decline"),c.name,()=>competitionApi.respondInvitation(token,c.id,team.id,{status:"REJECTED"}),true)}/>
              </View>
            </View>)}
          </View>:null}

          {requestedCompetition&&competitionSection==="MINE"?<CompactActionEditor title={tr("competitionRoster")} busy={busy} error={error} onClose={()=>closeEditor("ROSTER")} footer={rosterEditable?<CompactActionButton label={t("tm95b.saveRoster")} disabled={!canWrite||busy||invalidRoster.length>0||!validCompetitionRoster(rosterIds,memberIds)||!rosterSelectionChanged(requestedCompetition.rosterUserIds,rosterIds)} loading={busy} onPress={()=>{if(rosterEditable&&managerRosterEditable(requestedCompetition,canWrite)&&validCompetitionRoster(rosterIds,memberIds))void execute(()=>teamOperationsApi.roster(token,team.id,requestedCompetition.id,rosterIds),()=>setFocusedCompetition(null));}}/>:null}>
            <CompetitionRosterFields key={requestedCompetition.id} competition={requestedCompetition} team={team} ids={rosterIds} eligible={memberIds} editable={rosterEditable} busy={busy} onChange={setRosterIds}/>
          </CompactActionEditor>:null}

          {competitionSection==="DISCOVER"?<View testID="tm4-discover" style={styles.compSection}>
            <TextField compact hideLabel testID="tm4-search" label={tr("search")} placeholder={tr("search")} value={search}
              onChangeText={value=>{
                searchRef.current=value.trim();
                setSearch(value);setDiscoveryPage(1);setAvailable([]);
                setDiscoveryTotal(0);setDiscoveryHasMore(false);
              }} maxLength={120}/>
            <DirectoryFilterSelect compact testID="tm4-province-select"
              label={tr("province")} allLabel={tr("filter.ALL")}
              value={province==="ALL"?"":province}
              options={discoveryProvinces.map(value=>({value,label:value}))}
              onSelect={value=>{
                setProvince(value||"ALL");setDiscoveryPage(1);setAvailable([]);
                setDiscoveryTotal(0);setDiscoveryHasMore(false);
              }}/>
            {discoveryError?<View style={styles.compDanger}>
              <AppText style={{color:colors.danger}}>{tr("discoveryFailed")}</AppText>
              <Button label={t("common.retry")} variant="secondary" onPress={()=>setDiscoveryRetry(x=>x+1)}/>
            </View>:null}
            <AppText variant="caption" muted>{t("tm4.results",{count:discoveryTotal})}</AppText>
            {(discoveryLoading&&confirmedDiscoveryKey!==discoveryKey||search.trim()!==appliedSearch)&&discoveryPage===1?
              <DataLoadingState variant="list" minHeight={180}/>:null}
            {confirmedDiscoveryKey===discoveryKey&&search.trim()===appliedSearch&&!discoveryError&&!discovery.length?<View style={styles.compEmpty}>
              <Ionicons name="search-outline" size={27} color={colors.textMuted}/>
              <AppText muted>{tr("noAvailable")}</AppText>
            </View>:null}
            {discovery.map(c=>{
              const cutoff=rosterDeadline(c);
              const expired=!!cutoff&&Date.parse(cutoff)<=Date.now();
              const full=c.acceptedTeams>=c.maxTeams;
              return <View key={c.id} style={styles.compItem}>
                <View style={[styles.flexRow,{flexDirection:isRTL?"row-reverse":"row",flexWrap:"nowrap"}]}><CompetitionCrest logo={c.logoUrl}/><View style={{flex:1,minWidth:0}}><AppText weight="semibold" style={styles.smallLabel}>{c.name}</AppText><AppText variant="caption" muted>{c.venueName} · {c.province}</AppText></View></View>
                <AppText variant="caption" muted>{t(`competition.format.${c.format}` as never)} · {date(c.startsAt)}</AppText>
                <View style={[styles.compFacts,{flexDirection:isRTL?"row-reverse":"row",flexWrap:"wrap"}]}><View style={styles.directoryFact}><AppText variant="caption" muted>{tr("deadline")}</AppText><AppText variant="caption" weight="medium">{date(cutoff)}</AppText></View><View style={styles.directoryFact}><AppText variant="caption" muted>{t("tm4.fee")}</AppText><AppText weight="medium" style={{fontSize:13}}>{c.registrationFeeAfn} AFN</AppText></View></View>
                <AppText variant="caption" muted>{t("tm4.capacity",{accepted:c.acceptedTeams,max:c.maxTeams})}</AppText><View style={[styles.capacityTrack,{flexDirection:isRTL?"row-reverse":"row"}]}><View style={{height:5,borderRadius:4,backgroundColor:colors.primary,width:`${Math.min(100,c.maxTeams>0?c.acceptedTeams/c.maxTeams*100:0)}%`}}/></View>
                <View style={[styles.controls,{flexDirection:isRTL?"row-reverse":"row"}]}>
                  <CompetitionLink id={c.id} teamId={team.id} label={tr("details")}/>
                  <Button style={{flex:1,minWidth:0,minHeight:44,paddingHorizontal:6,paddingVertical:4,borderRadius:7}} labelStyle={{fontSize:13,lineHeight:18}} label={full?t("tm4.full"):expired?t("tm4.closed"):tr("register")}
                    disabled={!canWrite||busy||expired||full||!registrationAvailability(c,clock)} loading={busy}
                    onPress={()=>confirmCompetition(tr("register"),c.name,()=>competitionApi.register(token,c.id,team.id),false,t("tm4.fee")+": "+c.registrationFeeAfn+" AFN")}/>
                </View>
              </View>;
            })}
            {discoveryHasMore?<Button testID="tm4-show-more" label={t("tm4.showMore")}
              variant="secondary" loading={discoveryLoading} disabled={discoveryLoading}
              onPress={()=>setDiscoveryPage(v=>v+1)}/>:null}
            <Button label={tr("exploreAll")} variant="ghost" onPress={()=>router.push("/competitions")}/>
          </View>:null}
        </View>
      </>:null}

      {tab==="matches"&&matchSection!=="FRIENDLIES"?<>
        {lineupEditor}
        {matchSection==="LINEUPS"?<Card testID="tm5-lineup-list" style={styles.compCard}>
          <AppText weight="semibold" style={{fontSize:15,lineHeight:20}}>{t("tm5.lineupManagement")}</AppText>
          <View style={[styles.flexRow,{flexDirection:isRTL?"row-reverse":"row",gap:4}]}>{(["UPCOMING","READY","DRAFT","MISSING","LOCKED","ALL"] as const).map(value=><Pressable key={value} accessibilityRole="button" accessibilityState={{selected:lineupFilter===value}} onPress={()=>setLineupFilter(value)} style={[styles.lineupFilter,lineupFilter===value&&styles.chipActive]}><AppText variant="caption" style={{color:lineupFilter===value?colors.primary:colors.textMuted}}>{t(`tm95c.lineupFilter.${value}` as never)}</AppText></Pressable>)}</View>
          <Options label={t("tm95c.competitionFilter")} current={lineupCompetitionFilter} set={setLineupCompetitionFilter} options={[{id:"ALL",label:tr("filter.ALL")},...registrations.map(c=>({id:c.id,label:c.name}))]}/>
          {!lineupMatches.length?<AppText muted>{tr("noMatches")}</AppText>:null}
          {lineupMatches.map(m=>{
            const state=lineupDirectoryState(m,clock),complete=m.lineupReady===true;
            return <View key={m.id} style={styles.compItem}>
              <View style={[styles.flexRow,{flexDirection:isRTL?"row-reverse":"row",flexWrap:"nowrap"}]}><CompetitionCrest logo={m.opponentLogoUrl}/><View style={{flex:1,minWidth:0,gap:1}}><AppText weight="semibold" style={styles.smallLabel}>{m.opponentName??tr("unknownOpponent")}</AppText><AppText variant="caption" muted>{m.competitionName} · {date(m.startsAt)}</AppText></View></View>
              <View style={[styles.flexRow,{flexDirection:isRTL?"row-reverse":"row"}]}><Ionicons name={state==="LOCKED"?"lock-closed-outline":complete?"checkmark-circle":"alert-circle-outline"} size={16} color={complete?colors.success:colors.textMuted}/><AppText variant="caption" style={{flex:1,color:state==="READY"?colors.success:state==="LOCKED"?colors.textMuted:colors.warning}}>{t(`tm95c.lineupFilter.${state}` as never)}</AppText><AppText forceLtr variant="caption" muted>{m.lineup?.starters.length??0}/5 · {m.lineup?.substitutes.length??0}</AppText></View>
              <View style={[styles.capacityTrack,{flexDirection:isRTL?"row-reverse":"row"}]}><View style={{height:5,backgroundColor:complete?colors.success:colors.primary,width:`${Math.min(100,(m.lineup?.starters.length??0)*20)}%`}}/></View>
              <View style={[styles.controls,{flexDirection:isRTL?"row-reverse":"row"}]}><Button label={tr("details")} variant="ghost" onPress={()=>router.push({pathname:"/competitions/[competitionId]/matches/[matchId]",params:{competitionId:m.competitionId,matchId:m.id,managerTeamId:team.id}})}/><Button label={t(state==="LOCKED"?"tm95c.viewLineup":state==="MISSING"?"tm95c.createLineup":"tm95c.editLineup")} variant={state==="LOCKED"?"secondary":"primary"} style={{flex:1}} onPress={()=>openLineup(m)}/></View>
            </View>;
          })}
        </Card>:null}
        {matchSection==="OFFICIAL"?<Card testID="tm5-official-matches" style={styles.compCard}><AppText weight="semibold" style={{fontSize:15,lineHeight:20}}>{tr("officialMatches")}</AppText>
          <Options label={tr("officialMatches")} current={matchFilter} set={setMatchFilter}
            options={["ALL","UPCOMING","LIVE","FINISHED","POSTPONED","CANCELLED"].map(id=>({
              id,label:t(`tm5.matchStatus.${id}` as never),
            }))}/>
          <Options label={t("tm95c.competitionFilter")} current={matchCompetitionFilter} set={setMatchCompetitionFilter} options={[{id:"ALL",label:tr("filter.ALL")},...registrations.map(c=>({id:c.id,label:c.name}))]}/>
          {!sortedMatches.length?<AppText muted>{tr("noMatches")}</AppText>:null}
          {groupByManagerDay(sortedMatches,m=>m.startsAt).map(group=><View key={group.day} style={{gap:6}}>
            <AppText variant="caption" muted>{group.day==="UNSCHEDULED"?tr("unscheduled"):careerCalendarDate(group.day,language)}</AppText>
            {group.rows.map(match=>{
              const home=match.homeTeamId===team.id;
              const own=home?match.homeScore:match.awayScore,other=home?match.awayScore:match.homeScore;
              const score=own===null||other===null?null:own+" : "+other;
              const finished=["COMPLETED","CORRECTED"].includes(match.status)&&own!==null&&other!==null;
              const result=finished?(own!>other!?"WIN":own!<other!?"LOSS":"DRAW"):null;
              return <View key={match.id} style={styles.compItem}>
                <AppText variant="caption" muted style={{textAlign:"center"}}>{match.competitionName} · {tr("round")} {match.round}</AppText>
                <View style={[styles.fixtureRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
                  <View style={styles.fixtureTeam}>{teamLogo?<Image source={{uri:teamLogo}} style={styles.fixtureLogo}/>:<Ionicons name="shield-outline" size={24} color={colors.primary}/>}<AppText weight="medium" style={styles.fixtureName}>{team.name}</AppText></View>
                  <View style={{flex:1,minWidth:0,alignItems:"center"}}><AppText weight="bold" style={{fontSize:16,color:colors.primary,textAlign:"center"}}>{score??(match.startsAt?formatLocalDateTimeParts(match.startsAt,language).time:"VS")}</AppText>{result?<AppText variant="caption" style={{color:result==="WIN"?colors.success:result==="LOSS"?colors.danger:colors.warning}}>{t(`tm93.result.${result}` as never)}</AppText>:<AppText variant="caption" muted>{t(`competition.matchStatus.${match.status}` as never)}</AppText>}</View>
                  <View style={styles.fixtureTeam}>{match.opponentLogoUrl?<Image source={{uri:resolveMediaImageUrl(match.opponentLogoUrl)??match.opponentLogoUrl}} style={styles.fixtureLogo}/>:<Ionicons name="shield-outline" size={19} color={colors.textMuted}/>}<AppText weight="medium" style={styles.fixtureName}>{match.opponentName??tr("unknownOpponent")}</AppText></View>
                </View>
                {match.venueName?<AppText variant="caption" muted>{match.venueName}</AppText>:null}
                {upcoming(match)?<AppText variant="caption" style={{color:match.lineupReady?colors.success:colors.warning}}>{match.lineupReady?t("tm5.lineupReady"):t("tm5.lineupDraft")}</AppText>:null}
                <View style={[styles.controls,{flexDirection:isRTL?"row-reverse":"row"}]}>
                  <Button label={tr("details")} variant="ghost" style={styles.smallButton} labelStyle={styles.smallLabel} onPress={()=>router.push({pathname:"/competitions/[competitionId]/matches/[matchId]",params:{competitionId:match.competitionId,matchId:match.id,managerTeamId:team.id}})}/>
                  {upcoming(match)||match.lineup?<Button label={t(upcoming(match)?"tm95c.editLineup":"tm95c.viewLineup")} variant="secondary" style={{flex:1,minWidth:0}} labelStyle={styles.smallLabel} onPress={()=>openLineup(match)}/>:null}
                </View>
              </View>;
            })}
          </View>)}
        </Card>:null}
      </>:null}

      {tab==="schedule"?<>
                  {showActivity?<CompactActionEditor title={editingActivity?t("tm5.editActivity"):tr("newActivity")} busy={busy} error={error} onClose={()=>closeEditor("ACTIVITY")} footer={<CompactActionButton label={t("common.save")} disabled={!canWrite||busy||!validActivityTimes||!validProgramActivity(activity,clock)||saveConflicts.length>0||!!editingActivity&&(!edited||!programCanModify(edited,canWrite,clock))} loading={busy} onPress={submitActivity}/>}> <View testID="tm94-activity-editor" style={{gap:8}}>
            {bookingDraft.current?<View style={styles.programNotice}><AppText variant="caption" muted>{t("tm95d.bookingPrefill")}</AppText></View>:null}
            <Options label={t("tm95d.activityType")} current={activity.kind} set={v=>setActivityValue("kind",v as TeamActivityInput["kind"])}
              options={["TRAINING","MEETING","FRIENDLY","OTHER"].map(id=>({id,label:tr("kind."+id)}))}/>
            <TextField compact label={tr("activityTitle")} maxLength={120} editable={!busy} value={activity.title} onChangeText={v=>setActivityValue("title",v)}/>
            <DateTimePickerField compact mode="date" allowClear={false} disabled={busy} label={t("tm94.activityDate")} value={activity.startsAt} onChange={changeActivityStart} minimumDate={new Date()}/>
            <View style={{gap:6,flexDirection:width>=340&&fontScale<=1.15?(isRTL?"row-reverse":"row"):"column"}}>
              <View style={{flex:1,minWidth:0}}><DateTimePickerField compact mode="time" allowClear={false} disabled={busy||!activity.startsAt} label={t("tm95d.startTime")} value={activity.startsAt} onChange={changeActivityStart} minimumDate={new Date()}/></View>
              <View style={{flex:1,minWidth:0}}><DateTimePickerField compact mode="time" allowClear={false} disabled={busy||!activity.startsAt||separateEndDate&&!activity.endsAt} anchorDate={activity.startsAt} label={t("tm95d.endTime")} value={activity.endsAt} onChange={v=>setActivityValue("endsAt",v)} minimumDate={new Date(activity.startsAt||Date.now())}/></View>
            </View>
            <Pressable accessibilityRole="checkbox" accessibilityState={{checked:separateEndDate,disabled:busy}} disabled={busy||!activity.startsAt} onPress={changeEndDateMode} style={{minHeight:44,flexDirection:isRTL?"row-reverse":"row",alignItems:"center",gap:6}}><Ionicons name={separateEndDate?"checkbox":"square-outline"} size={18} color={colors.primary}/><AppText style={{fontSize:13,flex:1}}>{t("tm94.separateEndDate")}</AppText></Pressable>
            {separateEndDate?<DateTimePickerField compact mode="date" allowClear={false} disabled={busy} label={t("tm94.endDate")} value={activity.endsAt} anchorDate={activity.startsAt} onChange={v=>setActivityValue("endsAt",v)} minimumDate={new Date(activity.startsAt||Date.now())}/>:null}
            <TextField compact label={tr("activityLocation")} maxLength={200} value={activity.location??""} editable={!busy} onChangeText={v=>setActivityValue("location",v||null)}/>
            <TextField compact label={tr("activityNotes")} maxLength={1000} value={activity.notes??""} editable={!busy} multiline onChangeText={v=>setActivityValue("notes",v||null)}/>
            {!validActivityTimes&&activity.startsAt&&activity.endsAt?<AppText variant="caption" style={{color:colors.danger}}>{t("tm95d.invalidTimes")}</AppText>:null}
            {validActivityTimes&&saveConflicts.length?<View testID="tm5-activity-conflict" style={styles.compDanger}>
              <Ionicons name="alert-circle-outline" color={colors.danger} size={22}/>
              <AppText style={{color:colors.danger}}>{t("tm5.conflictWarning")}</AppText>
              {saveConflicts.map((item,i)=><AppText key={i} variant="caption">
                {item.kind==="MATCH"?t("tm5.conflictMatch"):t("tm5.conflictActivity")}: {item.title}
              </AppText>)}
            </View>:null}
            {attendanceReset?<AppText variant="caption" muted>{t("tm41.responsesReset")}</AppText>:null}
          </View></CompactActionEditor>:null}

        {selectedActivityDetail&&!showActivity?<CompactActionEditor title={t("tm95d.activityDetails")} busy={busy} error={error} onClose={()=>{if(!busy&&!actionRef.current){setActivityDetailId(null);setDeleteActivityId(null);setError(null);}}} footer={<CompactActionButton label={t("tm5.availability")} disabled={busy} onPress={()=>openAvailability(selectedActivityDetail,true)}/>}><Card testID="tm95d-activity-detail" style={styles.compCard}>
          <ProgramActivityIdentity item={selectedActivityDetail} now={clock}/>
          {selectedActivityDetail.notes?<View style={styles.programNotice}><AppText weight="medium" style={{fontSize:13}}>{tr("activityNotes")}</AppText><AppText style={{fontSize:13,lineHeight:19}}>{selectedActivityDetail.notes}</AppText></View>:null}
          <ProgramAttendanceSummary counts={attendanceCounts(selectedActivityDetail)} compact/>
          {selectedBooking?<View style={styles.programNotice}><AppText variant="caption" muted>{t("tm95d.bookingSessionLink")}</AppText><CompactActionButton variant="secondary" label={t("tm95d.viewBooking")} onPress={()=>{writeNavigationView(programViewKey,{section:programSection,day:dateKey,view,activityFilter,kind:activityKind,focused:focusedActivity,statusFilter:attendanceFilter,query:attendanceSearch,returnTo:availabilityReturn,detailId:selectedActivityDetail.id});router.push({pathname:"/booking/program-receipt",params:{bookingId:selectedBooking}});}}/></View>:null}
          {programCanModify(selectedActivityDetail,canWrite,clock)?<View style={[styles.programActions,{flexDirection:isRTL?"row-reverse":"row"}]}><CompactActionButton variant="secondary" label={tr("edit")} onPress={()=>startActivity(selectedActivityDetail)}/><CompactActionButton variant="ghost" label={tr("delete")} onPress={()=>setDeleteActivityId(selectedActivityDetail.id)}/></View>:null}
          {deleteConfirmation(selectedActivityDetail)}
        </Card></CompactActionEditor>:null}
        {programSection==="CALENDAR"?<Card testID="tm5-program-calendar" style={styles.compCard}>
          <Options current={view} set={v=>setView(v as CalendarView)} options={["DAY","WEEK","MONTH"].map(id=>({id,label:tr("calendar."+id)}))}/>
          <View style={[styles.flexRow,{justifyContent:"space-between",flexDirection:isRTL?"row-reverse":"row",flexWrap:"nowrap"}]}>
            <Pressable accessibilityRole="button" accessibilityLabel={t("tm5.previous")} onPress={()=>moveCursor(-1)} style={styles.iconAction}><Ionicons name={isRTL?"chevron-forward":"chevron-back"} size={17} color={colors.primary}/></Pressable>
            <AppText weight="medium" style={{flex:1,textAlign:"center",fontSize:13}}>{formatRefereeCalendarPeriod(cursor,view==="DAY"?"day":view==="WEEK"?"week":"month",language)}</AppText>
            <Pressable accessibilityRole="button" accessibilityLabel={t("tm5.next")} onPress={()=>moveCursor(1)} style={styles.iconAction}><Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={17} color={colors.primary}/></Pressable>
          </View>
          {view==="WEEK"?<View testID="tm91-week-strip" style={[styles.weekStrip,{flexDirection:isRTL?"row-reverse":"row"}]}>
            {Array.from({length:7},(_,index)=>{
              const first=calendarWeekStart(cursor.toISOString(),language),day=new Date(first+"T12:00:00Z");day.setUTCDate(day.getUTCDate()+index);
              const key=kabulDay(day.toISOString()),label=careerCalendarDayLabel(key,language);
              return <Pressable key={key} accessibilityRole="button" accessibilityLabel={careerCalendarDate(key,language)} accessibilityState={{selected:key===dateKey}} onPress={()=>setCursor(day)} style={[styles.weekDay,key===today&&styles.weekToday,key===dateKey&&styles.weekActive]}>
                <AppText variant="caption" numberOfLines={1} style={{fontSize:11}}>{label.weekday}</AppText><AppText weight="semibold" style={{fontSize:14}}>{label.number}</AppText>{eventDots(key)}
              </Pressable>;
            })}
          </View>:null}
          {view==="MONTH"?<View testID="tm93-month-grid" style={{gap:2}}>{monthWeeks[0]?<View style={[styles.weekStrip,{flexDirection:isRTL?"row-reverse":"row"}]}>{monthWeeks[0].map(day=><AppText key={day.day} variant="caption" style={{flex:1,textAlign:"center",fontSize:11}} numberOfLines={1}>{careerCalendarDayLabel(day.day,language).weekday}</AppText>)}</View>:null}{monthWeeks.map((week,i)=><View key={i} style={[styles.weekStrip,{flexDirection:isRTL?"row-reverse":"row"}]}>{week.map(day=><Pressable key={day.day} disabled={!day.inMonth} accessibilityRole="button" accessibilityLabel={careerCalendarDate(day.day,language)} accessibilityState={{selected:day.day===dateKey,disabled:!day.inMonth}} onPress={()=>setCursor(new Date(day.day+"T12:00:00Z"))} style={[styles.weekDay,day.day===today&&styles.weekToday,day.day===dateKey&&styles.weekActive,!day.inMonth&&{opacity:.35}]}><AppText variant="caption">{careerCalendarDayLabel(day.day,language).number}</AppText>{day.inMonth?eventDots(day.day):<View style={styles.calendarDots}/>}</Pressable>)}</View>)}</View>:null}
          <View style={[styles.programActions,{flexDirection:isRTL?"row-reverse":"row",justifyContent:"space-between"}]}>
            <View style={styles.calendarLegend}><View style={[styles.eventDot,{backgroundColor:colors.primary}]}/><AppText variant="caption" muted>{t("tm5.activities")}</AppText><View style={[styles.eventDot,{backgroundColor:colors.success}]}/><AppText variant="caption" muted>{tr("officialMatch")}</AppText></View>
            <Button label={tr("today")} variant="ghost" onPress={()=>setCursor(new Date())}/>
          </View>
          <View style={styles.programNotice}>
            <View style={[styles.flexRow,{flexDirection:isRTL?"row-reverse":"row",flexWrap:"nowrap"}]}><AppText weight="semibold" style={{flex:1,fontSize:14}}>{careerCalendarDate(dateKey,language)}</AppText><AppText variant="caption" muted>{calendarEvents.length}</AppText></View>
            <AppText variant="caption" muted>{t("tm95d.selectedDayAgenda")}</AppText>
            <View style={[styles.programActions,{flexDirection:isRTL?"row-reverse":"row"}]}><Button label={tr("newActivity")} disabled={!canWrite||!selectedDayDraft} onPress={()=>startActivity(undefined,dateKey)} style={{flex:1,minWidth:90}}/><Button label={tr("bookVenue")} variant="secondary" disabled={!canWrite||!selectedDayDraft} onPress={openProgramBooking} style={{flex:1,minWidth:90}}/></View>
            {!selectedDayDraft?<AppText variant="caption" muted>{t("tm95d.pastDayReadOnly")}</AppText>:null}
          </View>
          {groupByManagerDay(calendarEvents,()=>cursor.toISOString()).map(group=><View key={group.day} style={{gap:6}}>{group.rows.map(entry=>entry.type==="MATCH"?
              <View key={`match-${entry.m.id}`} style={styles.compItem}>
                <View style={[styles.flexRow,{flexDirection:isRTL?"row-reverse":"row",flexWrap:"nowrap"}]}><View style={styles.programIcon}><Ionicons name="football-outline" size={17} color={colors.success}/></View><View style={{flex:1,minWidth:0,gap:2}}><AppText weight="semibold" style={{fontSize:14}}>{entry.m.opponentName??tr("unknownOpponent")}</AppText><AppText variant="caption" muted>{entry.m.competitionName} · {t(`competition.matchStatus.${entry.m.status}` as never)}</AppText><AppText variant="caption" muted>{date(entry.at)}{entry.m.venueName?" · "+entry.m.venueName:""}</AppText></View></View>
                <Button label={tr("details")} variant="ghost" onPress={()=>openMatchDetails(entry.m)}/>
              </View>:
              <View key={`activity-${entry.a.id}`} style={styles.compItem}>
                <ProgramActivityIdentity item={entry.a} now={clock}/>
                <ProgramAttendanceSummary counts={attendanceCounts(entry.a)} compact/>
                {activityActions(entry.a)}{activityMenu(entry.a)}{deleteConfirmation(entry.a)}
              </View>)}</View>)}
          {!calendarEvents.length?<AppText muted>{t("tm95d.noDayEvents")}</AppText>:null}
        </Card>:null}
        {programSection==="ACTIVITIES"?<Card testID="tm5-program-activities" style={styles.compCard}>
          <View style={[styles.programActions,{flexDirection:isRTL?"row-reverse":"row"}]}><Button label={tr("newActivity")} disabled={!canWrite} onPress={()=>startActivity()} style={{flex:1,minWidth:90}}/><Button label={tr("bookVenue")} variant="secondary" disabled={!canWrite} onPress={openProgramBooking} style={{flex:1,minWidth:90}}/></View>
          <Options current={activityFilter} set={v=>{setActivityFilter(v as ProgramActivityFilter);setActivityMenuId(null);setDeleteActivityId(null);}} options={[{id:"UPCOMING",label:t("tm95d.activityFilter.UPCOMING")},{id:"HISTORY",label:t("tm95d.activityFilter.HISTORY")}]}/>
          <OptionSelect compact label={t("tm95d.activityType")} value={activityKind} onChange={v=>{setActivityKind(v);setActivityMenuId(null);setDeleteActivityId(null);}} options={[{value:"ALL",label:t("tm95d.allTypes")},...["TRAINING","MEETING","FRIENDLY","OTHER"].map(value=>({value,label:tr("kind."+value)}))]}/>
          {!activityItems.length?<AppText muted>{t("tm95d.noFilteredActivities")}</AppText>:null}
          {groupByManagerDay(activityItems,a=>a.startsAt).sort((a,b)=>activityFilter==="HISTORY"?b.day.localeCompare(a.day):a.day.localeCompare(b.day)).map(group=><View key={group.day} style={{gap:5}}><AppText variant="caption" muted>{careerCalendarDate(group.day,language)}</AppText>{(activityFilter==="HISTORY"?[...group.rows].reverse():group.rows).map(item=><View key={item.id} style={styles.compItem}>
            <ProgramActivityIdentity item={item} now={clock}/>
            <ProgramAttendanceSummary counts={attendanceCounts(item)} compact/>
            {activityActions(item)}{activityMenu(item)}{deleteConfirmation(item)}
          </View>)}</View>)}
        </Card>:null}
        {programSection==="AVAILABILITY"?<Card testID="tm5-program-availability" style={styles.compCard}>
          {availabilityReturn?<Button label={t("tm95d.returnToProgram")} variant="ghost" onPress={returnFromAvailability}/>:null}
          <AppText weight="semibold" style={{fontSize:14,lineHeight:19}}>{t("tm5.playerAvailability")}</AppText>
          {!availabilityItem?<AppText muted>{t("tm95d.noFilteredActivities")}</AppText>:<>
            <OptionSelect compact label={t("tm95d.selectActivity")} value={availabilityItem.id} onChange={id=>{setFocusedActivity(id);setAttendanceFilter("ALL");setAttendanceSearch("");}} options={[...allActivity].sort((a,b)=>a.startsAt.localeCompare(b.startsAt)).map(a=>({value:a.id,label:a.title+" · "+date(a.startsAt)}))}/>
            <View style={styles.compItem}><ProgramActivityIdentity item={availabilityItem} now={clock}/><ProgramAttendanceSummary counts={attendanceCounts(availabilityItem)} compact/></View>
            <View style={styles.programNotice}><AppText weight="medium" style={{fontSize:13}}>{t("tm2.myResponse")}</AppText><AppText variant="caption" muted>{attendanceRows?.find(p=>p.userId===session?.user.id)?(()=>{const own=attendanceRows.find(p=>p.userId===session?.user.id)!;return own.availability==="NONE"?t("tm5.noResponse"):tr("rsvp."+own.availability);})():t("tm95d.ownResponsePrivate")}</AppText><CompactActionButton label={Date.parse(availabilityItem.startsAt)>clock?tr("respond"):t("tm95d.viewMyResponse")} variant="secondary" onPress={()=>router.push({pathname:"/teams/[teamId]/activities",params:{teamId:team.id,activityId:availabilityItem.id}})}/></View>
            <TextField compact hideLabel label={t("tmPlayers.search")} placeholder={t("tmPlayers.search")} value={attendanceSearch} onChangeText={setAttendanceSearch}/>
            <OptionSelect compact label={t("tm95d.responseFilter")} value={attendanceFilter} onChange={setAttendanceFilter} options={[{value:"ALL" as const,label:t("tm95d.allResponses")},...attendanceStatuses.map(value=>({value,label:value==="NONE"?t("tm5.noResponse"):tr("rsvp."+value)}))]}/>
            <View style={[styles.flexRow,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText weight="semibold" style={{flex:1,fontSize:13}}>{t("tm95d.playerResponses")}</AppText>{attendanceRows?<AppText variant="caption" muted>{shownAttendance.length}/{attendanceRows.length}</AppText>:null}</View>
            {!attendanceRows?<AppText muted>{t("tm95d.rosterUnverified")}</AppText>:shownAttendance.length===0?<AppText muted>{t("tm95d.noPlayersFound")}</AppText>:shownAttendance.map(player=><ProgramAttendancePlayer key={player.userId} player={player} own={player.userId===session?.user.id}/>)}
            <AppText variant="caption" muted>{t("tm95d.readOnlyResponses")}</AppText>
          </>}
        </Card>:null}
      </>:null}

    </>:null}
  </View>;
}
const styles=StyleSheet.create({
  fixtureRow:{alignItems:"center",gap:4,paddingVertical:4},
  fixtureTeam:{flex:1,minWidth:0,alignItems:"center",gap:3},
  fixtureLogo:{width:30,height:30,borderRadius:6},
  fixtureName:{fontSize:12,lineHeight:16,textAlign:"center"},
  smallLabel:{fontSize:13,lineHeight:18},
  smallButton:{minHeight:44,paddingHorizontal:6,paddingVertical:4,borderRadius:6},
  iconAction:{width:44,height:44,alignItems:"center",justifyContent:"center"},
  tabLabel:{fontSize:11,lineHeight:15,textAlign:"center"},
  editorScreen:{flex:1,backgroundColor:colors.background},
  editorHeading:{paddingHorizontal:10,alignItems:"center",borderBottomWidth:1,borderColor:colors.border},
  attendanceBar:{height:7,borderRadius:5,overflow:"hidden",backgroundColor:colors.surfaceMuted,gap:1},
  pitch:{height:218,backgroundColor:"#217A48",borderWidth:2,borderColor:"#D7F5E1",borderRadius:radius.md,position:"relative",overflow:"hidden"},
  pitchLine:{position:"absolute",top:"50%",width:"100%",height:1,backgroundColor:"#D7F5E1"},
  pitchCircle:{position:"absolute",top:"37%",left:"38%",width:"24%",height:"26%",borderWidth:1,borderColor:"#D7F5E1",borderRadius:100},
  pitchSlot:{position:"absolute",alignItems:"center",width:"28%",gap:1},
  captainDot:{position:"absolute",top:-3,right:-7,width:13,height:13,borderRadius:7,backgroundColor:"#F9D86D",alignItems:"center",justifyContent:"center"},
  benchRow:{minHeight:44,alignItems:"center",gap:6,paddingHorizontal:6,borderTopWidth:StyleSheet.hairlineWidth,borderColor:colors.border},
  lineupFilter:{minHeight:44,paddingHorizontal:8,paddingVertical:4,borderRadius:6,borderWidth:1,borderColor:colors.border,justifyContent:"center",backgroundColor:colors.surface},
  pitchNumber:{height:26,width:26,borderRadius:13,backgroundColor:colors.surface,alignItems:"center",justifyContent:"center"},
  pitchName:{color:"#FFFFFF",textAlign:"center",fontSize:10},
  weekStrip:{gap:2,justifyContent:"space-between"},
  weekDay:{flex:1,minWidth:0,minHeight:44,justifyContent:"center",alignItems:"center",paddingVertical:3,borderRadius:radius.sm,gap:2},
  weekActive:{backgroundColor:colors.primarySoft,borderWidth:1,borderColor:colors.primary},
  weekToday:{borderWidth:1,borderColor:colors.border},
  calendarDots:{height:6,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:3},
  calendarLegend:{flex:1,flexDirection:"row",flexWrap:"wrap",alignItems:"center",gap:4},
  programActions:{flexDirection:"row",alignItems:"center",flexWrap:"wrap",gap:5},
  programNotice:{gap:5,padding:8,borderRadius:7,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border,backgroundColor:colors.surfaceMuted},
  programIcon:{width:32,height:32,borderRadius:6,backgroundColor:colors.surfaceMuted,alignItems:"center",justifyContent:"center"},
  eventDot:{width:5,height:5,borderRadius:3},
  lineupBanner:{flexDirection:"row",alignItems:"center",gap:spacing.sm,padding:spacing.sm,
    borderRadius:radius.md,backgroundColor:colors.surfaceMuted,borderWidth:1,borderColor:colors.border},
  activityForm:{gap:8,padding:10,borderRadius:8,backgroundColor:colors.surface},
  availabilityTile:{flex:1,flexBasis:"44%",minWidth:0,gap:spacing.xs,alignItems:"center",justifyContent:"center",
    borderWidth:1,borderColor:colors.border,borderRadius:radius.md,padding:spacing.xs},
  compCrest:{width:32,height:32,borderRadius:6,backgroundColor:colors.primarySoft,alignItems:"center",justifyContent:"center"},
  compFacts:{borderTopWidth:StyleSheet.hairlineWidth,borderColor:colors.border,paddingTop:6,gap:8},
  capacityTrack:{height:5,borderRadius:4,backgroundColor:colors.surfaceMuted,overflow:"hidden"},
  directoryFilter:{alignItems:"center",gap:6},directoryFact:{flex:1,minWidth:65,gap:2},
  compSection:{gap:8},
  compTabs:{gap:4,alignItems:"stretch"},
  compTab:{flex:1,minWidth:0,minHeight:44,alignItems:"center",justifyContent:"center",gap:2,padding:3,borderRadius:6,backgroundColor:colors.surface},
  compTabSelected:{backgroundColor:colors.primarySoft},
  compCard:{gap:6,padding:10,borderRadius:8},
  compSummary:{gap:spacing.sm},
  compSummaryCell:{flex:1,minWidth:0,alignItems:"center",gap:spacing.xs,
    padding:spacing.sm,borderWidth:1,borderColor:colors.border,
    backgroundColor:colors.surfaceMuted,borderRadius:radius.md},
  compItem:{gap:5,padding:8,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,borderRadius:8},
  compEmpty:{gap:6,alignItems:"center",paddingVertical:12},
  compDanger:{gap:spacing.sm,padding:spacing.md,borderRadius:radius.md,
    borderWidth:1,borderColor:colors.danger},
  item:{borderTopWidth:1,borderColor:colors.border,paddingVertical:6,gap:5},
  flexRow:{flexDirection:"row",alignItems:"center",gap:spacing.sm,flexWrap:"wrap"},
  controls:{flexDirection:"row",flexWrap:"wrap",alignItems:"center",gap:spacing.sm},
  chip:{flex:1,minWidth:0,padding:4,borderWidth:1,borderColor:colors.border,borderRadius:6,backgroundColor:colors.surface,minHeight:44,justifyContent:"center",alignItems:"center"},
  chipActive:{backgroundColor:colors.primarySoft,borderColor:colors.primary},
  status:{borderRadius:radius.pill,backgroundColor:colors.primarySoft,paddingHorizontal:spacing.sm,paddingVertical:spacing.xs},
  rowCell:{flexDirection:"row",alignItems:"center",gap:spacing.md,padding:spacing.sm,minHeight:46},
});

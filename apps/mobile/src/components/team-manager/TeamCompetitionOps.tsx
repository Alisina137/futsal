import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, spacing, radius } from "@leaguekick/design-tokens";
import type { CompetitionDiscoveryItem, CompetitionParticipationDto, TeamDto } from "@leaguekick/contracts";
import { router } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  ApiRequestError, competitionApi, teamOperationsApi,
  type TeamActivityInput,type TeamOpsActivity,type TeamOpsCompetition,type TeamOpsMatch,
  type TeamOperations,type TeamAvailability,
} from "../../lib/api";
import { formatCompetitionDateTime } from "../../lib/date-time";
import {advanceCalendarDate,findScheduleConflicts,
  overlapsCalendarPeriod,kabulDay,calendarWeekStart,matchFilterAllows,unansweredPlayerCount} from "../../lib/team-manager-schedule";
import { useLocale } from "../../providers/LocaleProvider";
import { AppText } from "../ui/AppText";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { DateTimePickerField } from "../ui/DateTimePickerField";
import { DirectoryFilterSelect } from "../social/DirectoryFilterSelect";
import { DataLoadingState } from "../ui/DataLoadingState";
import {OptionSelect} from "../ui/OptionSelect";
import {useSmartBackGuard} from "../../hooks/useSmartBackGuard";
import {careerCalendarDate,careerCalendarDayLabel} from "../../lib/player-career-view";
import { TextField } from "../ui/TextField";

type Tab="competitions"|"matches"|"schedule";
const upcoming=(match:TeamOpsMatch)=>match.status==="SCHEDULED"&&!!match.startsAt&&Date.parse(match.startsAt)>Date.now();
const emptyActivity:TeamActivityInput={kind:"TRAINING",title:"",notes:null,location:null,startsAt:"",endsAt:""};
function Options({options,current,set,label}:{options:{id:string;label:string}[];current:string;set:(id:string)=>void;label?:string}){
  const {isRTL}=useLocale();
  if(label)return <OptionSelect label={label} value={current} onChange={set} options={options.map(x=>({value:x.id,label:x.label}))}/>;
  return <ScrollView horizontal showsHorizontalScrollIndicator={false}
    contentContainerStyle={{gap:spacing.xs,alignItems:"center",paddingVertical:spacing.xs,flexDirection:isRTL?"row-reverse":"row"}}>
    {options.map(item=><Pressable key={item.id} accessibilityRole="button"
      accessibilityState={{selected:current===item.id}} onPress={()=>set(item.id)}
      style={[styles.chip,current===item.id&&styles.chipActive]}>
      <AppText variant="caption" weight="semibold" style={current===item.id?{color:colors.primary}:undefined}>{item.label}</AppText>
    </Pressable>)}
  </ScrollView>;
}
function CompetitionLink({id,label,tab}:{id:string;label:string;tab?:string}){
  return <Button label={label} variant="secondary"
    onPress={()=>router.push({pathname:"/competitions/[competitionId]",
      params:{competitionId:id,...(tab?{tab}:{})}})}/>;
}
function SmallStatus({status}:{status:string}){
  return <View style={styles.status}><AppText variant="caption" weight="semibold" style={{color:colors.primary}}>{status.replaceAll("_"," ")}</AppText></View>;
}

export function TeamCompetitionOps({tab,team,token,canWrite,onSelectTab,focusMatchId,onConsumedFocus,
  focusCompetitionSection,onConsumedCompetitionFocus,matchSection,onMatchSectionChange,focusNewActivity,onConsumedNewActivity}:{
  tab:Tab;team:TeamDto;token:string;canWrite:boolean;onSelectTab:(tab:Tab)=>void;
  focusMatchId?:string|null;onConsumedFocus?:()=>void;
  focusCompetitionSection?:"MINE"|"INVITATIONS"|null;onConsumedCompetitionFocus?:()=>void;
  focusNewActivity?:boolean;onConsumedNewActivity?:()=>void;
  matchSection:"OFFICIAL"|"FRIENDLIES"|"LINEUPS";
  onMatchSectionChange:(section:"OFFICIAL"|"FRIENDLIES"|"LINEUPS")=>void;
}){
  const {t,language,isRTL}=useLocale();
  const [data,setData]=useState<TeamOperations|null>(null);
  const [available,setAvailable]=useState<CompetitionDiscoveryItem[]>([]);
  const [discoveryProvinces,setDiscoveryProvinces]=useState<string[]>([]);
  const [discoveryPage,setDiscoveryPage]=useState(1);
  const [discoveryHasMore,setDiscoveryHasMore]=useState(false);
  const [discoveryTotal,setDiscoveryTotal]=useState(0);
  const [discoveryLoading,setDiscoveryLoading]=useState(false);
  const [discoveryError,setDiscoveryError]=useState(false);
  const [discoveryRetry,setDiscoveryRetry]=useState(0);
  const [appliedSearch,setAppliedSearch]=useState("");
  const [participations,setParticipations]=useState<CompetitionParticipationDto[]>([]);
  const [participationReady,setParticipationReady]=useState(false);
  const [withdrawId,setWithdrawId]=useState<string|null>(null);
  const [competitionSection,setCompetitionSection]=useState<"MINE"|"INVITATIONS"|"DISCOVER">("MINE");
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const [note,setNote]=useState<string|null>(null);
  const [reload,setReload]=useState(0);
  const [filter,setFilter]=useState("ALL");
  const [search,setSearch]=useState("");
  const searchRef=useRef("");
  const scope=token+":"+team.id;
  const scopeRef=useRef(scope);scopeRef.current=scope;
  const actionRef=useRef(false);
  const [loadedScope,setLoadedScope]=useState<string|null>(null);
  searchRef.current=search.trim();
  const [province,setProvince]=useState("ALL");
  const [matchFilter,setMatchFilter]=useState("UPCOMING");
  const [programSection,setProgramSection]=useState<"CALENDAR"|"ACTIVITIES"|"AVAILABILITY">("CALENDAR");
  const [deleteActivityId,setDeleteActivityId]=useState<string|null>(null);
  const [focusedActivity,setFocusedActivity]=useState<string|null>(null);
  const [clock,setClock]=useState(()=>Date.now());
  useEffect(()=>{const timer=setInterval(()=>setClock(Date.now()),15000);return()=>clearInterval(timer);},[]);
  const [focusedCompetition,setFocusedCompetition]=useState<string|null>(null);
  const [rosterIds,setRosterIds]=useState<string[]>([]);
  const [focusedMatch,setFocusedMatch]=useState<string|null>(null);
  const [starters,setStarters]=useState<string[]>([]);
  const [substitutes,setSubstitutes]=useState<string[]>([]);
  const [captainId,setCaptainId]=useState<string|null>(null);
  const [view,setView]=useState<"DAY"|"WEEK"|"MONTH">("WEEK");
  const [cursor,setCursor]=useState(()=>new Date());
  const [activity,setActivity]=useState<TeamActivityInput>(emptyActivity);
  const [editingActivity,setEditingActivity]=useState<string|null>(null);
  const [showActivity,setShowActivity]=useState(false);
  const date=(value:string|null)=>value?formatCompetitionDateTime(value,language):t("tm2.unscheduled");
  const tr=(key:string)=>t(`tm2.${key}` as never);
  const reloadData=useCallback(()=>setReload(x=>x+1),[]);

  useEffect(()=>{
    let active=true;setLoading(true);setError(null);setLoadedScope(null);
    void teamOperationsApi.list(token,team.id).then(result=>{if(active){setData(result);setLoadedScope(scope);}})
      .catch(e=>{if(active){setError(e instanceof ApiRequestError?e.message:t("tm2.loadFailed"));setData(null);}})
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[token,team.id,reload,t,scope]);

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
    if(tab!=="competitions"||competitionSection!=="DISCOVER")return;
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
      setDiscoveryTotal(result.total);setDiscoveryHasMore(result.hasMore);
    }).catch(()=>{
      if(active&&searchRef.current===appliedSearch)setDiscoveryError(true);
    }).finally(()=>{if(active&&searchRef.current===appliedSearch)setDiscoveryLoading(false);});
    return()=>{active=false;};
  },[tab,competitionSection,appliedSearch,province,discoveryPage,reload,discoveryRetry]);

  // Withdraw controls must only be shown when the server grants permission;
  // if participation data is unavailable, no speculative withdrawal is shown.
  useEffect(()=>{
    if(tab!=="competitions")return;
    let active=true;
    setParticipations([]);setParticipationReady(false);
    void competitionApi.myParticipations(token).then(result=>{
      if(!active)return;
      setParticipations(result.participations.filter(item=>item.teamId===team.id));
      setParticipationReady(true);
    }).catch(()=>{if(active)setParticipationReady(false);});
    return()=>{active=false;};
  },[tab,token,team.id,reload]);
  useEffect(()=>{
    setCompetitionSection("MINE");setFilter("ALL");setSearch("");
    setAppliedSearch("");setProvince("ALL");setDiscoveryPage(1);
    setAvailable([]);setWithdrawId(null);setFocusedCompetition(null);setFocusedMatch(null);
    setRosterIds([]);setStarters([]);setSubstitutes([]);setCaptainId(null);
    setNote(null);setError(null);setBusy(false);actionRef.current=false;
  },[team.id,token]);
  useEffect(()=>{
    if(tab!=="competitions"||!focusCompetitionSection)return;
    setCompetitionSection(focusCompetitionSection);
    setFocusedCompetition(null);setWithdrawId(null);
    onConsumedCompetitionFocus?.();
  },[tab,focusCompetitionSection,onConsumedCompetitionFocus]);

  async function execute(fn:()=>Promise<unknown>,after?:()=>void){
    if(busy||actionRef.current||!canWrite||loading||loadedScope!==scope)return;
    actionRef.current=true;
    setBusy(true);setError(null);setNote(null);
    try{await fn();if(scopeRef.current!==scope)return;after?.();setNote(t("tm2.saved"));reloadData();}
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
  const today=kabulDay(new Date().toISOString());
  const discovery=available.filter(c=>c.published&&c.status==="REGISTRATION_OPEN"&&
    !registrations.some(r=>r.id===c.id));
  const registrationsShown=registrations.filter(c=>c.registrationStatus!=="INVITED").filter(c=>filter==="ALL"||
    filter==="INVITED"&&c.registrationStatus==="INVITED"||
    filter==="PENDING"&&["APPLIED","PENDING"].includes(c.registrationStatus)||
    filter==="UPCOMING"&&c.registrationStatus==="ACCEPTED"&&["REGISTRATION_OPEN","REGISTRATION_CLOSED","SCHEDULED"].includes(c.status)||
    filter==="IN_PROGRESS"&&c.status==="IN_PROGRESS"||
    filter==="COMPLETED"&&["COMPLETED","ARCHIVED"].includes(c.status));
  const invitations=registrations.filter(c=>c.registrationStatus==="INVITED");
  const pendingRegistrations=registrations.filter(c=>["APPLIED","PENDING"].includes(c.registrationStatus));
  const openRosters=registrations.filter(c=>c.registrationStatus==="ACCEPTED"&&!c.rosterLocked&&c.rosterUserIds.length===0);
  const closingSoon=(value:string|null)=>{
    if(!value)return false;
    const remaining=Date.parse(value)-Date.now();
    return remaining>0&&remaining<=3*24*60*60*1000;
  };
  const registrationStatus=(status:string)=>t(`tm4.registrationStatus.${status}` as never);
  const competitionStatus=(status:string)=>t(`competition.status.${status}` as never);
  const canWithdraw=(id:string)=>participationReady&&participations.some(item=>item.competitionId===id&&item.canWithdraw);
  const visibleMatches=matches.filter(m=>matchFilter==="ALL"||
    matchFilterAllows(m.status,matchFilter,m.startsAt,today));
  const sortedMatches=[...visibleMatches].sort((a,b)=>(a.startsAt??"9999").localeCompare(b.startsAt??"9999"));
  function openRoster(c:TeamOpsCompetition){setFocusedCompetition(c.id);setRosterIds(c.rosterUserIds);}
  function openLineup(m:TeamOpsMatch){setFocusedMatch(m.id);setStarters(m.lineup?.starters??[]);
    setSubstitutes(m.lineup?.substitutes??[]);setCaptainId(m.lineup?.captainUserId??null);}
  // The Overview action center opens the intended fixture's lineup directly,
  // rather than landing on an unrelated date or competition.
  useEffect(()=>{
    if(tab!=="matches"||!focusMatchId||!scopedData||loading)return;
    const match=scopedData.matches.find(value=>value.id===focusMatchId);
    if(!match)return;
    openLineup(match);
    onConsumedFocus?.();
  },[tab,focusMatchId,scopedData,loading,onConsumedFocus]);
  function setLineupMember(id:string,role:"START"|"SUB"|"NONE"){
    const isStart=starters.includes(id),isSub=substitutes.includes(id);
    if(!canWrite||busy||requestedMatch?.lineupLocked)return;
    if(role==="SUB"&&!isSub&&substitutes.length>=25)return;
    if(role==="START"&&!isStart&&starters.length>=5){setError(t("tm2.fiveLimit"));return;}
    setStarters(old=>role==="START"?isStart?old:[...old,id]:old.filter(x=>x!==id));
    setSubstitutes(old=>role==="SUB"?isSub?old:[...old,id]:old.filter(x=>x!==id));
    if(role==="NONE"&&captainId===id)setCaptainId(null);
  }
  const lineupEligible=team.members.filter(x=>matchCompetition?.rosterUserIds.includes(x.userId));
  const lineupSelected=[...starters,...substitutes];
  const memberIds=new Set(team.members.map(x=>x.userId));
  const eligibleIds=new Set(lineupEligible.map(x=>x.userId));
  const invalidRoster=rosterIds.filter(id=>!memberIds.has(id));
  const invalidLineup=lineupSelected.filter(id=>!eligibleIds.has(id));
  const lineupValid=invalidLineup.length===0&&starters.length<=5&&substitutes.length<=25&&new Set(lineupSelected).size===lineupSelected.length&&(!captainId||lineupSelected.includes(captainId));
  const dateKey=kabulDay(cursor.toISOString());
  function moveCursor(delta:number){
    setCursor(value=>advanceCalendarDate(value.toISOString(),view,delta,language));
  }
  function showOnCalendar(iso:string,end:string|null){
    return overlapsCalendarPeriod(iso,end,cursor.toISOString(),view,language);
  }
  const schedule=allActivity.filter(a=>showOnCalendar(a.startsAt,a.endsAt));
  const scheduledMatches=matches.filter(m=>!!m.startsAt&&m.status!=="CANCELLED"&&showOnCalendar(m.startsAt,m.endsAt));
  const upcomingActivities=allActivity.filter(a=>Date.parse(a.endsAt)>clock)
    .sort((a,b)=>a.startsAt.localeCompare(b.startsAt));
  const saveConflicts=findScheduleConflicts({...activity,excludeActivityId:editingActivity},
    allActivity,matches);
  const validActivityTimes=!!activity.startsAt&&!!activity.endsAt&&
    Number.isFinite(Date.parse(activity.startsAt))&&Number.isFinite(Date.parse(activity.endsAt))&&
    Date.parse(activity.startsAt)>clock&&Date.parse(activity.endsAt)>Date.parse(activity.startsAt);
  useSmartBackGuard(Boolean(showActivity||requestedMatch&&JSON.stringify([starters,substitutes,captainId])!==JSON.stringify([requestedMatch.lineup?.starters??[],requestedMatch.lineup?.substitutes??[],requestedMatch.lineup?.captainUserId??null])||requestedCompetition&&JSON.stringify(rosterIds)!==JSON.stringify(requestedCompetition.rosterUserIds)),busy);
  const lineupReady=lineupValid&&starters.length===5&&
    new Set([...starters,...substitutes]).size===starters.length+substitutes.length&&
    (captainId===null||[...starters,...substitutes].includes(captainId));

  const edited=allActivity.find(a=>a.id===editingActivity);
  const attendanceReset=!!edited&&(Date.parse(edited.startsAt)!==Date.parse(activity.startsAt)||Date.parse(edited.endsAt)!==Date.parse(activity.endsAt)||(edited.location??"")!==(activity.location??""));
  const activeMembers=team.members.filter(m=>!scopedData?.activeMemberIds||scopedData.activeMemberIds.includes(m.userId));
  const availabilityItems=upcomingActivities.filter(item=>!focusedActivity||item.id===focusedActivity);
  function startActivity(item?:TeamOpsActivity){
    setEditingActivity(item?.id??null);
    setActivity(item?{kind:item.kind,title:item.title,notes:item.notes,location:item.location,
      startsAt:item.startsAt,endsAt:item.endsAt}:emptyActivity);
    setShowActivity(true);
  }
  useEffect(()=>{
    setProgramSection("CALENDAR");setDeleteActivityId(null);setFocusedActivity(null);
    setShowActivity(false);setEditingActivity(null);setActivity(emptyActivity);
    setMatchFilter("UPCOMING");
  },[team.id]);
  useEffect(()=>{
    if(tab!=="schedule"||!focusNewActivity||!canWrite||loading||loadedScope!==scope)return;
    setProgramSection("ACTIVITIES");startActivity();onConsumedNewActivity?.();
  },[tab,focusNewActivity,canWrite,loading,loadedScope,scope,onConsumedNewActivity]);
  const setActivityValue=<K extends keyof TeamActivityInput,>(key:K,value:TeamActivityInput[K])=>
    setActivity(old=>({...old,[key]:value}));

  return <View style={{gap:spacing.md}}>
    {error?<Card><AppText style={{color:colors.danger}}>{error}</AppText>
      <Button label={t("common.retry")} variant="secondary" onPress={reloadData}/></Card>:null}
    {note?<Card style={{backgroundColor:colors.primarySoft}}><AppText style={{color:colors.primary}}>{note}</AppText></Card>:null}
    {tab==="matches"?<ScrollView testID="tm5-matches-subtabs" horizontal showsHorizontalScrollIndicator={false}
      contentContainerStyle={[styles.compTabs,{flexDirection:isRTL?"row-reverse":"row"}]}>
      {([
        {id:"OFFICIAL",icon:"football-outline",name:t("tm5.officialMatches")},
        {id:"FRIENDLIES",icon:"people-outline",name:t("tm5.friendlies")},
        {id:"LINEUPS",icon:"list-outline",name:t("tm5.lineups")},
      ] as const).map(item=><Pressable key={item.id} testID={`tm5-match-${item.id}`}
        accessibilityRole="tab" accessibilityState={{selected:matchSection===item.id}}
        onPress={()=>{onMatchSectionChange(item.id);setFocusedMatch(null);}}
        style={[styles.compTab,matchSection===item.id&&styles.compTabSelected]}>
        <Ionicons name={item.icon} size={18} color={matchSection===item.id?colors.primary:colors.textMuted}/>
        <AppText variant="caption" weight="semibold"
          style={matchSection===item.id?{color:colors.primary}:undefined}>{item.name}</AppText>
      </Pressable>)}
    </ScrollView>:null}
    {tab==="schedule"?<ScrollView testID="tm5-program-subtabs" horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={[styles.compTabs,{flexDirection:isRTL?"row-reverse":"row"}]}>
      {([
        {id:"CALENDAR",icon:"calendar-outline",name:t("tm5.calendar")},
        {id:"ACTIVITIES",icon:"create-outline",name:t("tm5.activities")},
        {id:"AVAILABILITY",icon:"checkbox-outline",name:t("tm5.availability")},
      ] as const).map(item=><Pressable key={item.id} testID={`tm5-program-${item.id}`}
        accessibilityRole="tab" accessibilityState={{selected:programSection===item.id}}
        onPress={()=>{setProgramSection(item.id);setDeleteActivityId(null);setFocusedActivity(null);}}
        style={[styles.compTab,programSection===item.id&&styles.compTabSelected]}>
        <Ionicons name={item.icon} size={18} color={programSection===item.id?colors.primary:colors.textMuted}/>
        <AppText variant="caption" weight="semibold"
          style={programSection===item.id?{color:colors.primary}:undefined}>{item.name}</AppText>
      </Pressable>)}
    </ScrollView>:null}
    {loading?<DataLoadingState variant="list" minHeight={350}/>:scopedData?<>
      {tab==="competitions"?<>
        <View testID="tm4-competition-tabs" style={styles.compSection}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}
            contentContainerStyle={[styles.compTabs,{flexDirection:isRTL?"row-reverse":"row"}]}>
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
              style={[styles.compTab,competitionSection===item.id&&styles.compTabSelected]}>
              <Ionicons name={item.icon} size={19}
                color={competitionSection===item.id?colors.primary:colors.textMuted}/>
              <AppText weight="semibold" variant="caption"
                style={competitionSection===item.id?{color:colors.primary}:undefined}>{item.title}</AppText>
              {item.count!==null?<View style={styles.compCount}>
                <AppText variant="caption" weight="bold" style={{color:colors.primary}}>{item.count}</AppText>
              </View>:null}
            </Pressable>)}
          </ScrollView>

          {competitionSection==="MINE"?<Card testID="tm4-my-competitions" style={styles.compCard}>
            <AppText variant="bodyLarge" weight="bold">{tr("joinedTitle")}</AppText>
            <View style={[styles.compSummary,{flexDirection:isRTL?"row-reverse":"row"}]}>
              <View style={styles.compSummaryCell}>
                <AppText variant="title" weight="bold" style={{color:colors.primary}}>{registrations.filter(c=>c.registrationStatus!=="INVITED").length}</AppText>
                <AppText variant="caption" muted>{t("tm4.total")}</AppText>
              </View>
              <View style={styles.compSummaryCell}>
                <AppText variant="title" weight="bold" style={{color:colors.primary}}>{pendingRegistrations.length}</AppText>
                <AppText variant="caption" muted>{t("tm4.pending")}</AppText>
              </View>
              <View style={styles.compSummaryCell}>
                <AppText variant="title" weight="bold" style={{color:colors.primary}}>{openRosters.length}</AppText>
                <AppText variant="caption" muted>{t("tm4.incompleteRosters")}</AppText>
              </View>
            </View>
            <Options label={t("tm4.myCompetitions")} current={filter} set={setFilter}
              options={["ALL","PENDING","UPCOMING","IN_PROGRESS","COMPLETED"].map(id=>({id,label:tr("filter."+id)}))}/>
            {!registrationsShown.length?<View style={styles.compEmpty}>
              <Ionicons name="trophy-outline" size={28} color={colors.textMuted}/>
              <AppText muted>{tr("noRegistrations")}</AppText>
              <Button label={t("tm4.discover")} variant="secondary" onPress={()=>setCompetitionSection("DISCOVER")}/>
            </View>:null}
            {registrationsShown.map(c=>{
              const deadline=c.registrationClosesAt??c.startsAt;
              const incomplete=c.registrationStatus==="ACCEPTED"&&c.rosterUserIds.length===0;
              return <View key={c.id} style={styles.compItem}>
                <AppText weight="bold" variant="bodyLarge">{c.name}</AppText>
                <AppText variant="caption" muted>{c.venueName} · {date(c.startsAt)}</AppText>
                <View style={[styles.flexRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
                  <SmallStatus status={competitionStatus(c.status)}/>
                  <SmallStatus status={registrationStatus(c.registrationStatus)}/>
                </View>
                <AppText variant="caption" weight="semibold" style={{color:c.rosterUserIds.length?colors.primary:colors.textMuted}}>{tr("competitionRoster")}: {c.rosterUserIds.length}</AppText>
                <AppText variant="caption" muted>{t("tm4.feeStatus")}: {t(`tm4.fee.${c.feeStatus}` as never)}</AppText>
                <AppText variant="caption" muted>{tr("deadline")}: {date(deadline)}</AppText>
                {incomplete?<AppText variant="caption" style={{color:colors.warning}}>
                  {t("tm4.rosterRequired")}
                </AppText>:null}
                {incomplete&&closingSoon(deadline)?<AppText variant="caption" style={{color:colors.danger}}>
                  {t("tm4.deadlineSoon")}
                </AppText>:null}
                {c.rosterLocked?<AppText variant="caption" muted>{tr("rosterLocked")}</AppText>:null}
                <View style={[styles.controls,{flexDirection:isRTL?"row-reverse":"row"}]}>
                  <CompetitionLink id={c.id} label={tr("details")}/>
                  {c.registrationStatus==="ACCEPTED"?<Button
                    label={c.rosterLocked?t("tm4.viewRoster"):incomplete?t("tm4.completeRoster"):tr("competitionRoster")}
                    variant={c.rosterLocked?"secondary":"primary"} onPress={()=>openRoster(c)}/>:null}
                  {canWithdraw(c.id)?<Button variant="secondary" label={t("tm4.withdraw")}
                    disabled={!canWrite||busy} onPress={()=>setWithdrawId(c.id)}/>:null}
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
          </Card>:null}

          {competitionSection==="INVITATIONS"?<Card testID="tm4-invitations" style={styles.compCard}>
            <AppText variant="bodyLarge" weight="bold">{t("tm4.invitations")} ({invitations.length})</AppText>
            <AppText variant="caption" muted>{t("tm4.invitationsHint")}</AppText>
            {!invitations.length?<View style={styles.compEmpty}>
              <Ionicons name="mail-outline" size={29} color={colors.textMuted}/>
              <AppText muted>{t("tm4.noInvitations")}</AppText>
            </View>:null}
            {invitations.map(c=><View key={c.id} style={styles.compItem}>
              <AppText weight="bold" variant="bodyLarge">{c.name}</AppText>
              <AppText variant="caption" muted>{c.venueName} · {date(c.startsAt)}</AppText>
              <SmallStatus status={registrationStatus(c.registrationStatus)}/>
              <AppText variant="caption" muted>{tr("deadline")}: {date(c.registrationClosesAt??c.startsAt)}</AppText>
              <View style={[styles.controls,{flexDirection:isRTL?"row-reverse":"row"}]}>
                <CompetitionLink id={c.id} label={tr("details")}/>
                <Button label={tr("accept")} disabled={!canWrite||busy} loading={busy}
                  onPress={()=>void execute(()=>competitionApi.respondInvitation(token,c.id,team.id,{status:"ACCEPTED"}))}/>
                <Button label={tr("decline")} variant="secondary" disabled={!canWrite||busy}
                  onPress={()=>void execute(()=>competitionApi.respondInvitation(token,c.id,team.id,{status:"REJECTED"}))}/>
              </View>
            </View>)}
          </Card>:null}

          {requestedCompetition&&competitionSection==="MINE"?<Card testID="tm4-roster-editor" style={styles.compCard}>
            <AppText variant="bodyLarge" weight="bold">{tr("competitionRoster")}</AppText>
            <AppText weight="semibold">{requestedCompetition.name}</AppText>
            <AppText variant="caption" muted>{tr("rosterHint")}</AppText>
            <AppText variant="caption" muted>{tr("deadline")}: {date(requestedCompetition.registrationClosesAt??requestedCompetition.startsAt)}</AppText>
            <AppText variant="caption" muted>{t("tm4.currentRoster",{count:rosterIds.length})}</AppText>
            {team.members.map(player=><Pressable key={player.userId} style={[styles.rowCell,{flexDirection:isRTL?"row-reverse":"row"}]}
              disabled={!canWrite||requestedCompetition.rosterLocked}
              accessibilityRole="checkbox" accessibilityState={{checked:rosterIds.includes(player.userId)}}
              onPress={()=>setRosterIds(prev=>prev.includes(player.userId)?prev.filter(id=>id!==player.userId):prev.length>=40?prev:[...prev,player.userId])}>
              <Ionicons name={rosterIds.includes(player.userId)?"checkbox":"square-outline"} size={22} color={colors.primary}/>
              <AppText style={{flex:1}}>{player.publicDisplayName} {player.shirtNumber!==null?`#${player.shirtNumber}`:""}</AppText>
            </Pressable>)}
            {invalidRoster.length>0?<View style={styles.item}><AppText style={{color:colors.warning}}>{t("tm40.ineligible")}</AppText>
              <Button label={t("tm40.removeIneligible")} variant="secondary" disabled={!canWrite||busy||requestedCompetition.rosterLocked}
                onPress={()=>setRosterIds(ids=>ids.filter(id=>memberIds.has(id)))}/></View>:null}
            <AppText muted variant="caption">{tr("selected")}: {rosterIds.length}/40</AppText>
            {!requestedCompetition.rosterLocked?<Button label={t("common.save")}
              disabled={!canWrite||busy||invalidRoster.length>0} loading={busy}
              onPress={()=>void execute(()=>teamOperationsApi.roster(token,team.id,requestedCompetition.id,rosterIds),
                ()=>setFocusedCompetition(null))}/>:null}
            <Button label={t("common.cancel")} variant="secondary" onPress={()=>setFocusedCompetition(null)}/>
            {requestedCompetition.rosterLocked?<AppText muted>{tr("rosterLocked")}</AppText>:null}
          </Card>:null}

          {competitionSection==="DISCOVER"?<Card testID="tm4-discover" style={styles.compCard}>
            <AppText variant="bodyLarge" weight="bold">{tr("findTitle")}</AppText>
            <TextField testID="tm4-search" label={tr("search")} value={search}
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
            {(discoveryLoading||search.trim()!==appliedSearch)&&discoveryPage===1?
              <DataLoadingState variant="list" minHeight={180}/>:null}
            {!discoveryLoading&&search.trim()===appliedSearch&&!discoveryError&&!discovery.length?<View style={styles.compEmpty}>
              <Ionicons name="search-outline" size={27} color={colors.textMuted}/>
              <AppText muted>{tr("noAvailable")}</AppText>
            </View>:null}
            {discovery.map(c=>{
              const cutoff=c.registrationClosesAt??c.startsAt;
              const expired=!!cutoff&&Date.parse(cutoff)<=Date.now();
              const full=c.acceptedTeams>=c.maxTeams;
              return <View key={c.id} style={styles.compItem}>
                <AppText weight="semibold" variant="bodyLarge">{c.name}</AppText>
                <AppText variant="caption" muted>{c.venueName} · {c.province}</AppText>
                <AppText variant="caption" muted>{t(`competition.format.${c.format}` as never)} · {date(c.startsAt)}</AppText>
                <AppText variant="caption" muted>{tr("deadline")}: {date(cutoff)}</AppText>
                <AppText variant="caption" muted>{t("tm4.fee")}: {c.registrationFeeAfn} AFN</AppText>
                <AppText variant="caption" muted>{t("tm4.capacity",{accepted:c.acceptedTeams,max:c.maxTeams})}</AppText>
                <View style={[styles.controls,{flexDirection:isRTL?"row-reverse":"row"}]}>
                  <CompetitionLink id={c.id} label={tr("details")}/>
                  <Button label={full?t("tm4.full"):expired?t("tm4.closed"):tr("register")}
                    disabled={!canWrite||busy||expired||full} loading={busy}
                    onPress={()=>void execute(()=>competitionApi.register(token,c.id,team.id))}/>
                </View>
              </View>;
            })}
            {discoveryHasMore?<Button testID="tm4-show-more" label={t("tm4.showMore")}
              variant="secondary" loading={discoveryLoading} disabled={discoveryLoading}
              onPress={()=>setDiscoveryPage(v=>v+1)}/>:null}
            <Button label={tr("exploreAll")} variant="ghost" onPress={()=>router.push("/competitions")}/>
          </Card>:null}
        </View>
      </>:null}

      {tab==="matches"&&matchSection!=="FRIENDLIES"?<>
        {matchSection==="LINEUPS"&&requestedMatch?<Card testID="tm5-lineup-editor">
          <AppText variant="bodyLarge" weight="bold">{tr("lineup")}</AppText>
          <AppText weight="semibold">{requestedMatch.opponentName??tr("unknownOpponent")}</AppText>
          <AppText variant="caption" muted>{tr("lineupHint")}</AppText>
          <View style={[styles.lineupBanner,{borderColor:lineupReady?colors.success:colors.warning}]}>
            <Ionicons name={lineupReady?"checkmark-circle-outline":"alert-circle-outline"}
              color={lineupReady?colors.success:colors.warning} size={20}/>
            <AppText variant="caption" weight="semibold">
              {lineupReady?t("tm5.lineupReady"):t("tm5.lineupDraft")}
            </AppText>
          </View>
          <View testID="tm91-lineup-preview" style={styles.pitch}>
            <View style={styles.pitchLine}/><View style={styles.pitchCircle}/>
            {[0,1,2,3,4].map((index)=>{
              const member=team.members.find(p=>p.userId===starters[index]);
              const locations=[{left:"42%",top:"76%"},{left:"42%",top:"51%"},{left:"9%",top:"30%"},{left:"75%",top:"30%"},{left:"42%",top:"6%"}] as const;
              return <View key={index} style={[styles.pitchSlot,locations[index]]}>
                <View style={styles.pitchNumber}><AppText weight="bold" style={{color:colors.primary}}>{member?.shirtNumber??"–"}</AppText></View>
                <AppText variant="caption" numberOfLines={1} style={styles.pitchName}>{member?.publicDisplayName??"—"}</AppText>
              </View>;
            })}
          </View>
          {invalidLineup.length>0?<View style={styles.item}><AppText style={{color:colors.warning}}>{t("tm40.ineligible")}</AppText>
            <Button label={t("tm40.removeIneligible")} variant="secondary" disabled={!canWrite||busy||requestedMatch.lineupLocked===true}
              onPress={()=>{setStarters(old=>old.filter(id=>eligibleIds.has(id)));setSubstitutes(old=>old.filter(id=>eligibleIds.has(id)));if(captainId&&!eligibleIds.has(captainId))setCaptainId(null);}}/></View>:null}
          {requestedMatch.lineupLocked?<AppText muted>{t("tm40.lineupLocked")}</AppText>:null}
          {!matchCompetition?.rosterUserIds.length?<AppText style={{color:colors.danger}}>{tr("rosterFirst")}</AppText>:null}
          {lineupEligible.map(p=><View key={p.userId} style={styles.item}>
            <AppText weight="semibold">{p.publicDisplayName}</AppText>
            <Options current={starters.includes(p.userId)?"START":substitutes.includes(p.userId)?"SUB":"NONE"}
              set={role=>setLineupMember(p.userId,role as "START"|"SUB"|"NONE")}
              options={["START","SUB","NONE"].map(id=>({id,label:tr("lineup."+id)}))}/>
          </View>)}
          <AppText variant="caption" muted>{tr("selected")}: {starters.length}/5 · {tr("substitutes")}: {substitutes.length}</AppText>
          <AppText weight="semibold">{tr("captain")}</AppText>
          <Options label={tr("captain")} current={captainId??"NONE"} set={id=>{if(canWrite&&!busy&&!requestedMatch.lineupLocked)setCaptainId(id==="NONE"?null:id);}}
            options={[{id:"NONE",label:tr("lineup.NONE")},...team.members.filter(x=>lineupSelected.includes(x.userId)).map(x=>({id:x.userId,label:x.publicDisplayName}))]}/>
          <Button label={t("common.save")} loading={busy} disabled={!canWrite||busy||!matchCompetition?.rosterUserIds.length||
            !upcoming(requestedMatch)||!requestedMatch.startsAt||requestedMatch.lineupLocked===true||!lineupValid}
            onPress={()=>void execute(()=>teamOperationsApi.lineup(token,team.id,requestedMatch.id,{starters,substitutes,captainUserId:captainId}),()=>setFocusedMatch(null))}/>
          <Button label={t("common.cancel")} variant="ghost" onPress={()=>setFocusedMatch(null)}/>
          <Button label={tr("goToRoster")} variant="secondary" onPress={()=>onSelectTab("competitions")}/>
        </Card>:null}
        {matchSection==="LINEUPS"?<Card testID="tm5-lineup-list" style={styles.compCard}>
          <AppText variant="bodyLarge" weight="bold">{t("tm5.lineupManagement")}</AppText>
          <AppText variant="caption" muted>{t("tm5.lineupHint")}</AppText>
          {!matches.some(upcoming)?<AppText muted>{t("tm5.noUpcomingLineups")}</AppText>:null}
          {matches.filter(upcoming).sort((a,b)=>(a.startsAt??"").localeCompare(b.startsAt??""))
            .map(m=>{
            const complete=m.lineupReady??false;
            return <View key={m.id} style={styles.item}>
              <AppText weight="semibold">{m.opponentName??tr("unknownOpponent")}</AppText>
              <AppText variant="caption" muted>{m.competitionName} · {date(m.startsAt)}</AppText>
              <View style={styles.lineupBanner}>
                <Ionicons name={complete?"checkmark-circle":"alert-circle-outline"}
                  size={18} color={complete?colors.success:colors.warning}/>
                <AppText variant="caption">{complete?t("tm5.lineupReady"):t("tm5.lineupDraft")}</AppText>
              </View>
              <Button label={tr("lineup")} variant="secondary"
                onPress={()=>openLineup(m)}/>
            </View>;
          })}
        </Card>:null}
        {matchSection==="OFFICIAL"?<Card testID="tm5-official-matches"><AppText variant="bodyLarge" weight="bold">{tr("officialMatches")}</AppText>
          <Options label={tr("officialMatches")} current={matchFilter} set={setMatchFilter}
            options={["ALL","UPCOMING","LIVE","FINISHED","POSTPONED","CANCELLED"].map(id=>({
              id,label:t(`tm5.matchStatus.${id}` as never),
            }))}/>
          {!sortedMatches.length?<AppText muted>{tr("noMatches")}</AppText>:null}
          {sortedMatches.map(match=>{
            const home=match.homeTeamId===team.id;
            const score=match.homeScore===null||match.awayScore===null?null:`${match.homeScore} : ${match.awayScore}`;
            return <View key={match.id} style={styles.item}>
              <View style={[styles.fixtureRow,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText weight="bold" style={styles.fixtureName}>{team.name}</AppText><AppText variant="title" weight="bold" style={{color:colors.primary}}>{score?(home?score:`${match.awayScore} : ${match.homeScore}`):"VS"}</AppText><AppText weight="bold" style={styles.fixtureName}>{match.opponentName??tr("unknownOpponent")}</AppText></View>
              <AppText variant="caption" muted>{match.competitionName} · {match.stage} · {tr("round")} {match.round}</AppText>
              <AppText variant="caption" muted>{date(match.startsAt)} · {match.status.replaceAll("_"," ")}</AppText>
              {upcoming(match)?<AppText variant="caption" style={{color:match.lineupReady?colors.success:colors.warning}}>{match.lineupReady?t("tm5.lineupReady"):t("tm5.lineupDraft")}</AppText>:null}
              <View style={styles.controls}>
                <Button label={tr("details")} variant="secondary"
                  onPress={()=>router.push({pathname:"/competitions/[competitionId]/matches/[matchId]",
                    params:{competitionId:match.competitionId,matchId:match.id}})}/>
                {upcoming(match)?<Button label={tr("lineup")} variant="secondary"
                  onPress={()=>{onMatchSectionChange("LINEUPS");openLineup(match);}}/>:null}
              </View>
            </View>;
          })}
        </Card>:null}
      </>:null}

      {tab==="schedule"?<>
        {programSection==="CALENDAR"?<Card testID="tm5-program-calendar" style={styles.compCard}>
          <AppText variant="bodyLarge" weight="bold">{tr("scheduleTitle")}</AppText>
          <Options current={view} set={v=>setView(v as typeof view)}
            options={["DAY","WEEK","MONTH"].map(id=>({id,label:tr("calendar."+id)}))}/>
          <View style={[styles.flexRow,{justifyContent:"space-between",flexDirection:isRTL?"row-reverse":"row"}]}>
            <Button label={t("tm5.previous")} variant="secondary" onPress={()=>moveCursor(-1)}/>
            <AppText weight="semibold" style={{flex:1,textAlign:"center"}}>{careerCalendarDate(kabulDay(cursor.toISOString()),language)}</AppText>
            <Button label={t("tm5.next")} variant="secondary" onPress={()=>moveCursor(1)}/>
          </View>
          {view==="WEEK"?<View testID="tm91-week-strip" style={[styles.weekStrip,{flexDirection:isRTL?"row-reverse":"row"}]}>
            {Array.from({length:7},(_,index)=>{
              const first=calendarWeekStart(cursor.toISOString(),language);
              const day=new Date(first+"T12:00:00Z");day.setUTCDate(day.getUTCDate()+index);
              const key=kabulDay(day.toISOString());const label=careerCalendarDayLabel(key,language);
              const event=allActivity.some(a=>overlapsCalendarPeriod(a.startsAt,a.endsAt,day.toISOString(),"DAY",language))||matches.some(m=>m.startsAt&&m.status!=="CANCELLED"&&overlapsCalendarPeriod(m.startsAt,m.endsAt,day.toISOString(),"DAY",language));
              return <Pressable key={key} accessibilityRole="button" accessibilityLabel={careerCalendarDate(key,language)} accessibilityState={{selected:key===dateKey}} onPress={()=>{setCursor(day);setView("DAY");}} style={[styles.weekDay,key===dateKey&&styles.weekActive]}>
                <AppText variant="caption" numberOfLines={1}>{label.weekday}</AppText><AppText weight="bold">{label.number}</AppText><View style={[styles.eventDot,{backgroundColor:event?colors.primary:"transparent"}]}/>
              </Pressable>;
            })}
          </View>:null}
          <View style={[styles.controls,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <Button label={tr("today")} variant="ghost" onPress={()=>setCursor(new Date())}/>
            <Button label={tr("newActivity")} disabled={!canWrite} onPress={()=>{setProgramSection("ACTIVITIES");startActivity();}}/>
          </View>
          {[...scheduledMatches.map(m=>({type:"MATCH" as const,at:m.startsAt!,m})),
            ...schedule.map(a=>({type:"ACTIVITY" as const,at:a.startsAt,a}))]
            .sort((a,b)=>a.at.localeCompare(b.at)).map(entry=>entry.type==="MATCH"?
              <View key={`match-${entry.m.id}`} style={styles.item}>
                <AppText weight="semibold">{tr("officialMatch")}: {entry.m.opponentName??tr("unknownOpponent")}</AppText>
                <AppText variant="caption" muted>{entry.m.competitionName} · {date(entry.at)}</AppText>
                <CompetitionLink id={entry.m.competitionId} label={tr("details")} tab="MATCHES"/>
              </View>:
              <View key={`activity-${entry.a.id}`} style={styles.item}>
                <AppText weight="semibold">{entry.a.title} · {tr("kind."+entry.a.kind)}</AppText>
                <AppText variant="caption" muted>{date(entry.a.startsAt)} – {date(entry.a.endsAt)}</AppText>
                {entry.a.location?<AppText variant="caption" muted>{entry.a.location}</AppText>:null}
                <View style={[styles.controls,{flexDirection:isRTL?"row-reverse":"row"}]}>
                  {(["AVAILABLE","UNAVAILABLE","UNSURE"] as const).map(value=><AppText key={value} variant="caption" muted>{tr("rsvp."+value)}: {entry.a.rsvps.filter(x=>x.availability===value).length}</AppText>)}
                  <AppText variant="caption" muted>{t("tm5.noResponse")}: {unansweredPlayerCount(activeMembers.map(m=>m.userId),entry.a.rsvps.map(x=>x.userId))}</AppText>
                </View>
                <Button label={t("tm5.availability")} variant="secondary"
                  onPress={()=>{setFocusedActivity(entry.a.id);setProgramSection("AVAILABILITY");}}/>
              </View>)}
          {schedule.length===0&&scheduledMatches.length===0?
            <AppText muted>{tr("calendarEmpty")}</AppText>:null}
          <AppText variant="caption" muted>{t("tm5.calendarHint")}</AppText>
        </Card>:null}
        {programSection==="ACTIVITIES"?<Card testID="tm5-program-activities" style={styles.compCard}>
          <AppText variant="bodyLarge" weight="bold">{tr("manageActivities")}</AppText>
          <View style={[styles.controls,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <Button label={tr("newActivity")} disabled={!canWrite} onPress={()=>startActivity()}/>
            <Button label={tr("bookVenue")} variant="secondary" onPress={()=>router.push("/venues")}/>
          </View>
          {showActivity?<View style={styles.activityForm}>
            <AppText weight="semibold">{editingActivity?t("tm5.editActivity"):tr("newActivity")}</AppText>
            <Options label={tr("manageActivities")} current={activity.kind} set={v=>setActivityValue("kind",v as TeamActivityInput["kind"])}
              options={["TRAINING","MEETING","FRIENDLY","OTHER"].map(id=>({id,label:tr("kind."+id)}))}/>
            <TextField label={tr("activityTitle")} value={activity.title} onChangeText={v=>setActivityValue("title",v)}/>
            <TextField label={tr("activityNotes")} value={activity.notes??""} multiline
              onChangeText={v=>setActivityValue("notes",v||null)}/>
            <TextField label={tr("activityLocation")} value={activity.location??""}
              onChangeText={v=>setActivityValue("location",v||null)}/>
            <DateTimePickerField label={tr("start")} value={activity.startsAt}
              onChange={v=>setActivityValue("startsAt",v)} minimumDate={new Date()}/>
            <DateTimePickerField label={tr("end")} value={activity.endsAt}
              onChange={v=>setActivityValue("endsAt",v)}
              minimumDate={new Date(activity.startsAt||Date.now())}/>
            {validActivityTimes&&saveConflicts.length?<View testID="tm5-activity-conflict" style={styles.compDanger}>
              <Ionicons name="alert-circle-outline" color={colors.danger} size={22}/>
              <AppText style={{color:colors.danger}}>{t("tm5.conflictWarning")}</AppText>
              {saveConflicts.map((item,i)=><AppText key={i} variant="caption">
                {item.kind==="MATCH"?t("tm5.conflictMatch"):t("tm5.conflictActivity")}: {item.title}
              </AppText>)}
            </View>:null}
            {attendanceReset?<AppText variant="caption" muted>{t("tm41.responsesReset")}</AppText>:null}
            <Button label={t("common.save")}
              disabled={!canWrite||busy||activity.title.trim().length<2||
                !validActivityTimes||saveConflicts.length>0} loading={busy}
              onPress={()=>void execute(async()=>{
                if(editingActivity)await teamOperationsApi.updateActivity(token,team.id,editingActivity,activity);
                else await teamOperationsApi.createActivity(token,team.id,activity);
              },()=>{setShowActivity(false);setEditingActivity(null);setActivity(emptyActivity);})}/>
            <Button label={t("common.cancel")} variant="secondary"
              onPress={()=>{setShowActivity(false);setEditingActivity(null);setActivity(emptyActivity);}}/>
          </View>:null}
          {!upcomingActivities.length?<AppText muted>{t("tm5.noActivities")}</AppText>:null}
          {upcomingActivities.map(item=><View key={item.id} style={styles.item}>
            <AppText weight="semibold">{item.title} · {tr("kind."+item.kind)}</AppText>
            <AppText variant="caption" muted>{date(item.startsAt)} – {date(item.endsAt)}</AppText>
            {item.location?<AppText variant="caption" muted>{item.location}</AppText>:null}
            {item.notes?<AppText variant="caption" muted>{item.notes}</AppText>:null}
            <View style={[styles.controls,{flexDirection:isRTL?"row-reverse":"row"}]}>
              {canWrite&&Date.parse(item.startsAt)>clock?<Button label={tr("edit")} variant="secondary" onPress={()=>startActivity(item)}/>:null}
              {canWrite&&Date.parse(item.startsAt)>clock?<Button label={tr("delete")} variant="ghost"
                onPress={()=>setDeleteActivityId(item.id)}/>:null}
              <Button label={t("tm5.availability")} variant="secondary"
                onPress={()=>{setFocusedActivity(item.id);setProgramSection("AVAILABILITY");}}/>
            </View>
            {deleteActivityId===item.id?<View testID="tm5-delete-confirm" style={styles.compDanger}>
              <AppText style={{color:colors.danger}}>{t("tm5.confirmDelete")}</AppText>
              <View style={[styles.controls,{flexDirection:isRTL?"row-reverse":"row"}]}>
                <Button label={tr("delete")} variant="danger" disabled={!canWrite||busy} loading={busy}
                  onPress={()=>void execute(()=>teamOperationsApi.deleteActivity(token,team.id,item.id),
                    ()=>setDeleteActivityId(null))}/>
                <Button label={t("common.cancel")} variant="secondary"
                  onPress={()=>setDeleteActivityId(null)}/>
              </View>
            </View>:null}
          </View>)}
          <AppText variant="caption" muted>{tr("scheduleNote")}</AppText>
        </Card>:null}
        {programSection==="AVAILABILITY"?<Card testID="tm5-program-availability" style={styles.compCard}>
          <AppText variant="bodyLarge" weight="bold">{t("tm5.playerAvailability")}</AppText>
          <AppText variant="caption" muted>{t("tm5.availabilityHint")}</AppText>
          {focusedActivity?<Button label={t("tm41.allActivities")} variant="secondary" onPress={()=>setFocusedActivity(null)}/>:null}
          {!availabilityItems.length?<AppText muted>{t("tm5.noActivities")}</AppText>:null}
          {availabilityItems.map(item=>{
            const yes=item.rsvps.filter(x=>x.availability==="AVAILABLE").length;
            const no=item.rsvps.filter(x=>x.availability==="UNAVAILABLE").length;
            const unsure=item.rsvps.filter(x=>x.availability==="UNSURE").length;
            const unanswered=unansweredPlayerCount(activeMembers.map(m=>m.userId),item.rsvps.map(x=>x.userId));
            const missingNames=activeMembers.filter(p=>!item.rsvps.some(x=>x.userId===p.userId))
              .map(p=>p.publicDisplayName);
            return <View key={item.id} style={styles.item}>
              <AppText weight="semibold">{item.title} · {tr("kind."+item.kind)}</AppText>
              <AppText variant="caption" muted>{date(item.startsAt)}</AppText>
              <View style={[styles.compSummary,{flexDirection:isRTL?"row-reverse":"row"}]}>
                {([
                  {title:tr("rsvp.AVAILABLE"),value:yes},
                  {title:tr("rsvp.UNAVAILABLE"),value:no},
                  {title:tr("rsvp.UNSURE"),value:unsure},
                  {title:t("tm5.noResponse"),value:unanswered},
                ] as const).map(tile=><View key={tile.title} style={styles.availabilityTile}>
                  <AppText weight="bold" style={{color:colors.primary}}>{tile.value}</AppText>
                  <AppText variant="caption" muted style={{textAlign:"center"}}>{tile.title}</AppText>
                </View>)}
              </View>
              {missingNames.length?<AppText variant="caption" muted>
                {t("tm5.awaitingResponse")}: {missingNames.join("، ")}
              </AppText>:null}
              <Button label={tr("respond")} variant="secondary"
                onPress={()=>router.push({pathname:"/teams/[teamId]/activities",params:{teamId:team.id,activityId:item.id}})}/>
            </View>;
          })}
        </Card>:null}
      </>:null}

    </>:null}
  </View>;
}
const styles=StyleSheet.create({
  fixtureRow:{alignItems:"center",gap:spacing.sm,backgroundColor:colors.surfaceMuted,borderRadius:radius.md,padding:spacing.sm},
  fixtureName:{flex:1,minWidth:0,textAlign:"center"},
  pitch:{height:250,backgroundColor:"#217A48",borderWidth:2,borderColor:"#D7F5E1",borderRadius:radius.md,position:"relative",overflow:"hidden"},
  pitchLine:{position:"absolute",top:"50%",width:"100%",height:1,backgroundColor:"#D7F5E1"},
  pitchCircle:{position:"absolute",top:"37%",left:"38%",width:"24%",height:"26%",borderWidth:1,borderColor:"#D7F5E1",borderRadius:100},
  pitchSlot:{position:"absolute",alignItems:"center",width:"16%",gap:2},
  pitchNumber:{height:32,width:32,borderRadius:16,backgroundColor:colors.surface,alignItems:"center",justifyContent:"center"},
  pitchName:{color:"#FFFFFF",textAlign:"center",fontSize:10},
  weekStrip:{gap:2,justifyContent:"space-between"},
  weekDay:{flex:1,minWidth:0,alignItems:"center",paddingVertical:spacing.sm,borderRadius:radius.sm,gap:2},
  weekActive:{backgroundColor:colors.primarySoft},
  eventDot:{width:5,height:5,borderRadius:3},
  lineupBanner:{flexDirection:"row",alignItems:"center",gap:spacing.sm,padding:spacing.sm,
    borderRadius:radius.md,backgroundColor:colors.surfaceMuted,borderWidth:1,borderColor:colors.border},
  activityForm:{gap:spacing.md,padding:spacing.md,borderRadius:radius.md,
    borderWidth:1,borderColor:colors.border,backgroundColor:colors.surfaceMuted},
  availabilityTile:{flex:1,minWidth:62,gap:spacing.xs,alignItems:"center",justifyContent:"center",
    borderWidth:1,borderColor:colors.border,borderRadius:radius.md,padding:spacing.xs},
  compSection:{gap:spacing.md},
  compTabs:{gap:spacing.sm,paddingHorizontal:spacing.xs,paddingVertical:spacing.xs},
  compTab:{minHeight:49,flexDirection:"row",alignItems:"center",gap:spacing.xs,
    paddingHorizontal:spacing.md,paddingVertical:spacing.xs,borderWidth:1,
    borderColor:colors.border,borderRadius:radius.md,backgroundColor:colors.surface},
  compTabSelected:{borderColor:colors.primary,backgroundColor:colors.primarySoft},
  compCount:{minWidth:24,alignItems:"center",paddingHorizontal:spacing.xs,
    paddingVertical:spacing.xs,borderRadius:radius.pill,backgroundColor:colors.primarySoft},
  compCard:{gap:spacing.sm,padding:12},
  compSummary:{gap:spacing.sm},
  compSummaryCell:{flex:1,minWidth:0,alignItems:"center",gap:spacing.xs,
    padding:spacing.sm,borderWidth:1,borderColor:colors.border,
    backgroundColor:colors.surfaceMuted,borderRadius:radius.md},
  compItem:{gap:spacing.sm,paddingVertical:spacing.sm,
    borderTopWidth:1,borderColor:colors.border},
  compEmpty:{gap:spacing.sm,alignItems:"center",paddingVertical:spacing.lg},
  compDanger:{gap:spacing.sm,padding:spacing.md,borderRadius:radius.md,
    borderWidth:1,borderColor:colors.danger},
  item:{borderTopWidth:1,borderColor:colors.border,paddingVertical:spacing.md,gap:spacing.sm},
  flexRow:{flexDirection:"row",alignItems:"center",gap:spacing.sm,flexWrap:"wrap"},
  controls:{flexDirection:"row",flexWrap:"wrap",alignItems:"center",gap:spacing.sm},
  chip:{paddingHorizontal:spacing.md,paddingVertical:spacing.sm,borderWidth:1,borderColor:colors.border,
    borderRadius:radius.pill,backgroundColor:colors.surface,minHeight:40,justifyContent:"center"},
  chipActive:{backgroundColor:colors.primarySoft,borderColor:colors.primary},
  status:{borderRadius:radius.pill,backgroundColor:colors.primarySoft,paddingHorizontal:spacing.sm,paddingVertical:spacing.xs},
  rowCell:{flexDirection:"row",alignItems:"center",gap:spacing.md,padding:spacing.sm,minHeight:46},
});

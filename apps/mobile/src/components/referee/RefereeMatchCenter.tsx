import {useConfirmationToast} from "../../providers/ConfirmationToastProvider";
import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import {useCallback,useEffect,useRef,useState} from "react";
import {Linking,Pressable,ScrollView,StyleSheet,View} from "react-native";
import {refereeCareerApi,refereePhase2Api,type RefereeMatch,type RefereeMatchEvent,
  type RefereeMatchReport,type RefereeReportMember} from "../../lib/api";
import {useAuth} from "../../providers/AuthProvider";
import {useLocale} from "../../providers/LocaleProvider";
import {useNetwork} from "../../providers/NetworkProvider";
import {cacheRefereeMatch,clearRefereeSummaryDraftIfMatches,enqueueRefereeEvent,
  readRefereeOffline,saveRefereeSummaryDraft,
  stagedScore,syncRefereeOffline,type StagedRefereeEvent} from "../../lib/referee-offline";
import {refereeReportCanEdit,refereeReportCanSubmit,
  refereeReportNeedsChanges,refereeReportUnsavedSummary,
  refereeReportNeedsExitWarning} from "../../lib/referee-report-workflow";
import {formatRefereeScheduleParts} from "../../lib/date-time";
import {refereeOverviewRecovery} from "../../lib/referee-dashboard-safety";
import {refereeMatchEventTotals,refereeTeamRoster,
  refereeWorkspaceAllowsFinish,refereeWorkspaceTabs,type RefereeWorkspaceTab}
  from "../../lib/referee-match-center";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {Card} from "../ui/Card";
import {DataLoadingState} from "../ui/DataLoadingState";
import {TextField} from "../ui/TextField";

type Kind=RefereeMatchEvent["kind"];
const kinds:Kind[]=["GOAL","YELLOW_CARD","RED_CARD","FOUL","TIMEOUT","SUBSTITUTION","INCIDENT"];
const kindIcons:Record<Kind,keyof typeof Ionicons.glyphMap>={
  GOAL:"football-outline",YELLOW_CARD:"card-outline",RED_CARD:"card-outline",
  FOUL:"alert-circle-outline",TIMEOUT:"time-outline",
  SUBSTITUTION:"swap-horizontal-outline",INCIDENT:"document-text-outline",
};
type MatchData=Awaited<ReturnType<typeof refereePhase2Api.get>>;
function eventId(){
  // Unique correlation ID for retry-safe event insertion; not a security token.
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g,c=>{
    const r=Math.floor(Math.random()*16);return (c==="x"?r:(r&3)|8).toString(16);
  });
}
function clockText(seconds:number){const n=Math.max(0,Math.floor(seconds));
  return String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");}
export function RefereeMatchCenter({match,onClose,initialTab="scoreboard",onRiskChange}:{
  match:RefereeMatch;onClose:()=>void;initialTab?:RefereeWorkspaceTab;
  onRiskChange?:(unsafe:boolean,saving:boolean)=>void;
}){
  const {session}=useAuth(),{t,isRTL,language}=useLocale();
  const {isOnline,apiReachable,apiReconnectVersion}=useNetwork();
  const connected=isOnline&&apiReachable!==false;
  const userId=session?.user.id;
  const tr=(s:string)=>t(("rf2."+s) as never),token=session?.accessToken;
  const [data,setData]=useState<MatchData|null>(null),[loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
  const [message,setMessage]=useState<string|null>(null);
  const showConfirmation=useConfirmationToast();
  const [summary,setSummary]=useState("");
  const summaryRef=useRef("");
  const editGeneration=useRef(0);
  const [draftPersisting,setDraftPersisting]=useState(false);
  const draftWrites=useRef(0);
  const [draftError,setDraftError]=useState<string|null>(null);
  const [confirmSubmit,setConfirmSubmit]=useState(false);
  const [confirmLeave,setConfirmLeave]=useState(false);
  const [syncError,setSyncError]=useState<string|null>(null);
  const [workspaceTab,setWorkspaceTab]=useState<RefereeWorkspaceTab>(initialTab);
  const [confirmFinish,setConfirmFinish]=useState(false);
  const [eventLimit,setEventLimit]=useState(20);
  const [editingKind,setEditingKind]=useState<Kind|null>(null);
  const [side,setSide]=useState<"HOME"|"AWAY">("HOME");
  const [player,setPlayer]=useState<string|null>(null),[details,setDetails]=useState("");
  const [assistingUserId,setAssistingUserId]=useState<string|null>(null);
  const [deleteId,setDeleteId]=useState<string|null>(null),[deleteReason,setDeleteReason]=useState("");
  const [now,setNow]=useState(Date.now());
  const [pending,setPending]=useState<StagedRefereeEvent[]>([]);
  const [syncing,setSyncing]=useState(false);
  const syncRef=useRef(false);
  const actionRef=useRef<string|null>(null);
  const loadGeneration=useRef(0);
  const alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const accountScope=useRef(userId+":"+match.id+":"+token);
  accountScope.current=userId+":"+match.id+":"+token;
  const load=useCallback(async()=>{
    if(!token||!userId)return;
    const generation=++loadGeneration.current;
    const scope=userId+":"+match.id+":"+token;
    const current=()=>alive.current&&accountScope.current===scope&&loadGeneration.current===generation;
    setLoading(true);
    let cachedSnapshot:MatchData|null=null;
    let cachedSummary:string|null=null;
    try{
      const initialEditGeneration=editGeneration.current;
      const local=await readRefereeOffline(userId,match.id);
      if(!current())return;
      setPending(local.pending);
      cachedSnapshot=local.cached;
      cachedSummary=local.cached?(refereeReportCanEdit(local.cached.report)&&
        local.summaryDraft!==null&&local.summaryDraft!==undefined?
        local.summaryDraft:local.cached.report?.summary??""):null;
      // Online cache is not proof that the referee remains authorized.
      if(local.cached&&!connected){
        setData(local.cached);
        const localSummary=refereeReportCanEdit(local.cached.report)&&
          local.summaryDraft!==null&&local.summaryDraft!==undefined?
          local.summaryDraft:local.cached.report?.summary??"";
        if(initialEditGeneration===editGeneration.current){
          summaryRef.current=localSummary;setSummary(localSummary);
        }
      }
      if(!connected){
        if(!local.cached)setError(tr("offlineNoCache"));
        else setMessage(tr("offlineSnapshot"));
        return;
      }
      const value=await refereePhase2Api.get(token,match.id);
      if(!current())return;
      setData(value);
      const effectiveSummary=refereeReportCanEdit(value.report)&&
        local.summaryDraft!==null&&local.summaryDraft!==undefined?
        local.summaryDraft:value.report?.summary??"";
      // An in-progress locally typed draft must not be overwritten by refresh.
      if(draftWrites.current===0&&initialEditGeneration===editGeneration.current){
        summaryRef.current=effectiveSummary;setSummary(effectiveSummary);
      }
      setError(null);
      try{await cacheRefereeMatch(userId,match.id,value);}
      catch{setError(tr("offlineCacheWarning"));}
    }catch(e){
      if(!current())return;
      if(refereeOverviewRecovery(e)==="OFFLINE"&&cachedSnapshot){
        setData(cachedSnapshot);
        if(cachedSummary!==null&&draftWrites.current===0){
          summaryRef.current=cachedSummary;setSummary(cachedSummary);
        }
        setMessage(tr("offlineSnapshot"));
      }else{
        setData(null);
      }
      setError(e instanceof Error?e.message:tr("loadFailed"));
    }
    finally{if(current())setLoading(false);}
  },[token,userId,match.id,t,connected]);
  useEffect(()=>{void load();},[load]);
  useEffect(()=>{setBusy(false);setSyncing(false);},[userId,match.id,token]);
  const synchronize=useCallback(async()=>{
    if(!token||!userId||!connected||syncRef.current||actionRef.current)return;
    syncRef.current=true;setSyncing(true);setSyncError(null);
    const scope=userId+":"+match.id+":"+token;
    try{
      const state=await syncRefereeOffline(userId,match.id,token);
      if(!alive.current||accountScope.current!==scope)return;
      setData(state.cached);setPending(state.pending);
      setError(null);setSyncError(null);showConfirmation(tr("eventsSynced"));
    }catch(e){
      if(alive.current&&accountScope.current===scope)
        setSyncError(e instanceof Error?e.message:tr("syncFailed"));
    }finally{
      syncRef.current=false;
      if(alive.current&&accountScope.current===scope)setSyncing(false);
    }
  },[token,userId,match.id,connected,t]);
  useEffect(()=>{
    if(connected&&pending.length>0)void synchronize();
  },[connected,apiReconnectVersion,pending.length,synchronize]);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[]);
  const report=data?.report??null,clock=report?.clock??{elapsedSeconds:0,period:1,runningSince:null};
  const seconds=clock.elapsedSeconds+(clock.runningSince?
    Math.max(0,Math.floor((now-Date.parse(clock.runningSince))/1000)):0);
  const editable=!!data&&(data.match.authorized??match.authorized)&&(!report||refereeReportCanEdit(report));
  const active=!!report?.startedAt&&!report.finishedAt;
  const recording=editable&&(active||report?.status==="CHANGES_REQUESTED");
  const canStart=editable&&!report?.startedAt;
  const visibleEvents:RefereeMatchEvent[]=[
    ...(report?.events??[]),
    ...pending.filter(e=>!(report?.events??[]).some(saved=>saved.id===e.id)),
  ];
  const scores=stagedScore(visibleEvents);
  const eventTotals=refereeMatchEventTotals(visibleEvents);
  const canFinish=editable&&refereeWorkspaceAllowsFinish(report,pending.length,connected,busy);
  const summaryDirty=refereeReportUnsavedSummary(report,summary);
  const canSubmit=editable&&refereeReportCanSubmit(report,summary,pending.length,connected,busy)&&
    !syncing&&!draftPersisting&&!draftError;
  const unsafeExit=refereeReportNeedsExitWarning(
    pending.length,summaryDirty,syncing,draftPersisting);
  useEffect(()=>{onRiskChange?.(unsafeExit,draftPersisting||syncing);},
    [onRiskChange,unsafeExit,draftPersisting,syncing]);
  function requestClose(){
    if(unsafeExit){setConfirmLeave(true);return;}
    onClose();
  }
  function editSummary(value:string){
    editGeneration.current++;summaryRef.current=value;setSummary(value);setConfirmSubmit(false);
    if(!userId)return;
    const scope=accountScope.current;
    draftWrites.current++;setDraftPersisting(true);setDraftError(null);
    void saveRefereeSummaryDraft(userId,match.id,value)
      .catch(e=>{if(alive.current&&accountScope.current===scope)
        setDraftError(e instanceof Error?e.message:tr("draftSaveFailed"));})
      .finally(()=>{
        draftWrites.current=Math.max(0,draftWrites.current-1);
        if(alive.current&&accountScope.current===scope&&draftWrites.current===0)
          setDraftPersisting(false);
      });
  }
  const fouls=(s:"HOME"|"AWAY")=>visibleEvents.filter(e=>
    e.kind==="FOUL"&&e.side===s&&e.period===clock.period).length;
  const repeatCautions=visibleEvents.filter(e=>e.kind==="YELLOW_CARD"&&e.playerUserId)
    .reduce<Record<string,number>>((acc,e)=>({...acc,[e.playerUserId!]:
      (acc[e.playerUserId!]??0)+1}),{});
  const secondCaution=Object.entries(repeatCautions).some(([,count])=>count>=2);
  async function perform(fn:()=>Promise<{report:RefereeMatchReport}>){
    if(busy||!token||!editable||actionRef.current||syncRef.current)return;
    if(!connected||pending.length>0){setError(tr("syncBeforeChanges"));return;}
    const scope=accountScope.current;
    actionRef.current=scope;loadGeneration.current++;setLoading(false);
    setBusy(true);setError(null);setMessage(null);
    try{const result=await fn();
      if(!alive.current||accountScope.current!==scope)return false;
      setData(previous=>previous?{...previous,report:result.report}:previous);
      if(userId&&data){
        try{await cacheRefereeMatch(userId,match.id,{...data,report:result.report});}
        catch(e){if(alive.current&&accountScope.current===scope)setError(tr("offlineCacheWarning"));}
      }
      if(!alive.current||accountScope.current!==scope)return false;
      if(summaryRef.current===report?.summary){
        summaryRef.current=result.report.summary;setSummary(result.report.summary);
      }
      showConfirmation(tr("saved"));return true;}
    catch(e){if(alive.current&&accountScope.current===scope)setError(e instanceof Error?e.message:tr("actionFailed"));return false;}
    finally{if(actionRef.current===scope)actionRef.current=null;if(alive.current&&accountScope.current===scope)setBusy(false);}
  }
  async function addOfflineSafeEvent(){
    if(!userId||!token||!editingKind||busy||actionRef.current||syncRef.current||!recording)return;
    const scope=accountScope.current;
    actionRef.current=scope;loadGeneration.current++;setLoading(false);
    setBusy(true);setError(null);
    const event:StagedRefereeEvent={
      id:eventId(),kind:editingKind,side:editingKind==="INCIDENT"?null:side,
      playerUserId:editingKind==="INCIDENT"?null:player,
      assistingUserId:editingKind==="GOAL"&&assistingUserId!==player?assistingUserId:null,
      period:clock.period,details,elapsedSeconds:seconds,
    };
    try{
      const state=await enqueueRefereeEvent(userId,match.id,event);
      if(!alive.current||accountScope.current!==scope)return;
      setPending(state.pending);setEditingKind(null);showConfirmation(tr("eventSavedLocally"));
      if(connected){
        const flushed=await syncRefereeOffline(userId,match.id,token);
        if(!alive.current||accountScope.current!==scope)return;
        setData(flushed.cached);setPending(flushed.pending);showConfirmation(tr("eventsSynced"));
      }
    }catch(e){
      // The durable queue remains intact after any transient or server failure.
      if(alive.current&&accountScope.current===scope)setError(e instanceof Error?e.message:tr("syncFailed"));
    }finally{if(actionRef.current===scope)actionRef.current=null;if(alive.current&&accountScope.current===scope)setBusy(false);}
  }
  async function downloadPdf(){
    if(!token||!connected)return;
    setBusy(true);setError(null);
    try{
      const {token:ticket}=await refereeCareerApi.pdfTicket(token,match.id);
      await Linking.openURL(refereeCareerApi.pdfUrl(ticket));
    }catch(e){setError(e instanceof Error?e.message:tr("pdfError"));}
    finally{setBusy(false);}
  }
  const roster=data?.roster??[];
  const selectedTeam=side==="HOME"?data?.match.homeTeamId:data?.match.awayTeamId;
  const players=refereeTeamRoster(roster,selectedTeam??null);
  const homePlayers=refereeTeamRoster(roster,data?.match.homeTeamId??null);
  const awayPlayers=refereeTeamRoster(roster,data?.match.awayTeamId??null);
  const allowsPlayer=editingKind==="GOAL"||editingKind==="YELLOW_CARD"||
    editingKind==="RED_CARD"||editingKind==="SUBSTITUTION";
  const status=report?.status??"DRAFT";
  return <View style={{gap:spacing.md}}>
    <Button variant="secondary" label={tr("back")} onPress={requestClose}/>
    {confirmLeave?<Card testID="referee-safe-leave" style={styles.safetyCard}>
      <AppText weight="bold">{tr("safeLeaveTitle")}</AppText>
      <AppText variant="caption" muted>{tr("safeLeaveBody")}</AppText>
      <View style={styles.actions}>
        <Button label={tr("keepEditing")} onPress={()=>setConfirmLeave(false)}/>
        <Button label={tr("leaveAnyway")} variant="secondary"
          disabled={draftPersisting||syncing}
          onPress={()=>{setConfirmLeave(false);onClose();}}/>
      </View>
    </Card>:null}
    <Card style={{gap:spacing.sm}}>
      <AppText variant="caption" muted>{match.competitionName} · {match.venueName}</AppText>
      <View style={[styles.scoreRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <View style={{flex:1}}><AppText weight="bold">{match.homeTeamName}</AppText></View>
        <AppText variant="title" weight="bold" forceLtr>
          {scores.homeScore}  :  {scores.awayScore}
        </AppText>
        <View style={{flex:1}}><AppText weight="bold" style={{textAlign:"right"}}>{match.awayTeamName}</AppText></View>
      </View>
      <View style={styles.clockRow}>
        <Ionicons name="timer-outline" size={26} color={colors.primary}/>
        <AppText variant="title" weight="bold" forceLtr>{clockText(seconds)}</AppText>
        <AppText variant="caption" muted>{tr("period")} {clock.period} · {data?.match.durationMinutes??match.durationMinutes} {tr("minutes")}</AppText>
      </View>
      <AppText variant="caption" muted>{tr("foulCount")}: {match.homeTeamName} {fouls("HOME")} · {match.awayTeamName} {fouls("AWAY")}</AppText>
      {(fouls("HOME")>=5||fouls("AWAY")>=5)?
        <AppText variant="caption" style={{color:colors.warning}}>{tr("foulWarning")}</AppText>:null}
      {secondCaution?<AppText variant="caption" style={{color:colors.warning}}>{tr("secondCaution")}</AppText>:null}
      <AppText variant="caption" muted>{tr("reportStatus")}: {tr("status."+status)}</AppText>
      {report?.feedback?<AppText variant="caption" style={{color:colors.warning}}>
        {tr("reviewFeedback")}: {report.feedback}</AppText>:null}
    </Card>
    <Card testID="referee-workspace-tabs" style={styles.workspaceCard}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.workspaceTabs,
          {flexDirection:isRTL?"row-reverse":"row"}]}>
        {refereeWorkspaceTabs.map(tab=><Pressable
          key={tab} testID={"referee-workspace-"+tab}
          accessibilityRole="tab"
          accessibilityState={{selected:workspaceTab===tab}}
          style={[styles.workspaceTab,workspaceTab===tab&&styles.workspaceTabActive]}
          onPress={()=>{setWorkspaceTab(tab);setEditingKind(null);setConfirmFinish(false);
            setDeleteId(null);setDeleteReason("");}}>
          <Ionicons name={tab==="scoreboard"?"timer-outline":tab==="events"?"list-outline":
            tab==="teams"?"people-outline":"document-text-outline"} size={20}
            color={workspaceTab===tab?colors.primary:colors.textMuted}/>
          <AppText weight="semibold" variant="caption"
            style={workspaceTab===tab?{color:colors.primary}:undefined}>
            {tr("workspace."+tab)}
          </AppText>
        </Pressable>)}
      </ScrollView>
    </Card>
    {(pending.length>0||!connected||syncError)?<Card testID="referee-offline-recovery"
      style={styles.safetyCard}>
      <View style={styles.syncHeader}>
        <Ionicons name={connected?"cloud-upload-outline":"cloud-offline-outline"}
          size={22} color={colors.primary}/>
        <AppText weight="semibold" style={{flex:1,color:colors.primary}}>
          {connected?tr("pendingCount")+": "+pending.length:tr("offlineMode")}
        </AppText>
      </View>
      <AppText variant="caption" muted>{tr("offlineHint")}</AppText>
      {syncError?<AppText style={{color:colors.danger}}>{syncError}</AppText>:null}
      {pending.length>0?<View style={styles.actions}>
        <Button label={syncing?tr("syncing"):tr("syncNow")} variant="secondary"
          disabled={!connected||busy||syncing} loading={syncing}
          onPress={()=>void synchronize()}/>
        <Button label={tr("reviewQueuedEvents")} variant="secondary"
          onPress={()=>setWorkspaceTab("events")}/>
      </View>:null}
      <AppText variant="caption" muted>{tr("pendingPreserved")}</AppText>
    </Card>:null}
    {error?<Card><AppText style={{color:colors.danger}}>{error}</AppText>
      <Button label={tr("retry")} variant="secondary" onPress={()=>void load()}/></Card>:null}
    {message?<AppText variant="caption" style={{color:colors.success}}>{message}</AppText>:null}
    {loading?<DataLoadingState variant="dashboard" minHeight={260}/>:data?<>
      {workspaceTab==="scoreboard"&&canStart?<Card style={{gap:spacing.md}}>
        <AppText variant="bodyLarge" weight="bold">{tr("checklist")}</AppText>
        {(["homePresent","awayPresent","rosterChecked","venueReady"] as const).map(key=>{
          const checks=report?.checks??{homePresent:false,awayPresent:false,rosterChecked:false,venueReady:false};
          return <Pressable key={key} accessibilityRole="checkbox"
            accessibilityState={{checked:checks[key],disabled:busy}}
            style={styles.checkRow}
            onPress={()=>void perform(()=>refereePhase2Api.update(token!,match.id,
              {revision:report?.revision??0,checks:{...checks,[key]:!checks[key]}}))}>
            <Ionicons name={checks[key]?"checkbox":"square-outline"} size={24} color={colors.primary}/>
            <AppText>{tr("checks."+key)}</AppText>
          </Pressable>;
        })}
        <Button label={tr("startMatch")} disabled={busy||!connected||pending.length>0||!report||
          !Object.values(report.checks).every(Boolean)}
          onPress={()=>void perform(()=>refereePhase2Api.clock(token!,match.id,"START",report!.revision))}/>
      </Card>:null}
      {workspaceTab==="scoreboard"&&active?<Card style={{gap:spacing.sm}}>
        <AppText variant="bodyLarge" weight="bold">{tr("clockControls")}</AppText>
        <View style={styles.actions}>
          <Button label={clock.runningSince?tr("pause"):tr("resume")} disabled={busy||!connected||pending.length>0}
            onPress={()=>void perform(()=>refereePhase2Api.clock(token!,match.id,
              clock.runningSince?"PAUSE":"RESUME",report!.revision))}/>
          {clock.period===1?<Button label={tr("secondPeriod")} variant="secondary"
            disabled={busy||!connected||pending.length>0||!!clock.runningSince} onPress={()=>void perform(()=>
              refereePhase2Api.clock(token!,match.id,"NEXT_PERIOD",report!.revision))}/>:null}
          <Button label={tr("finishMatch")} variant="danger" disabled={!canFinish}
            onPress={()=>setConfirmFinish(true)}/>
        </View>
        {clock.period===1?<AppText variant="caption" muted>
          {tr("finishAfterSecondPeriod")}</AppText>:null}
        {confirmFinish?<Card testID="referee-finish-confirmation" style={styles.confirmation}>
          <AppText weight="bold" variant="bodyLarge">{tr("confirmFinishTitle")}</AppText>
          <AppText variant="caption" muted>{tr("confirmFinishBody")}</AppText>
          <AppText weight="bold" forceLtr>
            {match.homeTeamName} {scores.homeScore} : {scores.awayScore} {match.awayTeamName}
          </AppText>
          <View style={styles.actions}>
            <Button label={tr("confirmFinish")} variant="danger" disabled={!canFinish}
              onPress={()=>{setConfirmFinish(false);
                void (async()=>{
                  const saved=await perform(()=>refereePhase2Api.clock(token!,match.id,"FINISH",report!.revision));
                  if(saved)setWorkspaceTab("report");
                })();}}/>
            <Button label={tr("cancel")} variant="secondary" onPress={()=>setConfirmFinish(false)}/>
          </View>
        </Card>:null}
      </Card>:null}
      {workspaceTab==="teams"?<Card testID="referee-workspace-teams"
        style={{gap:spacing.md}}>
        <AppText variant="bodyLarge" weight="bold">{tr("teamsTitle")}</AppText>
        <AppText variant="caption" muted>{tr("teamsHint")}</AppText>
        {([["HOME",match.homeTeamName,homePlayers],
            ["AWAY",match.awayTeamName,awayPlayers]] as const)
          .map(([team,teamName,members])=><View key={team}
          style={styles.teamGroup}>
          <View style={[styles.teamHeader,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <AppText weight="bold" style={{flex:1}}>{teamName}</AppText>
            <AppText variant="caption" muted>
              {tr("rosterCount")}: {members.length}</AppText>
          </View>
          {!members.length?<AppText muted>{tr("rosterEmpty")}</AppText>:null}
          {members.map(member=><View key={team+":"+member.userId}
            style={[styles.rosterRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <AppText weight="semibold" style={styles.shirtLabel}>
              {member.shirtNumber??"–"}</AppText>
            <AppText style={{flex:1}}>{member.name}</AppText>
          </View>)}
        </View>)}
      </Card>:null}
      {workspaceTab==="events"&&recording?<Card style={{gap:spacing.md}}>
        <AppText variant="bodyLarge" weight="bold">{tr("recordEvent")}</AppText>
        <View style={styles.kindGrid}>{kinds.map(kind=><Pressable
          key={kind} testID={"referee-event-"+kind}
          accessibilityRole="button" accessibilityState={{selected:editingKind===kind}}
          onPress={()=>{setEditingKind(kind);setPlayer(null);setAssistingUserId(null);setDetails("");}}
          style={[styles.kind,editingKind===kind&&styles.kindActive]}>
          <Ionicons name={kindIcons[kind]} size={21} color={kind==="RED_CARD"?colors.danger:
            kind==="YELLOW_CARD"?colors.warning:colors.primary}/>
          <AppText variant="caption" weight="semibold">{tr("kind."+kind)}</AppText>
        </Pressable>)}</View>
        {editingKind?<View style={{gap:spacing.sm}}>
          <AppText weight="semibold">{tr("chooseTeam")}</AppText>
          <View style={styles.actions}>
            {(["HOME","AWAY"] as const).map(choice=><Button key={choice}
              label={choice==="HOME"?match.homeTeamName:match.awayTeamName}
              variant={side===choice?"primary":"secondary"}
              onPress={()=>{setSide(choice);setPlayer(null);setAssistingUserId(null);}}/>)}
          </View>
          {allowsPlayer?<><AppText variant="caption" muted>{tr("optionalPlayer")}</AppText>
            <ScrollView style={{maxHeight:180}}>
              <View style={styles.actions}>
                <Button label={tr("unassignedPlayer")} variant={player===null?"primary":"secondary"}
                  onPress={()=>setPlayer(null)}/>
                {players.map(p=><Button key={p.userId} label={p.name+(p.shirtNumber?" #"+p.shirtNumber:"")}
                  variant={player===p.userId?"primary":"secondary"}
                  onPress={()=>setPlayer(p.userId)}/>)}
              </View>
            </ScrollView></>:null}
          {editingKind==="GOAL"&&players.length>0?<View style={{gap:spacing.xs}}>
            <AppText variant="caption" muted>{tr("optionalAssister")}</AppText>
            <ScrollView style={{maxHeight:130}}><View style={styles.actions}>
              <Button label={tr("unassignedPlayer")} variant={assistingUserId===null?"primary":"secondary"}
                onPress={()=>setAssistingUserId(null)}/>
              {players.filter(p=>p.userId!==player).map(p=><Button key={p.userId}
                label={p.name} variant={assistingUserId===p.userId?"primary":"secondary"}
                onPress={()=>setAssistingUserId(p.userId)}/>)}
            </View></ScrollView>
          </View>:null}
          <TextField label={tr("eventDetails")} value={details} onChangeText={setDetails} maxLength={400}/>
          <View style={styles.actions}>
            <Button label={tr("addEvent")} disabled={busy} onPress={()=>void addOfflineSafeEvent()}/>
            <Button label={tr("cancel")} variant="secondary" onPress={()=>setEditingKind(null)}/>
          </View>
        </View>:null}
      </Card>:null}
      {workspaceTab==="events"?<Card testID="referee-workspace-events" style={{gap:spacing.sm}}>
        <AppText variant="bodyLarge" weight="bold">{tr("timeline")}</AppText>
        <AppText variant="caption" muted>
          {tr("eventCount")}: {visibleEvents.length} · {tr("kind.GOAL")}: {eventTotals.GOAL}
          {" · "}{tr("kind.FOUL")}: {eventTotals.FOUL}
        </AppText>
        {!visibleEvents.length?<AppText muted>{tr("noEvents")}</AppText>:null}
        {visibleEvents.slice().reverse().slice(0,eventLimit).map(event=><View key={event.id} style={styles.event}>
          <View style={{flex:1}}>
            <AppText weight="semibold">{tr("kind."+event.kind)} · {event.side?tr("side."+event.side):""}</AppText>
            <AppText variant="caption" muted>{tr("period")} {event.period} · {clockText(event.elapsedSeconds)}</AppText>
            {event.details?<AppText variant="caption" muted>{event.details}</AppText>:null}
            {pending.some(e=>e.id===event.id)?<AppText variant="caption"
              style={{color:colors.primary}}>{tr("unsyncedEvent")}</AppText>:null}
            {event.playerUserId?<AppText variant="caption" muted>
              {roster.find(p=>p.userId===event.playerUserId)?.name??event.playerUserId}</AppText>:null}
            {event.assistingUserId?<AppText variant="caption" muted>
              {tr("assist")}: {roster.find(p=>p.userId===event.assistingUserId)?.name??event.assistingUserId}
            </AppText>:null}
          </View>
          {recording&&connected&&pending.length===0?<Button label={tr("correctEvent")} variant="secondary"
            onPress={()=>{setDeleteId(event.id);setDeleteReason("");}}/>:null}
        </View>)}
        {visibleEvents.length>eventLimit?<Button
          variant="secondary" testID="referee-workspace-more-events"
          label={tr("showMoreEvents")} onPress={()=>setEventLimit(value=>value+20)}/>:null}
        {deleteId?<View style={{gap:spacing.sm}}>
          <TextField label={tr("correctionReason")} value={deleteReason}
            onChangeText={setDeleteReason} maxLength={400}/>
          <View style={styles.actions}>
            <Button label={tr("confirmCorrection")} variant="danger"
              disabled={busy||deleteReason.trim().length<3}
              onPress={()=>void (async()=>{
                const removed=await perform(()=>refereePhase2Api.removeEvent(token!,match.id,deleteId,report!.revision,deleteReason));
                if(removed){setDeleteId(null);setDeleteReason("");}
              })()}/>
            <Button label={tr("cancel")} variant="secondary" onPress={()=>setDeleteId(null)}/>
          </View>
        </View>:null}
      </Card>:null}
      {workspaceTab==="report"&&!report?.finishedAt?<Card testID="referee-report-not-ready">
        <AppText variant="bodyLarge" weight="bold">{tr("officialReport")}</AppText>
        <AppText muted>{tr("reportNotReady")}</AppText>
        <Button variant="secondary" label={tr("workspace.scoreboard")}
          onPress={()=>setWorkspaceTab("scoreboard")}/>
      </Card>:null}
      {workspaceTab==="report"&&report?.finishedAt?<Card
        testID="referee-report-workflow" style={{gap:spacing.md}}>
        <AppText variant="bodyLarge" weight="bold">{tr("officialReport")}</AppText>
        <View style={styles.reportStatus}>
          <Ionicons name={report.status==="APPROVED"?"checkmark-circle-outline":
            report.status==="CHANGES_REQUESTED"?"alert-circle-outline":
            "document-text-outline"} size={22} color={report.status==="CHANGES_REQUESTED"?
            colors.danger:colors.primary}/>
          <AppText weight="semibold" style={{flex:1}}>
            {tr("reportStatus")}: {tr("status."+report.status)}
          </AppText>
        </View>
        {report.submittedAt?<AppText variant="caption" muted>
          {tr("reportSubmittedAt")}: {formatRefereeScheduleParts(report.submittedAt,language).date}
          {" · "}{formatRefereeScheduleParts(report.submittedAt,language).time}</AppText>:null}
        {report.reviewedAt?<AppText variant="caption" muted>
          {tr("reportReviewedAt")}: {formatRefereeScheduleParts(report.reviewedAt,language).date}
          {" · "}{formatRefereeScheduleParts(report.reviewedAt,language).time}</AppText>:null}
        {refereeReportNeedsChanges(report)?<View style={styles.returnedReport}>
          <AppText weight="bold" style={{color:colors.danger}}>
            {tr("correctionsRequired")}</AppText>
          <AppText>{report.feedback||tr("correctionsNoReason")}</AppText>
          <AppText variant="caption" muted>{tr("correctionInstructions")}</AppText>
          <Button variant="secondary" label={tr("workspace.events")}
            onPress={()=>setWorkspaceTab("events")}/>
        </View>:null}
        <AppText weight="semibold">{tr("finalScore")}: {scores.homeScore} – {scores.awayScore}</AppText>
        <AppText variant="caption" muted>{tr("eventCount")}: {visibleEvents.length}</AppText>
        <TextField label={tr("summary")} multiline value={summary}
          editable={editable&&!busy} maxLength={2000} onChangeText={editSummary}/>
        {editable&&summaryDirty?<AppText variant="caption"
          style={{color:colors.warning}}>{tr("unsavedOfficialSummary")}</AppText>:null}
        {editable&&draftPersisting?<AppText variant="caption" muted>
          {tr("draftSaving")}</AppText>:null}
        {editable&&!draftPersisting&&!draftError&&summaryDirty?
          <AppText variant="caption" muted>{tr("draftSavedLocally")}</AppText>:null}
        {draftError?<AppText style={{color:colors.danger}}>
          {tr("draftSaveFailed")}: {draftError}</AppText>:null}
        {editable?<Button label={tr("saveSummary")} variant="secondary"
          disabled={busy||!connected||pending.length>0||syncing||
            draftPersisting||!!draftError||!summaryDirty}
          onPress={()=>void (async()=>{
            const saved=summary;
            const ok=await perform(()=>refereePhase2Api.update(token!,match.id,
              {revision:report.revision,summary:saved}));
            if(ok&&userId){
              try{await clearRefereeSummaryDraftIfMatches(userId,match.id,saved);}
              catch{setError(tr("offlineCacheWarning"));}
            }
          })()}/>:null}
        {editable?<Button label={tr("submitReport")} disabled={!canSubmit}
          onPress={()=>setConfirmSubmit(true)}/>:null}
        {editable&&summaryDirty?<AppText variant="caption" muted>
          {tr("saveBeforeSubmit")}</AppText>:null}
        {confirmSubmit&&editable?<Card testID="referee-submit-confirmation"
          style={styles.confirmation}>
          <AppText weight="bold" variant="bodyLarge">{tr("submitConfirmTitle")}</AppText>
          <AppText variant="caption" muted>{tr("submitConfirmDescription")}</AppText>
          <AppText weight="semibold">{match.homeTeamName} {scores.homeScore} :
            {scores.awayScore} {match.awayTeamName}</AppText>
          <View style={styles.actions}>
            <Button label={tr("confirmSubmit")} disabled={!canSubmit}
              onPress={()=>void (async()=>{
                const ok=await perform(()=>refereePhase2Api.submit(token!,match.id,report.revision));
                if(ok)setConfirmSubmit(false);
              })()}/>
            <Button variant="secondary" label={tr("cancel")}
              onPress={()=>setConfirmSubmit(false)}/>
          </View>
        </Card>:null}
        {!editable?<AppText variant="caption" muted>{report.status==="APPROVED"?
          tr("reportApproved"):tr("waitingReview")}</AppText>:null}
        {report.status==="APPROVED"?<Button variant="secondary" label={tr("downloadPdf")}
          disabled={busy||!connected} onPress={()=>void downloadPdf()}/>:null}
        {editable&&connected?<Button label={tr("refreshReport")} variant="ghost"
          disabled={busy||draftPersisting} onPress={()=>void load()}/>:null}
      </Card>:null}
    </>:null}
  </View>;
}
const styles=StyleSheet.create({
  safetyCard:{gap:spacing.md,borderColor:colors.warning},
  syncHeader:{flexDirection:"row",alignItems:"center",gap:spacing.sm},
  reportStatus:{flexDirection:"row",alignItems:"center",gap:spacing.sm,
    padding:spacing.md,backgroundColor:colors.primarySoft,borderRadius:radius.md},
  returnedReport:{gap:spacing.sm,borderWidth:1,borderColor:colors.danger,
    backgroundColor:colors.surfaceMuted,borderRadius:radius.md,padding:spacing.md},
  workspaceCard:{paddingHorizontal:spacing.xs,paddingVertical:spacing.xs},
  workspaceTabs:{gap:spacing.xs,alignItems:"center"},
  workspaceTab:{minWidth:110,minHeight:46,alignItems:"center",justifyContent:"center",
    gap:spacing.xs,paddingHorizontal:spacing.sm,paddingVertical:spacing.sm,
    borderBottomWidth:3,borderBottomColor:"transparent",borderRadius:radius.sm},
  workspaceTabActive:{backgroundColor:colors.primarySoft,borderBottomColor:colors.primary},
  confirmation:{gap:spacing.md,backgroundColor:colors.primarySoft,borderColor:colors.danger},
  teamGroup:{gap:spacing.sm,paddingVertical:spacing.sm},
  teamHeader:{alignItems:"center",gap:spacing.sm,borderBottomWidth:1,
    borderBottomColor:colors.border,paddingBottom:spacing.sm},
  rosterRow:{alignItems:"center",gap:spacing.md,paddingVertical:spacing.xs},
  shirtLabel:{width:42,textAlign:"center",backgroundColor:colors.primarySoft,
    borderRadius:radius.sm,paddingVertical:spacing.sm,color:colors.primary},
  scoreRow:{alignItems:"center",gap:spacing.sm},
  clockRow:{flexDirection:"row",gap:spacing.md,alignItems:"center",flexWrap:"wrap"},
  actions:{flexDirection:"row",flexWrap:"wrap",alignItems:"center",gap:spacing.sm},
  kindGrid:{flexDirection:"row",flexWrap:"wrap",gap:spacing.sm},
  kind:{width:"48%",minHeight:68,justifyContent:"center",alignItems:"center",
    gap:spacing.xs,borderWidth:1,borderColor:colors.border,borderRadius:radius.md,
    backgroundColor:colors.surface,padding:spacing.sm},
  kindActive:{backgroundColor:colors.primarySoft,borderColor:colors.primary},
  checkRow:{flexDirection:"row",alignItems:"center",gap:spacing.sm,minHeight:48,
    borderBottomWidth:1,borderBottomColor:colors.border},
  event:{flexDirection:"row",alignItems:"center",gap:spacing.sm,
    borderBottomWidth:1,borderBottomColor:colors.border,paddingVertical:spacing.sm},
});

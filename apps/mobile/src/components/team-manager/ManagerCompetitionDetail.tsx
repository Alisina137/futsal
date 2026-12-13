import Ionicons from "@expo/vector-icons/Ionicons";
import {colors} from "@leaguekick/design-tokens";
import type {CompetitionDto,CompetitionParticipationDto,TeamDto} from "@leaguekick/contracts";
import {router,useFocusEffect} from "expo-router";
import {useCallback,useEffect,useRef,useState} from "react";
import {Alert,Image,Pressable,View,useWindowDimensions} from "react-native";
import {ApiRequestError,competitionApi,teamApi,teamManagerApi,teamOperationsApi,resolveMediaImageUrl,type TeamOperations,type TeamOpsCompetition} from "../../lib/api";
import {competitionRosterEligibility,managerRosterEditable,registrationAvailability,rosterDeadline,rosterSelectionChanged,validCompetitionRoster} from "../../lib/team-manager-competitions";
import {rosterScopeAllowed} from "../../lib/team-manager-roster";
import {formatCompetitionDateTime} from "../../lib/date-time";
import {smartBack} from "../../lib/smart-back";
import {useSmartBackGuard} from "../../hooks/useSmartBackGuard";
import {useAuth} from "../../providers/AuthProvider";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {Card} from "../ui/Card";
import {Screen} from "../ui/Screen";
import {DataLoadingState} from "../ui/DataLoadingState";
import {CompactActionButton,CompactActionEditor,CompactActionHeader} from "../ui/CompactActionEditor";
import {CompetitionProfileSections,type CompetitionProfileTab} from "../competition/CompetitionProfileSections";
import {emptyCompetitionMatchPreferences,type CompetitionMatchPreferences} from "../../lib/competition-detail-match-filters";
import {CompetitionRosterFields} from "./CompetitionRosterFields";
type Tab="HOME"|"MATCHES"|"STANDINGS"|"ABOUT";
type Snapshot={team:TeamDto;ops:TeamOperations;publicCompetition:CompetitionDto|null;participation:CompetitionParticipationDto|null;participationReady:boolean;canWrite:boolean};
const tabs:Tab[]=["HOME","MATCHES","STANDINGS","ABOUT"];
export function ManagerCompetitionDetail({competitionId,teamId,initialRoster=false}:{competitionId:string;teamId:string;initialRoster?:boolean}){
 const {session}=useAuth(),{t,isRTL,language}=useLocale(),{fontScale}=useWindowDimensions();
 const token=session?.accessToken,actor=session?.user.id??"",roleKey=session?.user.roles.slice().sort().join(",")??"";
 const permitted=!!token&&roleKey.split(",").includes("TEAM_MANAGER")&&!!teamId&&!!competitionId;
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState<string|null>(null),[actionError,setActionError]=useState<string|null>(null),[note,setNote]=useState<string|null>(null),[retry,setRetry]=useState(0);
 const [tab,setTab]=useState<Tab>("HOME"),[prefs,setPrefs]=useState<CompetitionMatchPreferences>(()=>({...emptyCompetitionMatchPreferences,teamId}));
 const [rosterOpen,setRosterOpen]=useState(false),[ids,setIds]=useState<string[]>([]),[busy,setBusy]=useState(false);
 const [clock,setClock]=useState(()=>Date.now());useEffect(()=>{const timer=setInterval(()=>setClock(Date.now()),15000);return()=>clearInterval(timer);},[]);
 const request=useRef(0),lock=useRef(false),initialHandled=useRef(false);
 useFocusEffect(useCallback(()=>{
  const current=++request.current;setLoading(true);setSnapshot(null);setError(null);setBusy(lock.current);
  if(!token||!permitted){setLoading(false);setError(t("tm94.managerOnly"));return()=>{request.current++;};}
  void Promise.all([teamApi.roster(token,teamId),teamManagerApi.overview(token,teamId),teamOperationsApi.list(token,teamId),Promise.allSettled([competitionApi.get(competitionId),competitionApi.myParticipations(token,competitionId)])]).then(([r,o,ops,results])=>{
   if(request.current!==current)return;
   if(!rosterScopeAllowed(r.team,teamId,actor,roleKey.split(","))){setError(t("tm94.managerOnly"));return;}
   const publicResult=results[0],privateResult=results[1];
   const pub=publicResult?.status==="fulfilled"&&publicResult.value.competition.id===competitionId&&publicResult.value.competition.published?publicResult.value.competition:null;
   const local=ops.competitions.find(c=>c.id===competitionId);
   if(!local&&!pub){setError(t("tm2.loadFailed"));return;}
   const participation=privateResult?.status==="fulfilled"?privateResult.value.participations.find(p=>p.teamId===teamId&&p.competitionId===competitionId&&p.isManager)??null:null;
   setSnapshot({team:r.team,ops,publicCompetition:pub,participation,participationReady:privateResult?.status==="fulfilled",canWrite:o.canWrite===true});
   if(initialRoster&&!initialHandled.current&&local?.registrationStatus==="ACCEPTED"){initialHandled.current=true;setIds(local.rosterUserIds);setRosterOpen(true);}
  }).catch(cause=>{if(request.current===current)setError(cause instanceof ApiRequestError?cause.message:t("tm2.loadFailed"));}).finally(()=>{if(request.current===current)setLoading(false);});
  return()=>{request.current++;};
 },[token,actor,roleKey,permitted,competitionId,teamId,retry,t,initialRoster]));
 const local=snapshot?.ops.competitions.find(c=>c.id===competitionId),pub=snapshot?.publicCompetition;
 const canWrite=!!snapshot&&permitted&&snapshot.canWrite&&!loading;
 const eligible=competitionRosterEligibility(snapshot?.team.members??[],snapshot?.ops.activeMemberIds);
 const editable=!!local&&Array.isArray(snapshot?.ops.activeMemberIds)&&managerRosterEditable(local,canWrite,clock);
 const dirty=rosterOpen&&!!local&&rosterSelectionChanged(local.rosterUserIds,ids);
 useSmartBackGuard(dirty,busy);
 const closeRoster=()=>{if(lock.current)return;const close=()=>{setRosterOpen(false);setActionError(null);};if(dirty)Alert.alert(t("phase88.discardTitle"),t("phase88.discardBody"),[{text:t("phase88.keepEditing"),style:"cancel"},{text:t("phase88.discard"),style:"destructive",onPress:close}]);else close();};
 const openRoster=()=>{if(local?.registrationStatus!=="ACCEPTED")return;setIds(local.rosterUserIds);setActionError(null);setRosterOpen(true);};
 const execute=async(action:()=>Promise<unknown>,after?:()=>void)=>{
  if(!canWrite||lock.current||!token)return;
  const current=request.current;lock.current=true;setBusy(true);setActionError(null);setNote(null);
  try{await action();if(request.current!==current)return;after?.();setNote(t("tm2.saved"));setRetry(n=>n+1);}
  catch(cause){if(request.current===current)setActionError(cause instanceof ApiRequestError?cause.message:t("tm2.actionFailed"));}
  finally{lock.current=false;setBusy(false);}
 };
 const confirm=(title:string,action:()=>Promise<unknown>,destructive=false,detail="")=>Alert.alert(title,(pub?.name??local?.name??"")+" · "+(snapshot?.team.name??"")+(detail?"\n"+detail:""),[{text:t("common.cancel"),style:"cancel"},{text:title,style:destructive?"destructive":"default",onPress:()=>void execute(action)}]);
 const row=isRTL?"row-reverse" as const:"row" as const;
 const header=<CompactActionHeader title={t("tm95b.competitionDetails")} busy={busy} onClose={()=>smartBack()}/>;
 if(loading||!snapshot||!token||(!pub&&!local))return <Screen compact fixedContent={header}>{loading?<DataLoadingState variant="detail" minHeight={240}/>:<Card><AppText accessibilityRole="alert">{error??t("tm2.loadFailed")}</AppText><CompactActionButton label={t("common.retry")} variant="secondary" onPress={()=>setRetry(n=>n+1)}/></Card>}</Screen>;
 const title=pub?.name??local?.name??"",logo=resolveMediaImageUrl(pub?.logoUrl??local?.logoUrl);
 const standing=pub?.standings.find(s=>s.teamId===teamId);
 const next=snapshot.ops.matches.filter(m=>m.competitionId===competitionId&&m.status==="SCHEDULED"&&m.startsAt&&Date.parse(m.startsAt)>Date.now()).sort((a,b)=>(a.startsAt??"").localeCompare(b.startsAt??""))[0];
 const date=(v:string|null|undefined)=>v?formatCompetitionDateTime(v,language):t("tm2.unscheduled");
 const stat=(label:string,value:string|number)=><View key={label} style={{flex:1,minWidth:0,alignItems:"center",gap:2}}><AppText weight="semibold" forceLtr style={{fontSize:17,color:colors.primary}}>{value}</AppText><AppText variant="caption" muted style={{textAlign:"center"}}>{label}</AppText></View>;
 const info=(label:string,value:string)=><View key={label} style={{flexDirection:row,alignItems:"center",justifyContent:"space-between",gap:8}}><AppText variant="caption" muted style={{flex:1}}>{label}</AppText><AppText weight="medium" style={{fontSize:12,lineHeight:17,flex:1,textAlign:isRTL?"left":"right"}}>{value}</AppText></View>;
 const part=snapshot.participation;
 const available=!!pub&&registrationAvailability({...pub,acceptedTeams:pub.teams.filter(p=>p.status==="ACCEPTED").length},clock);
 const accepted=local?.registrationStatus==="ACCEPTED";
 return <Screen compact fixedContent={header} testID="tm95b-competition-detail" restoreScrollKey={teamId+":competition:"+competitionId+":"+tab} restoreScrollReady={!loading}>
  <Card style={{padding:10,gap:8,borderRadius:8}}>
   <View style={{flexDirection:row,alignItems:"center",gap:8}}>
    {logo?<Image source={{uri:logo}} style={{width:40,height:40,borderRadius:8}}/>:<View style={{width:40,height:40,borderRadius:8,backgroundColor:colors.primarySoft,alignItems:"center",justifyContent:"center"}}><Ionicons name="trophy-outline" size={20} color={colors.primary}/></View>}
    <View style={{flex:1,minWidth:0,gap:2}}><AppText weight="semibold" style={{fontSize:15,lineHeight:20}}>{title}</AppText><AppText variant="caption" muted>{t(`competition.format.${pub?.format??local?.format}` as never)} · {pub?.venueName??local?.venueName}</AppText><AppText variant="caption" style={{color:colors.primary}}>{t(`competition.status.${pub?.status??local?.status}` as never)}</AppText></View>
    {pub?<Pressable accessibilityRole="button" accessibilityLabel={t("tm95b.publicProfile")} onPress={()=>router.push({pathname:"/competitions/[competitionId]",params:{competitionId,returnTo:"manager-competition"}})} style={{width:44,height:44,alignItems:"center",justifyContent:"center"}}><Ionicons name="open-outline" size={18} color={colors.primary}/></Pressable>:null}
   </View>
   {standing?<View style={{flexDirection:row,borderTopWidth:1,borderColor:colors.border,paddingTop:8}}>{stat(t("tm95b.position"),standing.position)}{stat(t("competition.points"),standing.points)}{stat(t("competition.played"),standing.played)}</View>:null}
  </Card>
  <View accessibilityRole="tablist" style={{flexDirection:row,gap:3,flexWrap:fontScale>1.25?"wrap":"nowrap"}}>
   {tabs.map(v=><Pressable key={v} accessibilityRole="tab" accessibilityState={{selected:tab===v}} onPress={()=>setTab(v)} style={{flex:1,minWidth:0,minHeight:44,padding:3,alignItems:"center",justifyContent:"center",backgroundColor:tab===v?colors.primarySoft:colors.surface,borderRadius:6,...(fontScale>1.25?{flexBasis:"45%"}:{})}}><AppText variant="caption" weight="medium" style={{textAlign:"center",color:tab===v?colors.primary:colors.textMuted}}>{t(`competition.profile.tab.${v}` as never)}</AppText></Pressable>)}
  </View>
  {note?<AppText accessibilityLiveRegion="polite" style={{color:colors.success}}>{note}</AppText>:null}
  {actionError&&!rosterOpen?<AppText accessibilityRole="alert" style={{color:colors.danger}}>{actionError}</AppText>:null}
  {tab==="HOME"?<>
   <Card style={{padding:10,gap:8,borderRadius:8}}>
    <AppText weight="semibold" style={{fontSize:14}}>{t("tm95b.participation")}</AppText>
    <AppText variant="caption" muted>{snapshot.team.name}</AppText>
    {local?<>
     {info(t("tm95b.registration"),t(`tm4.registrationStatus.${local.registrationStatus}` as never))}
     {info(t("tm4.feeStatus"),t(`tm4.fee.${local.feeStatus}` as never))}
     {info(t("tm2.competitionRoster"),String(local.rosterUserIds.length))}
     {info(t("tm2.deadline"),date(rosterDeadline(local)))}
     {accepted?<CompactActionButton variant="secondary" label={editable?t("tm2.competitionRoster"):t("tm4.viewRoster")} disabled={busy} onPress={openRoster}/>:null}
     {local.registrationStatus==="INVITED"&&part?.canRespond?<View style={{flexDirection:row,gap:6}}><CompactActionButton style={{flex:1}} label={t("tm2.accept")} disabled={!canWrite||busy} onPress={()=>confirm(t("tm2.accept"),()=>competitionApi.respondInvitation(token,competitionId,teamId,{status:"ACCEPTED"}))}/><CompactActionButton style={{flex:1}} variant="secondary" label={t("tm2.decline")} disabled={!canWrite||busy} onPress={()=>confirm(t("tm2.decline"),()=>competitionApi.respondInvitation(token,competitionId,teamId,{status:"REJECTED"}),true)}/></View>:null}
     {part?.canWithdraw?<CompactActionButton variant="ghost" label={t("tm4.withdraw")} disabled={!canWrite||busy} onPress={()=>confirm(t("tm4.withdraw"),()=>competitionApi.withdraw(token,competitionId,teamId),true,t("tm4.withdrawConfirm"))}/>:null}
    </>:<>{info(t("tm4.fee"),pub?pub.registrationFeeAfn+" AFN":"—")}<CompactActionButton label={t("tm2.register")} disabled={!canWrite||busy||!available||!snapshot.participationReady||!!part} onPress={()=>confirm(t("tm2.register"),()=>competitionApi.register(token,competitionId,teamId),false,pub?t("tm4.fee")+": "+pub.registrationFeeAfn+" AFN":"")}/></>}
    {!snapshot.participationReady?<AppText variant="caption" muted>{t("tm95b.partialParticipation")}</AppText>:null}
    {!snapshot.participationReady?<CompactActionButton variant="secondary" label={t("common.retry")} disabled={busy} onPress={()=>setRetry(n=>n+1)}/>:null}
    {!canWrite?<AppText variant="caption" style={{color:colors.warning}}>{t("tmOverview.readOnly")}</AppText>:null}
   </Card>
   {next?<Card style={{padding:10,gap:6,borderRadius:8}}><AppText weight="semibold" style={{fontSize:14}}>{t("tm95b.nextMatch")}</AppText><AppText weight="medium" style={{fontSize:13}}>{snapshot.team.name} · {next.opponentName??t("competition.tbd")}</AppText><AppText variant="caption" muted>{date(next.startsAt)}</AppText><CompactActionButton variant="secondary" label={t("tm2.details")} onPress={()=>router.push({pathname:"/competitions/[competitionId]/matches/[matchId]",params:{competitionId,matchId:next.id,managerTeamId:teamId}})}/></Card>:null}
  </>:pub?<CompetitionProfileSections competition={pub} posts={[]} activeTab={tab as CompetitionProfileTab} registration={null} onTabChange={v=>{if(tabs.includes(v as Tab))setTab(v as Tab);}} matchPreferences={prefs} onMatchPreferencesChange={setPrefs} myAcceptedTeamId={accepted?teamId:null}/>:<Card style={{padding:10}}><AppText muted>{t("tm95b.publicUnavailable")}</AppText></Card>}
  {pub?<CompactActionButton variant="ghost" label={t("tm95b.publicProfile")} onPress={()=>router.push({pathname:"/competitions/[competitionId]",params:{competitionId,returnTo:"manager-competition"}})}/>:null}
  {rosterOpen&&local?<CompactActionEditor title={t("tm2.competitionRoster")} busy={busy} error={actionError} onClose={closeRoster} footer={editable?<CompactActionButton label={t("tm95b.saveRoster")} loading={busy} disabled={!dirty||!validCompetitionRoster(ids,eligible)||busy} onPress={()=>{if(editable&&managerRosterEditable(local,canWrite)&&validCompetitionRoster(ids,eligible))void execute(()=>teamOperationsApi.roster(token,teamId,competitionId,ids),()=>setRosterOpen(false));}}/>:null}><CompetitionRosterFields key={local.id} competition={local} team={snapshot.team} ids={ids} eligible={eligible} editable={editable} busy={busy} onChange={setIds}/></CompactActionEditor>:null}
 </Screen>;
}

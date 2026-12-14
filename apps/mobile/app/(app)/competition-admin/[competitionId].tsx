import {useNavigationViewState} from "../../../src/hooks/useNavigationViewState";
import {dashboardLiveRead,dashboardSnapshotAfterAccess,hasRetainedDashboard,invalidateApiCacheAfterMutation} from "../../../src/lib/api-cache";
import {useDraftBackGuard,useBackInterceptor} from "../../../src/hooks/useSmartBackGuard";
import {router,Redirect,useFocusEffect,useLocalSearchParams} from "expo-router";
import {useCallback,useRef,useState} from "react";
import {Platform,View,useWindowDimensions} from "react-native";
import {colors,spacing} from "@leaguekick/design-tokens";
import type {CompetitionMatchDto,CompetitionStateRequest} from "@leaguekick/contracts";
import {competitionAdminApi,type AssignedCompetitionDetail} from "../../../src/lib/api";
import {ownerConfirm} from "../../../src/lib/owner-confirmation";
import {formatCompetitionDateTime} from "../../../src/lib/date-time";
import {useAuth} from "../../../src/providers/AuthProvider";
import {useLocale} from "../../../src/providers/LocaleProvider";
import {useNetwork} from "../../../src/providers/NetworkProvider";
import {AppText} from "../../../src/components/ui/AppText";
import {Button} from "../../../src/components/ui/Button";
import {Card} from "../../../src/components/ui/Card";
import {Screen} from "../../../src/components/ui/Screen";
import {DataLoadingState} from "../../../src/components/ui/DataLoadingState";
import {TextField} from "../../../src/components/ui/TextField";
import {kabulScheduleIso} from "../../../src/lib/competition-admin-form";
type Tab="overview"|"teams"|"fixtures"|"standings";
export default function AssignedCompetition(){
 const {session}=useAuth(),{competitionId}=useLocalSearchParams<{competitionId:string}>();
 if(!session?.user.roles.includes("COMPETITION_ADMIN")||!session.clientPlatform||!competitionId)return <Redirect href="/dashboard"/>;
 return <Workspace key={session.accessToken+":"+competitionId} token={session.accessToken} id={competitionId}/>;
}
function Workspace({token,id}:{token:string;id:string}){
 const {t,isRTL,language}=useLocale(),{isOnline}=useNetwork(),{width}=useWindowDimensions();
 const [data,setData]=useState<AssignedCompetitionDetail|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const [tab,setTab]=useNavigationViewState<Tab>("competition-admin/"+id,"tab","overview");
 const [loading,setLoading]=useState(true);
 const [edit,setEdit]=useState<{match:CompetitionMatchDto;mode:"schedule"|"result"}|null>(null);
 const [area,setArea]=useState(""),[referee,setReferee]=useState<string|null>(null),[start,setStart]=useState(""),[end,setEnd]=useState(""),[home,setHome]=useState(""),[away,setAway]=useState("");
 const active=useRef(false),lock=useRef(false),generation=useRef(0);
 const load=useCallback(async(allowWarm=true)=>{const g=++generation.current;setLoading(true);setData(null);setEdit(null);setError("");
  if(!isOnline){setError("offline");setLoading(false);return;}
  try{
   if(allowWarm&&hasRetainedDashboard(token,"assigned-competition:"+id)){
    const proof=await dashboardLiveRead(token,"assigned-competitions",()=>competitionAdminApi.list(token));
    if(!active.current||g!==generation.current)return;
    const authorize=(v:typeof proof)=>v.competitions.some(c=>c.id===id);
    if(!authorize(proof))throw Error("scope");
    const cached=dashboardSnapshotAfterAccess<AssignedCompetitionDetail,typeof proof>(token,"assigned-competition:"+id,"assigned-competitions",proof,authorize);
    if(cached?.competition.id===id)setData(cached);
   }
   const result=await dashboardLiveRead(token,"assigned-competition:"+id,()=>competitionAdminApi.detail(token,id));
   if(result.competition.id!==id)throw Error("scope");
   if(active.current&&g===generation.current)setData(result);
  }catch{if(active.current&&g===generation.current){setData(null);setError("load");}}
  finally{if(active.current&&g===generation.current)setLoading(false);}
 },[token,id,isOnline]);
 useFocusEffect(useCallback(()=>{active.current=true;void load();return()=>{active.current=false;generation.current++;};},[load]));
 async function mutate(action:()=>Promise<unknown>){
  if(!data||loading||!isOnline||!active.current||lock.current)return;
  lock.current=true;setBusy(true);setError("");
  try{await action();await invalidateApiCacheAfterMutation("/api/v1/competitions",token);if(active.current)await load(false);}
  catch{if(active.current){await load(false);setError("write");}}
  finally{lock.current=false;if(active.current)setBusy(false);}
 }
 const canWrite=Boolean(data)&&!loading&&!busy&&isOnline;
 const ask=(label:string,action:()=>Promise<unknown>)=>{if(!canWrite)return;const g=generation.current;ownerConfirm(label,t("phase78.confirmBody"),[{text:t("common.cancel"),style:"cancel"},{text:label,onPress:()=>{if(g===generation.current)void mutate(action);}}]);};
 function openMatch(match:CompetitionMatchDto,mode:"schedule"|"result"){
  setEdit({match,mode});setArea(match.areaId??data?.areas[0]?.id??"");setReferee(match.refereeUserId);
  setStart("");setEnd("");setHome(match.homeScore?.toString()??"");setAway(match.awayScore?.toString()??"");setError("");
 }
 function submit(){
  if(!edit||!canWrite)return;
  const match=edit.match;
  if(edit.mode==="schedule"){
   const startsAt=kabulScheduleIso(start),endsAt=kabulScheduleIso(end);
   if(!startsAt||!endsAt||!area||Date.parse(startsAt)<=Date.now()||Date.parse(endsAt)<=Date.parse(startsAt)){setError("validation");return;}
   ask(t("competition.scheduleMatch"),()=>competitionAdminApi.schedule(token,id,match.id,{areaId:area,startsAt,endsAt,refereeUserId:referee}));
  }else{
   if(!/^\d{1,2}$/.test(home.trim())||!/^\d{1,2}$/.test(away.trim())){setError("validation");return;}
   ask(t("phase78.saveResult"),()=>competitionAdminApi.result(token,id,match.id,Number(home),Number(away)));
  }
 }
 useDraftBackGuard([area,referee,start,end,home,away],!!edit,busy,(edit?.match.id??"")+":"+(edit?.mode??""));
 useBackInterceptor(40,()=>{if(!edit)return false;setEdit(null);return true;});
 const c=data?.competition,wide=Platform.OS==="web"&&width>=1000;
 const stateActions:CompetitionStateRequest["action"][]=c?.status==="DRAFT"?["OPEN_REGISTRATION"]:c?.status==="REGISTRATION_OPEN"?["CLOSE_REGISTRATION"]:c?.status==="REGISTRATION_CLOSED"?["OPEN_REGISTRATION","GENERATE_FIXTURES"]:c&&["SCHEDULED","IN_PROGRESS"].includes(c.status)?[...(c.format==="GROUP_KNOCKOUT"&&!c.matches.some(m=>m.stage==="KNOCKOUT")?["GENERATE_KNOCKOUT" as const]:[]),"COMPLETE"]: [];
 const row={flexDirection:isRTL?"row-reverse" as const:"row" as const,flexWrap:"wrap" as const,gap:spacing.sm};
 return <Screen showHeader restoreScrollKey={tab==="overview"?"assigned-competition:"+id:undefined} restoreScrollReady={!loading&&!!data&&!edit} testID="phase78-detail" style={wide?{maxWidth:1440}:undefined}>
  <View style={row}><Button variant="secondary" label={t("phase78.assigned")} onPress={()=>router.replace("/competition-admin")}/><Button variant="ghost" label={t("common.retry")} disabled={busy||!isOnline} onPress={()=>void load()}/></View>
  {error?<Card><AppText accessibilityRole="alert" style={{color:colors.danger}}>{t(error==="validation"?"phase78.invalid":"phase78.error")}</AppText></Card>:null}
  {!data&&!error?<DataLoadingState variant="dashboard"/>:null}
  {c&&data?<>
   <Card><AppText accessibilityRole="header" variant="title" weight="bold">{c.name}</AppText><AppText muted>{c.venueName} · {t(`competition.status.${c.status}` as never)}</AppText><AppText>{t("phase78.scope")}</AppText></Card>
   <View style={row}>{(["overview","teams","fixtures","standings"] as const).map(value=><Button testID={"phase78-tab-"+value} key={value} variant="secondary" selected={tab===value} label={t(`phase78.${value}`)} onPress={()=>{setEdit(null);setTab(value);}}/>)}</View>
   {tab==="overview"?<>
    <View style={row}>{[{label:t("phase78.teams"),value:c.teams.length},{label:t("phase78.fixtures"),value:c.matches.length},{label:t("phase78.completed"),value:c.matches.filter(m=>["COMPLETED","CORRECTED"].includes(m.status)).length}].map(item=><Card key={item.label} style={{flex:1,minWidth:110}}><AppText muted>{item.label}</AppText><AppText variant="title" weight="bold">{item.value}</AppText></Card>)}</View>
    <Card><AppText variant="bodyLarge" weight="bold">{t("phase78.lifecycle")}</AppText>
     {stateActions.length?stateActions.map(action=><Button key={action} testID={"phase78-state-"+action} label={t(`phase78.action.${action}` as never)} disabled={!canWrite} onPress={()=>ask(t(`phase78.action.${action}` as never),()=>competitionAdminApi.state(token,id,action))}/>):<AppText muted>{t("phase78.readOnly")}</AppText>}
    </Card></>:null}
   {tab==="teams"?<>{c.teams.length===0?<Card><AppText muted>{t("phase78.noTeams")}</AppText></Card>:null}{c.teams.map(team=><Card key={team.teamId}><AppText weight="bold">{team.teamName}</AppText><AppText muted>{t(`phase78.registration.${team.status}` as never)}</AppText>
    {["APPLIED","PENDING"].includes(team.status)?<View style={row}>{(["ACCEPTED","REJECTED"] as const).map(status=><Button key={status} testID={"phase78-registration-"+status+"-"+team.teamId} variant={status==="ACCEPTED"?"primary":"secondary"} label={t(status==="ACCEPTED"?"phase78.approve":"phase78.reject")} disabled={!canWrite} onPress={()=>ask(t(status==="ACCEPTED"?"phase78.approve":"phase78.reject"),()=>competitionAdminApi.registration(token,id,team.teamId,status))}/>)}</View>:null}
   </Card>)}</>:null}
   {tab==="fixtures"?<>
    {edit?<Card testID="phase78-match-editor"><AppText weight="bold">{edit.match.homeTeamName??"—"} – {edit.match.awayTeamName??"—"}</AppText>
     {edit.mode==="schedule"?<>
      <AppText muted>{t("phase78.court")}</AppText><View style={row}>{data.areas.map(a=><Button key={a.id} label={a.name} variant="secondary" selected={area===a.id} onPress={()=>setArea(a.id)}/>)}</View>
      <AppText muted>{t("phase78.referee")}</AppText><View style={row}><Button variant="secondary" selected={referee===null} label={t("phase78.noReferee")} onPress={()=>setReferee(null)}/>{data.referees.map(r=><Button key={r.id} variant="secondary" selected={referee===r.id} label={r.displayName} onPress={()=>setReferee(r.id)}/>)}</View>
      <TextField label={t("phase78.start")} hint="YYYY-MM-DD HH:mm (Asia/Kabul)" value={start} onChangeText={setStart} forceLtr autoCapitalize="none"/>
      <TextField label={t("phase78.end")} hint="YYYY-MM-DD HH:mm (Asia/Kabul)" value={end} onChangeText={setEnd} forceLtr autoCapitalize="none"/>
     </>:<><TextField label={t("phase78.homeScore")} value={home} onChangeText={setHome} keyboardType="number-pad" maxLength={2} forceLtr/><TextField label={t("phase78.awayScore")} value={away} onChangeText={setAway} keyboardType="number-pad" maxLength={2} forceLtr/><AppText muted>{t("phase78.resultNote")}</AppText></>}
     <View style={row}><Button label={t("common.cancel")} variant="secondary" onPress={()=>setEdit(null)} disabled={busy}/><Button testID="phase78-match-save" label={edit.mode==="schedule"?t("competition.scheduleMatch"):t("phase78.saveResult")} disabled={!canWrite} onPress={submit}/></View>
    </Card>:null}
    {c.matches.length===0?<Card><AppText muted>{t("phase78.noMatches")}</AppText></Card>:null}
    <View style={wide?row:{gap:spacing.md}}>{c.matches.map(match=><Card key={match.id} style={wide?{width:"48.5%"}:undefined}>
     <AppText weight="bold">{match.homeTeamName??"—"} – {match.awayTeamName??"—"}</AppText>
     <AppText muted>{match.startsAt?formatCompetitionDateTime(match.startsAt,language):"—"} · {match.areaName??"—"}</AppText>
     <AppText>{match.homeScore??"—"} : {match.awayScore??"—"}</AppText>
     <AppText muted>{t("phase78.referee")}: {data.referees.find(r=>r.id===match.refereeUserId)?.displayName??t("phase78.noReferee")}</AppText>
     {match.homeTeamId&&match.awayTeamId&&["UNSCHEDULED","SCHEDULED"].includes(match.status)&&["SCHEDULED","IN_PROGRESS"].includes(c.status)?<Button testID={"phase78-schedule-"+match.id} label={t("competition.scheduleMatch")} disabled={!canWrite} onPress={()=>openMatch(match,"schedule")}/>:null}
     {match.homeTeamId&&match.awayTeamId&&["SCHEDULED","IN_PROGRESS"].includes(match.status)?<Button testID={"phase78-result-"+match.id} label={t("phase78.saveResult")} variant="secondary" disabled={!canWrite} onPress={()=>openMatch(match,"result")}/>:null}
    </Card>)}</View>
   </>:null}
   {tab==="standings"?<Card><AppText variant="bodyLarge" weight="bold">{t("phase78.standings")}</AppText>{c.standings.map((s,i)=><View key={s.teamId} style={row}><AppText weight="bold">{i+1}. {s.teamName}</AppText><AppText muted>{s.points} · {s.goalDifference}</AppText></View>)}
    {c.standings.length===0?<AppText muted>{t("phase78.noStandings")}</AppText>:null}
    {c.matches.filter(m=>m.stage==="KNOCKOUT").map(match=><View key={match.id} style={row}><AppText>{match.roundNumber} · {match.homeTeamName??"—"} – {match.awayTeamName??"—"}</AppText><AppText weight="bold">{match.homeScore??"—"} : {match.awayScore??"—"}</AppText></View>)}
   </Card>:null}
  </>:null}
 </Screen>;
}

import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import type {CompetitionDto,CompetitionMatchDto,CompetitionPublicMatchPlayer,TeamDto} from "@leaguekick/contracts";
import {TeamCompetitionOps} from "../../../../../src/components/team-manager/TeamCompetitionOps";
import {router,useFocusEffect,useLocalSearchParams} from "expo-router";
import {useCallback,useRef,useState} from "react";
import {AppState,Image,Pressable,StyleSheet,View,useWindowDimensions} from "react-native";
import {ApiRequestError,competitionApi,resolveMediaImageUrl,teamApi,teamOperationsApi,teamManagerApi,type TeamOpsMatch} from "../../../../../src/lib/api";
import {formatLocalDateTimeParts} from "../../../../../src/lib/date-time";
import {AppText} from "../../../../../src/components/ui/AppText";
import {Button} from "../../../../../src/components/ui/Button";
import {Card} from "../../../../../src/components/ui/Card";
import {DataLoadingState} from "../../../../../src/components/ui/DataLoadingState";
import {Screen} from "../../../../../src/components/ui/Screen";
import {smartBack} from "../../../../../src/lib/smart-back";

import {CompactActionHeader,CompactActionButton} from "../../../../../src/components/ui/CompactActionEditor";
import {useAuth} from "../../../../../src/providers/AuthProvider";
import {useLocale} from "../../../../../src/providers/LocaleProvider";

type Tab="OVERVIEW"|"PLAYERS"|"STANDINGS";
const TABS:Tab[]=["OVERVIEW","PLAYERS","STANDINGS"];
const completed=(match:CompetitionMatchDto)=>
  match.status==="COMPLETED"||match.status==="CORRECTED";

function TeamPanel({id,name,logo,highlight,offline}:{
  id:string|null;name:string|null;logo:string|null|undefined;highlight:boolean;offline?:boolean|undefined;
}){
  const {t}=useLocale();
  const resolved=resolveMediaImageUrl(logo);
  return <Pressable style={styles.team} accessibilityRole={id&&!offline?"button":"text"} disabled={!id||offline}
    onPress={()=>{if(id&&!offline)router.push({pathname:"/teams/[teamId]",params:{teamId:id}});}}>
    <View style={[styles.crest,highlight&&styles.crestHighlight]}>
      {resolved?<Image source={{uri:resolved}} style={styles.crestImage} resizeMode="cover"/>:
        <Ionicons name="shield-outline" color={colors.primary} size={24}/>}
    </View>
    <AppText variant="body" weight={highlight?"bold":"semibold"} numberOfLines={3}
      style={styles.teamName}>{name??t("competition.tbd")}</AppText>
  </Pressable>;
}
function InfoRow({icon,label,value}:{icon:keyof typeof Ionicons.glyphMap;label:string;value:string}){
  const {isRTL}=useLocale();
  return <View style={[styles.infoRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
    <Ionicons name={icon} size={16} color={colors.primary}/>
    <AppText variant="caption" muted style={{flex:1}}>{label}</AppText>
    <AppText weight="semibold" style={{flex:1,fontSize:13,lineHeight:18,textAlign:isRTL?"left":"right"}}>{value}</AppText>
  </View>;
}
function Players({rows,match,competition}:{
  rows:CompetitionPublicMatchPlayer[];match:CompetitionMatchDto;competition:CompetitionDto;
}){
  const {t,isRTL}=useLocale();
  const ids=[match.homeTeamId,match.awayTeamId].filter((id):id is string=>Boolean(id));
  return <View style={styles.stack} testID="match-player-stats">
    <AppText weight="semibold" style={{fontSize:14,lineHeight:19}}>{t("competition.matchDetail.recordedPlayers")}</AppText>
    {rows.length===0?<Card style={styles.empty}>
      <Ionicons name="people-outline" size={28} color={colors.primary}/>
      <AppText muted style={{textAlign:"center"}}>{t("competition.matchDetail.noPlayers")}</AppText>
    </Card>:null}
    {ids.map(id=>{
      const name=competition.teams.find(team=>team.teamId===id)?.teamName??t("competition.tbd");
      const players=rows.filter(stat=>stat.teamId===id)
        .sort((a,b)=>b.goals-a.goals||b.assists-a.assists||a.publicDisplayName.localeCompare(b.publicDisplayName));
      if(players.length===0)return null;
      return <Card key={id} style={styles.stack}>
        <AppText weight="semibold" style={{fontSize:14,lineHeight:19}}>{name}</AppText>
        {players.map(stat=><Pressable key={stat.playerUserId} accessibilityRole="button"
          onPress={()=>router.push({pathname:"/players/[playerId]",params:{playerId:stat.playerUserId}})}
          style={[styles.playerRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <View style={styles.playerIcon}>
            <Ionicons name="person-outline" color={colors.primary} size={16}/>
          </View>
          <View style={{flex:1,minWidth:0,gap:3}}>
            <AppText weight="semibold" numberOfLines={2} style={{fontSize:13,lineHeight:18}}>{stat.publicDisplayName}</AppText>
            <AppText variant="caption" muted>{stat.appeared?t("competition.matchDetail.appeared"):t("competition.matchDetail.notAppeared")}</AppText>
          </View>
          <View style={styles.playerNumbers}>
            {stat.goals>0?<AppText variant="caption" weight="semibold">⚽ {stat.goals}</AppText>:null}
            {stat.assists>0?<AppText variant="caption" weight="semibold">{t("competition.assists")}: {stat.assists}</AppText>:null}
            {stat.yellowCards>0?<AppText variant="caption">🟨 {stat.yellowCards}</AppText>:null}
            {stat.redCards>0?<AppText variant="caption">🟥 {stat.redCards}</AppText>:null}
          </View>
        </Pressable>)}
      </Card>;
    })}
  </View>;
}

export default function MatchDetailScreen(){
  const {competitionId,matchId,managerTeamId}=useLocalSearchParams<{competitionId:string;matchId:string;managerTeamId?:string}>();
  const {session}=useAuth();const {fontScale}=useWindowDimensions();
  const [managed,setManaged]=useState<{scope:string;fixture:TeamOpsMatch;canWrite:boolean;team:TeamDto;members:Array<{id:string;name:string;number:number|null}>}|null>(null);
  const [lineupOpen,setLineupOpen]=useState(false),[managerRetry,setManagerRetry]=useState(0);
  const managedScope=(session?.user.id??"")+":"+session?.accessToken+":"+managerTeamId+":"+competitionId+":"+matchId;
  const {t,isRTL,language}=useLocale();
  const [competition,setCompetition]=useState<CompetitionDto|null>(null);
  const [match,setMatch]=useState<CompetitionMatchDto|null>(null);
  const [playerStats,setPlayerStats]=useState<CompetitionPublicMatchPlayer[]>([]);
  const [activeTab,setActiveTab]=useState<Tab>("OVERVIEW");
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState<string|null>(null);
  const [retry,setRetry]=useState(0);
  const scope=competitionId+":"+matchId;
  const scopeRef=useRef(scope);scopeRef.current=scope;
  const generation=useRef(0),pendingRef=useRef(false);
  const [loadedScope,setLoadedScope]=useState<string|null>(null);

  const load=useCallback(async(silent=false)=>{
    if(!competitionId||!matchId){setLoading(false);return;}
    if(scopeRef.current!==scope||pendingRef.current)return;
    pendingRef.current=true;const request=++generation.current;
    const current=()=>scopeRef.current===scope&&generation.current===request;
    if(!silent){setLoading(true);setLoadedScope(null);setCompetition(null);setMatch(null);setPlayerStats([]);setError(null);}
    try{
      const [{competition:next},{match:nextMatch,playerStats:stats}]=await Promise.all([
        competitionApi.get(competitionId),competitionApi.match(competitionId,matchId),
      ]);
      if(!current())return;
      setCompetition(next);setMatch(nextMatch);setPlayerStats(stats);setError(null);setLoadedScope(scope);
    }catch(e){
      if(!current())return;
      if(!silent||e instanceof ApiRequestError&&["COMPETITION_NOT_FOUND","MATCH_NOT_FOUND","FORBIDDEN"].includes(e.code)){setError(t("competition.loadError"));setMatch(null);setCompetition(null);setPlayerStats([]);}
    }finally{if(current()){pendingRef.current=false;setLoading(false);}}
  },[competitionId,matchId,t,scope]);

  useFocusEffect(useCallback(()=>{
    generation.current++;pendingRef.current=false;void load();
    let active=true;
    let pending=false;
    const update=async()=>{
      if(!active||pending||AppState.currentState!=="active")return;
      pending=true;
      try{await load(true);}finally{pending=false;}
    };
    const timer=setInterval(()=>void update(),25000);
    const resume=AppState.addEventListener("change",state=>{
      if(state==="active")void update();
    });
    return()=>{active=false;generation.current++;pendingRef.current=false;clearInterval(timer);resume.remove();};
  },[load,retry]));

  useFocusEffect(useCallback(()=>{
    let active=true;setManaged(null);setLineupOpen(false);
    if(!session||!managerTeamId||!session.user.roles.includes("TEAM_MANAGER")||!match||match.id!==matchId||![match.homeTeamId,match.awayTeamId].includes(managerTeamId))return;
    void teamApi.mine(session.accessToken).then(async mine=>{
      const team=mine.teams.find(v=>v.id===managerTeamId&&v.managerUserId===session.user.id);if(!team||!active)return;
      const [data,roster,overview]=await Promise.all([teamOperationsApi.list(session.accessToken,managerTeamId),teamApi.roster(session.accessToken,managerTeamId),teamManagerApi.overview(session.accessToken,managerTeamId)]);const fixture=data.matches.find(v=>v.id===matchId&&v.competitionId===competitionId);
      if(active&&fixture&&roster.team.id===managerTeamId&&roster.team.managerUserId===session.user.id)setManaged({scope:managedScope,fixture,canWrite:overview.canWrite,team:roster.team,members:roster.team.members.map(p=>({id:p.userId,name:p.publicDisplayName,number:p.shirtNumber}))});
    }).catch(()=>{});return()=>{active=false;};
  },[session?.accessToken,session?.user.id,managerTeamId,match?.id,match?.status,matchId,competitionId,managedScope,managerRetry]));
  const managerMatch=managed?.scope===managedScope&&session?.user.roles.includes("TEAM_MANAGER")&&match?.id===matchId&&[match.homeTeamId,match.awayTeamId].includes(managerTeamId??"")?managed:null;
  const home=competition?.teams.find(team=>team.teamId===match?.homeTeamId);
  const away=competition?.teams.find(team=>team.teamId===match?.awayTeamId);
  const scored=match?.homeScore!==null&&match?.homeScore!==undefined&&
    match.awayScore!==null&&match.awayScore!==undefined;
  const scheduled=match?.startsAt?formatLocalDateTimeParts(match.startsAt,language):null;
  const end=match?.endsAt?formatLocalDateTimeParts(match.endsAt,language):null;
  const date=scheduled?`${scheduled.date} · ${scheduled.time}`:t("competition.matchList.unscheduled");

  const header=<CompactActionHeader title={t("tm94.matchDetails")} onClose={()=>smartBack()}/>;
  if(loading||loadedScope!==scope&&!error)return <Screen compact fixedContent={header}><DataLoadingState variant="detail" minHeight={500}/></Screen>;
  if(!competition||!match)return <Screen compact fixedContent={header}>
    <Card>
      <AppText>{error??t("competition.loadError")}</AppText>
      <Button label={t("common.retry")} onPress={()=>setRetry(value=>value+1)}/>
    </Card>
  </Screen>;

  return <Screen compact fixedContent={header} style={styles.page}>
    <View style={{gap:2}}><AppText weight="semibold" style={{fontSize:14,lineHeight:18}}>{competition.name}</AppText><AppText variant="caption" muted>{t("competition.round",{number:match.roundNumber})}</AppText></View>
    <Card style={styles.hero} testID="competition-match-scoreboard">
      <View style={[styles.badge,{backgroundColor:match.status==="IN_PROGRESS"?"#FEE9E7":colors.primarySoft}]}>
        {match.status==="IN_PROGRESS"?<View style={styles.liveDot}/>:null}
        <AppText weight="bold" variant="caption"
          style={{color:match.status==="IN_PROGRESS"?"#B91C1C":colors.primary}}>
          {t(`competition.matchStatus.${match.status}` as never)}
        </AppText>
      </View>
      <AppText muted variant="caption">{date}</AppText>
      <View style={[styles.scoreboard,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <TeamPanel id={match.homeTeamId} name={match.homeTeamName}
          logo={home?.logoUrl} offline={home?.offline} highlight={match.winnerTeamId===match.homeTeamId}/>
        <View style={styles.scoreMid}>
          <AppText forceLtr weight="bold" style={{color:colors.primary,fontSize:22,lineHeight:28}}>
            {scored?`${match.homeScore} : ${match.awayScore}`:scheduled?.time??"– : –"}
          </AppText>
          <AppText muted variant="caption" style={{textAlign:"center"}}>
            {completed(match)?t("competition.matchList.fullTime"):match.status==="IN_PROGRESS"?t("competition.matchStatus.IN_PROGRESS"):scheduled?.date??t("competition.matchList.unscheduled")}
          </AppText>
        </View>
        <TeamPanel id={match.awayTeamId} name={match.awayTeamName}
          logo={away?.logoUrl} offline={away?.offline} highlight={match.winnerTeamId===match.awayTeamId}/>
      </View>
    </Card>
    <View style={styles.tabViewport}>
      <View style={[styles.tabs,{flexDirection:isRTL?"row-reverse":"row",flexWrap:fontScale>1.25?"wrap":"nowrap"}]}>
        {TABS.map(tab=><Pressable key={tab} testID={`match-detail-tab-${tab}`}
          accessibilityRole="tab" accessibilityState={{selected:activeTab===tab}}
          onPress={()=>setActiveTab(tab)} style={[styles.tab,fontScale>1.25&&{flexBasis:"30%"},activeTab===tab&&styles.tabActive]}>
          <AppText variant="caption" weight="semibold" 
            style={{fontSize:12,lineHeight:17,textAlign:"center",color:activeTab===tab?colors.primary:colors.textMuted}}>
            {t(`competition.matchDetail.tab.${tab}` as never)}
          </AppText>
        </Pressable>)}
      </View>
    </View>
    {activeTab==="OVERVIEW"?<View style={styles.stack}>
      <Card style={styles.stack}>
        <AppText weight="semibold" style={{fontSize:14,lineHeight:19}}>{t("competition.matchDetail.matchInfo")}</AppText>
        <InfoRow icon="location-outline" label={t("competition.profile.hostVenue")} value={competition.venueName}/>
        {match.areaName?<InfoRow icon="football-outline" label={t("competition.matchDetail.area")} value={match.areaName}/>:null}
        <InfoRow icon="calendar-outline" label={t("competition.startsAt")} value={date}/>
        {end?<InfoRow icon="time-outline" label={t("competition.endsAt")}
          value={`${end.date} · ${end.time}`}/>:null}
        {match.groupName?<InfoRow icon="people-outline" label={t("competition.profile.groupStage")}
          value={match.groupName}/>:null}
        <InfoRow icon="layers-outline" label={t("competition.matchDetail.round")}
          value={String(match.roundNumber)}/>
      </Card>
      {managerMatch?<Card style={styles.stack}><View style={{flexDirection:isRTL?"row-reverse":"row",alignItems:"center",gap:6}}><AppText weight="semibold" style={{flex:1,fontSize:14}}>{t("tm2.lineup")}</AppText><AppText variant="caption" muted>{managerMatch.fixture.lineupReady?t("tm5.lineupReady"):t("tm5.lineupDraft")}</AppText></View><AppText variant="caption" muted>{managerMatch.fixture.lineup?.starters.length??0}/5 · {t("tm2.substitutes")}: {managerMatch.fixture.lineup?.substitutes.length??0}</AppText>{managerMatch.fixture.lineup||managerMatch.fixture.status==="SCHEDULED"?<CompactActionButton variant="secondary" label={t(managerMatch.canWrite&&managerMatch.fixture.lineupLocked===false&&managerMatch.fixture.startsAt&&Date.parse(managerMatch.fixture.startsAt)>Date.now()?"tm95c.editLineup":"tm95c.viewLineup")} onPress={()=>setLineupOpen(true)}/>:null}</Card>:null}
      <Card style={styles.stack}>
        <AppText weight="semibold" style={{fontSize:14,lineHeight:19}}>{t("competition.matchDetail.highlights")}</AppText>
        <AppText muted>{t("competition.matchDetail.highlightsUnavailable")}</AppText>
      </Card>
    </View>:null}
    {activeTab==="PLAYERS"?<>{managerMatch?.fixture.lineup?<Card style={styles.stack}><AppText weight="semibold" style={{fontSize:14}}>{t("tm2.lineup")}</AppText>{([["START",managerMatch.fixture.lineup.starters],["SUB",managerMatch.fixture.lineup.substitutes]] as const).map(([kind,ids])=><View key={kind} style={{gap:4}}><AppText variant="caption" muted>{t(("tm2.lineup."+kind) as never)}</AppText>{ids.map(id=>{const p=managerMatch.members.find(v=>v.id===id);return p?<View key={id} style={[styles.infoRow,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText variant="caption" muted>{p.number??"—"}</AppText><AppText style={{flex:1,fontSize:13}}>{p.name}</AppText></View>:null;})}</View>)}</Card>:null}<Players match={match} competition={competition} rows={playerStats}/></>:null}
    {activeTab==="STANDINGS"?<Card style={styles.stack}>
      <AppText weight="semibold" style={{fontSize:14,lineHeight:19}}>{t("competition.standings")}</AppText>
      <View style={[styles.standingRow,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText variant="caption" muted style={{width:24}}>#</AppText><AppText variant="caption" muted style={{flex:1}}>{t("tm1.teamIdentity")}</AppText><AppText variant="caption" muted style={{width:30,textAlign:"center"}}>P</AppText><AppText variant="caption" muted style={{width:30,textAlign:"center"}}>GD</AppText><AppText variant="caption" muted style={{width:32,textAlign:"center"}}>Pts</AppText></View>
      {[...competition.standings]
        .sort((a,b)=>a.position-b.position).map(row=><Pressable key={row.teamId}
          accessibilityRole={competition.teams.some(team=>team.teamId===row.teamId&&team.offline)?"text":"button"}
          disabled={competition.teams.some(team=>team.teamId===row.teamId&&team.offline)}
          onPress={()=>router.push({
            pathname:"/teams/[teamId]",params:{teamId:row.teamId},
          })} style={[styles.standingRow,{flexDirection:isRTL?"row-reverse":"row"},managerMatch&&row.teamId===managerTeamId&&{backgroundColor:colors.primarySoft,borderRadius:4}]}>
          <AppText weight="semibold" style={{width:24}}>{row.position}</AppText>
          <AppText weight="semibold" style={{flex:1}} numberOfLines={2}>{row.teamName}</AppText>
          <AppText variant="caption" muted style={{width:30,textAlign:"center"}}>{row.played}</AppText><AppText variant="caption" muted style={{width:30,textAlign:"center"}}>{row.goalDifference}</AppText><AppText weight="bold" style={{width:32,textAlign:"center",color:colors.primary,fontSize:13}}>{row.points}</AppText>
        </Pressable>)}
      {competition.standings.length===0?<AppText muted>
        {t("competition.noStandings")}
      </AppText>:null}
      <Button variant="secondary" label={t("competition.matchDetail.fullStandings")}
        onPress={()=>router.push({pathname:"/competitions/[competitionId]",
          params:{competitionId,tab:"STANDINGS"}})}/>
    </Card>:null}
    {lineupOpen&&managerMatch&&session?.accessToken?<TeamCompetitionOps key={managedScope} tab="matches" team={managerMatch.team} token={session.accessToken} canWrite={managerMatch.canWrite} matchSection="LINEUPS" onMatchSectionChange={()=>{}} onSelectTab={()=>{}} focusMatchId={matchId} onConsumedFocus={()=>{}} onOverviewLineupDone={()=>{setLineupOpen(false);setManagerRetry(v=>v+1);}} embeddedLineup/>:null}
  </Screen>;
}

const styles=StyleSheet.create({
  page:{gap:8,paddingTop:8},
  heading:{alignItems:"center",gap:spacing.sm},
  back:{width:44,height:44,borderRadius:22,backgroundColor:colors.primarySoft,
    alignItems:"center",justifyContent:"center"},
  hero:{alignItems:"center",gap:6,padding:10,borderRadius:8},
  badge:{paddingHorizontal:8,paddingVertical:4,borderRadius:radius.pill,
    flexDirection:"row",alignItems:"center",gap:5},
  liveDot:{width:8,height:8,borderRadius:4,backgroundColor:"#D74646"},
  scoreboard:{width:"100%",alignItems:"center",gap:spacing.xs},
  team:{flex:1,alignItems:"center",gap:4,minWidth:0,minHeight:64},
  crest:{width:40,height:40,borderRadius:8,backgroundColor:colors.primarySoft,
    alignItems:"center",justifyContent:"center",overflow:"hidden"},
  crestHighlight:{borderWidth:2,borderColor:colors.primary},
  crestImage:{height:"100%",width:"100%"},
  teamName:{textAlign:"center",fontSize:12,lineHeight:16},
  scoreMid:{alignItems:"center",minWidth:76,flex:1,gap:3},
  tabViewport:{minHeight:46,backgroundColor:colors.surface,borderRadius:radius.md,
    borderWidth:1,borderColor:colors.border,overflow:"hidden"},
  tabs:{minHeight:44,alignItems:"stretch"},
  tab:{flex:1,alignItems:"center",justifyContent:"center",minWidth:0,minHeight:44,padding:3},
  tabActive:{backgroundColor:colors.primarySoft,borderBottomWidth:3,borderBottomColor:colors.primary},
  stack:{gap:6,padding:8,borderRadius:8},
  infoRow:{alignItems:"center",gap:6,borderTopWidth:StyleSheet.hairlineWidth,
    borderTopColor:colors.border,paddingTop:6,minHeight:32},
  empty:{alignItems:"center",gap:spacing.md},
  playerRow:{gap:6,alignItems:"center",minHeight:44,
    borderTopWidth:1,borderTopColor:colors.border,paddingTop:spacing.sm},
  playerIcon:{width:26,height:26,borderRadius:13,backgroundColor:colors.primarySoft,
    alignItems:"center",justifyContent:"center"},
  playerNumbers:{alignItems:"flex-end",gap:3},
  standingRow:{alignItems:"center",gap:4,minHeight:44,
    borderTopWidth:1,borderTopColor:colors.border},
});

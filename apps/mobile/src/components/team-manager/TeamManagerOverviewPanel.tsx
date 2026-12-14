import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import type {TeamDto} from "@leaguekick/contracts";
import {router} from "expo-router";
import {Image,Pressable,StyleSheet,View,useWindowDimensions} from "react-native";
import {teamManagerMobileLayout} from "../../lib/team-manager-mobile-layout";
import {formatLocalDateTimeParts} from "../../lib/date-time";
import {resolveMediaImageUrl,type TeamManagerOverview,type TeamOperations} from "../../lib/api";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {Card} from "../ui/Card";
import {DataLoadingState} from "../ui/DataLoadingState";

type Destination="players"|"competitions"|"matches"|"schedule"|"media"|"statistics"|"settings";
type Props={
  team:TeamDto;overview:TeamManagerOverview;
  operations:TeamOperations|null;operationsReady:boolean;operationsFailed:boolean;
  onRetryOperations:()=>void;
  pendingRequests:number|null;pendingInvites:number|null;unreadNotifications:number|null;
  canWrite:boolean;subscriptionStatus:string|null;subscriptionUntil:string|null;
  onOpen:(tab:Destination)=>void;onLineup:(id:string)=>void;
  onInvite:()=>void;onNewActivity:()=>void;
  onPlayersSection:(section:"REQUESTS"|"INVITATIONS")=>void;
  onCompetitionSection:(section:"MINE"|"INVITATIONS")=>void;
};
type Attention={key:string;icon:keyof typeof Ionicons.glyphMap;count:number;
  label:string;destination:Destination|"notifications"|"subscription";matchId?:string};
const FUTURE_MATCH=(status:string)=>status==="SCHEDULED";
const endOfWindow=(hours:number)=>Date.now()+hours*60*60*1000;

function Metric({value,label}:{value:number|string;label:string}){
  return <View style={styles.metric}>
    <AppText weight="bold" style={{color:colors.primary,fontSize:19,lineHeight:24}}>{value}</AppText>
    <AppText variant="caption" muted style={styles.metricLabel}>{label}</AppText>
  </View>;
}

export function TeamManagerOverviewPanel({
  team,overview,operations,operationsReady,operationsFailed,onRetryOperations,
  pendingRequests,pendingInvites,unreadNotifications,canWrite,
  subscriptionStatus,subscriptionUntil,onOpen,onLineup,onPlayersSection,onCompetitionSection,onInvite,onNewActivity,
}:Props){
  const {t,language,isRTL}=useLocale();
  const {width,fontScale}=useWindowDimensions();
  const {metricColumns}=teamManagerMobileLayout(width,fontScale);
  const tr=(key:string)=>t(`tmOverview.${key}` as never);
  const now=Date.now();
  const upcoming=operationsReady?operations?.matches.filter(m=>m.startsAt&&
    Date.parse(m.startsAt)>now&&FUTURE_MATCH(m.status))??[]:[];
  const missingLineups=upcoming.filter(m=>!m.lineupLocked&&!m.lineupReady);
  const competitionInvites=operationsReady?operations?.competitions.filter(c=>c.registrationStatus==="INVITED")??[]:[];
  const missingRosters=operationsReady?operations?.competitions.filter(c=>
    c.registrationStatus==="ACCEPTED"&&!c.rosterLocked&&c.rosterUserIds.length===0)??[]:[];
  const activities=operationsReady?operations?.activities.filter(a=>
    Date.parse(a.startsAt)>now&&Date.parse(a.startsAt)<endOfWindow(168))??[]:[];
  const expiry=subscriptionUntil?Date.parse(subscriptionUntil):NaN;
  const expiresSoon=overview.canWrite&&Number.isFinite(expiry)&&expiry>=now&&expiry<=endOfWindow(168);
  const attention:Attention[]=[];
  if(pendingRequests!==null&&pendingRequests>0)attention.push({key:"requests",icon:"person-add-outline",
    count:pendingRequests,label:tr("joinRequests"),destination:"players"});
  if(operationsReady&&competitionInvites.length)attention.push({key:"competitions",icon:"trophy-outline",
    count:competitionInvites.length,label:tr("competitionInvitations"),destination:"competitions"});
  if(operationsReady&&missingLineups.length)attention.push({key:"lineups",icon:"clipboard-outline",
    count:missingLineups.length,label:tr("missingLineups"),destination:"matches",matchId:missingLineups[0]!.id});
  if(operationsReady&&missingRosters.length)attention.push({key:"rosters",icon:"people-outline",
    count:missingRosters.length,label:tr("missingRosters"),destination:"competitions"});
  if(pendingInvites!==null&&pendingInvites>0)attention.push({key:"invitations",icon:"mail-unread-outline",
    count:pendingInvites,label:tr("pendingInvitations"),destination:"players"});
  if(operationsReady&&activities.length)attention.push({key:"program",icon:"calendar-outline",
    count:activities.length,label:tr("upcomingActivities"),destination:"schedule"});
  if(!overview.canWrite&&subscriptionStatus!==null)attention.push({key:"billing",icon:"alert-circle-outline",
    count:1,label:tr("subscriptionRequired"),destination:"subscription"});
  else if(expiresSoon)attention.push({key:"billing",icon:"time-outline",
    count:1,label:tr("subscriptionExpiring"),destination:"subscription"});
  if(unreadNotifications!==null&&unreadNotifications>0)attention.push({key:"notifications",
    icon:"notifications-outline",count:unreadNotifications,label:tr("unreadNotifications"),destination:"notifications"});
  const attentionComplete=operationsReady&&pendingRequests!==null&&pendingInvites!==null&&unreadNotifications!==null;
  const total=attentionComplete?attention.reduce((sum,item)=>sum+item.count,0):"—";
  const next=overview.nextMatch;
  const fixture=next&&operationsReady?operations?.matches.find(m=>m.id===next.id):null;
  const lineupReady=fixture?.lineupReady??false;
  const teamImage=resolveMediaImageUrl(team.logoUrl);
  const opponentImage=resolveMediaImageUrl(next?.opponentLogoUrl??null);
  const go=(item:Attention)=>{
    if(item.matchId){onLineup(item.matchId);return;}
    if(item.key==="requests"){onPlayersSection("REQUESTS");return;}
    if(item.key==="invitations"){onPlayersSection("INVITATIONS");return;}
    if(item.key==="competitions"){onCompetitionSection("INVITATIONS");return;}
    if(item.key==="rosters"){onCompetitionSection("MINE");return;}
    if(item.destination==="notifications"){router.push({pathname:"/notifications",params:{returnTo:"team-overview",unread:"1"}});return;}
    if(item.destination==="subscription"){router.push({pathname:"/role-subscriptions/[role]",params:{role:"team-owner",returnTo:"team-overview",teamId:team.id}});return;}
    onOpen(item.destination);
  };

  return <View testID="team-manager-phase2-overview" style={styles.root}>
    <View testID="team-manager-phase2-metrics" style={styles.metrics}>
      {Array.from({length:4/metricColumns},(_,row)=><View key={row} style={[styles.metricRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
        {([{label:tr("activePlayers"),value:team.rosterCount},{label:tr("competitions"),value:overview.stats.competitions},{label:tr("upcomingMatches"),value:overview.stats.upcoming},{label:tr("needsAttention"),value:total}]).slice(row*metricColumns,(row+1)*metricColumns).map(item=><Metric key={item.label} {...item}/>)}
      </View>)}
    </View>
    <View style={styles.quickActions}>
      <AppText weight="semibold" style={styles.heading}>{t("tm1.quickActions")}</AppText>
      <View style={[styles.quickRow,{flexDirection:isRTL?"row-reverse":"row",flexWrap:fontScale>1.25?"wrap":"nowrap"}]}>
        {([
          {icon:"person-add-outline",label:t("tm93.invite"),action:onInvite,disabled:!canWrite},
          {icon:"calendar-outline",label:t("tm93.activity"),action:onNewActivity,disabled:!canWrite},
          {icon:"trophy-outline",label:t("tm93.competition"),action:()=>onOpen("competitions"),disabled:false},
          {icon:"location-outline",label:t("tm93.booking"),action:()=>router.push({pathname:"/booking/team",params:{teamId:team.id}}),disabled:false},
        ] as const).map(item=><Pressable key={item.label} accessibilityRole="button" accessibilityLabel={item.label} disabled={item.disabled} onPress={item.action} style={[styles.quickAction,fontScale>1.25&&{flexBasis:"45%"},item.disabled&&{opacity:.45}]}>
          <View style={styles.quickIcon}><Ionicons name={item.icon} size={17} color={colors.primary}/></View>
          <AppText variant="caption" style={styles.metricLabel}>{item.label}</AppText>
        </Pressable>)}
      </View>
    </View>

    <Card testID="team-manager-phase2-next-match" style={styles.nextMatch}>
      <View style={[styles.headerRow,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText weight="semibold" style={styles.heading}>{t("tm1.upcomingMatch")}</AppText>{next?<AppText variant="caption" muted style={{flex:1,textAlign:isRTL?"left":"right"}}>{next.competitionName}</AppText>:null}</View>
      {next?<>
        <View style={[styles.fixtureTeams,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <View style={styles.fixtureTeam}>
            {teamImage?<Image source={{uri:teamImage}} style={styles.fixtureLogo}/>:
              <Ionicons name="shield-outline" size={24} color={colors.primary}/>}
            <AppText weight="semibold" numberOfLines={2} style={styles.fixtureName}>{team.name}</AppText>
          </View>
          <View style={{alignItems:"center",flex:1,minWidth:0}}><AppText weight="bold" style={{fontSize:16,lineHeight:20,color:colors.primary,textAlign:"center"}}>{formatLocalDateTimeParts(next.startsAt,language).time}</AppText><AppText variant="caption" muted style={styles.metricLabel}>{formatLocalDateTimeParts(next.startsAt,language).date}</AppText></View>
          <View style={styles.fixtureTeam}>
            {opponentImage?<Image source={{uri:opponentImage}} style={styles.fixtureLogo}/>:
              <Ionicons name="shield-outline" size={24} color={colors.primary}/>}
            <AppText weight="semibold" numberOfLines={2} style={styles.fixtureName}>
              {next.opponentName||t("tm1.unknownOpponent")}
            </AppText>
          </View>
        </View>

        {next.venueName?<AppText variant="caption" muted>{tr("venue")}: {next.venueName}</AppText>:null}

        {operationsReady&&fixture?<View style={styles.lineupStatus}>
          <Ionicons name={lineupReady?"checkmark-circle-outline":"alert-circle-outline"}
            color={lineupReady?colors.success:colors.warning} size={17}/>
          <AppText variant="caption" weight="semibold">
            {lineupReady?tr("lineupReady"):tr("lineupIncomplete")}
          </AppText>
        </View>:null}
        <View style={[styles.buttons,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <Button label={tr("viewMatch")} style={styles.button} variant="secondary"
            onPress={()=>router.push({pathname:"/competitions/[competitionId]/matches/[matchId]",
              params:{competitionId:next.competitionId,matchId:next.id,managerTeamId:team.id}})}/>
          {fixture&&fixture.status==="SCHEDULED"?<Button label={tr("manageLineup")}
            style={styles.button} disabled={!canWrite} onPress={()=>onLineup(next.id)}/>:null}
        </View>
      </>:<AppText muted>{t("tm1.noUpcoming")}</AppText>}
    </Card>

    <Card testID="team-manager-phase2-action-center" style={styles.attentionCard}>
      <View style={[styles.headerRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <AppText weight="semibold" style={styles.heading}>{tr("actionCenter")}</AppText>
        <Ionicons name="flash-outline" size={16} color={colors.primary}/>
      </View>
      {!operationsReady&&!operationsFailed?<DataLoadingState variant="list" minHeight={90}/>:null}
      {operationsFailed?<View style={styles.partialError}>
        <AppText variant="caption" muted>{tr("operationsUnavailable")}</AppText>
        <Button label={t("common.retry")} variant="secondary" onPress={onRetryOperations}/>
      </View>:null}
      {attention.map(item=><Pressable key={item.key} accessibilityRole="button"
        onPress={()=>go(item)} style={({pressed})=>[
          styles.attentionRow,{flexDirection:isRTL?"row-reverse":"row"},pressed&&styles.pressed]}>
        <View style={styles.attentionIcon}>
          <Ionicons name={item.icon} size={16} color={colors.primary}/>
        </View>
        <View style={styles.attentionBody}>
          <AppText weight="medium" style={{fontSize:13,lineHeight:18}}>{item.label}</AppText>
        </View>
        <View style={styles.countBadge}>
          <AppText weight="bold" variant="caption" style={{color:colors.primary}}>{item.count}</AppText>
        </View>
        <Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={18} color={colors.textMuted}/>
      </Pressable>)}
      {attention.length===0&&attentionComplete?<View style={styles.emptyAttention}>
        <Ionicons name="checkmark-circle-outline" size={30} color={colors.success}/>
        <AppText muted>{tr("allCaughtUp")}</AppText>
      </View>:null}
    </Card>

    <Card style={styles.record}>
      <View style={[styles.headerRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <AppText weight="semibold" style={styles.heading}>{tr("officialRecord")}</AppText>
        <Button label={tr("viewAnalytics")} variant="ghost" onPress={()=>onOpen("statistics")}/>
      </View>
      <View style={[styles.metricRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
        {([{label:tr("completedMatches"),value:overview.stats.played,color:colors.text},{label:t("tm1.wins"),value:overview.stats.wins,color:colors.success},{label:tr("draws"),value:overview.stats.draws,color:colors.warning},{label:tr("losses"),value:overview.stats.losses,color:colors.danger}]).map(item=><View key={item.label} style={{flex:1,minWidth:0,alignItems:"center"}}><AppText weight="bold" style={{fontSize:18,lineHeight:24,color:item.color}}>{item.value}</AppText><AppText variant="caption" muted style={styles.metricLabel}>{item.label}</AppText></View>)}
      </View>
      <View style={[styles.resultTrack,{flexDirection:isRTL?"row-reverse":"row"}]}>
        {([["wins",overview.stats.wins,colors.success],["draws",overview.stats.draws,colors.warning],["losses",overview.stats.losses,colors.danger]] as const).filter(([,n])=>n>0).map(([key,n,color])=><View key={key} style={{flex:n,backgroundColor:color}}/>)}
      </View>
      <AppText variant="caption" muted>{tr("winRate")}: {overview.stats.winRate}% · {tr("completedMatches")}: {overview.stats.played}</AppText>
      <AppText variant="caption" muted>{tr("verifiedOnly")}</AppText>
    </Card>

  </View>;
}

const styles=StyleSheet.create({
  root:{gap:spacing.sm},
  identity:{padding:spacing.md},
  identityRow:{alignItems:"center",gap:spacing.md},
  identityText:{flex:1,minWidth:0,gap:spacing.xs},
  teamLogo:{width:62,height:62,borderRadius:radius.lg,backgroundColor:colors.surfaceMuted},
  logoEmpty:{alignItems:"center",justifyContent:"center"},
  profileIcon:{width:44,height:44,borderRadius:radius.md,backgroundColor:colors.primarySoft,
    alignItems:"center",justifyContent:"center"},
  metrics:{gap:6},
  metricRow:{gap:6,alignItems:"stretch"},
  metric:{flex:1,minWidth:0,minHeight:56,alignItems:"center",justifyContent:"center",padding:4,gap:1,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,borderRadius:8},
  metricLabel:{textAlign:"center",fontSize:11,lineHeight:15},
  heading:{fontSize:15,lineHeight:20},
  quickRow:{gap:4},
  quickAction:{flex:1,minWidth:0,minHeight:48,alignItems:"center",justifyContent:"center",gap:2},
  quickIcon:{width:30,height:30,borderRadius:6,backgroundColor:colors.primarySoft,alignItems:"center",justifyContent:"center"},
  headerRow:{alignItems:"center",justifyContent:"space-between",gap:spacing.sm},
  resultTrack:{height:6,backgroundColor:colors.surfaceMuted,borderRadius:radius.pill,overflow:"hidden",gap:2},
  record:{gap:6,padding:10,borderRadius:8},
  nextMatch:{gap:6,padding:10,borderRadius:8},
  fixtureTeams:{alignItems:"center",justifyContent:"space-around",gap:spacing.sm},
  fixtureTeam:{flex:1,alignItems:"center",gap:spacing.xs,minWidth:0},
  fixtureLogo:{width:34,height:34,borderRadius:radius.md,backgroundColor:colors.primarySoft},
  fixtureName:{textAlign:"center",fontSize:13,lineHeight:18},
  buttons:{gap:spacing.sm,alignItems:"stretch"},
  button:{flex:1,minWidth:0,minHeight:44,paddingHorizontal:4,paddingVertical:4,borderRadius:6},
  lineupStatus:{flexDirection:"row",gap:spacing.xs,alignItems:"center"},
  attentionCard:{gap:6,padding:10,borderRadius:8},
  attentionRow:{alignItems:"center",gap:6,paddingVertical:4,borderTopWidth:1,borderTopColor:colors.border,minHeight:44},
  attentionBody:{flex:1,minWidth:0},
  attentionIcon:{width:26,height:26,borderRadius:6,
    backgroundColor:colors.primarySoft,alignItems:"center",justifyContent:"center"},
  countBadge:{paddingHorizontal:spacing.sm,minWidth:30,alignItems:"center",
    borderRadius:radius.pill,backgroundColor:colors.primarySoft,paddingVertical:spacing.xs},
  emptyAttention:{alignItems:"center",gap:spacing.sm,paddingVertical:spacing.lg},
  partialError:{gap:spacing.sm},
  quickActions:{gap:4},
  pressed:{opacity:.7},
});

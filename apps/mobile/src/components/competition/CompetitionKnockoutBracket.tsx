import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import type {CompetitionDto,CompetitionMatchDto} from "@leaguekick/contracts";
import {router} from "expo-router";
import {Image,ScrollView,Pressable,StyleSheet,View} from "react-native";
import {useMemo} from "react";
import {resolveMediaImageUrl} from "../../lib/api";
import {knockoutRoundColumns,verifiedKnockoutConnections,knockoutBracketLayout} from "../../lib/competition-detail-standings";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {Card} from "../ui/Card";

const finished=(m:CompetitionMatchDto)=>m.status==="COMPLETED"||m.status==="CORRECTED";
export function CompetitionKnockoutBracket({competition}:{competition:CompetitionDto}){
  const {t,isRTL}=useLocale();
  const rounds=useMemo(()=>knockoutRoundColumns(competition.matches),[competition.matches]);
  const connections=useMemo(()=>verifiedKnockoutConnections(competition.matches),[competition.matches]);
  const layout=useMemo(()=>knockoutBracketLayout(competition.matches),[competition.matches]);
  const teams=useMemo(()=>new Map(competition.teams.map(team=>[team.teamId,team])),[competition.teams]);
  const left=(x:number)=>isRTL?layout.width-x-layout.cardWidth:x;
  const line=(x:number,y:number,w:number,h:number,color:string,key:string)=><View key={key} pointerEvents="none" style={{position:"absolute",left:x,top:y,width:Math.max(2,w),height:Math.max(2,h),backgroundColor:color}}/>;
  const connected=new Map(connections.map(item=>[item.sourceMatchId,item]));
  const open=(id:string)=>router.push({pathname:"/competitions/[competitionId]/matches/[matchId]",
    params:{competitionId:competition.id,matchId:id}});
  if(rounds.length===0)return null;
  return <Card testID="competition-phase4-visual-bracket" style={styles.wrapper}>
    <View style={[styles.head,{flexDirection:isRTL?"row-reverse":"row"}]}>
      <View style={styles.icon}><Ionicons name="git-branch-outline" size={21} color={colors.primary}/></View>
      <View style={{flex:1}}>
        <AppText weight="bold" variant="bodyLarge">{t("competition.detail.bracketTitle")}</AppText>
        <AppText variant="caption" muted>{t("competition.detail.bracketHint")}</AppText>
      </View>
    </View>
    <ScrollView horizontal testID="competition-visual-bracket-scroll"
      showsHorizontalScrollIndicator={false} directionalLockEnabled nestedScrollEnabled
      contentContainerStyle={styles.columns}>
      <View testID="competition-connected-bracket" style={{width:layout.width,height:layout.height,position:"relative"}}>
        {layout.links.flatMap(edge=>{
          const source=layout.nodes.get(edge.source),target=layout.nodes.get(edge.target);if(!source||!target)return [];
          const x1=left(source.x)+(isRTL?0:layout.cardWidth),x2=left(target.x)+(isRTL?layout.cardWidth:0);
          const y1=source.y+layout.cardHeight/2,y2=target.y+layout.cardHeight/2,mid=isRTL?x1-layout.columnGap/2:x1+layout.columnGap/2;
          const color=edge.confirmed?colors.success:colors.border;
          return [line(Math.min(x1,mid),y1,Math.abs(mid-x1),2,color,edge.source+"-a"),line(mid,Math.min(y1,y2),2,Math.abs(y2-y1),color,edge.source+"-b"),line(Math.min(mid,x2),y2,Math.abs(x2-mid),2,color,edge.source+"-c")];
        })}
      {rounds.map((column,index)=><View testID={`competition-visual-round-${column.round}`}
        key={column.round} style={[styles.column,{position:"absolute",left:left(index*(layout.cardWidth+layout.columnGap)),width:layout.cardWidth,height:layout.height}] } pointerEvents="box-none">
        <View style={[styles.columnHead,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <Ionicons name={column.isFinal?"trophy-outline":"git-branch-outline"} size={18}
            color={colors.primary}/>
          <AppText weight="bold" style={{flex:1}} numberOfLines={1}>
            {column.isFinal?t("competition.detail.bracketFinal"):
              t("competition.round",{number:column.round})}
          </AppText>
          <AppText variant="caption" muted>{column.matches.length}</AppText>
        </View>
        <View style={styles.roundMatches}>
          {column.matches.map(match=>{
            const verified=finished(match)&&match.homeScore!==null&&match.awayScore!==null;
            const winner=verified?match.winnerTeamId:null;
            const next=connected.get(match.id);
            const node=layout.nodes.get(match.id)!;
            const hasScore=(verified||match.status==="IN_PROGRESS")&&match.homeScore!==null&&match.awayScore!==null;
            return <Pressable testID={`competition-visual-match-${match.id}`}
              key={match.id} accessibilityRole="button"
              accessibilityLabel={`${match.homeTeamName??t("competition.tbd")} –
                ${match.awayTeamName??t("competition.tbd")}`}
              onPress={()=>open(match.id)} style={({pressed})=>[
                styles.fixture,{position:"absolute",left:0,top:node.y-layout.headingHeight,height:layout.cardHeight,width:layout.cardWidth},pressed&&styles.pressed,
                match.status==="IN_PROGRESS"&&styles.liveBorder,
              ]}>
              <View style={[styles.fixtureMeta,{flexDirection:isRTL?"row-reverse":"row"}]}>
                <AppText variant="caption" muted style={{flex:1}}>
                  {t("competition.detail.matchNumber",{number:match.slotNumber})}
                </AppText>
                <AppText variant="caption" weight="semibold"
                  style={{color:match.status==="IN_PROGRESS"?colors.danger:colors.textMuted}}>
                  {t(`competition.matchStatus.${match.status}` as never)}
                </AppText>
              </View>
              {(["HOME","AWAY"] as const).map(side=>{
                const isHome=side==="HOME";
                const name=isHome?match.homeTeamName:match.awayTeamName;
                const team=isHome?match.homeTeamId:match.awayTeamId;
                const score=isHome?match.homeScore:match.awayScore;
                const logo=resolveMediaImageUrl(team?teams.get(team)?.logoUrl??null:null);
                return <View key={side} style={[styles.team,
                  {flexDirection:isRTL?"row-reverse":"row"},
                  Boolean(winner&&winner===team)&&styles.winner]}>
                  {logo?<Image source={{uri:logo}} resizeMode="contain" style={styles.crest}/>:<Ionicons name={winner&&winner===team?"checkmark-circle":"shield-outline"} size={16} color={winner&&winner===team?colors.success:colors.textMuted}/>}
                  <AppText numberOfLines={1} weight={winner&&winner===team?"bold":"medium"}
                    style={{flex:1}}>{name??t("competition.tbd")}</AppText>
                  <AppText weight="bold" forceLtr style={{color:colors.primary}}>
                    {hasScore?score:"–"}
                  </AppText>
                </View>;
              })}
              {next?<View testID={`competition-visual-advanced-${match.id}`}
                style={[styles.progression,{flexDirection:isRTL?"row-reverse":"row"}]}>
                <Ionicons name="arrow-forward-outline" size={15} color={colors.primary}/>
                <AppText variant="caption" numberOfLines={1} weight="semibold" style={{flex:1,color:colors.primary}}>
                  {t("competition.detail.officialAdvance",{
                    round:next.nextRound,
                    side:t(next.side==="HOME"?"competition.detail.homeSide":"competition.detail.awaySide"),
                  })}
                </AppText>
              </View>:null}
            </Pressable>;
          })}
        </View>
      </View>)}
      </View>
    </ScrollView>
    <View style={[styles.foot,{flexDirection:isRTL?"row-reverse":"row"}]}>
      <Ionicons name="information-circle-outline" size={17} color={colors.primary}/>
      <AppText variant="caption" muted style={{flex:1}}>
        {t("competition.detail.bracketNotProjected")}
      </AppText>
    </View>
  </Card>;
}
const styles=StyleSheet.create({
  wrapper:{gap:10,padding:10,shadowOpacity:0,elevation:0},
  head:{alignItems:"center",gap:spacing.sm,paddingHorizontal:spacing.xs},
  icon:{width:38,height:38,alignItems:"center",justifyContent:"center",
    borderRadius:radius.md,backgroundColor:colors.primarySoft},
  columns:{alignItems:"flex-start",gap:spacing.sm,paddingBottom:spacing.sm},
  column:{gap:0},
  columnHead:{alignItems:"center",gap:spacing.xs,backgroundColor:colors.primarySoft,
    height:40,paddingHorizontal:spacing.sm,borderRadius:radius.sm},
  roundMatches:{position:"absolute",top:48,left:0,right:0,bottom:0},
  fixture:{padding:6,gap:2,borderRadius:10,
    borderColor:colors.border,borderWidth:1,backgroundColor:colors.surface},
  pressed:{backgroundColor:colors.primarySoft},
  liveBorder:{borderColor:colors.danger},
  fixtureMeta:{gap:spacing.xs,alignItems:"center"},
  crest:{width:20,height:20},
  team:{alignItems:"center",gap:6,minHeight:29,paddingVertical:2,
    borderRadius:radius.sm,paddingHorizontal:spacing.xs},
  winner:{backgroundColor:"#EAF7EF"},
  progression:{gap:5,alignItems:"center",backgroundColor:colors.primarySoft,
    padding:2,borderRadius:radius.sm},
  connect:{alignSelf:"center",paddingTop:spacing.xs},
  foot:{gap:spacing.xs,alignItems:"center",paddingHorizontal:spacing.xs},
});

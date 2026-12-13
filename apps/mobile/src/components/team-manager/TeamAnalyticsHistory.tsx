import Ionicons from "@expo/vector-icons/Ionicons";
import {colors} from "@leaguekick/design-tokens";
import {router} from "expo-router";
import {useEffect,useMemo,useState} from "react";
import {Modal,Pressable,ScrollView,StyleSheet,View} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {Card} from "../ui/Card";
import {TextField} from "../ui/TextField";
import {OptionSelect} from "../ui/OptionSelect";
import {formatCompetitionDateTime} from "../../lib/date-time";
import {scopedTeamAnalytics,rankedPlayerMetrics,type AnalyticsDetails,type AnalyticsFilters,type AnalyticsFixture} from "../../lib/team-manager-analytics";
import {historyYear,teamRecords,datedResults} from "../../lib/team-manager-history";
import type {TeamGrowthHistory} from "../../lib/api";

export function TeamAnalyticsHistory({details,filters,teamId,competitions,scopeLabel}:{details:AnalyticsDetails;filters:AnalyticsFilters;teamId:string;competitions:TeamGrowthHistory[];scopeLabel:string}){
 const {t,language,isRTL}=useLocale(),l=(en:string,fa:string,ps:string)=>language==="fa-AF"?fa:language==="ps-AF"?ps:en,tr=(key:string)=>t(`tm3.${key}` as never);
 const [query,setQuery]=useState(""),[outcome,setOutcome]=useState("ALL"),[year,setYear]=useState("ALL"),[selected,setSelected]=useState<string|null>(null),[limit,setLimit]=useState(20),[matchLimit,setMatchLimit]=useState(15),[standingLimit,setStandingLimit]=useState(20);
 useEffect(()=>{setLimit(20);setSelected(null);},[filters.competitionId,filters.season,filters.range,teamId,year,outcome,query]);
 useEffect(()=>{setMatchLimit(15);setStandingLimit(20);},[selected]);
 const accepted=useMemo(()=>competitions.filter(c=>c.registrationStatus==="ACCEPTED"),[competitions]);
 const finish=(c:TeamGrowthHistory)=>c.finish??"UNVERIFIED";
 const complete=accepted.every(c=>c.finish!==undefined);
 const all=useMemo(()=>scopedTeamAnalytics(details,teamId,{competitionId:"ALL",season:"ALL",range:"ALL"}),[details,teamId]);
 const scoped=useMemo(()=>scopedTeamAnalytics(details,teamId,filters),[details,teamId,filters]);
 const records=useMemo(()=>teamRecords(details,teamId,accepted),[details,teamId,accepted]);
 const achieved=accepted.filter(c=>["CHAMPION","RUNNER_UP","THIRD"].includes(finish(c))).sort((a,b)=>(b.completedAt??b.endsAt??b.startsAt??"").localeCompare(a.completedAt??a.endsAt??a.startsAt??"")||a.id.localeCompare(b.id));
 const participation=accepted.filter(c=>all.matches.some(m=>m.competitionId===c.id));
 const years=[...new Set(accepted.map(historyYear).filter((v):v is string=>!!v))].sort((a,b)=>b.localeCompare(a));
 const filtered=accepted.filter(c=>(filters.competitionId==="ALL"||c.id===filters.competitionId)&&
  (filters.season==="ALL"||historyYear(c)===filters.season||scoped.matchingCompetitionIds.has(c.id))&&
  (filters.range==="ALL"||scoped.matchingCompetitionIds.has(c.id))&&(year==="ALL"||historyYear(c)===year)&&
  (outcome==="ALL"||outcome==="COMPLETED"&&["COMPLETED","ARCHIVED"].includes(c.status)||finish(c)===outcome)&&c.name.toLowerCase().includes(query.trim().toLowerCase())).sort((a,b)=>(b.completedAt??b.endsAt??b.startsAt??"").localeCompare(a.completedAt??a.endsAt??a.startsAt??"")||a.id.localeCompare(b.id));
 const groups=new Map<string,TeamGrowthHistory[]>();for(const c of filtered.slice(0,limit)){const key=historyYear(c)??l("Undated","بدون تاریخ","بې نېټې");groups.set(key,[...(groups.get(key)??[]),c]);}
 const selectedCompetition=accepted.find(c=>c.id===selected);
 const report=selectedCompetition?scopedTeamAnalytics(details,teamId,{competitionId:selectedCompetition.id,season:"ALL",range:"ALL"}):null;
 const reportMatches=report?[...report.matches].sort((a,b)=>(a.startsAt??"").localeCompare(b.startsAt??"")||a.id.localeCompare(b.id)):[];
 const row={flexDirection:isRTL?"row-reverse" as const:"row" as const,alignItems:"center" as const,gap:6};
 const formatLabel=(c:TeamGrowthHistory)=>c.format==="LEAGUE"?l("League","لیگ","لیګ"):c.format==="KNOCKOUT"?l("Knockout","حذفی","حذفي"):l("Group + knockout","گروهی و حذفی","ګروپي او حذفي");
 const resultLabel=(c:TeamGrowthHistory)=>{switch(finish(c)){
  case "CHAMPION":return l("Champion","قهرمان","اتل");case "RUNNER_UP":return l("Runner-up","نایب قهرمان","دوهم مقام");case "THIRD":return l("Third place","مقام سوم","دریم مقام");
  case "FINISHED":return c.position!=null?l("Position","مقام","مقام")+" "+c.position:l("Finished","پایان یافته","بشپړ شوی");
  case "ELIMINATED":return c.roundsFromFinal===1?l("Semi-final","نیمه‌نهایی","نیمه پایلوبه"):c.roundsFromFinal===2?l("Quarter-final","ربع نهایی","ربع پایلوبه"):l("Eliminated · round","حذف · دور","حذف · پړاو")+" "+(c.eliminatedRound??"—");
  case "GROUP_EXIT":return l("Group stage exit","حذف در گروه","ګروپي پړاو");
  case "ONGOING":return l("Not completed","تکمیل نشده","بشپړ شوی نه دی");case "CANCELLED":return l("Cancelled","لغوشده","لغوه شوی");default:return l("Outcome unverified","نتیجه تأیید نشده","پایله نه ده تایید شوې");
 }};
 const iconFor=(c:TeamGrowthHistory)=>finish(c)==="CHAMPION"?"trophy-outline" as const:finish(c)==="RUNNER_UP"||finish(c)==="THIRD"?"medal-outline" as const:"shield-outline" as const;
 const colorFor=(c:TeamGrowthHistory)=>finish(c)==="CHAMPION"?"#a47b27":finish(c)==="RUNNER_UP"?"#8995a3":finish(c)==="THIRD"?"#aa7149":colors.textMuted;
 const stat=(label:string,value:string|number)=><View key={label} style={{flex:1,minWidth:0,alignItems:"center",gap:2}}><AppText weight="semibold" forceLtr style={{fontSize:17,lineHeight:23}}>{value}</AppText><AppText variant="caption" muted style={{fontSize:11,textAlign:"center"}}>{label}</AppText></View>;
 const record=(label:string,value:string,description?:string,match?:AnalyticsFixture)=><Pressable key={label} accessibilityRole={match?"button":undefined} disabled={!match} onPress={()=>{if(match)openMatch(match);}} style={[row,styles.item,{minHeight:44}]}><View style={{flex:1,minWidth:0,gap:2}}><AppText weight="medium" style={{fontSize:13}}>{label}</AppText>{description?<AppText variant="caption" muted>{description}</AppText>:null}</View><AppText weight="semibold" forceLtr style={{fontSize:14}}>{value}</AppText>{match?<Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={14} color={colors.textMuted}/>:null}</Pressable>;
 function openMatch(m:AnalyticsFixture){setSelected(null);router.push({pathname:"/competitions/[competitionId]/matches/[matchId]",params:{competitionId:m.competitionId,matchId:m.id,managerTeamId:teamId}});}
 function statFor(c:TeamGrowthHistory){return scopedTeamAnalytics(details,teamId,{competitionId:c.id,season:"ALL",range:"ALL"}).stats;}
 function matchLabel(m:AnalyticsFixture){const finalRound=selectedCompetition?.finalRound,rounds=finalRound!=null&&m.roundNumber!=null?finalRound-m.roundNumber:null;
 return m.stage==="KNOCKOUT"?(rounds===0?l("Final","نهایی","پایلوبه"):rounds===1?l("Semi-final","نیمه‌نهایی","نیمه پایلوبه"):rounds===2?l("Quarter-final","ربع نهایی","ربع پایلوبه"):l("Knockout round","دور حذفی","حذفي پړاو")+" "+(m.roundNumber??"—")):m.stage==="GROUP"?l("Group round","دور گروهی","ګروپي پړاو")+" "+(m.roundNumber??"—"):l("Matchday","روز مسابقه","د لوبې ورځ")+" "+(m.roundNumber??"—");}
 return <View testID="tm7-history" style={{gap:8}}>
 <Card style={styles.card}><View style={row}><AppText weight="semibold" style={{flex:1,fontSize:15}}>{l("Trophy cabinet","افتخارات تیم","د لوبډلې ویاړونه")}</AppText><AppText variant="caption" muted>{l("All time","تمام دوران","ټول وخت")}</AppText></View>
 {!complete||accepted.some(c=>finish(c)==="UNVERIFIED")?<AppText variant="caption" muted>{l("Some outcomes are not yet verified.","برخی نتایج هنوز تأیید نشده‌اند.","ځینې پایلې لا نه دي تایید شوې.")}</AppText>:null}
 <View style={row}>{[{finish:"CHAMPION",label:l("Champions","قهرمانی","اتلولۍ"),color:"#a47b27"},{finish:"RUNNER_UP",label:l("Runners-up","نایب قهرمانی","دوهم مقام"),color:"#8995a3"},{finish:"THIRD",label:l("Third place","مقام سوم","دریم مقام"),color:"#aa7149"}].map(m=><View key={m.finish} style={{flex:1,minWidth:0,padding:6,gap:3,alignItems:"center",backgroundColor:colors.surfaceMuted,borderRadius:6}}><Ionicons name={m.finish==="CHAMPION"?"trophy-outline":"medal-outline"} size={21} color={m.color}/><AppText weight="semibold" style={{fontSize:19}}>{complete?accepted.filter(c=>finish(c)===m.finish).length:"—"}</AppText><AppText variant="caption" muted style={{textAlign:"center",fontSize:11}}>{m.label}</AppText></View>)}</View>
 <View style={[row,{paddingVertical:5}]}>{stat(l("Competitions played","رقابت‌های انجام‌شده","ترسره شوې سیالۍ"),participation.length)}{stat(l("Official matches","بازی‌های رسمی","رسمي لوبې"),all.stats.played)}</View>
 {achieved[0]?<Pressable accessibilityRole="button" onPress={()=>setSelected(achieved[0]!.id)} style={[row,styles.item]}><Ionicons name={iconFor(achieved[0])} size={23} color={colorFor(achieved[0])}/><View style={{flex:1,minWidth:0,gap:2}}><AppText variant="caption" muted>{l("Latest achievement","آخرین افتخار","وروستی ویاړ")}</AppText><AppText weight="medium" style={{fontSize:14}}>{achieved[0].name}</AppText><AppText variant="caption" muted>{resultLabel(achieved[0])} · {historyYear(achieved[0])??"—"}</AppText></View><Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={15} color={colors.textMuted}/></Pressable>:null}
 <AppText variant="caption" muted>{l("Only confirmed outcomes count. Offered rewards are not earned trophies.","فقط نتایج تأییدشده حساب می‌شوند؛ جوایز پیشنهادی افتخار کسب‌شده نیستند.","یوازې تایید شوې پایلې حسابېږي؛ وړاندیز شوې جایزې ترلاسه شوي ویاړونه نه دي.")}</AppText>
 </Card>
 <Card style={styles.card}><AppText weight="semibold" style={{fontSize:15}}>{l("Competition history","تاریخچه رقابت‌ها","د سیالیو تاریخ")}</AppText><AppText variant="caption" muted>{scopeLabel}</AppText>
 <TextField compact hideLabel label={l("Search competitions","جستجوی رقابت‌ها","سیالۍ ولټوئ")} value={query} onChangeText={setQuery} maxLength={100}/>
 <View style={row}><View style={{flex:1,minWidth:0}}><OptionSelect compact hideLabel label={l("Year","سال","کال")} value={year} options={[{value:"ALL",label:l("All years","همه سال‌ها","ټول کلونه")},...years.map(y=>({value:y,label:y}))]} onChange={setYear}/></View><View style={{flex:1,minWidth:0}}><OptionSelect compact hideLabel label={l("Outcome","نتیجه","پایله")} value={outcome} options={[{value:"ALL",label:l("All results","همه نتایج","ټولې پایلې")},{value:"CHAMPION",label:l("Champions","قهرمان","اتلان")},{value:"RUNNER_UP",label:l("Runners-up","نایب قهرمان","دوهم مقام")},{value:"THIRD",label:l("Third place","مقام سوم","دریم مقام")},{value:"COMPLETED",label:l("Completed","پایان یافته","بشپړ شوي")},{value:"ONGOING",label:l("Not completed","تکمیل نشده","نه بشپړ شوي")},{value:"ELIMINATED",label:l("Eliminated","حذف شده","حذف شوي")},{value:"GROUP_EXIT",label:l("Group exit","حذف گروهی","ګروپي حذف")},{value:"CANCELLED",label:l("Cancelled","لغوشده","لغوه شوي")},{value:"UNVERIFIED",label:l("Unverified","تأیید نشده","نه تایید شوي")}]} onChange={setOutcome}/></View></View>
 {!filtered.length?<AppText muted>{tr("noHistory")}</AppText>:null}
 {[...groups.entries()].map(([y,items])=><View key={y} style={{gap:6}}><View style={row}><AppText weight="semibold" style={{fontSize:14}}>{y}</AppText><View style={{flex:1,height:StyleSheet.hairlineWidth,backgroundColor:colors.border}}/><AppText variant="caption" muted>{items.length}</AppText></View>{items.map(c=>{const s=statFor(c);return <Pressable key={c.id} accessibilityRole="button" onPress={()=>setSelected(c.id)} style={{gap:7,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border,borderRadius:7,padding:8}}><View style={row}><Ionicons name={iconFor(c)} size={22} color={colorFor(c)}/><View style={{flex:1,minWidth:0,gap:2}}><AppText weight="semibold" style={{fontSize:14}}>{c.name}</AppText><AppText variant="caption" muted>{formatLabel(c)} · {resultLabel(c)}</AppText></View><Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={15} color={colors.textMuted}/></View><View style={[row,{borderTopWidth:StyleSheet.hairlineWidth,borderColor:colors.border,paddingTop:5}]}>{stat(tr("played"),s.played)}{stat(tr("wins"),s.wins)}{stat(tr("draws"),s.draws)}{stat(tr("goals"),s.goalsFor)}</View></Pressable>;})}</View>)}
 {filtered.length>limit?<Button variant="secondary" label={l("Load more","بیشتر","نور")} onPress={()=>setLimit(v=>v+20)}/>:null}</Card>
 <Card style={styles.card}><View style={row}><AppText weight="semibold" style={{flex:1,fontSize:15}}>{l("Team records","رکوردهای تیم","د لوبډلې ریکارډونه")}</AppText><AppText variant="caption" muted>{l("All time","تمام دوران","ټول وخت")}</AppText></View>
 {record(l("Biggest victory","بزرگترین برد","تر ټولو لویه بریا"),records.biggest?records.biggest.gf+"–"+records.biggest.ga:"—",records.biggest?.m.opponentName??undefined,records.biggest?.m)}
 {record(l("Longest winning streak","بیشترین برد متوالی","تر ټولو اوږدې بریاوې"),records.streaks.dated?String(records.streaks.longestWinning):"—")}
 {record(l("Longest unbeaten streak","بیشترین بازی بدون باخت","تر ټولو اوږده بې ماتې لړۍ"),records.streaks.dated?String(records.streaks.longestUnbeaten):"—")}
 {record(l("All-time top scorer","بهترین گلزن تاریخ","د ټول وخت غوره ګول وهونکی"),records.scorer[0]?.value?.toString()??"—",records.scorer.map(r=>r.player.displayName).join(" · "))}
 {record(l("Most appearances","بیشترین بازی","ډېرې لوبې"),records.appearances[0]?.value?.toString()??"—",records.appearances.map(r=>r.player.displayName).join(" · "))}
 {record(l("Most successful season","موفق‌ترین فصل","تر ټولو بریالی فصل"),records.seasons[0]?.[1]?.toString()??"—",records.seasons.map(s=>s[0]).join(" · "))}
 {records.played!==records.dated?<AppText variant="caption" muted>{l("Streaks exclude undated matches.","رکوردهای متوالی بازی‌های بدون تاریخ را شامل نمی‌شوند.","پرله‌پسې ریکارډونه بې نېټې لوبې نه حسابوي.")}</AppText>:null}
 </Card>
 {selectedCompetition&&report?<Modal visible animationType="slide" onRequestClose={()=>setSelected(null)}><SafeAreaView style={{flex:1,backgroundColor:colors.background}}><View style={[row,{paddingHorizontal:10,minHeight:44}]}><AppText weight="semibold" style={{flex:1,fontSize:16}}>{l("Competition report","گزارش رقابت","د سیالۍ راپور")}</AppText><Button variant="ghost" label={t("common.cancel")} onPress={()=>setSelected(null)}/></View><ScrollView contentContainerStyle={{padding:10,gap:8}}>
 <Card style={styles.card}><View style={row}><Ionicons name={iconFor(selectedCompetition)} size={29} color={colorFor(selectedCompetition)}/><View style={{flex:1,minWidth:0,gap:3}}><AppText weight="semibold" style={{fontSize:17}}>{selectedCompetition.name}</AppText><AppText variant="caption" muted>{formatLabel(selectedCompetition)} · {resultLabel(selectedCompetition)}</AppText><AppText variant="caption" muted>{l("Full competition","تمام رقابت","ټوله سیالي")}</AppText></View></View>
 <View style={row}>{stat(tr("played"),report.stats.played)}{stat(tr("wins"),report.stats.wins)}{stat(tr("draws"),report.stats.draws)}</View>
 <View style={row}>{stat(tr("goalsFor"),report.stats.goalsFor)}{stat(tr("goalsAgainst"),report.stats.goalsAgainst)}{stat(tr("winRate"),report.stats.played?report.stats.winRate+"%":"—")}</View></Card>
 {selectedCompetition.standings?.length?<Card style={styles.card}><AppText weight="semibold" style={{fontSize:15}}>{l("Final standings","جدول نهایی","وروستی جدول")}</AppText><View style={row}><AppText variant="caption" muted style={{width:26}}>#</AppText><AppText variant="caption" muted style={{flex:1}}>{l("Team","تیم","لوبډله")}</AppText>{["MP","GD","Pts"].map(v=><AppText key={v} variant="caption" muted style={{width:30,textAlign:"center"}}>{v}</AppText>)}</View>{selectedCompetition.standings.slice(0,standingLimit).map(s=><View key={s.teamId} style={[row,styles.item,s.teamId===teamId&&{backgroundColor:colors.primarySoft}]}><AppText style={{width:26,fontSize:13}}>{s.position}</AppText><AppText weight={s.teamId===teamId?"semibold":"regular"} style={{flex:1,fontSize:13}}>{s.teamName}</AppText>{[s.played,s.goalDifference,s.points].map((v,i)=><AppText key={i} forceLtr style={{width:30,textAlign:"center",fontSize:12}}>{v}</AppText>)}</View>)}{selectedCompetition.standings.length>standingLimit?<Button variant="ghost" label={l("Load more","بیشتر","نور")} onPress={()=>setStandingLimit(v=>v+20)}/>:null}</Card>:null}
 <Card style={styles.card}><AppText weight="semibold" style={{fontSize:15}}>{l("Competition journey","مسیر رقابت","د سیالۍ سفر")}</AppText>
 {!reportMatches.length?<AppText muted>{t("tm7.noVerifiedMatches")}</AppText>:null}
 {reportMatches.slice(0,matchLimit).map(m=>{const home=m.homeTeamId===teamId,gf=home?m.homeScore:m.awayScore,ga=home?m.awayScore:m.homeScore;return <Pressable key={m.id} accessibilityRole="button" onPress={()=>openMatch(m)} style={[row,styles.item,{minHeight:48}]}><View style={{flex:1,minWidth:0,gap:2}}><AppText weight="medium" style={{fontSize:13}}>{m.opponentName??"—"}</AppText><AppText variant="caption" muted>{matchLabel(m)}{m.stage==="KNOCKOUT"&&gf===ga&&m.winnerTeamId?" · "+(m.winnerTeamId===teamId?l("Advanced","صعود","بل پړاو ته"):l("Eliminated","حذف","حذف شوی")):""}{m.startsAt?" · "+formatCompetitionDateTime(m.startsAt,language):""}</AppText></View><AppText weight="semibold" forceLtr style={{fontSize:14}}>{gf} : {ga}</AppText><Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={14} color={colors.textMuted}/></Pressable>;})}
 {reportMatches.length>matchLimit?<Button variant="secondary" label={l("Load more","بیشتر","نور")} onPress={()=>setMatchLimit(v=>v+15)}/>:null}</Card>
 <Card style={styles.card}><AppText weight="semibold" style={{fontSize:15}}>{l("Competition leaders","بازیکنان برتر رقابت","د سیالۍ غوره لوبغاړي")}</AppText>{([{metric:"GOALS",name:l("Top scorer","بهترین گلزن","غوره ګول وهونکی")},{metric:"ASSISTS",name:l("Top assists","بیشترین پاس گل","ډېر ګول پاسونه")}] as const).map(m=>{const leaders=rankedPlayerMetrics(report.players,m.metric).filter(p=>p.rank===1&&p.value!=null&&p.value>0);return record(m.name,leaders[0]?.value?.toString()??"—",leaders.map(p=>p.player.displayName).join(" · "));})}</Card>
 {selectedCompetition.rewards.length?<Card style={styles.card}><AppText weight="semibold">{tr("offeredRewards")}</AppText>{selectedCompetition.rewards.map((r,i)=><AppText key={i} variant="caption">{r.title} · {r.prize}</AppText>)}<AppText variant="caption" muted>{tr("rewardCaution")}</AppText></Card>:null}
 <Button variant="secondary" label={tr("competitionDetails")} onPress={()=>{setSelected(null);router.push({pathname:"/competitions/[competitionId]",params:{competitionId:selectedCompetition.id}});}}/>
 </ScrollView></SafeAreaView></Modal>:null}
 </View>;
}
const styles=StyleSheet.create({card:{padding:10,gap:8,borderRadius:8},item:{borderTopWidth:StyleSheet.hairlineWidth,borderColor:colors.border,paddingVertical:7}});

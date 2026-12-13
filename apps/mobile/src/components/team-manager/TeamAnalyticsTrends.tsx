import Ionicons from "@expo/vector-icons/Ionicons";
import {colors} from "@leaguekick/design-tokens";
import {router} from "expo-router";
import {useEffect,useMemo,useState} from "react";
import {Pressable,View,StyleSheet,useWindowDimensions} from "react-native";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {Card} from "../ui/Card";
import {Button} from "../ui/Button";
import {OptionSelect} from "../ui/OptionSelect";
import {formatCompetitionDateTime} from "../../lib/date-time";
import {datedResults,previousAnalytics,streaks,trendBuckets,type PeriodMode} from "../../lib/team-manager-history";
import {scopedTeamAnalytics,type AnalyticsDetails,type AnalyticsFilters} from "../../lib/team-manager-analytics";
import type {TeamGrowthHistory} from "../../lib/api";
type Metric="GOALS"|"WIN_RATE"|"CLEAN_SHEETS"|"RESULTS";
export function TeamAnalyticsTrends({details,filters,teamId,competitions,scopeLabel}:{details:AnalyticsDetails;filters:AnalyticsFilters;teamId:string;competitions:TeamGrowthHistory[];scopeLabel:string}){
 const {t,language,isRTL}=useLocale(),{width,fontScale}=useWindowDimensions();
 const l=(en:string,fa:string,ps:string)=>language==="fa-AF"?fa:language==="ps-AF"?ps:en;
 const [mode,setMode]=useState<PeriodMode>("MONTH"),[metric,setMetric]=useState<Metric>("GOALS"),[page,setPage]=useState(0),[limit,setLimit]=useState(10);
 useEffect(()=>{setPage(0);setLimit(10);},[filters.competitionId,filters.season,filters.range,mode,teamId]);
 const scoped=useMemo(()=>scopedTeamAnalytics(details,teamId,filters),[details,teamId,filters]);
 const buckets=useMemo(()=>trendBuckets(scoped.matches,teamId,mode),[scoped.matches,teamId,mode]);
 const recent=useMemo(()=>datedResults(scoped.matches,teamId).reverse(),[scoped.matches,teamId]);
 const streak=streaks(scoped.matches,teamId),previous=previousAnalytics(details,teamId,filters);
 const pageSize=fontScale>1.25?3:width<380?4:6,pages=Math.max(1,Math.ceil(buckets.length/pageSize)),safePage=Math.min(page,pages-1);
 const end=buckets.length-safePage*pageSize,shown=buckets.slice(Math.max(0,end-pageSize),end);
 const row={flexDirection:isRTL?"row-reverse" as const:"row" as const,alignItems:"center" as const,gap:6};
 const metrics=metric==="GOALS"?[{key:"scored" as const,label:l("Scored","گل زده","وهلي ګولونه"),color:colors.primary},{key:"conceded" as const,label:l("Conceded","گل خورده","خوړلي ګولونه"),color:colors.textMuted}]:metric==="WIN_RATE"?[{key:"winRate" as const,label:l("Win rate","درصد برد","د بریا کچه"),color:colors.primary}]:metric==="CLEAN_SHEETS"?[{key:"cleanSheets" as const,label:l("Clean sheets","کلین‌شیت","پاکې پاڼې"),color:colors.primary}]:[{key:"wins" as const,label:l("Wins","برد","بریاوې"),color:colors.success},{key:"draws" as const,label:l("Draws","مساوی","مساوي"),color:colors.textMuted},{key:"losses" as const,label:l("Losses","باخت","ماتې"),color:colors.danger}];
 const max=metric==="WIN_RATE"?100:Math.max(1,...buckets.flatMap(b=>metrics.map(m=>b[m.key])));
 const stat=(label:string,value:string|number)=><View key={label} style={{flex:1,minWidth:0,gap:3,alignItems:"center"}}><AppText weight="semibold" forceLtr style={{fontSize:18,lineHeight:23}}>{value}</AppText><AppText variant="caption" muted style={{textAlign:"center"}}>{label}</AppText></View>;
 return <View testID="tm7-trends" style={{gap:8}}>
 <Card style={styles.card}><AppText weight="semibold" style={{fontSize:15}}>{l("Performance over time","روند عملکرد","د فعالیت بدلون")}</AppText><AppText variant="caption" muted>{scopeLabel}</AppText>
 <View style={row}><View style={{flex:1,minWidth:0}}><OptionSelect compact label={l("Period","دوره","موده")} value={mode} options={[{value:"MONTH",label:l("Monthly","ماهانه","میاشتنی")},{value:"WEEK",label:l("Weekly","هفتگی","اوونیز")},{value:"MATCH",label:l("Per match","هر بازی","هره لوبه")}]} onChange={v=>setMode(v as PeriodMode)}/></View><View style={{flex:1,minWidth:0}}><OptionSelect compact label={l("Metric","شاخص","شاخص")} value={metric} options={[{value:"GOALS",label:l("Goals","گل‌ها","ګولونه")},{value:"WIN_RATE",label:l("Win rate","درصد برد","د بریا کچه")},{value:"CLEAN_SHEETS",label:l("Clean sheets","کلین‌شیت","پاکې پاڼې")},{value:"RESULTS",label:l("Results","نتایج","پایلې")}]} onChange={v=>setMetric(v as Metric)}/></View></View>
 <View testID="tm91-monthly-goals" style={{gap:6}}>
 <View style={[row,{flexWrap:"wrap"}]}>{metrics.map(m=><View key={m.key} style={row}><View style={{width:8,height:8,borderRadius:2,backgroundColor:m.color}}/><AppText variant="caption" muted>{m.label}</AppText></View>)}</View>
 {!shown.length?<AppText muted>{t("tm7.noDatedMatches")}</AppText>:<>
 <View accessible accessibilityLabel={shown.map(b=>b.label+": "+metrics.map(m=>m.label+" "+b[m.key]).join(", ")).join("; ")} style={{gap:4}}>
 <View style={{height:112,flexDirection:isRTL?"row-reverse":"row",gap:5,alignItems:"flex-end",borderBottomWidth:StyleSheet.hairlineWidth,borderColor:colors.border}}>
 {shown.map(b=><View key={b.key} style={{flex:1,minWidth:0,alignItems:"center",justifyContent:"flex-end",height:112,gap:3}}><View style={{flexDirection:isRTL?"row-reverse":"row",alignItems:"flex-end",justifyContent:"center",gap:3,height:92,width:"100%"}}>{metrics.map(m=><View key={m.key} style={{width:metrics.length===1?"48%":metrics.length===2?"30%":"23%",maxWidth:24,height:b[m.key]?Math.max(2,b[m.key]/max*90):0,backgroundColor:m.color,borderTopLeftRadius:2,borderTopRightRadius:2}}/>)}</View><AppText forceLtr variant="caption" style={{fontSize:10}}>{metrics.map(m=>b[m.key]+(metric==="WIN_RATE"?"%":"")).join("/")}</AppText></View>)}
 </View>
 <View style={{flexDirection:isRTL?"row-reverse":"row",gap:5}}>{shown.map(b=><View key={b.key} style={{flex:1,minWidth:0,alignItems:"center"}}><AppText forceLtr variant="caption" style={{fontSize:10,textAlign:"center"}}>{mode==="MONTH"?b.label:b.label.slice(5)}</AppText><AppText variant="caption" muted style={{fontSize:10}}>{b.played} MP</AppText></View>)}</View>
 </View>
 {pages>1?<View style={row}><Button variant="ghost" label={l("Older","قدیمی‌تر","پخواني")} disabled={safePage>=pages-1} onPress={()=>setPage(safePage+1)}/><AppText variant="caption" style={{flex:1,textAlign:"center"}}>{safePage+1}/{pages}</AppText><Button variant="ghost" label={l("Newer","جدیدتر","نوي")} disabled={safePage===0} onPress={()=>setPage(safePage-1)}/></View>:null}
 </>}
 <AppText variant="caption" muted>{l("Only dated verified matches. Weeks begin Monday; empty periods are omitted.","فقط بازی‌های تأییدشده دارای تاریخ؛ هفته از دوشنبه آغاز می‌شود.","یوازې تایید شوې نېټه لرونکې لوبې؛ اوونۍ له دوشنبې پیلېږي.")}</AppText>
 </View></Card>
 <Card style={styles.card}><AppText weight="semibold" style={{fontSize:15}}>{l("Form and streaks","روند و رکورد متوالی","بڼه او پرله‌پسې لوبې")}</AppText>
 <View style={row}>{stat(l("Current wins","برد متوالی","پرله‌پسې بریاوې"),streak.dated?streak.winning:"—")}{stat(l("Unbeaten","بدون باخت","بې ماتې"),streak.dated?streak.unbeaten:"—")}{stat(l("Best win streak","بیشترین برد","غوره بریاوې"),streak.dated?streak.longestWinning:"—")}</View>
 {scoped.matches.length!==recent.length?<AppText variant="caption" muted>{l("Streaks exclude undated matches.","بازی‌های بدون تاریخ در روند حساب نشده‌اند.","بې نېټې لوبې نه حسابېږي.")}</AppText>:null}
 </Card>
 <Card style={styles.card}><AppText weight="semibold" style={{fontSize:15}}>{l("Previous period comparison","مقایسه دوره قبلی","د پخوانۍ مودې پرتله")}</AppText>
 {previous?<><View style={row}><AppText variant="caption" muted style={{flex:1}}>{l("Metric","شاخص","شاخص")}</AppText><AppText variant="caption" muted style={{width:64,textAlign:"center"}}>{l("Previous","قبلی","پخوانۍ")}</AppText><AppText variant="caption" muted style={{width:64,textAlign:"center"}}>{l("Current","فعلی","اوسنۍ")}</AppText></View>{([{name:l("Matches","بازی‌ها","لوبې"),key:"played"},{name:l("Win rate","درصد برد","د بریا کچه"),key:"winRate"},{name:l("Goals scored","گل زده","وهلي ګولونه"),key:"goalsFor"},{name:l("Goals conceded","گل خورده","خوړلي ګولونه"),key:"goalsAgainst"}] as const).map(m=><View key={m.key} style={[row,styles.item]}><AppText style={{flex:1,fontSize:13}}>{m.name}</AppText><AppText forceLtr style={{width:64,textAlign:"center",fontSize:13}}>{m.key==="winRate"&&!previous.played?"—":previous[m.key]+(m.key==="winRate"?"%":"")}</AppText><AppText weight="semibold" forceLtr style={{width:64,textAlign:"center",fontSize:13}}>{m.key==="winRate"&&!scoped.stats.played?"—":scoped.stats[m.key]+(m.key==="winRate"?"%":"")}</AppText></View>)}</>:<AppText variant="caption" muted>{l("Choose a 30, 90 or 365 day range with all seasons to compare equal consecutive periods.","برای مقایسه دوره‌های برابر، بازه ۳۰، ۹۰ یا ۳۶۵ روز با همه فصل‌ها را انتخاب کنید.","د برابرې مودې پرتله کولو لپاره ۳۰، ۹۰ یا ۳۶۵ ورځې او ټول فصلونه وټاکئ.")}</AppText>}
 </Card>
 <Card style={styles.card}><AppText weight="semibold" style={{fontSize:15}}>{l("Recent results","نتایج اخیر","وروستۍ پایلې")}</AppText>
 {!recent.length?<AppText muted>{t("tm7.noDatedMatches")}</AppText>:null}
 {recent.slice(0,limit).map(m=><Pressable key={m.id} accessibilityRole="button" onPress={()=>router.push({pathname:"/competitions/[competitionId]/matches/[matchId]",params:{competitionId:m.competitionId,matchId:m.id,managerTeamId:teamId}})} style={[row,styles.item,{minHeight:48}]}><View style={{width:25,height:25,borderRadius:4,alignItems:"center",justifyContent:"center",backgroundColor:m.result==="WIN"?colors.primarySoft:colors.surfaceMuted}}><AppText weight="semibold" variant="caption" style={{color:m.result==="WIN"?colors.success:m.result==="LOSS"?colors.danger:colors.textMuted}}>{t(`tm7.short.${m.result}` as never)}</AppText></View><View style={{flex:1,minWidth:0,gap:2}}><AppText weight="medium" style={{fontSize:13}}>{m.opponentName??l("Opponent unavailable","حریف نامشخص","سیال نامعلوم")}</AppText><AppText variant="caption" muted numberOfLines={2}>{competitions.find(c=>c.id===m.competitionId)?.name??t("tm7.unknownCompetition")} · {formatCompetitionDateTime(m.startsAt!,language)}</AppText></View><AppText weight="semibold" forceLtr style={{fontSize:14,color:m.result==="WIN"?colors.success:m.result==="LOSS"?colors.danger:colors.textMuted}}>{m.gf} : {m.ga}</AppText><Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={14} color={colors.textMuted}/></Pressable>)}
 {recent.length>limit?<Button variant="secondary" label={l("Load more","بیشتر","نور")} onPress={()=>setLimit(v=>v+10)}/>:null}
 </Card></View>;
}
const styles=StyleSheet.create({card:{padding:10,borderRadius:8,gap:8},item:{borderTopWidth:StyleSheet.hairlineWidth,borderColor:colors.border,paddingVertical:7}});

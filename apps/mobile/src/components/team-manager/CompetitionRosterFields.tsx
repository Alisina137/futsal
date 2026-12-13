import Ionicons from "@expo/vector-icons/Ionicons";
import {colors} from "@leaguekick/design-tokens";
import type {TeamDto} from "@leaguekick/contracts";
import {useState} from "react";
import {Image,Pressable,StyleSheet,View} from "react-native";
import {resolveMediaImageUrl,type TeamOpsCompetition} from "../../lib/api";
import {addEligibleRoster,COMPETITION_ROSTER_LIMIT,rosterDeadline} from "../../lib/team-manager-competitions";
import {rosterMatches} from "../../lib/team-manager-roster";
import {formatCompetitionDateTime} from "../../lib/date-time";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {Card} from "../ui/Card";
import {TextField} from "../ui/TextField";
import {OptionSelect} from "../ui/OptionSelect";
import {CompactActionButton} from "../ui/CompactActionEditor";
type Filter="ALL"|"SELECTED"|"UNSELECTED";
const positions=["ALL","UNSPECIFIED","GOALKEEPER","FIXO","ALA","PIVO","UNIVERSAL"] as const;
export function CompetitionRosterFields({competition,team,ids,eligible,editable,busy,onChange}:{competition:TeamOpsCompetition;team:TeamDto;ids:string[];eligible:ReadonlySet<string>;editable:boolean;busy:boolean;onChange:(ids:string[])=>void}){
 const {t,isRTL,language}=useLocale(),row=isRTL?"row-reverse" as const:"row" as const;
 const [query,setQuery]=useState(""),[position,setPosition]=useState<string>("ALL"),[filter,setFilter]=useState<Filter>("ALL");
 const members=team.members.filter(p=>editable?eligible.has(p.userId)||ids.includes(p.userId):ids.includes(p.userId));
 const invalid=ids.filter(id=>!eligible.has(id));
 const shown=members.filter(p=>rosterMatches(p,query,position)&&(filter==="ALL"||filter==="SELECTED"&&ids.includes(p.userId)||filter==="UNSELECTED"&&!ids.includes(p.userId)));
 const deadline=rosterDeadline(competition);
 const disabled=!editable||busy;
 return <View testID="tm4-roster-editor" style={{gap:8}}>
  <Card style={styles.card}>
   <AppText weight="semibold" style={styles.heading}>{competition.name}</AppText>
   <AppText variant="caption" muted>{team.name}</AppText>
   <View style={[styles.row,{flexDirection:row}]}><AppText variant="caption" muted style={{flex:1}}>{t("tm2.deadline")}</AppText><AppText variant="caption">{deadline?formatCompetitionDateTime(deadline,language):t("tm2.unscheduled")}</AppText></View>
   <View style={[styles.row,{flexDirection:row}]}><AppText weight="medium" style={{flex:1,fontSize:13}}>{t("tm2.selected")}</AppText><AppText weight="semibold" forceLtr style={{color:colors.primary}}>{ids.length}/{COMPETITION_ROSTER_LIMIT}</AppText></View>
   <View style={[styles.track,{flexDirection:row}]}><View style={{width:`${Math.min(100,ids.length/COMPETITION_ROSTER_LIMIT*100)}%`,height:5,backgroundColor:colors.primary,borderRadius:4}}/></View>
   {!editable?<AppText variant="caption" style={{color:colors.warning}}>{competition.rosterLocked?t("tm2.rosterLocked"):t("tmOverview.readOnly")}</AppText>:<AppText variant="caption" muted>{t("tm2.rosterHint")}</AppText>}
  </Card>
  {editable?<View accessibilityRole="tablist" style={[styles.row,{flexDirection:row}]}>
   {(["ALL","SELECTED","UNSELECTED"] as const).map(key=><Pressable key={key} accessibilityRole="tab" accessibilityState={{selected:filter===key}} onPress={()=>setFilter(key)} style={[styles.tab,filter===key&&{backgroundColor:colors.primarySoft}]}><AppText variant="caption" weight="medium" style={{textAlign:"center",color:filter===key?colors.primary:colors.textMuted}}>{t(`tm95b.filter.${key}` as never)}{key==="SELECTED"?" ("+ids.length+")":""}</AppText></Pressable>)}
  </View>:null}
  <TextField compact hideLabel label={t("tmPlayers.searchHint")} placeholder={t("tmPlayers.search")} value={query} onChangeText={setQuery} maxLength={100}/>
  <OptionSelect<string> compact hideLabel label={t("tmPlayers.positionFilter")} value={position} onChange={setPosition} options={positions.map(value=>({value,label:value==="ALL"?t("tmPlayers.allPositions"):t(`teams.position.${value}` as never)}))}/>
  {editable?<View style={[styles.row,{flexDirection:row}]}><CompactActionButton variant="secondary" style={{flex:1}} label={t("tm95b.selectAll")} disabled={disabled||ids.length>=COMPETITION_ROSTER_LIMIT} onPress={()=>onChange(addEligibleRoster(ids,members.filter(p=>eligible.has(p.userId)).map(p=>p.userId)))}/><CompactActionButton variant="ghost" style={{flex:1}} label={t("tm95b.clearSelection")} disabled={disabled||!ids.length} onPress={()=>onChange([])}/></View>:null}
  {invalid.length?<Card style={styles.card}><AppText variant="caption" style={{color:colors.warning}}>{t("tm40.ineligible")} ({invalid.length})</AppText>{editable?<CompactActionButton variant="secondary" label={t("tm40.removeIneligible")} disabled={busy} onPress={()=>onChange(ids.filter(id=>eligible.has(id)))}/>:null}</Card>:null}
  <Card style={{padding:0,gap:0,borderRadius:8,overflow:"hidden"}}>
   {shown.length===0?<AppText muted style={{padding:10,fontSize:13}}>{t("tmPlayers.noMatches")}</AppText>:null}
   {shown.map((player,i)=>{
    const selected=ids.includes(player.userId),valid=eligible.has(player.userId),image=resolveMediaImageUrl(player.imageUrl);
    const content=<>{editable?<Ionicons name={selected?"checkbox":"square-outline"} size={19} color={selected?colors.primary:colors.textMuted}/>:null}{image?<Image source={{uri:image}} style={styles.avatar}/>:<View style={styles.avatar}><Ionicons name="person-outline" size={14} color={colors.primary}/></View>}<View style={{flex:1,minWidth:0,gap:1}}><AppText weight="medium" style={{fontSize:13,lineHeight:18}}>{player.publicDisplayName}</AppText><AppText variant="caption" muted style={{fontSize:11,lineHeight:15}}>{t(`teams.position.${player.position}` as never)}{!valid?" · "+t("tm95b.ineligiblePlayer"):""}</AppText></View><AppText forceLtr variant="caption" weight="medium">{player.shirtNumber===null?"—":"#"+player.shirtNumber}</AppText></>;
    const style=[styles.member,{flexDirection:row},i>0&&styles.divider];
    return editable?<Pressable key={player.userId} testID={"tm95b-roster-player-"+player.userId} accessibilityRole="checkbox" accessibilityLabel={player.publicDisplayName} accessibilityState={{checked:selected,disabled:disabled||!selected&&(!valid||ids.length>=COMPETITION_ROSTER_LIMIT)}} disabled={disabled||!selected&&(!valid||ids.length>=COMPETITION_ROSTER_LIMIT)} onPress={()=>onChange(selected?ids.filter(id=>id!==player.userId):addEligibleRoster(ids,[player.userId]))} style={style}>{content}</Pressable>:<View key={player.userId} style={style}>{content}</View>;
   })}
  </Card>
 </View>;
}
const styles=StyleSheet.create({card:{padding:10,gap:6,borderRadius:8},heading:{fontSize:15,lineHeight:20},row:{alignItems:"center",gap:6},track:{height:5,borderRadius:4,backgroundColor:colors.surfaceMuted,overflow:"hidden"},tab:{flex:1,minWidth:0,minHeight:44,padding:4,borderRadius:6,justifyContent:"center",alignItems:"center",backgroundColor:colors.surface},member:{minHeight:48,alignItems:"center",paddingHorizontal:8,paddingVertical:4,gap:6},divider:{borderTopWidth:StyleSheet.hairlineWidth,borderColor:colors.border},avatar:{width:30,height:30,borderRadius:15,backgroundColor:colors.primarySoft,alignItems:"center",justifyContent:"center"}});

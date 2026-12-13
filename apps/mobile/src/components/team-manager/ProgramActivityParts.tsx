import Ionicons from "@expo/vector-icons/Ionicons";
import {colors} from "@leaguekick/design-tokens";
import {Image,Pressable,StyleSheet,View,useWindowDimensions} from "react-native";
import type {TeamMemberDto} from "@leaguekick/contracts";
import {useLocale} from "../../providers/LocaleProvider";
import {resolveMediaImageUrl,type TeamOpsActivity} from "../../lib/api";
import {formatLocalDateTimeParts} from "../../lib/date-time";
import {programDay,programActivityStatus,attendanceStatuses,type AttendanceStatus} from "../../lib/team-manager-program";
import {AppText} from "../ui/AppText";
import {CompactActionButton} from "../ui/CompactActionEditor";

const inks={AVAILABLE:colors.success,UNAVAILABLE:colors.danger,UNSURE:colors.warning,NONE:colors.textMuted};
const glyphs={TRAINING:"football-outline",MEETING:"people-outline",FRIENDLY:"flag-outline",OTHER:"calendar-outline"} as const;
export function ProgramActivityIdentity({item,now,compact=false}:{item:TeamOpsActivity;now:number;compact?:boolean}){
 const {t,language,isRTL}=useLocale();
 const status=programActivityStatus(item,now),start=formatLocalDateTimeParts(item.startsAt,language),end=formatLocalDateTimeParts(item.endsAt,language);
 return <View style={[styles.row,{flexDirection:isRTL?"row-reverse":"row"}]}>
  <View style={styles.icon}><Ionicons name={glyphs[item.kind]} size={18} color={colors.primary}/></View>
  <View style={{flex:1,minWidth:0,gap:2}}>
   <AppText weight="semibold" style={{fontSize:14,lineHeight:19}}>{item.title}</AppText>
   <AppText variant="caption" muted>{t(`tm2.kind.${item.kind}` as never)} · {t(`tm95d.activityStatus.${status}` as never)}</AppText>
   {!compact?<AppText variant="caption" muted>{start.date} · {start.time} – {programDay(item.startsAt)===programDay(item.endsAt)?end.time:end.date+" · "+end.time}</AppText>:null}
   {!compact&&item.location?<AppText variant="caption" muted>{item.location}</AppText>:null}
  </View>
 </View>;
}
export function ProgramAttendanceSummary({counts,compact=false}:{counts:readonly number[]|null;compact?:boolean}){
 const {t,isRTL}=useLocale();const {fontScale,width}=useWindowDimensions();
 if(!counts)return <AppText variant="caption" muted>{t("tm95d.rosterUnverified")}</AppText>;
 const total=counts.reduce((a,b)=>a+b,0),responded=total-(counts[3]??0);
 return <View style={{gap:5}}>
   <View style={[styles.row,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText variant="caption" weight="medium" style={{flex:1}}>{t("tm95d.responses")}</AppText><AppText variant="caption" forceLtr muted>{responded}/{total}</AppText></View>
   <View testID="tm93-attendance-bar" accessible accessibilityLabel={attendanceStatuses.map((s,i)=>(s==="NONE"?t("tm5.noResponse"):t(`tm2.rsvp.${s}` as never))+": "+(counts[i]??0)).join(", ")} style={[styles.track,{flexDirection:isRTL?"row-reverse":"row"}]}>{attendanceStatuses.map((status,i)=>counts[i]?<View key={status} style={{flex:counts[i],backgroundColor:inks[status]}}/>:null)}</View>
   <View style={[styles.row,{flexDirection:isRTL?"row-reverse":"row",flexWrap:"wrap",gap:4}]}>
    {attendanceStatuses.map((status,i)=><View key={status} style={[styles.counter,{flexBasis:compact&&width>=340&&fontScale<=1.15?"22%":"46%"}]}><AppText weight="semibold" style={{color:inks[status],fontSize:14,lineHeight:19}}>{counts[i]??0}</AppText><AppText variant="caption" style={{textAlign:"center",fontSize:11,lineHeight:15}}>{status==="NONE"?t("tm5.noResponse"):t(`tm2.rsvp.${status}` as never)}</AppText></View>)}
   </View>
 </View>;
}
export function ProgramAttendancePlayer({player,own}:{player:TeamMemberDto&{availability:AttendanceStatus};own:boolean}){
 const {t,isRTL}=useLocale();const photo=resolveMediaImageUrl(player.imageUrl);
 return <View testID={`tm95d-attendance-player-${player.userId}`} style={[styles.playerRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
   <View style={styles.playerAvatar}>{photo?<Image source={{uri:photo}} style={{width:30,height:30,borderRadius:15}}/>:<Ionicons name="person-outline" size={15} color={colors.textMuted}/>}</View>
   <View style={{flex:1,minWidth:0,gap:1}}><AppText weight="medium" style={{fontSize:13,lineHeight:18}}>{player.publicDisplayName}{own?" · "+t("tm95d.you"):""}</AppText><AppText variant="caption" muted>{player.shirtNumber===null?"—":"#"+player.shirtNumber} · {t(`teams.position.${player.position}` as never)}</AppText></View>
   <View style={[styles.row,{gap:4,flexDirection:isRTL?"row-reverse":"row",maxWidth:"43%"}]}><View style={{width:6,height:6,borderRadius:3,backgroundColor:inks[player.availability]}}/><AppText variant="caption" style={{color:inks[player.availability],flexShrink:1,fontSize:11}}>{player.availability==="NONE"?t("tm5.noResponse"):t(`tm2.rsvp.${player.availability}` as never)}</AppText></View>
 </View>;
}
export function ProgramActivityActions({onDetails,onAvailability,onMenu,canEdit}:{onDetails:()=>void;onAvailability:()=>void;onMenu:()=>void;canEdit:boolean}){
 const {t,isRTL}=useLocale();return <View style={[styles.row,{flexDirection:isRTL?"row-reverse":"row",gap:4,flexWrap:"wrap"}]}>
  <CompactActionButton label={t("tm2.details")} variant="ghost" style={{flex:1,minWidth:84}} onPress={onDetails}/>
  <CompactActionButton label={t("tm5.availability")} variant="secondary" style={{flex:1,minWidth:95}} onPress={onAvailability}/>
  {canEdit?<Pressable accessibilityRole="button" accessibilityLabel={t("tm95d.activityActions")} onPress={onMenu} style={styles.more}><Ionicons name="ellipsis-horizontal" size={18} color={colors.textMuted}/></Pressable>:null}
 </View>;
}
const styles=StyleSheet.create({row:{alignItems:"center",gap:6},icon:{width:32,height:32,borderRadius:7,backgroundColor:colors.primarySoft,alignItems:"center",justifyContent:"center"},track:{height:6,borderRadius:4,overflow:"hidden",backgroundColor:colors.surfaceMuted},counter:{flexGrow:1,minWidth:0,alignItems:"center",justifyContent:"center",paddingVertical:4,paddingHorizontal:2,gap:2,borderRadius:6,backgroundColor:colors.surfaceMuted},playerRow:{minHeight:48,alignItems:"center",gap:7,borderTopWidth:StyleSheet.hairlineWidth,borderColor:colors.border,paddingVertical:4},playerAvatar:{width:30,height:30,borderRadius:15,backgroundColor:colors.surfaceMuted,alignItems:"center",justifyContent:"center"},more:{width:44,height:44,alignItems:"center",justifyContent:"center"}});

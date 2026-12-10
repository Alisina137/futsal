import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import type {CompetitionListItemDto} from "@leaguekick/contracts";
import {memo,useState} from "react";
import {Image,Pressable,StyleSheet,View} from "react-native";
import {formatLocalDateTimeParts} from "../../lib/date-time";
import {resolveMediaImageUrl} from "../../lib/api";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";

type Identity={competition:CompetitionListItemDto;detailsLabel:string;onDetails:()=>void};
type Props=Identity&{actionLabel:string;onAction:()=>void;location?:string};
function statusAppearance(status:CompetitionListItemDto["status"]){
  if(status==="REGISTRATION_OPEN")return {background:colors.successSoft,text:colors.success};
  if(status==="IN_PROGRESS")return {background:colors.dangerSoft,text:colors.danger};
  if(status==="SCHEDULED")return {background:colors.primarySoft,text:colors.primary};
  return {background:colors.surfaceMuted,text:colors.textMuted};
}
const CompetitionImage=memo(function CompetitionImage({competition,wide=false}:{competition:CompetitionListItemDto;wide?:boolean}){
  const cover=resolveMediaImageUrl(competition.logoUrl??competition.coverImageUrl??null);
  const [failed,setFailed]=useState<string|null>(null);
  return <View style={[styles.photo,wide&&styles.tilePhoto]}>
    {cover&&failed!==cover?<Image source={{uri:cover}} resizeMode={competition.logoUrl?"contain":"cover"}
      onError={()=>setFailed(cover)} style={styles.image}/>:
      <Ionicons name="trophy-outline" size={wide?27:30} color={colors.primary}/>}
  </View>;
});
export const CompetitionFollowedTile=memo(function CompetitionFollowedTile({competition,detailsLabel,onDetails}:Identity){
  const {t}=useLocale();const tone=statusAppearance(competition.status);
  return <Pressable testID={`social-followed-details-${competition.id}`} accessibilityRole="button"
    accessibilityLabel={detailsLabel+": "+competition.name} onPress={onDetails} style={({pressed})=>[styles.tile,pressed&&styles.pressed]}>
    <CompetitionImage competition={competition} wide/>
    <AppText variant="caption" weight="semibold" numberOfLines={2} style={styles.center}>{competition.name}</AppText>
    <AppText variant="caption" weight="medium" numberOfLines={2} style={{color:tone.text,textAlign:"center"}}>
      {t(`competition.status.${competition.status}` as never)}</AppText>
  </Pressable>;
});
export const CompetitionDirectoryCard=memo(function CompetitionDirectoryCard({competition,detailsLabel,actionLabel,onDetails,onAction,location}:Props){
  const {t,isRTL,language}=useLocale();const direction=isRTL?"row-reverse":"row";
  const kickoff=competition.status==="REGISTRATION_OPEN"?competition.registrationClosesAt:competition.startsAt;
  const schedule=kickoff?formatLocalDateTimeParts(kickoff,language):null;
  const tone=statusAppearance(competition.status);
  const ratio=competition.maxTeams>0?Math.max(0,Math.min(1,competition.acceptedTeams/competition.maxTeams)):0;
  return <View testID={`competition-directory-card-${competition.id}`} style={styles.card}>
    <Pressable testID={`competition-card-details-${competition.id}`} accessibilityRole="button" accessibilityLabel={detailsLabel+": "+competition.name}
      onPress={onDetails} style={({pressed})=>[styles.identity,pressed&&styles.pressed]}>
      <View testID="competition-card-header" style={[styles.header,{flexDirection:direction}]}>
        <CompetitionImage competition={competition}/>
        <View style={styles.copy}>
          <AppText weight="bold" numberOfLines={2}>{competition.name}</AppText>
          <View style={[styles.meta,{flexDirection:direction}]}><Ionicons name="location-outline" size={15} color={colors.textMuted}/>
            <AppText variant="caption" muted numberOfLines={2} style={{flexShrink:1}}>{competition.venueName}{location?" · "+location:""}</AppText></View>
          <View style={[styles.chips,{flexDirection:direction}]}>
            <View style={[styles.status,{backgroundColor:tone.background}]}><AppText variant="caption" weight="semibold" style={{color:tone.text}}>
              {t(`competition.status.${competition.status}` as never)}</AppText></View>
            <AppText variant="caption" muted>{t(`competition.format.${competition.format}` as never)}</AppText>
          </View>
        </View>
        <Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={17} color={colors.textMuted}/>
      </View>
    </Pressable>
    <View testID="competition-card-info" style={styles.info}>
      <View style={[styles.facts,{flexDirection:direction}]}>
        <View style={[styles.meta,{flexDirection:direction}]}><Ionicons name="people-outline" size={15} color={colors.textMuted}/>
          <AppText variant="caption">{competition.acceptedTeams}/{competition.maxTeams} {t("competition.phase1.teamsShort")}</AppText></View>
        <View testID="competition-directory-capacity" accessible accessibilityRole="progressbar"
          accessibilityValue={{min:0,max:100,now:Math.round(ratio*100)}} style={styles.progress}>
          <View style={[styles.progressFill,{width:`${ratio*100}%`,alignSelf:isRTL?"flex-end":"flex-start"}]}/>
        </View>
        <AppText variant="caption" weight="bold">{competition.registrationFeeAfn===0?t("competition.profile.free"):`${competition.registrationFeeAfn} AFN`}</AppText>
      </View>
    </View>
    <View style={[styles.footer,{flexDirection:direction}]}>
      <View style={[styles.schedule,{flexDirection:direction}]}>
        <Ionicons name={competition.status==="COMPLETED"?"checkmark-circle-outline":"calendar-outline"} size={15} color={colors.textMuted}/>
        <AppText variant="caption" muted style={{flex:1}}>{competition.status==="COMPLETED"?t("competition.status.COMPLETED"):
          schedule?`${t(competition.status==="REGISTRATION_OPEN"?"competition.phase1.deadline":competition.status==="IN_PROGRESS"?"competition.directory.started":"competition.phase1.starts")}: ${schedule.date} · ${schedule.time}`:
          t(`competition.status.${competition.status}` as never)}</AppText>
      </View>
      <Pressable testID={`competition-card-action-${competition.id}`} accessibilityRole="button" accessibilityLabel={actionLabel+": "+competition.name}
        onPress={onAction} style={({pressed})=>[styles.action,pressed&&styles.pressed]}>
        <AppText variant="caption" weight="semibold" style={styles.actionText}>{actionLabel}</AppText>
      </Pressable>
    </View>
  </View>;
});
export function CompetitionCardSkeleton(){
  return <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{gap:spacing.sm}}>
    {[0,1,2].map(n=><View key={n} style={styles.card}>
      <View style={styles.header}><View style={styles.photo}/><View style={styles.copy}>
        <View style={{height:15,width:"75%",backgroundColor:colors.surfaceMuted,borderRadius:4}}/>
        <View style={{height:12,width:"55%",backgroundColor:colors.surfaceMuted,borderRadius:4}}/>
      </View></View><View style={{height:6,backgroundColor:colors.surfaceMuted,borderRadius:4}}/>
      <View style={{height:40,width:"38%",alignSelf:"flex-end",backgroundColor:colors.surfaceMuted,borderRadius:8}}/>
    </View>)}
  </View>;
}
const IMAGE_SIZE=64;
const styles=StyleSheet.create({
  card:{width:"100%",borderRadius:12,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface,padding:spacing.sm,gap:spacing.sm},
  identity:{minHeight:64},header:{flexDirection:"row",alignItems:"center",gap:spacing.sm},
  photo:{width:IMAGE_SIZE,height:IMAGE_SIZE,aspectRatio:1,borderRadius:radius.sm,overflow:"hidden",backgroundColor:colors.surfaceMuted,
    alignItems:"center",justifyContent:"center"},
  image:{width:"100%",height:"100%"},copy:{flex:1,minWidth:0,gap:spacing.xs},
  meta:{alignItems:"center",gap:spacing.xs,maxWidth:"100%"},
  chips:{alignItems:"center",flexWrap:"wrap",gap:spacing.xs},
  status:{paddingHorizontal:spacing.xs,paddingVertical:2,borderRadius:6,maxWidth:"100%"},
  info:{gap:spacing.xs},facts:{alignItems:"center",flexWrap:"wrap",gap:spacing.sm},
  progress:{minWidth:40,flex:1,height:6,borderRadius:3,backgroundColor:colors.surfaceMuted,overflow:"hidden"},
  progressFill:{height:6,borderRadius:3,backgroundColor:colors.primary},
  footer:{borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border,paddingTop:spacing.xs,alignItems:"center",gap:spacing.sm,flexWrap:"wrap"},
  schedule:{flex:1,minWidth:100,alignItems:"center",gap:spacing.xs},
  action:{minHeight:44,minWidth:92,maxWidth:"100%",borderRadius:radius.sm,paddingHorizontal:spacing.sm,paddingVertical:spacing.xs,
    backgroundColor:colors.primary,alignItems:"center",justifyContent:"center"},
  actionText:{color:colors.onPrimary,textAlign:"center"},
  tile:{width:112,minHeight:112,borderWidth:1,borderColor:colors.border,borderRadius:radius.sm,backgroundColor:colors.surface,
    padding:spacing.xs,gap:spacing.xs,alignItems:"center",justifyContent:"center"},
  tilePhoto:{width:102,height:48,aspectRatio:2.125,borderRadius:8},center:{textAlign:"center"},pressed:{opacity:.75},
});

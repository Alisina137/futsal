import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import type {TeamDiscoveryItem} from "@leaguekick/contracts";
import {memo} from "react";
import {ActivityIndicator,Image,Pressable,StyleSheet,View} from "react-native";
import {resolveMediaImageUrl} from "../../lib/api";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
type Identity={team:TeamDiscoveryItem;detailsLabel:string;onDetails:()=>void};
type Props=Identity&{location:string;memberLabel:string;followerLabel:string;rank?:number|undefined;
  status:string|null;tone:"success"|"warning"|"muted";actionLabel?:string|undefined;disabled:boolean;busy:boolean;onAction:()=>void};
const TeamLogo=memo(function TeamLogo({url}:{url:string|null}){
  const image=resolveMediaImageUrl(url);
  return <View style={styles.logo}>{image?<Image source={{uri:image}} resizeMode="contain" style={styles.image}/>:
    <Ionicons name="shield-outline" size={30} color={colors.primary}/>}</View>;
});
export const TeamFollowedTile=memo(function TeamFollowedTile({team,detailsLabel,onDetails}:Identity){
  return <Pressable testID={`social-followed-details-${team.id}`} accessibilityRole="button" accessibilityLabel={detailsLabel+": "+team.name}
    onPress={onDetails} style={({pressed})=>[styles.tile,pressed&&styles.pressed]}>
    <TeamLogo url={team.logoUrl}/><AppText variant="caption" weight="semibold" numberOfLines={2} style={styles.tileName}>{team.name}</AppText>
  </Pressable>;
});
export const TeamDirectoryCard=memo(function TeamDirectoryCard({team,location,memberLabel,followerLabel,rank,detailsLabel,status,tone,actionLabel,disabled,busy,onDetails,onAction}:Props){
  const {isRTL}=useLocale();const direction=isRTL?"row-reverse":"row";
  const statusColor=tone==="success"?colors.success:tone==="warning"?colors.warning:colors.textMuted;
  return <View testID={`social-directory-card-${team.id}`} style={styles.card}>
    <Pressable testID={`social-details-${team.id}`} accessibilityRole="button" accessibilityLabel={detailsLabel+": "+team.name}
      onPress={onDetails} style={({pressed})=>[styles.identity,{flexDirection:direction},pressed&&styles.pressed]}>
      <TeamLogo url={team.logoUrl}/>
      <View style={styles.copy}>
        <AppText weight="bold" numberOfLines={2}>{rank!==undefined?`#${rank} · `:""}{team.name}</AppText>
        <View style={[styles.meta,{flexDirection:direction}]}><Ionicons name="location-outline" size={15} color={colors.textMuted}/>
          <AppText variant="caption" muted numberOfLines={2} style={{flexShrink:1}}>{location}</AppText></View>
        <View style={[styles.stats,{flexDirection:direction}]}>
          <View style={[styles.meta,{flexDirection:direction}]}><Ionicons name="people-outline" size={15} color={colors.textMuted}/><AppText variant="caption" muted>{memberLabel}</AppText></View>
          <View style={[styles.meta,{flexDirection:direction}]}><Ionicons name="heart-outline" size={15} color={colors.textMuted}/><AppText variant="caption" muted>{followerLabel}</AppText></View>
        </View>
      </View>
      <Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={17} color={colors.textMuted}/>
    </Pressable>
    {status||actionLabel?<View style={[styles.actions,{flexDirection:direction}]}>
      {status?<View style={[styles.status,{backgroundColor:tone==="success"?colors.successSoft:tone==="warning"?colors.warningSoft:colors.surfaceMuted}]}>
        <AppText variant="caption" weight="semibold" style={{color:statusColor}}>{status}</AppText></View>:null}
      {actionLabel?<Pressable testID={`social-action-${team.id}`} accessibilityRole="button" accessibilityLabel={actionLabel}
        accessibilityState={{disabled:disabled||busy,busy}} disabled={disabled||busy} onPress={onAction}
        style={({pressed})=>[styles.action,tone==="warning"&&styles.warningAction,(disabled||busy)&&styles.disabled,pressed&&styles.pressed]}>
        {busy?<ActivityIndicator size="small" color={tone==="warning"?colors.warning:colors.onPrimary}/>:null}
        <AppText variant="caption" weight="semibold" style={{color:tone==="warning"?colors.warning:colors.onPrimary,textAlign:"center"}}>{actionLabel}</AppText>
      </Pressable>:null}
    </View>:null}
  </View>;
});
export function TeamCardSkeleton(){
  return <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{gap:spacing.sm}}>
    {[0,1,2].map(n=><View key={n} style={[styles.card,styles.identity,{flexDirection:"row"}]}>
      <View style={styles.logo}/><View style={styles.copy}>
        <View style={{height:15,width:"65%",backgroundColor:colors.surfaceMuted,borderRadius:4}}/>
        <View style={{height:12,width:"40%",backgroundColor:colors.surfaceMuted,borderRadius:4}}/>
      </View></View>)}
  </View>;
}
const styles=StyleSheet.create({
  card:{backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,borderRadius:12,padding:spacing.sm,gap:spacing.xs},
  identity:{minHeight:64,alignItems:"center",gap:spacing.sm},
  logo:{width:56,height:56,borderRadius:radius.sm,backgroundColor:colors.surfaceMuted,alignItems:"center",justifyContent:"center",overflow:"hidden"},
  image:{width:48,height:48},copy:{flex:1,minWidth:0,gap:spacing.xs},
  meta:{alignItems:"center",gap:spacing.xs,maxWidth:"100%"},stats:{flexWrap:"wrap",gap:spacing.sm},
  actions:{flexWrap:"wrap",alignItems:"center",justifyContent:"flex-end",gap:spacing.sm},
  status:{borderRadius:radius.sm,paddingHorizontal:spacing.sm,paddingVertical:spacing.xs,maxWidth:"100%"},
  action:{minHeight:44,minWidth:116,maxWidth:"100%",borderRadius:radius.sm,backgroundColor:colors.primary,
    paddingHorizontal:spacing.md,paddingVertical:spacing.xs,justifyContent:"center",alignItems:"center"},
  warningAction:{backgroundColor:colors.warningSoft},
  tile:{width:88,minHeight:100,padding:spacing.xs,borderWidth:1,borderColor:colors.border,borderRadius:radius.sm,
    backgroundColor:colors.surface,alignItems:"center",justifyContent:"center",gap:spacing.xs},
  tileName:{textAlign:"center",width:"100%"},pressed:{opacity:.75},disabled:{opacity:.5},
});

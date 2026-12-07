import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import type {FollowedVenueDto} from "@leaguekick/contracts";
import {router} from "expo-router";
import {memo,useState} from "react";
import {Image,Pressable,StyleSheet,View} from "react-native";
import {resolveMediaImageUrl} from "../../lib/api";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";

/** Compact photo-first tile. The photo/name and calendar shortcut remain
 * independent touch targets; the heart indicates an existing follow only. */
export const FollowedVenueTile=memo(function FollowedVenueTile({venue}:{venue:FollowedVenueDto}){
  const {t,isRTL}=useLocale();
  const image=resolveMediaImageUrl(venue.imageUrl);
  const [failedImage,setFailedImage]=useState<string|null>(null);
  const openDetails=()=>router.push({pathname:"/venues/[venueId]",params:{venueId:venue.id}});
  const openBooking=()=>router.push({pathname:"/venues/[venueId]",params:{venueId:venue.id,focusAvailability:"1"}});
  return <View testID={`followed-venue-${venue.id}`} style={styles.tile}>
    <Pressable testID={`followed-venue-details-${venue.id}`}
      accessibilityRole="button" accessibilityLabel={`${t("booking.venueDetails")}: ${venue.name}`}
      accessibilityHint={venue.city} onPress={openDetails}
      style={({pressed})=>[styles.detailsTarget,pressed&&styles.pressed]}>
      <View style={styles.photo}>
        {image&&failedImage!==image?<Image source={{uri:image}} style={styles.image} resizeMode="cover" resizeMethod="resize"
          onError={()=>setFailedImage(image)}/>:<View style={styles.fallback}>
          <Ionicons name="football-outline" size={28} color={colors.primary}/>
        </View>}
        <View pointerEvents="none" accessible={false} accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.heart,isRTL?{left:6}:{right:6}]}>
          <Ionicons name="heart" color={colors.danger} size={15}/>
        </View>
      </View>
      <AppText weight="semibold" variant="caption" numberOfLines={2} style={[styles.name,isRTL?{paddingLeft:48}:{paddingRight:48}]}>{venue.name}</AppText>
    </Pressable>
    <Pressable testID={`followed-venue-reserve-${venue.id}`}
      accessibilityRole="button" accessibilityLabel={`${t("booking.reserveOnline")}: ${venue.name}`}
      onPress={openBooking} style={({pressed})=>[styles.reserveButton,isRTL?{left:3}:{right:3},pressed&&styles.pressed]}>
      <Ionicons name="calendar-outline" size={19} color={colors.primary}/>
    </Pressable>
  </View>;
});
const styles=StyleSheet.create({
  tile:{width:144,borderRadius:radius.md,borderWidth:1,borderColor:colors.border,
    backgroundColor:colors.surface,overflow:"hidden",position:"relative"},
  detailsTarget:{flex:1},
  photo:{height:72,backgroundColor:colors.surfaceMuted,overflow:"hidden"},
  image:{width:"100%",height:"100%"},
  fallback:{flex:1,alignItems:"center",justifyContent:"center",backgroundColor:colors.primarySoft},
  heart:{position:"absolute",top:6,width:25,height:25,borderRadius:13,backgroundColor:colors.surface,
    alignItems:"center",justifyContent:"center"},
  name:{minHeight:50,paddingVertical:spacing.xs,paddingHorizontal:spacing.sm,
    textAlignVertical:"center"},
  reserveButton:{position:"absolute",bottom:3,width:44,minHeight:44,borderRadius:radius.sm,
    backgroundColor:colors.primarySoft,alignItems:"center",justifyContent:"center"},
  pressed:{opacity:.72},
});

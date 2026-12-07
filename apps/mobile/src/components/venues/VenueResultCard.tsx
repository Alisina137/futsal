import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, radius, spacing } from "@leaguekick/design-tokens";
import { router } from "expo-router";
import type {AvailabilitySlotDto} from "@leaguekick/contracts";
import {VenueSlotShortcuts} from "./VenueSlotShortcuts";
import {memo,useState} from "react";
import { ActivityIndicator, Image, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { resolveMediaImageUrl } from "../../lib/api";
import { useLocale } from "../../providers/LocaleProvider";
import { AppText } from "../ui/AppText";

type Props={
  id:string;
  name:string;
  city:string;
  province:string;
  imageUrl:string|null;
  onlineBookingEnabled?:boolean;
  address?:string|undefined;
  rating?:{averageRating:number;reviewCount:number}|undefined;
  follow?:{following:boolean;busy:boolean;disabled:boolean;onPress:()=>void;error?:string|undefined}|undefined;
  /** Responsive two-column directory cards; full-width everywhere else. */
  twoColumn?:boolean;
  /** Fixed carousel width; skip redundant native layout measurements. */
  knownWidth?:number;
  availableCount?:number|undefined;
  distanceKm?:number|null|undefined;
  /** Live search previews, only supplied on the main venue directory. */
  nextSlots?:AvailabilitySlotDto[]|undefined;
  availabilityDate?:string|undefined;
  timeZone?:string|undefined;
  snapshotAt?:string|undefined;
  onRefreshResults?:()=>void;
  testID?:string;
};

/**
 * Photo-first discovery card, with date-scoped availability above the actions.
 * Booking is a deep link to live availability, never an automatic reservation.
 */
export const VenueResultCard=memo(function VenueResultCard({id,name,city,province,imageUrl,onlineBookingEnabled,twoColumn=false,knownWidth,
  availableCount,distanceKm,address,rating,follow,
  nextSlots,availabilityDate,timeZone,snapshotAt,onRefreshResults,testID}:Props){
  const {t,isRTL}=useLocale();
  const image=resolveMediaImageUrl(imageUrl);
  const [failedImage,setFailedImage]=useState<string|null>(null);
  const [measuredWidth,setMeasuredWidth]=useState(0);
  const cardWidth=knownWidth??measuredWidth;
  // Measure the card rather than the screen: the same component is also used
  // in map selections, discovery lists and narrow carousel slides.
  const {fontScale}=useWindowDimensions();
  const stacked=cardWidth<520||fontScale>1.3;
  const canReserve=onlineBookingEnabled!==false;
  const direction=isRTL?"row-reverse":"row";
  const location=[...new Set([address?.trim(),city,province].filter(Boolean))].join(", ");
  const knownRating=rating&&Number.isFinite(rating.averageRating)&&rating.averageRating>=0&&rating.averageRating<=5&&Number.isInteger(rating.reviewCount)&&rating.reviewCount>=0;
  const openDetails=()=>router.push({pathname:"/venues/[venueId]",params:{venueId:id}});
  const openBooking=()=>router.push({pathname:"/venues/[venueId]",
    params:{venueId:id,focusAvailability:"1",
      ...(availabilityDate?{bookingDate:availabilityDate}:{})}});

  return <View testID={testID??`venue-result-card-${id}`}
    onLayout={knownWidth===undefined?event=>{
      const width=event.nativeEvent.layout.width;
      if(Math.abs(width-measuredWidth)>1)setMeasuredWidth(width);
    }:undefined}
    style={[styles.card,twoColumn&&styles.gridCard]}>
    <View style={[styles.identityRow,{flexDirection:stacked?"column":direction}]}>
      <View style={[styles.imageColumn,stacked?styles.imageColumnStacked:styles.imageColumnWide]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${t("booking.venueDetails")}: ${name}`}
          onPress={openDetails} style={({pressed})=>[styles.imageButton,stacked&&styles.imageButtonStacked,pressed&&styles.pressed]}>
          {image&&failedImage!==image?<Image source={{uri:image}} style={styles.image} resizeMode="cover" resizeMethod="resize" onError={()=>setFailedImage(image)}/>:
            <View style={styles.imageFallback}><Ionicons name="football-outline" size={28} color={colors.primary}/></View>}
        </Pressable>
        {follow?<Pressable testID={`venue-follow-${id}`} accessibilityRole="button"
          accessibilityLabel={t(follow.following?"feed.unfollow":"feed.follow")+": "+name}
          accessibilityState={{selected:follow.following,busy:follow.busy,disabled:follow.disabled||follow.busy}}
          disabled={follow.disabled||follow.busy} onPress={follow.onPress}
          style={[styles.followButton,isRTL?{left:8}:{right:8},follow.disabled&&styles.reserveDisabled]}>
          {follow.busy?<ActivityIndicator size="small" color={colors.primary}/>:
            <Ionicons name={follow.following?"heart":"heart-outline"} size={21} color={follow.following?colors.danger:colors.primary}/>}
        </Pressable>:null}
      </View>
      <View style={[styles.identity,stacked&&styles.identityStacked]}>
        <Pressable accessibilityRole="button" accessibilityLabel={name} onPress={openDetails}>
          <AppText weight="bold" variant="bodyLarge" style={styles.name}>{name}</AppText>
        </Pressable>
        <View style={[styles.locationRow,{flexDirection:direction}]}>
          <Ionicons name="location-outline" size={15} color={colors.textMuted}/>
          <AppText variant="caption" muted style={styles.locationText}>{location}</AppText>
        </View>
        {distanceKm!==null&&distanceKm!==undefined&&Number.isFinite(distanceKm)&&distanceKm>=0?<View style={[styles.distance,{flexDirection:direction}]}>
          <Ionicons name="navigate-outline" size={15} color={colors.textMuted}/>
          <AppText variant="caption" muted>{t("booking.nearbyDistance",{distance:distanceKm.toFixed(1)})}</AppText>
        </View>:null}
        {onlineBookingEnabled!==undefined?<View style={[styles.bookingCue,{flexDirection:direction}]}>
          <View style={[styles.statusDot,{backgroundColor:onlineBookingEnabled===true?colors.success:colors.textMuted}]}/>
          <AppText variant="caption" weight="semibold" style={[styles.bookingCueText,{color:onlineBookingEnabled===true?colors.success:colors.textMuted}]}>
            {t(onlineBookingEnabled===true?"venueSettings.onlineBooking":"booking.card.paused")}
          </AppText>
        </View>:null}
        {knownRating?<View style={[styles.ratingRow,{flexDirection:direction}]}>
          <Ionicons name={rating!.reviewCount>0?"star":"star-outline"} size={15} color={rating!.reviewCount>0?colors.warning:colors.textMuted}/>
          <AppText variant="caption" weight="semibold" muted style={{flex:1}}>
            {rating!.reviewCount>0?rating!.averageRating.toFixed(1)+" · "+t("booking.community.reviewsCount",{count:rating!.reviewCount}):t("vd2.ratingNotAvailable")}
          </AppText>
        </View>:null}
      </View>
    </View>
    {follow?.error?<AppText variant="caption" accessibilityLiveRegion="polite" style={{color:colors.danger}}>{follow.error}</AppText>:null}
    {canReserve&&availabilityDate&&nextSlots&&availableCount!==undefined?<><View style={styles.divider}/>
      <VenueSlotShortcuts venue={{id,name,timezone:timeZone??"Asia/Kabul"}}
        date={availabilityDate} slots={nextSlots} availableCount={availableCount}
        snapshotAt={snapshotAt} onRefresh={onRefreshResults??openBooking} onSeeAll={openBooking}/>
    </>:null}
      <View style={[styles.actions,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <Pressable testID={`venue-details-${id}`} accessibilityRole="button"
          accessibilityLabel={t("booking.venueDetails")} onPress={openDetails}
          style={({pressed})=>[styles.action,styles.detailsButton,pressed&&styles.pressed]}>
          <AppText variant="caption" weight="semibold" numberOfLines={fontScale>1.3?undefined:2}
            style={styles.detailsLabel}>{t("booking.card.viewDetails")}</AppText>
        </Pressable>
        <Pressable testID={`venue-reserve-${id}`} accessibilityRole="button"
          accessibilityLabel={t("booking.reserveOnline")}
          accessibilityHint={!canReserve?t("booking.onlineBookingUnavailable"):undefined}
          accessibilityState={{disabled:!canReserve}} disabled={!canReserve}
          onPress={openBooking}
          style={({pressed})=>[styles.action,styles.reserveButton,!canReserve&&styles.reserveDisabled,pressed&&styles.pressed]}>
          <AppText variant="caption" weight="bold" numberOfLines={fontScale>1.3?undefined:2}
            style={styles.reserveLabel}>{t("booking.reserveOnline")}</AppText>
        </Pressable>
      </View>
  </View>;
});

const styles=StyleSheet.create({
  card:{width:"100%",borderWidth:1,borderColor:colors.border,borderRadius:radius.lg,
    backgroundColor:colors.surface,gap:spacing.sm,padding:12},
  gridCard:{width:"48%"},
  identityRow:{alignItems:"flex-start",gap:spacing.sm},
  imageColumn:{position:"relative"},
  imageColumnWide:{width:"33%",maxWidth:160},
  imageColumnStacked:{width:"100%"},
  imageButton:{width:"100%",aspectRatio:1.6,minHeight:76,borderRadius:radius.md,overflow:"hidden",backgroundColor:colors.surfaceMuted},
  imageButtonStacked:{aspectRatio:2,minHeight:150},
  image:{width:"100%",height:"100%"},
  imageFallback:{width:"100%",height:"100%",alignItems:"center",justifyContent:"center",backgroundColor:colors.primarySoft},
  followButton:{position:"absolute",top:4,width:44,height:44,borderRadius:22,backgroundColor:colors.surface,
    alignItems:"center",justifyContent:"center",borderWidth:1,borderColor:colors.border},
  identity:{flex:1,minWidth:0,gap:4},
  identityStacked:{width:"100%",flex:0},
  name:{fontSize:17,lineHeight:23},
  locationRow:{alignItems:"center",gap:4,flexWrap:"wrap",minWidth:0},
  locationText:{flexGrow:1,flexShrink:1,minWidth:48},
  distance:{alignItems:"center",gap:4},
  bookingCue:{alignItems:"center",gap:5},
  bookingCueText:{flex:1},
  statusDot:{width:8,height:8,borderRadius:4},
  ratingRow:{alignItems:"center",gap:4},
  divider:{height:StyleSheet.hairlineWidth,backgroundColor:colors.border},
  actions:{gap:spacing.sm},
  action:{
    flex:1,minWidth:0,minHeight:46,borderRadius:radius.md,paddingHorizontal:spacing.xs,
    paddingVertical:5,alignItems:"center",justifyContent:"center",borderWidth:1,
  },
  detailsButton:{borderColor:colors.primary,backgroundColor:colors.surface},
  detailsLabel:{color:colors.primary,textAlign:"center"},
  reserveButton:{flex:1.08,borderColor:colors.primary,backgroundColor:colors.primary},
  reserveDisabled:{opacity:.5},
  reserveLabel:{color:"#FFFFFF",textAlign:"center"},
  pressed:{opacity:.7},
});

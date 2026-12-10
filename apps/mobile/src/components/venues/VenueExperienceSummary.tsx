import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import type {PublicVenueDto,VenueAvailabilityResponse} from "@leaguekick/contracts";
import {useFocusEffect} from "expo-router";
import {useCallback,useState} from "react";
import {Pressable,StyleSheet,View} from "react-native";
import {venueApi} from "../../lib/api";
import {venueDayKey} from "../../lib/venue-detail-dates";
import {todayVenueAvailability,regularHoursToday} from "../../lib/venue-experience";
import {formatClock12From24Hour} from "../../lib/clock-display";
import {useLocale} from "../../providers/LocaleProvider";
import {useNetwork} from "../../providers/NetworkProvider";
import {AppText} from "../ui/AppText";

export function VenueExperienceSummary({venue,onSlots,onHours,onPolicies,onFacilities}:{venue:PublicVenueDto;onSlots:()=>void;onHours:()=>void;onPolicies:()=>void;onFacilities:()=>void}){
  const {t,isRTL}=useLocale(),{isOnline,apiReachable,reconnectVersion}=useNetwork();
  const connected=isOnline&&apiReachable!==false;
  const [snapshot,setSnapshot]=useState<VenueAvailabilityResponse|null>(null);
  const [loading,setLoading]=useState(false),[retry,setRetry]=useState(0);
  const date=venueDayKey(venue.timezone);
  useFocusEffect(useCallback(()=>{
    let active=true;setSnapshot(null);setLoading(false);
    if(!connected||!venue.onlineBookingEnabled)return()=>{active=false;};
    setLoading(true);
    void venueApi.availabilityLive(venue.id,date).then(value=>{
      if(active&&value.venue.id===venue.id&&value.date===date&&value.live)setSnapshot(value);
    }).catch(()=>{}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[venue.id,date,venue.onlineBookingEnabled,connected,reconnectVersion,retry]));
  const status=todayVenueAvailability(connected?snapshot:null,venue.id,date);
  const label=!venue.onlineBookingEnabled?t("vd.bookingPaused"):loading?t("vd25.checking"):
    status.state==="paused"?t("vd.bookingPaused"):status.state==="available"?t("vd25.availableToday",{count:status.count!}):
    status.state==="noSchedule"?t("vd25.noSchedule"):status.state==="unavailable"?t("vd25.unavailableToday"):t("vd25.availabilityUnknown");
  const hour=regularHoursToday(venue);
  const activeAreas=venue.areas;
  const price=activeAreas.length?Math.min(...activeAreas.map(area=>area.basePriceAfn)):null;
  const row={flexDirection:isRTL?"row-reverse" as const:"row" as const};
  return <View testID="venue-experience-summary" style={styles.root}>
    <View style={[styles.status,row]}>
      <Ionicons name={status.state==="available"&&venue.onlineBookingEnabled?"checkmark-circle-outline":"information-circle-outline"} size={19} color={status.state==="available"&&venue.onlineBookingEnabled?"#15803D":colors.primary}/>
      <AppText weight="semibold" variant="caption" style={{flex:1}}>{label}</AppText>
      {connected&&venue.onlineBookingEnabled&&!loading&&status.state==="unknown"?<Pressable accessibilityRole="button" accessibilityLabel={t("common.retry")} style={styles.retry} onPress={()=>setRetry(n=>n+1)}><Ionicons name="refresh" size={20} color={colors.primary}/></Pressable>:null}
    </View>
    <View style={[styles.grid,row]}>
      <Pressable accessibilityRole="button" onPress={onHours} style={styles.fact}>
        <AppText muted variant="caption">{t("vd25.regularToday")}</AppText>
        <AppText weight="medium" variant="caption">{!hour?t("vd2.hoursNotListed"):hour.isClosed?t("vd2.closed"):hour.opensAt&&hour.closesAt?formatClock12From24Hour(hour.opensAt)+" – "+formatClock12From24Hour(hour.closesAt):t("vd2.hoursNotListed")}</AppText>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={onFacilities} style={styles.fact}>
        <AppText muted variant="caption">{t("vd2.basePricing")}</AppText>
        <AppText weight="medium" variant="caption">{price!==null?t("booking.filter.fromPrice",{price}):"—"}</AppText>
      </Pressable>
    </View>
    <View style={[styles.grid,row]}>
      <Pressable accessibilityRole="button" onPress={onPolicies} style={styles.fact}>
        <AppText muted variant="caption">{t("publicProfile.bookingMode")}</AppText>
        <AppText weight="medium" variant="caption">{t(("publicProfile.bookingMode."+venue.bookingMode) as never)}</AppText>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={onSlots} style={styles.fact}>
        <AppText variant="caption" weight="semibold" style={{color:colors.primary}}>{t("vd.sub.reserve.slots")}</AppText>
        <AppText variant="caption" muted>{t("vd25.liveCheck")}</AppText>
      </Pressable>
    </View>
    <AppText variant="caption" muted>{t("vd25.scheduleNote")}</AppText>
  </View>;
}
const styles=StyleSheet.create({root:{width:"100%",gap:spacing.xs},status:{alignItems:"center",gap:spacing.xs,backgroundColor:colors.primarySoft,padding:spacing.sm,borderRadius:radius.md},retry:{width:44,height:44,alignItems:"center",justifyContent:"center"},grid:{gap:spacing.sm,borderBottomWidth:1,borderColor:colors.border,paddingVertical:spacing.xs},fact:{flex:1,minWidth:0,minHeight:44,paddingHorizontal:spacing.xs,justifyContent:"center",gap:2}});

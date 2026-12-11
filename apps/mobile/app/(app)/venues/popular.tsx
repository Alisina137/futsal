import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, spacing } from "@leaguekick/design-tokens";
import type { MostFollowedVenueDto } from "@leaguekick/contracts";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { marketingApi,resolveMediaImageUrl } from "../../../src/lib/api";
import { Image } from "react-native";
import { AppText } from "../../../src/components/ui/AppText";
import { Button } from "../../../src/components/ui/Button";
import { Card } from "../../../src/components/ui/Card";
import { DataLoadingState } from "../../../src/components/ui/DataLoadingState";
import { Screen } from "../../../src/components/ui/Screen";
import { useLocale } from "../../../src/providers/LocaleProvider";

export default function MostFollowedVenuesScreen(){
  const {t,isRTL}=useLocale();
  const [venues,setVenues]=useState<MostFollowedVenueDto[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState<string|null>(null);
  const [retry,setRetry]=useState(0);

  useFocusEffect(useCallback(()=>{
    let active=true;
    setLoading(true);setError(null);
    void marketingApi.mostFollowedVenues().then(result=>{
      if(active)setVenues(result.venues);
    }).catch(()=>{
      if(active)setError(t("booking.popularError"));
    }).finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[retry,t]));

  return <Screen showHeader publicNav refreshing={loading} onRefresh={()=>setRetry(n=>n+1)} style={styles.page}>
    <View style={[styles.header,{flexDirection:isRTL?"row-reverse":"row"}]}>
      <Pressable accessibilityRole="button" accessibilityLabel={t("booking.backToVenues")}
        onPress={()=>router.navigate("/venues")} style={styles.back}>
        <Ionicons name={isRTL?"arrow-forward":"arrow-back"} size={22} color={colors.primary}/>
      </Pressable>
      <AppText weight="bold" variant="bodyLarge" style={{flex:1}}>{t("booking.mostFollowed")}</AppText>
    </View>

    {loading?<DataLoadingState variant="list" minHeight={360}/>:null}
    {!loading&&error?<Card style={styles.message}>
      <AppText style={{color:colors.danger}}>{error}</AppText>
      <Button label={t("common.retry")} variant="secondary" onPress={()=>setRetry(n=>n+1)}/>
    </Card>:null}
    {!loading&&!error&&venues.length===0?<Card style={styles.message}>
      <AppText muted>{t("booking.popularEmpty")}</AppText>
    </Card>:null}
    {!loading&&!error&&venues.length>0?<View style={styles.ranking}>
      <View style={[styles.rankingHeading,{flexDirection:isRTL?"row-reverse":"row"}]}><Ionicons name="trophy-outline" size={20} color={colors.primary}/><AppText weight="bold" style={{flex:1}}>{t("booking.rankingTitle")}</AppText><AppText muted variant="caption">{venues.length}</AppText></View>
      {venues.map((venue,index)=><RankedVenue key={venue.id} venue={venue} rank={index+1}/>)}
    </View>:null}
  </Screen>;
}

function RankedVenue({venue,rank}:{venue:MostFollowedVenueDto;rank:number}){
  const {t,isRTL}=useLocale();
  const photo=resolveMediaImageUrl(venue.imageUrl);
  const [failed,setFailed]=useState<string|null>(null);
  const direction=isRTL?"row-reverse":"row";
  const open=()=>router.push({pathname:"/venues/[venueId]",params:{venueId:venue.id}});
  const reserve=()=>router.push({pathname:"/venues/[venueId]",params:{venueId:venue.id,focusAvailability:"1"}});
  const rankColor=rank===1?"#946200":rank===2?"#475569":rank===3?"#9A5128":colors.textMuted;
  return <View testID={`popular-venue-${venue.id}`} style={[styles.result,rank===1&&styles.leader]}>
    <Pressable testID={`venue-details-${venue.id}`} accessibilityRole="button" accessibilityLabel={t("booking.venueDetails")+": "+venue.name} onPress={open} style={[styles.venueRow,{flexDirection:direction}]}>
      <View style={styles.rank}>{rank<=3?<Ionicons name={rank===1?"trophy-outline":"medal-outline"} size={20} color={rankColor}/>:null}<AppText weight="bold" forceLtr style={{color:rankColor}}>#{rank}</AppText></View>
      <View style={styles.photoFrame}>{photo&&failed!==photo?<Image source={{uri:photo}} style={styles.photo} resizeMode="cover" resizeMethod="resize" onError={()=>setFailed(photo)}/>:<Ionicons name="football-outline" size={29} color={colors.primary}/>}</View>
      <View style={{flex:1,minWidth:0,gap:4}}>
        <AppText weight="bold" numberOfLines={2}>{venue.name}</AppText>
        <View style={[styles.inline,{flexDirection:direction}]}><Ionicons name="location-outline" color={colors.textMuted} size={14}/><AppText muted variant="caption" style={{flex:1}} numberOfLines={2}>{[...new Set([venue.city,venue.province].filter(Boolean))].join(" · ")}</AppText></View>
        <View style={[styles.inline,{flexDirection:direction}]}><Ionicons name="people-outline" color={colors.primary} size={16}/><AppText weight="semibold" variant="caption" style={{color:colors.primary}}>{t("booking.followersCount",{count:venue.followerCount})}</AppText></View>
      </View>
      <Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={17} color={colors.textMuted}/>
    </Pressable>
    <View style={[styles.footer,{flexDirection:direction}]}>
      <View style={[styles.inline,{flexDirection:direction,flex:1}]}><View style={[styles.dot,{backgroundColor:venue.onlineBookingEnabled?colors.success:colors.textMuted}]}/><AppText variant="caption" muted style={{flex:1}}>{t(venue.onlineBookingEnabled?"venueSettings.onlineBooking":"booking.card.paused")}</AppText></View>
      <Pressable testID={`venue-reserve-${venue.id}`} accessibilityRole="button" accessibilityState={{disabled:!venue.onlineBookingEnabled}} disabled={!venue.onlineBookingEnabled} onPress={reserve} style={[styles.reserve,!venue.onlineBookingEnabled&&{opacity:.45}]}><AppText weight="semibold" variant="caption" style={{color:colors.primary}}>{t("booking.reserveOnline")}</AppText></Pressable>
    </View>
  </View>;
}
const styles=StyleSheet.create({
  page:{paddingTop:8,paddingHorizontal:12,gap:12},
  header:{gap:spacing.sm,alignItems:"center"},
  back:{width:44,height:44,borderRadius:22,backgroundColor:colors.primarySoft,
    alignItems:"center",justifyContent:"center"},
  ranking:{gap:8},
  rankingHeading:{alignItems:"center",gap:8,minHeight:36},
  result:{padding:10,gap:4,backgroundColor:colors.surface,borderColor:colors.border,borderWidth:1,borderRadius:12},
  leader:{borderColor:"#E5C87B"},
  venueRow:{alignItems:"center",gap:8,minHeight:80},
  rank:{width:32,alignItems:"center",justifyContent:"center",gap:3},
  photoFrame:{width:76,height:76,borderRadius:10,backgroundColor:colors.primarySoft,overflow:"hidden",alignItems:"center",justifyContent:"center"},
  photo:{width:"100%",height:"100%"},
  inline:{alignItems:"center",gap:4},
  footer:{alignItems:"center",gap:8,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border,paddingTop:4},
  dot:{width:7,height:7,borderRadius:4},
  reserve:{minHeight:44,paddingHorizontal:10,alignItems:"center",justifyContent:"center",backgroundColor:colors.primarySoft,borderRadius:8},
  message:{padding:spacing.md,gap:spacing.md},
});

import type {BookingDto} from "@leaguekick/contracts";
import {useFocusEffect,useLocalSearchParams} from "expo-router";
import {useCallback,useState} from "react";
import {colors} from "@leaguekick/design-tokens";
import {View} from "react-native";
import {bookingApi,ApiRequestError} from "../../../src/lib/api";
import {formatCompetitionDateTime} from "../../../src/lib/date-time";
import {formatBookingPrice} from "../../../src/lib/booking-confirm-display";
import {smartBack} from "../../../src/lib/smart-back";
import {useAuth} from "../../../src/providers/AuthProvider";
import {useLocale} from "../../../src/providers/LocaleProvider";
import {Screen} from "../../../src/components/ui/Screen";
import {Card} from "../../../src/components/ui/Card";
import {AppText} from "../../../src/components/ui/AppText";
import {DataLoadingState} from "../../../src/components/ui/DataLoadingState";
import {CompactActionHeader,CompactActionButton} from "../../../src/components/ui/CompactActionEditor";

/** Read-only receipt for an exact, actor-owned booking. No implicit activity cancellation or rescheduling. */
export default function ProgramBookingReceipt(){
 const {bookingId}=useLocalSearchParams<{bookingId:string}>(),{session}=useAuth(),{t,language}=useLocale();
 const scope=(session?.user.id??"")+":"+session?.accessToken+":"+bookingId;
 const [record,setRecord]=useState<{scope:string;booking:BookingDto}|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState<string|null>(null),[retry,setRetry]=useState(0);
 useFocusEffect(useCallback(()=>{
   let active=true;setRecord(null);setError(null);setLoading(true);
   if(!session||!session.user.roles.includes("TEAM_MANAGER")||typeof bookingId!=="string"){setLoading(false);return()=>{active=false;};}
   void bookingApi.mine(session.accessToken).then(result=>{if(active){const item=result.bookings.find(b=>b.id===bookingId&&b.playerUserId===session.user.id);if(item)setRecord({scope,booking:item});}}).catch(e=>{if(active)setError(e instanceof ApiRequestError?e.message:t("booking.loadBookingsError"));}).finally(()=>{if(active)setLoading(false);});
   return()=>{active=false;};
 },[scope,retry,t]));
 const booking=record?.scope===scope?record.booking:null;
 return <Screen compact fixedContent={<CompactActionHeader title={t("tm95d.viewBooking")} onClose={()=>smartBack()}/>}>
   {loading?<DataLoadingState variant="detail" minHeight={200}/>:error?<Card style={{padding:10,gap:5}}><AppText accessibilityRole="alert" style={{color:colors.danger}}>{error}</AppText><CompactActionButton label={t("common.retry")} onPress={()=>setRetry(v=>v+1)}/></Card>:booking?<Card testID="tm95d-booking-receipt" style={{padding:10,gap:7,borderRadius:8}}>
     <AppText weight="semibold" style={{fontSize:15}}>{booking.venueName}</AppText>
     <AppText variant="caption" weight="medium" style={{color:booking.status==="CONFIRMED"?colors.success:booking.status==="CANCELLED"?colors.danger:colors.warning}}>{t(`booking.status.${booking.status}` as never)}</AppText>
     <AppText variant="caption" muted>{formatCompetitionDateTime(booking.startsAt,language)} – {formatCompetitionDateTime(booking.endsAt,language)}</AppText>
     <AppText weight="semibold" style={{fontSize:15}}>{formatBookingPrice(String(booking.priceAfn),language)}</AppText>
     <AppText variant="caption" muted>{t("booking.reserves.reference")}: {booking.id.slice(0,8).toUpperCase()}</AppText>
     <View style={{borderTopWidth:1,borderColor:colors.border,paddingTop:6}}><AppText variant="caption" muted>{t("tm95d.bookingIndependent")}</AppText></View>
   </Card>:<AppText muted>{t("tm95d.bookingUnavailable")}</AppText>}
 </Screen>;
}

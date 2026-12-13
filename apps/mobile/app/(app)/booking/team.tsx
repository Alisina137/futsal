import Ionicons from "@expo/vector-icons/Ionicons";
import {colors} from "@leaguekick/design-tokens";
import type {AvailabilitySlotDto,VenueDirectoryResult,VenueAvailabilityResponse} from "@leaguekick/contracts";
import {router,useLocalSearchParams,useFocusEffect} from "expo-router";
import {useCallback,useEffect,useRef,useState} from "react";
import {Image,Pressable,View,useWindowDimensions} from "react-native";
import {venueApi,resolveMediaImageUrl} from "../../../src/lib/api";
import {useBackInterceptor} from "../../../src/hooks/useSmartBackGuard";
import {smartBack} from "../../../src/lib/smart-back";
import {venueDayKey,isVenueBookingDay,isCurrentVenueAvailability} from "../../../src/lib/venue-detail-dates";
import {matchingTeamBookingSlot} from "../../../src/lib/team-manager-booking";
import {validProgramDay} from "../../../src/lib/team-manager-program";
import {formatBookingSlot,formatBookingPrice} from "../../../src/lib/booking-confirm-display";
import {AppText} from "../../../src/components/ui/AppText";
import {Card} from "../../../src/components/ui/Card";
import {Screen} from "../../../src/components/ui/Screen";
import {CompactActionHeader,CompactActionButton} from "../../../src/components/ui/CompactActionEditor";
import {TextField} from "../../../src/components/ui/TextField";
import {OptionSelect} from "../../../src/components/ui/OptionSelect";
import {DateTimePickerField} from "../../../src/components/ui/DateTimePickerField";
import {DataLoadingState} from "../../../src/components/ui/DataLoadingState";
import {useAuth} from "../../../src/providers/AuthProvider";
import {useLocale} from "../../../src/providers/LocaleProvider";
import {useNetwork} from "../../../src/providers/NetworkProvider";

export default function TeamBookingScreen(){
 const {teamId,programOrigin,programDate}=useLocalSearchParams<{teamId:string;programOrigin?:string;programDate?:string}>();
 const {session}=useAuth(),{t,language,isRTL}=useLocale(),{isOnline}=useNetwork();
 const {width,fontScale}=useWindowDimensions();
 const [query,setQuery]=useState(""),[province,setProvince]=useState(""),[provinces,setProvinces]=useState<string[]>([]);
 const [date,setDate]=useState(()=>{const today=venueDayKey("Asia/Kabul");return programOrigin==="PROGRAM"&&typeof programDate==="string"&&validProgramDay(programDate)&&programDate>=today?programDate:today;});
 const [results,setResults]=useState<VenueDirectoryResult[]>([]),[venue,setVenue]=useState<VenueDirectoryResult|null>(null);
 const [availability,setAvailability]=useState<VenueAvailabilityResponse|null>(null),[selected,setSelected]=useState<AvailabilitySlotDto|null>(null);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null),[reload,setReload]=useState(0);
 const serial=useRef(0),opening=useRef(false),scope=useRef("");scope.current=(session?.user.id??"")+":"+teamId+":"+date+":"+(venue?.venue.id??"");
 const permitted=!!session?.user.roles.includes("TEAM_MANAGER");
 const activeRef=useRef(false);
 useFocusEffect(useCallback(()=>{activeRef.current=true;return()=>{activeRef.current=false;};},[]));
 const direction=isRTL?"row-reverse":"row";
 useEffect(()=>{let active=true;void venueApi.discovery().then(v=>{if(active)setProvinces(v.provinces);}).catch(()=>{});return()=>{active=false;};},[]);
 useEffect(()=>{
  const request=++serial.current;setLoading(true);setError(null);setSelected(null);setAvailability(null);
  if(!permitted||!isOnline){setResults([]);setLoading(false);return;}
  const controller=new AbortController();
  const run=async()=>{try{
    if(venue){
      const v=venue.venue;
      if(!isVenueBookingDay(date,venueDayKey(v.timezone),v.maximumAdvanceBookingDays)){if(request===serial.current)setError(t("booking.noSlots"));return;}
      const live=await venueApi.availabilityLive(v.id,date);
      if(request===serial.current&&isCurrentVenueAvailability(live,v.id,date)&&live.venue.onlineBookingEnabled)setAvailability(live);
    }else{
      const response=await venueApi.search({date,sort:"recommended",availableOnly:true,...(query.trim()?{q:query.trim().slice(0,120)}:{}),...(province?{province}:{})},controller.signal);
      if(request===serial.current&&response.date===date)setResults(response.results.filter(v=>v.venue.onlineBookingEnabled&&v.availableCount>0));
    }
  }catch{if(request===serial.current)setError(t("booking.loadAvailabilityError"));}
  finally{if(request===serial.current)setLoading(false);}};
  const timer=setTimeout(()=>void run(),venue?0:250);
  return()=>{clearTimeout(timer);controller.abort();serial.current++;};
 },[query,province,date,venue,isOnline,reload,permitted,t]);
 const back=()=>{if(opening.current)return;if(venue){setVenue(null);setSelected(null);setAvailability(null);}else smartBack();};
 // Modal-free local step back on native Android.
 useBackInterceptor(70,()=>{if(opening.current)return true;if(!venue)return false;back();return true;});
 async function review(){
  if(!venue||!selected||!isOnline||!permitted||opening.current||!isCurrentVenueAvailability(availability,venue.venue.id,date))return;
  const key=scope.current;opening.current=true;setBusy(true);setError(null);
  try{
   const live=await venueApi.availabilityLive(venue.venue.id,date);
   if(scope.current!==key||!activeRef.current)return;
   const slot=isCurrentVenueAvailability(live,venue.venue.id,date)&&live.venue.onlineBookingEnabled?matchingTeamBookingSlot(live.slots,selected,venue.venue.id):undefined;
   if(!slot){setError(t("booking.preview.taken"));setReload(v=>v+1);return;}
   router.push({pathname:"/booking/confirm",params:{venueId:venue.venue.id,areaId:slot.areaId,venueName:venue.venue.name,startsAt:slot.startsAt,endsAt:slot.endsAt,priceAfn:String(slot.priceAfn),timeZone:venue.venue.timezone,originTeamId:teamId,...(programOrigin==="PROGRAM"?{programOrigin:"PROGRAM"}:{})}});
  }catch{if(scope.current===key)setError(t("booking.preview.connection"));}
  finally{opening.current=false;setBusy(false);}
 }
 const slots=venue&&isCurrentVenueAvailability(availability,venue.venue.id,date)?availability?.slots??[]:[];
 const timeline=venue&&isCurrentVenueAvailability(availability,venue.venue.id,date)?availability?.timeline:undefined;
 const displayed=timeline?.length?timeline:slots;
 return <Screen compact fixedContent={<CompactActionHeader title={venue?t("tm94.selectTime"):t("tm94.bookVenue")} busy={busy} onClose={back}/>}>
  {!permitted?<AppText muted>{t("tm94.managerOnly")}</AppText>:<>
  {venue?<View style={{gap:3}}><AppText weight="semibold" style={{fontSize:15}}>{venue.venue.name}</AppText><AppText variant="caption" muted>{venue.venue.city}</AppText></View>:<TextField compact label={t("booking.search")} hideLabel placeholder={t("booking.search")} value={query} onChangeText={setQuery} maxLength={120}/>}
  <View style={{gap:6,flexDirection:!venue&&width>=340&&fontScale<=1.15?direction:"column"}}>
   {!venue?<View style={{flex:1,minWidth:0}}><OptionSelect compact label={t("booking.provinceFilter")} value={province} onChange={setProvince} options={[{value:"",label:t("booking.allProvinces")},...provinces.map(p=>({value:p,label:p}))]}/></View>:null}
   <View style={{flex:1,minWidth:0}}><DateTimePickerField compact mode="date" allowClear={false} disabled={busy} label={t("booking.date")} value={date+"T08:00:00Z"} minimumDate={new Date()} onChange={v=>setDate(venueDayKey("Asia/Kabul",new Date(v)))}/></View>
  </View>
  {!isOnline?<AppText muted>{t("booking.confirmNeedsInternet")}</AppText>:null}
  {error?<View style={{gap:4}}><AppText accessibilityRole="alert" style={{color:colors.danger}}>{error}</AppText><CompactActionButton variant="ghost" label={t("common.retry")} onPress={()=>setReload(v=>v+1)}/></View>:null}
  {loading?<DataLoadingState variant="list" minHeight={200}/>:null}
  {!loading&&!venue&&isOnline&&!error?<>
    <AppText weight="semibold" style={{fontSize:14}}>{t("tm94.availableVenues")}</AppText>
    {!results.length?<AppText muted>{t("booking.noVenues")}</AppText>:null}
    {results.map(item=>{const v=item.venue,uri=resolveMediaImageUrl(v.pageProfileImageUrl??v.pageCoverImageUrl);return <Pressable key={v.id} accessibilityRole="button" onPress={()=>setVenue(item)} style={{flexDirection:direction,alignItems:"center",gap:8,padding:8,borderRadius:8,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border}}>
      {uri?<Image source={{uri}} style={{width:54,height:54,borderRadius:6}}/>:<View style={{width:54,height:54,borderRadius:6,alignItems:"center",justifyContent:"center",backgroundColor:colors.primarySoft}}><Ionicons name="football-outline" size={22} color={colors.primary}/></View>}
      <View style={{flex:1,minWidth:0,gap:2}}><AppText weight="semibold" style={{fontSize:13}}>{v.name}</AppText><AppText variant="caption" muted>{v.city} · {v.province}{item.rating?" · "+item.rating.averageRating.toFixed(1):""}</AppText><AppText variant="caption" style={{color:colors.primary}}>{item.lowestPriceAfn!==null?formatBookingPrice(String(item.lowestPriceAfn),language):"—"} · {item.availableCount} {t("booking.card.availableSlots")}</AppText></View><Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={16} color={colors.textMuted}/>
    </Pressable>;})}
    <CompactActionButton variant="ghost" label={t("booking.venuesTitle")} onPress={()=>router.push("/venues")}/>
  </>:null}
  {!loading&&venue&&isOnline&&!error?<>
   {slots.length===0?<AppText muted>{t("booking.noSlots")}</AppText>:null}
   {[...new Set(displayed.map(s=>s.areaId))].map(id=><View key={id} style={{gap:5}}><AppText weight="semibold" style={{fontSize:13}}>{slots.find(s=>s.areaId===id)?.areaName??venue.venue.areas.find(a=>a.id===id)?.name??"—"}</AppText><View style={{flexDirection:direction,flexWrap:"wrap",gap:4}}>
    {displayed.filter(s=>s.areaId===id).map(s=>{const offer=slots.find(v=>v.areaId===s.areaId&&v.startsAt===s.startsAt&&v.endsAt===s.endsAt&&v.priceAfn===s.priceAfn);const active=!!offer&&selected?.areaId===s.areaId&&selected.startsAt===s.startsAt;return <Pressable key={s.areaId+s.startsAt} accessibilityRole="button" accessibilityState={{selected:active,disabled:busy||!offer}} disabled={busy||!offer} onPress={()=>{if(offer)setSelected(offer);}} style={{flexBasis:width<340||fontScale>1.2?"48%":"31%",flexGrow:1,minHeight:44,borderWidth:1,borderColor:active?colors.primary:colors.border,backgroundColor:active?colors.primarySoft:offer?colors.surface:colors.surfaceMuted,opacity:offer?1:.65,borderRadius:6,padding:5,alignItems:"center",justifyContent:"center"}}><AppText weight="medium" style={{fontSize:13,color:active?colors.primary:colors.text}}>{formatBookingSlot(s.startsAt,language,venue.venue.timezone)?.time}</AppText><AppText variant="caption" muted>{offer?formatBookingPrice(String(s.priceAfn),language):t("tm94.unavailable")}</AppText></Pressable>;})}
   </View></View>)}
   {selected&&slots.some(s=>s.areaId===selected.areaId&&s.startsAt===selected.startsAt)?<Card style={{padding:10,gap:6}}><AppText weight="semibold">{selected.areaName}</AppText><AppText variant="caption" muted>{formatBookingSlot(selected.startsAt,language,venue.venue.timezone)?.time} – {formatBookingSlot(selected.endsAt,language,venue.venue.timezone)?.time}</AppText><AppText weight="semibold" style={{color:colors.primary,fontSize:18}}>{formatBookingPrice(String(selected.priceAfn),language)}</AppText><CompactActionButton label={t("tm94.reviewBooking")} loading={busy} onPress={()=>void review()}/></Card>:null}
   <AppText variant="caption" muted>{t("booking.preview.verifyNote")}</AppText>
  </>:null}
  </>}
 </Screen>;
}

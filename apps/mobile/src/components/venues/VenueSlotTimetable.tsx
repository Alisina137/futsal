import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import type {BookingDto,PublicVenueDto,VenueAvailabilityResponse,VenueTimelineSlotDto,VenueSlotWatchDto} from "@leaguekick/contracts";
import {router,useFocusEffect} from "expo-router";
import {memo,useCallback,useEffect,useMemo,useRef,useState} from "react";
import {ActivityIndicator,Linking,Modal,Pressable,ScrollView,StyleSheet,View,useWindowDimensions} from "react-native";
import {bookingApi,venueApi} from "../../lib/api";
import {slotDayState} from "../../lib/venue-experience";
import {isVenueBookingDay,venueDayKey} from "../../lib/venue-detail-dates";
import {callVenueUrl,venueWhatsAppUrl} from "../../lib/venue-contact";
import {useAuth} from "../../providers/AuthProvider";
import {readAvailabilityCache,writeAvailabilityCache} from "../../lib/availability-cache";
import {addDays,formatCalendarDate,isSameDisplayMonth,moveView,rangeForView,
  type TimetableCalendarView} from "../../lib/timetable-calendar";
import {useLocale} from "../../providers/LocaleProvider";
import {useNetwork} from "../../providers/NetworkProvider";
import {OptionSelect} from "../ui/OptionSelect";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {Card} from "../ui/Card";
import {DataLoadingState} from "../ui/DataLoadingState";
import {SlotTileContent} from "../ui/SlotTileContent";
import {formatSlotStartTime,formatSlotTilePrice} from "../../lib/slot-display";
import {formatAppClock,formatClock12From24Hour} from "../../lib/clock-display";
import {softenSlotColor} from "../../lib/slot-color";
import {findOwnBookingForSlot,ownActiveVenueBookings} from "../../lib/own-slot-bookings";

type DayResult={date:string;slots:VenueTimelineSlotDto[];fresh:boolean;failed:boolean};
type SelectedSlot={date:string;slot:VenueTimelineSlotDto;fresh:boolean};
const statusColors:Record<VenueTimelineSlotDto["status"],{bg:string;border:string;ink:string}>={
  AVAILABLE:{bg:"#DCFCE7",border:"#86EFAC",ink:"#166534"},
  PROMOTION:{bg:"#F3E8FF",border:"#D8B4FE",ink:"#7E22CE"},
  UNAVAILABLE:{bg:"#FEE2E2",border:"#FCA5A5",ink:"#991B1B"},
  PAST:{bg:"#E2E8F0",border:"#CBD5E1",ink:"#475569"},
  NOTICE_REQUIRED:{bg:"#FEF3C7",border:"#FDE68A",ink:"#92400E"},
};
// Shared widths keep time/day headers aligned with the slot columns.
const WEEK_TIME_COLUMN_WIDTH=58;
const WEEK_DAY_COLUMN_WIDTH=70;
function dayForTime(iso:string,timeZone:string){
  const p=new Intl.DateTimeFormat("en-GB",{timeZone,day:"2-digit",month:"2-digit",year:"numeric"})
    .formatToParts(new Date(iso));
  const x=Object.fromEntries(p.map(part=>[part.type,part.value]));
  return x.year+"-"+x.month+"-"+x.day;
}
const clockFormatters=new Map<string,Intl.DateTimeFormat>();
function clock(iso:string,timeZone:string){
  let formatter=clockFormatters.get(timeZone);
  if(!formatter){
    formatter=new Intl.DateTimeFormat("en-GB",{timeZone,hour:"2-digit",minute:"2-digit",
      hourCycle:"h23"});
    if(clockFormatters.size>=12)clockFormatters.clear();
    clockFormatters.set(timeZone,formatter);
  }
  return formatter.format(new Date(iso));
}
function displayClock(iso:string,timeZone:string,_language:"en"|"fa-AF"|"ps-AF"){
  return formatAppClock(iso,timeZone);
}
function asTimeline(data:VenueAvailabilityResponse):VenueTimelineSlotDto[]{
  // Backward compatibility with previously cached responses/API instances.
  return data.timeline??data.slots.map(slot=>({...slot,status:"AVAILABLE" as const}));
}
type PublicSlotProps={
  weekly?:boolean;
  item:VenueTimelineSlotDto;
  date:string;
  own:BookingDto|undefined;
  timezone:string;
  today:string;
  limit:string;
  promotionId:string|undefined;
  startsAt:string|undefined;
  t:ReturnType<typeof useLocale>["t"];
  onTap:(slot:VenueTimelineSlotDto,date:string)=>void;
};
// Keep slot component identity stable: an inline component definition inside
// VenueSlotTimetable unmounted EVERY tile on setSelected, retriggering its
// expensive Intl/layout effects and delaying the native slot dialog.
const Slot=memo(function Slot({item,date,own,timezone,today,limit,promotionId,startsAt,t,onTap,weekly=false}:PublicSlotProps){
  const [processing,setProcessing]=useState(false);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  useEffect(()=>()=>{if(timer.current!==null)clearTimeout(timer.current);},[]);
  const palette=own?{bg:"#DBEAFE",border:"#60A5FA",ink:"#1D4ED8"}:statusColors[item.status];
  const disabled=!own&&!((item.status==="AVAILABLE"||item.status==="PROMOTION"||
    item.status==="UNAVAILABLE")&&date>=today&&date<=limit&&
    Date.parse(item.startsAt)>Date.now());
  const isTarget=(!!promotionId&&item.promotionId===promotionId)||
    (!!startsAt&&item.startsAt===startsAt);
  function press(){
    if(disabled||processing)return;
    // Paint feedback before opening the modal, without an API round trip.
    setProcessing(true);
    requestAnimationFrame(()=>onTap(item,date));
    if(timer.current!==null)clearTimeout(timer.current);
    timer.current=setTimeout(()=>setProcessing(false),1200);
  }
  return <Pressable
    testID={"venue-public-slot-"+date+"-"+clock(item.startsAt,timezone)}
    accessibilityRole="button" accessibilityState={{disabled,busy:processing}}
    accessibilityLabel={
      formatSlotStartTime(item.startsAt,timezone)+", "+
      formatSlotTilePrice(own?own.priceAfn:item.priceAfn)+", "+
      (own?t("vd.grid.yourBooking"):t(("vd.grid.status."+item.status) as never))}
    disabled={disabled||processing} onPress={press}
    style={({pressed})=>[styles.slot,{backgroundColor:softenSlotColor(palette.bg),borderColor:palette.border},
      weekly&&styles.weeklySlot,disabled&&styles.disabledSlot,isTarget&&styles.target,pressed&&!disabled&&styles.pressed]}>
    {weekly?<View style={styles.weeklyPriceRow}>
      <AppText variant="caption" weight="semibold" forceLtr numberOfLines={1} style={{color:palette.ink,fontSize:12}}>{own?own.priceAfn:item.priceAfn??"—"}</AppText>
      {own?<Ionicons name="person-circle" size={12} color={palette.ink}/>:item.status==="UNAVAILABLE"?<Ionicons name="lock-closed" size={11} color={palette.ink}/>:item.status==="PROMOTION"?<AppText variant="caption" style={{color:palette.ink,fontSize:10}}>%</AppText>:item.status==="NOTICE_REQUIRED"?<Ionicons name="hourglass-outline" size={11} color={palette.ink}/>:null}
    </View>:<SlotTileContent startsAt={item.startsAt} timeZone={timezone}
      priceAfn={own?own.priceAfn:item.priceAfn} ink={palette.ink}
      marker={own?<Ionicons name="person-circle" size={15} color={palette.ink}/>:
        item.status==="UNAVAILABLE"?<Ionicons name="lock-closed" size={13} color={palette.ink}/>:
        item.status==="PROMOTION"?
          <AppText variant="caption" weight="bold" style={{color:palette.ink}}>%</AppText>:null}/>}
    {processing?<View pointerEvents="none" style={styles.slotProcessing}>
      <ActivityIndicator size="small" color={palette.ink}/>
    </View>:null}
  </Pressable>;
});
export function VenueSlotTimetable({venue,startsAt,promotionId,initialDate}:{
  venue:PublicVenueDto;startsAt?:string|undefined;promotionId?:string|undefined;
  initialDate?:string|undefined;
}){
  const {width,fontScale}=useWindowDimensions();
  const compact=width>=360&&fontScale<=1.2;
  const {language,isRTL,t}=useLocale(),tr=(key:string)=>t(("vd.grid."+key) as never);
  const {session}=useAuth();
  const {isOnline,apiReachable,reconnectVersion}=useNetwork();
  const connected=isOnline&&apiReachable!==false;
  const today=venueDayKey(venue.timezone),limit=addDays(today,venue.maximumAdvanceBookingDays);
  const requested=initialDate&&isVenueBookingDay(initialDate,today,venue.maximumAdvanceBookingDays)?initialDate:today;
  const target=startsAt&&Number.isFinite(Date.parse(startsAt))?dayForTime(startsAt,venue.timezone):requested;
  const [view,setView]=useState<TimetableCalendarView>("DAY");
  const [anchor,setAnchor]=useState(isVenueBookingDay(target,today,venue.maximumAdvanceBookingDays)?target:today);
  const [days,setDays]=useState<Record<string,DayResult>>({});
  const [busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
  const [reload,setReload]=useState(0);
  const [selected,setSelected]=useState<SelectedSlot|null>(null);
  const [ownBookings,setOwnBookings]=useState<BookingDto[]>([]);
  const [mineError,setMineError]=useState(false);
  const [cancelConfirm,setCancelConfirm]=useState(false),[cancelBusy,setCancelBusy]=useState(false);
  const [contactError,setContactError]=useState(false);
  const [watches,setWatches]=useState<VenueSlotWatchDto[]>([]);
  const [watchBusy,setWatchBusy]=useState(false);
  const [watchError,setWatchError]=useState(false);
  const [favorite,setFavorite]=useState<string|null>(null);
  const [favoriteBusy,setFavoriteBusy]=useState(false);
  const [favoriteError,setFavoriteError]=useState(false);
  const [areaFilter,setAreaFilter]=useState("");
  const [period,setPeriod]=useState<"any"|"morning"|"afternoon"|"evening">("any");
  const [slotFilter,setSlotFilter]=useState<"all"|"available"|"offers"|"mine">("all");
  const [filtersExpanded,setFiltersExpanded]=useState(false);
  const [legendExpanded,setLegendExpanded]=useState(false);
  const [weekHeaderHeight,setWeekHeaderHeight]=useState(48);
  const [weekRowHeights,setWeekRowHeights]=useState<Record<string,number>>({});
  // Match the actual height of every scrollable slot row (including large
  // accessibility text and rare multiple slots) in the pinned time column.
  const measureWeekRow=useCallback((time:string,height:number)=>{
    const rounded=Math.ceil(height);
    if(rounded<1)return;
    setWeekRowHeights(previous=>previous[time]===rounded
      ?previous:{...previous,[time]:rounded});
  },[]);
  const callLink=callVenueUrl(venue.publicPhone);
  const whatsappLink=venueWhatsAppUrl(venue,language);
  const sequence=useRef(0);
  useFocusEffect(useCallback(()=>{
    let active=true;
    if(!session){setWatches([]);setFavorite(null);return()=>{active=false;};}
    void Promise.all([
      bookingApi.slotWatches(session.accessToken,venue.id),
      bookingApi.savedVenueTime(session.accessToken,venue.id),
    ]).then(([w,preference])=>{
      if(active){setWatches(w.watches);setFavorite(preference.preferredStart);}
    }).catch(()=>{if(active){setWatches([]);setFavorite(null);}});
    return()=>{active=false;};
  },[session?.accessToken,venue.id,reload]));
  // Reload account-owned bookings each time the venue screen regains focus.
  useFocusEffect(useCallback(()=>{
    let live=true;
    setOwnBookings([]);setMineError(false);
    if(!session||!connected)return()=>{live=false;};
    void bookingApi.mine(session.accessToken).then(result=>{
      if(live)setOwnBookings(ownActiveVenueBookings(result.bookings,venue.id,session.user.id));
    }).catch(()=>{if(live)setMineError(true);});
    return()=>{live=false;};
  },[session?.accessToken,session?.user.id,venue.id,connected,reload,reconnectVersion]));
  const ownBookingsByArea=useMemo(()=>{
    const map=new Map<string,BookingDto[]>();
    for(const booking of ownBookings){
      const list=map.get(booking.areaId);
      if(list)list.push(booking);else map.set(booking.areaId,[booking]);
    }
    return map;
  },[ownBookings]);
  // A venue may edit slot boundaries after booking. Prefer exact starts, but
  // also recognize overlapping intervals on the same court.
  const ownBooking=useCallback((slot:VenueTimelineSlotDto)=>
    findOwnBookingForSlot(ownBookingsByArea.get(slot.areaId)??[],slot),[ownBookingsByArea]);
  async function openContact(url:string){
    setContactError(false);
    try{await Linking.openURL(url);}catch{setContactError(true);}
  }
  async function cancelMine(){
    if(!selected||!session||!connected||cancelBusy)return;
    const own=ownBooking(selected.slot);
    if(!own||Date.parse(own.startsAt)<=Date.now())return;
    setCancelBusy(true);setError(null);
    try{
      await bookingApi.cancel(session.accessToken,own.id);
      setOwnBookings(previous=>previous.filter(item=>item.id!==own.id));
      setSelected(null);setCancelConfirm(false);setReload(value=>value+1);
    }catch{setError(tr("cancelFailed"));}
    finally{setCancelBusy(false);}
  }
  const range=useMemo(()=>rangeForView(view,anchor,language),[view,anchor,language]);
  const visibleDays=useMemo(()=>{
    if(view==="MONTH")return [] as string[];
    const count=view==="DAY"?1:7;
    return Array.from({length:count},(_,index)=>addDays(range.from,index));
  },[range.from,view]);
  const formattedRange=view==="MONTH"
    ?formatCalendarDate(anchor,language,{month:"long",year:"numeric"})
    :view==="DAY"
      ?formatCalendarDate(anchor,language,{weekday:"short",day:"numeric",month:"long",year:"numeric"})
      :formatCalendarDate(range.from,language)+" – "+formatCalendarDate(range.to,language);
  useEffect(()=>{
    if(!startsAt&&!initialDate)return;
    const next=startsAt&&Number.isFinite(Date.parse(startsAt))?dayForTime(startsAt,venue.timezone):requested;
    if(isVenueBookingDay(next,today,venue.maximumAdvanceBookingDays)){
      setAnchor(next);setView("DAY");
    }
  },[venue.id,startsAt,initialDate,venue.timezone,requested,today,limit]);
  useEffect(()=>{
    const requestId=++sequence.current;
    if(!venue.onlineBookingEnabled||view==="MONTH"){setBusy(false);setDays({});return;}
    setBusy(true);setError(null);setSelected(null);setDays({});
    void (async()=>{
      const results=await Promise.all(visibleDays.map(async(date):Promise<DayResult>=>{
        try{
          if(!connected)throw Error("offline");
          const data=await venueApi.availabilityLive(venue.id,date);
          if(data.date!==date||data.venue.id!==venue.id||!data.live)throw Error("scope");
          try{await writeAvailabilityCache(data);}catch{/* Cache failures must not block live results. */}
          return {date,slots:asTimeline(data),fresh:true,failed:false};
        }catch{
          try{
            const cached=await readAvailabilityCache(venue.id,date);
            if(cached?.value.date===date&&cached.value.venue.id===venue.id)
              return {date,slots:asTimeline(cached.value),fresh:false,failed:false};
          }catch{/* Cache failures are represented as unavailable data. */}
          return {date,slots:[],fresh:false,failed:true};
        }
      }));
      if(requestId!==sequence.current)return;
      setDays(Object.fromEntries(results.map(item=>[item.date,item])));
      if(results.some(result=>result.failed))setError(tr("partialLoad"));
      setBusy(false);
    })();
    return()=>{sequence.current++;};
  },[venue.id,venue.onlineBookingEnabled,view,visibleDays.join("|"),reload,reconnectVersion,connected,t]);
  // Avoid showing the wrong slot or price after moving between days/weeks.
  // The previous un-memoized Week renderer formatted every time cell through
  // a new Intl.DateTimeFormat and filtered every day's full slot array in every
  // row. Selecting one tile caused this entire O(rows * slots) cost again.
  const filteredDays=useMemo(()=>{
    return Object.fromEntries(Object.entries(days).map(([date,result])=>[date,result.slots.filter(slot=>{
      if(startsAt===slot.startsAt)return true;
      if(areaFilter&&slot.areaId!==areaFilter)return false;
      const hour=Number(clock(slot.startsAt,venue.timezone).slice(0,2));
      if(period==="morning"&&hour>=12)return false;
      if(period==="afternoon"&&(hour<12||hour>=18))return false;
      if(period==="evening"&&hour<18)return false;
      if(slotFilter==="mine")return !!ownBooking(slot);
      if(slotFilter==="available")return slot.status==="AVAILABLE"||slot.status==="PROMOTION";
      if(slotFilter==="offers")return slot.status==="PROMOTION";
      return true;
    })]));
  },[days,areaFilter,period,slotFilter,venue.timezone,ownBooking,startsAt]);
  const {timeRows,slotsAtTime}=useMemo(()=>{
    const keys=new Set<string>();
    const lookup=new Map<string,VenueTimelineSlotDto[]>();
    for(const date of visibleDays){
      for(const slot of filteredDays[date]??[]){
        const time=clock(slot.startsAt,venue.timezone);
        keys.add(time);
        const key=date+"|"+time;
        const group=lookup.get(key);
        if(group)group.push(slot);else lookup.set(key,[slot]);
      }
    }
    return {timeRows:[...keys].sort(),slotsAtTime:lookup};
  },[filteredDays,visibleDays,venue.timezone]);
  const monthDays=useMemo(()=>{
    if(view!=="MONTH")return [];
    const dates:string[]=[];
    for(let d=range.from;d<=range.to&&dates.length<42;d=addDays(d,1))dates.push(d);
    return dates;
  },[view,range.from,range.to]);
  function navigate(delta:-1|1){
    const next=moveView(view,anchor,delta,language);
    if(next>limit&&delta===1)return;
    if(next<today&&delta===-1)return;
    setAnchor(next);setSelected(null);
  }
  const tap=useCallback((slot:VenueTimelineSlotDto,date:string)=>{
    const bookable=(slot.status==="AVAILABLE"||slot.status==="PROMOTION"||
      slot.status==="UNAVAILABLE")&&date>=today&&date<=limit&&
      Date.parse(slot.startsAt)>Date.now();
    const mine=ownBooking(slot);
    // Public unavailable slots never reveal someone else's reservation.
    if(!bookable&&!mine)return;
    setContactError(false);setCancelConfirm(false);
    setWatchError(false);setFavoriteError(false);
    setSelected({date,slot,fresh:days[date]?.fresh===true});
  },[today,limit,days,ownBooking]);
  function book(){
    if(!selected||!connected||!selected.fresh||!["AVAILABLE","PROMOTION"].includes(selected.slot.status)
      ||selected.date<today||selected.date>limit||!venue.onlineBookingEnabled||Date.parse(selected.slot.startsAt)<=Date.now())return;
    const slot=selected.slot;
    setSelected(null);setCancelConfirm(false);
    // Navigate only; the booking confirmation API independently revalidates price/occupancy.
    router.push({pathname:"/booking/confirm",params:{
      venueId:venue.id,areaId:slot.areaId,venueName:venue.name,
      startsAt:slot.startsAt,endsAt:slot.endsAt,
      priceAfn:String(slot.priceAfn),timeZone:venue.timezone,
    }});
  }
  const selectedWatch=selected?watches.find(x=>x.areaId===selected.slot.areaId&&
    x.startsAt===selected.slot.startsAt):undefined;
  async function toggleWatch(){
    if(!selected||!session||watchBusy||!connected||!selected.fresh)return;
    setWatchBusy(true);setWatchError(false);
    try{
      if(selectedWatch){
        await bookingApi.unwatchSlot(session.accessToken,selectedWatch.id);
        setWatches(all=>all.filter(x=>x.id!==selectedWatch.id));
      }else{
        const {watch}=await bookingApi.watchSlot(session.accessToken,{
          venueId:venue.id,areaId:selected.slot.areaId,startsAt:selected.slot.startsAt,
        });
        setWatches(all=>[...all.filter(x=>x.id!==watch.id),watch]);
      }
    }catch{setWatchError(true);}
    finally{setWatchBusy(false);}
  }
  async function saveFavorite(){
    if(!selected||!session||!connected||favoriteBusy)return;
    const time=clock(selected.slot.startsAt,venue.timezone);
    setFavoriteBusy(true);setFavoriteError(false);
    try{
      const response=await bookingApi.saveVenueTime(session.accessToken,venue.id,time);
      setFavorite(response.preferredStart);
    }catch{setFavoriteError(true);}
    finally{setFavoriteBusy(false);}
  }
  const selectedOwn=selected?ownBooking(selected.slot):undefined;
  const selectedWhatsapp=selected?venueWhatsAppUrl(venue,language,selected.slot,!!selectedOwn):null;
  return <View style={{gap:spacing.md}}>
    {favorite&&session?<AppText variant="caption" muted>
      {t("booking.community.savedTime")}: {formatClock12From24Hour(favorite)}
    </AppText>:null}
    {!venue.onlineBookingEnabled?<Card style={{gap:spacing.sm}}>
      <AppText weight="bold">{t("vd.bookingPaused")}</AppText>
      <AppText muted>{t("vd.bookingPausedBody")}</AppText>
    </Card>:<>
      <Card style={{gap:spacing.xs,padding:spacing.sm,borderRadius:10}}>
        <View style={[styles.controlRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <Button variant="secondary" label={tr("today")} onPress={()=>{
            setAnchor(today);setSelected(null);
          }}/>
          <Button variant="secondary" label={tr("refresh")} onPress={()=>{
            setSelected(null);setReload(v=>v+1);
          }}/>
          <View style={{flex:1}}/>
        </View>
        <View style={[styles.controlRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <Pressable accessibilityRole="button" accessibilityLabel={tr("previous")} accessibilityState={{disabled:anchor<=today}} disabled={anchor<=today} onPress={()=>navigate(-1)} style={{minWidth:44,minHeight:44,alignItems:"center",justifyContent:"center",opacity:anchor<=today?0.4:1}}><Ionicons name={isRTL?"chevron-forward":"chevron-back"} size={22} color={colors.primary}/></Pressable>
          <AppText weight="bold" style={styles.rangeLabel}>{formattedRange}</AppText>
          <Pressable accessibilityRole="button" accessibilityLabel={tr("next")} accessibilityState={{disabled:anchor>=limit}} disabled={anchor>=limit} onPress={()=>navigate(1)} style={{minWidth:44,minHeight:44,alignItems:"center",justifyContent:"center",opacity:anchor>=limit?0.4:1}}><Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={22} color={colors.primary}/></Pressable>
        </View>
        {view==="DAY"?<View style={{flexDirection:isRTL?"row-reverse":"row",gap:3}}>{Array.from({length:7},(_,i)=>addDays(anchor,i-3)).map(day=><Pressable key={day} accessibilityRole="button" accessibilityLabel={formatCalendarDate(day,language)} accessibilityState={{selected:day===anchor,disabled:day<today||day>limit}} disabled={day<today||day>limit} onPress={()=>{setAnchor(day);setSelected(null);}} style={{flex:1,minWidth:0,minHeight:48,justifyContent:"center",alignItems:"center",borderRadius:6,backgroundColor:day===anchor?colors.primary:colors.surfaceMuted,opacity:day<today||day>limit?0.45:1}}><AppText variant="caption" style={{color:day===anchor?"#FFFFFF":colors.textMuted}}>{formatCalendarDate(day,language,{weekday:"short"})}</AppText><AppText weight="semibold" style={{color:day===anchor?"#FFFFFF":colors.text}}>{formatCalendarDate(day,language,{day:"numeric"})}</AppText></Pressable>)}</View>:null}
        <View style={{flexDirection:compact?(isRTL?"row-reverse":"row"):"column",gap:spacing.sm}}>
          <View style={{flex:1,minWidth:0}}>
        <OptionSelect label={tr("calendarView")} testID="venue-timetable-view-select"
          value={view} options={ (["MONTH","WEEK","DAY"] as const).map(option=>({value:option,label:tr("view."+option)}))}
          onChange={option=>{setView(option);setSelected(null);}}/>
          </View>
          {view!=="MONTH"?<View style={{flex:1,minWidth:0}}>
          <OptionSelect label={tr("availabilityFilter")} value={slotFilter}
            options={[{value:"all",label:tr("allSlots")},{value:"available",label:t("booking.filter.quickAvailable")},{value:"offers",label:t("vd.sub.reserve.offers")},{value:"mine",label:tr("yourBooking")}]} 
            onChange={value=>{setSlotFilter(value);setSelected(null);}}/>
          </View>:null}
        </View>
        {view!=="MONTH"?<>
          <Pressable accessibilityRole="button" accessibilityState={{expanded:filtersExpanded}} onPress={()=>setFiltersExpanded(value=>!value)} style={[styles.controlRow,{flexDirection:isRTL?"row-reverse":"row",minHeight:44}]}>
            <Ionicons name="options-outline" size={18} color={colors.primary}/>
            <AppText weight="semibold" style={{flex:1,color:colors.primary}}>{t("booking.filter.more")}</AppText>
            <Ionicons name={filtersExpanded?"chevron-up":"chevron-down"} size={18} color={colors.primary}/>
          </Pressable>
          {filtersExpanded?<View style={{gap:spacing.sm}}>
          {venue.areas.length>1?<OptionSelect label={tr("areaFilter")} value={areaFilter}
            options={[{value:"",label:tr("allAreas")},...venue.areas.map(area=>({value:area.id,label:area.name}))]}
            onChange={value=>{setAreaFilter(value);setSelected(null);}}/>:null}
          <OptionSelect label={t("booking.filter.time")} value={period}
            options={ (["any","morning","afternoon","evening"] as const).map(value=>({value,label:t(("booking.filter."+value) as never)}))}
            onChange={value=>{setPeriod(value);setSelected(null);}}/>
            <Button variant="ghost" label={t("booking.filter.resetAdvanced")} onPress={()=>{setAreaFilter("");setPeriod("any");setSlotFilter("all");setSelected(null);}}/>
          </View>:null}
        </>:null}
      </Card>
      <Card style={{gap:spacing.xs,padding:spacing.sm,borderRadius:10}}>
        <Pressable accessibilityRole="button" accessibilityState={{expanded:legendExpanded}} onPress={()=>setLegendExpanded(value=>!value)}
          style={[styles.controlRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <AppText weight="bold" style={{flex:1}}>{tr("legendTitle")}</AppText>
          <Ionicons name={legendExpanded?"chevron-up":"chevron-down"} size={18} color={colors.textMuted}/>
        </Pressable>
        {legendExpanded?<AppText variant="caption" muted>{tr("legendExplanation")}</AppText>:null}
        <View style={[styles.legend,{flexDirection:isRTL?"row-reverse":"row"}]}>
          {legendExpanded?<View style={styles.legendItem}>
            <View style={[styles.swatch,{backgroundColor:"#DBEAFE",borderColor:"#60A5FA"}]}/>
            <AppText variant="caption">{tr("yourBooking")}</AppText>
          </View>:null}
          {(["AVAILABLE","UNAVAILABLE","PROMOTION","NOTICE_REQUIRED","PAST"] as const).filter(status=>legendExpanded||status==="AVAILABLE"||status==="UNAVAILABLE"||status==="PROMOTION").map(status=>
            <View key={status} style={styles.legendItem}>
              <View style={[styles.swatch,{backgroundColor:statusColors[status].bg,
                borderColor:statusColors[status].border}]}/>
              <AppText variant="caption">{tr("status."+status)}</AppText>
            </View>)}
        </View>
      </Card>
      {mineError?<Card style={{gap:spacing.xs}}>
        <AppText variant="caption" muted>{tr("myBookingLoadFailed")}</AppText>
        <Button variant="secondary" label={tr("refresh")} onPress={()=>setReload(value=>value+1)}/>
      </Card>:null}
      {view==="MONTH"?<Card style={{gap:spacing.md}}>
        <AppText variant="caption" muted>{tr("monthHint")}</AppText>
        <View style={styles.monthGrid}>{monthDays.map(date=><Pressable key={date}
          accessibilityRole="button" accessibilityLabel={formatCalendarDate(date,language)}
          disabled={date<today||date>limit}
          style={[styles.monthDay,date===today&&styles.monthToday,
            (!isSameDisplayMonth(date,anchor,language)||date<today||date>limit)&&styles.dim]}
          onPress={()=>{setAnchor(date);setView("DAY");}}>
          <AppText variant="caption" weight={date===today?"bold":"regular"}
            style={{color:date===today?colors.primary:colors.text}}>
            {formatCalendarDate(date,language,{day:"numeric"})}
          </AppText>
        </Pressable>)}</View>
      </Card>:<>
        {!connected?<Card><AppText style={{color:colors.warning}}>{tr("offlineNote")}</AppText></Card>:null}
        {error?<Card><AppText style={{color:colors.danger}}>{error}</AppText>
          <Button variant="secondary" label={t("common.retry")}
            onPress={()=>setReload(v=>v+1)}/></Card>:null}
        {!busy&&visibleDays.some(date=>slotDayState(days[date])==="cached")?<Card><AppText variant="caption" style={{color:colors.warning}}>{t("booking.cachedAvailabilityBody")}</AppText></Card>:null}
        {busy?<DataLoadingState variant="calendar" minHeight={340}/>:view==="DAY"?<>
          {visibleDays.map(date=><View key={date} style={{gap:spacing.sm}}>
            
            <View style={styles.dayGrid}>{(filteredDays[date]??[]).map(item=>
              <View key={item.areaId+"-"+item.startsAt} style={[styles.dayCell,{width:compact?"31.8%":"48%"}]}>
                <Slot item={item} date={date} own={ownBooking(item)}
                  timezone={venue.timezone} today={today} limit={limit}
                  promotionId={promotionId} startsAt={startsAt} t={t} onTap={tap}/>
              </View>)}</View>
            {slotDayState(days[date])==="unknown"?<Card><AppText muted>{t("vd25.availabilityUnknown")}</AppText></Card>:slotDayState(days[date])==="empty"?<Card><AppText muted>{tr("noScheduledSlots")}</AppText></Card>:(days[date]?.slots.length??0)>0&&!filteredDays[date]?.length?<Card><AppText muted>{tr("noFilterMatches")}</AppText></Card>:null}
          </View>)}
        </>:timeRows.length?<>
          <View testID="venue-week-grid" style={[styles.weekGridFrame,
            {flexDirection:isRTL?"row-reverse":"row"}]}>
            {/* Time stays pinned on the leading edge while the seven dates scroll. */}
            <View testID="venue-week-sticky-times" style={styles.weekTimeRail}>
              <View style={[styles.timeHeading,{height:weekHeaderHeight}]}>
                <Ionicons name="time-outline" size={19} color={colors.textMuted}/>
              </View>
              {timeRows.map(time=><View key={time}
                style={[styles.timeCell,{height:weekRowHeights[time]??44}]}>
                <AppText variant="caption" weight="semibold" forceLtr numberOfLines={1} style={{fontSize:11}}>
                  {formatClock12From24Hour(time)}
                </AppText>
              </View>)}
            </View>
            <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator
              testID="venue-week-scrollable-days"
              style={styles.weekDaysScroll} contentContainerStyle={styles.weekDaysContent}>
              <View>
                <View
                  onLayout={event=>{
                    const height=Math.ceil(event.nativeEvent.layout.height);
                    if(height>0)setWeekHeaderHeight(previous=>previous===height?previous:height);
                  }}
                  style={[styles.gridRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
                  {visibleDays.map(date=><Pressable key={date}
                    style={[styles.dayHeading,date===today&&styles.todayHeading]}
                    onPress={()=>{setAnchor(date);setView("DAY");}}>
                    <AppText variant="caption" weight="bold" style={{textAlign:"center"}}>
                      {formatCalendarDate(date,language,{weekday:"short"})}
                    </AppText>
                    <AppText variant="caption" muted>
                      {formatCalendarDate(date,language,{day:"numeric",month:"short"})}
                    </AppText>
                    {slotDayState(days[date])!=="scheduled"?<AppText variant="caption" muted numberOfLines={2} style={{textAlign:"center"}}>{t(slotDayState(days[date])==="cached"?"vd25.cachedDay":slotDayState(days[date])==="empty"?"vd25.noSchedule":"vd25.availabilityUnknown")}</AppText>:null}
                    {date===today?<AppText variant="caption" weight="semibold"
                      style={{color:colors.primary}}>{tr("today")}</AppText>:null}
                  </Pressable>)}
                </View>
                {timeRows.map(time=><View key={time}
                  onLayout={event=>measureWeekRow(time,event.nativeEvent.layout.height)}
                  style={[styles.gridRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
                  {visibleDays.map(date=>{
                    const found=slotsAtTime.get(date+"|"+time)??[];
                    return <View key={date+"-"+time} style={styles.weekCell}>
                      {found.map(item=><Slot weekly key={item.areaId+"-"+item.startsAt} item={item} date={date}
                        own={ownBooking(item)} timezone={venue.timezone} today={today} limit={limit}
                        promotionId={promotionId} startsAt={startsAt} t={t} onTap={tap}/>)}
                    </View>;
                  })}
                </View>)}
              </View>
            </ScrollView>
          </View>
          <AppText variant="caption" muted style={{textAlign:"center"}}>{tr("weeklyPriceHint")}</AppText>
        </>:<Card><AppText muted>{visibleDays.some(date=>(days[date]?.slots.length??0)>0)?tr("noFilterMatches"):visibleDays.every(date=>slotDayState(days[date])==="empty")?tr("noScheduledSlots"):t("vd25.availabilityUnknown")}</AppText></Card>}

      </>}
    </>}
    <Card style={{gap:spacing.xs,padding:spacing.sm}}>
      <AppText variant="bodyLarge" weight="bold">{tr("contactTitle")}</AppText>
      <View style={[styles.contactRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
        {callLink?<Button style={styles.contactButton} variant="secondary"
          label={tr("callVenue")} icon={<Ionicons name="call-outline" size={18} color={colors.primary}/>}
          onPress={()=>void openContact(callLink)}/>:null}
        <Button style={styles.contactButton} variant="secondary"
          label={tr("whatsapp")} icon={<Ionicons name="logo-whatsapp" size={18} color={colors.primary}/>}
          disabled={!whatsappLink} onPress={()=>{if(whatsappLink)void openContact(whatsappLink);}}/>
      </View>
      {!whatsappLink?<AppText variant="caption" muted>{tr("whatsappUnavailable")}</AppText>:null}
      <AppText variant="caption" muted>{tr("contactDisclaimer")}</AppText>
      {contactError?<AppText style={{color:colors.danger}}>{tr("contactFailed")}</AppText>:null}
    </Card>
    <Modal transparent visible={!!selected} animationType="fade"
      onRequestClose={()=>{if(!cancelBusy){setSelected(null);setCancelConfirm(false);}}}>
      <View style={styles.modalBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button"
          accessibilityLabel={tr("close")} onPress={()=>{if(!cancelBusy){setSelected(null);setCancelConfirm(false);}}}/>
        {selected?<ScrollView style={styles.modalPanel} contentContainerStyle={styles.modalContent}
          showsVerticalScrollIndicator>
          <View style={[styles.modalHeading,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <AppText variant="bodyLarge" weight="bold">{tr(selectedOwn?"yourBooking":"selectedSlot")}</AppText>
            <Pressable accessibilityRole="button" accessibilityLabel={tr("close")}
              disabled={cancelBusy} onPress={()=>{setSelected(null);setCancelConfirm(false);}}>
              <Ionicons name="close-circle" size={29} color={colors.textMuted}/>
            </Pressable>
          </View>
          <AppText weight="semibold">{formatCalendarDate(selected.date,language,{
            weekday:"long",day:"numeric",month:"long"})}</AppText>
          <AppText variant="title" weight="bold" style={{color:colors.primary}}>
            {displayClock(selected.slot.startsAt,venue.timezone,language)+" – "+
              displayClock(selected.slot.endsAt,venue.timezone,language)}
          </AppText>
          <AppText weight="bold">{selectedOwn?selectedOwn.priceAfn:selected.slot.priceAfn} AFN</AppText>
          <AppText muted>{selectedOwn
            ?tr(selectedOwn.status==="PENDING"?"myPending":"myConfirmed")
            :tr("status."+selected.slot.status)}</AppText>
          {selected.slot.originalPriceAfn!==null&&!selectedOwn?<AppText variant="caption" muted
            style={{textDecorationLine:"line-through"}}>
            {selected.slot.originalPriceAfn} AFN
          </AppText>:null}
          {selectedOwn?<>
            <AppText variant="caption" muted>{selectedOwn.cancellationPolicySnapshot}</AppText>
            {Date.parse(selectedOwn.startsAt)>Date.now()?
              cancelConfirm?<Card style={{gap:spacing.sm}}>
                <AppText style={{color:colors.danger}}>{tr("cancelConfirm")}</AppText>
                <Button label={tr("cancelReservation")} variant="danger"
                  loading={cancelBusy} disabled={!connected} onPress={()=>void cancelMine()}/>
                <Button label={tr("keepReservation")} variant="secondary"
                  disabled={cancelBusy} onPress={()=>setCancelConfirm(false)}/>
              </Card>:<Button label={tr("cancelReservation")} variant="danger"
                disabled={!connected} onPress={()=>setCancelConfirm(true)}/>:null}
          </>:selected.slot.status==="UNAVAILABLE"?<>
            <AppText variant="caption" muted>{t("booking.community.watchExplanation")}</AppText>
            {session?<Button label={t(selectedWatch?
              "booking.community.stopWatch":"booking.community.watchSlot")}
              disabled={!selected.fresh||!connected||watchBusy} loading={watchBusy}
              onPress={()=>void toggleWatch()}/>:
              <AppText variant="caption" muted>{t("booking.community.signInWatch")}</AppText>}
            {watchError?<AppText style={{color:colors.danger}}>{t("booking.community.watchError")}</AppText>:null}
          </>:selected.fresh&&connected&&["AVAILABLE","PROMOTION"].includes(selected.slot.status)?
            <Button label={t("booking.bookNow")} onPress={book}/>:
            <AppText variant="caption" muted>{tr("notBookable")}</AppText>}
          {selected.slot.status!=="PAST"&&session?<>
            <Button label={favorite===clock(selected.slot.startsAt,venue.timezone)?
              t("booking.community.saved"):t("booking.community.saveFavorite")}
              variant="secondary" onPress={()=>void saveFavorite()}
              disabled={!connected||favoriteBusy} loading={favoriteBusy}/>
            {favoriteError?<AppText style={{color:colors.danger}}>
              {t("booking.community.saveError")}</AppText>:null}
          </>:null}
          <View style={[styles.contactRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
            {callLink?<Button style={styles.contactButton} variant="secondary"
              label={tr("callVenue")} onPress={()=>void openContact(callLink)}/>:null}
            <Button style={styles.contactButton} variant="secondary"
              label={tr("whatsapp")} disabled={!selectedWhatsapp}
              onPress={()=>{if(selectedWhatsapp)void openContact(selectedWhatsapp);}}/>
          </View>
          <AppText variant="caption" muted>{tr("contactDisclaimer")}</AppText>
          {contactError?<AppText variant="caption" style={{color:colors.danger}}>
            {tr("contactFailed")}</AppText>:null}
          {error?<AppText variant="caption" style={{color:colors.danger}}>{error}</AppText>:null}
          <Button label={tr("close")} variant="ghost" onPress={()=>{setSelected(null);setCancelConfirm(false);}}/>
        </ScrollView>:null}
      </View>
    </Modal>
  </View>;
}
const styles=StyleSheet.create({
  controlRow:{alignItems:"center",gap:spacing.sm},
  controlButton:{minWidth:75,paddingHorizontal:spacing.sm},
  rangeLabel:{flex:1,minWidth:0,textAlign:"center"},
  modes:{borderRadius:radius.md,borderWidth:1,borderColor:colors.border,overflow:"hidden"},
  mode:{minHeight:46,flex:1,paddingHorizontal:spacing.xs,alignItems:"center",
    justifyContent:"center",backgroundColor:colors.surface},
  modeSelected:{backgroundColor:colors.primarySoft},
  legend:{flexDirection:"row",flexWrap:"wrap",gap:spacing.sm},
  legendItem:{flexDirection:"row",alignItems:"center",gap:spacing.xs},
  swatch:{width:12,height:12,borderRadius:5,borderWidth:1},
  weekGridFrame:{width:"100%",borderWidth:1,borderColor:colors.border,
    borderRadius:radius.md,overflow:"hidden",backgroundColor:colors.surface},
  weekTimeRail:{width:WEEK_TIME_COLUMN_WIDTH,flexShrink:0,
    backgroundColor:"#EFF6FF"},
  weekDaysScroll:{flex:1,minWidth:0},
  weekDaysContent:{flexGrow:0},
  gridRow:{alignItems:"stretch"},
  timeHeading:{width:WEEK_TIME_COLUMN_WIDTH,minHeight:48,backgroundColor:colors.surfaceMuted,
    alignItems:"center",justifyContent:"center",borderWidth:1,borderColor:colors.border},
  dayHeading:{width:WEEK_DAY_COLUMN_WIDTH,minHeight:48,backgroundColor:colors.surfaceMuted,
    alignItems:"center",justifyContent:"center",gap:3,borderWidth:1,borderColor:colors.border},
  todayHeading:{backgroundColor:"#DBEAFE"},
  timeCell:{width:WEEK_TIME_COLUMN_WIDTH,minHeight:44,justifyContent:"center",alignItems:"center",
    backgroundColor:"#EFF6FF",borderWidth:1,borderColor:colors.border,
    paddingHorizontal:spacing.xs},
  weekCell:{width:WEEK_DAY_COLUMN_WIDTH,minHeight:44,padding:2,borderWidth:1,borderColor:colors.border,
    gap:2,justifyContent:"center",backgroundColor:colors.surface},
  slot:{minHeight:54,borderRadius:radius.md,borderWidth:1,justifyContent:"center",
    alignItems:"stretch",paddingHorizontal:2,position:"relative",overflow:"hidden"},
  weeklySlot:{minHeight:40,borderRadius:5,paddingHorizontal:2},
  weeklyPriceRow:{flexDirection:"row",alignItems:"center",justifyContent:"center",gap:2,minHeight:40},
  target:{borderWidth:2,borderColor:colors.primary},
  slotProcessing:{position:"absolute",top:0,bottom:0,left:0,right:0,
    alignItems:"center",justifyContent:"center",backgroundColor:"rgba(255,255,255,0.82)",
    borderRadius:radius.md},
  pressed:{opacity:0.68},
  disabledSlot:{opacity:0.72},
  contactRow:{flexDirection:"row",flexWrap:"wrap",gap:spacing.sm},
  contactButton:{flexGrow:1,minWidth:125},
  modalBackdrop:{flex:1,backgroundColor:"rgba(9,22,47,0.72)",
    alignItems:"center",justifyContent:"center",padding:spacing.md},
  modalPanel:{width:"100%",maxWidth:480,maxHeight:"90%",backgroundColor:colors.surface,
    borderRadius:radius.lg},
  modalContent:{padding:spacing.lg,gap:spacing.sm},
  modalHeading:{justifyContent:"space-between",alignItems:"center"},
  dayGrid:{flexDirection:"row",flexWrap:"wrap",gap:spacing.xs},
  dayCell:{width:"48%",minWidth:0},
  monthGrid:{flexDirection:"row",flexWrap:"wrap",gap:3},
  monthDay:{width:"13.65%",minHeight:48,backgroundColor:colors.surfaceMuted,
    borderRadius:radius.sm,alignItems:"center",justifyContent:"center"},
  monthToday:{backgroundColor:colors.primarySoft,borderWidth:1,borderColor:colors.primary},
  dim:{opacity:.42},
});
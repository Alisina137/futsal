import {useOwnerDesktopWorkspace} from "../../../src/components/owner/OwnerWorkspaceContext";
import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import type {BookingDto,OwnerBookingListResponse,BookingSource} from "@leaguekick/contracts";
import {router,useFocusEffect,useLocalSearchParams} from "expo-router";
import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {AppState,Modal,Platform,Pressable,StyleSheet,View} from "react-native";
import {OwnerReceiptPanel} from "../../../src/components/staff/OwnerReceiptPanel";
import {AttendancePanel} from "../../../src/components/bookings/AttendancePanel";
import {todayKabul} from "../../../src/lib/timetable-calendar";
import {OwnerBookingDatePicker} from "../../../src/components/owner/OwnerBookingDatePicker";
import {AppText} from "../../../src/components/ui/AppText";
import {Button} from "../../../src/components/ui/Button";
import {Card} from "../../../src/components/ui/Card";
import {DataLoadingState} from "../../../src/components/ui/DataLoadingState";
import {Screen} from "../../../src/components/ui/Screen";
import {TextField} from "../../../src/components/ui/TextField";
import {ownerApi} from "../../../src/lib/api";
import {recurringText} from "../../../src/lib/recurring-text";
import {phase32Text} from "../../../src/lib/phase32-customer-text";
import {OwnerSeriesDirectory} from "../../../src/components/owner/OwnerSeriesDirectory";
import {formatLocalDateTimeParts} from "../../../src/lib/date-time";
import {ownerBookingStatusOptions,ownerBookingStatusScope,ownerBookingDateFilter,
  ownerBookingStatusThemes,ownerBookingDisplayStatus,ownerBookingRouteFilters,type OwnerBookingStatusFilter}
  from "../../../src/lib/owner-bookings";
import {useAuth} from "../../../src/providers/AuthProvider";
import {useLocale} from "../../../src/providers/LocaleProvider";

type SourceFilter="ALL"|BookingSource;
type OwnerDecision={booking:BookingDto;kind:"approve"|"reject"|"cancel"};
const sourceOptions:SourceFilter[]=["ALL","ONLINE","MANUAL"];
const PAGE_SIZE=15;

export default function OwnerBookingsScreen(){
  const params=useLocalSearchParams<{status?:string;date?:string}>();
  const {session}=useAuth();
  const desktop=useOwnerDesktopWorkspace();
  const {t,isRTL,language}=useLocale();
  const token=session?.accessToken;
  const userId=session?.user.id;
  const [showSeries,setShowSeries]=useState(false);
  const [searchText,setSearchText]=useState("");
  const [query,setQuery]=useState("");
  const [source,setSource]=useState<SourceFilter>("ALL");
  const [status,setStatus]=useState<OwnerBookingStatusFilter>("ALL");
  const [from,setFrom]=useState("");
  const [to,setTo]=useState("");
  const [page,setPage]=useState(1);
  const [data,setData]=useState<OwnerBookingListResponse|null>(null);
  const [loadedToken,setLoadedToken]=useState<string|null>(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const [decision,setDecision]=useState<OwnerDecision|null>(null);
  const [decisionBusy,setDecisionBusy]=useState(false);
  const [decisionReason,setDecisionReason]=useState("");
  const actorRef=useRef(token);actorRef.current=token;
  const [actionError,setActionError]=useState<string|null>(null);
  const generation=useRef(0);
  const actionLock=useRef(false);
  const criteria=ownerBookingDateFilter(from,to);
  const scope=ownerBookingStatusScope(status);
  const safeData=loadedToken===token?data:null;
  const formatter=useMemo(()=>new Intl.NumberFormat(language),[language]);
  const nowMs=Date.now();

  useEffect(()=>{
    // A role or signed-in account switch must never retain another owner's data.
    generation.current++;
    setData(null);setLoadedToken(null);setShowSeries(false);
    const route=ownerBookingRouteFilters(params.status,params.date);
    setSearchText("");setQuery("");setSource("ALL");setStatus(route.status);
    setFrom(route.from);setTo(route.to);setPage(1);setError(null);setActionError(null);
    setDecision(null);setDecisionReason("");
  },[userId,token,params.status,params.date]);

  useEffect(()=>{
    const timer=setTimeout(()=>{
      setQuery(searchText.trim());setPage(1);
    },350);
    return()=>clearTimeout(timer);
  },[searchText]);

  const load=useCallback(async()=>{
    if(actionLock.current||showSeries)return;
    const request=++generation.current;
    if(!token||!criteria.valid){
      setData(null);setLoadedToken(null);setLoading(false);return;
    }
    setLoading(true);setError(null);
    try{
      const result=await ownerApi.listBookings(token,{
        scope,page,pageSize:PAGE_SIZE,q:query,
        ...(source!=="ALL"?{source}:{}),
        ...(status!=="ALL"&&status!=="HISTORY"?{status}:{}),
        ...(criteria.from?{from:criteria.from}:{}),
        ...(criteria.to?{to:criteria.to}:{}),
      });
      if(request!==generation.current)return;
      setData(result);setLoadedToken(token);
    }catch{
      if(request===generation.current){
        setError(t("owner.phase3.loadError"));setData(null);
      }
    }finally{
      if(request===generation.current)setLoading(false);
    }
  },[token,scope,criteria.valid,criteria.from,criteria.to,page,query,source,status,t,showSeries]);

  useFocusEffect(useCallback(()=>{
    void load();
    const timer=setInterval(()=>{
      if(AppState.currentState==="active")void load();
    },30_000);
    return()=>{generation.current++;clearInterval(timer);};
  },[load]));

  const latestLoad=useRef(load);latestLoad.current=load;
  const resetResults=()=>{generation.current++;setData(null);setPage(1);setError(null);};
  function clearFilters(){
    resetResults();
    setSearchText("");setQuery("");setSource("ALL");setStatus("ALL");
    setFrom("");setTo("");
  }
  async function applyDecision(){
    if(!token||!decision||actionLock.current)return;
    actionLock.current=true;setDecisionBusy(true);setActionError(null);
    const target=decision;
    generation.current++;
    try{
      if(target.kind==="approve"){
        await ownerApi.confirmBooking(token,target.booking.id);
      }else{
        await ownerApi.cancelBooking(token,target.booking.id,
          decisionReason.trim()||t(target.kind==="reject"?"schedule.requestsRejectedReason":"owner.phase3.cancelReason"));
      }
      if(actorRef.current===token){setDecision(null);setDecisionReason("");setData(null);setPage(1);}
    }catch{
      if(actorRef.current===token){
        setDecision(null);setActionError(t(target.kind==="approve"||target.kind==="reject"
          ?"schedule.requestsActionError":"owner.phase3.cancelError"));
        setData(null);
      }
    }finally{actionLock.current=false;setDecisionBusy(false);if(actorRef.current===token)void latestLoad.current();}
  }
  const currentDecision=decision?.kind;
  const confirmTitle=currentDecision==="approve"?t("schedule.requestsApproveTitle"):
    currentDecision==="reject"?t("schedule.requestsRejectTitle"):t("owner.phase3.cancelTitle");
  const confirmDescription=currentDecision==="approve"?t("schedule.requestsApproveConfirm"):
    currentDecision==="reject"?t("schedule.requestsRejectConfirm"):t("owner.phase3.cancelConfirm");
  const actionLabel=currentDecision==="approve"?t("schedule.approveBooking"):
    currentDecision==="reject"?t("schedule.requestsReject"):t("owner.phase3.cancelBooking");

  if(showSeries)return <OwnerSeriesDirectory key={userId??"anonymous"} onBack={()=>setShowSeries(false)}/>;
  return <Screen embedded>
    <View testID="owner-phase1-bookings" style={styles.stack}>
      <View style={[styles.heading,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <View style={styles.headingIcon}>
          <Ionicons name="receipt-outline" size={24} color={colors.primary}/>
        </View>
        <View style={{flex:1}}>
          <AppText variant="title" weight="bold">{t("owner.dashboardNav.bookings")}</AppText>
          <AppText variant="caption" muted>{t("owner.phase3.subtitle")}</AppText>
        </View>
      </View>
      {/* The former four-tab navigation has been replaced by a single,
          searchable booking directory and a clear status filter. */}
      <Button label={phase32Text[language].open} variant="secondary" onPress={()=>router.push("/owner/customers")} testID="phase32-customer-directory"/>
      <Button label={recurringText[language].directory} variant="secondary" onPress={()=>setShowSeries(true)} testID="phase29-series-directory"/>
      <Card testID="owner-booking-search-filters" style={styles.filters}>
        <Button label={t("attendance.todayQueue")} variant="secondary" onPress={()=>{resetResults();setSearchText("");setQuery("");setSource("ALL");setStatus("ALL");const day=todayKabul();setFrom(day);setTo(day);}}/>
        <TextField label={t("owner.phase3.search")} value={searchText}
          placeholder={t("owner.phase3.searchHint")}
          maxLength={100} onChangeText={value=>{setSearchText(value);resetResults();}}/>
        <AppText variant="caption" weight="semibold">{t("owner.phase3.status")}</AppText>
        <View testID="owner-booking-status-filters"
          style={[styles.filterRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
          {ownerBookingStatusOptions.map(value=><Chip key={value}
            testID={`owner-booking-status-${value}`}
            active={status===value}
            colorsForStatus={ownerBookingStatusThemes[value]}
            text={t(`owner.phase3.status.${value}` as never)}
            onPress={()=>{resetResults();setStatus(value);}}/>)}
        </View>
        <AppText variant="caption" weight="semibold">{t("owner.phase3.source")}</AppText>
        <View style={[styles.filterRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
          {sourceOptions.map(value=><Chip key={value}
            text={t(`owner.phase3.source.${value}` as never)}
            active={source===value} onPress={()=>{resetResults();setSource(value);}}/>)}
        </View>
        <View testID="owner-booking-date-filters"
          style={[styles.dateRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <OwnerBookingDatePicker label={t("owner.phase3.from")} value={from}
            testID="owner-booking-from-date-picker"
            onChange={value=>{resetResults();setFrom(value);}}/>
          <OwnerBookingDatePicker label={t("owner.phase3.to")} value={to}
            testID="owner-booking-to-date-picker"
            onChange={value=>{resetResults();setTo(value);}}/>
        </View>
        {!criteria.valid?<AppText style={{color:colors.danger}}>
          {t("owner.phase3.invalidDates")}
        </AppText>:null}
        <View style={[styles.actionRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <Button variant="ghost" label={t("owner.phase3.clearFilters")}
            onPress={clearFilters} style={{flex:1}}/>
          <Button label={t("owner.phase1.openCalendar")} variant="secondary"
            style={{flex:1}} onPress={()=>router.push("/owner/schedule")}/>
        </View>
      </Card>
      {actionError?<Card><AppText style={{color:colors.danger}}>{actionError}</AppText></Card>:null}
      {error?<Card style={styles.stack}>
        <AppText style={{color:colors.danger}}>{error}</AppText>
        <Button variant="secondary" label={t("common.retry")} onPress={()=>void load()}/>
      </Card>:null}
      {criteria.valid?<>
        <View style={[styles.heading,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <AppText weight="bold" variant="bodyLarge" style={{flex:1}}>
            {t("owner.phase3.results")}
          </AppText>
          <AppText variant="caption" muted>
            {safeData?`${formatter.format(safeData.total)} ${t("owner.phase3.records")}`:"—"}
          </AppText>
        </View>
        {loading&&!safeData?<DataLoadingState variant="list" minHeight={240}/>:null}
        {safeData?.bookings.length===0&&!loading&&!error?<Card>
          <AppText muted>{t("owner.phase3.empty")}</AppText>
        </Card>:null}
        <View testID="phase77-booking-grid" style={desktop?{flexDirection:isRTL?"row-reverse":"row",flexWrap:"wrap",gap:spacing.md}:styles.stack}>
        {safeData?.bookings.map(booking=><View key={booking.id} style={desktop?{width:"48.5%",minWidth:0}:undefined}><BookingCard
          booking={booking} nowMs={nowMs}
          onApprove={()=>{setDecisionReason("");setDecision({booking,kind:"approve"});}}
          onReject={()=>{setDecisionReason("");setDecision({booking,kind:"reject"});}}
          onCancel={()=>{setDecisionReason("");setDecision({booking,kind:"cancel"});}}/><OwnerReceiptPanel key={booking.id} bookingId={booking.id}/></View>)}
        </View>
        {safeData&&safeData.total>0?<View style={styles.pager}>
          <AppText variant="caption" muted style={{textAlign:"center"}}>
            {t("owner.phase3.page",{page:safeData.page,
              total:Math.max(1,Math.ceil(safeData.total/safeData.pageSize))})}
          </AppText>
          <View style={[styles.dateRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <Button label={t("owner.phase3.previous")} variant="secondary"
              disabled={page<=1||loading} style={{flex:1}}
              onPress={()=>{setData(null);setPage(current=>Math.max(1,current-1));}}/>
            <Button label={t("owner.phase3.next")} variant="secondary"
              disabled={!safeData.hasMore||loading} style={{flex:1}}
              onPress={()=>{setData(null);setPage(current=>current+1);}}/>
          </View>
        </View>:null}
      </>:null}
      <Modal transparent visible={decision!==null} animationType="fade"
        onRequestClose={()=>{if(!decisionBusy)setDecision(null);}}>
        <View style={styles.overlay}>
          <Card style={styles.dialog}>
            <AppText variant="bodyLarge" weight="bold">{confirmTitle}</AppText>
            <AppText>{confirmDescription}</AppText>
            {currentDecision&&currentDecision!=="approve"?<TextField label={t("attendance.reason")} value={decisionReason} onChangeText={setDecisionReason} maxLength={240} editable={!decisionBusy}/>:null}
            {decision?<AppText variant="caption" muted>
              {decision.booking.customerName||t("schedule.onlinePlayer")} ·
              {" "}{formatLocalDateTimeParts(decision.booking.startsAt,language).date}
              {" · "}{formatLocalDateTimeParts(decision.booking.startsAt,language).time}
            </AppText>:null}
            <View style={[styles.actionRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
              <Button label={t("common.cancel")} variant="secondary" disabled={decisionBusy}
                onPress={()=>setDecision(null)} style={{flex:1}}/>
              <Button label={actionLabel} loading={decisionBusy}
                variant={currentDecision==="approve"?"primary":"danger"}
                onPress={()=>void applyDecision()} style={{flex:1}}/>
            </View>
          </Card>
        </View>
      </Modal>
    </View>
  </Screen>;
}

function Chip({text,active,onPress,testID,colorsForStatus}:{
  text:string;active:boolean;onPress:()=>void;testID?:string;
  colorsForStatus?:{background:string;border:string;text:string};
}){
  return <Pressable testID={testID} onPress={onPress} accessibilityRole="button"
    accessibilityState={{selected:active}}
    style={[styles.chip,active&&!colorsForStatus&&styles.selected,
      colorsForStatus&&{
        borderColor:colorsForStatus.border,
        backgroundColor:active?colorsForStatus.background:colors.surface,
      },
      active&&colorsForStatus&&{borderWidth:2}]}>
    <AppText variant="caption" weight="semibold"
      style={colorsForStatus&&active?{color:colorsForStatus.text}:
        active?styles.selectedText:undefined}>
      {text}
    </AppText>
    {active?<Ionicons name="checkmark" size={13}
      color={colorsForStatus?.text??colors.primary}/>:null}
  </Pressable>;
}

function BookingCard({booking,onApprove,onReject,onCancel,nowMs}:{
  booking:BookingDto;onApprove:()=>void;onReject:()=>void;
  onCancel:()=>void;nowMs:number;
}){
  const {t,isRTL,language}=useLocale();
  const start=formatLocalDateTimeParts(booking.startsAt,language);
  const end=formatLocalDateTimeParts(booking.endsAt,language);
  const shownStatus=ownerBookingDisplayStatus(booking,nowMs);
  const theme=ownerBookingStatusThemes[shownStatus];
  const isPending=booking.status==="PENDING";
  const canApprove=isPending&&Date.parse(booking.startsAt)>nowMs;
  const canCancel=booking.status==="CONFIRMED"&&Date.parse(booking.startsAt)>nowMs;
  return <Card testID={`owner-phase3-booking-${booking.id}`} style={styles.bookingCard}>
    <View style={[styles.heading,{flexDirection:isRTL?"row-reverse":"row"}]}>
      <View style={{flex:1,gap:4}}>
        <AppText weight="bold" variant="bodyLarge" numberOfLines={2}>
          {booking.customerName||t("schedule.onlinePlayer")}
        </AppText>
        <AppText variant="caption" muted>{booking.areaName}</AppText>
      </View>
      <View testID={`owner-booking-badge-${shownStatus}`}
        style={[styles.statusBadge,{backgroundColor:theme.background,borderColor:theme.border}]}>
        <AppText variant="caption" weight="semibold" style={{color:theme.text}}>
          {t(`owner.phase3.status.${shownStatus}` as never)}
        </AppText>
      </View>
    </View>
    <View style={[styles.heading,{flexDirection:isRTL?"row-reverse":"row"}]}>
      <Ionicons name="calendar-outline" size={17} color={colors.primary}/>
      <AppText style={{flex:1}}>{start.date}</AppText>
    </View>
    <View style={[styles.heading,{flexDirection:isRTL?"row-reverse":"row"}]}>
      <Ionicons name="time-outline" size={17} color={colors.primary}/>
      <AppText forceLtr style={{flex:1}}>{start.time} – {end.time}</AppText>
    </View>
    <View style={[styles.heading,{flexDirection:isRTL?"row-reverse":"row"}]}>
      <AppText variant="caption" muted>{t(`owner.phase3.source.${booking.source}` as never)}</AppText>
      <AppText style={{flex:1}} weight="semibold">
        {new Intl.NumberFormat(language).format(booking.priceAfn)} AFN
      </AppText>
    </View>
    {booking.seriesId?<Button variant="secondary" label={recurringText[language].view} onPress={()=>router.push({pathname:Platform.OS==="web"?"/owner/booking-series":"/booking/series",params:{id:booking.seriesId!,owner:"1"}})}/>:null}
    {booking.customerPhone?<AppText variant="caption" muted forceLtr>
      {booking.customerPhone}
    </AppText>:null}
    {booking.note?<AppText variant="caption" muted>{booking.note}</AppText>:null}
    {booking.status==="CANCELLED"&&booking.cancellationReason?<AppText
      variant="caption" muted>{booking.cancellationReason}</AppText>:null}
    {isPending?<View style={[styles.actionRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
      <Button testID={`owner-booking-approve-${booking.id}`}
        label={t("schedule.approveBooking")} disabled={!canApprove}
        onPress={onApprove} style={{flex:1}}/>
      <Button testID={`owner-booking-reject-${booking.id}`}
        label={t("schedule.requestsReject")} variant="secondary"
        onPress={onReject} style={{flex:1}}/>
    </View>:null}
    {isPending&&!canApprove?<AppText variant="caption" style={{color:colors.danger}}>
      {t("schedule.requestsExpired")}
    </AppText>:null}
    {canCancel?<Button variant="secondary" label={t("owner.phase3.cancelBooking")}
      onPress={onCancel}/>:null}
    <AttendancePanel booking={booking} owner/>
  </Card>;
}

const styles=StyleSheet.create({
  stack:{gap:spacing.md},
  heading:{alignItems:"center",gap:spacing.sm},
  headingIcon:{width:42,height:42,borderRadius:radius.md,
    backgroundColor:colors.primarySoft,justifyContent:"center",alignItems:"center"},
  selected:{borderColor:colors.primary,backgroundColor:colors.primarySoft},
  selectedText:{color:colors.primary},
  filters:{gap:spacing.sm},
  filterRow:{gap:spacing.xs,flexWrap:"wrap"},
  chip:{minHeight:44,paddingHorizontal:spacing.md,justifyContent:"center",
    alignItems:"center",flexDirection:"row",gap:spacing.xs,
    borderWidth:1,borderColor:colors.border,borderRadius:radius.pill,
    backgroundColor:colors.surface},
  dateRow:{gap:spacing.sm,alignItems:"flex-start"},
  actionRow:{gap:spacing.sm,alignItems:"stretch"},
  statusBadge:{backgroundColor:colors.primarySoft,paddingHorizontal:spacing.sm,
    borderWidth:1,borderColor:colors.border,
    paddingVertical:spacing.xs,borderRadius:radius.pill},
  bookingCard:{gap:spacing.md},
  pager:{gap:spacing.md,marginTop:spacing.sm},
  overlay:{flex:1,backgroundColor:"#00000066",padding:spacing.lg,
    justifyContent:"center"},
  dialog:{gap:spacing.md,width:"100%",maxWidth:500,alignSelf:"center"},
});

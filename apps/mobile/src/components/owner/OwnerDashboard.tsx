import {useOwnerDesktopWorkspace} from "./OwnerWorkspaceContext";
import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import type {OwnerOnboardingStatus} from "@leaguekick/contracts";
import {dashboardLiveRead,dashboardSnapshotAfterAccess} from "../../lib/api-cache";
import {router,useFocusEffect} from "expo-router";
import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {AppState,Pressable,ScrollView,StyleSheet,View} from "react-native";
import {ApiRequestError,competitionApi,ownerApi} from "../../lib/api";
import {
  computeOwnerOverview,ownerAttentionItems,ownerPerformance,overviewTabs,percentage,
  ownerOverviewCalendarDay,ownerOverviewAnalytics,ownerQuickSlotParams,ownerOverviewCanCreate,ownerOverviewAllClear,
  type OverviewSnapshot,type OverviewTab,
} from "../../lib/owner-dashboard-overview";
import {addDays,formatCalendarDate,formatCalendarTime,todayKabul} from "../../lib/timetable-calendar";
import {useVisibleTab} from "../../hooks/useVisibleTab";
import {useAuth} from "../../providers/AuthProvider";
import {useLocale} from "../../providers/LocaleProvider";
import {useNetwork} from "../../providers/NetworkProvider";
import {formatLocalDateTime} from "../../lib/date-time";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {Card} from "../ui/Card";
import {DataLoadingState} from "../ui/DataLoadingState";
import {Screen} from "../ui/Screen";

type LoadedOverview={
  token:string;
  date:string;
  status:OwnerOnboardingStatus|null;
  snapshot:OverviewSnapshot|null;
  statusError:string|null;
  checkedAt?:number;
};

/** All dashboard panels reuse authoritative venue-scoped booking, calendar,
 * competition and analytics endpoints. Optional section failure never hides
 * unrelated data; failed sections display unavailable rather than false zero. */
export function OwnerDashboard(){
  const {session}=useAuth();
  const desktop=useOwnerDesktopWorkspace();
  const {t,isRTL,language}=useLocale();
  const {isOnline,apiReachable,reconnectVersion,apiReconnectVersion}=useNetwork();
  const connected=isOnline&&apiReachable!==false;
  const token=session?.accessToken;
  const userId=session?.user.id;
  const [tab,setTab]=useState<OverviewTab>("today");
  const nav=useVisibleTab<OverviewTab>(tab);
  const [loaded,setLoaded]=useState<LoadedOverview|null>(null);
  const [loading,setLoading]=useState(true);
  const [manualRefresh,setManualRefresh]=useState(false);
  const [now,setNow]=useState(Date.now());
  const generation=useRef(0);
  useEffect(()=>{
    // Never retain another owner's selected private overview section.
    setTab("today");
  },[userId]);
  const dayKey=todayKabul();
  const current=loaded?.token===token?loaded:null;
  const status=current?.status??null;
  const snapshot=current?.date===dayKey?current.snapshot:null;
  const summary=useMemo(()=>status&&snapshot
    ?computeOwnerOverview(snapshot,status,dayKey,now):null,
    [snapshot,status,dayKey,now]);
  const attention=useMemo(()=>summary?ownerAttentionItems(summary):[],[summary]);
  const performance=ownerPerformance(snapshot?.analytics??null);
  const quickSlot=ownerQuickSlotParams(summary?.nextFreeSlot??null,dayKey,now);
  const canCreate=connected&&ownerOverviewCanCreate(status)&&!loading&&current?.date===dayKey;
  const formatNumber=useMemo(()=>new Intl.NumberFormat(language),[language]);
  const count=(value:number|null|undefined)=>value===null||value===undefined
    ?"—":formatNumber.format(value);
  const money=(value:number|null|undefined)=>value===null||value===undefined
    ?"—":`${formatNumber.format(value)} AFN`;

  const load=useCallback(async(manual=false)=>{
    const request=++generation.current;
    if(!token){setLoaded(null);setLoading(false);return;}
    const date=todayKabul();
    setLoading(true);setManualRefresh(manual);
    try{
      const status=await dashboardLiveRead(token,"owner-status",()=>ownerApi.getStatus(token));
      if(request!==generation.current)return;
      if(!status.venue){
        setLoaded({token,date,status,snapshot:null,statusError:null});
        return;
      }
      const venueId=status.venue.id;
      const prove=(value:typeof status)=>value.venue?.id===venueId;
      const cachedCompetitions=dashboardSnapshotAfterAccess<Awaited<ReturnType<typeof competitionApi.ownerList>>,typeof status>(token,"owner-competitions:"+venueId,"owner-status",status,prove);
      const cachedAnalytics=dashboardSnapshotAfterAccess<Awaited<ReturnType<typeof ownerApi.analytics>>,typeof status>(token,"owner-analytics:"+venueId+":"+date,"owner-status",status,prove);
      if(cachedCompetitions||cachedAnalytics){
        setLoaded(previous=>previous?.token===token&&previous.date===date&&previous.status?.venue?.id===venueId?previous:{token,date,status,statusError:null,snapshot:{day:null,pending:null,competitions:cachedCompetitions?.competitions??null,analytics:ownerOverviewAnalytics(cachedAnalytics,addDays(date,-6),date),failures:["calendar","pending"]}});
      }
      const settled=await Promise.allSettled([
        dashboardLiveRead(token,"owner-calendar:"+venueId+":"+date,()=>ownerApi.timetableCalendar(token,date,date,null),false),
        dashboardLiveRead(token,"owner-pending:"+venueId,()=>ownerApi.pendingBookings(token),false),
        dashboardLiveRead(token,"owner-competitions:"+venueId,()=>competitionApi.ownerList(token)),
        dashboardLiveRead(token,"owner-analytics:"+venueId+":"+date,()=>ownerApi.analytics(token,addDays(date,-6),date)),
      ] as const);
      if(request!==generation.current)return;
      const [calendar,pending,competitions,analytics]=settled;
      const day=ownerOverviewCalendarDay(calendar.status==="fulfilled"?calendar.value:null,date);
      const period=ownerOverviewAnalytics(analytics.status==="fulfilled"?analytics.value:null,addDays(date,-6),date);
      const failures:Array<OverviewSnapshot["failures"][number]>=[];
      if(!day)failures.push("calendar");
      if(pending.status==="rejected")failures.push("pending");
      if(competitions.status==="rejected")failures.push("competitions");
      if(!period)failures.push("analytics");
      setLoaded({
        token,date,status,statusError:null,checkedAt:Date.now(),
        snapshot:{
          day,
          pending:pending.status==="fulfilled"?pending.value.bookings.filter(booking=>booking.venueId===status.venue!.id):null,
          competitions:competitions.status==="fulfilled"?competitions.value.competitions:null,
          analytics:period,
          failures,
        },
      });
    }catch(cause){
      if(request!==generation.current)return;
      // Never mistake a failed status read for a venue that has not been set up.
      setLoaded({token,date,status:null,snapshot:null,statusError:
        cause instanceof ApiRequestError&&cause.isNetworkError
          ?t("owner.networkError"):t("owner.loadError")});
    }finally{
      if(request===generation.current){setNow(Date.now());setLoading(false);setManualRefresh(false);}
    }
  },[token,t]);

  useFocusEffect(useCallback(()=>{
    void load();
    // Dashboard returns current operational state even when the owner stays
    // on this screen while another user submits a booking.
    const timer=setInterval(()=>{
      if(AppState.currentState==="active")void load();
    },60_000);
    const foreground=AppState.addEventListener("change",state=>{if(state==="active")void load();});
    return()=>{generation.current++;clearInterval(timer);foreground.remove();};
  },[load,reconnectVersion,apiReconnectVersion]));

  const links=[
    {key:"bookings",icon:"receipt-outline",label:"owner.dashboardNav.bookings",href:"/owner/bookings"},
    {key:"schedule",icon:"calendar-outline",label:"owner.dashboardNav.schedule",href:"/owner/schedule"},
    {key:"competitions",icon:"trophy-outline",label:"owner.dashboardNav.competitions",href:"/owner/competitions"},
    {key:"analysis",icon:"stats-chart-outline",label:"owner.dashboardNav.analysis",href:"/owner/analytics"},
  ] as const;
  const goSchedule=()=>router.push({pathname:"/owner/schedule",params:{date:dayKey}});
  const goPending=()=>router.push({pathname:"/owner/bookings",params:{status:"PENDING"}});
  const goEvent=(id:string)=>router.push({pathname:"/owner/schedule",params:{date:dayKey,focusEvent:id,requestKey:String(Date.now())}});
  if(loading&&!current)return <Screen embedded>
    <DataLoadingState variant="dashboard" minHeight={430}/>
  </Screen>;

  return <Screen embedded refreshing={manualRefresh&&loading&&!!current} onRefresh={()=>void load(true)} restoreScrollKey="owner-overview" restoreScrollReady={!loading&&!!current}>
    <View testID="owner-phase1-overview" style={styles.hero}>
      <View style={[styles.heroRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <View style={styles.heroIcon}>
          <Ionicons name="business-outline" color="#FFFFFF" size={26}/>
        </View>
        <View style={{flex:1,gap:4}}>
          <AppText variant="bodyLarge" weight="bold" style={{color:"#FFFFFF"}}>
            {status?.venue?.name??t("owner.dashboardTitle")}
          </AppText>
          <AppText variant="caption" style={{color:"#DBEAFE"}}>
            {t("owner.phase2.subtitle")}
          </AppText>
          <AppText variant="caption" style={{color:"#FFFFFF"}}>
            {formatCalendarDate(dayKey,language,{weekday:"long",month:"long",day:"numeric",year:"numeric"})}
          </AppText>
        </View>
      </View>
      {status?<View style={[styles.subscriptionPill,{alignSelf:isRTL?"flex-end":"flex-start"}]}>
        <AppText variant="caption" weight="semibold" style={{color:"#FFFFFF"}}>
          {t(`owner.subscription.${status.subscription.state}` as never)}
        </AppText>
      </View>:null}
      {summary?.subscriptionDeadline?<AppText variant="caption" style={{color:"#FFFFFF"}}>{t("owner.phase26.deadline")}: {formatLocalDateTime(summary.subscriptionDeadline,language)}</AppText>:null}
    </View>

    {current?.statusError?<Card style={styles.stack}>
      <AppText style={{color:colors.danger}}>{current.statusError}</AppText>
      <Button label={t("common.retry")} variant="secondary" onPress={()=>void load()}/>
    </Card>:null}

    {!status?.venue&&!current?.statusError?<Card style={styles.stack}>
      <AppText weight="semibold" style={{color:colors.primary}}>{t("owner.setupRequiredTitle")}</AppText>
      <AppText>{t("owner.setupRequiredBody")}</AppText>
      <Button label={t("owner.startSetup")} onPress={()=>router.push("/owner/onboarding")}/>
    </Card>:null}

    {status?.venue?<View style={styles.stack}>
      <ScrollView testID="owner-phase2-subnavigation" horizontal
        ref={nav.scrollRef} onLayout={nav.onViewport}
        onContentSizeChange={nav.onContentSize}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.tabs,{flexDirection:isRTL?"row-reverse":"row"}]}>
        {overviewTabs.map(id=><Pressable
          key={id} testID={`owner-phase2-tab-${id}`}
          accessibilityRole="tab" accessibilityState={{selected:tab===id}}
          accessibilityLabel={t(`owner.phase2.tab.${id}` as never)}
          onLayout={event=>nav.cellLayout(id,event)}
          onPress={()=>{setTab(id);nav.focus(id,true);}}
          style={[styles.tab,tab===id&&styles.tabSelected]}>
          <AppText variant="caption" weight="semibold"
            style={tab===id?styles.tabTextSelected:undefined}>
            {t(`owner.phase2.tab.${id}` as never)}
          </AppText>
        </Pressable>)}
      </ScrollView>

      {snapshot?.failures.length?<Card style={styles.alert}>
        <AppText style={{color:colors.warning}}>{t("owner.phase2.partialError")}</AppText>
        <Button variant="secondary" label={t("common.retry")} onPress={()=>void load()}/>
      </Card>:null}
      <View style={[styles.sectionHeading,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <AppText variant="caption" muted style={{flex:1}}>{!connected?t("owner.phase26.offline"):loading?t("owner.phase2.refreshing"):current?.checkedAt?t("owner.phase26.lastChecked")+": "+formatLocalDateTime(new Date(current.checkedAt).toISOString(),language):t("owner.phase2.unavailable")}</AppText>
        <Button label={t("common.retry")} variant="ghost" disabled={loading||!connected} onPress={()=>void load()}/>
      </View>

      {tab==="today"?<>
        <AppText weight="bold" variant="bodyLarge">{t("owner.phase2.todayTitle")}</AppText>
        <View testID="phase77-owner-metrics" style={[styles.metricGrid,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <Metric icon="checkmark-circle-outline" label={t("owner.phase2.confirmed")}
            value={count(summary?.confirmedToday)} onPress={goSchedule}/>
          <Metric icon="hourglass-outline" label={t("owner.phase2.pending")}
            value={count(summary?.pendingCount)} onPress={goPending}/>
          <Metric icon="calendar-outline" label={t("owner.phase2.available")}
            value={count(summary?.availableToday)} onPress={goSchedule}/>
          <Metric icon="cash-outline" label={t("owner.phase2.confirmedValue")}
            value={money(summary?.confirmedBookingValueToday)}/>
          <Metric icon="trophy-outline" label={t("owner.phase2.activeCompetitions")}
            value={count(summary?.activeCompetitionCount)}
            onPress={()=>router.push("/owner/competitions")}/>
          <Metric icon="football-outline" label={t("owner.phase2.upcomingMatches")}
            value={count(summary?.upcomingMatchCount)} onPress={goSchedule}/>
        </View>

        {summary?.urgentPendingCount!==null&&summary?.urgentPendingCount!==undefined&&summary.urgentPendingCount>0?<Pressable testID="owner-phase26-urgent" accessibilityRole="button" onPress={goPending} style={[styles.nudge,{flexDirection:isRTL?"row-reverse":"row"}]}><Ionicons name="time-outline" size={20} color={colors.warning}/><AppText weight="semibold" style={{flex:1}}>{t("owner.phase26.urgent",{count:summary.urgentPendingCount})}</AppText></Pressable>:null}
        {attention.length>0?<Pressable testID="owner-phase2-action-nudge"
          accessibilityRole="button" onPress={()=>{setTab("actions");nav.focus("actions",true);}}
          style={[styles.nudge,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <Ionicons name="alert-circle-outline" size={20} color={colors.warning}/>
          <AppText weight="semibold" style={{flex:1}}>
            {t("owner.phase2.needAttention",{count:attention.length})}
          </AppText>
          <Ionicons name="chevron-forward-outline" size={18} color={colors.primary}/>
        </Pressable>:null}

        <View style={desktop?[styles.desktopColumns,{flexDirection:isRTL?"row-reverse":"row"}]:styles.stack}>
        <View style={desktop?styles.desktopColumn:styles.stack}>
        <View style={[styles.metricGrid,{flexDirection:isRTL?"row-reverse":"row"}]} testID="owner-phase26-next">
          {([{label:t("owner.phase26.nextBooking"),event:summary?.nextBooking},{label:t("owner.phase26.nextMatch"),event:summary?.nextMatch}]).map(item=><Pressable key={item.label} accessibilityRole="button" onPress={()=>item.event?goEvent(item.event.id):goSchedule()} style={styles.metric}>
            <AppText variant="caption" muted>{item.label}</AppText>
            <AppText weight="bold">{item.event?.startsAt?formatCalendarTime(item.event.startsAt,language):snapshot?.day?t("owner.phase2.noUpcoming"):t("owner.phase2.unavailable")}</AppText>
            {item.event?<AppText variant="caption" numberOfLines={2}>{item.event.title}</AppText>:null}
          </Pressable>)}
        </View>
        <View style={[styles.sectionHeading,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <AppText weight="bold" variant="bodyLarge" style={{flex:1}}>
            {t("owner.phase2.nextToday")}
          </AppText>
          <Button label={t("owner.phase2.viewCalendar")} variant="ghost" onPress={goSchedule}/>
        </View>
        {!snapshot?.day?<Card><AppText muted>{t("owner.phase2.unavailable")}</AppText></Card>
          :summary?.upcoming.length===0?<Card>
            <AppText muted>{t("owner.phase2.noUpcoming")}</AppText>
          </Card>:
          summary?.upcoming.slice(0,5).map(item=><Pressable key={item.id}
            testID={`owner-phase2-event-${item.id}`}
            accessibilityRole="button" onPress={()=>goEvent(item.id)}
            style={[styles.eventRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <View style={styles.eventTime}>
              <AppText weight="bold" forceLtr variant="caption">
                {item.startsAt?formatCalendarTime(item.startsAt,language):"—"}
              </AppText>
            </View>
            <View style={{flex:1,gap:3}}>
              <AppText weight="semibold" numberOfLines={2}>{item.title}</AppText>
              <AppText variant="caption" muted>{item.areaName}</AppText>
            </View>
            <Ionicons name={item.type==="COMPETITION"?"trophy-outline":"checkmark-circle-outline"}
              size={20} color={colors.primary}/>
          </Pressable>)}

        </View>
        <View style={desktop?styles.desktopColumn:styles.stack}>
        <AppText weight="bold" variant="bodyLarge">{t("owner.phase1.quickAccess")}</AppText>
        <View style={[styles.quickGrid,{flexDirection:isRTL?"row-reverse":"row"}]} testID="owner-phase26-operations">
          <Button style={styles.operation} variant="secondary" label={t("schedule.addManual")} disabled={!canCreate} onPress={()=>quickSlot?router.push({pathname:"/owner/manual-booking",params:quickSlot}):goSchedule()}/>
          <Button style={styles.operation} variant="secondary" label={t("schedule.blockTime")} disabled={!canCreate} onPress={()=>quickSlot?router.push({pathname:"/owner/block-time",params:quickSlot}):goSchedule()}/>
          <Button style={styles.operation} variant="secondary" label={t("owner.phase26.promotion")} disabled={!canCreate||!status.venue?.onlineBookingEnabled} onPress={()=>router.push({pathname:"/owner/promotions/create",params:quickSlot??{date:dayKey}})}/>
          <Button style={styles.operation} variant="secondary" label={t("owner.dashboardNav.settings")} onPress={()=>router.push("/owner/settings")}/>
        </View>
        {!canCreate?<AppText variant="caption" muted>{t("owner.phase26.operationsUnavailable")}</AppText>:null}
        <View style={[styles.quickGrid,{flexDirection:isRTL?"row-reverse":"row"}]}>
          {links.map(item=><Pressable key={item.key}
            testID={`owner-phase1-shortcut-${item.key}`}
            accessibilityRole="button" accessibilityLabel={t(item.label)}
            style={styles.quickLink} onPress={()=>router.push(item.href)}>
            <Ionicons name={item.icon} size={21} color={colors.primary}/>
            <AppText variant="caption" weight="semibold"
              style={{textAlign:"center"}}>{t(item.label)}</AppText>
          </Pressable>)}
        </View>
        </View>
        </View>
      </>:null}

      {tab==="actions"?<>
        <AppText weight="bold" variant="bodyLarge">{t("owner.phase2.actionCenter")}</AppText>
        <AppText variant="caption" muted>{t("owner.phase2.actionsSubtitle")}</AppText>
        {!summary?<Card><AppText muted>{t("owner.phase2.unavailable")}</AppText></Card>
          :ownerOverviewAllClear(summary)?<Card style={styles.stack}>
            <Ionicons name="checkmark-circle-outline" size={30} color={colors.success}/>
            <AppText weight="semibold">{t("owner.phase2.allCaughtUp")}</AppText>
            <AppText muted>{t("owner.phase2.allCaughtUpBody")}</AppText>
          </Card>:attention.map(item=><Pressable key={item.key}
            testID={`owner-phase2-attention-${item.key}`}
            accessibilityRole="button" onPress={()=>item.key==="pending"?goPending():router.push(item.href)}
            style={[styles.actionRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <Ionicons name={item.key==="pending"?"hourglass-outline":
              item.key==="subscription"?"card-outline":
              item.key==="paused"?"pause-circle-outline":item.key==="setup"?"construct-outline":"trophy-outline"}
              size={24} color={item.tone==="warning"?colors.warning:colors.primary}/>
            <View style={{flex:1,gap:4}}>
              <AppText weight="semibold">
                {t(`owner.phase2.action.${item.key}` as never)}
                {item.amount!==undefined?` (${count(item.amount)})`:""}
              </AppText>
              <AppText variant="caption" muted>
                {t(`owner.phase2.actionBody.${item.key}` as never)}
              </AppText>
            </View>
            <Ionicons name="chevron-forward-outline" size={18} color={colors.primary}/>
          </Pressable>)}
        {summary?.pendingQueue?.length?<Card style={{gap:spacing.xs}} testID="owner-phase26-pending-queue"><AppText weight="bold">{t("owner.phase26.pendingQueue")}</AppText>{summary.pendingQueue.slice(0,3).map(booking=><Pressable key={booking.id} accessibilityRole="button" onPress={()=>router.push({pathname:"/owner/bookings",params:{status:"PENDING",date:booking.startsAt?new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kabul",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(booking.startsAt)):dayKey}})} style={[styles.eventRow,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText weight="medium" style={{flex:1}}>{formatLocalDateTime(booking.startsAt,language)}</AppText><Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={18} color={colors.primary}/></Pressable>)}<Button label={t("owner.dashboardNav.bookings")} variant="secondary" onPress={goPending}/></Card>:null}
        {summary?.pendingCount===null?<Card>
          <AppText variant="caption" muted>{t("owner.phase2.pendingUnavailable")}</AppText>
          <Button label={t("owner.dashboardNav.bookings")} variant="secondary"
            onPress={()=>router.push("/owner/bookings")}/>
        </Card>:null}
      </>:null}

      {tab==="performance"?<>
        <AppText weight="bold" variant="bodyLarge">{t("owner.phase2.performanceTitle")}</AppText>
        <AppText variant="caption" muted>{t("owner.phase2.last7Days")}</AppText>
        {performance?<View style={[styles.metricGrid,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <Metric icon="cash-outline" label={t("owner.phase2.grossBookingValue")}
            value={money(performance.grossBookingValue)}/>
          <Metric icon="calendar-outline" label={t("owner.phase2.periodBookings")}
            value={count(performance.bookings)}/>
          <Metric icon="speedometer-outline" label={t("owner.phase2.occupancy")}
            value={percentage(performance.occupancy)}/>
          <Metric icon="close-circle-outline" label={t("owner.phase2.cancellationRate")}
            value={percentage(performance.cancellations)}/>
          <Metric icon="phone-portrait-outline" label={t("owner.phase2.onlineShare")}
            value={percentage(performance.onlineShare)}/>
        </View>:<Card><AppText muted>{t("owner.phase2.unavailable")}</AppText></Card>}
        {performance?<Card style={styles.stack}>
          <AppText weight="bold">{t("owner.phase2.previousPeriod")}</AppText>
          <AppText>{t("owner.phase2.grossBookingValue")}: {percentage(performance.revenueChangeRate)}</AppText>
          <AppText>{t("owner.phase2.periodBookings")}: {percentage(performance.bookingChangeRate)}</AppText>
          <AppText>{t("owner.phase2.occupancy")}: {percentage(performance.occupancyChangeRate)}</AppText>
        </Card>:null}
        <AppText variant="caption" muted>{t("owner.phase2.valueDisclaimer")}</AppText>
        <Button label={t("owner.phase2.fullAnalytics")} variant="secondary"
          onPress={()=>router.push("/owner/analytics")}/>
      </>:null}
    </View>:null}
  </Screen>;
}

function Metric({label,value,icon,onPress}:{label:string;value:string;
  icon:keyof typeof Ionicons.glyphMap;onPress?:()=>void;}){
  const desktop=useOwnerDesktopWorkspace();
  const contents=<>
    <Ionicons name={icon} size={19} color={colors.primary}/>
    <AppText variant="bodyLarge" weight="bold" numberOfLines={1}>{value}</AppText>
    <AppText variant="caption" muted numberOfLines={2}>{label}</AppText>
  </>;
  return onPress
    ?<Pressable accessibilityRole="button" accessibilityLabel={label}
        onPress={onPress} style={[styles.metric,desktop&&styles.desktopMetric]}>{contents}</Pressable>
    :<Card style={[styles.metric,desktop&&styles.desktopMetric]}>{contents}</Card>;
}
const styles=StyleSheet.create({
  stack:{gap:spacing.md},
  desktopColumns:{gap:spacing.lg,alignItems:"flex-start"},
  desktopColumn:{flex:1,minWidth:0,gap:spacing.md},
  desktopMetric:{width:"31.5%",minHeight:110},
  hero:{backgroundColor:colors.primary,borderRadius:radius.lg,padding:spacing.md,gap:spacing.sm},
  heroRow:{gap:spacing.md,alignItems:"center"},
  heroIcon:{width:50,height:50,borderRadius:radius.md,
    backgroundColor:"#FFFFFF29",alignItems:"center",justifyContent:"center"},
  subscriptionPill:{paddingHorizontal:spacing.md,paddingVertical:spacing.xs,
    backgroundColor:"#FFFFFF29",borderRadius:radius.pill},
  tabs:{flexGrow:1,gap:spacing.sm,paddingBottom:spacing.sm,alignItems:"center"},
  tab:{minHeight:44,minWidth:110,paddingHorizontal:spacing.md,borderRadius:radius.pill,
    backgroundColor:colors.surface,borderColor:colors.border,borderWidth:1,
    justifyContent:"center",alignItems:"center"},
  tabSelected:{backgroundColor:colors.primarySoft,borderColor:colors.primary},
  tabTextSelected:{color:colors.primary},
  metricGrid:{flexWrap:"wrap",gap:spacing.sm},
  metric:{width:"48%",minHeight:94,padding:spacing.sm,gap:spacing.xs,
    backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,
    borderRadius:radius.lg,alignItems:"flex-start",justifyContent:"center"},
  sectionHeading:{alignItems:"center",gap:spacing.sm},
  eventRow:{minHeight:66,alignItems:"center",gap:spacing.md,
    padding:spacing.md,backgroundColor:colors.surface,borderRadius:radius.lg,
    borderWidth:1,borderColor:colors.border},
  eventTime:{minWidth:85,alignItems:"center",justifyContent:"center"},
  alert:{gap:spacing.sm},
  nudge:{alignItems:"center",gap:spacing.sm,borderRadius:radius.md,
    padding:spacing.md,backgroundColor:colors.primarySoft},
  actionRow:{minHeight:75,alignItems:"center",gap:spacing.md,
    backgroundColor:colors.surface,padding:spacing.md,borderRadius:radius.lg,
    borderWidth:1,borderColor:colors.border},
  operation:{flexGrow:1,flexBasis:"46%",minWidth:0},
  quickGrid:{flexWrap:"wrap",gap:spacing.sm},
  quickLink:{width:"48%",minHeight:86,padding:spacing.sm,alignItems:"center",
    justifyContent:"center",gap:spacing.xs,borderRadius:radius.md,
    borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface},
});

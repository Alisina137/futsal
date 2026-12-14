import {dashboardLiveRead,dashboardSameData} from "../../lib/api-cache";
import {useConfirmationToast} from "../../providers/ConfirmationToastProvider";
import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import type {BookingDto,TeamListItemDto} from "@leaguekick/contracts";
import {router,useFocusEffect} from "expo-router";
import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {Pressable,ScrollView,StyleSheet,View} from "react-native";
import {ApiRequestError,bookingApi,playerActivityApi,teamOperationsApi,
  type PlayerActivities,type PlayerTeamEvent,type TeamAvailability} from "../../lib/api";
import {careerCalendarDate,careerCalendarDayLabel,careerDateTime,careerMonthShift,careerPeriod} from "../../lib/player-career-view";
import {overlapsCalendarPeriod} from "../../lib/team-manager-schedule";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {Card} from "../ui/Card";
import {OptionSelect} from "../ui/OptionSelect";
import {DataLoadingState} from "../ui/DataLoadingState";

export type PlayerActivityTab="competitions"|"matches"|"schedule"|"bookings";
type ViewMode="DAY"|"WEEK"|"MONTH";
type ScheduleItem={key:string;kind:"MATCH"|"TRAINING"|"MEETING"|"FRIENDLY"|"OTHER"|"BOOKING";
  title:string;subtitle:string;startsAt:string;endsAt:string|null;teamId:string|null;
  matchId:string|null;competitionId:string|null;activityId:string|null;bookingId:string|null};
function kabulDay(value:string){
  const p=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kabul",day:"2-digit",month:"2-digit",year:"numeric"}).formatToParts(new Date(value));
  const get=(name:string)=>p.find(x=>x.type===name)?.value??"00";
  return get("year")+"-"+get("month")+"-"+get("day");
}
function shiftDay(day:string,days:number){
  const current=new Date(day+"T12:00:00Z");current.setUTCDate(current.getUTCDate()+days);
  return current.toISOString().slice(0,10);
}
export function inCalendarPeriod(day:string,cursor:string,view:ViewMode,
  weekStartsOnSaturday=false){
  if(view==="DAY")return day===cursor;
  if(view==="MONTH")return weekStartsOnSaturday
    ? careerPeriod(day+"T12:00:00Z","fa-AF").key===
      careerPeriod(cursor+"T12:00:00Z","fa-AF").key
    : day.slice(0,7)===cursor.slice(0,7);
  const week=new Date(cursor+"T12:00:00Z").getUTCDay();
  // English starts Monday, while Dari and Pashto start Saturday.
  const offset=weekStartsOnSaturday?(week+1)%7:(week+6)%7;
  const firstDay=shiftDay(cursor,-offset);
  return day>=firstDay&&day<=shiftDay(firstDay,6);
}
export function moveCalendarCursor(cursor:string,view:ViewMode,direction:number,
  useSolarCalendar=false){
  if(view!=="MONTH")return shiftDay(cursor,(view==="DAY"?1:7)*direction);
  if(useSolarCalendar)return careerMonthShift(cursor,direction);
  // Moving from the 29th–31st must not accidentally skip short months.
  const target=new Date(cursor.slice(0,7)+"-01T12:00:00Z");
  target.setUTCMonth(target.getUTCMonth()+direction);
  const lastDay=new Date(Date.UTC(target.getUTCFullYear(),target.getUTCMonth()+1,0))
    .getUTCDate();
  target.setUTCDate(Math.min(Number(cursor.slice(8,10)),lastDay));
  return target.toISOString().slice(0,10);
}
export function actualScheduleConflicts(events:ScheduleItem[]){
  const sorted=events.filter(x=>x.endsAt&&Date.parse(x.endsAt)>Date.parse(x.startsAt))
    .sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt));
  const conflictIds=new Set<string>();
  for(let i=0;i<sorted.length;i++){
    for(let j=i+1;j<sorted.length;j++){
      if(Date.parse(sorted[j]!.startsAt)>=Date.parse(sorted[i]!.endsAt!))break;
      // A player can belong to both sides of the same fixture; it is still
      // one physical match and must never appear to conflict with itself.
      const sameMatch=Boolean(sorted[i]!.matchId&&
        sorted[i]!.matchId===sorted[j]!.matchId);
      const sameFriendly=sorted[i]!.kind==="FRIENDLY"&&sorted[j]!.kind==="FRIENDLY"&&
        sorted[i]!.key.split(":")[1]===sorted[j]!.key.split(":")[1];
      if(sameMatch||sameFriendly)continue;
      conflictIds.add(sorted[i]!.key);conflictIds.add(sorted[j]!.key);
    }
  }
  return conflictIds;
}
function Options({values,selected,onChange,label}:{values:{id:string;label:string}[];selected:string;onChange:(id:string)=>void;label?:string}){
  const {isRTL}=useLocale();
  if(label)return <OptionSelect label={label} value={selected} onChange={onChange} options={values.map(x=>({value:x.id,label:x.label}))}/>;
  return <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false}
    style={styles.filterStrip}
    contentContainerStyle={{flexDirection:isRTL?"row-reverse":"row",
      gap:spacing.sm,paddingVertical:spacing.xs}}>
    {values.map(item=><Pressable key={item.id} onPress={()=>onChange(item.id)}
      accessibilityRole="tab" accessibilityLabel={item.label}
      accessibilityState={{selected:item.id===selected}}
      style={[styles.filter,selected===item.id&&styles.filterActive]}>
      <AppText variant="caption" weight="semibold"
        style={selected===item.id?{color:colors.primary}:undefined}>{item.label}</AppText>
    </Pressable>)}
  </ScrollView>;
}
const isFinished=(status:string)=>status==="COMPLETED"||status==="CORRECTED";
export function PlayerActivityTabs({tab,token,teams,visible=true,parentRefreshing=false,refreshVersion=0,onMutation}:{tab:PlayerActivityTab;token:string;teams:TeamListItemDto[];visible?:boolean;parentRefreshing?:boolean;refreshVersion?:number;onMutation?:()=>void}){
  const {t,language,isRTL}=useLocale();
  const tr=(key:string)=>t(`pd2.${key}` as never);
  const date=(value:string|null)=>value?careerDateTime(value,language):tr("notScheduled");
  const [storedData,setData]=useState<PlayerActivities|null>(null);
  const [storedBookings,setBookings]=useState<BookingDto[]>([]);
  const [activityActor,setActivityActor]=useState<string|null>(null);
  const [bookingActor,setBookingActor]=useState<string|null>(null);
  const data=activityActor===token?storedData:null;
  const bookings=bookingActor===token?storedBookings:[];
  const [loading,setLoading]=useState(true),[bookingLoading,setBookingLoading]=useState(true);
  const [busy,setBusy]=useState<string|null>(null);
  const [activityError,setActivityError]=useState<string|null>(null);
  const [bookingError,setBookingError]=useState<string|null>(null);
  const setSuccess=useConfirmationToast();
  const [reload,setReload]=useState(0);
  const [teamFilter,setTeamFilter]=useState("ALL");
  const [competitionFilter,setCompetitionFilter]=useState("ALL");
  const [rosterFilter,setRosterFilter]=useState("ALL");
  const [matchFilter,setMatchFilter]=useState("UPCOMING");
  const [scheduleFilter,setScheduleFilter]=useState("ALL");
  const [bookingFilter,setBookingFilter]=useState("UPCOMING");
  const [view,setView]=useState<ViewMode>("WEEK");
  const [cursor,setCursor]=useState(()=>kabulDay(new Date().toISOString()));
  const [confirmCancel,setConfirmCancel]=useState<string|null>(null);
  const actionRef=useRef(false);
  const activeTokenRef=useRef(token);
  activeTokenRef.current=token;
  // Changing accounts must clear the previous player's filters and pending actions.
  useEffect(()=>{
    setBusy(null);actionRef.current=false;setSuccess(null);setActivityError(null);setBookingError(null);
    setConfirmCancel(null);setTeamFilter("ALL");setCompetitionFilter("ALL");
    setRosterFilter("ALL");setMatchFilter("UPCOMING");setScheduleFilter("ALL");
    setBookingFilter("UPCOMING");setView("WEEK");
    setCursor(kabulDay(new Date().toISOString()));
  },[token]);

  useFocusEffect(useCallback(()=>{
    let active=true;
    setLoading(true);setBookingLoading(true);
    setActivityError(null);setBookingError(null);
    // Independent requests: venue booking failures must not erase official
    // fixtures or team activities; activity failures must not hide bookings.
    void dashboardLiveRead(token,"player-activity",()=>playerActivityApi.list(token)).then(items=>{
      if(active){setData(items);setActivityActor(token);}
    }).catch(e=>{
      if(active){setData(null);setActivityActor(null);
        setActivityError(e instanceof ApiRequestError?e.message:t("pd2.loadError"));}
    }).finally(()=>{if(active)setLoading(false);});
    void dashboardLiveRead(token,"player-bookings",()=>bookingApi.mine(token),false).then(result=>{
      if(active){setBookings(previous=>dashboardSameData(previous,result.bookings));setBookingActor(token);}
    }).catch(e=>{
      if(active){setBookings([]);setBookingActor(null);
        setBookingError(e instanceof ApiRequestError?e.message:t("pd2.loadError"));}
    }).finally(()=>{if(active)setBookingLoading(false);});
    return()=>{active=false;};
  },[token,reload,refreshVersion,t]));
  useEffect(()=>{if(!visible)setConfirmCancel(null);},[visible]);

  const filtered=(id:string)=>teamFilter==="ALL"||teamFilter===id;
  const registrations=(data?.competitions??[]).filter(c=>filtered(c.teamId)&&
    (competitionFilter==="ALL"||
      (competitionFilter==="UPCOMING"&&["REGISTRATION_OPEN","REGISTRATION_CLOSED","SCHEDULED"].includes(c.status))||
      (competitionFilter==="IN_PROGRESS"&&c.status==="IN_PROGRESS")||
      (competitionFilter==="COMPLETED"&&c.status==="COMPLETED")||
      (competitionFilter==="HISTORY"&&["COMPLETED","ARCHIVED"].includes(c.status)))&&
    (rosterFilter==="ALL"||(rosterFilter==="ON_ROSTER"&&c.inRoster)||
      (rosterFilter==="NOT_SELECTED"&&c.registrationStatus==="ACCEPTED"&&!c.inRoster)));
  const allMatches=useMemo(()=>(data?.matches??[]).filter(m=>filtered(m.teamId))
    .sort((a,b)=>(Date.parse(a.startsAt??"")||0)-(Date.parse(b.startsAt??"")||0)),
    [data,teamFilter]);
  const friendlies=(data?.friendlies??[]).filter(x=>filtered(x.teamId));
  const now=Date.now();
  const shownMatches=allMatches.filter(m=>
    matchFilter==="ALL"||
    (matchFilter==="UPCOMING"&&m.status==="SCHEDULED"&&m.startsAt&&
      Date.parse(m.startsAt)>=now)||
    (matchFilter==="LIVE"&&m.status==="IN_PROGRESS")||
    (matchFilter==="COMPLETED"&&isFinished(m.status))||
    (matchFilter==="POSTPONED"&&m.status==="POSTPONED"))
    .sort((a,b)=>matchFilter==="UPCOMING"
      ?(Date.parse(a.startsAt??"")||Number.MAX_SAFE_INTEGER)-
        (Date.parse(b.startsAt??"")||Number.MAX_SAFE_INTEGER)
      :(Date.parse(b.startsAt??"")||0)-(Date.parse(a.startsAt??"")||0));
  const shownBookings=bookings.filter(b=>bookingFilter==="ALL"||
    (bookingFilter==="UPCOMING"&&b.status!=="CANCELLED"&&Date.parse(b.endsAt)>now)||
    (bookingFilter==="COMPLETED"&&b.status!=="CANCELLED"&&Date.parse(b.endsAt)<=now)||
    (bookingFilter==="CANCELLED"&&b.status==="CANCELLED"))
    .sort((a,b)=>bookingFilter==="UPCOMING"
      ?Date.parse(a.startsAt)-Date.parse(b.startsAt)
      :Date.parse(b.startsAt)-Date.parse(a.startsAt));
  const events:ScheduleItem[]=useMemo(()=>[
    ...(data?.matches??[]).filter(m=>m.startsAt&&m.status!=="CANCELLED"&&filtered(m.teamId))
      .map(m=>({key:"match:"+m.id+":"+m.teamId,kind:"MATCH" as const,
        title:m.teamName+" · "+m.opponentName,subtitle:m.competitionName,
        startsAt:m.startsAt!,endsAt:m.endsAt,teamId:m.teamId,
        matchId:m.id,competitionId:m.competitionId,activityId:null,bookingId:null})),
    ...(data?.activities??[]).filter(a=>filtered(a.teamId)).map(a=>({
      key:"activity:"+a.id,kind:a.kind as ScheduleItem["kind"],title:a.title,
      subtitle:a.teamName,startsAt:a.startsAt,endsAt:a.endsAt,teamId:a.teamId,
      matchId:null,competitionId:null,activityId:a.id,bookingId:null,
    })),
    ...(data?.friendlies??[]).filter(f=>filtered(f.teamId)).map(f=>({
      key:"friendly:"+f.id+":"+f.teamId,kind:"FRIENDLY" as const,
      title:f.teamName+" · "+f.opponentName,
      subtitle:f.venueName??tr("venueNotBooked"),startsAt:f.proposedAt,endsAt:null,
      teamId:f.teamId,matchId:null,competitionId:null,activityId:null,bookingId:null,
    })),
    ...bookings.filter(b=>b.status!=="CANCELLED").map(b=>({
      key:"booking:"+b.id,kind:"BOOKING" as const,title:b.venueName,
      subtitle:b.areaName,startsAt:b.startsAt,endsAt:b.endsAt,
      teamId:null,matchId:null,competitionId:null,activityId:null,bookingId:b.id,
    })),
  ],[data,bookings,teamFilter,language]);
  const conflicts=useMemo(()=>actualScheduleConflicts(events),[events]);
  const activityById=new Map((data?.activities??[]).map(x=>[x.id,x]));
  const needsResponse=(event:ScheduleItem)=>Boolean(event.activityId&&
    Date.parse(event.startsAt)>now&&!activityById.get(event.activityId)?.myAvailability);
  const pendingResponseCount=events.filter(needsResponse).length;
  const upcomingConflictCount=events.filter(a=>conflicts.has(a.key)&&
    Date.parse(a.startsAt)>=now).length;
  const visibleEvents=events
    .filter(a=>overlapsCalendarPeriod(a.startsAt,a.endsAt,cursor+"T12:00:00Z",view,language))
    .filter(a=>scheduleFilter==="ALL"||
      (scheduleFilter==="RESPONSE"&&needsResponse(a))||
      (scheduleFilter==="CONFLICTS"&&conflicts.has(a.key)))
    .sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt));
  const moved=(direction:number)=>
    setCursor(previous=>moveCalendarCursor(previous,view,direction,isRTL));
  async function action(key:string,fn:()=>Promise<unknown>,after?:()=>void){
    if(!visible||parentRefreshing||busy||actionRef.current||(tab==="bookings"?bookingLoading||bookingActor!==token:loading||activityActor!==token))return;
    actionRef.current=true;
    const requestToken=token;
    const stillCurrent=()=>activeTokenRef.current===requestToken;
    setBusy(key);setActivityError(null);setBookingError(null);setSuccess(null);
    try{
      await fn();
      if(!stillCurrent())return;
      after?.();setSuccess(t("pd2.updated"));if(onMutation)onMutation();else setReload(v=>v+1);
    }catch(e){
      if(stillCurrent())(tab==="bookings"?setBookingError:setActivityError)(
        e instanceof ApiRequestError?e.message:t("pd2.actionFailed"));
    }finally{if(stillCurrent()){actionRef.current=false;setBusy(null);}}
  }
  const rsvp=(activity:PlayerTeamEvent,availability:TeamAvailability)=>
    action(activity.id,()=>teamOperationsApi.rsvp(token,activity.teamId,activity.id,availability,activity.updatedAt));
  const teamOptions=[{id:"ALL",label:tr("allTeams")},...teams.map(x=>({id:x.id,label:x.name}))];
  const pageError=tab==="bookings"?bookingError:activityError;
  const pageLoading=tab==="bookings"
    ?bookingActor!==token&&!bookingError
    :activityActor!==token&&!activityError;
  return <View style={{gap:spacing.md}}>
    {pageError?<Card><AppText style={{color:colors.danger}}>{pageError}</AppText>
      <Button label={t("common.retry")} variant="secondary" onPress={()=>setReload(x=>x+1)}/></Card>:null}
    {tab==="schedule"&&bookingError&&!loading?<Card>
      <AppText variant="caption" muted>{t("pd1.bookingPartialWarning")}</AppText>
      <Button label={t("common.retry")} variant="secondary" onPress={()=>setReload(x=>x+1)}/>
    </Card>:null}
    {pageLoading?<DataLoadingState variant="list" minHeight={340}/>:
      (tab==="bookings"?bookingActor===token:!!data)?<>
      {tab!=="bookings"?<Options label={t("pd3.teamFilter")} values={teamOptions} selected={teamFilter} onChange={setTeamFilter}/>:null}

      {tab==="competitions"?<>
        <Options label={t("pd1.tab.competitions")} selected={competitionFilter} onChange={setCompetitionFilter}
          values={["ALL","UPCOMING","IN_PROGRESS","COMPLETED","HISTORY"].map(id=>({id,label:tr("competition."+id)}))}/>
        <Options label={tr("rosterFilter.ALL")} selected={rosterFilter} onChange={setRosterFilter}
          values={["ALL","ON_ROSTER","NOT_SELECTED"].map(id=>({
            id,label:tr("rosterFilter."+id),
          }))}/>
        <Card><AppText variant="bodyLarge" weight="bold">{tr("myCompetitions")}</AppText>
          {!registrations.length?<AppText muted>{tr("noCompetitions")}</AppText>:null}
          {registrations.map(c=><View style={styles.item} key={c.id+":"+c.teamId}>
            <AppText weight="semibold">{c.name}</AppText>
            <AppText variant="caption" muted>{c.teamName} · {c.venueName}</AppText>
            <AppText variant="caption" muted>{tr("starts")}: {date(c.startsAt)}</AppText>
            <View style={styles.rows}>
              <AppText variant="caption" style={styles.chip}>{tr("competitionStatus."+c.status)}</AppText>
              <AppText variant="caption" style={styles.chip}>{tr("registrationStatus."+c.registrationStatus)}</AppText>
            </View>
            <AppText variant="caption" muted>{c.registrationStatus==="ACCEPTED"?
              c.inRoster?tr("rosterConfirmed"):tr("rosterNotSelected"):tr("rosterAwaitingRegistration")}</AppText>
            <Button variant="secondary" label={tr("competitionDetails")} onPress={()=>router.push({
              pathname:"/competitions/[competitionId]",params:{competitionId:c.id},
            })}/>
          </View>)}
        </Card>
      </>:null}

      {tab==="matches"?<>
        <Options label={t("pd1.tab.matches")} selected={matchFilter} onChange={setMatchFilter}
          values={["UPCOMING","LIVE","COMPLETED","POSTPONED","FRIENDLIES","ALL"].map(id=>({
            id,label:tr("match."+id),
          }))}/>
        {matchFilter==="FRIENDLIES"?<Card>
          <AppText variant="bodyLarge" weight="bold">{tr("friendlyAgreements")}</AppText>
          <AppText variant="caption" muted>{tr("friendlyDisclaimer")}</AppText>
          {!friendlies.length?<AppText muted>{tr("noMatches")}</AppText>:null}
          {friendlies.map(f=><View style={styles.item} key={f.id+":"+f.teamId}>
            <AppText weight="semibold">{f.teamName} · {f.opponentName}</AppText>
            <AppText variant="caption" muted>{date(f.proposedAt)}</AppText>
            <AppText variant="caption" muted>{f.venueName??tr("venueNotBooked")}</AppText>
          </View>)}
        </Card>:<Card>
          <AppText variant="bodyLarge" weight="bold">{tr("officialMatches")}</AppText>
          {!shownMatches.length?<AppText muted>{tr("noMatches")}</AppText>:null}
          {shownMatches.map(m=><View style={styles.item} key={m.id+":"+m.teamId}>
            <AppText weight="semibold">{m.homeTeamName}  VS  {m.awayTeamName}</AppText>
            <AppText variant="caption" muted>{m.competitionName} · {m.teamName}</AppText>
            <AppText variant="caption" muted>{date(m.startsAt)} · {tr("matchStatus."+m.status)}</AppText>
            {m.venueName?<AppText variant="caption" muted>{m.venueName}</AppText>:null}
            {m.homeScore!==null&&m.awayScore!==null?
              <AppText weight="bold" style={{color:colors.primary}}>{m.homeScore} : {m.awayScore}</AppText>:null}
            <AppText variant="caption" muted>{tr("lineupStatus")}: {tr("lineup."+m.lineupStatus)}</AppText>
            {m.myStatistics?<AppText variant="caption" muted>
              {tr("goals")}: {m.myStatistics.goals} · {tr("assists")}: {m.myStatistics.assists}
              {" · "}{tr("yellowCards")}: {m.myStatistics.yellowCards}
              {" · "}{tr("redCards")}: {m.myStatistics.redCards}
            </AppText>:null}
            <Button variant="secondary" label={tr("matchDetails")} onPress={()=>router.push({
              pathname:"/competitions/[competitionId]/matches/[matchId]",
              params:{competitionId:m.competitionId,matchId:m.id},
            })}/>
          </View>)}
        </Card>}
      </>:null}

      {tab==="schedule"?<Card>
        <AppText variant="bodyLarge" weight="bold">{tr("myCalendar")}</AppText>
        <Options selected={view} onChange={x=>setView(x as ViewMode)}
          values={["DAY","WEEK","MONTH"].map(id=>({id,label:tr("calendar."+id)}))}/>
        <View testID="player-schedule-summary" style={styles.scheduleSummary}>
          <View style={styles.summaryPill}>
            <Ionicons name="mail-unread-outline" size={17} color={colors.primary}/>
            <AppText variant="caption" weight="semibold">
              {tr("pendingResponses")}: {pendingResponseCount}</AppText>
          </View>
          <View style={styles.summaryPill}>
            <Ionicons name="alert-circle-outline" size={17} color={colors.danger}/>
            <AppText variant="caption" weight="semibold">
              {tr("upcomingConflicts")}: {upcomingConflictCount}</AppText>
          </View>
        </View>
        <Options label={tr("scheduleFilter.ALL")} selected={scheduleFilter} onChange={setScheduleFilter}
          values={["ALL","RESPONSE","CONFLICTS"].map(id=>({
            id,label:tr("scheduleFilter."+id),
          }))}/>
        <View style={[styles.rowHeader,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <Button label="‹" variant="secondary" onPress={()=>moved(-1)}/>
          <AppText weight="semibold">{careerCalendarDate(cursor,language)}</AppText>
          <Button label="›" variant="secondary" onPress={()=>moved(1)}/>
        </View>
        {view==="WEEK"?<View style={[styles.weekStrip,{flexDirection:isRTL?"row-reverse":"row"}]}>
          {Array.from({length:7},(_,i)=>{
            const dayOfWeek=new Date(cursor+"T12:00:00Z").getUTCDay();
            const day=shiftDay(cursor,i-(isRTL?(dayOfWeek+1)%7:(dayOfWeek+6)%7));
            const {number,weekday}=careerCalendarDayLabel(day,language);
            const hasEvent=events.some(event=>overlapsCalendarPeriod(event.startsAt,event.endsAt,day+"T12:00:00Z","DAY",language));
            return <Pressable key={day} accessibilityRole="button" accessibilityLabel={careerCalendarDate(day,language)}
              accessibilityState={{selected:day===cursor}} onPress={()=>{setCursor(day);setView("DAY");}}
              style={[styles.weekDay,day===cursor&&{backgroundColor:colors.primarySoft}]}>
              <AppText variant="caption" numberOfLines={1}>{weekday}</AppText>
              <AppText weight="bold" style={{color:colors.primary}}>{number}</AppText>
              <View style={[styles.eventDot,{backgroundColor:hasEvent?colors.primary:"transparent"}]}/>
            </Pressable>;
          })}
        </View>:null}
        <Button label={tr("today")} variant="ghost"
          onPress={()=>setCursor(kabulDay(new Date().toISOString()))}/>
        <AppText variant="caption" muted>{tr("conflictsHint")}</AppText>
        {!visibleEvents.length?<AppText muted>{tr("noEvents")}</AppText>:null}
        {visibleEvents.map((a,index)=>{
          const activity=a.activityId?activityById.get(a.activityId):null;
          return <View style={styles.item} key={a.key}>
            {index===0||kabulDay(visibleEvents[index-1]!.startsAt)!==kabulDay(a.startsAt)?<AppText variant="caption" weight="bold" style={{color:colors.primary}}>{careerCalendarDate(kabulDay(a.startsAt),language)}</AppText>:null}
            <View style={[styles.rows,{flexDirection:isRTL?"row-reverse":"row"}]}>
              <Ionicons name={a.kind==="MATCH"?"football-outline":a.kind==="BOOKING"?"location-outline":
                a.kind==="TRAINING"?"fitness-outline":"calendar-outline"} size={18} color={colors.primary}/>
              <AppText weight="semibold" style={{flex:1}}>{a.title}</AppText>
            </View>
            <AppText variant="caption" muted>{tr("event."+a.kind)} · {a.subtitle}</AppText>
            <AppText variant="caption" muted>{date(a.startsAt)}
              {a.endsAt?" – "+date(a.endsAt):""}</AppText>
            {conflicts.has(a.key)?<AppText variant="caption" style={{color:colors.danger}}>
              {tr("scheduleConflict")}</AppText>:null}
            {activity?<View style={{gap:spacing.sm}}>
              {activity.location?<AppText variant="caption">{activity.location}</AppText>:null}
              <AppText variant="caption" muted>{tr("myAvailability")}: {activity.myAvailability?
                t(`tm2.rsvp.${activity.myAvailability}` as never):tr("noResponse")}</AppText>
              <View style={styles.rows}>
                {(["AVAILABLE","UNAVAILABLE","UNSURE"] as const).map(val=>
                  <Button key={val} label={t(`tm2.rsvp.${val}` as never)}
                    variant={activity.myAvailability===val?"primary":"secondary"}
                    disabled={parentRefreshing||loading||!!busy||Date.parse(activity.startsAt)<=Date.now()}
                    loading={busy===activity.id}
                    onPress={()=>void rsvp(activity,val)}/>)}
              </View>
            </View>:null}
            {a.matchId&&a.competitionId?<Button label={tr("matchDetails")} variant="secondary"
              onPress={()=>router.push({pathname:"/competitions/[competitionId]/matches/[matchId]",
                params:{competitionId:a.competitionId!,matchId:a.matchId!}})}/>:null}
            {a.bookingId?<Button label={tr("openBookings")} variant="secondary"
              onPress={()=>router.push("/bookings")}/>:null}
          </View>;
        })}
      </Card>:null}

      {tab==="bookings"?<>
        <Options label={t("pd1.tab.bookings")} selected={bookingFilter} onChange={setBookingFilter}
          values={["UPCOMING","COMPLETED","CANCELLED","ALL"].map(id=>({id,label:tr("booking."+id)}))}/>
        <Card>
          <AppText variant="bodyLarge" weight="bold">{tr("myBookings")}</AppText>
          <AppText variant="caption" muted>{tr("personalBookingHint")}</AppText>
          {!shownBookings.length?<AppText muted>{tr("noBookings")}</AppText>:null}
          {shownBookings.map(b=><View style={styles.item} key={b.id}>
              <AppText weight="semibold">{b.venueName}</AppText>
              <AppText variant="caption" muted>{b.areaName} · {date(b.startsAt)}</AppText>
              <AppText variant="caption" muted>{tr("until")}: {date(b.endsAt)}</AppText>
              <AppText weight="semibold">{b.priceAfn} AFN · {t(`booking.status.${b.status}` as never)}</AppText>
              <View style={styles.rows}>
                <Button label={tr("viewVenue")} variant="secondary" onPress={()=>router.push({
                  pathname:"/venues/[venueId]",params:{venueId:b.venueId},
                })}/>
                {b.status!=="CANCELLED"&&Date.parse(b.startsAt)>now?
                  <Button label={tr("cancelBooking")} variant="ghost" disabled={parentRefreshing||bookingLoading||!!busy}
                    onPress={()=>setConfirmCancel(b.id)}/>:null}
              </View>
              {confirmCancel===b.id?<View style={{gap:spacing.sm}}>
                <AppText variant="caption" style={{color:colors.danger}}>{tr("confirmCancellation")}</AppText>
                <View style={styles.rows}>
                  <Button label={tr("confirm")} variant="danger" loading={busy===b.id}
                    disabled={parentRefreshing||bookingLoading||!!busy} onPress={()=>void action(b.id,
                      ()=>bookingApi.cancel(token,b.id),()=>setConfirmCancel(null))}/>
                  <Button label={t("common.cancel")} variant="secondary"
                    onPress={()=>setConfirmCancel(null)}/>
                </View>
              </View>:null}
            </View>)}
          <Button label={tr("findVenue")} onPress={()=>router.push("/venues")}/>
          <Button label={tr("openBookings")} variant="secondary" onPress={()=>router.push("/bookings")}/>
        </Card>
      </>:null}
    </>:null}
  </View>;
}
const styles=StyleSheet.create({
  weekStrip:{gap:2,alignItems:"stretch"},
  weekDay:{flex:1,minWidth:0,minHeight:50,alignItems:"center",justifyContent:"center",borderRadius:radius.sm,paddingVertical:spacing.xs},
  eventDot:{width:5,height:5,borderRadius:3},
  filterStrip:{flexGrow:0,flexShrink:0},
  scheduleSummary:{flexDirection:"row",flexWrap:"wrap",gap:spacing.sm},
  summaryPill:{flexDirection:"row",alignItems:"center",gap:spacing.xs,
    backgroundColor:colors.surfaceMuted,borderRadius:radius.sm,
    paddingHorizontal:spacing.sm,paddingVertical:spacing.sm},
  filter:{minHeight:44,justifyContent:"center",borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface,
    paddingHorizontal:spacing.md,paddingVertical:spacing.sm,borderRadius:radius.pill},
  filterActive:{borderColor:colors.primary,backgroundColor:colors.primarySoft},
  item:{borderTopWidth:1,borderColor:colors.border,marginTop:spacing.sm,paddingTop:spacing.sm,gap:spacing.xs},
  rows:{flexDirection:"row",gap:spacing.sm,alignItems:"center",flexWrap:"wrap"},
  rowHeader:{alignItems:"center",justifyContent:"space-between",gap:spacing.sm},
  chip:{color:colors.primary,backgroundColor:colors.primarySoft,borderRadius:radius.sm,padding:spacing.xs},
});

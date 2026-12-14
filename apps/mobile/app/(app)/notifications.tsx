import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing,layout} from "@leaguekick/design-tokens";
import type {NotificationDto,NotificationListFilter} from "@leaguekick/contracts";
import {router,useFocusEffect,useLocalSearchParams} from "expo-router";
import {smartBack} from "../../src/lib/smart-back";
import {overviewInboxInitialFilter} from "../../src/lib/team-manager-overview-destinations";
import {useCallback,useMemo,useRef,useState} from "react";
import {Alert,AppState,Modal,Pressable,ScrollView,SectionList,StyleSheet,View,useWindowDimensions} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {notificationApi} from "../../src/lib/api";
import {usePublicCacheRevalidation} from "../../src/hooks/usePublicCacheRevalidation";
import {dashboardSameData} from "../../src/lib/api-cache";
import {formatLocalDateTimeParts,formatPostTimeAgo} from "../../src/lib/date-time";
import {publishNotificationUnread} from "../../src/lib/notification-events";
import {AppText} from "../../src/components/ui/AppText";
import {Button} from "../../src/components/ui/Button";
import {Card} from "../../src/components/ui/Card";
import {AppHeader} from "../../src/components/ui/AppHeader";
import {PublicTopNavigation} from "../../src/components/ui/PublicTopNavigation";
import {pagePadding} from "../../src/lib/responsive-layout";
import {useAuth} from "../../src/providers/AuthProvider";
import {useLocale} from "../../src/providers/LocaleProvider";

const PAGE_SIZE=30;
const FILTERS:NotificationListFilter[]=["ALL","UNREAD","BOOKINGS","VENUES","TEAMS","COMPETITIONS"];
type IconName=keyof typeof Ionicons.glyphMap;
const ICONS:Record<NotificationDto["type"],IconName>={
  BOOKING_CONFIRMED:"checkmark-circle-outline",BOOKING_CANCELLED:"close-circle-outline",
  BOOKING_REQUEST:"calendar-outline",TEAM_JOIN_REQUEST:"person-add-outline",TEAM_JOIN_DECISION:"people-outline",
  SLOT_PROMOTION:"pricetag-outline",SLOT_AVAILABLE:"notifications-circle-outline",VENUE_POST:"megaphone-outline",
  TEAM_INVITATION:"people-outline",COMPETITION_UPDATE:"trophy-outline",
  TEAM_ACTIVITY:"calendar-outline",TEAM_CHALLENGE:"football-outline",TEAM_ANNOUNCEMENT:"megaphone-outline",
  ADMIN_ANNOUNCEMENT:"shield-checkmark-outline",
};
function groupDay(value:string){
  const date=new Date(value);
  if(!Number.isFinite(date.getTime()))return "";
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kabul",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
  const part=(type:string)=>parts.find(p=>p.type===type)?.value??"";
  return part("year")+"-"+part("month")+"-"+part("day");
}
function dayKey(value:Date){
  return groupDay(value.toISOString());
}
function target(item:NotificationDto):()=>void{
  const id=(key:string)=>typeof item.data[key]==="string"?item.data[key] as string:null;
  switch(item.type){
    case "BOOKING_CONFIRMED":case "BOOKING_CANCELLED":return ()=>router.push("/bookings");
    case "BOOKING_REQUEST":return ()=>router.push("/owner/schedule");
    case "TEAM_JOIN_REQUEST":return ()=>{const teamId=id("teamId");if(teamId)router.push({pathname:"/teams/[teamId]/manage",params:{teamId}});else router.push("/teams");};
    case "TEAM_JOIN_DECISION":return ()=>{const teamId=id("teamId");if(teamId)router.push({pathname:"/teams/[teamId]",params:{teamId}});else router.push("/teams");};
    case "TEAM_INVITATION":return ()=>router.push("/teams/invitations");
    case "ADMIN_ANNOUNCEMENT":return ()=>router.push("/support");
    case "TEAM_CHALLENGE":return ()=>router.push("/dashboard");
    case "TEAM_ANNOUNCEMENT":return ()=>{const teamId=id("teamId"),announcementId=id("announcementId");if(teamId)router.push({pathname:"/teams/[teamId]/announcements",params:{teamId,...(announcementId?{announcementId}:{})}});else router.push("/teams");};
    case "TEAM_ACTIVITY":return ()=>{const teamId=id("teamId");if(teamId)router.push({pathname:"/teams/[teamId]/activities",params:{teamId}});else router.push("/teams");};
    case "COMPETITION_UPDATE":return ()=>{
      const competitionId=id("competitionId");
      if(competitionId)router.push({pathname:"/competitions/[competitionId]",params:{competitionId}});
      else router.push("/competitions");
    };
    case "VENUE_POST":return ()=>{
      const postId=id("postId");
      if(postId)router.push({pathname:"/posts/[postId]",params:{postId}});
      else router.push("/venues");
    };
    case "SLOT_AVAILABLE":return ()=>{
      const venueId=id("venueId"),startsAt=id("startsAt");
      if(venueId)router.push({pathname:"/venues/[venueId]",params:{
        venueId,...(startsAt?{startsAt}:{}),focusAvailability:"1",
      }});else router.push("/venues");
    };
    case "SLOT_PROMOTION":return ()=>{
      const venueId=id("venueId"),promotionId=id("promotionId");
      if(venueId)router.push({pathname:"/venues/[venueId]",params:{venueId,...(promotionId?{promotionId}:{})}});
      else router.push("/venues");
    };
  }
}


type InboxSection={key:string;label:string;data:NotificationDto[]};
type Menu={kind:"inbox"}|{kind:"item";id:string};
type Tone={background:string;color:string};
function appearance(item:NotificationDto):Tone{
  if(item.type==="BOOKING_CONFIRMED"||item.type==="SLOT_PROMOTION"||(item.type==="TEAM_JOIN_DECISION"&&item.data.accepted===true))
    return {background:colors.successSoft,color:colors.success};
  if(item.type==="BOOKING_CANCELLED"||(item.type==="TEAM_JOIN_DECISION"&&item.data.accepted===false))
    return {background:colors.dangerSoft,color:colors.danger};
  if(item.type==="COMPETITION_UPDATE")return {background:colors.warningSoft,color:colors.warning};
  if(item.type==="VENUE_POST"||item.type==="TEAM_ANNOUNCEMENT"||item.type==="ADMIN_ANNOUNCEMENT")
    return {background:colors.surfaceMuted,color:colors.textMuted};
  return {background:colors.primarySoft,color:colors.primary};
}
function daysBetween(a:string,b:string){
  return Math.round((Date.parse(a+"T00:00:00Z")-Date.parse(b+"T00:00:00Z"))/86400000);
}
export default function NotificationsScreen(){
  const {session}=useAuth();
  const {returnTo,unread}=useLocalSearchParams<{returnTo?:string;unread?:string}>();
  const managerContext=returnTo==="team-overview"&&!!session?.user.roles.includes("TEAM_MANAGER");
  const initialFilter:NotificationListFilter=overviewInboxInitialFilter(managerContext,unread);
  // A changed session or entry context mounts a fresh inbox, never exposing the previous account.
  return <NotificationInbox key={session?.accessToken?session.accessToken+":"+managerContext+":"+initialFilter:"signed-out:"+managerContext+":"+initialFilter} token={session?.accessToken} managerContext={managerContext} initialFilter={initialFilter}/>;
}
function NotificationInbox({token,managerContext,initialFilter}:{token:string|undefined;managerContext:boolean;initialFilter:NotificationListFilter}){
  const {t,isRTL,language}=useLocale();
  const {width,fontScale}=useWindowDimensions();
  const direction=isRTL?"row-reverse":"row";
  const [filter,setFilter]=useState<NotificationListFilter>(initialFilter);
  const [items,setItems]=useState<NotificationDto[]>([]);
  const [unreadCount,setUnreadCount]=useState(0);
  const [,setTotal]=useState(0);
  const [hasMore,setHasMore]=useState(false);
  const [loading,setLoading]=useState(true);
  const [refreshing,setRefreshing]=useState(false);
  const [loadingMore,setLoadingMore]=useState(false);
  const [loadMoreError,setLoadMoreError]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const [actionError,setActionError]=useState<string|null>(null);
  const [menu,setMenu]=useState<Menu|null>(null);
  const [cursor,setCursor]=useState<string|null>(null);
  const [clock,setClock]=useState(()=>Date.now());
  const requestSequence=useRef(0),active=useRef(false),actionPending=useRef(false),pagePending=useRef(false),refreshPending=useRef(false);
  const filterRef=useRef(filter);
  const confirmedFilter=useRef<NotificationListFilter|null>(null);
  function valid(sequence:number){return active.current&&sequence===requestSequence.current;}
  const updateUnread=useCallback((count:number)=>{
    setUnreadCount(count);if(token)publishNotificationUnread(token,count);
  },[token]);
  const load=useCallback(async(kind:"initial"|"refresh"|"resume"="initial")=>{
    if(!active.current||actionPending.current||refreshPending.current)return;
    const sequence=++requestSequence.current;
    pagePending.current=false;setLoadingMore(false);refreshPending.current=true;
    setLoadMoreError(false);setActionError(null);setClock(Date.now());
    if(kind==="initial"){confirmedFilter.current=null;setLoading(true);setError(null);setItems([]);setTotal(0);setCursor(null);setHasMore(false);}
    if(kind==="refresh")setRefreshing(true);
    if(!token){setLoading(false);setRefreshing(false);refreshPending.current=false;return;}
    try{
      const result=await notificationApi.list(token,{filter:filterRef.current,limit:PAGE_SIZE,offset:0});
      if(!valid(sequence))return;
      setItems(previous=>dashboardSameData(previous,result.notifications));setTotal(result.total);setHasMore(result.hasMore);
      setCursor(result.nextCursor??null);updateUnread(result.unreadCount);confirmedFilter.current=filterRef.current;setError(null);
    }catch{
      if(valid(sequence)){
        confirmedFilter.current=null;setItems([]);setTotal(0);setCursor(null);setHasMore(false);setError(t("notifications.loadError"));
      }
    }finally{
      if(valid(sequence)){refreshPending.current=false;setLoading(false);setRefreshing(false);}
    }
  },[token,t,updateUnread]);
  useFocusEffect(useCallback(()=>{
    active.current=true;refreshPending.current=false;pagePending.current=false;
    void load(confirmedFilter.current===filterRef.current?"resume":"initial");
    const appState=AppState.addEventListener("change",state=>{if(state==="active"&&active.current)void load("resume");});
    const clockTimer=setInterval(()=>{if(active.current)setClock(Date.now());},60000);
    return()=>{active.current=false;++requestSequence.current;appState.remove();clearInterval(clockTimer);};
  },[load]));
  usePublicCacheRevalidation(token?"/api/v1/notifications":null,60_000,async()=>{
    // Preserve pages the user explicitly loaded and never interrupt inbox writes.
    if(items.length>PAGE_SIZE||actionPending.current||pagePending.current||refreshPending.current)return;
    await load("resume");
  });
  function chooseFilter(next:NotificationListFilter){
    if(next===filter||actionPending.current)return;
    ++requestSequence.current;refreshPending.current=false;pagePending.current=false;
    setRefreshing(false);setMenu(null);filterRef.current=next;setFilter(next);
    void load("initial");
  }
  async function more(){
    if(!token||!active.current||!hasMore||loading||refreshing||busy||pagePending.current||refreshPending.current||actionPending.current)return;
    pagePending.current=true;setLoadingMore(true);
    const sequence=requestSequence.current;
    try{
      const result=await notificationApi.list(token,{filter,limit:PAGE_SIZE,...(cursor?{cursor}:{offset:items.length})});
      if(!valid(sequence))return;
      if(result.hasMore&&result.nextCursor===cursor&&cursor!==null)throw Error("NOTIFICATION_CURSOR_REPEATED");
      setItems(current=>[...new Map([...current,...result.notifications].map(x=>[x.id,x])).values()]);
      setTotal(result.total);setHasMore(result.hasMore);setCursor(result.nextCursor??null);
      updateUnread(result.unreadCount);setLoadMoreError(false);
    }catch{if(valid(sequence))setLoadMoreError(true);}
    finally{if(valid(sequence)){pagePending.current=false;setLoadingMore(false);}}
  }
  // Serialize all writes and invalidate any in-flight list before applying a mutation.
  function beginAction(){
    if(!token||!active.current||actionPending.current||refreshPending.current||loading)return null;
    actionPending.current=true;setBusy(true);setMenu(null);setActionError(null);
    pagePending.current=false;setLoadingMore(false);setLoadMoreError(false);
    return ++requestSequence.current;
  }
  function endAction(sequence:number){
    actionPending.current=false;setBusy(false);
    if(active.current&&!valid(sequence)){refreshPending.current=false;void load("resume");}
  }
  async function markRead(item:NotificationDto){
    if(!token||item.readAt)return true;
    const sequence=beginAction();if(sequence===null)return false;
    try{
      const {notification}=await notificationApi.markRead(token,item.id);
      if(!valid(sequence))return false;
      if(filterRef.current==="UNREAD"){setItems(prev=>prev.filter(x=>x.id!==item.id));setTotal(n=>Math.max(0,n-1));}
      else setItems(prev=>prev.map(x=>x.id===item.id?notification:x));
      try{
        const latest=await notificationApi.unreadCount(token);
        if(valid(sequence))updateUnread(latest.unreadCount);
      }catch{if(valid(sequence))updateUnread(Math.max(0,unreadCount-1));}
      return valid(sequence);
    }catch{if(valid(sequence))setActionError(t("notifications.actionError"));return false;}
    finally{endAction(sequence);}
  }
  async function openItem(item:NotificationDto){
    if(actionPending.current||!active.current)return;
    if(item.readAt||await markRead(item)){if(active.current)target(item)();}
  }
  async function markAll(){
    if(!token||unreadCount===0)return;
    const sequence=beginAction();if(sequence===null)return;
    let succeeded=false;
    try{
      const result=await notificationApi.markAllRead(token);
      if(!valid(sequence))return;
      updateUnread(result.unreadCount);
      if(filterRef.current==="UNREAD"){setItems([]);setTotal(0);setHasMore(false);setCursor(null);}
      else setItems(prev=>prev.map(x=>x.readAt?x:{...x,readAt:new Date().toISOString()}));
      succeeded=true;
    }catch{if(valid(sequence))setActionError(t("notifications.actionError"));}
    finally{endAction(sequence);if(succeeded&&active.current)void load("resume");}
  }
  function remove(item:NotificationDto){
    if(!token||busy)return;
    setMenu(null);
    Alert.alert(t("notifications.deleteOne"),t("notifications.confirmDeleteOne"),[
      {text:t("common.cancel"),style:"cancel"},
      {text:t("notifications.deleteOne"),style:"destructive",onPress:()=>void (async()=>{
        const sequence=beginAction();if(sequence===null)return;
        try{
          const result=await notificationApi.remove(token,item.id);
          if(!valid(sequence))return;
          setItems(prev=>prev.filter(x=>x.id!==item.id));
          setTotal(n=>Math.max(0,n-1));updateUnread(result.unreadCount);
          // Cursor remains valid after deletion (server uses createdAt/id, not row existence).
        }catch{if(valid(sequence))setActionError(t("notifications.actionError"));}
        finally{endAction(sequence);}
      })()},
    ]);
  }
  function clearRead(){
    if(!token||busy)return;
    setMenu(null);
    Alert.alert(t("notifications.clearRead"),t("notifications.confirmClearRead"),[
      {text:t("common.cancel"),style:"cancel"},
      {text:t("notifications.clearRead"),style:"destructive",onPress:()=>void (async()=>{
        const sequence=beginAction();if(sequence===null)return;
        let succeeded=false;
        try{
          const result=await notificationApi.clearRead(token);
          if(!valid(sequence))return;
          updateUnread(result.unreadCount);setItems(prev=>prev.filter(x=>!x.readAt));succeeded=true;
        }catch{if(valid(sequence))setActionError(t("notifications.actionError"));}
        finally{endAction(sequence);if(succeeded&&active.current)void load("resume");}
      })()},
    ]);
  }
  function title(item:NotificationDto){
    return item.type==="SLOT_PROMOTION"||item.type==="VENUE_POST"||item.type==="COMPETITION_UPDATE"||item.type==="ADMIN_ANNOUNCEMENT"
      ?item.title:t(`notifications.type.${item.type}` as never);
  }
  function body(item:NotificationDto){
    if(item.type==="SLOT_AVAILABLE"&&typeof item.data.startsAt==="string"){
      const startsAt=item.data.startsAt;
      const parts=formatLocalDateTimeParts(startsAt,language);
      const venue=typeof item.data.venueName==="string"?item.data.venueName:"";
      return t("notifications.message.slotAvailable",{venue,date:parts.date,time:parts.time});
    }
    if(item.type==="SLOT_PROMOTION"){
      const venue=typeof item.data.venueName==="string"?item.data.venueName:"";
      return venue?t("notifications.message.slotPromotion",{venue}):t("notifications.body.SLOT_PROMOTION");
    }
    if(item.type==="BOOKING_CONFIRMED"){
      const startsAt=typeof item.data.startsAt==="string"?item.data.startsAt:null;
      if(startsAt){
        const parts=formatLocalDateTimeParts(startsAt,language);
        const venue=typeof item.data.venueName==="string"
          ?item.data.venueName
          :item.body.split(" · ")[0]||"";
        return t("notifications.message.bookingConfirmed",{venue,date:parts.date,time:parts.time});
      }
    }
    if(item.type==="BOOKING_REQUEST"){
      const startsAt=typeof item.data.startsAt==="string"?item.data.startsAt:null;
      const venue=typeof item.data.venueName==="string"?item.data.venueName:"";
      if(startsAt){
        const parts=formatLocalDateTimeParts(startsAt,language);
        return t("notifications.message.bookingRequest",{venue,date:parts.date,time:parts.time});
      }
    }
    if(item.type==="TEAM_JOIN_REQUEST"&&typeof item.data.teamName==="string"){
      return t("notifications.message.teamJoinRequest",{
        player:typeof item.data.requesterDisplayName==="string"?item.data.requesterDisplayName:"",
        team:item.data.teamName,
      });
    }
    if(item.type==="TEAM_JOIN_DECISION"&&typeof item.data.teamName==="string"){
      return t(item.data.accepted===true?"notifications.message.teamJoinDecisionAccepted":
        "notifications.message.teamJoinDecisionRejected",{team:item.data.teamName});
    }
    if(item.type==="BOOKING_CANCELLED"&&typeof item.data.venueName==="string")
      return t("notifications.message.bookingCancelled",{venue:item.data.venueName});
    if(item.type==="TEAM_INVITATION"&&typeof item.data.teamName==="string")
      return t("notifications.message.teamInvitation",{team:item.data.teamName});
    if(item.type==="VENUE_POST"&&typeof item.data.venueName==="string")
      return t("notifications.message.venuePost",{venue:item.data.venueName});
    // Team activities, team announcements, competitions and platform notices can
    // contain user-authored content. Preserve that content, rather than
    // incorrectly "translating" a person's own message.
    return item.body||t(`notifications.body.${item.type}` as never);
  }


  const shownGroups=useMemo(()=>{
    const today=dayKey(new Date(clock));
    const groups:InboxSection[]=[];
    for(const item of items){
      const days=daysBetween(today,groupDay(item.createdAt));
      // Rolling seven Kabul calendar days, excluding today and yesterday.
      const key=!Number.isFinite(days)?"earlier":days<=0?"today":days===1?"yesterday":days<=6?"week":"earlier";
      const label=t(key==="today"?"notifications.today":key==="yesterday"?"notifications.yesterday":
        key==="week"?"notifications.inbox.thisWeek":"notifications.earlier");
      const last=groups[groups.length-1];
      if(last?.key===key)last.data.push(item);
      else groups.push({key,label,data:[item]});
    }
    return groups;
  },[items,t,clock]);
  const selected=menu?.kind==="item"?items.find(item=>item.id===menu.id):undefined;
  const actionId=menu?.kind==="item"?menu.id:null;
  const blocked=busy||loading||refreshing;
  function menuOption(label:string,icon:IconName,onPress:()=>void,destructive=false,disabled=false,testID?:string){
    return <Pressable testID={testID} accessibilityRole="button" accessibilityState={{disabled}}
      disabled={disabled} onPress={onPress} style={({pressed})=>[styles.menuOption,{flexDirection:direction},disabled&&styles.disabled,pressed&&styles.pressed]}>
      <Ionicons name={icon} size={20} color={destructive?colors.danger:colors.primary}/>
      <AppText variant="body" weight="medium" style={{flex:1,color:destructive?colors.danger:colors.text}}>{label}</AppText>
    </Pressable>;
  }
  const empty=<View style={styles.listHeader}>
    {loading?<InboxSkeleton/>:null}
    {error?<Card style={styles.error}><Ionicons name="cloud-offline-outline" size={24} color={colors.danger}/>
      <AppText style={{color:colors.danger,flex:1}}>{error}</AppText>
      <Button label={t("common.retry")} variant="secondary" onPress={()=>void load("initial")}/></Card>:null}
    {!loading&&!error&&items.length===0?<Card style={styles.empty}>
      <View style={[styles.emptyIcon,{backgroundColor:filter==="UNREAD"?colors.successSoft:colors.primarySoft}]}>
        <Ionicons name={filter==="UNREAD"?"checkmark-done-circle-outline":"notifications-off-outline"}
          color={filter==="UNREAD"?colors.success:colors.primary} size={32}/></View>
      <AppText weight="bold" variant="bodyLarge" style={styles.center}>{t(filter==="UNREAD"?"notifications.emptyUnread":"notifications.emptyFiltered")}</AppText>
      <AppText muted variant="caption" style={styles.center}>{t(filter==="UNREAD"?"notifications.emptyUnreadBody":"notifications.emptyHint")}</AppText>
      {filter!=="ALL"?<Button label={t("notifications.filter.ALL")} variant="secondary" onPress={()=>chooseFilter("ALL")}/>:null}
    </Card>:null}
  </View>;
  return <SafeAreaView style={styles.safe} edges={["top","left","right","bottom"]}>
    {!managerContext?<><AppHeader/><PublicTopNavigation/></>:null}
    <View style={[styles.top,{paddingHorizontal:pagePadding(width)}]}>
      <View style={[styles.heading,{flexDirection:direction}]}>
        {managerContext?<Pressable accessibilityRole="button" accessibilityLabel={t("owner.back")} onPress={()=>smartBack()} style={styles.settings}><Ionicons name={isRTL?"chevron-forward":"chevron-back"} size={18} color={colors.primary}/></Pressable>:null}
        <AppText variant={managerContext?"bodyLarge":"title"} weight="bold" style={{flex:1,minWidth:0}}>{t("notifications.title")}</AppText>
        <Pressable testID="notification-inbox-menu" accessibilityRole="button" accessibilityLabel={t("notifications.moreActions")}
          accessibilityState={{expanded:menu?.kind==="inbox"}} onPress={()=>setMenu({kind:"inbox"})} style={styles.settings}>
          <Ionicons name="ellipsis-horizontal" color={colors.textMuted} size={22}/>
        </Pressable>
        <Pressable testID="notification-settings" accessibilityRole="button" accessibilityLabel={t("notifications.preferences")}
          onPress={()=>managerContext?router.push({pathname:"/notifications/preferences",params:{returnTo:"team-overview"}}):router.push("/notifications/preferences")} style={styles.settings}>
          <Ionicons name="options-outline" color={colors.primary} size={22}/>
        </Pressable>
      </View>
      <View style={[styles.summary,{flexDirection:fontScale>1.3||width<340?"column":direction}]}>
        <View style={[styles.summaryCount,{flexDirection:direction}]}>
          <View style={[styles.dot,unreadCount===0&&styles.readDot]}/>
          <AppText variant="caption" weight="semibold" style={{flexShrink:1}}>{t("notifications.unreadCount",{count:unreadCount})}</AppText>
        </View>
        <Pressable testID="notification-mark-all" accessibilityRole="button" accessibilityLabel={t("notifications.markAllRead")}
          accessibilityState={{disabled:unreadCount===0||blocked}} disabled={unreadCount===0||blocked}
          onPress={()=>void markAll()} style={({pressed})=>[styles.allReadButton,{flexDirection:direction},(unreadCount===0||blocked)&&styles.disabled,pressed&&styles.pressed]}>
          <Ionicons name="checkmark-done-outline" size={19} color={colors.primary}/>
          <AppText variant="caption" weight="semibold" style={styles.accent}>{t("notifications.markAllRead")}</AppText>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} testID="notifications-filters"
        accessibilityRole="tablist" style={styles.filterScroll} contentContainerStyle={[styles.filters,{flexDirection:direction}]}>
        {FILTERS.map(value=><Pressable key={value} testID={`notification-filter-${value}`}
          accessibilityRole="tab" accessibilityLabel={t(`notifications.filter.${value}` as never)}
          accessibilityState={{selected:filter===value,disabled:busy}} disabled={busy}
          onPress={()=>chooseFilter(value)} style={({pressed})=>[styles.tab,pressed&&styles.pressed]}>
          <View style={[styles.tabLabel,{flexDirection:direction}]}>
            <AppText variant="caption" weight={filter===value?"bold":"medium"}
              style={{color:filter===value?colors.primary:colors.textMuted}}>{t(`notifications.filter.${value}` as never)}</AppText>
            {value==="UNREAD"&&unreadCount>0?<AppText variant="caption" weight="bold" style={styles.accent}>{unreadCount>99?"99+":unreadCount}</AppText>:null}
          </View>
          <View style={[styles.indicator,filter===value&&styles.indicatorActive]}/>
        </Pressable>)}
      </ScrollView>
    </View>
    <SectionList key={filter} testID="notifications-inbox-list"
      sections={loading||error?[]:shownGroups} keyExtractor={item=>item.id} extraData={{actionId,busy,clock}}
      stickySectionHeadersEnabled={false} initialNumToRender={8} maxToRenderPerBatch={8} windowSize={7}
      style={styles.list} contentContainerStyle={[styles.page,{paddingHorizontal:pagePadding(width)}]}
      refreshing={refreshing} onRefresh={()=>void load("refresh")} onEndReached={()=>{if(!loadMoreError)void more();}} onEndReachedThreshold={0.4}
      showsVerticalScrollIndicator={false}
      ListHeaderComponent={actionError?<Card style={styles.error} accessibilityRole="alert">
        <AppText style={{color:colors.danger,flex:1}}>{actionError}</AppText>
        <Button label={t("common.retry")} variant="secondary" onPress={()=>void load("resume")}/>
      </Card>:null}
      ListEmptyComponent={empty}
      renderSectionHeader={({section})=><View style={[styles.groupTitle,{flexDirection:direction}]}>
        <AppText weight="bold" variant="body">{section.label}</AppText><View style={styles.groupLine}/>
      </View>}
      renderItem={({item,index,section})=>{
        const tone=appearance(item),unread=!item.readAt,first=index===0,last=index===section.data.length-1;
        return <View testID={`notification-${item.id}`} style={[styles.item,first&&styles.first,last&&styles.last,unread&&styles.unreadItem,{flexDirection:direction}]}>
          <Pressable accessibilityRole="button" accessibilityLabel={`${title(item)}. ${body(item)}. ${unread?t("notifications.unread"):""}`}
            accessibilityState={{busy}} disabled={busy} onPress={()=>void openItem(item)}
            style={({pressed})=>[styles.itemPress,managerContext&&{padding:8,gap:6},{flexDirection:direction},pressed&&styles.pressed]}>
            <View style={[styles.typeIcon,managerContext&&{width:30,height:30,borderRadius:8},{backgroundColor:tone.background}]}><Ionicons name={ICONS[item.type]} size={managerContext?17:22} color={tone.color}/></View>
            <View style={styles.itemCopy}>
              <View style={[styles.titleRow,{flexDirection:direction}]}>
                <AppText weight={unread?"bold":"medium"} style={[styles.itemTitle,managerContext&&{fontSize:13,lineHeight:18}]}>{title(item)}</AppText>
                {unread?<View style={styles.dot}/>:null}
              </View>
              <AppText style={[styles.message,managerContext&&{fontSize:12,lineHeight:17}]} muted>{body(item)}</AppText>
              <AppText variant="caption" muted>{formatPostTimeAgo(item.createdAt,language)}</AppText>
            </View>
          </Pressable>
          <Pressable testID={`notification-actions-${item.id}`} accessibilityRole="button"
            accessibilityLabel={t("notifications.moreActions")} accessibilityState={{expanded:actionId===item.id}}
            disabled={busy} onPress={()=>setMenu({kind:"item",id:item.id})} style={styles.moreIcon}>
            <Ionicons name="ellipsis-vertical" color={colors.textMuted} size={20}/>
          </Pressable>
        </View>;
      }}
      ListFooterComponent={!loading&&!error&&hasMore?<View style={styles.footer}>
        {loadMoreError?<AppText variant="caption" muted>{t("notifications.loadError")}</AppText>:null}
        <Button label={loadMoreError?t("common.retry"):t("notifications.loadMore")} variant="secondary"
          loading={loadingMore} disabled={blocked||loadingMore} onPress={()=>void more()}/>
      </View>:null}/>
    <Modal transparent visible={menu!==null} animationType="fade" onRequestClose={()=>setMenu(null)}>
      <View style={styles.modal}>
        <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel={t("common.cancel")} onPress={()=>setMenu(null)}/>
        <View accessibilityViewIsModal style={styles.menu}>
          <AppText variant="body" weight="bold" style={styles.menuTitle}>{menu?.kind==="inbox"?t("notifications.title"):selected?title(selected):t("notifications.moreActions")}</AppText>
          {menu?.kind==="inbox"?<>
            <AppText variant="caption" muted style={styles.menuHint}>{t("notifications.inbox.globalActions")}</AppText>
            {menuOption(t("notifications.markAllRead"),"checkmark-done-outline",()=>void markAll(),false,blocked||unreadCount===0)}
            {menuOption(t("notifications.clearRead"),"trash-outline",clearRead,true,blocked,"notification-clear-read")}
          </>:selected?<>
            {!selected.readAt?menuOption(t("notifications.markRead"),"checkmark-outline",()=>void markRead(selected),false,blocked):null}
            {menuOption(t("notifications.deleteOne"),"trash-outline",()=>remove(selected),true,blocked)}
          </>:null}
          {menuOption(t("common.cancel"),"close-outline",()=>setMenu(null))}
        </View>
      </View>
    </Modal>
  </SafeAreaView>;
}
function InboxSkeleton(){
  const {isRTL}=useLocale();
  return <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.skeleton}>
    {[0,1,2,3].map(index=><View key={index} style={[styles.skeletonRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
      <View style={[styles.typeIcon,{backgroundColor:colors.surfaceMuted}]}/>
      <View style={styles.itemCopy}>
        <View style={[styles.skeletonBar,{width:"62%",height:12}]}/>
        <View style={[styles.skeletonBar,{width:"94%",height:9}]}/>
        <View style={[styles.skeletonBar,{width:"75%",height:9}]}/>
        <View style={[styles.skeletonBar,{width:"30%",height:8}]}/>
      </View>
    </View>)}
  </View>;
}
const styles=StyleSheet.create({
  skeleton:{backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,borderRadius:12,overflow:"hidden"},
  skeletonRow:{minHeight:88,padding:12,gap:spacing.sm,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:colors.border},
  skeletonBar:{borderRadius:4,backgroundColor:colors.surfaceMuted},
  safe:{flex:1,backgroundColor:colors.background},
  top:{width:"100%",maxWidth:layout.contentMaxWidth,alignSelf:"center",paddingTop:spacing.sm,gap:spacing.sm,paddingBottom:spacing.xs},
  list:{flex:1},page:{width:"100%",maxWidth:layout.contentMaxWidth,alignSelf:"center",paddingBottom:layout.bottomPadding},
  heading:{alignItems:"center",gap:spacing.xs},
  settings:{width:44,height:44,borderWidth:1,borderColor:colors.border,borderRadius:radius.sm,backgroundColor:colors.surface,alignItems:"center",justifyContent:"center"},
  summary:{backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,borderRadius:radius.sm,paddingHorizontal:spacing.sm,gap:spacing.xs,alignItems:"center",justifyContent:"space-between"},
  summaryCount:{flexShrink:1,minWidth:0,alignItems:"center",gap:spacing.sm,paddingVertical:spacing.xs},
  allReadButton:{minHeight:44,alignItems:"center",justifyContent:"center",gap:spacing.xs,flexShrink:1,paddingHorizontal:spacing.xs},
  accent:{color:colors.primary,flexShrink:1},
  filterScroll:{flexGrow:0,flexShrink:0,alignSelf:"stretch",backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,borderRadius:radius.sm},
  filters:{alignItems:"stretch"},
  tab:{minHeight:44,minWidth:56,flexShrink:0,paddingHorizontal:spacing.sm,justifyContent:"flex-end",gap:spacing.xs},
  tabLabel:{flex:1,alignItems:"center",justifyContent:"center",gap:spacing.xs,paddingTop:spacing.xs},
  indicator:{height:3,borderRadius:2,backgroundColor:"transparent"},indicatorActive:{backgroundColor:colors.primary},
  groupTitle:{gap:spacing.sm,alignItems:"center",paddingTop:spacing.md,paddingBottom:spacing.sm},
  groupLine:{flex:1,height:StyleSheet.hairlineWidth,backgroundColor:colors.border},
  item:{backgroundColor:colors.surface,borderLeftWidth:1,borderRightWidth:1,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:colors.border,alignItems:"flex-start"},
  first:{borderTopWidth:1,borderTopLeftRadius:12,borderTopRightRadius:12},
  last:{borderBottomWidth:1,borderBottomLeftRadius:12,borderBottomRightRadius:12},
  unreadItem:{backgroundColor:"#F0F5FF"},
  itemPress:{flex:1,minWidth:0,padding:12,gap:spacing.sm,alignItems:"flex-start"},
  typeIcon:{width:40,height:40,borderRadius:12,alignItems:"center",justifyContent:"center"},
  itemCopy:{flex:1,minWidth:0,gap:spacing.xs},titleRow:{alignItems:"center",gap:spacing.xs},
  itemTitle:{flex:1,fontSize:15,lineHeight:21},message:{fontSize:13,lineHeight:20},
  dot:{width:7,height:7,borderRadius:4,backgroundColor:colors.primary},readDot:{backgroundColor:colors.textMuted},
  moreIcon:{width:44,height:44,alignItems:"center",justifyContent:"center"},
  listHeader:{gap:spacing.sm,paddingTop:spacing.sm},footer:{gap:spacing.sm,paddingTop:spacing.sm},
  error:{flexDirection:"row",alignItems:"center",gap:spacing.sm,flexWrap:"wrap"},
  empty:{padding:spacing.md,alignItems:"center",gap:spacing.sm},emptyIcon:{width:56,height:56,borderRadius:28,alignItems:"center",justifyContent:"center"},
  center:{textAlign:"center"},disabled:{opacity:.5},pressed:{opacity:.75},
  modal:{flex:1,backgroundColor:colors.overlay,alignItems:"center",justifyContent:"center",padding:spacing.md},
  menu:{width:"100%",maxWidth:340,backgroundColor:colors.surface,borderRadius:radius.md,overflow:"hidden"},
  menuTitle:{paddingHorizontal:spacing.md,paddingTop:spacing.md,paddingBottom:spacing.sm},
  menuHint:{paddingHorizontal:spacing.md,paddingBottom:spacing.sm},
  menuOption:{minHeight:48,alignItems:"center",gap:spacing.sm,padding:spacing.md,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border},
});

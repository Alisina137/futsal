import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import type {FollowStateDto,PublicVenueDto} from "@leaguekick/contracts";
import {useFocusEffect,useLocalSearchParams} from "expo-router";
import {useCallback,useEffect,useRef,useState} from "react";
import {Image,Linking,Pressable,ScrollView,Share,StyleSheet,View,useWindowDimensions} from "react-native";
import {marketingApi,resolveMediaImageUrl,venueApi} from "../../../src/lib/api";
import {dashboardSameData,getApiReadSnapshot} from "../../../src/lib/api-cache";
import {usePublicCacheRevalidation} from "../../../src/hooks/usePublicCacheRevalidation";
import {AppText} from "../../../src/components/ui/AppText";
import {VenueExperienceSummary} from "../../../src/components/venues/VenueExperienceSummary";
import {VenueHeroReviewBadge} from "../../../src/components/venues/VenueHeroReviewBadge";
import {Button} from "../../../src/components/ui/Button";
import {Card} from "../../../src/components/ui/Card";
import {DataLoadingState} from "../../../src/components/ui/DataLoadingState";
import {Screen} from "../../../src/components/ui/Screen";
import {useAuth} from "../../../src/providers/AuthProvider";
import {useLocale} from "../../../src/providers/LocaleProvider";
import {callVenueUrl} from "../../../src/lib/venue-contact";
import {OptionSelect} from "../../../src/components/ui/OptionSelect";
import {useVisibleTab} from "../../../src/hooks/useVisibleTab";
import {VenueAboutContent,VenueCompetitionsContent,VenueMediaContent,
  VenueReserveContent,VenueUpdatesContent,venueNavItems,venueSubtabs,
  type VenueMainTab,type VenueMediaSub,type VenueReserveSub,type VenueCompetitionSub,
  type VenueUpdatesSub,type VenueAboutSub} from "../../../src/components/venues/VenueDetailSections";
import {initialVenueNavigation,switchVenueMain,switchVenueSub,
  type VenueDetailSubtabState} from "../../../src/lib/venue-detail-navigation";

function freshVenue(id:string):PublicVenueDto|null{
 if(!id)return null;
 const snapshot=getApiReadSnapshot<{venue:PublicVenueDto}>(`/api/v1/venues/${id}`);
 return snapshot?.fresh&&snapshot.value.venue.id===id?snapshot.value.venue:null;
}

export default function VenueDetailScreen(){
  const {venueId,focusAvailability,startsAt,promotionId,bookingDate,reviewBookingId}=useLocalSearchParams<{
    venueId:string;focusAvailability?:string;startsAt?:string;promotionId?:string;bookingDate?:string;
    reviewBookingId?:string;
  }>();
  const {session}=useAuth(),{t,isRTL}=useLocale();
  const {height:viewportHeight}=useWindowDimensions();
  const tr=(key:string)=>t(("vd."+key) as never);
  const targetId=typeof venueId==="string"?venueId:"";
  const bookingDeepLink=focusAvailability==="1"||!!startsAt||!!promotionId||!!bookingDate;
  const [navigation,setNavigation]=useState(()=>initialVenueNavigation(bookingDeepLink,reviewBookingId));
  const {main,sub}=navigation;
  const [failedCover,setFailedCover]=useState<string|null>(null);
  const [venue,setVenue]=useState<PublicVenueDto|null>(()=>freshVenue(targetId));
  const [loading,setLoading]=useState(true),[error,setError]=useState<string|null>(null);
  const [followState,setFollowState]=useState<FollowStateDto|null>(null),[followBusy,setFollowBusy]=useState(false);
  const [followError,setFollowError]=useState<string|null>(null);
  const [reserveStartsAt,setReserveStartsAt]=useState<string|undefined>(startsAt);
  const [reservePromotionId,setReservePromotionId]=useState<string|undefined>(promotionId);
  const [reserveDate,setReserveDate]=useState<string|undefined>(bookingDate);
  const initialVenue=useRef(targetId);
  const venueLoadSequence=useRef(0),followActionSequence=useRef(0);
  const mainNav=useVisibleTab<VenueMainTab>(main);
  const loadVenue=useCallback(async(force=false,silent=false)=>{
    const requestId=++venueLoadSequence.current;
    if(!silent){setLoading(true);setVenue(freshVenue(targetId));}setError(null);
    try{
      if(!targetId)throw new Error("Missing venue");
      const result=await (force?venueApi.get(targetId,true):venueApi.get(targetId));
      if(requestId!==venueLoadSequence.current)return;
      // Old or mis-scoped responses must never replace the newly selected venue.
      if(result.venue.id!==targetId)throw new Error("Venue response mismatch");
      setVenue(previous=>dashboardSameData(previous,result.venue));
    }catch{
      if(requestId===venueLoadSequence.current){setVenue(null);setError(tr("venueError"));}
    }finally{
      if(requestId===venueLoadSequence.current)setLoading(false);
    }
  },[targetId,t]);
  useFocusEffect(useCallback(()=>{
    void loadVenue();
    return()=>{venueLoadSequence.current+=1;};
  },[loadVenue]));
  usePublicCacheRevalidation(targetId?`/api/v1/venues/${targetId}`:null,120_000,()=>loadVenue(true,true));
  useEffect(()=>{
    if(initialVenue.current!==targetId){
      initialVenue.current=targetId;
      // A new venue resets the menu, but ordinary tab changes do not.
      setNavigation(initialVenueNavigation(bookingDeepLink,reviewBookingId));
      setReserveStartsAt(startsAt);setReservePromotionId(promotionId);
      setReserveDate(bookingDate);
      setFollowState(null);setFollowError(null);
    }
  },[targetId,bookingDeepLink,reviewBookingId,startsAt,promotionId,bookingDate]);
  // Clicking "Reserve Online" from any venue result/followed card must open
  // Reserve > Available Slots, not the default Media feed.
  useEffect(()=>{
    if(!bookingDeepLink)return;
    setReserveStartsAt(startsAt);setReservePromotionId(promotionId);
    setReserveDate(bookingDate);
    setNavigation(current=>switchVenueMain(current,"reserve","slots"));
  },[targetId,focusAvailability,startsAt,promotionId,bookingDate]);
  useEffect(()=>{
    if(!reviewBookingId||bookingDeepLink)return;
    setNavigation(current=>switchVenueMain(current,"about","reviews"));
  },[targetId,reviewBookingId,bookingDeepLink]);
  useEffect(()=>{
    // Follow UI belongs only to the current signed-in user and current venue.
    followActionSequence.current+=1;
    setFollowState(null);setFollowBusy(false);setFollowError(null);
    if(!session?.accessToken||!targetId)return;
    let active=true;
    void marketingApi.followState(session.accessToken,targetId).then(value=>{
      if(active)setFollowState(value);
    }).catch(()=>{});
    return()=>{active=false;};
  },[session?.accessToken,targetId]);
  function chooseMain<T extends VenueMainTab>(id:T,target?:VenueDetailSubtabState[T]){
    // Ordinary taps preserve per-tab selection; shortcuts specify a destination.
    // Only the horizontal menu focuses; never scroll the page vertically.
    setNavigation(current=>switchVenueMain(current,id,target));
    mainNav.focus(id,true);
  }
  function reserve(date?:string,promo?:string){
    setReserveStartsAt(date);setReservePromotionId(promo);
    setReserveDate(undefined);
    chooseMain("reserve","slots");
  }
  async function toggleFollow(){
    if(!session||!followState||followBusy)return;
    const actionId=++followActionSequence.current;
    setFollowBusy(true);setFollowError(null);
    try{
      const next=followState.following
        ?await marketingApi.unfollow(session.accessToken,targetId)
        :await marketingApi.follow(session.accessToken,targetId);
      if(actionId===followActionSequence.current)setFollowState(next);
    }catch{
      if(actionId===followActionSequence.current)setFollowError(t("feed.followError"));
    }finally{
      if(actionId===followActionSequence.current)setFollowBusy(false);
    }
  }
  async function share(){
    if(!venue)return;
    try{
      await Share.share({message:venue.name+"\n"+venue.address+"\nleaguekick://venues/"+venue.id});
    }catch{}
  }
  if(loading&&(!venue||venue.id!==targetId))
    return <Screen showHeader><DataLoadingState variant="detail" minHeight={460}/></Screen>;
  if(!venue||venue.id!==targetId)return <Screen showHeader><Card style={{gap:spacing.md}}>
    <AppText style={{color:colors.danger}}>{error||tr("venueError")}</AppText>
    <Button variant="secondary" label={t("common.retry")} onPress={()=>void loadVenue(true)}/>
  </Card></Screen>;

  const callUrl=callVenueUrl(venue.publicPhone);
  return <Screen showHeader>
    <View style={styles.header}>
      <View style={styles.cover}>
        {resolveMediaImageUrl(venue.pageCoverImageUrl)&&failedCover!==venue.pageCoverImageUrl?
          <Image source={{uri:resolveMediaImageUrl(venue.pageCoverImageUrl)!}}
            style={StyleSheet.absoluteFill} resizeMode="cover" onError={()=>setFailedCover(venue.pageCoverImageUrl)}/>:
          <View style={styles.coverFallback}>
            <Ionicons name="football-outline" color="#CFE0FF" size={52}/>
          </View>}
      </View>
      <View style={styles.identity}>
        <AppText variant="title" weight="bold" style={{textAlign:isRTL?"right":"left",width:"100%"}}>{venue.name}</AppText>
        <VenueHeroReviewBadge venueId={venue.id}
          onOpenReviews={()=>chooseMain("about","reviews")}/>
        {venue.verificationStatus==="VERIFIED"?<View style={[styles.verification,{flexDirection:isRTL?"row-reverse":"row"}]}><Ionicons name="shield-checkmark" color="#15803D" size={16}/><AppText variant="caption" weight="medium" style={{color:"#15803D"}}>{t("vd2.verified")}</AppText></View>:null}
        <View style={[styles.location,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <Ionicons name="location-outline" color={colors.textMuted} size={16}/>
          <AppText variant="caption" muted>{venue.city+", "+venue.province}</AppText>
          {followState?<AppText variant="caption" muted>
            {" · "+t("social.followers",{count:followState.followerCount})}
          </AppText>:null}
        </View>
        <VenueExperienceSummary key={venue.id} venue={venue} onSlots={()=>reserve()} onHours={()=>chooseMain("about","hours")} onPolicies={()=>chooseMain("about","policies")} onFacilities={()=>chooseMain("about","facilities")}/>
        <View style={[styles.actions,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <Button style={styles.primaryAction} label={followState?.following?t("social.unfollow"):t("social.follow")}
            variant="secondary" loading={followBusy}
            disabled={!session||!followState} onPress={()=>void toggleFollow()}/>
          <Button style={styles.reserveAction} label={t(venue.onlineBookingEnabled?"booking.reserveOnline":"vd25.contactVenue")}
            variant="primary" onPress={()=>venue.onlineBookingEnabled?reserve():chooseMain("about","location")}/>
        </View>
        {followError?<AppText variant="caption" style={{color:colors.danger,textAlign:"center"}}>
          {followError}
        </AppText>:null}
        <View style={[styles.secondaryActions,{flexDirection:isRTL?"row-reverse":"row"}]}>
          {callUrl?<Pressable style={styles.iconButton} accessibilityRole="button" accessibilityLabel={tr("callVenue")} onPress={()=>void Linking.openURL(callUrl).catch(()=>chooseMain("about","location"))}>
            <Ionicons name="call-outline" color={colors.primary} size={21}/><AppText variant="caption" weight="medium">{tr("callVenue")}</AppText>
          </Pressable>:null}
          <Pressable style={styles.iconButton} accessibilityRole="button"
            accessibilityLabel={tr("notifications")} onPress={()=>chooseMain("updates","alerts")}>
            <Ionicons name="notifications-outline" color={colors.primary} size={21}/>
            <AppText variant="caption" weight="medium">{tr("notifications")}</AppText>
          </Pressable>
          <Pressable style={styles.iconButton} accessibilityRole="button"
            accessibilityLabel={tr("share")} onPress={()=>void share()}>
            <Ionicons name="share-social-outline" color={colors.primary} size={21}/>
            <AppText variant="caption" weight="medium">{tr("share")}</AppText>
          </Pressable>
          <Pressable style={styles.iconButton} accessibilityRole="button"
            accessibilityLabel={tr("location")} onPress={()=>chooseMain("about","location")}>
            <Ionicons name="map-outline" color={colors.primary} size={21}/>
            <AppText variant="caption" weight="medium">{tr("location")}</AppText>
          </Pressable>
        </View>
      </View>
    </View>

    <View style={styles.navContainer}>
      <ScrollView ref={mainNav.scrollRef} onLayout={mainNav.onViewport}
        onContentSizeChange={mainNav.onContentSize}
        horizontal showsHorizontalScrollIndicator={false} style={{flexGrow:0}}
        contentContainerStyle={[styles.navRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
        {venueNavItems.map(item=>{
          const active=main===item.id;
          return <Pressable key={item.id} accessibilityRole="tab"
            testID={"venue-main-tab-"+item.id}
            accessibilityLabel={tr("tab."+item.id)}
            onLayout={event=>mainNav.cellLayout(item.id,event)}
            accessibilityState={{selected:active}}
            onPress={()=>chooseMain(item.id)}
            style={[styles.navItem,active&&styles.navActive]}>
            <Ionicons name={item.icon} size={19} color={active?colors.primary:colors.textMuted}/>
            <AppText variant="caption" weight="semibold" numberOfLines={1}
              style={{color:active?colors.primary:colors.textMuted}}>
              {tr("tab."+item.id)}
            </AppText>
          </Pressable>;
        })}
      </ScrollView>
    </View>
    <View style={styles.subNavFrame}>
      {main==="media"?<View accessibilityRole="tablist" style={[styles.mediaTabs,{flexDirection:isRTL?"row-reverse":"row"}]}>
        {(["posts","photos","videos"] as const).map(item=>{
          const active=sub.media===item;
          return <Pressable key={item} accessibilityRole="tab" accessibilityState={{selected:active}}
            testID={"venue-subtab-media-"+item} onPress={()=>setNavigation(current=>switchVenueSub(current,"media",item))}
            style={[styles.mediaTab,active&&styles.mediaTabActive]}>
            <Ionicons name={item==="posts"?"document-text-outline":item==="photos"?"images-outline":"videocam-outline"} size={18} color={active?colors.primary:colors.textMuted}/>
            <AppText variant="caption" weight="semibold" style={{color:active?colors.primary:colors.textMuted,textAlign:"center"}}>{tr("sub.media."+item)}</AppText>
          </Pressable>;
        })}
      </View>:main==="updates"?<View accessibilityRole="tablist" style={[styles.mediaTabs,{flexDirection:isRTL?"row-reverse":"row"}]}>
        {(["announcements","schedule","alerts"] as const).map(item=>{
          const active=sub.updates===item;
          return <Pressable key={item} accessibilityRole="tab" accessibilityState={{selected:active}}
            testID={"venue-subtab-updates-"+item} onPress={()=>setNavigation(current=>switchVenueSub(current,"updates",item))}
            style={[styles.mediaTab,active&&styles.mediaTabActive]}>
            <Ionicons name={item==="announcements"?"megaphone-outline":item==="schedule"?"calendar-outline":"notifications-outline"} size={18} color={active?colors.primary:colors.textMuted}/>
            <AppText variant="caption" weight="semibold" style={{color:active?colors.primary:colors.textMuted,textAlign:"center"}}>{tr("sub.updates."+item)}</AppText>
          </Pressable>;
        })}
      </View>:<OptionSelect label={tr("tab."+main)} testID={"venue-subtab-select-"+main}
        value={sub[main]??venueSubtabs[main][0]!}
        options={venueSubtabs[main].map(item=>({value:item,label:tr("sub."+main+"."+item),testID:"venue-subtab-"+main+"-"+item}))}
        onChange={item=>setNavigation(current=>switchVenueSub(current,main,item as VenueDetailSubtabState[typeof main]))}/>}
    </View>

    {/* Prevent native ScrollView from clamping toward the top when the user
        chooses a much shorter tab (e.g. an empty filtered section). */}
    <View key={venue.id+":"+(session?.user.id??"guest")} testID="venue-tab-content" style={{minHeight:viewportHeight,gap:spacing.md}}>
      {error?<Card><AppText style={{color:colors.danger}}>{error}</AppText></Card>:null}
      {main==="media"?<VenueMediaContent venue={venue} sub={sub.media as VenueMediaSub}
        onReserve={reserve}/>:null}
      {main==="reserve"?<VenueReserveContent venue={venue} sub={sub.reserve as VenueReserveSub}
        startsAt={reserveStartsAt} promotionId={reservePromotionId} bookingDate={reserveDate}/>:null}
      {main==="competitions"?<VenueCompetitionsContent venue={venue}
        sub={sub.competitions as VenueCompetitionSub}/>:null}
      {main==="updates"?<VenueUpdatesContent venue={venue}
        sub={sub.updates as VenueUpdatesSub} onReserve={reserve}/>:null}
      {main==="about"?<VenueAboutContent venue={venue} sub={sub.about as VenueAboutSub}
        reviewBookingId={reviewBookingId}/>:null}
    </View>
  </Screen>;
}
const styles=StyleSheet.create({
  header:{backgroundColor:colors.surface,borderRadius:radius.lg,borderWidth:1,
    borderColor:colors.border,overflow:"hidden"},
  cover:{height:160,backgroundColor:"#173B7B"},
  coverFallback:{flex:1,alignItems:"center",justifyContent:"center",backgroundColor:"#1E3A8A"},
  identity:{alignItems:"stretch",paddingHorizontal:spacing.md,paddingTop:spacing.sm,
    paddingBottom:spacing.sm,gap:spacing.sm},
  verification:{alignItems:"center",gap:4},
  location:{alignItems:"center",justifyContent:"flex-start",gap:4,flexWrap:"wrap"},
  actions:{width:"100%",gap:spacing.sm},
  primaryAction:{flex:1,minWidth:0,paddingHorizontal:spacing.xs},
  reserveAction:{flex:2,minWidth:0,paddingHorizontal:spacing.xs},
  secondaryActions:{gap:spacing.xs,flexWrap:"wrap",width:"100%",justifyContent:"space-around",marginTop:spacing.xs},
  iconButton:{gap:spacing.xs,alignItems:"center",justifyContent:"center",minHeight:44,
    minWidth:64,paddingHorizontal:spacing.sm},
  navContainer:{borderBottomWidth:1,borderTopWidth:1,borderColor:colors.border,
    backgroundColor:colors.surface},
  navRow:{gap:spacing.xs,alignItems:"center",paddingHorizontal:spacing.xs},
  navItem:{minHeight:56,minWidth:74,paddingHorizontal:spacing.sm,paddingTop:spacing.sm,
    borderBottomWidth:3,borderBottomColor:"transparent",gap:5,alignItems:"center",
    justifyContent:"center"},
  navActive:{borderBottomColor:colors.primary,backgroundColor:colors.primarySoft,
    borderTopLeftRadius:radius.md,borderTopRightRadius:radius.md},
  mediaTabs:{gap:spacing.xs},
  mediaTab:{flex:1,minWidth:0,minHeight:48,alignItems:"center",justifyContent:"center",gap:3,borderRadius:radius.md,padding:spacing.xs},
  mediaTabActive:{backgroundColor:colors.primarySoft},
  subNavFrame:{backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,
    borderRadius:radius.md,marginTop:spacing.xs,padding:spacing.sm},
});
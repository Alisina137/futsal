import AsyncStorage from "@react-native-async-storage/async-storage";
import {homeGuideKey} from "../../../src/components/home/HomeQuickActions";
import {groupCText} from "../../../src/lib/group-c-text";
import {formatLocalDateTimeParts} from "../../../src/lib/date-time";
import { resolveMediaImageUrl, authApi } from "../../../src/lib/api";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, radius, spacing } from "@leaguekick/design-tokens";
import {roleSubscriptionOfferDtoSchema,type PaidRole,type RoleSubscriptionOfferDto} from "@leaguekick/contracts";
import { router,useFocusEffect } from "expo-router";
import {setDashboardRole,type DashboardRole} from "../../../src/lib/dashboard-role";
import {availableDashboardRoles} from "../../../src/lib/dashboard-role-options";
import { useCallback,useEffect,useMemo,useRef,useState } from "react";
import { Alert, Image, Platform, Pressable, StyleSheet, View, ScrollView } from "react-native";
import { LanguagePicker } from "../../../src/components/LanguagePicker";
import { AppText } from "../../../src/components/ui/AppText";
import { Button } from "../../../src/components/ui/Button";
import { Card } from "../../../src/components/ui/Card";
import { Screen } from "../../../src/components/ui/Screen";
import { useAuth } from "../../../src/providers/AuthProvider";
import { useLocale } from "../../../src/providers/LocaleProvider";
import { useNetwork } from "../../../src/providers/NetworkProvider";

type IconName = keyof typeof Ionicons.glyphMap;
const dashboardIcons:Record<DashboardRole,IconName>={
  PLAYER:"football-outline",
  REFEREE:"flag-outline",
  TEAM_MANAGER:"people-outline",
  VENUE_OWNER:"business-outline",
  VENUE_STAFF:"people-outline",
  COMPETITION_ADMIN:"trophy-outline",
};


export default function ProfileScreen(){
  const {session}=useAuth();
  return <ProfileExperience key={session?.user.id??"anonymous"}/>;
}
function ProfileExperience(){
  const {session,signOut,revalidate}=useAuth();
  const {t,isRTL,language}=useLocale();
  const copy=groupCText[language];
  const scrollRef=useRef<ScrollView|null>(null);
  const sectionPositions=useRef<Record<string,number>>({});
  const [sessionResult,setSessionResult]=useState<"ok"|"deferred"|null>(null);
  const [signingOut,setSigningOut]=useState(false);
  const currentUser=useRef(session?.user.id);
  currentUser.current=session?.user.id;
  // Keep the current callback without re-triggering a network request each
  // time token refresh updates AuthProvider while Profile stays focused.
  const refreshRoleRef=useRef(revalidate);
  useEffect(()=>{refreshRoleRef.current=revalidate;},[revalidate]);
  // A team manager can approve this user's join request on another device.
  // Refresh once per Profile focus to show the new role without relogin.
  useFocusEffect(useCallback(()=>{
    void refreshRoleRef.current();
  },[]));
  const {isOnline,hasResolved}=useNetwork();
  const [refreshing,setRefreshing]=useState(false);
  const user=session?.user;
  const [offers,setOffers]=useState<RoleSubscriptionOfferDto[]|null>(null);
  const [offersError,setOffersError]=useState(false);
  const [offersRevision,setOffersRevision]=useState(0);
  const token=session?.accessToken;
  useFocusEffect(useCallback(()=>{
    if(!token)return;
    const controller=new AbortController();
    setOffers(null);setOffersError(false);
    void authApi.roleSubscriptions(token,controller.signal).then(data=>{
      const parsed=roleSubscriptionOfferDtoSchema.array().parse(data.offers);
      if(!controller.signal.aborted)setOffers(parsed);
    }).catch(()=>{if(!controller.signal.aborted)setOffersError(true);});
    return()=>controller.abort();
  },[token,offersRevision]));
  const owner=user?.roles.includes("VENUE_OWNER")??false;
  const admin=user?.roles.includes("PLATFORM_ADMIN")??false;
  const emailVerified=user?.emailVerified===true;
  const canRequestTeamJoin=emailVerified&&(user?.roles.length??-1)===0;
  const refereeExclusive=user?.roles.includes("REFEREE")??false;
  const dashboardChoices=availableDashboardRoles(user?.roles??[],Platform.OS!=="web"&&session?.clientPlatform==="MOBILE");

  const initials=useMemo(()=>{
    const words=(user?.displayName??"LK").trim().split(/\s+/).filter(Boolean);
    return words.slice(0,2).map((word)=>word[0]?.toUpperCase()??"").join("")||"LK";
  },[user?.displayName]);

  const roles=user?.roles.length
    ?user.roles.map((role)=>t(("role."+role) as never)).join(", ")
    :t("roles.basicUser");
  const hasConfiguredDisplayName=Boolean(user?.displayName&&user.displayName!==user.username);
  const networkLabel=!hasResolved
    ?t("settings.connectionChecking")
    :isOnline
      ?t("settings.connectionOnline")
      :t("settings.connectionOffline");

  async function refreshSession(){
    const actor=currentUser.current;
    setRefreshing(true);setSessionResult(null);
    try{const result=await revalidate();if(currentUser.current===actor)setSessionResult(result==="active"?"ok":"deferred");}
    catch{if(currentUser.current===actor)setSessionResult("deferred");}
    finally{if(currentUser.current===actor)setRefreshing(false);}
  }

  function selectRole(role:PaidRole){
    if(!emailVerified||refereeExclusive)return;
    router.push(role==="COMPETITION_ADMIN"?"/role-subscriptions/competition-admin":role==="VENUE_OWNER"?"/role-subscriptions/venue-owner":"/role-subscriptions/team-owner");
  }

  const direction={flexDirection:isRTL?"row-reverse":"row"} as const;

  return <Screen showHeader style={styles.profilePage} scrollRef={scrollRef}>

    <View style={styles.hero}>
      <View style={[styles.heroTop,direction]}>
        {user?.profileImageUrl
          ?<Image source={{uri:resolveMediaImageUrl(user.profileImageUrl)!}} style={styles.avatarImage}/>
          :<View style={styles.avatar}>
            <AppText variant="bodyLarge" weight="bold" style={{color:colors.primary}}>{initials}</AppText>
          </View>}
        <View style={styles.heroIdentity}>
          <AppText variant="bodyLarge" weight="bold" style={{color:"#FFFFFF"}}>{user?.displayName??""}</AppText>
          {user?.email?<AppText variant="caption" style={styles.heroSubLabel} numberOfLines={1} forceLtr>{user.email}</AppText>:null}
          {!user?.email&&user?.phone?<AppText variant="caption" style={styles.heroSubLabel} forceLtr>{user.phone}</AppText>:null}
          {user?.username?<AppText variant="caption" style={{color:"#DCE8FF"}} forceLtr>@{user.username}</AppText>:null}
        </View>
      </View>

      <View style={[styles.heroBadges,direction]}>
        <StatusBadge
          icon={isOnline?"wifi":"cloud-offline-outline"}
          label={networkLabel}
          positive={isOnline}
        />
        <StatusBadge
          icon="shield-checkmark-outline"
          label={t(emailVerified?"security.emailVerified":"security.emailUnverified")}
          positive={emailVerified}
        />
        <Pressable accessibilityRole="button" accessibilityLabel={t("profile.accountEditTitle")}
          onPress={()=>router.push("/profile/account")} style={styles.heroEdit}>
          <Ionicons name="create-outline" color="#FFFFFF" size={16}/>
          <AppText weight="semibold" variant="caption" style={{color:"#FFFFFF"}}>
            {t("profile.accountEditTitle")}
          </AppText>
        </Pressable>
      </View>
    </View>

    {!emailVerified?<Card style={styles.emailAttention}>
      <View style={[styles.emailAttentionRow,direction]}>
        <View style={styles.emailAttentionIcon}>
          <Ionicons name="mail-unread-outline" size={24} color={colors.warning}/>
        </View>
        <View style={{flex:1,gap:4}}>
          <AppText variant="bodyLarge" weight="bold">{t("security.emailTitle")}</AppText>
          <AppText muted variant="caption">{t("security.emailWarning")}</AppText>
        </View>
      </View>
      <Button label={t("security.emailAdd")} onPress={()=>router.push("/profile/email")}
        icon={<Ionicons name="mail-outline" size={19} color="#FFFFFF"/>}/>
    </Card>:<Card style={styles.emailVerifiedCard}>
      <View style={[styles.emailAttentionRow,direction]}>
        <View style={styles.emailVerifiedIcon}>
          <Ionicons name="checkmark-circle-outline" size={23} color={colors.success}/>
        </View>
        <View style={{flex:1,gap:2,minWidth:0}}>
          <AppText weight="bold" style={{color:colors.success}}>{t("security.emailVerified")}</AppText>
          {user?.email?<AppText forceLtr numberOfLines={1}>{user.email}</AppText>:null}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={t("security.emailChange")}
          style={styles.emailChangeButton} onPress={()=>router.push("/profile/email")}>
          <Ionicons name="create-outline" size={20} color={colors.primary}/>
        </Pressable>
      </View>
    </Card>}

    <Card>
      <View style={{flexDirection:isRTL?"row-reverse":"row",flexWrap:"wrap",gap:spacing.sm}}>
        {([["account","settings.account"],["app","settings.app"],["preferences","settings.preferences"],["security","settings.security"],["roles","phase84.subscriptions"]] as const).map(([key,label])=><Button key={key} variant="secondary" label={t(label)} labelStyle={styles.sectionShortcutLabel} style={{flexGrow:1,flexBasis:120}} onPress={()=>{const y=sectionPositions.current[key];if(y!==undefined)scrollRef.current?.scrollTo({y,animated:true});}}/>)}
      </View>
    </Card>
    <SectionHeader onLayout={y=>{sectionPositions.current.roles=y;}} icon="layers-outline" title={t("phase84.subscriptions")} rtl={isRTL}/>
    <Card style={styles.sectionCard}>
      {!emailVerified?<View testID="profile-roles-locked" style={styles.lockedRolesNotice}>
        <View style={[styles.roleRow,direction]}>
          <Ionicons name="lock-closed-outline" size={20} color={colors.warning}/>
          <View style={{flex:1,gap:3}}>
            <AppText weight="semibold">{t("security.roleLocked")}</AppText>
            <AppText variant="caption" muted>{t("profile.roleUnlockHint")}</AppText>
          </View>
        </View>
        <Button variant="secondary" label={t("security.emailAdd")}
          onPress={()=>router.push("/profile/email")}/>
      </View>:null}
      {refereeExclusive?<View style={styles.lockedRolesNotice}>
        <AppText variant="caption" muted>{t("profile.refereeRoleRestriction")}</AppText>
      </View>:null}
      <View style={styles.subscriptionSummary} testID="phase84-subscription-summary">
        <AppText variant="bodyLarge" weight="bold">{offers?t("phase84.activeCount",{count:offers.filter(o=>o.status==="ACTIVE").length}):t(offersError?"phase84.priceUnavailable":"common.loading")}</AppText>
        <Button variant="ghost" label={t(offersError?"common.retry":"roles.checkSubscription")} disabled={!offers&& !offersError} onPress={()=>setOffersRevision(r=>r+1)}/>
      </View>
      <RoleSelector activeRoles={user?.roles??[]} offers={offers} language={language}
        emailVerified={emailVerified}
        refereeExclusive={refereeExclusive}
        rtl={isRTL}
        t={t}
        onSelect={selectRole}
      />
      {/* Only a verified, role-free basic account may apply to join a team.
          Other roles see paid role subscription options only. */}
      {canRequestTeamJoin?<>
        <Divider/>
        <View testID="profile-join-team" style={styles.joinTeamCallout}>
          <View style={[styles.roleRow,direction]}>
            <View style={styles.joinTeamIcon}>
              <Ionicons name="people-circle-outline" size={24} color={colors.primary}/>
            </View>
            <View style={styles.roleCopy}>
              <AppText variant="bodyLarge" weight="bold">{t("settings.joinTeam")}</AppText>
              <AppText variant="caption" muted>{t("settings.joinTeamBody")}</AppText>
            </View>
          </View>
          <View testID="profile-join-team-action">
            <Button label={t("settings.joinTeamAction")}
              icon={<Ionicons name="search-outline" size={19} color="#FFFFFF"/>}
              onPress={()=>router.push("/teams")}/>
          </View>
        </View>
      </>:null}
    </Card>

    <SectionHeader onLayout={y=>{sectionPositions.current.account=y;}} icon="person-circle-outline" title={t("settings.account")} rtl={isRTL}/>
    <Card style={styles.sectionCard}>
      {hasConfiguredDisplayName?<><InfoRow icon="person-outline" label={t("auth.displayName")} value={user?.displayName??""} rtl={isRTL}/><Divider/></>:null}
      {user?.username?<><InfoRow icon="at-outline" label={t("settings.username")} value={`@${user.username}`} rtl={isRTL} ltr/><Divider/></>:null}
      {user?.phone?<><InfoRow icon="call-outline" label={t("auth.phone")} value={user.phone} rtl={isRTL} ltr/><Divider/></>:null}
      {user?.email?<><InfoRow icon="mail-outline" label={t("profile.email")} value={user.email} rtl={isRTL} ltr/><Divider/></>:null}
      <InfoRow icon="id-card-outline" label={t("home.accountRole")} value={roles} rtl={isRTL}/>
      <Divider/>
      <ActionRow icon="create-outline" title={t("profile.accountEditTitle")} subtitle={t("profile.accountEditSubtitle")} rtl={isRTL} onPress={()=>router.push("/profile/account")}/>
    </Card>


    {/* A base normal account has no role dashboard to select. */}
    {dashboardChoices.length>0?<>
      <SectionHeader icon="grid-outline" title={t("rf1.dashboardMode")} rtl={isRTL}/>
      <Card style={styles.sectionCard}>
        <View style={{gap:spacing.sm}}>
          {dashboardChoices.map(choice=>
            <ActionRow key={choice} icon={dashboardIcons[choice]}
              title={t(("rf1.dashboardRole."+choice) as never)}
              subtitle={t("rf1.dashboardSelect")} rtl={isRTL}
              onPress={()=>{if(user)void setDashboardRole(user.id,choice).then(()=>router.push("/dashboard"));}}/>
          )}
        </View>
      </Card>
    </>:null}
    <SectionHeader onLayout={y=>{sectionPositions.current.preferences=y;}} icon="options-outline" title={t("settings.preferences")} rtl={isRTL}/>
    <Card style={styles.sectionCard}>
      <View style={{gap:spacing.md}}>
        <View style={[styles.settingLabelRow,direction]}>
          <IconBox name="language-outline"/>
          <View style={{flex:1,gap:2}}>
            <AppText weight="semibold">{t("settings.language")}</AppText>
            <AppText variant="caption" muted>{t("settings.languageBody")}</AppText>
          </View>
          <AppText variant="caption" weight="semibold" style={{color:colors.primary}} forceLtr>{language}</AppText>
        </View>
        <LanguagePicker/>
      </View>
      <Divider/>
      <ActionRow
        icon="notifications-outline"
        title={t("settings.notifications")}
        subtitle={t("settings.notificationsBody")}
        rtl={isRTL}
        onPress={()=>router.push("/notifications")}
      />
    </Card>

    <SectionHeader onLayout={y=>{sectionPositions.current.security=y;}} icon="shield-checkmark-outline" title={t("settings.security")} rtl={isRTL}/>
    <Card style={styles.sectionCard}>
      <ActionRow icon="key-outline" title={t("security.credentials")}
        subtitle={t("security.credentialsHelp")} rtl={isRTL}
        onPress={()=>router.push("/profile/credentials")}/>
      <Divider/>

      <View style={[styles.securityBanner,direction]}>
        <IconBox name="lock-closed-outline" positive/>
        <View style={{flex:1,gap:2}}>
          <AppText weight="semibold">{t("settings.sessionProtectedTitle")}</AppText>
          <AppText variant="caption" muted>{t("settings.sessionProtected")}</AppText>
        </View>
      </View>
      <Button
        label={t("settings.refreshSession")}
        onPress={()=>void refreshSession()}
        loading={refreshing}
        variant="secondary"
        icon={<Ionicons name="refresh-outline" size={19} color={colors.primary}/>}
      />
      {sessionResult?<AppText variant="caption" accessibilityLiveRegion="polite" muted>{sessionResult==="ok"?copy.refreshOk:copy.refreshDeferred}</AppText>:null}
    </Card>

    {admin?<Card style={styles.sectionCard}>
      <ActionRow icon="shield-outline" title={t("phase7.admin.title")} subtitle={t("phase7.admin.subtitle")} rtl={isRTL} onPress={()=>router.push("/admin")}/>
    </Card>:null}

    <SectionHeader icon="flash-outline" title={t("settings.quickAccess")} rtl={isRTL}/>
    <Card style={styles.sectionCard}>
      {owner?<>
        <ActionRow icon="time-outline" title={t("schedule.title")} subtitle={t("settings.ownerScheduleBody")} rtl={isRTL} onPress={()=>router.push("/schedule")}/>
        <Divider/>
        <ActionRow icon="card-outline" title={t("phase7.subscription.title")} subtitle={t("phase7.subscription.subtitle")} rtl={isRTL} onPress={()=>router.push("/owner/subscription")}/>
        <Divider/>
        <ActionRow icon="analytics-outline" title={t("phase7.analytics.title")} subtitle={t("phase7.analytics.subtitle")} rtl={isRTL} onPress={()=>router.push("/owner/analytics")}/>
        <Divider/>
        <ActionRow icon="trophy-outline" title={t("competition.ownerTitle")} subtitle={t("competition.ownerQuickAccessBody")} rtl={isRTL} onPress={()=>router.push("/owner/competitions")}/>
        <Divider/>
        <ActionRow icon="flag-outline" title={t("roles.venueRefereesTitle")} subtitle={t("roles.venueRefereesBody")} rtl={isRTL} onPress={()=>router.push("/owner/referees")}/>
        <Divider/>
        <ActionRow icon="business-outline" title={t("booking.venuesTitle")} subtitle={t("settings.playerVenuesBody")} rtl={isRTL} onPress={()=>router.push("/venues")}/>
        <Divider/>
        <ActionRow icon="calendar-outline" title={t("booking.myBookings")} subtitle={t("settings.playerBookingsBody")} rtl={isRTL} onPress={()=>router.push("/bookings")}/>
        <Divider/>
        <ActionRow icon="newspaper-outline" title={t("feed.title")} subtitle={t("settings.playerFeedBody")} rtl={isRTL} onPress={()=>router.push("/feed")}/>
      </>:<>
        <ActionRow icon="people-outline" title={t("teams.title")} subtitle={t("teams.quickAccessBody")} rtl={isRTL} onPress={()=>router.push("/teams")}/>
        <Divider/>
        <ActionRow icon="trophy-outline" title={t("competition.title")} subtitle={t("competition.quickAccessBody")} rtl={isRTL} onPress={()=>router.push("/competitions")}/>
        <Divider/>
        {/* Player profile belongs only to an assigned PLAYER account. Basic users
            such as shams must not be offered a role-only profile action. */}
        {user?.roles.includes("PLAYER")&&!user?.roles.includes("REFEREE")?<>
          <ActionRow icon="football-outline" title={t("teams.profileTitle")}
            subtitle={t("teams.profileSubtitle")} rtl={isRTL}
            onPress={()=>router.push("/profile/player")}/>
          <Divider/>
        </>:null}
        <ActionRow icon="business-outline" title={t("booking.venuesTitle")} subtitle={t("settings.playerVenuesBody")} rtl={isRTL} onPress={()=>router.push("/venues")}/>
        <Divider/>
        <ActionRow icon="calendar-outline" title={t("booking.myBookings")} subtitle={t("settings.playerBookingsBody")} rtl={isRTL} onPress={()=>router.push("/bookings")}/>
        <Divider/>
        <ActionRow icon="newspaper-outline" title={t("feed.title")} subtitle={t("settings.playerFeedBody")} rtl={isRTL} onPress={()=>router.push("/feed")}/>
      </>}
    </Card>

    <SectionHeader onLayout={y=>{sectionPositions.current.app=y;}} icon="information-circle-outline" title={t("settings.app")} rtl={isRTL}/>
    <Card style={styles.sectionCard}>
      <InfoRow icon="football-outline" label={t("settings.product")} value={t("common.appName")} rtl={isRTL}/>
      <Divider/>
      <InfoRow icon="globe-outline" label={t("settings.region")} value={t("settings.regionValue")} rtl={isRTL}/>
      <Divider/>
      <InfoRow icon="cloud-outline" label={t("home.connection")} value={networkLabel} rtl={isRTL}/>
      <Divider/>
      {!admin?<ActionRow icon="map-outline" title={t("offlineMaps.title")} subtitle={t("offlineMaps.description")} rtl={isRTL} onPress={()=>router.push("/venues/offline-maps")}/>:null}
      <ActionRow icon="help-buoy-outline" title={t("support.title")} subtitle={t("support.subtitle")} rtl={isRTL} onPress={()=>router.push("/support")}/>
      <Divider/>
      <ActionRow icon="shield-outline" title={copy.privacy} subtitle={copy.privacyBody} rtl={isRTL} onPress={()=>router.push("/profile/privacy")}/>
      {user&&!admin?<><Divider/><ActionRow icon="book-outline" title={copy.showGuide} subtitle={copy.guideBody} rtl={isRTL} onPress={()=>{void AsyncStorage.removeItem(homeGuideKey(user.id)).then(()=>router.navigate("/home")).catch(()=>Alert.alert(t("common.retry")));}}/></>:null}
    </Card>

    <Button
      testID="profile-sign-out"
      variant="danger"
      label={t("common.signOut")}
      loading={signingOut}
      onPress={()=>Alert.alert(t("settings.signOutTitle"),t("settings.signOutBody"),[{text:t("common.cancel"),style:"cancel"},{text:t("common.signOut"),style:"destructive",onPress:()=>{setSigningOut(true);void signOut().finally(()=>setSigningOut(false));}}])}
      style={styles.signOutButton}
    />
  </Screen>;
}

function RoleSelector({
  activeRoles,
  offers,
  language,
  emailVerified,
  refereeExclusive,
  rtl,
  t,
  onSelect,
}:{
  activeRoles:string[];
  offers:RoleSubscriptionOfferDto[]|null;
  language:import("@leaguekick/localization").LanguageCode;
  emailVerified:boolean;
  refereeExclusive:boolean;
  rtl:boolean;
  t:(key:any,params?:Record<string,string|number>)=>string;
  onSelect:(role:PaidRole)=>void;
}){
  const options:Array<{role:PaidRole;icon:IconName;body:any}>=[
    {role:"VENUE_OWNER",icon:"business-outline",body:"roles.ownerPaidBody"},
    {role:"TEAM_MANAGER",icon:"people-outline",body:"roles.teamOwnerPaidBody"},
    {role:"COMPETITION_ADMIN",icon:"trophy-outline",body:"roles.competitionAdminBody"},
  ];

  return <View style={styles.roleList}>
    {options.map((option,index)=>{
      const offer=offers?.find(o=>o.role===option.role);
      const active=offer?.status==="ACTIVE";
      const deadline=offer?.activeUntil?formatLocalDateTimeParts(offer.activeUntil,language):null;
      const locked=!emailVerified||refereeExclusive||(option.role==="COMPETITION_ADMIN"&&activeRoles.some(r=>r==="VENUE_STAFF"||r==="PLATFORM_ADMIN"));
      return <View key={option.role} testID={"phase84-plan-"+option.role} style={[styles.roleItem,locked&&styles.roleItemLocked]}>
        {index>0?<Divider/>:null}
        <View style={[styles.roleRow,{flexDirection:rtl?"row-reverse":"row"}]}>
          <IconBox name={option.icon} positive={active}/>
          <View style={styles.roleCopy}>
            <View style={[styles.roleTitleRow,{flexDirection:rtl?"row-reverse":"row"}]}>
              <AppText weight="semibold">{t(option.role==="COMPETITION_ADMIN"?"role.COMPETITION_ADMIN":option.role==="VENUE_OWNER"?"roles.venueOwner":"roles.teamOwner")}</AppText>
              {locked?<View style={styles.lockedBadge}>
                <Ionicons name="lock-closed-outline" size={13} color={colors.textMuted}/>
                <AppText variant="caption" weight="semibold" muted>{t("profile.subscriptionLocked")}</AppText>
              </View>:null}
              {offer?<View style={[styles.activeRoleBadge,{backgroundColor:active?"#E9F8EF":offer.status==="PENDING"?"#FFF3D8":colors.surfaceMuted}]}>
                <AppText variant="caption" weight="semibold" style={{color:active?colors.success:offer.status==="PENDING"?colors.warning:offer.status==="EXPIRED"?colors.danger:colors.textMuted}}>{t("roles.subscription."+offer.status)}</AppText>
              </View>:null}
            </View>
            <AppText variant="caption" muted>{t(option.body)}</AppText>
            <AppText variant="bodyLarge" weight="bold" style={{color:colors.primary}} forceLtr>{offer?offer.monthlyPriceAfn+" AFN / "+t("roles.month"):"—"}</AppText>
            {deadline&&(active||offer?.status==="EXPIRED")?<AppText variant="caption" muted>{t(active?"phase84.validUntil":"phase84.expiredOn")} · {deadline.date} · {deadline.time}</AppText>:null}
          </View>
        </View>
        <Button
          label={t(active?"roles.manageSubscription":offer?.status==="PENDING"?"roles.checkSubscription":offer?.status==="EXPIRED"?"phase67.renew":"roles.viewSubscription")}
          onPress={()=>onSelect(option.role)}
          disabled={locked}
          variant={active?"secondary":"primary"}
        />
      </View>;
    })}
  </View>;
}

function SectionHeader({icon,title,rtl,onLayout}:{icon:IconName;title:string;rtl:boolean;onLayout?:(y:number)=>void}){
  return <View onLayout={event=>onLayout?.(event.nativeEvent.layout.y)} style={[styles.sectionHeader,{flexDirection:rtl?"row-reverse":"row"}]}>
    <IconBox name={icon}/>
    <View style={{flex:1,minWidth:0}}>
      <AppText variant="bodyLarge" weight="bold">{title}</AppText>
    </View>
  </View>;
}

function ActionRow({icon,title,subtitle,rtl,onPress}:{icon:IconName;title:string;subtitle:string;rtl:boolean;onPress:()=>void}){
  return <Pressable
    accessibilityRole="button"
    accessibilityLabel={title}
    accessibilityHint={subtitle}
    onPress={onPress}
    style={({pressed})=>[
      styles.actionRow,
      {flexDirection:rtl?"row-reverse":"row"},
      pressed&&styles.actionPressed,
    ]}
  >
    <IconBox name={icon}/>
    <View style={{flex:1,gap:2}}>
      <AppText weight="semibold">{title}</AppText>
      <AppText variant="caption" muted>{subtitle}</AppText>
    </View>
    <Ionicons name={rtl?"chevron-back":"chevron-forward"} size={20} color={colors.textMuted}/>
  </Pressable>;
}

function InfoRow({icon,label,value,rtl,ltr=false}:{icon:IconName;label:string;value:string;rtl:boolean;ltr?:boolean}){
  return <View style={[styles.infoRow,{flexDirection:rtl?"row-reverse":"row"}]}>
    <IconBox name={icon}/>
    <View style={{flex:1,gap:2}}>
      <AppText variant="caption" muted>{label}</AppText>
      <AppText weight="semibold" forceLtr={ltr}>{value}</AppText>
    </View>
  </View>;
}

function IconBox({name,positive=false}:{name:IconName;positive?:boolean}){
  return <View style={[styles.iconBox,positive&&styles.iconBoxPositive]}>
    <Ionicons name={name} size={20} color={positive?colors.success:colors.primary}/>
  </View>;
}

function StatusBadge({icon,label,positive}:{icon:IconName;label:string;positive:boolean}){
  return <View style={styles.statusBadge}>
    <Ionicons name={icon} size={15} color={positive?"#CFF8DD":"#FFFFFF"}/>
    <AppText variant="caption" weight="semibold" style={{color:"#FFFFFF"}}>{label}</AppText>
  </View>;
}

function Divider(){
  return <View style={styles.divider}/>;
}

const styles=StyleSheet.create({
  profilePage:{paddingTop:spacing.lg,gap:spacing.md},
  hero:{
    backgroundColor:colors.primary,
    borderRadius:radius.lg,
    padding:spacing.lg,
    gap:spacing.md,
    shadowColor:colors.primary,
    shadowOpacity:0.2,
    shadowRadius:16,
    shadowOffset:{width:0,height:7},
    elevation:5,
  },
  heroTop:{
    alignItems:"center",
    gap:spacing.md,
  },
  avatarImage:{
    width:64,
    height:64,
    borderRadius:32,
    borderWidth:3,
    borderColor:"#BDD3FF",
    backgroundColor:"#FFFFFF",
  },
  avatar:{
    width:64,
    height:64,
    borderRadius:32,
    alignItems:"center",
    justifyContent:"center",
    backgroundColor:"#FFFFFF",
    borderWidth:3,
    borderColor:"#BDD3FF",
  },
  heroIdentity:{
    flex:1,
    minWidth:0,
    gap:3,
  },
  heroSubLabel:{color:"#DCE8FF"},
  heroEdit:{
    minHeight:36,paddingHorizontal:spacing.md,paddingVertical:spacing.xs,
    flexDirection:"row",alignItems:"center",gap:spacing.xs,
    borderRadius:radius.pill,backgroundColor:"rgba(255,255,255,0.17)",
    borderWidth:1,borderColor:"rgba(255,255,255,0.2)",
  },
  emailAttention:{
    gap:spacing.md,borderColor:"#F1CC78",backgroundColor:"#FFF9E9",
  },
  emailVerifiedCard:{
    gap:spacing.sm,borderColor:"#B8E2C5",backgroundColor:"#F1FBF5",
  },
  emailAttentionRow:{alignItems:"center",gap:spacing.sm},
  emailAttentionIcon:{width:46,height:46,backgroundColor:"#FFF0CD",
    borderRadius:radius.md,alignItems:"center",justifyContent:"center"},
  emailVerifiedIcon:{width:42,height:42,backgroundColor:"#DEF5E6",
    borderRadius:radius.md,alignItems:"center",justifyContent:"center"},
  emailChangeButton:{width:44,height:44,alignItems:"center",justifyContent:"center",
    borderRadius:radius.md,backgroundColor:colors.primarySoft},
  lockedRolesNotice:{
    backgroundColor:"#FFF9E9",borderRadius:radius.md,borderWidth:1,
    borderColor:"#F1D8A0",padding:spacing.md,gap:spacing.sm,
    marginBottom:spacing.sm,
  },
  lockedBadge:{minHeight:25,paddingHorizontal:spacing.sm,
    flexDirection:"row",alignItems:"center",gap:4,borderRadius:radius.pill,
    backgroundColor:colors.surfaceMuted},
  roleItemLocked:{opacity:0.7},
  heroBadges:{
    flexWrap:"wrap",
    gap:spacing.sm,
  },
  statusBadge:{
    minHeight:32,
    borderRadius:radius.pill,
    paddingHorizontal:spacing.md,
    flexDirection:"row",
    gap:spacing.xs,
    alignItems:"center",
    backgroundColor:"rgba(255,255,255,0.14)",
    borderWidth:1,
    borderColor:"rgba(255,255,255,0.18)",
  },
  sectionShortcutLabel:{fontSize:13,lineHeight:21},
  sectionHeader:{
    alignItems:"center",
    gap:spacing.sm,
    marginTop:spacing.sm,
  },
  sectionCard:{
    gap:0,
    padding:spacing.md,
  },
  subscriptionSummary:{gap:spacing.xs,padding:spacing.sm,backgroundColor:colors.surfaceMuted,borderRadius:radius.md},
  roleList:{gap:0},
  roleItem:{
    gap:spacing.sm,
    paddingVertical:spacing.xs,
  },
  roleRow:{
    alignItems:"center",
    gap:spacing.sm,
    paddingVertical:spacing.sm,
  },
  roleCopy:{
    flex:1,
    gap:2,
  },
  roleTitleRow:{
    alignItems:"center",
    gap:spacing.xs,
    flexWrap:"wrap",
  },
  joinTeamCallout:{
    gap:spacing.sm,
    padding:spacing.md,
    borderRadius:radius.md,
    borderWidth:1,
    borderColor:"#C9D9F2",
    backgroundColor:"#F0F5FF",
  },
  joinTeamIcon:{
    width:44,height:44,borderRadius:radius.md,
    backgroundColor:"#DFEAFE",
    alignItems:"center",justifyContent:"center",
  },
  joinTeamHint:{color:colors.warning},
  activeRoleBadge:{
    minHeight:24,
    paddingHorizontal:spacing.sm,
    borderRadius:radius.pill,
    backgroundColor:"#E9F8EF",
    flexDirection:"row",
    alignItems:"center",
    gap:4,
  },
  roleError:{
    color:colors.danger,
    marginTop:spacing.sm,
  },
  settingLabelRow:{
    alignItems:"center",
    gap:spacing.sm,
  },
  infoRow:{
    minHeight:58,
    alignItems:"center",
    gap:spacing.sm,
    paddingVertical:spacing.xs,
  },
  actionRow:{
    minHeight:66,
    alignItems:"center",
    gap:spacing.sm,
    paddingVertical:spacing.sm,
    borderRadius:radius.md,
  },
  actionPressed:{
    backgroundColor:colors.surfaceMuted,
  },
  iconBox:{
    width:40,
    height:40,
    borderRadius:radius.md,
    alignItems:"center",
    justifyContent:"center",
    backgroundColor:colors.primarySoft,
  },
  iconBoxPositive:{
    backgroundColor:"#E9F8EF",
  },
  divider:{
    height:1,
    backgroundColor:colors.border,
    marginVertical:spacing.xs,
    marginStart:52,
  },
  securityBanner:{
    alignItems:"center",
    gap:spacing.sm,
    paddingBottom:spacing.md,
  },
  signOutButton:{
    alignSelf:"center",
    minWidth:112,
    elevation:0,
    shadowOpacity:0,
  },
});

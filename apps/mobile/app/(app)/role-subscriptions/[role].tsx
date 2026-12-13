import {useConfirmationToast} from "../../../src/providers/ConfirmationToastProvider";
import {smartBack} from "../../../src/lib/smart-back";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, radius, spacing } from "@leaguekick/design-tokens";
import {roleSubscriptionOfferDtoSchema,type PaidRole,type RoleSubscriptionOfferDto} from "@leaguekick/contracts";
import { router, useLocalSearchParams,useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef,useState } from "react";
import { View } from "react-native";
import { ApiRequestError, authApi, teamApi, type TeamExtraSlot } from "../../../src/lib/api";
import { formatLocalDateTimeParts } from "../../../src/lib/date-time";
import { AppText } from "../../../src/components/ui/AppText";
import { Button } from "../../../src/components/ui/Button";
import {CompactActionHeader,CompactActionButton} from "../../../src/components/ui/CompactActionEditor";
import {useSmartBackGuard} from "../../../src/hooks/useSmartBackGuard";
import {selectedTeamBillingScope} from "../../../src/lib/team-manager-overview-destinations";
import { Card } from "../../../src/components/ui/Card";
import { DataLoadingState } from "../../../src/components/ui/DataLoadingState";
import { Screen } from "../../../src/components/ui/Screen";
import { TextField } from "../../../src/components/ui/TextField";
import { useAuth } from "../../../src/providers/AuthProvider";
import { useLocale } from "../../../src/providers/LocaleProvider";

type RoleSlug = "venue-owner" | "team-owner" | "competition-admin";

function roleFromSlug(slug: string | undefined): PaidRole | null {
  if (slug === "venue-owner") return "VENUE_OWNER";
  if (slug === "team-owner") return "TEAM_MANAGER";
  if (slug === "competition-admin") return "COMPETITION_ADMIN";
  return null;
}

export default function PaidRoleSubscriptionScreen(){
  const {role,returnTo,teamId}=useLocalSearchParams<{role:RoleSlug;returnTo?:string;teamId?:string}>();
  const {session}=useAuth();
  if(role==="team-owner"&&returnTo==="team-overview"&&typeof teamId==="string")return <TeamScope key={(session?.accessToken??"anonymous")+":"+teamId} teamId={teamId}/>;
  return <SubscriptionDetail key={(session?.user.id??"anonymous")+":"+role} rawRole={role} returnToCompetition={returnTo==="competition-admin"}/>;
}
/** Never infer selected-team ownership or renewal scope from route parameters. */
function TeamScope({teamId}:{teamId:string}){
 const {session}=useAuth(),{t}=useLocale();
 const token=session?.accessToken,userId=session?.user.id;
 const permitted=!!session?.user.roles.includes("TEAM_MANAGER");
 const [scope,setScope]=useState<{name:string;slot:TeamExtraSlot|null}|null>(null);
 const [loading,setLoading]=useState(true),[error,setError]=useState<string|null>(null),[retry,setRetry]=useState(0);
 useFocusEffect(useCallback(()=>{
   let active=true;setLoading(true);setError(null);setScope(null);
   if(!token||!permitted){setLoading(false);setError(t("tm94.managerOnly"));return()=>{active=false;};}
   void Promise.all([teamApi.mine(token),teamApi.capacity(token)]).then(([mine,capacity])=>{
     if(!active)return;
     const selected=selectedTeamBillingScope(userId,teamId,mine.teams,capacity.slots);
     if(!selected){setError(t("tm94.managerOnly"));return;}
     setScope(selected);
   }).catch(()=>{if(active)setError(t("roles.subscriptionLoadError"));}).finally(()=>{if(active)setLoading(false);});
   return()=>{active=false;};
 },[token,userId,teamId,permitted,retry,t]));
 if(loading||!scope||!token)return <Screen compact fixedContent={<CompactActionHeader title={t("tm1.subscription")} onClose={()=>smartBack()}/>}>
   {loading?<DataLoadingState variant="detail" minHeight={180}/>:<><AppText accessibilityRole="alert" muted>{error??t("roles.subscriptionLoadError")}</AppText>{permitted?<CompactActionButton variant="secondary" label={t("common.retry")} onPress={()=>setRetry(n=>n+1)}/>:null}</>}
 </Screen>;
 if(scope.slot)return <ExtraTeamSubscription key={scope.slot.id} name={scope.name} initialSlot={scope.slot} token={token}/>;
 return <SubscriptionDetail rawRole="team-owner" returnToCompetition={false} returnToTeam teamName={scope.name}/>;
}
function ExtraTeamSubscription({name,initialSlot,token}:{name:string;initialSlot:TeamExtraSlot;token:string}){
 const {t,isRTL,language}=useLocale(),{session}=useAuth();
 const [slot,setSlot]=useState(initialSlot),[reference,setReference]=useState("");
 const [busy,setBusy]=useState(false),[message,setMessage]=[null,useConfirmationToast()] as const,[error,setError]=useState<string|null>(null);
 const active=useRef(false),lock=useRef(false);
 useFocusEffect(useCallback(()=>{active.current=true;return()=>{active.current=false;};},[]));
 useSmartBackGuard(reference.trim().length>0,busy);
 const renewable=slot.status==="EXPIRED"||slot.status==="CANCELLED";
 const date=slot.activeUntil&&Number.isFinite(Date.parse(slot.activeUntil))?formatLocalDateTimeParts(slot.activeUntil,language):null;
 async function refresh(renew=false){
   if(!active.current||lock.current||!session?.user.roles.includes("TEAM_MANAGER")||session.user.id!==slot.userId)return;
   if(renew&&(!renewable||!reference.trim()||!session.user.emailVerified))return;
   lock.current=true;setBusy(true);setError(null);setMessage(null);
   try{
     if(renew){
       const result=await teamApi.requestSlot(token,reference.trim(),slot.id);
       if(!active.current)return;
       if(result.slot.id!==slot.id||result.slot.userId!==slot.userId)throw Error("Unexpected subscription response");
       setSlot(result.slot);setReference("");setMessage(t("tmBilling.requestSent"));
     }
     const capacity=await teamApi.capacity(token);
     if(!active.current)return;
     const current=capacity.slots.find(item=>item.id===slot.id&&item.userId===slot.userId&&item.teamId===initialSlot.teamId);
     if(!current)throw Error("Missing subscription");
     setSlot(current);
   }catch(cause){if(active.current)setError(cause instanceof ApiRequestError?cause.message:t(renew?"tmBilling.requestError":"roles.subscriptionLoadError"));}
   finally{lock.current=false;if(active.current)setBusy(false);}
 }
 return <Screen compact testID="phase94c-team-slot-subscription" fixedContent={<CompactActionHeader title={t("tm1.subscription")} busy={busy} onClose={()=>smartBack()}/>}>
   <Card style={{padding:10,gap:8}}>
     <AppText weight="semibold" style={{fontSize:15,lineHeight:20}}>{name}</AppText>
     <View style={{flexDirection:isRTL?"row-reverse":"row",alignItems:"baseline",gap:6,flexWrap:"wrap"}}>
       <AppText weight="bold" style={{fontSize:19,color:colors.primary}} forceLtr>{slot.monthlyPriceAfn} AFN</AppText><AppText muted variant="caption">{t("roles.perMonth")}</AppText>
     </View>
     <View style={{flexDirection:isRTL?"row-reverse":"row",alignItems:"center",justifyContent:"space-between",gap:6,flexWrap:"wrap"}}>
       <AppText variant="caption" muted>{t("tm8.selectedTeamStatus")}</AppText>
       <AppText weight="semibold" style={{color:slot.status==="ACTIVE"?colors.success:slot.status==="PENDING"?colors.warning:colors.text}}>{t(`roles.subscription.${slot.status}` as never)}</AppText>
     </View>
     <AppText variant="caption" muted>{t("tm8.selectedTeamExpiry")}: {date?date.date+" · "+date.time:"—"}</AppText>
   </Card>
   {error?<AppText accessibilityRole="alert" style={{color:colors.danger}}>{error}</AppText>:null}
   {message?<AppText accessibilityLiveRegion="polite" style={{color:colors.success}}>{message}</AppText>:null}
   {renewable?<Card style={{padding:10,gap:8}}>
     <AppText weight="semibold" style={{fontSize:14}}>{t("tmBilling.renew")}</AppText>
     <AppText variant="caption" muted>{t("tmBilling.approvalHint")}</AppText>
     <TextField compact forceLtr label={t("roles.paymentReference")} value={reference} onChangeText={setReference} maxLength={120} editable={!busy}/>
     {!session?.user.emailVerified?<AppText variant="caption" muted>{t("profile.roleUnlockHint")}</AppText>:null}
     <CompactActionButton label={t("tmBilling.renew")} loading={busy} disabled={!reference.trim()||!session?.user.emailVerified} onPress={()=>void refresh(true)}/>
   </Card>:<AppText muted variant="caption">{t(slot.status==="PENDING"?"roles.paymentPendingBody":"phase84.manualRenewal")}</AppText>}
   <CompactActionButton variant="secondary" label={t("roles.checkSubscription")} disabled={busy} onPress={()=>void refresh()}/>
 </Screen>;
}
function SubscriptionDetail({rawRole,returnToCompetition,returnToTeam=false,teamName}:{rawRole:RoleSlug|undefined;returnToCompetition:boolean;returnToTeam?:boolean;teamName?:string}){
  const role = roleFromSlug(rawRole);
  const { session, revalidate } = useAuth();
  const emailVerified=session?.user.emailVerified===true;
  const refereeExclusive=session?.user.roles.includes("REFEREE")??false;
  const competitionIneligible=role==="COMPETITION_ADMIN"&&(session?.user.roles.some(r=>r==="VENUE_STAFF"||r==="PLATFORM_ADMIN")??false);
  const { t, isRTL, language } = useLocale();
  const [offer, setOffer] = useState<RoleSubscriptionOfferDto | null>(null);
  const [paymentReference, setPaymentReference] = useState("");
  const [loading, setLoading] = useState(true);
  const [requesting, setRequesting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const showConfirmation=useConfirmationToast();

  const token=session?.accessToken;
  const [revision,setRevision]=useState(0);
  const mounted=useRef(true);
  const submitLock=useRef(false);
  const revalidateRef=useRef(revalidate);revalidateRef.current=revalidate;
  const roleAccessRef=useRef(session?.user.roles);roleAccessRef.current=session?.user.roles;
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  useFocusEffect(useCallback(()=>{
    if(!token||!role)return;
    const controller=new AbortController();
    setLoading(true);setOffer(null);setMessage(null);
    void authApi.roleSubscriptions(token,controller.signal).then(result=>{
      const next=roleSubscriptionOfferDtoSchema.array().parse(result.offers).find(item=>item.role===role);
      if(!next)throw Error("Missing subscription offer");
      if(!controller.signal.aborted){
        setOffer(next);
        if(next.status==="ACTIVE"&&!roleAccessRef.current?.includes(role))void revalidateRef.current();
      }
    }).catch(error=>{if(!controller.signal.aborted)setMessage(error instanceof ApiRequestError?error.message:t("roles.subscriptionLoadError"));})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[token,role,revision,t]));
  useEffect(()=>{if(!role)router.replace("/settings");},[role]);

  const capabilities = useMemo(() => {
    if(role==="COMPETITION_ADMIN")return ["roles.competitionCapabilityAssigned","roles.competitionCapabilityRegistrations","roles.competitionCapabilityFixtures","roles.competitionCapabilityResults"];
    if (role === "VENUE_OWNER") {
      return [
        "roles.venueCapabilityVenue",
        "roles.venueCapabilityCalendar",
        "roles.venueCapabilityMarketing",
        "roles.venueCapabilityCompetition",
        "roles.venueCapabilityAnalytics",
        "roles.venueCapabilityReferees",
      ];
    }
    return [
      "roles.teamCapabilityCreate",
      "roles.teamCapabilityPlayers",
      "roles.teamCapabilityRoster",
      "roles.teamCapabilityCompetition",
      "roles.teamCapabilityHistory",
    ];
  }, [role]);

  useSmartBackGuard(returnToTeam&&paymentReference.trim().length>0,returnToTeam&&(requesting||checking));
  if (!role) return null;

  const title = t(role==="COMPETITION_ADMIN"?"role.COMPETITION_ADMIN":role === "VENUE_OWNER" ? "roles.venueOwner" : "roles.teamOwner");
  const active = offer?.status === "ACTIVE";
  const pending = offer?.status === "PENDING";
  const price = offer?.monthlyPriceAfn??null;
  // The API sends UTC instants. Show an understandable Afghanistan-local deadline, never a raw timestamp.
  const validUntil = offer?.activeUntil && Number.isFinite(Date.parse(offer.activeUntil))
    ? formatLocalDateTimeParts(offer.activeUntil, language)
    : null;

  async function submit() {
    if(!session||!emailVerified||refereeExclusive||competitionIneligible||!offer)return;
    if(submitLock.current)return;
    submitLock.current=true;
    setRequesting(true);
    setMessage(null);
    try {
      const result = await authApi.requestRoleSubscription(session.accessToken, role!, {
        paymentReference: paymentReference.trim(),
        expectedMonthlyPriceAfn:offer.monthlyPriceAfn,
      });
      if(!mounted.current)return;
      setOffer(roleSubscriptionOfferDtoSchema.parse(result.offer));
      setPaymentReference("");
      showConfirmation(t("roles.paymentSubmitted"));
    } catch (error) {
      if(mounted.current){
        if(error instanceof ApiRequestError&&error.code==="SUBSCRIPTION_PRICE_CHANGED"){setOffer(null);setRevision(r=>r+1);}
        setMessage(error instanceof ApiRequestError ? error.message : t("roles.subscriptionRequestError"));
      }
    } finally {
      submitLock.current=false;if(mounted.current)setRequesting(false);
    }
  }

  async function checkStatus() {
    setChecking(true);
    try {
      await revalidate();
      if(mounted.current)setRevision(r=>r+1);
    } finally {
      if(mounted.current)setChecking(false);
    }
  }

  const compact=role==="TEAM_MANAGER";
  const compactCard=compact?{padding:10,gap:8}:{};
  const Action=compact?CompactActionButton:Button;
  const header=returnToTeam?<CompactActionHeader title={t("tm1.subscription")} busy={requesting||checking} onClose={()=>smartBack()}/>:undefined;
  if(loading)return <Screen showHeader={!returnToTeam} compact={compact} fixedContent={header}><DataLoadingState variant="detail" minHeight={compact?180:500}/></Screen>;

  return <Screen showHeader={!returnToTeam} compact={compact} fixedContent={header} testID="phase84-subscription-detail" style={{maxWidth:760}}>
    <View style={{ gap: spacing.xs }}>
      <AppText variant={compact?"bodyLarge":"title"} weight="bold">{teamName??title}</AppText>
      <AppText muted>{t(role==="COMPETITION_ADMIN"?"roles.competitionAdminBody":role === "VENUE_OWNER" ? "roles.venueOwnerPageBody" : "roles.teamOwnerPageBody")}</AppText>
    </View>

    <Card style={[styles.priceCard,compactCard]}>
      <View style={[styles.priceHeader, { flexDirection: isRTL ? "row-reverse" : "row" }]}>
        <View style={[styles.priceIcon,compact&&{width:32,height:32,borderRadius:8}]}>
          <Ionicons name={role==="COMPETITION_ADMIN"?"trophy-outline":role === "VENUE_OWNER" ? "business-outline" : "people-outline"} size={compact?18:28} color={colors.primary}/>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="bodyLarge" weight="bold">{title}</AppText>
          <AppText muted>{t("roles.monthlySubscription")}</AppText>
        </View>
      </View>
      <View style={[styles.priceRow, { flexDirection: isRTL ? "row-reverse" : "row" }]}>
        <AppText variant={compact?"bodyLarge":"title"} weight="bold" style={{ color: colors.primary }} forceLtr>{price===null?"—":price+" AFN"}</AppText>
        <AppText muted>{t("roles.perMonth")}</AppText>
      </View>
      {!offer?<AppText muted>{t("phase84.priceUnavailable")}</AppText>:null}
      {offer ? <View style={[styles.statusLine,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <AppText variant="caption" muted>{t("roles.subscriptionStatus")}</AppText>
        <AppText weight="bold" style={{ color: active ? colors.success : pending ? colors.warning : colors.text }}>
          {t(`roles.subscription.${offer.status}` as never)}
        </AppText>
      </View> : null}
      {validUntil && (active || offer?.status === "EXPIRED") ? <View style={[styles.validUntilCard,compact&&{padding:8,gap:4}]}>
        <AppText variant="bodyLarge" weight="semibold">
          {t(active ? "roles.accessEndsAt" : "roles.accessEndedAt")}
        </AppText>
        <AppText variant="bodyLarge" weight="bold">{validUntil.date}</AppText>
        <AppText variant="caption" weight="semibold">{validUntil.time}</AppText>
        <AppText variant="caption" muted>
          {t(active ? "roles.accessEndsHint" : "roles.accessEndedHint")}
        </AppText>
      </View> : null}
    </Card>

    {message ? <Card style={[styles.messageCard,compactCard]}>
      <AppText accessibilityRole="alert">{message}</AppText>
    </Card> : null}

    {!offer?<Action label={t("common.retry")} onPress={()=>setRevision(r=>r+1)} variant="secondary"/>:null}
    {!emailVerified?<Card style={[styles.lockedCard,compactCard]} testID="role-subscription-email-required">
      <View style={[styles.priceHeader,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <Ionicons name="lock-closed-outline" size={24} color={colors.warning}/>
        <View style={{flex:1,gap:spacing.xs}}>
          <AppText variant="bodyLarge" weight="bold">{t("profile.subscriptionLocked")}</AppText>
          <AppText muted>{t("profile.roleUnlockHint")}</AppText>
        </View>
      </View>
      <Action label={t("security.emailAdd")} variant="secondary"
        onPress={()=>router.push("/profile/email")}/>
    </Card>:null}
    {emailVerified&&refereeExclusive?<Card style={[styles.lockedCard,compactCard]}>
      <Ionicons name="lock-closed-outline" size={24} color={colors.warning}/>
      <AppText muted>{t("profile.refereeRoleRestriction")}</AppText>
    </Card>:null}
    {competitionIneligible?<Card style={[styles.lockedCard,compactCard]}><AppText muted>{t("roles.competitionAdminIneligible")}</AppText></Card>:null}
    {!loading && offer && price!==null && !active && !pending && emailVerified && !refereeExclusive && !competitionIneligible ? <Card style={[styles.subscribeCard,compactCard]}>
      <AppText variant="bodyLarge" weight="bold">{t("roles.subscribeTitle")}</AppText>
      <AppText muted>{t("roles.subscribeBody",{amount:price})}</AppText>
      <TextField
        compact={compact} label={t("roles.paymentReference")}
        value={paymentReference}
        onChangeText={setPaymentReference}
        maxLength={120}
        editable={!requesting}
        placeholder={t("roles.paymentReferencePlaceholder")}
        forceLtr
      />
      <AppText variant="caption" muted>{t("roles.manualPaymentNote")}</AppText>
      <Action
        label={t(offer.status==="EXPIRED"?"phase84.renewRequest":"roles.subscribeAfterPayment")}
        onPress={() => void submit()}
        loading={requesting}
      />
    </Card> : null}

    {pending ? <Card style={[styles.pendingCard,compactCard]}>
      <Ionicons name="time-outline" size={compact?18:28} color={colors.warning}/>
      <AppText variant="bodyLarge" weight="bold">{t("roles.paymentPendingTitle")}</AppText>
      <AppText muted>{t("roles.paymentPendingBody")}</AppText>
      <Action label={t("roles.checkSubscription")} onPress={() => void checkStatus()} loading={checking} variant="secondary"/>
    </Card> : null}

    {active ? <Card style={[styles.activeCard,compactCard]}>
      <Ionicons name="checkmark-circle-outline" size={compact?18:30} color={colors.success}/>
      <AppText variant="bodyLarge" weight="bold">{t("roles.subscriptionActiveTitle")}</AppText>
      <AppText muted>{t("roles.subscriptionActiveBody")}</AppText>
      <AppText muted>{t("phase84.manualRenewal")}</AppText>
      <Action label={t("roles.checkSubscription")} variant="secondary" onPress={()=>void checkStatus()} loading={checking}/>
      <Action
        label={t(role==="COMPETITION_ADMIN"?"phase78.workspace":role === "VENUE_OWNER" ? "roles.openVenueTools" : "roles.openTeamTools")}
        onPress={() => role==="COMPETITION_ADMIN"?(returnToCompetition&&router.canGoBack()?smartBack():router.replace("/competition-admin")):(returnToTeam?smartBack():router.replace(role === "VENUE_OWNER" ? "/owner/overview" : "/teams"))}
      />
    </Card> : null}

    <Card style={[styles.capabilityCard,compactCard]}>
      <AppText variant="bodyLarge" weight="bold">{t("roles.capabilitiesTitle")}</AppText>
      <AppText muted>{t("roles.capabilitiesBody")}</AppText>
      {capabilities.map((key) => <View key={key} style={[styles.capability, { flexDirection: isRTL ? "row-reverse" : "row" }]}>
        <View style={[styles.check,compact&&{width:22,height:22,borderRadius:6}]}><Ionicons name="checkmark" size={16} color={colors.success}/></View>
        <AppText style={{ flex: 1 }}>{t(key as never)}</AppText>
      </View>)}
    </Card>

    {!returnToTeam?<Action label={t("owner.back")} onPress={() => smartBack()} variant="ghost"/>:null}
  </Screen>;
}

const styles = {
  priceCard: { gap: spacing.md, borderColor: colors.primaryBorder },
  priceHeader: { alignItems: "center" as const, gap: spacing.md },
  priceIcon: { width: 54, height: 54, borderRadius: radius.md, alignItems: "center" as const, justifyContent: "center" as const, backgroundColor: colors.primarySoft },
  priceRow: { alignItems: "baseline" as const, gap: spacing.sm },
  statusLine: { gap: spacing.sm, flexWrap:"wrap" as const,alignItems:"center" as const,justifyContent:"space-between" as const },
  validUntilCard: { gap: spacing.xs, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.primarySoft },
  capabilityCard: { gap: spacing.md },
  capability: { alignItems: "center" as const, gap: spacing.sm },
  check: { width: 28, height: 28, borderRadius: 14, alignItems: "center" as const, justifyContent: "center" as const, backgroundColor: "#E9F8EF" },
  subscribeCard: { gap: spacing.md },
  pendingCard: { gap: spacing.md, backgroundColor: "#FFF9E8", borderColor: "#E8D39B" },
  activeCard: { gap: spacing.md, backgroundColor: "#EFFAF3", borderColor: "#B8E2C5" },
  messageCard: { backgroundColor: colors.surfaceMuted },
  lockedCard:{gap:spacing.md,backgroundColor:"#FFF9E9",borderColor:"#F1D8A0"},
};

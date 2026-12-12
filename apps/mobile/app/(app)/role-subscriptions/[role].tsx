import {smartBack} from "../../../src/lib/smart-back";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, radius, spacing } from "@leaguekick/design-tokens";
import {roleSubscriptionOfferDtoSchema,type PaidRole,type RoleSubscriptionOfferDto} from "@leaguekick/contracts";
import { router, useLocalSearchParams,useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef,useState } from "react";
import { View } from "react-native";
import { ApiRequestError, authApi } from "../../../src/lib/api";
import { formatLocalDateTimeParts } from "../../../src/lib/date-time";
import { AppText } from "../../../src/components/ui/AppText";
import { Button } from "../../../src/components/ui/Button";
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
  const {role,returnTo}=useLocalSearchParams<{role:RoleSlug;returnTo?:string}>();
  const {session}=useAuth();
  return <SubscriptionDetail key={(session?.user.id??"anonymous")+":"+role} rawRole={role} returnToCompetition={returnTo==="competition-admin"}/>;
}
function SubscriptionDetail({rawRole,returnToCompetition}:{rawRole:RoleSlug|undefined;returnToCompetition:boolean}){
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
      setMessage(t("roles.paymentSubmitted"));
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

  if(loading)return <Screen showHeader><DataLoadingState variant="detail" minHeight={500}/></Screen>;

  return <Screen showHeader testID="phase84-subscription-detail" style={{maxWidth:760}}>
    <View style={{ gap: spacing.xs }}>
      <AppText variant="title" weight="bold">{title}</AppText>
      <AppText muted>{t(role==="COMPETITION_ADMIN"?"roles.competitionAdminBody":role === "VENUE_OWNER" ? "roles.venueOwnerPageBody" : "roles.teamOwnerPageBody")}</AppText>
    </View>

    <Card style={styles.priceCard}>
      <View style={[styles.priceHeader, { flexDirection: isRTL ? "row-reverse" : "row" }]}>
        <View style={styles.priceIcon}>
          <Ionicons name={role==="COMPETITION_ADMIN"?"trophy-outline":role === "VENUE_OWNER" ? "business-outline" : "people-outline"} size={28} color={colors.primary}/>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="bodyLarge" weight="bold">{title}</AppText>
          <AppText muted>{t("roles.monthlySubscription")}</AppText>
        </View>
      </View>
      <View style={[styles.priceRow, { flexDirection: isRTL ? "row-reverse" : "row" }]}>
        <AppText variant="title" weight="bold" style={{ color: colors.primary }} forceLtr>{price===null?"—":price+" AFN"}</AppText>
        <AppText muted>{t("roles.perMonth")}</AppText>
      </View>
      {!offer?<AppText muted>{t("phase84.priceUnavailable")}</AppText>:null}
      {offer ? <View style={[styles.statusLine,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <AppText variant="caption" muted>{t("roles.subscriptionStatus")}</AppText>
        <AppText weight="bold" style={{ color: active ? colors.success : pending ? colors.warning : colors.text }}>
          {t(`roles.subscription.${offer.status}` as never)}
        </AppText>
      </View> : null}
      {validUntil && (active || offer?.status === "EXPIRED") ? <View style={styles.validUntilCard}>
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

    {message ? <Card style={styles.messageCard}>
      <AppText accessibilityRole="alert">{message}</AppText>
    </Card> : null}

    {!offer?<Button label={t("common.retry")} onPress={()=>setRevision(r=>r+1)} variant="secondary"/>:null}
    {!emailVerified?<Card style={styles.lockedCard} testID="role-subscription-email-required">
      <View style={[styles.priceHeader,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <Ionicons name="lock-closed-outline" size={24} color={colors.warning}/>
        <View style={{flex:1,gap:spacing.xs}}>
          <AppText variant="bodyLarge" weight="bold">{t("profile.subscriptionLocked")}</AppText>
          <AppText muted>{t("profile.roleUnlockHint")}</AppText>
        </View>
      </View>
      <Button label={t("security.emailAdd")} variant="secondary"
        onPress={()=>router.push("/profile/email")}/>
    </Card>:null}
    {emailVerified&&refereeExclusive?<Card style={styles.lockedCard}>
      <Ionicons name="lock-closed-outline" size={24} color={colors.warning}/>
      <AppText muted>{t("profile.refereeRoleRestriction")}</AppText>
    </Card>:null}
    {competitionIneligible?<Card style={styles.lockedCard}><AppText muted>{t("roles.competitionAdminIneligible")}</AppText></Card>:null}
    {!loading && offer && price!==null && !active && !pending && emailVerified && !refereeExclusive && !competitionIneligible ? <Card style={styles.subscribeCard}>
      <AppText variant="bodyLarge" weight="bold">{t("roles.subscribeTitle")}</AppText>
      <AppText muted>{t("roles.subscribeBody",{amount:price})}</AppText>
      <TextField
        label={t("roles.paymentReference")}
        value={paymentReference}
        onChangeText={setPaymentReference}
        maxLength={120}
        editable={!requesting}
        placeholder={t("roles.paymentReferencePlaceholder")}
        forceLtr
      />
      <AppText variant="caption" muted>{t("roles.manualPaymentNote")}</AppText>
      <Button
        label={t(offer.status==="EXPIRED"?"phase84.renewRequest":"roles.subscribeAfterPayment")}
        onPress={() => void submit()}
        loading={requesting}
      />
    </Card> : null}

    {pending ? <Card style={styles.pendingCard}>
      <Ionicons name="time-outline" size={28} color={colors.warning}/>
      <AppText variant="bodyLarge" weight="bold">{t("roles.paymentPendingTitle")}</AppText>
      <AppText muted>{t("roles.paymentPendingBody")}</AppText>
      <Button label={t("roles.checkSubscription")} onPress={() => void checkStatus()} loading={checking} variant="secondary"/>
    </Card> : null}

    {active ? <Card style={styles.activeCard}>
      <Ionicons name="checkmark-circle-outline" size={30} color={colors.success}/>
      <AppText variant="bodyLarge" weight="bold">{t("roles.subscriptionActiveTitle")}</AppText>
      <AppText muted>{t("roles.subscriptionActiveBody")}</AppText>
      <AppText muted>{t("phase84.manualRenewal")}</AppText>
      <Button label={t("roles.checkSubscription")} variant="secondary" onPress={()=>void checkStatus()} loading={checking}/>
      <Button
        label={t(role==="COMPETITION_ADMIN"?"phase78.workspace":role === "VENUE_OWNER" ? "roles.openVenueTools" : "roles.openTeamTools")}
        onPress={() => role==="COMPETITION_ADMIN"?(returnToCompetition&&router.canGoBack()?smartBack():router.replace("/competition-admin")):router.replace(role === "VENUE_OWNER" ? "/owner/overview" : "/teams")}
      />
    </Card> : null}

    <Card style={styles.capabilityCard}>
      <AppText variant="bodyLarge" weight="bold">{t("roles.capabilitiesTitle")}</AppText>
      <AppText muted>{t("roles.capabilitiesBody")}</AppText>
      {capabilities.map((key) => <View key={key} style={[styles.capability, { flexDirection: isRTL ? "row-reverse" : "row" }]}>
        <View style={styles.check}><Ionicons name="checkmark" size={16} color={colors.success}/></View>
        <AppText style={{ flex: 1 }}>{t(key as never)}</AppText>
      </View>)}
    </Card>

    <Button label={t("owner.back")} onPress={() => smartBack()} variant="ghost"/>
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

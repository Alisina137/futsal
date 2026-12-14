import {isPlatformAdminWorkspaceAllowed} from "../../../src/lib/web-platform-access";
import {Redirect} from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, radius, spacing } from "@leaguekick/design-tokens";
import type {
  AdminAuditLogDto,
  AdminAnalyticsResponse,
  AdminAnalyticsDays,
  AdminUserDto,
  AdminUserDirectoryFilter,
  AdminVenueDto,
  PlatformSettingsDto,
  SubscriptionPaymentDto,
} from "@leaguekick/contracts";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { styles } from "../../../src/components/admin/AdminStyles";
import { adminNavItems, type SectionKey } from "../../../src/components/admin/admin-navigation";
import { adminPhase4Label } from "../../../src/components/admin/admin-phase4-labels";
import { AdminSidebar } from "../../../src/components/admin/AdminSidebar";
import { AdminConfirmModal } from "../../../src/components/admin/AdminConfirmModal";
import { DashboardSection } from "../../../src/components/admin/AdminDashboardSection";
import {AdminAnalyticsSection} from "../../../src/components/admin/AdminAnalyticsSection";
import { VenuesSection } from "../../../src/components/admin/AdminDirectorySections";
import { AdminOperationsPhase4Section } from "../../../src/components/admin/AdminOperationsPhase4Section";
import {AdminTrustPhase6Section} from "../../../src/components/admin/AdminTrustPhase6Section";
import { AdminUsersPhase3Section } from "../../../src/components/admin/AdminUsersPhase3Section";
import { SubscriptionsSection } from "../../../src/components/admin/AdminBillingSection";
import { AdminBillingPhase5Section } from "../../../src/components/admin/AdminBillingPhase5Section";
import {AdminConfigurationPhase7Section} from "../../../src/components/admin/AdminConfigurationPhase7Section";
import {AdminGovernancePhase7Section} from "../../../src/components/admin/AdminGovernancePhase7Section";
import { ConfigurationSection, SupportSection, ModerationSection, AuditSection } from "../../../src/components/admin/AdminOperationsSections";

import { ManualTeamsAdminSection } from "../../../src/components/admin/ManualTeamsAdminSection";
import {TeamSlotsAdminSection} from "../../../src/components/admin/TeamSlotsAdminSection";
import {SafeAreaView} from "react-native-safe-area-context";
import { Platform, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { adminApi, ApiRequestError } from "../../../src/lib/api";
import { AppText } from "../../../src/components/ui/AppText";
import { Button } from "../../../src/components/ui/Button";
import { Card } from "../../../src/components/ui/Card";
import { DataLoadingState } from "../../../src/components/ui/DataLoadingState";
import { TextField } from "../../../src/components/ui/TextField";
import { useAuth } from "../../../src/providers/AuthProvider";
import { useLocale } from "../../../src/providers/LocaleProvider";

export default function AdminScreen(){
  const {session}=useAuth();
  if(Platform.OS!=="web")return <Redirect href="/home"/>;
  if(!session)return <Redirect href="/login"/>;
  if(!isPlatformAdminWorkspaceAllowed(Platform.OS,session))return <Redirect href="/dashboard"/>;
  return <SafeAreaView style={{flex:1,backgroundColor:colors.background}} edges={["top","left","right","bottom"]}><AdminWorkspace key={(session?.user.id??"signed-out")+":"+(session?.accessToken??"signed-out")+":"+(session?.user.roles.includes("PLATFORM_ADMIN")??false)}/></SafeAreaView>;
}

function AdminWorkspace() {
  const { session, signOut } = useAuth();
  const { t, isRTL, language } = useLocale();
  const { width,fontScale } = useWindowDimensions();
  const desktop = width >= 980*Math.max(1,fontScale);
  const token = session?.accessToken;
  const isAdmin = isPlatformAdminWorkspaceAllowed(Platform.OS,session);
  // Opening the admin navigation always focuses its first section.
  const [section,setSection]=useState<SectionKey>("dashboard");

  const [analytics,setAnalytics]=useState<AdminAnalyticsResponse|null>(null);
  const [analyticsDays,setAnalyticsDays]=useState<AdminAnalyticsDays>(30);
  const [users, setUsers] = useState<AdminUserDto[]>([]);
  const [duplicates, setDuplicates] = useState<AdminVenueDto[][]>([]);
  const [audit, setAudit] = useState<AdminAuditLogDto[]>([]);
  const [settings, setSettings] = useState<PlatformSettingsDto | null>(null);
  const [payments, setPayments] = useState<SubscriptionPaymentDto[]>([]);
  const [paymentVenueId, setPaymentVenueId] = useState("");

  const [query, setQuery] = useState("");
  const [queryDraft,setQueryDraft]=useState("");
  const [page,setPage]=useState(1);
  const [sort,setSort]=useState<"newest"|"oldest">("newest");
  const [userTotal,setUserTotal]=useState(0);
  const [statusFilter,setStatusFilter]=useState<NonNullable<AdminUserDirectoryFilter["status"]>|"ALL">("ALL");
  const [roleFilter,setRoleFilter]=useState<NonNullable<AdminUserDirectoryFilter["role"]>|"ALL">("ALL");
  const [cityFilter,setCityFilter]=useState("");
  const [selectedUserId,setSelectedUserId]=useState<string|null>(null);
  const [venueTotal,setVenueTotal]=useState(0);
  const loadSequence=useRef(0);
  const abortController=useRef<AbortController|null>(null);
  const [reason, setReason] = useState("");
  const [months, setMonths] = useState("1");
  const [amountAfn, setAmountAfn] = useState("1000");
  const [paymentRef, setPaymentRef] = useState("");
  const [trialHours, setTrialHours] = useState("72");
  const [monthly, setMonthly] = useState("1000");
  const [annual, setAnnual] = useState("12000");
  const [configTrialHours, setConfigTrialHours] = useState("72");
  const [supportTargetType, setSupportTargetType] = useState<"USER" | "VENUE">("VENUE");
  const [supportTargetId, setSupportTargetId] = useState("");
  const [supportNote, setSupportNote] = useState("");
  const [postId, setPostId] = useState("");
  const [promotionId, setPromotionId] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [verifiedSectionKey,setVerifiedSectionKey]=useState<string|null>(null);
  const parentDataSection=section==="dashboard"||section==="analytics"||section==="users";
  const sectionKey=JSON.stringify([token,section,query,page,sort,analyticsDays,statusFilter,roleFilter,cityFilter]);
  const [message, setMessage] = useState<string | null>(null);
  const [operationRefresh,setOperationRefresh]=useState(0);
  const [manualRefresh,setManualRefresh]=useState(0);
  const scrollRef=useRef<ScrollView>(null);
  const actionLock=useRef(false);
  const currentToken=useRef(token);currentToken.current=token;
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const [loadIssues, setLoadIssues] = useState<string[]>([]);
  const [pending,setPending]=useState<{
    task:()=>Promise<unknown>;success:string;refresh:boolean;target:string;reason:string;token:string;
  }|null>(null);
  const [confirmError,setConfirmError]=useState<string|null>(null);

  const load=useCallback(async()=>{
    if(!token||!isAdmin)return;
    const serial=++loadSequence.current;
    abortController.current?.abort();
    const controller=new AbortController();
    abortController.current=controller;
    setLoading(parentDataSection);setLoadIssues([]);
    const failures:string[]=[];
    const describeFailure=(name:string,e:unknown)=>
      e instanceof ApiRequestError?`${name}: ${e.code}${e.status?" HTTP "+e.status:""}`
      :`${name}: UNKNOWN_ERROR`;
    const loadPart=async<T,>(name:string,task:()=>Promise<T>,apply:(data:T)=>void)=>{
      try{
        const data=await task();
        if(serial===loadSequence.current)apply(data);
      }catch(e){
        if(serial===loadSequence.current&&!controller.signal.aborted)
          failures.push(describeFailure(name,e));
      }
    };
    // Demand-load the selected section only. A user search must not refetch
    // audits, settings, billing or dashboard metrics.
    if(section==="dashboard"||section==="analytics"){
      setAnalytics(null); // never show last period metrics after a failed period change
      await loadPart("analytics",()=>adminApi.analytics(token,analyticsDays,controller.signal),setAnalytics);
    }
    else if(section==="users"){
      setUsers([]);setUserTotal(0);
      await loadPart("users",
      ()=>adminApi.usersPage(token,query,page,25,controller.signal,sort,{status:statusFilter==="ALL"?undefined:statusFilter,role:roleFilter==="ALL"?undefined:roleFilter,city:cityFilter||undefined}),data=>{
        setUsers(data.users);setUserTotal(data.total);
      });
    }
    else if(section==="venues"||section==="teams"||section==="competitions"||
      section==="referees"||section==="reservations"||section==="cases"||
      section==="moderation"||section==="reports"||section==="support"||
      section==="announcements"||section==="deliveries"){
      // Phase 4 child screens own cancellable, filter-scoped loads; do not double-fetch.
    }
    else if(section==="subscriptions"){
      setPayments([]);setPaymentVenueId("");
      // Phase 60: child subscription directories load bounded server pages.
    }
    else if(section==="configuration"||section==="audit"||section==="readiness"){
      // Phase 7 child views independently own stale-safe, paginated reads.
    }
    if(serial===loadSequence.current){
      setLoadIssues(failures);setVerifiedSectionKey(sectionKey);
      setLoading(false);
    }
  },[isAdmin,token,section,query,page,sort,analyticsDays,statusFilter,roleFilter,cityFilter,parentDataSection,sectionKey]);

  useEffect(()=>{
    void load();
    return()=>{loadSequence.current++;abortController.current?.abort();};
  },[load]);

  function submitSearch(){
    const next=queryDraft.trim();
    setPage(1);
    if(next===query&&page===1)void load();else setQuery(next);
  }
  function updateSort(next:"newest"|"oldest"){
    setPage(1);setSort(next);
  }
  function selectSection(next:SectionKey){
    if(actionLock.current)return;
    setPending(null);setConfirmError(null);setReason("");
    scrollRef.current?.scrollTo({y:0,animated:false});
    setSection(next);setPage(1);setQuery("");setQueryDraft("");setSort("newest");
    setStatusFilter("ALL");setRoleFilter("ALL");setCityFilter("");setSelectedUserId(null);
    setMessage(null);
  }

  async function action(task:()=>Promise<unknown>,success:string,refresh=true,target?:string){
    if(!isAdmin||!token||actionLock.current||busy||pending)return;
    if(!refresh){
      // Read-only payment-history inspection does not need a confirmation.
      actionLock.current=true;setBusy(true);setMessage(null);
      try{await task();setMessage(success);}catch{setMessage(t("phase7.admin.actionError"));}
      finally{actionLock.current=false;if(mounted.current)setBusy(false);}
      return;
    }
    setConfirmError(null);
    setPending({task,success,refresh,target:target??sectionTitle+" · "+success,reason,token});
  }

  async function confirmPending(){
    if(!pending||busy||actionLock.current)return;
    if(!isAdmin||!token||pending.token!==currentToken.current){setPending(null);setConfirmError(null);return;}
    actionLock.current=true;setBusy(true);setConfirmError(null);
    try{
      await pending.task();
      if(!mounted.current)return;
      setPending(null);
      setMessage(pending.success);
      setOperationRefresh(current=>current+1);
      if(pending.refresh&&!["subscriptions","venues","teams","competitions","referees","reservations","cases",
        "moderation","reports","support","announcements","deliveries"].includes(section))
        await load();
    }catch(e){
      setConfirmError(e instanceof ApiRequestError?e.message:t("phase7.admin.actionError"));
    }finally{actionLock.current=false;if(mounted.current)setBusy(false);}
  }


  if (!isAdmin) {
    return <View style={styles.deniedPage}>
      <View style={styles.deniedCard}>
        <View style={styles.deniedIcon}><Ionicons name="shield-outline" size={34} color={colors.danger}/></View>
        <AppText variant="title" weight="bold">{t("phase7.admin.title")}</AppText>
        <AppText muted style={{ textAlign: "center" }}>{t("phase7.admin.denied")}</AppText>
        <Button label={t("common.signOut")} variant="danger" onPress={() => void signOut()} />
      </View>
    </View>;
  }

  const sectionTitle = adminPhase4Label(section,language) ??
    t((adminNavItems.find((item) => item.key === section)?.labelKey ?? "phase7.admin.dashboard") as never);

  return <View style={[styles.adminRoot, { flexDirection: desktop ? (isRTL ? "row-reverse" : "row") : "column" }]}>
    <AdminSidebar
      desktop={desktop}
      isRTL={isRTL}
      section={section}
      onSelect={selectSection}
      displayName={session?.user.displayName ?? session?.user.username ?? ""}
      username={session?.user.username ?? ""}
      onSignOut={() => void signOut()}
      t={t}
    />

    <View style={styles.workspace}>
      <View testID="phase79-admin-web-workspace" style={[styles.topbar, { flexDirection:desktop?(isRTL?"row-reverse":"row"):"column", alignItems:desktop?"center":"stretch" }]}>
        <View style={styles.topbarCopy}>
          <View style={[styles.adminBreadcrumb,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <AppText variant="caption" muted>Futsal Admin</AppText>
            <Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={14} color={colors.textMuted}/>
            <AppText variant="caption" weight="semibold" style={{color:colors.primary}}>{sectionTitle}</AppText>
          </View>
          <AppText variant="title" weight="bold">{sectionTitle}</AppText>
          <AppText muted>{t("phase7.admin.subtitle")}</AppText>
        </View>
        <View style={[styles.topbarActions, { flexDirection: isRTL ? "row-reverse" : "row" }]}>
          <View style={styles.adminBadge}>
            <Ionicons name="shield-checkmark" size={16} color={colors.success}/>
            <AppText variant="caption" weight="bold" style={{ color: colors.success }}>PLATFORM_ADMIN</AppText>
          </View>
          <Button label={t("common.retry")} onPress={() => {if(actionLock.current||pending)return;setManualRefresh(n=>n+1);void load();}} loading={loading} variant="secondary" />
          {!desktop?<Button label={t("common.signOut")} onPress={()=>void signOut()} variant="secondary" />:null}
        </View>
      </View>

      <ScrollView ref={scrollRef} style={styles.scroll} contentContainerStyle={[styles.content,!desktop&&{paddingHorizontal:spacing.md}]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        {message ? <View accessibilityLiveRegion="polite" style={[styles.notice, message === t("phase7.admin.actionError") ? styles.noticeError : styles.noticeSuccess]}>
          <Ionicons name={message === t("phase7.admin.actionError") ? "alert-circle-outline" : "checkmark-circle-outline"} size={18} color={message === t("phase7.admin.actionError") ? colors.danger : colors.success}/>
          <AppText weight="medium" style={{flex:1,minWidth:0, color: message === t("phase7.admin.actionError") ? colors.danger : colors.success }}>{message}</AppText>
        </View> : null}

        {loadIssues.length > 0 ? <View style={[styles.notice, styles.noticeWarning]}>
          <Ionicons name="warning-outline" size={18} color={colors.warning}/>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText weight="semibold" style={{ color: colors.warning }}>{t("phase7.admin.loadError")}</AppText>
            <AppText variant="caption" forceLtr style={{ color: colors.warning }}>{loadIssues.join(" · ")}</AppText>
          </View>
        </View> : null}

        {parentDataSection&&(loading||verifiedSectionKey!==sectionKey)?<DataLoadingState variant={section==="dashboard"?"dashboard":"list"} minHeight={360}/>:<Fragment key={manualRefresh}>
          {section === "dashboard" ? <DashboardSection data={analytics} days={analyticsDays} onDays={setAnalyticsDays} setSection={selectSection} /> : null}
          {section === "analytics" ? <AdminAnalyticsSection data={analytics} days={analyticsDays} onDays={setAnalyticsDays}/> : null}
          {section === "users" ? <AdminUsersPhase3Section users={users} query={queryDraft} setQuery={setQueryDraft} page={page} total={userTotal} onPage={setPage} sort={sort} onSort={updateSort} reason={reason} setReason={setReason} loading={loading} busy={busy} reload={submitSearch} action={action} token={token!} t={t} isRTL={isRTL}
            statusFilter={statusFilter} onStatusFilter={value=>{setStatusFilter(value);setPage(1);setSelectedUserId(null);}}
            roleFilter={roleFilter} onRoleFilter={value=>{setRoleFilter(value);setPage(1);setSelectedUserId(null);}}
            cityFilter={cityFilter} onCityFilter={value=>{setCityFilter(value);setPage(1);setSelectedUserId(null);}}
            selectedUserId={selectedUserId} onSelectedUserId={setSelectedUserId}/> : null}
          {section === "manualTeams" ? <ManualTeamsAdminSection /> : null}
          {section === "venues" ? <AdminOperationsPhase4Section key="VENUE" kind="VENUE" token={token!}
            reason={reason} setReason={setReason} busy={busy} action={action}
            refreshVersion={operationRefresh}/> : null}
          {section === "teams" ? <AdminOperationsPhase4Section key="TEAM" kind="TEAM" token={token!}
            reason={reason} setReason={setReason} busy={busy} action={action}
            refreshVersion={operationRefresh}/> : null}
          {section === "competitions" ? <AdminOperationsPhase4Section key="COMPETITION" kind="COMPETITION" token={token!}
            reason={reason} setReason={setReason} busy={busy} action={action}
            refreshVersion={operationRefresh}/> : null}
          {section === "referees" ? <AdminOperationsPhase4Section key="REFEREE" kind="REFEREE" token={token!}
            reason={reason} setReason={setReason} busy={busy} action={action}
            refreshVersion={operationRefresh}/> : null}
          {section === "reservations" ? <AdminOperationsPhase4Section key="RESERVATION" kind="RESERVATION" token={token!}
            reason={reason} setReason={setReason} busy={busy} action={action}
            refreshVersion={operationRefresh}/> : null}
          {section === "cases" ? <AdminOperationsPhase4Section key="CASE" kind="CASE" token={token!}
            reason={reason} setReason={setReason} busy={busy} action={action}
            refreshVersion={operationRefresh}/> : null}
          {section === "subscriptions" ? <AdminBillingPhase5Section token={token!}
            reason={reason} setReason={setReason} busy={busy} action={action}
            refreshVersion={operationRefresh}/> : null}
          {section === "subscriptions" ? <SubscriptionsSection payments={payments} paymentVenueId={paymentVenueId} setPayments={setPayments} setPaymentVenueId={setPaymentVenueId} months={months} setMonths={setMonths} amountAfn={amountAfn} setAmountAfn={setAmountAfn} paymentRef={paymentRef} setPaymentRef={setPaymentRef} trialHours={trialHours} setTrialHours={setTrialHours} reason={reason} setReason={setReason} busy={busy} action={action} token={token!} t={t} isRTL={isRTL} refreshVersion={operationRefresh} /> : null}
          {section === "subscriptions" && token ? <TeamSlotsAdminSection token={token} refreshVersion={operationRefresh} onChanged={()=>setOperationRefresh(v=>v+1)}/> : null}
          {section === "configuration" ? <AdminConfigurationPhase7Section token={token!}
            reason={reason} setReason={setReason} busy={busy} action={action}
            refreshVersion={operationRefresh}/> : null}
          {(["moderation","reports","support","announcements","deliveries"] as const)
            .filter(mode=>section===mode).map(mode=><AdminTrustPhase6Section key={mode}
              mode={mode} token={token!} reason={reason} setReason={setReason}
              busy={busy} action={action} refreshVersion={operationRefresh}/>)}
          {section === "audit" ? <AdminGovernancePhase7Section key="audit" mode="audit" token={token!}/> : null}
          {section === "readiness" ? <AdminGovernancePhase7Section key="readiness" mode="readiness" token={token!}/> : null}
        </Fragment>}
      </ScrollView>
      <AdminConfirmModal visible={pending!==null} target={pending?.target??""}
        reason={pending?.reason??""} busy={busy} error={confirmError}
        onCancel={()=>{if(!busy){setPending(null);setConfirmError(null);}}}
        onConfirm={()=>void confirmPending()}/>
    </View>
  </View>;
}

import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,spacing} from "@leaguekick/design-tokens";
import {Redirect,router} from "expo-router";
import {useEffect,useState} from "react";
import {readDashboardRole,type DashboardRole} from "../../src/lib/dashboard-role";
import {Platform,View} from "react-native";
import {AppText} from "../../src/components/ui/AppText";
import {Button} from "../../src/components/ui/Button";
import {Card} from "../../src/components/ui/Card";
import {Screen} from "../../src/components/ui/Screen";
import {DataLoadingState} from "../../src/components/ui/DataLoadingState";
import {staffApi} from "../../src/lib/api";
import {staffAccessSchema,type StaffAccess} from "@leaguekick/contracts";
import {useAuth} from "../../src/providers/AuthProvider";
import {useLocale} from "../../src/providers/LocaleProvider";
import {TeamManagerDashboard} from "../../src/components/team-manager/TeamManagerDashboard";
import {PlayerDashboard} from "../../src/components/player/PlayerDashboard";
import {RefereeDashboard} from "../../src/components/referee/RefereeDashboard";

export default function DashboardScreen(){
  return Platform.OS==="web"?<WebManagementDashboard/>:<NativeDashboardScreen/>;
}
function NativeDashboardScreen(){
  const {session}=useAuth(),{t}=useLocale();
  const roles=session?.user.roles??[];
  const [preferred,setPreferred]=useState<DashboardRole|null>(null);
  const [ready,setReady]=useState(false);
  const userId=session?.user.id;
  useEffect(()=>{
    let active=true;
    setReady(false);setPreferred(null);
    if(!userId){setReady(true);return()=>{active=false;};}
    void readDashboardRole(userId).then(value=>{if(active)setPreferred(value);})
      .finally(()=>{if(active)setReady(true);});
    return()=>{active=false;};
  },[userId]);
  if(roles.includes("VENUE_STAFF"))return <StaffAccessDashboard key={userId??"staff"}/>;
  if(!ready)return <Screen showHeader><DataLoadingState variant="dashboard"/></Screen>;
  // Native sessions must never select platform administration, including stale preferences.
  if(roles.includes("PLATFORM_ADMIN"))return <Redirect href="/home"/>;
  // Referee access is exclusive: a previously saved PLAYER preference must
  // never re-enable the Player dashboard after a venue appoints a referee.
  if(roles.includes("REFEREE"))return <RefereeDashboard/>;
  // The hamburger still has exactly one Dashboard item; selection is stored per account.
  if(preferred==="PLAYER"&&roles.includes("PLAYER"))return <PlayerDashboard/>;
  if(preferred==="VENUE_OWNER"&&roles.includes("VENUE_OWNER"))return <Redirect href="/owner/overview"/>;
  if(preferred==="TEAM_MANAGER"&&roles.includes("TEAM_MANAGER"))return <TeamManagerDashboard/>;
  const nativeScoped=Platform.OS!=="web"&&session?.clientPlatform==="MOBILE";
  if(nativeScoped&&preferred==="COMPETITION_ADMIN"&&roles.includes("COMPETITION_ADMIN"))return <Redirect href="/competition-admin"/>;
  if(nativeScoped&&preferred==="VENUE_STAFF"&&roles.includes("VENUE_STAFF"))return <AssignedRoleDashboard role="VENUE_STAFF"/>;
  if(roles.includes("VENUE_OWNER"))return <Redirect href="/owner/overview"/>;
  if(nativeScoped&&roles.includes("COMPETITION_ADMIN"))return <Redirect href="/competition-admin"/>;
  if(nativeScoped&&roles.includes("VENUE_STAFF"))return <AssignedRoleDashboard role="VENUE_STAFF"/>;
  if(roles.includes("TEAM_MANAGER"))return <TeamManagerDashboard/>;
  if(roles.includes("PLAYER"))return <PlayerDashboard/>;
  // Base normal accounts do not have a role dashboard; stale local preference
  // cannot grant one. Continue to the regular social Home screen instead.
  return <Redirect href="/home"/>;
}

/** These are safe assigned-role entry points, not new resource permissions. */
function AssignedRoleDashboard({role}:{role:"COMPETITION_ADMIN"|"VENUE_STAFF"}){
  const {t}=useLocale();
  return <Screen showHeader>
    <Card style={{gap:spacing.md}}>
      <AppText variant="title" weight="bold">{t(role==="COMPETITION_ADMIN"?"rf1.dashboardRole.COMPETITION_ADMIN":"rf1.dashboardRole.VENUE_STAFF")}</AppText>
      <AppText muted>{t("phase75.assignmentScope")}</AppText>
      <Button label={t(role==="COMPETITION_ADMIN"?"competition.title":"booking.venuesTitle")} onPress={()=>router.push(role==="COMPETITION_ADMIN"?"/competitions":"/venues")}/>
      <Button label={t("profile.title")} variant="secondary" onPress={()=>router.push("/settings")}/>
      <Button label={t("support.title")} variant="secondary" onPress={()=>router.push("/support")}/>
    </Card>
  </Screen>;
}

function StaffAccessDashboard(){
 const {session,signOut,accessState}=useAuth(),{t}=useLocale();
 const [record,setRecord]=useState<StaffAccess|null>(null),[failed,setFailed]=useState(false),[reload,setReload]=useState(0);
 const token=session?.accessToken;
 useEffect(()=>{let active=true;const controller=new AbortController();setRecord(null);setFailed(false);
  if(token&&accessState==="active")void staffApi.access(token,controller.signal).then(data=>{if(active)setRecord(staffAccessSchema.parse(data));}).catch(()=>{if(active)setFailed(true);});
  return()=>{active=false;controller.abort();};
 },[token,reload,accessState]);
 return <Screen testID="phase86-staff-access"><Card style={{gap:spacing.md}}>
  <AppText variant="title" weight="bold">{t("rf1.dashboardRole.VENUE_STAFF")}</AppText>
  {accessState==="suspended"||failed?<AppText accessibilityRole="alert">{t("phase86.unavailable")}</AppText>:record?<><AppText weight="semibold">{record.venueName}</AppText><AppText muted>{t("phase86.workspaceBody")}</AppText><AppText weight="semibold">{t("phase85.permissions")}</AppText>{record.permissions.length?record.permissions.map(p=><AppText key={p}>{t(("phase85.permission."+p) as never)}</AppText>):<AppText muted>{t("phase86.noPermissions")}</AppText>}</>:<DataLoadingState variant="list" minHeight={180}/>}
  <Button variant="secondary" label={t("common.retry")} onPress={()=>setReload(n=>n+1)}/>
  <Button variant="secondary" label={t("common.signOut")} onPress={()=>void signOut()}/>
 </Card></Screen>;
}
function WebManagementDashboard(){
 const {session,signOut}=useAuth();const {t}=useLocale();
 const roles=session?.user.roles??[];
 return <Screen testID="phase76-management" showHeader>
  <Card style={{gap:spacing.md}}>
   <AppText variant="title" weight="bold">{t("phase76.management")}</AppText>
   <AppText muted>{t("phase76.webSubtitle")}</AppText>
   {roles.includes("PLATFORM_ADMIN")?<Button testID="phase76-platform-admin" label={t("phase7.admin.title")} onPress={()=>router.push("/admin")}/>:null}
   {roles.includes("VENUE_OWNER")?<Button testID="phase76-venue-owner" label={t("rf1.dashboardRole.VENUE_OWNER")} onPress={()=>router.push("/owner/overview")}/>:null}
   {roles.includes("COMPETITION_ADMIN")?<Button testID="phase76-competition-admin" label={t("phase78.workspace")} onPress={()=>router.push("/competition-admin")}/>:null}
   <Button label={t("profile.accountEditTitle")} variant="secondary" onPress={()=>router.push("/profile/account")}/>
   <Button label={t("phase76.deletion")} variant="secondary" onPress={()=>router.push("/account-deletion")}/>
   <Button label={t("common.signOut")} variant="secondary" onPress={()=>void signOut()}/>
  </Card>
 </Screen>;
}

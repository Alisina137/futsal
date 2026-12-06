import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,spacing} from "@leaguekick/design-tokens";
import {Redirect,router} from "expo-router";
import {useEffect,useState} from "react";
import {readDashboardRole,type DashboardRole} from "../../src/lib/dashboard-role";
import {View} from "react-native";
import {AppText} from "../../src/components/ui/AppText";
import {Button} from "../../src/components/ui/Button";
import {Card} from "../../src/components/ui/Card";
import {Screen} from "../../src/components/ui/Screen";
import {DataLoadingState} from "../../src/components/ui/DataLoadingState";
import {useAuth} from "../../src/providers/AuthProvider";
import {useLocale} from "../../src/providers/LocaleProvider";
import {TeamManagerDashboard} from "../../src/components/team-manager/TeamManagerDashboard";
import {PlayerDashboard} from "../../src/components/player/PlayerDashboard";
import {RefereeDashboard} from "../../src/components/referee/RefereeDashboard";

export default function DashboardScreen(){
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
  if(!ready)return <Screen showHeader><DataLoadingState variant="dashboard"/></Screen>;
  if(roles.includes("PLATFORM_ADMIN"))return <Redirect href="/admin"/>;
  // Referee access is exclusive: a previously saved PLAYER preference must
  // never re-enable the Player dashboard after a venue appoints a referee.
  if(roles.includes("REFEREE"))return <RefereeDashboard/>;
  // The hamburger still has exactly one Dashboard item; selection is stored per account.
  if(preferred==="PLAYER"&&roles.includes("PLAYER"))return <PlayerDashboard/>;
  if(preferred==="VENUE_OWNER"&&roles.includes("VENUE_OWNER"))return <Redirect href="/owner/overview"/>;
  if(preferred==="TEAM_MANAGER"&&roles.includes("TEAM_MANAGER"))return <TeamManagerDashboard/>;
  if(roles.includes("VENUE_OWNER"))return <Redirect href="/owner/overview"/>;
  if(roles.includes("TEAM_MANAGER"))return <TeamManagerDashboard/>;
  if(roles.includes("PLAYER"))return <PlayerDashboard/>;
  // Base normal accounts do not have a role dashboard; stale local preference
  // cannot grant one. Continue to the regular social Home screen instead.
  return <Redirect href="/home"/>;
}

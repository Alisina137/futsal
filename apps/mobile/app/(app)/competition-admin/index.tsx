import {useNavigationViewState} from "../../../src/hooks/useNavigationViewState";
import {dashboardLiveRead} from "../../../src/lib/api-cache";
import {router,useFocusEffect,Redirect} from "expo-router";
import {useCallback,useRef,useState} from "react";
import {Platform,View,useWindowDimensions} from "react-native";
import {colors,spacing} from "@leaguekick/design-tokens";
import type {CompetitionListItemDto} from "@leaguekick/contracts";
import {competitionAdminApi} from "../../../src/lib/api";
import {useAuth} from "../../../src/providers/AuthProvider";
import {useLocale} from "../../../src/providers/LocaleProvider";
import {useNetwork} from "../../../src/providers/NetworkProvider";
import {AppText} from "../../../src/components/ui/AppText";
import {Button} from "../../../src/components/ui/Button";
import {Card} from "../../../src/components/ui/Card";
import {Screen} from "../../../src/components/ui/Screen";
import {DataLoadingState} from "../../../src/components/ui/DataLoadingState";
import {TextField} from "../../../src/components/ui/TextField";
export default function AssignedCompetitions(){
 const {session}=useAuth();
 if(!session?.user.roles.includes("COMPETITION_ADMIN")||!session.clientPlatform)return <Redirect href="/dashboard"/>;
 return <Directory key={session.accessToken} token={session.accessToken}/>;
}
function Directory({token}:{token:string}){
 const {t,isRTL}=useLocale(),{isOnline}=useNetwork(),{width}=useWindowDimensions();
 const [items,setItems]=useState<CompetitionListItemDto[]|null>(null),[error,setError]=useState(false);
 const [search,setSearch]=useNavigationViewState("competition-admin","search","");
 const active=useRef(false),generation=useRef(0);
 const load=useCallback(async()=>{const g=++generation.current;setItems(null);setError(false);
  if(!isOnline){setError(true);return;}
  try{const data=await dashboardLiveRead(token,"assigned-competitions",()=>competitionAdminApi.list(token));if(active.current&&g===generation.current)setItems(data.competitions);}
  catch{if(active.current&&g===generation.current)setError(true);}
 },[token,isOnline]);
 useFocusEffect(useCallback(()=>{active.current=true;void load();return()=>{active.current=false;generation.current++;};},[load]));
 const wide=Platform.OS==="web"&&width>=1000;
 const filtered=items?.filter(c=>(c.name+" "+c.venueName).toLowerCase().includes(search.trim().toLowerCase()));
 return <Screen showHeader restoreScrollKey="assigned-competitions" restoreScrollReady={items!==null&&!error} testID="phase78-workspace" style={wide?{maxWidth:1440}:undefined}>
  <Card style={{gap:spacing.sm}}>
   <AppText accessibilityRole="header" variant="title" weight="bold">{t("phase78.workspace")}</AppText>
   <AppText muted>{t("phase78.scope")}</AppText>
   <Button variant="secondary" label={t("roles.manageSubscription")} onPress={()=>router.push({pathname:"/role-subscriptions/[role]",params:{role:"competition-admin",returnTo:"competition-admin"}})}/>
   <AppText variant="bodyLarge" weight="bold">{items===null?"—":items.length} · {t("phase78.assigned")}</AppText>
   <TextField label={t("phase78.search")} value={search} onChangeText={setSearch}/>
   <Button variant="secondary" label={t("common.retry")} disabled={!isOnline} onPress={()=>void load()}/>
  </Card>
  {error?<Card><AppText accessibilityRole="alert" style={{color:colors.danger}}>{t("phase78.error")}</AppText></Card>:items===null?<DataLoadingState variant="dashboard"/>:null}
  {filtered?.length===0?<Card testID="phase78-empty"><AppText muted>{t("phase78.empty")}</AppText></Card>:null}
  <View style={{gap:spacing.md,flexDirection:wide?(isRTL?"row-reverse":"row"):"column",flexWrap:wide?"wrap":"nowrap"}}>
   {filtered?.map(c=><Card key={c.id} style={wide?{width:"48.5%"}:undefined}>
     <AppText variant="bodyLarge" weight="bold">{c.name}</AppText><AppText muted>{c.venueName}</AppText>
     <AppText>{t(`competition.format.${c.format}` as never)} · {t(`competition.status.${c.status}` as never)}</AppText>
     <AppText>{t("competition.acceptedTeams",{count:c.acceptedTeams,max:c.maxTeams})}</AppText>
     <Button testID={"phase78-open-"+c.id} label={t("phase78.open")} onPress={()=>router.push({pathname:"/competition-admin/[competitionId]",params:{competitionId:c.id}})}/>
   </Card>)}
  </View>
 </Screen>;
}

import {useCallback,useRef,useState} from "react";
import {useFocusEffect} from "expo-router";
import {View} from "react-native";
import {colors,spacing} from "@leaguekick/design-tokens";
import {competitionAdminApi,type CompetitionAdminMember} from "../../lib/api";
import {ownerConfirm} from "../../lib/owner-confirmation";
import {useAuth} from "../../providers/AuthProvider";
import {useLocale} from "../../providers/LocaleProvider";
import {useNetwork} from "../../providers/NetworkProvider";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {Card} from "../ui/Card";
import {TextField} from "../ui/TextField";
export function CompetitionAdminAssignments({id}:{id:string}){
 const {session}=useAuth();
 return <Assignments key={(session?.accessToken??"")+":"+id} id={id}/>;
}
function Assignments({id}:{id:string}){
 const {session}=useAuth(),{t,isRTL}=useLocale(),{isOnline}=useNetwork();
 const token=session?.accessToken;
 const [admins,setAdmins]=useState<CompetitionAdminMember[]|null>(null),[username,setUsername]=useState("");
 const [busy,setBusy]=useState(false),[error,setError]=useState(false);
 const active=useRef(false),lock=useRef(false),generation=useRef(0);
 const load=useCallback(async()=>{
  if(!token||!active.current)return;
  const serial=++generation.current;
  setAdmins(null);setError(false);
  try{const data=await competitionAdminApi.admins(token,id);if(active.current&&serial===generation.current)setAdmins(data.admins);}
  catch{if(active.current&&serial===generation.current)setError(true);}
 },[token,id]);
 useFocusEffect(useCallback(()=>{active.current=true;void load();return()=>{active.current=false;generation.current++;};},[load]));
 async function mutate(action:()=>Promise<unknown>){
  if(!active.current||lock.current||!isOnline||!token||admins===null)return;
  lock.current=true;setBusy(true);setError(false);
  try{await action();if(active.current){setUsername("");await load();}}
  catch{if(active.current){await load();setError(true);}}
  finally{lock.current=false;if(active.current)setBusy(false);}
 }
 return <Card testID="phase78-owner-assignments">
  <AppText variant="bodyLarge" weight="bold">{t("phase78.admins")}</AppText>
  <AppText muted>{t("phase78.assignmentHelp")}</AppText>
  <TextField label={t("phase78.username")} value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} maxLength={30} editable={!busy}/>
  <Button testID="phase78-assign" label={t("phase78.assign")} disabled={!token||!isOnline||admins===null||username.trim().length<3||busy} onPress={()=>{if(!token)return;const target=username.trim();ownerConfirm(t("phase78.assign"),target,[{text:t("common.cancel"),style:"cancel"},{text:t("phase78.assign"),onPress:()=>void mutate(()=>competitionAdminApi.assign(token,id,target))}]);}}/>
  {error?<AppText accessibilityRole="alert" style={{color:colors.danger}}>{t("phase78.error")}</AppText>:null}
  <Button variant="secondary" label={t("common.retry")} disabled={busy||!isOnline} onPress={()=>void load()}/>
  {admins===null&&!error?<AppText muted>{t("phase78.loading")}</AppText>:null}
  {admins?.length===0?<AppText muted>{t("phase78.noAdmins")}</AppText>:null}
  {admins?.map(admin=><View key={admin.id} style={{flexDirection:isRTL?"row-reverse":"row",alignItems:"center",gap:spacing.sm,flexWrap:"wrap"}}>
   <View style={{flex:1,minWidth:120}}><AppText weight="semibold">{admin.displayName}</AppText><AppText muted>{admin.username??""}</AppText></View>
   <Button testID={"phase78-revoke-"+admin.id} variant="danger" label={t("phase78.revoke")} disabled={busy||!isOnline} onPress={()=>{if(!token)return;ownerConfirm(t("phase78.revoke"),admin.displayName,[{text:t("common.cancel"),style:"cancel"},{text:t("phase78.revoke"),style:"destructive",onPress:()=>void mutate(()=>competitionAdminApi.revoke(token,id,admin.id))}]);}}/>
  </View>)}
 </Card>;
}

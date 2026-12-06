import {useCallback,useRef,useState} from "react";
import {useFocusEffect} from "expo-router";
import {Platform,View} from "react-native";
import * as Updates from "expo-updates";
import {spacing} from "@leaguekick/design-tokens";
import {systemApi} from "../../lib/api";
import {phase35Copy,parsePhase34Readiness,type ReleaseReadiness} from "../../lib/phase35-release";
import {useLocale} from "../../providers/LocaleProvider";
import {useNetwork} from "../../providers/NetworkProvider";
import {AppText} from "../ui/AppText";
import {Card} from "../ui/Card";
import {Button} from "../ui/Button";

export function ReleaseDiagnostics(){
 const {language}=useLocale(),c=phase35Copy[language];
 const {isOnline,hasResolved,reconnectVersion,apiReconnectVersion}=useNetwork();
 const [state,setState]=useState<{kind:"idle"|"checking"|"failed"|"ready";result?:ReleaseReadiness;at?:string}>({kind:"idle"});
 const current=useRef<AbortController|null>(null);
 const load=useCallback(async()=>{
  current.current?.abort();
  if(!isOnline||!hasResolved){setState({kind:"idle"});return;}
  const controller=new AbortController();current.current=controller;setState({kind:"checking"});
  try{
   const result=parsePhase34Readiness(await systemApi.phase34Readiness(controller.signal));
   if(controller.signal.aborted)return;
   setState(result?{kind:"ready",result,at:new Date().toISOString()}:{kind:"failed",at:new Date().toISOString()});
  }catch{if(!controller.signal.aborted)setState({kind:"failed",at:new Date().toISOString()});}
 },[isOnline,hasResolved]);
 useFocusEffect(useCallback(()=>{void load();return()=>{current.current?.abort();};},[load,reconnectVersion,apiReconnectVersion]));
 const native=Platform.OS!=="web"&&Updates.isEnabled;
 const result=isOnline&&hasResolved&&state.kind==="ready"?state.result:undefined;
 const label=!hasResolved?c.checking:!isOnline?c.offline:state.kind==="checking"?c.checking:result?c.passed:c.failed;
 const row=(name:string,value:string)=><View key={name} style={{gap:2}}><AppText muted variant="caption">{name}</AppText><AppText selectable weight="semibold" forceLtr>{value}</AppText></View>;
 return <Card style={{gap:spacing.sm}} testID="phase35-release-diagnostics">
  <AppText variant="bodyLarge" weight="bold">{c.title}</AppText>
  <AppText variant="caption" muted>{c.hint}</AppText>
  {row(c.runtime,native?Updates.runtimeVersion??c.unknown:c.web)}
  {row(c.channel,native?Updates.channel??c.unknown:c.web)}
  {row(c.update,native?Updates.updateId??c.unknown:c.web)}
  {row(c.source,native?(Updates.isEmbeddedLaunch?c.embedded:c.downloaded):c.web)}
  <View style={{gap:spacing.xs}}><AppText muted variant="caption">{c.ready}</AppText><AppText weight="bold">{label}</AppText></View>
  {result? <>{row(c.version,result.version)}{row(c.migration,result.migration)}</>:null}
  {isOnline&&hasResolved&&state.at?row(c.checked,new Date(state.at).toLocaleString(language)):null}
  <Button label={c.refresh} variant="secondary" loading={state.kind==="checking"&&isOnline} disabled={!isOnline||!hasResolved||state.kind==="checking"} onPress={()=>void load()}/>
  <AppText variant="caption" muted>{c.privacy}</AppText>
 </Card>;
}

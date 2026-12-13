import {smartBack} from "../../../../src/lib/smart-back";
import { colors } from "@leaguekick/design-tokens";
import {CompactActionHeader,CompactActionButton} from "../../../../src/components/ui/CompactActionEditor";
import { router,useLocalSearchParams,useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { View,useWindowDimensions } from "react-native";
import { ApiRequestError,teamOperationsApi,type TeamMemberActivity,type TeamAvailability } from "../../../../src/lib/api";
import { formatCompetitionDateTime } from "../../../../src/lib/date-time";
import { useAuth } from "../../../../src/providers/AuthProvider";
import { useLocale } from "../../../../src/providers/LocaleProvider";
import { AppText } from "../../../../src/components/ui/AppText";
import { Button } from "../../../../src/components/ui/Button";
import { Card } from "../../../../src/components/ui/Card";
import { DataLoadingState } from "../../../../src/components/ui/DataLoadingState";
import { Screen } from "../../../../src/components/ui/Screen";

export default function TeamActivityAttendanceScreen(){
  const {teamId,activityId}=useLocalSearchParams<{teamId:string;activityId?:string}>();
  const {session}=useAuth(),{t,language,isRTL}=useLocale();const {width,fontScale}=useWindowDimensions();
  const [activities,setActivities]=useState<TeamMemberActivity[]>([]);
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState<string|null>(null);
  const [error,setError]=useState<string|null>(null),[reload,setReload]=useState(0);
  const scope=session&&teamId?session.accessToken+":"+teamId:null;
  const scopeRef=useRef(scope);scopeRef.current=scope;
  const generation=useRef(0),action=useRef(false);
  const [loadedScope,setLoadedScope]=useState<string|null>(null);
  useFocusEffect(useCallback(()=>{
    let active=true;generation.current++;action.current=false;
    setActivities([]);setLoadedScope(null);setError(null);setBusy(null);
    if(!session||!teamId){setLoading(false);return()=>{active=false;};}
    setLoading(true);
    void teamOperationsApi.memberActivities(session.accessToken,teamId)
      .then(result=>{if(active){setActivities(result.activities);setLoadedScope(scope);setError(null);}})
      .catch(e=>{if(active){setActivities([]);setLoadedScope(null);setError(e instanceof ApiRequestError?e.message:t("tm2.loadFailed"));}})
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;generation.current++;action.current=false;};
  },[session?.accessToken,teamId,reload,t,scope]));
  async function respond(id:string,availability:TeamAvailability){
    if(!session||!teamId||busy||action.current||loading||loadedScope!==scope)return;
    const target=activities.find(a=>a.id===id);if(!target||Date.parse(target.startsAt)<=Date.now())return;
    const current=generation.current;action.current=true;
    setBusy(id);setError(null);
    try{
      await teamOperationsApi.rsvp(session.accessToken,teamId,id,availability,target.updatedAt);
      if(generation.current===current&&scopeRef.current===scope){setActivities(old=>old.map(a=>a.id===id?{...a,myAvailability:availability}:a));setReload(x=>x+1);}
    }catch(e){if(generation.current===current&&scopeRef.current===scope)setError(e instanceof ApiRequestError?e.message:t("tm2.actionFailed"));}
    finally{if(generation.current===current&&scopeRef.current===scope){action.current=false;setBusy(null);}}
  }
  const visible=loadedScope===scope?[...activities].filter(a=>!activityId||a.id===activityId).sort((a,b)=>a.startsAt.localeCompare(b.startsAt)):[];
  return <Screen compact fixedContent={<CompactActionHeader title={activityId?t("tm2.myResponse"):t("tm2.memberSchedule")} busy={!!busy} onClose={()=>smartBack()}/>}>
    <AppText variant="caption" muted>{t("tm2.attendanceHint")}</AppText>
    {error?<Card><AppText style={{color:colors.danger}}>{error}</AppText>
      <Button label={t("common.retry")} variant="secondary" onPress={()=>setReload(x=>x+1)}/></Card>:null}
    {loading?<DataLoadingState variant="list" minHeight={280}/>:<>
      {!visible.length&&!error&&loadedScope===scope?<Card><AppText muted>{activityId?t("tm95d.activityUnavailable"):t("tm2.noActivities")}</AppText></Card>:null}
      {visible.map(a=><Card key={a.id} style={{padding:10,gap:6,borderRadius:8}}>
        <AppText weight="semibold" style={{fontSize:15,lineHeight:20}}>{a.title} · {t(`tm2.kind.${a.kind}` as never)}</AppText>
        <AppText variant="caption" muted>{formatCompetitionDateTime(a.startsAt,language)} – {formatCompetitionDateTime(a.endsAt,language)}</AppText>
        {a.location?<AppText variant="caption" muted>{a.location}</AppText>:null}
        {a.notes?<AppText style={{fontSize:13,lineHeight:19}}>{a.notes}</AppText>:null}
        <AppText variant="caption" muted>{t("tm2.myResponse")}: {a.myAvailability?t(`tm2.rsvp.${a.myAvailability}` as never):t("tm2.noResponse")}</AppText>
        {Date.parse(a.startsAt)<=Date.now()?<AppText variant="caption" muted>{t("tm95d.responseClosed")}</AppText>:null}
        <View style={{flexDirection:width>=340&&fontScale<=1.15?(isRTL?"row-reverse":"row"):"column",flexWrap:"wrap",gap:4}}>
          {(["AVAILABLE","UNAVAILABLE","UNSURE"] as const).map(v=><CompactActionButton key={v} style={{flex:1,minWidth:82}} label={t(`tm2.rsvp.${v}` as never)}
            variant={a.myAvailability===v?"primary":"secondary"}
            disabled={!!busy||Date.parse(a.startsAt)<=Date.now()}
            loading={busy===a.id} onPress={()=>void respond(a.id,v)}/>)}
        </View>
      </Card>)}
    </>}
  </Screen>;
}

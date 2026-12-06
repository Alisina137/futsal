import { colors, spacing } from "@leaguekick/design-tokens";
import type { TeamInvitationDto } from "@leaguekick/contracts";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { View } from "react-native";
import { teamApi } from "../../../src/lib/api";
import { formatLocalDateTimeParts } from "../../../src/lib/date-time";
import { AppText } from "../../../src/components/ui/AppText";
import { Button } from "../../../src/components/ui/Button";
import { Card } from "../../../src/components/ui/Card";
import { DataLoadingState } from "../../../src/components/ui/DataLoadingState";
import { Screen } from "../../../src/components/ui/Screen";
import { useAuth } from "../../../src/providers/AuthProvider";
import { useLocale } from "../../../src/providers/LocaleProvider";

export default function TeamInvitationsScreen(){
  const {session,revalidate}=useAuth();
  const {t,isRTL,language}=useLocale();
  const [items,setItems]=useState<TeamInvitationDto[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState<string|null>(null);
  const [feedback,setFeedback]=useState<string|null>(null);
  const [busyId,setBusyId]=useState<string|null>(null);
  const loadGeneration=useRef(0);
  const actionGeneration=useRef(0),actionBusy=useRef(false);
  const actor=session?.user.id??null;
  const actorRef=useRef(actor);actorRef.current=actor;
  const [loadedActor,setLoadedActor]=useState<string|null>(null);

  const load=useCallback(async()=>{
    const generation=++loadGeneration.current;
    if(!session){setItems([]);setLoading(false);return;}
    setLoading(true);setError(null);setItems([]);setLoadedActor(null);
    try{
      const response=await teamApi.invitations(session.accessToken);
      if(loadGeneration.current===generation&&actorRef.current===actor){setItems(response.invitations);setLoadedActor(actor);}
    }catch{
      if(loadGeneration.current===generation)setError(t("teams.invitationLoadError"));
    }finally{
      if(loadGeneration.current===generation)setLoading(false);
    }
  },[session?.accessToken,actor,t]);

  useFocusEffect(useCallback(()=>{
    actionGeneration.current++;actionBusy.current=false;setBusyId(null);setFeedback(null);
    void load();
    return()=>{loadGeneration.current++;actionGeneration.current++;actionBusy.current=false;};
  },[load]));

  async function respond(invitationId:string,accept:boolean){
    if(!session||busyId)return;
    if(actionBusy.current||loadedActor!==actor)return;
    actionBusy.current=true;const action=++actionGeneration.current;
    setBusyId(invitationId);setError(null);setFeedback(null);
    try{
      if(accept)await teamApi.acceptInvitation(session.accessToken,invitationId);
      else await teamApi.declineInvitation(session.accessToken,invitationId);
      if(action!==actionGeneration.current||actorRef.current!==actor)return;
      if(accept)await revalidate().catch(()=>{});
      if(action!==actionGeneration.current||actorRef.current!==actor)return;
      await load();
      if(action!==actionGeneration.current||actorRef.current!==actor)return;
      setFeedback(t(accept?"teams.phase4.invitationAccepted":"teams.phase4.invitationDeclined"));
    }catch{
      if(action===actionGeneration.current&&actorRef.current===actor){
        await load();
        if(action===actionGeneration.current&&actorRef.current===actor)setError(t("teams.invitationActionError"));
      }
    }finally{
      if(action===actionGeneration.current){actionBusy.current=false;setBusyId(null);}
    }
  }

  const pending=loadedActor===actor?items.filter((item)=>item.status==="PENDING"&&Date.parse(item.expiresAt)>Date.now()):[];

  if(loading)return <Screen showHeader><DataLoadingState variant="list" minHeight={500}/></Screen>;

  return <Screen showHeader>
    <View style={{gap:spacing.xs}}>
      <AppText variant="title" weight="bold">{t("teams.invitationsTitle")}</AppText>
      <AppText muted>{t("teams.invitationsSubtitle")}</AppText>
    </View>

    <Button label={t("common.retry")} onPress={()=>void load()} loading={loading} variant="secondary"/>

    {error?<Card><AppText style={{color:colors.danger}}>{error}</AppText></Card>:null}
    {feedback?<Card><AppText style={{color:colors.primary}}>{feedback}</AppText></Card>:null}

    {!loading&&!error&&loadedActor===actor&&pending.length===0?<Card>
      <AppText>{t("teams.noPendingInvitations")}</AppText>
    </Card>:null}

    {pending.map((item)=>{
      const expiry=formatLocalDateTimeParts(item.expiresAt,language);
      return <Card key={item.id}>
      <AppText variant="bodyLarge" weight="bold">{item.teamName}</AppText>
      <Button label={t("teams.phase4.openTeam")} variant="ghost"
        onPress={()=>router.push({pathname:"/teams/[teamId]",params:{teamId:item.teamId}})}/>
      <AppText>{t("teams.invitedAs",{role:t(`teams.role.${item.role}` as never)})}</AppText>
      {item.shirtNumber?<AppText>{t("teams.shirtNumberValue",{number:item.shirtNumber})}</AppText>:null}
      <View style={{gap:2}}>
        <AppText variant="caption" muted>{expiry.date}</AppText>
        <AppText variant="caption" muted>{expiry.time}</AppText>
      </View>
      <View style={{flexDirection:isRTL?"row-reverse":"row",gap:spacing.sm}}>
        <Button
          label={t("teams.accept")}
          onPress={()=>void respond(item.id,true)}
          loading={busyId===item.id}
          disabled={busyId!==null}
          style={{flex:1}}
        />
        <Button
          label={t("teams.decline")}
          onPress={()=>void respond(item.id,false)}
          disabled={busyId!==null}
          variant="secondary"
          style={{flex:1}}
        />
      </View>
    </Card>;
    })}
  </Screen>;
}

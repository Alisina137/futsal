import {smartBack} from "../../../../src/lib/smart-back";
import { colors } from "@leaguekick/design-tokens";
import type { TeamMemberRole } from "@leaguekick/contracts";
import { useLocalSearchParams } from "expo-router";
import { useRef,useState } from "react";
import { Alert } from "react-native";
import {useBackInterceptor} from "../../../../src/hooks/useSmartBackGuard";
import {CompactActionHeader,CompactActionButton} from "../../../../src/components/ui/CompactActionEditor";
import {InvitePlayerFields} from "../../../../src/components/team-manager/InvitePlayerFields";
import {inviteShirtNumber} from "../../../../src/lib/team-manager-overview-editors";
import { ApiRequestError, teamApi } from "../../../../src/lib/api";
import { AppText } from "../../../../src/components/ui/AppText";
import { Screen } from "../../../../src/components/ui/Screen";
import { useAuth } from "../../../../src/providers/AuthProvider";
import { useLocale } from "../../../../src/providers/LocaleProvider";

type InviteRole=Extract<TeamMemberRole,"CAPTAIN"|"PLAYER">;

export default function InviteTeamPlayerScreen(){
  const {teamId}=useLocalSearchParams<{teamId:string}>();
  const {session}=useAuth();
  const {t}=useLocale();
  const [identifier,setIdentifier]=useState("");
  const [role,setRole]=useState<InviteRole>("PLAYER");
  const [shirtNumber,setShirtNumber]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null);

  const inFlight=useRef(false),bypass=useRef(false);
  const close=()=>{if(inFlight.current)return;if(identifier.trim()||shirtNumber.trim()||role!=="PLAYER"){Alert.alert(t("phase88.discardTitle"),t("phase88.discardBody"),[{text:t("phase88.keepEditing"),style:"cancel"},{text:t("phase88.discard"),style:"destructive",onPress:()=>{bypass.current=true;smartBack();bypass.current=false;}}]);}else{bypass.current=true;smartBack();bypass.current=false;}};
  useBackInterceptor(70,()=>{if(bypass.current)return false;close();return true;});
  async function submit(){
    if(!session||!teamId||identifier.trim().length<3||inFlight.current)return;
    const parsedShirt=inviteShirtNumber(shirtNumber);
    if(parsedShirt===undefined){
      setError(t("teams.shirtNumberInvalid"));
      return;
    }

    inFlight.current=true;setBusy(true);setError(null);
    try{
      await teamApi.invite(session.accessToken,teamId,{
        identifier:identifier.trim(),
        role,
        shirtNumber:parsedShirt,
      });
      bypass.current=true;smartBack();bypass.current=false;
    }catch(cause){
      if(cause instanceof ApiRequestError){
        if(cause.code==="INVITEE_NOT_FOUND")setError(t("teams.inviteNotFound"));
        else if(cause.code==="TEAM_INVITATION_PENDING")setError(t("teams.invitePending"));
        else if(cause.code==="ALREADY_TEAM_MEMBER")setError(t("teams.alreadyMember"));
        else setError(cause.message);
      }else setError(t("teams.inviteError"));
    }finally{inFlight.current=false;setBusy(false);}
  }

  return <Screen compact fixedContent={<CompactActionHeader title={t("teams.inviteTitle")} busy={busy} onClose={close}/>}>
    <InvitePlayerFields identifier={identifier} role={role} shirtNumber={shirtNumber} onIdentifier={setIdentifier} onRole={setRole} onShirtNumber={setShirtNumber} busy={busy}/>
    {error?<AppText accessibilityRole="alert" style={{color:colors.danger}}>{error}</AppText>:null}
    <CompactActionButton label={t("teams.sendInvite")} onPress={()=>void submit()} loading={busy} disabled={identifier.trim().length<3||inviteShirtNumber(shirtNumber)===undefined}/>
  </Screen>;
}

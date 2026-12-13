import Ionicons from "@expo/vector-icons/Ionicons";
import {colors} from "@leaguekick/design-tokens";
import {Image,View} from "react-native";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {TextField} from "../ui/TextField";
import {OptionSelect} from "../ui/OptionSelect";
import {inviteShirtNumber} from "../../lib/team-manager-overview-editors";
export type InviteRole="PLAYER"|"CAPTAIN";
export function InvitePlayerFields({teamName,logo,identifier,role,shirtNumber,onIdentifier,onRole,onShirtNumber,busy=false}:{teamName?:string;logo?:string|null;identifier:string;role:InviteRole;shirtNumber:string;onIdentifier:(v:string)=>void;onRole:(v:InviteRole)=>void;onShirtNumber:(v:string)=>void;busy?:boolean}){
  const {t,isRTL}=useLocale();
  return <View testID="tm94-invite-fields" style={{gap:8}}>
    {teamName?<View style={{flexDirection:isRTL?"row-reverse":"row",alignItems:"center",gap:8,paddingVertical:4}}>{logo?<Image source={{uri:logo}} style={{width:32,height:32,borderRadius:6}}/>:<Ionicons name="shield-outline" size={22} color={colors.primary}/>}<AppText weight="semibold" style={{flex:1,fontSize:13,lineHeight:18}}>{teamName}</AppText></View>:null}
    <TextField compact label={t("teams.identifier")} placeholder={t("teams.identifierPlaceholder")} value={identifier} onChangeText={onIdentifier} autoCapitalize="none" forceLtr maxLength={320} editable={!busy}/>
    <OptionSelect<InviteRole> compact label={t("teams.inviteRole")} value={role} onChange={onRole} disabled={busy} options={[{value:"PLAYER",label:t("teams.role.PLAYER")},{value:"CAPTAIN",label:t("teams.role.CAPTAIN")}]}/>
    <TextField compact label={t("tm94.optionalShirt")} placeholder="1–99" value={shirtNumber} onChangeText={onShirtNumber} keyboardType="number-pad" forceLtr maxLength={2} editable={!busy}/>
    {inviteShirtNumber(shirtNumber)===undefined?<AppText variant="caption" style={{color:colors.danger}}>{t("teams.shirtNumberInvalid")}</AppText>:null}
    <View style={{flexDirection:isRTL?"row-reverse":"row",gap:6,alignItems:"flex-start"}}><Ionicons name="information-circle-outline" size={16} color={colors.textMuted}/><AppText variant="caption" muted style={{flex:1}}>{t("tm1.consentHint")}</AppText></View>
  </View>;
}

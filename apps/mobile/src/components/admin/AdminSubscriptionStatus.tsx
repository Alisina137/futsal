import {View} from "react-native";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {subscriptionStatusKey} from "./admin-subscription-display";
export function AdminSubscriptionStatus({status}:{status:string}){
 const {t}=useLocale();
 const tone=status==="ACTIVE"||status==="RECORDED"?{bg:colors.successSoft,fg:colors.success}:status==="PENDING"||status==="TRIAL"?{bg:colors.warningSoft,fg:colors.warning}:status==="EXPIRED"||status==="VOIDED"||status==="CANCELLED"?{bg:colors.dangerSoft,fg:colors.danger}:{bg:colors.surfaceMuted,fg:colors.textMuted};
 return <View style={{maxWidth:"100%",alignSelf:"flex-start",borderRadius:radius.md,paddingHorizontal:spacing.sm,paddingVertical:spacing.xs,backgroundColor:tone.bg}}>
  <AppText variant="caption" weight="semibold" style={{color:tone.fg}}>{t(subscriptionStatusKey(status))}</AppText>
 </View>;
}

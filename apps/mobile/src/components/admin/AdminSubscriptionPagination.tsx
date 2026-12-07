import {View} from "react-native";
import {spacing} from "@leaguekick/design-tokens";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {billingPageCount} from "./admin-subscription-display";
export function AdminSubscriptionPagination({page,total,disabled,onChange}:{page:number;total:number;disabled?:boolean;onChange:(page:number)=>void}){
 const {t,isRTL}=useLocale();const pages=billingPageCount(total);
 return <View style={{gap:spacing.sm}}>
  <AppText accessibilityLiveRegion="polite" variant="caption" muted>{t("phase67.page",{page:Math.min(page,pages),pages})}</AppText>
  <View style={{flexDirection:isRTL?"row-reverse":"row",flexWrap:"wrap",gap:spacing.sm}}>
   <Button label={t("phase67.previous")} disabled={disabled||page<=1} variant="secondary" onPress={()=>onChange(page-1)}/>
   <Button label={t("phase67.next")} disabled={disabled||page>=pages} variant="secondary" onPress={()=>onChange(page+1)}/>
  </View>
 </View>;
}

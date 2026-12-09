import { spacing } from "@leaguekick/design-tokens";
import { View } from "react-native";
import { useLocale } from "../../providers/LocaleProvider";
import { adminPageState } from "../../lib/admin-pagination";
import { AppText } from "../ui/AppText";
import { Button } from "../ui/Button";

export function SubscriptionPagination({page,total,pageSize=20,disabled,onPage}:{page:number;total:number;pageSize?:number;disabled:boolean;onPage:(page:number)=>void}) {
  const {t,isRTL}=useLocale();
  const state=adminPageState(page,total,pageSize,disabled);
  return <>
    <AppText variant="caption" muted>{t("phase67.page",{page,pages:state.pages})}</AppText>
    <View style={{flexDirection:isRTL?"row-reverse":"row",flexWrap:"wrap",gap:spacing.sm}}>
      <Button label={t("phase67.previous")} variant="secondary" disabled={state.previousDisabled} onPress={()=>onPage(page-1)}/>
      <Button label={t("phase67.next")} variant="secondary" disabled={state.nextDisabled} onPress={()=>onPage(page+1)}/>
    </View>
  </>;
}

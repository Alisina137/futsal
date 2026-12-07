import {ActivityIndicator,View} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {colors,spacing} from "@leaguekick/design-tokens";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "./AppText";
export function AccountHydrationScreen(){
 const {t}=useLocale();
 return <SafeAreaView edges={["top","bottom","left","right"]} style={{flex:1,backgroundColor:colors.background}}>
  <View accessibilityLiveRegion="polite" accessibilityState={{busy:true}} style={{flex:1,alignItems:"center",justifyContent:"center",padding:spacing.lg,gap:spacing.md}}>
   <ActivityIndicator size="large" color={colors.primary}/>
   <AppText weight="medium" style={{textAlign:"center"}}>{t("phase67.hydrating")}</AppText>
  </View>
 </SafeAreaView>;
}

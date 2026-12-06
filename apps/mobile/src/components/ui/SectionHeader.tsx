import { spacing } from "@leaguekick/design-tokens";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useLocale } from "../../providers/LocaleProvider";
import { AppText } from "./AppText";

type Props={title:string;description?:string;action?:ReactNode;leading?:ReactNode;level?:"page"|"section"};
export function SectionHeader({title,description,action,leading,level="section"}:Props){
  const {isRTL}=useLocale();
  return <View style={[styles.row,{flexDirection:isRTL?"row-reverse":"row"}]}>
    {leading}
    <View style={styles.copy}>
      <AppText accessibilityRole="header" variant={level==="page"?"title":"bodyLarge"} weight="bold">{title}</AppText>
      {description?<AppText muted variant="caption">{description}</AppText>:null}
    </View>
    {action}
  </View>;
}
const styles=StyleSheet.create({
  row:{alignItems:"center",gap:spacing.md,minWidth:0},
  copy:{flex:1,minWidth:0,gap:spacing.xs},
});

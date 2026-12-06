import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, radius, spacing } from "@leaguekick/design-tokens";
import { StyleSheet, View } from "react-native";
import { AppText } from "./AppText";
import { Button } from "./Button";
import { Card } from "./Card";

type Tone = "empty" | "error" | "info" | "success";
type Props = {
  title: string;
  description?: string;
  tone?: Tone;
  icon?: keyof typeof Ionicons.glyphMap;
  action?: { label: string; onPress: () => void; disabled?: boolean };
  compact?: boolean;
};
const palette = {
  empty: {ink:colors.primary, background:colors.primarySoft, icon:"folder-open-outline"},
  error: {ink:colors.danger, background:colors.dangerSoft, icon:"alert-circle-outline"},
  info: {ink:colors.info, background:colors.primarySoft, icon:"information-circle-outline"},
  success: {ink:colors.success, background:colors.successSoft, icon:"checkmark-circle-outline"},
} as const;
export function FeedbackPanel({title,description,tone="empty",icon,action,compact=false}:Props){
  const theme=palette[tone];
  return <Card style={[styles.panel,compact&&styles.compact]}>
    <View accessible={false} style={[styles.icon,{backgroundColor:theme.background}]}>
      <Ionicons name={icon??theme.icon} size={28} color={theme.ink}/>
    </View>
    <AppText accessibilityRole="header" accessibilityLiveRegion={tone==="error"?"polite":"none"} variant="bodyLarge" weight="bold" style={styles.center}>{title}</AppText>
    {description?<AppText muted style={styles.center}>{description}</AppText>:null}
    {action?<Button label={action.label} variant={tone==="empty"?"primary":"secondary"} onPress={action.onPress} disabled={action.disabled??false}/>:null}
  </Card>;
}
const styles=StyleSheet.create({
  panel:{minHeight:200,padding:spacing.lg,gap:spacing.md,alignItems:"center",justifyContent:"center"},
  compact:{minHeight:0,padding:spacing.md},
  icon:{width:56,height:56,borderRadius:radius.lg,alignItems:"center",justifyContent:"center"},
  center:{textAlign:"center",flexShrink:1},
});

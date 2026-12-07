import { colors, elevation, radius, spacing, touchTarget } from "@leaguekick/design-tokens";
import { ActivityIndicator, Pressable, StyleSheet, type ViewStyle, type TextStyle } from "react-native";
import {useState,type ReactNode} from "react";
import {useLocale} from "../../providers/LocaleProvider";
import { AppText } from "./AppText";

type Props = {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  selected?: boolean;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  icon?: ReactNode;
  style?: ViewStyle;
  labelStyle?: TextStyle;
  accessibilityHint?: string;
  testID?: string;
};

export function Button({
  label,
  onPress,
  loading = false,
  disabled = false,
  selected,
  variant = "primary",
  icon,
  style,
  labelStyle,
  accessibilityHint,
  testID,
}: Props) {
  const {isRTL,language}=useLocale();
  const [focused,setFocused]=useState(false);
  const blocked = disabled || loading;

  return <Pressable
    testID={testID}
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityHint={accessibilityHint}
    accessibilityLanguage={language==="en"?"en-GB":language}
    accessibilityState={{ disabled: blocked, busy: loading,...(selected===undefined?{}:{selected}) }}
    onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)}
    disabled={blocked}
    onPress={onPress}
    style={({ pressed }) => [
      styles.base,
      {flexDirection:isRTL?"row-reverse":"row"},
      variant === "primary"
        ? styles.primary
        : variant === "secondary"
          ? styles.secondary
          : variant === "danger"
            ? styles.danger
            : styles.ghost,
      pressed && !blocked && (
        variant === "primary"
          ? styles.primaryPressed
          : variant === "danger"
            ? styles.dangerPressed
            : styles.pressed
      ),
      selected && variant==="secondary" && styles.selected,
      blocked && styles.disabled,
      style,
      focused&&!blocked&&styles.focused,
    ]}
  >
    {loading
      ? <ActivityIndicator color={variant === "primary" || variant === "danger" ? colors.onPrimary : colors.primary} />
      : <>
        {icon}
        <AppText weight="semibold" style={[{ flexShrink: 1, textAlign: "center", color: variant === "primary" || variant === "danger" ? colors.onPrimary : colors.primary }, labelStyle]}>
          {label}
        </AppText>
      </>}
  </Pressable>;
}

const styles = StyleSheet.create({
  base: {
    minHeight: touchTarget,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minWidth: 0,
    maxWidth:"100%",
    borderWidth:2,borderColor:"transparent",
    borderRadius: radius.md,
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  primary: {
    backgroundColor: colors.primary,
    ...elevation.action,
  },
  primaryPressed: {
    backgroundColor: colors.primaryPressed,
    transform: [{ scale: 0.985 }],
  },
  secondary: {
    backgroundColor: colors.primarySoft,
    borderWidth: 2,
    borderColor: colors.primaryBorder,
  },
  danger: {
    backgroundColor: colors.danger,
    ...elevation.action,
    shadowColor: colors.danger,
  },
  dangerPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.985 }],
  },
  ghost: {
    backgroundColor: "transparent",
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.99 }],
  },
  selected:{borderWidth:2,borderColor:colors.primary,backgroundColor:colors.primarySoft},
  focused:{borderWidth:2,borderColor:colors.text},
  disabled: {
    opacity: 0.48,
    shadowOpacity: 0,
    elevation: 0,
  },
});

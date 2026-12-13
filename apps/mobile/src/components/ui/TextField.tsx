import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, radius, spacing, touchTarget, typography } from "@leaguekick/design-tokens";
import { forwardRef, useEffect, useState } from "react";
import {
  Pressable,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import {canUseInlineField} from "../../lib/phase67-layout";
import { useLocale } from "../../providers/LocaleProvider";
import { AppText } from "./AppText";

type Props = TextInputProps & {
  label: string;
  hideLabel?:boolean;
  compact?:boolean;
  hint?: string;
  error?: string | undefined;
  invalid?: boolean;
  forceLtr?: boolean;
  containerStyle?: ViewStyle;
  inlineLabel?: boolean;
};

export const TextField = forwardRef<TextInput, Props>(function TextField({
  label,
  hideLabel=false,compact=false,
  hint,
  error,
  invalid = false,
  forceLtr = false,
  containerStyle,
  inlineLabel = false,
  style,
  onFocus,
  onBlur,
  secureTextEntry = false,
  placeholder,
  ...props
}, ref) {
  const { isRTL, language, t } = useLocale();
  const {width,fontScale}=useWindowDimensions();
  const [fieldWidth,setFieldWidth]=useState(0);
  const inline=!hideLabel&&inlineLabel&&canUseInlineField(fieldWidth||width,fontScale);
  const [focused, setFocused] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const rtl = forceLtr ? false : isRTL;
  const passwordField = Boolean(secureTextEntry);
  useEffect(()=>{if(!passwordField)setPasswordVisible(false);},[passwordField]);

  const labelElement=<AppText weight="medium" style={[inline&&styles.inlineLabel,(error || invalid) ? styles.errorLabel : focused ? styles.focusedLabel : undefined]}>{label}</AppText>;
  const inputElement=<View style={[styles.inputShell,inline&&styles.inlineInputShell]}>
      <TextInput
        ref={ref}
        {...props}
        secureTextEntry={passwordField ? !passwordVisible : false}
        placeholder={placeholder ?? label}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          if(passwordField)setPasswordVisible(false);
          onBlur?.(event);
        }}
        style={[
          styles.input,
          compact&&styles.compactInput,
          {
            textAlign: rtl ? "right" : "left",
            writingDirection: rtl ? "rtl" : "ltr",
            fontFamily: rtl && !passwordField ? "Vazirmatn_400Regular" : undefined,
          },
          passwordField && (rtl ? styles.passwordInputRtl : styles.passwordInputLtr),
          focused && styles.inputFocused,
          (error || invalid) && styles.inputError,
          style,
        ]}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={label}
        accessibilityHint={error ?? hint ?? props.accessibilityHint}
        allowFontScaling={props.allowFontScaling??true}
        accessibilityLanguage={language==="en"?"en-GB":language}
        accessibilityState={{ disabled: props.editable === false }}
        selectionColor={colors.primary}
      />

      {passwordField ? <Pressable
        accessibilityRole="button"
        accessibilityLabel={passwordVisible ? t("common.hidePassword") : t("common.showPassword")}
        accessibilityState={{disabled:props.editable===false,selected:passwordVisible}}
        disabled={props.editable===false}
        onPress={() => setPasswordVisible((current) => !current)}
        style={[
          styles.visibilityButton,
          rtl ? styles.visibilityLeft : styles.visibilityRight,
        ]}
      >
        <Ionicons
          name={passwordVisible ? "eye-off-outline" : "eye-outline"}
          size={22}
          color={(error || invalid) ? colors.danger : focused ? colors.primary : colors.textMuted}
        />
      </Pressable> : null}
    </View>;

  return <View style={[styles.wrapper, containerStyle]} onLayout={event=>setFieldWidth(event.nativeEvent.layout.width)}>
    {inline?<View style={[styles.inlineRow,{flexDirection:isRTL?"row-reverse":"row"}]}>{labelElement}{inputElement}</View>:<>{!hideLabel?labelElement:null}{inputElement}</>}
    {error
      ? <AppText variant="caption" accessibilityLiveRegion="polite" style={{ color: colors.danger }}>{error}</AppText>
      : hint
        ? <AppText variant="caption" muted>{hint}</AppText>
        : null}
  </View>;
});

const styles = StyleSheet.create({
  compactInput:{minHeight:44,paddingHorizontal:8,paddingVertical:6,fontSize:13,borderRadius:8},
  wrapper: {
    gap: spacing.sm,
    minWidth:0,maxWidth:"100%",
  },
  inlineRow:{alignItems:"center",gap:spacing.sm,minWidth:0},
  inlineLabel:{maxWidth:"38%",flexShrink:1},
  inlineInputShell:{flex:1,minWidth:0},
  focusedLabel: {
    color: colors.primary,
  },
  errorLabel: {
    color: colors.danger,
  },
  inputShell: {
    position: "relative",
  },
  input: {
    width: "100%",
    minHeight: touchTarget + 4,
    borderWidth: 1,
    borderColor: colors.controlBorder,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.text,
    backgroundColor: colors.surface,
    fontSize: typography.size.body,
  },
  passwordInputLtr: {
    paddingRight: touchTarget+spacing.sm+4,
  },
  passwordInputRtl: {
    paddingLeft: touchTarget+spacing.sm+4,
  },
  inputFocused: {
    borderColor: colors.primary,
    borderWidth: 1.5,
    backgroundColor: colors.fieldFocused,
  },
  inputError: {
    borderColor: colors.danger,
  },
  visibilityButton: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: touchTarget,
    alignItems: "center",
    justifyContent: "center",
  },
  visibilityRight: {
    right: 4,
  },
  visibilityLeft: {
    left: 4,
  },
});

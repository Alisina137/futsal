import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import {Modal,Pressable,ScrollView,StyleSheet,View,useWindowDimensions} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {useReducedMotion} from "../../hooks/useReducedMotion";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";

export function AdminConfirmModal({visible,target,reason,busy,error,onCancel,onConfirm}:{
  visible:boolean;target:string;reason:string;busy:boolean;error:string|null;
  onCancel:()=>void;onConfirm:()=>void;
}){
  const {t,isRTL}=useLocale();
  const {width,fontScale}=useWindowDimensions();const compact=width<420||fontScale>1.3;
  const reduced=useReducedMotion();
  return <Modal transparent animationType={reduced?"none":"fade"} visible={visible}
    onRequestClose={()=>{if(!busy)onCancel();}}>
    <SafeAreaView style={styles.backdrop} edges={["top","bottom","left","right"]}>
      <Pressable style={StyleSheet.absoluteFill} accessible={false} importantForAccessibility="no"
        disabled={busy} onPress={onCancel}/>
      <ScrollView testID="phase67-confirm-dialog" style={[styles.sheet,{flexGrow:0,maxHeight:"100%"}]} contentContainerStyle={[styles.sheetContent,compact&&{padding:spacing.md}]} keyboardShouldPersistTaps="handled" accessibilityViewIsModal>
        <View style={styles.icon}><Ionicons name="shield-checkmark-outline" color={colors.primary} size={28}/></View>
        <AppText accessibilityRole="header" variant="title" weight="bold">{t("phase7.admin.confirm" as never)}</AppText>
        <AppText muted>{t("phase7.admin.confirmBody" as never)}</AppText>
        <View style={styles.highlight}>
          <AppText variant="caption" muted>{t("phase7.admin.actionTarget" as never)}</AppText>
          <AppText weight="bold">{target}</AppText>
          {reason.trim()?<AppText variant="caption" muted>
            {t("phase7.admin.reason")}: {reason.trim()}
          </AppText>:null}
        </View>
        <AppText variant="caption" muted>{t("phase7.admin.confirmWarning" as never)}</AppText>
        {error?<AppText accessibilityRole="alert" style={{color:colors.danger}}>{error}</AppText>:null}
        <View style={[styles.actions,{flexDirection:compact?"column":isRTL?"row-reverse":"row"}]}>
          <Button testID="phase67-confirm-cancel" style={compact?styles.fullButton:styles.button} variant="secondary"
            label={t("phase7.admin.cancelAction" as never)} disabled={busy}
            onPress={onCancel}/>
          <Button testID="phase67-confirm-submit" style={compact?styles.fullButton:styles.button} label={t("phase7.admin.confirm" as never)}
            loading={busy} onPress={onConfirm}/>
        </View>
      </ScrollView>
    </SafeAreaView>
  </Modal>;
}
const styles=StyleSheet.create({
  backdrop:{flex:1,backgroundColor:"rgba(8,22,39,.68)",justifyContent:"center",
    alignItems:"center",padding:spacing.lg},
  sheet:{width:"100%",maxWidth:510,backgroundColor:colors.surface,
    borderRadius:radius.lg},
  sheetContent:{padding:spacing.xl,gap:spacing.md},
  icon:{height:52,width:52,borderRadius:radius.md,backgroundColor:colors.primarySoft,
    alignItems:"center",justifyContent:"center"},
  highlight:{borderWidth:1,borderColor:colors.border,backgroundColor:colors.surfaceMuted,
    borderRadius:radius.md,padding:spacing.md,gap:spacing.xs},
  actions:{flexDirection:"row",flexWrap:"wrap",gap:spacing.sm},
  button:{flex:1,minWidth:0},fullButton:{width:"100%"},
});

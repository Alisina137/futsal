import Ionicons from "@expo/vector-icons/Ionicons";
import {colors} from "@leaguekick/design-tokens";
import {Modal,Pressable,ScrollView,StyleSheet,View,KeyboardAvoidingView,Platform} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import type {ReactNode,ComponentProps} from "react";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "./AppText";
import {Button} from "./Button";

export function CompactActionButton(props:ComponentProps<typeof Button>){
  return <Button {...props} style={{minHeight:44,paddingHorizontal:8,paddingVertical:5,borderRadius:8,...props.style}} labelStyle={{fontSize:13,lineHeight:18,...props.labelStyle}}/>;
}
export function CompactActionHeader({title,busy=false,onClose}:{title:string;busy?:boolean;onClose:()=>void}){
  const {t,isRTL}=useLocale();
  return <View style={[styles.header,{flexDirection:isRTL?"row-reverse":"row"}]}>
    <Pressable accessibilityRole="button" accessibilityLabel={t("common.cancel")} disabled={busy} onPress={onClose} style={styles.back}><Ionicons name={isRTL?"chevron-forward":"chevron-back"} size={18} color={colors.primary}/></Pressable>
    <AppText weight="semibold" style={{flex:1,minWidth:0,fontSize:15,lineHeight:20}}>{title}</AppText>
  </View>;
}
export function CompactActionEditor({title,busy,error,onClose,children,footer}:{title:string;busy:boolean;error:string|null;onClose:()=>void;children:ReactNode;footer?:ReactNode}){
  return <Modal visible animationType="slide" onRequestClose={onClose}>
    <SafeAreaView style={styles.screen}>
      <CompactActionHeader title={title} busy={busy} onClose={onClose}/>
      <KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS==="ios"?"padding":undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={styles.content}>
          {error?<AppText accessibilityRole="alert" style={{color:colors.danger,fontSize:13,lineHeight:18}}>{error}</AppText>:null}
          {children}
        </ScrollView>
        {footer?<View style={styles.footer}>{footer}</View>:null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  </Modal>;
}
const styles=StyleSheet.create({
  screen:{flex:1,backgroundColor:colors.background},
  header:{minHeight:48,paddingHorizontal:10,alignItems:"center",gap:4,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:colors.border,backgroundColor:colors.surface},
  back:{width:44,height:44,alignItems:"center",justifyContent:"center"},
  content:{padding:10,gap:8},
  footer:{padding:10,gap:6,borderTopWidth:StyleSheet.hairlineWidth,borderColor:colors.border,backgroundColor:colors.surface},
});

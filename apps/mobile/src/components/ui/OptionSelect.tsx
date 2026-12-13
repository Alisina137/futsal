import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing,touchTarget} from "@leaguekick/design-tokens";
import {useState,type ReactNode} from "react";
import {Modal,Pressable,ScrollView,StyleSheet,View,useWindowDimensions,type StyleProp,type ViewStyle} from "react-native";
import {useSafeAreaInsets} from "react-native-safe-area-context";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "./AppText";

export type SelectOption<T extends string>={value:T;label:string;testID?:string};
type Props<T extends string>={
  label:string;hideLabel?:boolean;compact?:boolean;disabled?:boolean;value:T;options:readonly SelectOption<T>[];onChange:(value:T)=>void;
  testID?:string;displayValue?:string;inlineLabel?:boolean;leadingIcon?:keyof typeof Ionicons.glyphMap;containerStyle?:StyleProp<ViewStyle>;
  /** Optional second line rendered INSIDE the selector, never in a separate row. */
  supportingContent?:ReactNode;supportingAccessibilityText?:string;
};

/** A controlled select. Only choosing an option changes the value. Dismissal
 * via backdrop, close button or Android back leaves the selection unchanged. */
export function OptionSelect<T extends string>({label,value,options,onChange,testID,displayValue,inlineLabel=false,leadingIcon,containerStyle,supportingContent,supportingAccessibilityText,hideLabel=false,compact=false,disabled=false}:Props<T>){
  const {t,isRTL}=useLocale();
  const insets=useSafeAreaInsets();
  const {height}=useWindowDimensions();
  const [open,setOpen]=useState(false);
  const current=displayValue??options.find(option=>option.value===value)?.label??value;
  const direction=isRTL?"row-reverse":"row";
  const close=()=>setOpen(false);
  return <View style={[styles.wrapper,inlineLabel&&styles.inline,inlineLabel&&{flexDirection:direction},containerStyle]}>
    {!hideLabel?<AppText weight="medium" style={inlineLabel?styles.inlineLabel:undefined}>{label}</AppText>:null}
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label}
      accessibilityValue={{text:[current,supportingAccessibilityText].filter(Boolean).join(", ")}} accessibilityState={{expanded:open,disabled}} disabled={disabled}
      onPress={()=>setOpen(true)}
      style={({pressed})=>[styles.field,compact&&styles.compactField,supportingContent?styles.fieldWithSupporting:null,{flexDirection:direction},inlineLabel&&styles.inlineField,disabled&&{opacity:.55},pressed&&styles.pressed]}>
      {leadingIcon?<Ionicons name={leadingIcon} size={compact?16:19} color={colors.textMuted}/>:null}
      {supportingContent?<View style={styles.valueStack}>
        <AppText weight="semibold" numberOfLines={2} style={styles.stackedValue}>{current}</AppText>
        {supportingContent}
      </View>:<AppText weight="medium" numberOfLines={2} style={[styles.value,compact&&styles.compactValue]}>{current}</AppText>}
      <Ionicons name="chevron-down" size={compact?14:18} color={colors.textMuted}/>
    </Pressable>
    {open?<Modal visible transparent animationType="fade" onRequestClose={close}>
      <View style={[styles.overlay,{paddingTop:insets.top+spacing.sm,paddingBottom:insets.bottom+spacing.sm}]}>
        <Pressable testID={testID?testID+"-backdrop":undefined} style={StyleSheet.absoluteFill}
          accessibilityRole="button" accessibilityLabel={t("common.cancel")} onPress={close}/>
        <View accessibilityViewIsModal style={[styles.panel,{maxHeight:Math.max(160,Math.min(520,height-insets.top-insets.bottom-48))}]}>
          <View style={[styles.header,{flexDirection:direction}]}>
            <AppText variant="bodyLarge" weight="bold" style={styles.value}>{label}</AppText>
            <Pressable accessibilityRole="button" accessibilityLabel={t("common.cancel")} onPress={close} style={styles.close}>
              <Ionicons name="close" size={23} color={colors.text}/>
            </Pressable>
          </View>
          <ScrollView style={styles.list} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator>
            {options.map(option=>{
              const selected=option.value===value;
              return <Pressable key={option.value} testID={option.testID??(testID?testID+"-option-"+option.value:undefined)}
                accessibilityRole="radio" accessibilityLabel={option.label} accessibilityState={{checked:selected,selected}}
                onPress={()=>{close();if(!selected)onChange(option.value);}}
                style={({pressed})=>[styles.option,{flexDirection:direction},selected&&styles.selected,pressed&&styles.pressed]}>
                <AppText weight={selected?"semibold":"regular"} style={[styles.value,selected&&{color:colors.primary}]}>{option.label}</AppText>
                {selected?<Ionicons name="checkmark" size={20} color={colors.primary}/>:<View style={styles.checkSpace}/>}
              </Pressable>;
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>:null}
  </View>;
}
const styles=StyleSheet.create({
  compactField:{minHeight:44,paddingHorizontal:8,paddingVertical:4,borderRadius:8},
  fieldWithSupporting:{minHeight:62,paddingVertical:6},
  valueStack:{flex:1,minWidth:0,gap:2,justifyContent:"center"},
  stackedValue:{fontSize:15,lineHeight:20,flexShrink:1},
  compactValue:{fontSize:13,lineHeight:18},
  wrapper:{gap:spacing.xs,minWidth:0},
  inline:{alignItems:"center",gap:spacing.sm},
  inlineLabel:{flex:1,minWidth:0},
  inlineField:{flex:1.3},
  field:{minHeight:touchTarget,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface,
    borderRadius:radius.md,paddingHorizontal:spacing.sm,paddingVertical:spacing.xs,alignItems:"center",gap:spacing.xs,minWidth:0},
  value:{flex:1,minWidth:0},
  pressed:{backgroundColor:colors.primarySoft},
  overlay:{flex:1,justifyContent:"center",paddingHorizontal:spacing.md,backgroundColor:colors.overlay},
  panel:{width:"100%",maxWidth:420,alignSelf:"center",borderRadius:radius.lg,backgroundColor:colors.surface,overflow:"hidden",padding:spacing.sm},
  header:{alignItems:"center",gap:spacing.sm,paddingHorizontal:spacing.sm,paddingBottom:spacing.xs},
  close:{width:touchTarget,height:touchTarget,alignItems:"center",justifyContent:"center"},
  list:{flexGrow:0,flexShrink:1},
  option:{minHeight:touchTarget,paddingHorizontal:spacing.sm,paddingVertical:spacing.sm,
    alignItems:"center",gap:spacing.sm,borderRadius:radius.md},
  selected:{backgroundColor:colors.primarySoft},
  checkSpace:{width:20},
});

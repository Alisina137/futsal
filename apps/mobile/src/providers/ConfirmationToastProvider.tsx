import Ionicons from "@expo/vector-icons/Ionicons";
import {colors} from "@leaguekick/design-tokens";
import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from "react";
import {Pressable,StyleSheet,View} from "react-native";
import {useSafeAreaInsets} from "react-native-safe-area-context";
import {AppText} from "../components/ui/AppText";
import {useAuth} from "./AuthProvider";
import {useLocale} from "./LocaleProvider";

export const CONFIRMATION_TOAST_MS=5000;
type ShowConfirmation=(message:string|null)=>void;
const ToastContext=createContext<ShowConfirmation>(()=>{});
export function useConfirmationToast(){return useContext(ToastContext);}
export function ConfirmationToastProvider({children}:{children:ReactNode}){
 const {session}=useAuth(),{language,isRTL}=useLocale(),insets=useSafeAreaInsets();
 const actor=session?.user.id??null,actorRef=useRef(actor);actorRef.current=actor;
 const [toast,setToast]=useState<{message:string;actor:string|null;id:number}|null>(null);
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null),sequence=useRef(0);
 const dismiss=useCallback(()=>{if(timer.current!==null)clearTimeout(timer.current);timer.current=null;setToast(null);},[]);
 const show=useCallback((message:string|null)=>{
   if(!message?.trim())return;
   if(timer.current!==null)clearTimeout(timer.current);
   const id=++sequence.current;
   setToast({message,actor:actorRef.current,id});
   timer.current=setTimeout(()=>{if(sequence.current===id){timer.current=null;setToast(current=>current?.id===id?null:current);}},CONFIRMATION_TOAST_MS);
 },[]);
 useEffect(()=>{dismiss();return()=>{if(timer.current!==null)clearTimeout(timer.current);timer.current=null;};},[actor,dismiss]);
 const visible=toast?.actor===actor?toast:null;
 return <ToastContext.Provider value={show}>
  <View style={styles.root}>
   {children}
   {visible?<View pointerEvents="box-none" style={[styles.overlay,{top:insets.top+8}]}>
    <View testID="confirmation-toast" accessibilityLiveRegion="polite" style={[styles.toast,{flexDirection:isRTL?"row-reverse":"row"}]}>
     <Ionicons name="checkmark-circle" size={21} color={colors.success}/>
     <AppText weight="medium" style={{flex:1,fontSize:13}}>{visible.message}</AppText>
     <Pressable accessibilityRole="button" accessibilityLabel={language==="fa-AF"?"بستن پیام":language==="ps-AF"?"پیغام بند کړئ":"Dismiss confirmation"} onPress={dismiss} style={styles.close}>
      <Ionicons name="close" size={18} color={colors.textMuted}/>
     </Pressable>
    </View>
   </View>:null}
  </View>
 </ToastContext.Provider>;
}
const styles=StyleSheet.create({root:{flex:1},overlay:{position:"absolute",left:10,right:10,zIndex:1000,elevation:12,alignItems:"center"},toast:{width:"100%",maxWidth:480,minHeight:48,alignItems:"center",gap:8,paddingLeft:10,paddingRight:6,paddingVertical:4,borderRadius:8,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface,elevation:5,shadowColor:"#000",shadowOpacity:.14,shadowRadius:6,shadowOffset:{width:0,height:2}},close:{width:44,height:44,alignItems:"center",justifyContent:"center"}});

import {Alert,Platform,type AlertButton} from "react-native";
/** React Native Web Alert is not a functional confirmation dialog. Keep native
 * prompts unchanged and require affirmative browser confirmation before writes. */
export function ownerConfirm(title:string,message:string,buttons:AlertButton[]){
 if(Platform.OS!=="web"){Alert.alert(title,message,buttons);return;}
 const action=buttons.find(b=>b.style!=="cancel");
 if(!action?.onPress||buttons.filter(b=>b.style!=="cancel").length!==1)return;
 if(typeof window!=="undefined"&&window.confirm(title+"\n\n"+message+"\n\n"+action.text))action.onPress();
}

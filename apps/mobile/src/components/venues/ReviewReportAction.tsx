import {useRef,useState} from "react";
import {View} from "react-native";
import {spacing} from "@leaguekick/design-tokens";
import {trustApi} from "../../lib/api";
import {phase31Text} from "../../lib/phase31-review-text";
import {useLocale} from "../../providers/LocaleProvider";
import {useNetwork} from "../../providers/NetworkProvider";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {TextField} from "../ui/TextField";
export function ReviewReportAction({token,id}:{token:string;id:string}){
 const {language,t}=useLocale();const c=phase31Text[language];const {isOnline}=useNetwork();
 const [open,setOpen]=useState(false),[description,setDescription]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const lock=useRef(false);const identity=useRef(token+id);identity.current=token+id;
 async function send(){if(lock.current||!isOnline||description.trim().length<10)return;lock.current=true;setBusy(true);setMessage("");const actor=token+id;
 try{await trustApi.report(token,{targetType:"REVIEW",targetId:id,category:"OTHER",description:description.trim()});if(identity.current===actor){setOpen(false);setDescription("");setMessage(c.reported);}}
 catch{if(identity.current===actor)setMessage(c.reportError);}finally{lock.current=false;setBusy(false);}}
 return <View style={{gap:spacing.xs}}>
 {!open?<Button label={c.report} variant="ghost" disabled={!isOnline} onPress={()=>setOpen(true)}/>:<>
 <TextField label={c.reportHint} value={description} onChangeText={setDescription} multiline maxLength={1500}/>
 <Button label={c.report} variant="secondary" disabled={!isOnline||busy||description.trim().length<10} loading={busy} onPress={()=>void send()}/>
 <Button label={t("common.cancel")} variant="ghost" disabled={busy} onPress={()=>{setOpen(false);setDescription("");}}/>
 </>}
 {message?<AppText variant="caption" muted>{message}</AppText>:null}
 </View>;
}

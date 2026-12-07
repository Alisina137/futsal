import {colors,spacing} from "@leaguekick/design-tokens";
import {useCallback,useEffect,useRef,useState} from "react";
import {View} from "react-native";
import {adminApi,ApiRequestError,type TeamExtraSlot} from "../../lib/api";
import {formatCompetitionDateTime} from "../../lib/date-time";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {Card} from "../ui/Card";
import {TextField} from "../ui/TextField";
function countOrOne(value:string){const n=Number(value);return Number.isInteger(n)&&n>0&&n<=24?n:1;}
export function TeamSlotsAdminSection({token}:{token:string}){
  const {t,language}=useLocale();
  const [slots,setSlots]=useState<TeamExtraSlot[]>([]);
  const [error,setError]=useState<string|null>(null);
  const [busy,setBusy]=useState<string|null>(null);
  const [months,setMonths]=useState("1");
  const [paymentRef,setPaymentRef]=useState("");
  const [refresh,setRefresh]=useState(0);
  const [confirmSlot,setConfirmSlot]=useState<TeamExtraSlot|null>(null);
  const sequence=useRef(0);
  const activationLock=useRef(false);
  const load=useCallback(async()=>{
    const request=++sequence.current;setSlots([]);setConfirmSlot(null);setPaymentRef("");
    try{const data=await adminApi.teamSlots(token);if(request===sequence.current){setSlots(data.slots);setError(null);}}
    catch(e){if(request===sequence.current)setError(e instanceof ApiRequestError?e.message:t("tmBilling.loadError"));}
  },[token,t]);
  useEffect(()=>{void load();return()=>{sequence.current++;};},[load,refresh]);
  async function activate(slot:TeamExtraSlot){
    if(busy||activationLock.current||confirmSlot?.id!==slot.id)return;
    const count=Number(months);
    if(!Number.isInteger(count)||count<1||count>24){
      setError(t("tmBilling.invalidMonths"));return;
    }
    const ref=paymentRef.trim()||slot.paymentReference?.trim()||"";
    if(!ref){setError(t("tmBilling.paymentRequired"));return;}
    activationLock.current=true;setBusy(slot.id);setError(null);
    try{await adminApi.activateTeamSlot(token,slot.id,count,ref);
      setConfirmSlot(null);setPaymentRef("");setRefresh(v=>v+1);}
    catch(e){setError(e instanceof ApiRequestError?e.message:t("tmBilling.requestError"));}
    finally{activationLock.current=false;setBusy(null);}
  }
  return <Card style={{gap:spacing.md}}>
    <AppText variant="bodyLarge" weight="bold">{t("tmBilling.adminTitle")}</AppText>
    <AppText muted>{t("tmBilling.adminHint")}</AppText>
    <TextField label={t("phase7.admin.months")} value={months} keyboardType="number-pad" onChangeText={setMonths}/>
    <Button label={t("common.retry")} variant="secondary" onPress={()=>setRefresh(v=>v+1)}/>
    {error?<AppText style={{color:colors.danger}}>{error}</AppText>:null}
    {slots.length===0?<AppText muted>{t("tmBilling.noRequests")}</AppText>:null}
    {slots.map(slot=><View key={slot.id} style={{gap:spacing.xs,paddingVertical:spacing.md,
      borderTopWidth:1,borderColor:colors.border}}>
      <AppText weight="bold">{slot.displayName??slot.username??slot.userId}</AppText>
      <AppText variant="caption" muted>{slot.teamName??t("tmBilling.newTeamSlot")}</AppText>
      <AppText variant="caption" muted>{t("tmBilling.status")}: {slot.status}</AppText>
      <AppText variant="caption" muted>{slot.monthlyPriceAfn} AFN/{t("roles.month")}</AppText>
      <AppText variant="caption" muted>{t("tm1.expires")}: {slot.activeUntil?
        formatCompetitionDateTime(slot.activeUntil,language):t("tmBilling.awaiting")}</AppText>
      {slot.paymentReference?<AppText variant="caption" muted forceLtr>{slot.paymentReference}</AppText>:null}
      {slot.status==="PENDING"?<Button label={t("roles.confirmPaymentActivate")}
        disabled={busy!==null} loading={busy===slot.id} onPress={()=>{setConfirmSlot(slot);setPaymentRef(slot.paymentReference??"");}}/>:null}
      {confirmSlot?.id===slot.id?<Card style={{gap:spacing.sm,backgroundColor:colors.primarySoft}}>
        <TextField label={t("roles.paymentReference")} value={paymentRef} onChangeText={setPaymentRef}/>
        <AppText weight="bold">{slot.displayName??slot.username??slot.userId} · {countOrOne(months)} × {slot.monthlyPriceAfn} AFN</AppText>
        <AppText muted variant="caption" forceLtr>{paymentRef.trim()||slot.paymentReference||"Payment reference required"}</AppText>
        <Button label={t("roles.confirmPaymentActivate")} disabled={busy!==null||!Number.isInteger(Number(months))||Number(months)<1||Number(months)>24||!(paymentRef.trim()||slot.paymentReference)}
          loading={busy===slot.id} onPress={()=>void activate(slot)}/>
        <Button label={t("common.cancel")} variant="secondary" onPress={()=>setConfirmSlot(null)}/>
      </Card>:null}
    </View>)}
  </Card>;
}

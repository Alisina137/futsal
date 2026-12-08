import {pageAfterEmpty} from "../../lib/api-request-policy";
import {colors,spacing} from "@leaguekick/design-tokens";
import {useCallback,useEffect,useRef,useState} from "react";
import {View} from "react-native";
import {adminApi,ApiRequestError,type TeamExtraSlot} from "../../lib/api";
import {subscriptionStatusKey} from "../../lib/phase67-layout";
import {formatCompetitionDateTime} from "../../lib/date-time";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {Card} from "../ui/Card";
import {TextField} from "../ui/TextField";
function countOrOne(value:string){const n=Number(value);return Number.isInteger(n)&&n>0&&n<=24?n:1;}
export function TeamSlotsAdminSection({token,refreshVersion=0,onChanged}:{token:string;refreshVersion?:number;onChanged?:()=>void}){
  const {t,language,isRTL}=useLocale();
  const dir=isRTL?"row-reverse":"row";
  const [slots,setSlots]=useState<TeamExtraSlot[]>([]);
  const [q,setQ]=useState(""),[filter,setFilter]=useState<"ALL"|"PENDING"|"ACTIVE"|"EXPIRED"|"CANCELLED">("ALL");
  const [page,setPage]=useState(1),[total,setTotal]=useState(0),[loading,setLoading]=useState(true);
  const copy={search:t("phase67.searchTeamSubscriptions"),all:t("phase67.all"),prev:t("phase67.previous"),next:t("phase67.next")};
  const [error,setError]=useState<string|null>(null);
  const [busy,setBusy]=useState<string|null>(null);
  const [months,setMonths]=useState("1");
  const [paymentRef,setPaymentRef]=useState("");
  const [refresh,setRefresh]=useState(0);
  const [confirmSlot,setConfirmSlot]=useState<TeamExtraSlot|null>(null);
  const sequence=useRef(0);
  const activationLock=useRef(false);
  const load=useCallback(async()=>{
    const request=++sequence.current;setSlots([]);setTotal(0);setLoading(true);setConfirmSlot(null);setPaymentRef("");setError(null);
    try{const data=await adminApi.subscriptionDirectory(token,{kind:"EXTRA_TEAM",q:q.trim(),page,pageSize:20,...(filter==="ALL"?{}:{status:filter})});if(request===sequence.current){if(page>1&&data.items.length===0){setPage(pageAfterEmpty(data.page,data.total,20));return;}setSlots(data.items);setTotal(data.total);}}
    catch(e){if(request===sequence.current)setError(e instanceof ApiRequestError?e.message:t("tmBilling.loadError"));}
    finally{if(request===sequence.current)setLoading(false);}
  },[token,t,page,q,filter]);
  useEffect(()=>{const timer=setTimeout(()=>void load(),250);return()=>{clearTimeout(timer);sequence.current++;};},[load,refresh,refreshVersion]);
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
      setConfirmSlot(null);setPaymentRef("");setRefresh(v=>v+1);onChanged?.();}
    catch(e){setError(e instanceof ApiRequestError?e.message:t("tmBilling.requestError"));}
    finally{activationLock.current=false;setBusy(null);}
  }
  return <Card style={{gap:spacing.md}}>
    <AppText variant="bodyLarge" weight="bold">{t("tmBilling.adminTitle")}</AppText>
    <AppText muted>{t("tmBilling.adminHint")}</AppText>
    <TextField label={copy.search} value={q} onChangeText={v=>{setQ(v);setPage(1);setConfirmSlot(null);setSlots([]);}}/>
    <View style={{flexDirection:dir,flexWrap:"wrap",gap:spacing.sm}}>{(["ALL","PENDING","ACTIVE","EXPIRED","CANCELLED"] as const).map(v=><Button key={v} label={v==="ALL"?copy.all:t(subscriptionStatusKey(v))} variant="secondary" selected={filter===v} disabled={busy!==null} onPress={()=>{setFilter(v);setPage(1);setSlots([]);setConfirmSlot(null);}}/>)}</View>
    <Button label={t("common.retry")} variant="secondary" onPress={()=>setRefresh(v=>v+1)}/>
    {error?<AppText accessibilityLiveRegion="polite" style={{color:colors.danger}}>{error}</AppText>:null}
    {loading?<AppText muted>{t("common.loading")}</AppText>:!error&&slots.length===0?<AppText muted>{t("tmBilling.noRequests")}</AppText>:null}
    {slots.map(slot=><View testID={`phase67-slot-${slot.id}`} key={slot.id} style={{gap:spacing.xs,paddingVertical:spacing.md,
      borderTopWidth:1,borderColor:colors.border}}>
      <AppText weight="bold">{slot.displayName??slot.username??slot.userId}</AppText>
      <AppText variant="caption" muted>{slot.teamName??t("tmBilling.newTeamSlot")}</AppText>
      <AppText variant="caption" muted>{t("tmBilling.status")}: {t(subscriptionStatusKey(slot.status))}</AppText>
      <AppText variant="caption" muted>{slot.monthlyPriceAfn} AFN/{t("roles.month")}</AppText>
      <AppText variant="caption" muted>{t("tm1.expires")}: {slot.activeUntil?
        formatCompetitionDateTime(slot.activeUntil,language):t("tmBilling.awaiting")}</AppText>
      {slot.paymentReference?<AppText variant="caption" muted forceLtr>{slot.paymentReference}</AppText>:null}
      {slot.status==="PENDING"?<Button testID="phase67-select-slot" label={t("roles.confirmPaymentActivate")}
        disabled={busy!==null} loading={busy===slot.id} onPress={()=>{setConfirmSlot(slot);setPaymentRef(slot.paymentReference??"");setMonths("1");}}/>:null}
      {confirmSlot?.id===slot.id?<Card testID="phase67-slot-form" style={{gap:spacing.sm,backgroundColor:colors.primarySoft}}>
        <TextField label={t("phase7.admin.months")} value={months} keyboardType="number-pad" forceLtr onChangeText={setMonths}/>
        <TextField label={t("roles.paymentReference")} value={paymentRef} forceLtr onChangeText={setPaymentRef}/>
        <AppText weight="bold">{slot.displayName??slot.username??slot.userId} · {t("phase67.paymentSummary",{months:countOrOne(months),amount:countOrOne(months)*slot.monthlyPriceAfn})}</AppText>
        <AppText muted variant="caption" forceLtr={Boolean(paymentRef.trim()||slot.paymentReference)}>{paymentRef.trim()||slot.paymentReference||t("tmBilling.paymentRequired")}</AppText>
        <Button label={t("roles.confirmPaymentActivate")} disabled={busy!==null||!Number.isInteger(Number(months))||Number(months)<1||Number(months)>24||!(paymentRef.trim()||slot.paymentReference)}
          loading={busy===slot.id} onPress={()=>void activate(slot)}/>
        <Button label={t("common.cancel")} variant="secondary" onPress={()=>setConfirmSlot(null)}/>
      </Card>:null}
    </View>)}
    <AppText muted variant="caption">{t("phase67.page",{page,pages:Math.max(1,Math.ceil(total/20))})}</AppText><View style={{flexDirection:dir,flexWrap:"wrap",gap:spacing.sm}}><Button label={copy.prev} variant="secondary" disabled={loading||busy!==null||page<=1} onPress={()=>setPage(p=>p-1)}/><Button label={copy.next} variant="secondary" disabled={loading||busy!==null||page*20>=total} onPress={()=>setPage(p=>p+1)}/></View>
  </Card>;
}

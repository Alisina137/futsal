import {useEffect,useState} from "react";
import {View} from "react-native";
import {paidRoleSchema,type PaidRole} from "@leaguekick/contracts";
import {colors,spacing} from "@leaguekick/design-tokens";
import {adminApi} from "../../lib/api";
import {useLocale} from "../../providers/LocaleProvider";
import {Card} from "../ui/Card";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {TextField} from "../ui/TextField";
import type {AdminAction} from "./admin-action";
import {parseMonthlyPrice,isPaidRolePriceCatalog} from "../../lib/paid-role-pricing";

const roles=paidRoleSchema.options;
export function PaidRolePricePanel({token,busy,action,refreshVersion}:{token:string;busy:boolean;action:AdminAction;refreshVersion:number}){
 const {t,isRTL}=useLocale();
 const [catalog,setCatalog]=useState<Record<PaidRole,number>|null>(null);
 const [draft,setDraft]=useState<Partial<Record<PaidRole,string>>>({});
 const [failed,setFailed]=useState(false),[revision,setRevision]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setCatalog(null);setDraft({});setFailed(false);
  void adminApi.paidRolePrices(token,controller.signal).then(({prices})=>{
   if(!isPaidRolePriceCatalog(prices))throw Error("Invalid price catalog");
   if(!controller.signal.aborted){setCatalog(prices);setDraft(Object.fromEntries(roles.map(r=>[r,String(prices[r])])));}
  }).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
  return()=>controller.abort();
 },[token,revision,refreshVersion]);
 return <Card testID="phase84-price-panel" style={{gap:spacing.md}}>
   <AppText variant="bodyLarge" weight="bold">{t("phase84.priceTitle")}</AppText>
   <AppText muted>{t("phase84.priceHint")}</AppText>
   {!catalog?<AppText accessibilityLiveRegion="polite" muted>{t(failed?"phase84.priceUnavailable":"common.loading")}</AppText>:null}
   {catalog?roles.map(role=>{
    const label=t(role==="VENUE_OWNER"?"roles.venueOwner":role==="TEAM_MANAGER"?"roles.teamOwner":"role.COMPETITION_ADMIN");
    const value=draft[role]??"",next=parseMonthlyPrice(value),old=catalog[role];
    return <View key={role} style={{gap:spacing.sm,borderTopWidth:1,borderTopColor:colors.border,paddingTop:spacing.md}}>
      <View style={{flexDirection:isRTL?"row-reverse":"row",alignItems:"center",justifyContent:"space-between",gap:spacing.sm,flexWrap:"wrap"}}>
        <AppText weight="semibold" style={{flexShrink:1}}>{label}</AppText><AppText forceLtr weight="bold">{old} AFN</AppText>
      </View>
      <TextField testID={"phase84-price-"+role} label={t("phase84.monthlyPrice")} value={value} onChangeText={v=>setDraft(prev=>({...prev,[role]:v}))} keyboardType="number-pad" forceLtr editable={!busy} error={next===null?t("phase84.invalidPrice"):undefined}/>
      <Button testID={"phase84-save-"+role} label={t("common.save")} variant="secondary" disabled={busy||next===null||next===old} onPress={()=>{
       if(next===null||next===old)return;
       void action(async()=>{
        const result=await adminApi.updatePaidRolePrice(token,role,{monthlyPriceAfn:next,expectedMonthlyPriceAfn:old});
        if(!isPaidRolePriceCatalog(result.prices))throw Error("Invalid price catalog response");
        setCatalog(result.prices);setDraft(Object.fromEntries(roles.map(r=>[r,String(result.prices[r])])));
       },t("phase84.priceSaved"),true,t("phase84.priceChange",{role:label,old,next}));
      }}/>
    </View>;
   }):null}
   <Button variant="ghost" label={t("common.retry")} disabled={busy||(!catalog&&!failed)} onPress={()=>setRevision(r=>r+1)}/>
 </Card>;
}

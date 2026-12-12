import {useState,useEffect} from "react";
import {staffPaymentSummarySchema,type StaffPaymentSummary} from "@leaguekick/contracts";
import {ownerApi} from "../../lib/api";
import {useAuth} from "../../providers/AuthProvider";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {Card} from "../ui/Card";
import {formatCompetitionDateTime} from "../../lib/date-time";
export function OwnerReceiptPanel({bookingId}:{bookingId:string}){
 const {session}=useAuth(),{t,language}=useLocale();
 const token=session?.accessToken;
 const [open,setOpen]=useState(false),[data,setData]=useState<StaffPaymentSummary|null>(null),[error,setError]=useState(false),[loading,setLoading]=useState(false);
 useEffect(()=>{let live=true;setData(null);setError(false);if(open&&token){setLoading(true);void ownerApi.bookingReceipts(token,bookingId).then(r=>{if(live)setData(staffPaymentSummarySchema.parse(r));}).catch(()=>{if(live)setError(true);}).finally(()=>{if(live)setLoading(false);});}return()=>{live=false;};},[open,token,bookingId]);
 return <Card><Button variant="secondary" label={t(open?"phase85.cancel":"phase87.receiptHistory")} onPress={()=>setOpen(v=>!v)}/>
 {open?<>{loading?<AppText muted>…</AppText>:error?<AppText accessibilityRole="alert">{t("phase87.loadError")}</AppText>:data?<><AppText>{t("phase87.quoted")}: {data.priceAfn}</AppText><AppText weight="bold">{t("phase87.received")}: {data.receivedAfn}</AppText><AppText>{t("phase87.remaining")}: {Math.max(0,data.priceAfn-data.receivedAfn)}</AppText>{data.receipts.map(r=><AppText key={r.id} muted>{r.amountAfn} AFN · {t(r.method==="CASH"?"phase87.cash":"phase87.transfer")} · {formatCompetitionDateTime(r.recordedAt,language)}</AppText>)}</>:null}</>:null}</Card>;
}

import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, radius, spacing } from "@leaguekick/design-tokens";
import type { AdminDashboardResponse, AdminUserDto, AdminVenueDto, AdminRoleSubscriptionDto, SubscriptionPaymentDto, PlatformSettingsDto, AdminAuditLogDto } from "@leaguekick/contracts";
import { Pressable, View } from "react-native";
import {useState,useEffect} from "react";
import {useLocale} from "../../providers/LocaleProvider";
import {formatCompetitionDateTime} from "../../lib/date-time";
import { AppText } from "../ui/AppText";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { TextField } from "../ui/TextField";
import { adminApi,ApiRequestError } from "../../lib/api";
import type {AdminSubscriptionDirectoryFilter} from "@leaguekick/contracts";
import { styles } from "./AdminStyles";

export function SubscriptionsSection({ roleSubscriptions, venues, payments, paymentVenueId, setPayments, setPaymentVenueId, months, setMonths, amountAfn, setAmountAfn, paymentRef, setPaymentRef, trialHours, setTrialHours, reason, setReason, busy, action, token, t, isRTL,refreshVersion=0 }: any) {
  const {language}=useLocale();
  const copy=language==="fa-AF"?{search:"جستجوی اشتراک",all:"همه",select:"انتخاب",renew:"تمدید",expires:"تاریخ انقضا",previous:"قبلی",next:"بعدی",unlimited:"بدون تاریخ انقضا",hint:"مرجع پرداخت و مدت را برای مورد انتخاب‌شده بررسی کنید."}:language==="ps-AF"?{search:"ګډون ولټوئ",all:"ټول",select:"وټاکئ",renew:"تمدید",expires:"د پای نېټه",previous:"مخکینی",next:"بل",unlimited:"بې پای نېټې",hint:"د ټاکل شوي حساب لپاره موده او د تادیې مرجع وګورئ."}:{search:"Search subscriptions",all:"All",select:"Select",renew:"Renew",expires:"Expires",previous:"Previous",next:"Next",unlimited:"No expiry date",hint:"Review the duration and payment reference for the selected record."};
  const [target,setTarget]=useState("");
  const [q,setQ]=useState(""),[status,setStatus]=useState<"ALL"|NonNullable<AdminSubscriptionDirectoryFilter["status"]>>("ALL");
  const [rolePage,setRolePage]=useState(1),[venuePage,setVenuePage]=useState(1);
  const select=(key:string,ref="")=>{setTarget(key);setPaymentRef(ref);setMonths("1");setReason("");setAmountAfn("");setTrialHours("72");setPaymentVenueId("");setPayments([]);};
  useEffect(()=>{setTarget("");setPaymentRef("");setReason("");},[token]);
  const [roles,setRoles]=useState<AdminRoleSubscriptionDto[]>([]);
  const [venueRows,setVenueRows]=useState<AdminVenueDto[]>([]);
  const [roleTotal,setRoleTotal]=useState(0),[venueTotal,setVenueTotal]=useState(0);
  const [roleLoading,setRoleLoading]=useState(true),[venueLoading,setVenueLoading]=useState(true);
  const [roleError,setRoleError]=useState(""),[venueError,setVenueError]=useState("");
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    const ctrl=new AbortController();setRoles([]);setRoleTotal(0);setRoleLoading(true);setRoleError("");
    const timer=setTimeout(()=>{void adminApi.subscriptionDirectory<AdminRoleSubscriptionDto>(token,{kind:"PAID_ROLE",q:q.trim(),page:rolePage,pageSize:20,...(status==="ALL"?{}:{status})},ctrl.signal)
      .then(data=>{if(ctrl.signal.aborted)return;if(rolePage>1&&data.items.length===0){setRolePage(Math.max(1,Math.ceil(data.total/20)));return;}setRoles(data.items);setRoleTotal(data.total);})
      .catch(e=>{if(!ctrl.signal.aborted)setRoleError(e instanceof ApiRequestError?e.message:t("phase7.admin.loadError"));})
      .finally(()=>{if(!ctrl.signal.aborted)setRoleLoading(false);});},250);
    return()=>{clearTimeout(timer);ctrl.abort();};
  },[token,q,status,rolePage,revision,refreshVersion]);
  useEffect(()=>{
    const ctrl=new AbortController();setVenueRows([]);setVenueTotal(0);setVenueLoading(true);setVenueError("");
    const timer=setTimeout(()=>{void adminApi.subscriptionDirectory<AdminVenueDto>(token,{kind:"VENUE",q:q.trim(),page:venuePage,pageSize:20,...(status==="ALL"?{}:{status})},ctrl.signal)
      .then(data=>{if(ctrl.signal.aborted)return;if(venuePage>1&&data.items.length===0){setVenuePage(Math.max(1,Math.ceil(data.total/20)));return;}setVenueRows(data.items);setVenueTotal(data.total);})
      .catch(e=>{if(!ctrl.signal.aborted)setVenueError(e instanceof ApiRequestError?e.message:t("phase7.admin.loadError"));})
      .finally(()=>{if(!ctrl.signal.aborted)setVenueLoading(false);});},250);
    return()=>{clearTimeout(timer);ctrl.abort();};
  },[token,q,status,venuePage,revision,refreshVersion]);
  useEffect(()=>{setTarget("");setPaymentRef("");setReason("");setPaymentVenueId("");setPayments([]);},[q,status,rolePage,venuePage,revision,refreshVersion]);
  const date=(raw:string|null)=>raw?formatCompetitionDateTime(raw,language):"—";
  return <>
    <Card style={styles.panel}><TextField label={copy.search} value={q} onChangeText={v=>{setQ(v);setRolePage(1);setVenuePage(1);}}/><View style={{flexDirection:"row",flexWrap:"wrap",gap:spacing.sm}}>{(["ALL","PENDING","ACTIVE","TRIAL","EXPIRED","CANCELLED","NOT_STARTED"] as const).map(v=><Button key={v} label={v==="ALL"?copy.all:v} variant="secondary" disabled={status===v} onPress={()=>{setStatus(v);setRolePage(1);setVenuePage(1);}}/>)}</View><AppText muted>{copy.hint}</AppText><Button label={t("common.retry")} variant="secondary" onPress={()=>setRevision(r=>r+1)} disabled={busy}/></Card>
    <Card style={styles.panel}>
      <View style={styles.tableHeader}>
        <View style={{flex:1}}>
          <AppText variant="bodyLarge" weight="bold">{t("roles.paidRoleRequests")}</AppText>
          <AppText muted>{t("roles.paidRoleRequestsBody")}</AppText>
        </View>
        <View style={styles.countBadge}><AppText variant="caption" weight="bold">{roleTotal}</AppText></View>
      </View>
      {roleError?<AppText style={{color:colors.danger}}>{roleError}</AppText>:roleLoading?<AppText muted>{t("common.loading")}</AppText>:roles.length===0?<AppText muted>{t("roles.noPaidRoleRequests")}</AppText>:roles.map((subscription:AdminRoleSubscriptionDto)=><View key={`${subscription.userId}:${subscription.role}`} style={[styles.dataRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <View style={{flex:1,minWidth:240}}>
          <AppText weight="bold">{subscription.displayName}</AppText>
          {subscription.username?<AppText variant="caption" muted forceLtr>@{subscription.username}</AppText>:null}
          <AppText variant="caption" muted>{t(subscription.role==="VENUE_OWNER"?"roles.venueOwner":"roles.teamOwner")} · {subscription.monthlyPriceAfn} AFN/{t("roles.month")}</AppText>
          <AppText variant="caption" muted>{copy.expires}: {date(subscription.activeUntil)}</AppText>
          {subscription.paymentReference?<AppText variant="caption" muted forceLtr>{t("roles.paymentReference")}: {subscription.paymentReference}</AppText>:null}
        </View>
        <View style={subscription.status==="ACTIVE"?styles.statusSuccess:styles.statusDanger}>
          <AppText variant="caption" weight="bold" style={{color:subscription.status==="ACTIVE"?colors.success:colors.warning}}>{t(`roles.subscription.${subscription.status}` as never)}</AppText>
        </View>
        <Button label={target===subscription.userId+":"+subscription.role?copy.select:subscription.status==="ACTIVE"?copy.renew:copy.select} variant="secondary" disabled={busy||target===subscription.userId+":"+subscription.role} onPress={()=>select(subscription.userId+":"+subscription.role,subscription.status==="PENDING"?subscription.paymentReference??"":"")}/>
        {target===subscription.userId+":"+subscription.role?<View style={{gap:spacing.sm,minWidth:200}}><TextField label={t("phase7.admin.months")} value={months} onChangeText={setMonths} keyboardType="number-pad" forceLtr/><TextField label={t("roles.paymentReference")} value={paymentRef} onChangeText={setPaymentRef} forceLtr/><AppText weight="semibold">{Number(months)>0?Number(months)*subscription.monthlyPriceAfn:0} AFN</AppText><Button
          label={subscription.status==="ACTIVE"?copy.renew:t("roles.confirmPaymentActivate")}
          onPress={()=>void action(
            ()=>adminApi.activateRoleSubscription(token,subscription.userId,subscription.role,{
              months:Number(months),
              paymentReference:paymentRef.trim(),
            }),
            t("phase7.admin.activated"),true,subscription.displayName+" · "+subscription.role+" · "+months+" × "+subscription.monthlyPriceAfn+" AFN · "+paymentRef.trim(),
          )}
          disabled={busy||paymentRef.trim().length<3||Number(months)<1||Number(months)>24||!Number.isInteger(Number(months))}
        /></View>:null}
      </View>)}
      <View style={{flexDirection:"row",gap:spacing.sm}}><Button label={copy.previous} variant="secondary" disabled={roleLoading||rolePage<=1} onPress={()=>setRolePage(p=>p-1)}/><Button label={copy.next} variant="secondary" disabled={roleLoading||rolePage*20>=roleTotal} onPress={()=>setRolePage(p=>p+1)}/></View>
    </Card>
    <Card style={styles.panel}>
      <AppText variant="bodyLarge" weight="bold">{t("phase7.admin.payments")}</AppText>
      <TextField label={t("phase7.admin.reason")} value={reason} onChangeText={setReason}/>
      <AppText variant="caption" muted>Choose a venue below to activate a subscription, extend a trial, or inspect payment history.</AppText>
    </Card>

    {venueError?<AppText style={{color:colors.danger}}>{venueError}</AppText>:venueLoading?<AppText muted>{t("common.loading")}</AppText>:null}
    {venueRows.map((venue: AdminVenueDto) => <Card key={venue.id} style={styles.panel}>
      <View style={[styles.tableHeader, { flexDirection: isRTL ? "row-reverse" : "row" }]}>
        <View style={{ flex: 1 }}>
          <AppText weight="bold">{venue.name}</AppText>
          <AppText variant="caption" muted>{venue.city} · {venue.subscriptionState}</AppText>
          <AppText variant="caption" muted>{copy.expires}: {venue.subscriptionState==="ACTIVE"&&!venue.activeUntil?copy.unlimited:date(venue.subscriptionState==="TRIAL"?venue.trialEndsAt:venue.activeUntil)}</AppText>
        </View>
        <AppText variant="caption" muted forceLtr>{venue.id}</AppText>
      </View>
      <Button label={copy.select} variant="secondary" disabled={busy||target===venue.id} onPress={()=>select(venue.id)}/>
      {target===venue.id?<><View style={styles.formGrid}>
        <TextField label={t("phase7.admin.months")} value={months} onChangeText={setMonths} keyboardType="number-pad" forceLtr containerStyle={styles.smallField}/>
        <TextField label={t("phase7.admin.amount")} value={amountAfn} onChangeText={setAmountAfn} keyboardType="number-pad" forceLtr containerStyle={styles.smallField}/>
        <TextField label={t("phase7.admin.paymentReference")} value={paymentRef} onChangeText={setPaymentRef} forceLtr containerStyle={styles.flexField}/>
      </View>
      <View style={styles.rowActions}>
        <Button label={t("phase7.admin.activate")} onPress={() => void action(
          () => adminApi.activateSubscription(token, venue.id, { months: Number(months), amountAfn: Number(amountAfn), provider: "MANUAL", providerReference: paymentRef, note: reason }),
          t("phase7.admin.activated"),true,venue.name+" · "+months+" month(s) · "+amountAfn+" AFN · "+paymentRef,
        )} disabled={busy||(venue.subscriptionState==="ACTIVE"&&!venue.activeUntil) || reason.trim().length < 3||paymentRef.trim().length<3||
          !Number.isInteger(Number(months))||Number(months)<1||Number(months)>24||
          !Number.isInteger(Number(amountAfn))||Number(amountAfn)<1}/>
        <TextField label={t("phase7.admin.trialHours")} value={trialHours} onChangeText={setTrialHours} keyboardType="number-pad" forceLtr containerStyle={styles.smallField}/>
        <Button label={t("phase7.admin.extendTrial")} onPress={() => void action(
          () => adminApi.extendTrial(token, venue.id, { hours: Number(trialHours), reason }),
          t("phase7.admin.updated"),true,venue.name+" · "+trialHours+" h",
        )} disabled={busy || reason.trim().length < 3||venue.subscriptionState==="ACTIVE"||venue.subscriptionState==="NOT_STARTED"||!Number.isInteger(Number(trialHours))||Number(trialHours)<1||Number(trialHours)>720} variant="secondary"/>
        <Button label={t("phase7.admin.paymentHistory")} onPress={() => void action(async () => {
          const result = await adminApi.payments(token, venue.id);
          setPaymentVenueId(venue.id);
          setPayments(result.payments);
        }, t("phase7.admin.paymentsLoaded"), false)} variant="secondary"/>
      </View></>:null}
    </Card>)}
    <View style={{flexDirection:"row",gap:spacing.sm}}><Button label={copy.previous} variant="secondary" disabled={venueLoading||venuePage<=1} onPress={()=>setVenuePage(p=>p-1)}/><Button label={copy.next} variant="secondary" disabled={venueLoading||venuePage*20>=venueTotal} onPress={()=>setVenuePage(p=>p+1)}/></View>

    {paymentVenueId ? <Card style={styles.panel}>
      <AppText variant="bodyLarge" weight="bold">{t("phase7.admin.paymentHistory")}</AppText>
      <AppText variant="caption" muted forceLtr>{paymentVenueId}</AppText>
      {payments.length === 0 ? <AppText muted>{t("phase7.subscription.noPayments")}</AppText> : payments.map((payment: SubscriptionPaymentDto) => <View key={payment.id} style={styles.dataRow}>
        <View style={{ flex: 1 }}>
          <AppText weight="semibold" forceLtr>{payment.amountAfn} AFN · {payment.provider}</AppText>
          <AppText variant="caption" muted>{t(`phase7.payment.${payment.status}` as never)}</AppText>
        </View>
        {payment.status === "RECORDED" ? <Button label={t("phase7.admin.voidPayment")} onPress={() => void action(
          () => adminApi.voidPayment(token, payment.id, reason),
          t("phase7.admin.updated"),true,payment.id+" · "+payment.amountAfn+" AFN",
        )} disabled={busy || reason.trim().length < 3} variant="danger"/> : null}
      </View>)}
    </Card> : null}
  </>;
}


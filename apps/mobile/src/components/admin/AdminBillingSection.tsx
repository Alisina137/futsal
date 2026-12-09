import { colors, spacing } from "@leaguekick/design-tokens";
import type { AdminVenueDto, AdminRoleSubscriptionDto, SubscriptionPaymentDto } from "@leaguekick/contracts";
import { Pressable, View,useWindowDimensions } from "react-native";
import {useState,useEffect} from "react";
import type { TranslationKey } from "@leaguekick/localization";
import {billingWide,subscriptionStatusKey} from "../../lib/phase67-layout";
import {useLocale} from "../../providers/LocaleProvider";
import {formatCompetitionDateTime} from "../../lib/date-time";
import { AppText } from "../ui/AppText";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { TextField } from "../ui/TextField";
import { adminApi,ApiRequestError } from "../../lib/api";
import type {AdminSubscriptionDirectoryFilter} from "@leaguekick/contracts";
import { styles } from "./AdminStyles";

export type SubscriptionsSectionProps = {
  payments: SubscriptionPaymentDto[];
  paymentVenueId: string;
  setPayments: (value: SubscriptionPaymentDto[]) => void;
  setPaymentVenueId: (value: string) => void;
  months: string;
  setMonths: (value: string) => void;
  amountAfn: string;
  setAmountAfn: (value: string) => void;
  paymentRef: string;
  setPaymentRef: (value: string) => void;
  trialHours: string;
  setTrialHours: (value: string) => void;
  reason: string;
  setReason: (value: string) => void;
  busy: boolean;
  action: (task: () => Promise<unknown>, success: string, refresh?: boolean, target?: string) => Promise<void>;
  token: string;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  isRTL: boolean;
  refreshVersion?: number;
};

export function SubscriptionsSection({ payments, paymentVenueId, setPayments, setPaymentVenueId, months, setMonths, amountAfn, setAmountAfn, paymentRef, setPaymentRef, trialHours, setTrialHours, reason, setReason, busy, action, token, t, isRTL,refreshVersion=0 }: SubscriptionsSectionProps) {
  const {language}=useLocale();
  const {width,fontScale}=useWindowDimensions();
  const [panelWidth,setPanelWidth]=useState(0);
  const wide=billingWide(panelWidth?Math.max(0,panelWidth-2*spacing.lg):Math.max(0,width-96),fontScale);
  const dir=isRTL?"row-reverse":"row";
  const fieldStyle=wide?styles.smallField:styles.fullField;
  const statusLabel=(v:string)=>t(subscriptionStatusKey(v));
  const copy={search:t("phase67.searchSubscriptions"),all:t("phase67.all"),select:t("phase67.select"),renew:t("phase67.renew"),expires:t("phase67.expires"),previous:t("phase67.previous"),next:t("phase67.next"),unlimited:t("phase67.unlimited"),hint:t("phase67.reviewPayment")};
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
    <Card style={styles.panel} onLayout={e=>setPanelWidth(e.nativeEvent.layout.width)}><TextField label={copy.search} value={q} onChangeText={v=>{setQ(v);setRolePage(1);setVenuePage(1);}}/><View style={{flexDirection:dir,flexWrap:"wrap",gap:spacing.sm}}>{(["ALL","PENDING","ACTIVE","TRIAL","EXPIRED","CANCELLED","NOT_STARTED"] as const).map(v=><Button key={v} label={v==="ALL"?copy.all:statusLabel(v)} variant="secondary" selected={status===v} disabled={busy} onPress={()=>{setStatus(v);setRolePage(1);setVenuePage(1);}}/>)}</View><AppText muted>{copy.hint}</AppText><Button label={t("common.retry")} variant="secondary" onPress={()=>setRevision(r=>r+1)} disabled={busy}/></Card>
    <Card style={styles.panel}>
      <View style={styles.tableHeader}>
        <View style={{flex:1}}>
          <AppText variant="bodyLarge" weight="bold">{t("roles.paidRoleRequests")}</AppText>
          <AppText muted>{t("roles.paidRoleRequestsBody")}</AppText>
        </View>
        <View style={styles.countBadge}><AppText variant="caption" weight="bold">{roleTotal}</AppText></View>
      </View>
      {roleError?<AppText style={{color:colors.danger}}>{roleError}</AppText>:roleLoading?<AppText muted accessibilityLiveRegion="polite">{t("common.loading")}</AppText>:roles.length===0?<AppText muted>{t("roles.noPaidRoleRequests")}</AppText>:roles.map((subscription:AdminRoleSubscriptionDto)=><View testID={`phase67-role-${subscription.userId}`} key={`${subscription.userId}:${subscription.role}`} style={[styles.dataRow,{flexDirection:wide?dir:"column",alignItems:wide?"center":"stretch"}]}>
        <View style={{flex:wide?1:undefined,minWidth:0,width:wide?undefined:"100%"}}>
          <AppText weight="bold">{subscription.displayName}</AppText>
          {subscription.username?<AppText variant="caption" muted forceLtr>@{subscription.username}</AppText>:null}
          <AppText variant="caption" muted>{t(subscription.role==="VENUE_OWNER"?"roles.venueOwner":"roles.teamOwner")} · {subscription.monthlyPriceAfn} AFN/{t("roles.month")}</AppText>
          <AppText variant="caption" muted>{copy.expires}: {date(subscription.activeUntil)}</AppText>
          {subscription.paymentReference?<AppText variant="caption" muted>{t("roles.paymentReference")}: <AppText variant="caption" forceLtr>{subscription.paymentReference}</AppText></AppText>:null}
        </View>
        <View style={subscription.status==="ACTIVE"?styles.statusSuccess:styles.statusDanger}>
          <AppText variant="caption" weight="bold" style={{color:subscription.status==="ACTIVE"?colors.success:colors.warning}}>{statusLabel(subscription.status)}</AppText>
        </View>
        <Button testID="phase67-select-role" label={target===subscription.userId+":"+subscription.role?t("phase67.selected"):subscription.status==="ACTIVE"?copy.renew:copy.select} variant="secondary" selected={target===subscription.userId+":"+subscription.role} disabled={busy||target===subscription.userId+":"+subscription.role} onPress={()=>select(subscription.userId+":"+subscription.role,subscription.status==="PENDING"?subscription.paymentReference??"":"")}/>
        {target===subscription.userId+":"+subscription.role?<View testID="phase67-role-form" style={{gap:spacing.sm,width:"100%",minWidth:0}}><TextField testID="phase67-role-months" label={t("phase7.admin.months")} value={months} onChangeText={setMonths} keyboardType="number-pad" forceLtr/><TextField testID="phase67-role-reference" label={t("roles.paymentReference")} value={paymentRef} onChangeText={setPaymentRef} forceLtr/><AppText weight="semibold" forceLtr>{Number.isInteger(Number(months))&&Number(months)>0&&Number(months)<=24?Number(months)*subscription.monthlyPriceAfn:0} AFN</AppText><Button
          testID="phase67-activate-role" label={subscription.status==="ACTIVE"?copy.renew:t("roles.confirmPaymentActivate")}
          onPress={()=>void action(
            ()=>adminApi.activateRoleSubscription(token,subscription.userId,subscription.role,{
              months:Number(months),
              paymentReference:paymentRef.trim(),
            }),
            t("phase7.admin.activated"),true,subscription.displayName+" · "+t(subscription.role==="VENUE_OWNER"?"roles.venueOwner":"roles.teamOwner")+" · "+t("phase67.paymentSummary",{months,amount:Number(months)*subscription.monthlyPriceAfn})+" · "+paymentRef.trim(),
          )}
          disabled={busy||paymentRef.trim().length<3||Number(months)<1||Number(months)>24||!Number.isInteger(Number(months))}
        /></View>:null}
      </View>)}
      <AppText variant="caption" muted>{t("phase67.page",{page:rolePage,pages:Math.max(1,Math.ceil(roleTotal/20))})}</AppText><View style={{flexDirection:dir,flexWrap:"wrap",gap:spacing.sm}}><Button label={copy.previous} variant="secondary" disabled={roleLoading||rolePage<=1} onPress={()=>setRolePage(p=>p-1)}/><Button label={copy.next} variant="secondary" disabled={roleLoading||rolePage*20>=roleTotal} onPress={()=>setRolePage(p=>p+1)}/></View>
    </Card>
    <Card style={styles.panel}>
      <AppText variant="bodyLarge" weight="bold">{t("phase7.admin.payments")}</AppText>
      <AppText variant="caption" muted>{t("phase67.venuePaymentHint")}</AppText>
    </Card>

    {venueError?<AppText style={{color:colors.danger}}>{venueError}</AppText>:venueLoading?<AppText muted accessibilityLiveRegion="polite">{t("common.loading")}</AppText>:null}
    {venueRows.map((venue: AdminVenueDto) => <Card testID={`phase67-venue-${venue.id}`} key={venue.id} style={styles.panel}>
      <View style={[styles.tableHeader, { flexDirection: wide?dir:"column",alignItems:wide?"center":"stretch" }]}>
        <View style={{ flex:wide?1:undefined,minWidth:0 }}>
          <AppText weight="bold">{venue.name}</AppText>
          <AppText variant="caption" muted>{venue.city} · {statusLabel(venue.subscriptionState)}</AppText>
          <AppText variant="caption" muted>{copy.expires}: {venue.subscriptionState==="ACTIVE"&&!venue.activeUntil?copy.unlimited:date(venue.subscriptionState==="TRIAL"?venue.trialEndsAt:venue.activeUntil)}</AppText>
        </View>
        <AppText variant="caption" muted forceLtr>{venue.id}</AppText>
      </View>
      <Button testID="phase67-select-venue" label={target===venue.id?t("phase67.selected"):copy.select} variant="secondary" selected={target===venue.id} disabled={busy||target===venue.id} onPress={()=>select(venue.id)}/>
      {target===venue.id?<><TextField label={t("phase7.admin.reason")} value={reason} onChangeText={setReason}/><View testID="phase67-venue-form" style={[styles.formGrid,{flexDirection:wide?dir:"column",alignItems:wide?"flex-end":"stretch"}]}>
        <TextField label={t("phase7.admin.months")} value={months} onChangeText={setMonths} keyboardType="number-pad" forceLtr containerStyle={fieldStyle}/>
        <TextField label={t("phase7.admin.amount")} value={amountAfn} onChangeText={setAmountAfn} keyboardType="number-pad" forceLtr containerStyle={fieldStyle}/>
        <TextField label={t("phase7.admin.paymentReference")} value={paymentRef} onChangeText={setPaymentRef} forceLtr containerStyle={wide?styles.flexField:styles.fullField}/>
      </View>
      <View style={[styles.rowActions,{flexDirection:wide?dir:"column",alignItems:wide?"center":"stretch"}]}>
        <Button label={t("phase7.admin.activate")} onPress={() => void action(
          () => adminApi.activateSubscription(token, venue.id, { months: Number(months), amountAfn: Number(amountAfn), provider: "MANUAL", providerReference: paymentRef, note: reason }),
          t("phase7.admin.activated"),true,venue.name+" · "+t("phase67.paymentSummary",{months,amount:amountAfn})+" · "+paymentRef,
        )} disabled={busy||(venue.subscriptionState==="ACTIVE"&&!venue.activeUntil) || reason.trim().length < 3||paymentRef.trim().length<3||
          !Number.isInteger(Number(months))||Number(months)<1||Number(months)>24||
          !Number.isInteger(Number(amountAfn))||Number(amountAfn)<1}/>
        <TextField label={t("phase7.admin.trialHours")} value={trialHours} onChangeText={setTrialHours} keyboardType="number-pad" forceLtr containerStyle={fieldStyle}/>
        <Button label={t("phase7.admin.extendTrial")} onPress={() => void action(
          () => adminApi.extendTrial(token, venue.id, { hours: Number(trialHours), reason }),
          t("phase7.admin.updated"),true,venue.name+" · "+t("phase67.trialSummary",{hours:trialHours}),
        )} disabled={busy || reason.trim().length < 3||venue.subscriptionState==="ACTIVE"||venue.subscriptionState==="NOT_STARTED"||!Number.isInteger(Number(trialHours))||Number(trialHours)<1||Number(trialHours)>720} variant="secondary"/>
        <Button label={t("phase7.admin.paymentHistory")} onPress={() => void action(async () => {
          const result = await adminApi.payments(token, venue.id);
          setPaymentVenueId(venue.id);
          setPayments(result.payments);
        }, t("phase7.admin.paymentsLoaded"), false)} variant="secondary"/>
      </View></>:null}
    </Card>)}
    <AppText variant="caption" muted>{t("phase67.page",{page:venuePage,pages:Math.max(1,Math.ceil(venueTotal/20))})}</AppText><View style={{flexDirection:dir,flexWrap:"wrap",gap:spacing.sm}}><Button label={copy.previous} variant="secondary" disabled={venueLoading||venuePage<=1} onPress={()=>setVenuePage(p=>p-1)}/><Button label={copy.next} variant="secondary" disabled={venueLoading||venuePage*20>=venueTotal} onPress={()=>setVenuePage(p=>p+1)}/></View>

    {paymentVenueId ? <Card style={styles.panel}>
      <AppText variant="bodyLarge" weight="bold">{t("phase7.admin.paymentHistory")}</AppText>
      <AppText variant="caption" muted forceLtr>{paymentVenueId}</AppText>
      {payments.length === 0 ? <AppText muted>{t("phase7.subscription.noPayments")}</AppText> : payments.map((payment: SubscriptionPaymentDto) => <View key={payment.id} style={styles.dataRow}>
        <View style={{ flex: 1 }}>
          <AppText weight="semibold" forceLtr>{payment.amountAfn} AFN · {payment.provider==="MANUAL"?t("phase67.manualPayment"):payment.provider}</AppText>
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


import { colors, spacing } from "@leaguekick/design-tokens";
import { useCallback, useEffect, useRef, useState } from "react";
import {useFocusEffect} from "expo-router";
import { View } from "react-native";
import { ApiRequestError, systemApi, trustApi, type AdminTrustRecord, type AdminSupportEvent } from "../../src/lib/api";
import { APP_VERSION } from "../../src/lib/release";
import { AppText } from "../../src/components/ui/AppText";
import {ReleaseDiagnostics} from "../../src/components/support/ReleaseDiagnostics";
import {TextField} from "../../src/components/ui/TextField";
import { Button } from "../../src/components/ui/Button";
import { Card } from "../../src/components/ui/Card";
import { DataLoadingState } from "../../src/components/ui/DataLoadingState";
import { Screen } from "../../src/components/ui/Screen";
import { SectionHeader } from "../../src/components/ui/SectionHeader";
import { useAuth } from "../../src/providers/AuthProvider";
import { useLocale } from "../../src/providers/LocaleProvider";
import { useNetwork } from "../../src/providers/NetworkProvider";

type ApiState = "checking" | "online" | "unavailable";

export default function SupportScreen(){
  const {session}=useAuth();
  return <SupportExperience key={session?.user.id??"anonymous"}/>;
}
function SupportExperience(){
  const {session}=useAuth();
  const {t,isRTL,language}=useLocale();
  const {isOnline,hasResolved}=useNetwork();
  const [apiState,setApiState]=useState<ApiState>("checking");
  const [requestId,setRequestId]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const [tickets,setTickets]=useState<AdminTrustRecord[]>([]);
  const [reports,setReports]=useState<AdminTrustRecord[]>([]);
  const [ticketPage,setTicketPage]=useState(1),[reportPage,setReportPage]=useState(1);
  const [moreTickets,setMoreTickets]=useState(false),[moreReports,setMoreReports]=useState(false);
  const [eventPage,setEventPage]=useState(1),[olderEvents,setOlderEvents]=useState(false);
  const [detailBusy,setDetailBusy]=useState(false);
  const listRequest=useRef<AbortController|null>(null),reportRequest=useRef<AbortController|null>(null),detailRequest=useRef<AbortController|null>(null);
  useEffect(()=>()=>{listRequest.current?.abort();reportRequest.current?.abort();detailRequest.current?.abort();},[session?.accessToken]);
  const [ticket,setTicket]=useState<AdminTrustRecord|null>(null);
  const [events,setEvents]=useState<AdminSupportEvent[]>([]);
  const [subject,setSubject]=useState(""),[description,setDescription]=useState("");
  const [category,setCategory]=useState("TECHNICAL"),[reply,setReply]=useState("");
  const [targetType,setTargetType]=useState("USER"),[targetId,setTargetId]=useState("");
  const [reportCategory,setReportCategory]=useState("OTHER"),[reportText,setReportText]=useState("");
  const [working,setWorking]=useState(false),[feedback,setFeedback]=useState("");
  const strings={
    en:{create:"Create support ticket",subject:"Subject",description:"Describe the issue",
      category:"Category",send:"Submit ticket",my:"My support tickets",open:"View",
      answer:"Reply",history:"Conversation",report:"Report abuse or suspicious activity",
      target:"Reported item ID",type:"Reported item type",details:"Explain the report",
      submit:"Submit report",done:"Submitted.",refresh:"Refresh tickets",reports:"My reports",previous:"Previous",next:"Next",older:"Older messages",newer:"Newer messages",refreshReports:"Refresh reports"},
    "fa-AF":{create:"ایجاد درخواست پشتیبانی",subject:"عنوان",description:"مشکل را شرح دهید",
      category:"دسته‌بندی",send:"ثبت درخواست",my:"درخواست‌های من",open:"مشاهده",
      answer:"پاسخ",history:"گفتگو",report:"گزارش تخلف یا فعالیت مشکوک",
      target:"شناسه مورد گزارش",type:"نوع مورد",details:"شرح گزارش",
      submit:"ثبت گزارش",done:"ثبت شد.",refresh:"تازه‌سازی درخواست‌ها",reports:"گزارش‌های من",previous:"قبلی",next:"بعدی",older:"پیام‌های قدیمی‌تر",newer:"پیام‌های جدیدتر",refreshReports:"تازه‌سازی گزارش‌ها"},
    "ps-AF":{create:"د ملاتړ ټکټ جوړ کړئ",subject:"سرلیک",description:"ستونزه تشریح کړئ",
      category:"ډول",send:"ټکټ ولېږئ",my:"زما ټکټونه",open:"وګورئ",
      answer:"ځواب",history:"خبرې",report:"د سرغړونې یا شکمن فعالیت راپور",
      target:"د راپور توکي پېژند",type:"د راپور ډول",details:"راپور تشریح کړئ",
      submit:"راپور ولېږئ",done:"ثبت شو.",refresh:"ټکټونه تازه کړئ",reports:"زما راپورونه",previous:"مخکینی",next:"بل",older:"زاړه پیغامونه",newer:"نوي پیغامونه",refreshReports:"راپورونه تازه کړئ"},
  }[language];
  const loadTickets=useCallback(async(page=ticketPage)=>{
    if(!session?.accessToken)return;
    listRequest.current?.abort();const ctrl=new AbortController();listRequest.current=ctrl;
    try{const data=await trustApi.myTickets(session.accessToken,page,ctrl.signal);if(ctrl.signal.aborted)return;setTickets(data.items);setTicketPage(data.page);setMoreTickets(data.hasMore);}
    catch(e){if(!ctrl.signal.aborted)setFeedback(e instanceof ApiRequestError?e.message:t("support.apiUnavailable"));}
  },[session?.accessToken,t,ticketPage]);
  const loadReports=useCallback(async(page=reportPage)=>{
    if(!session?.accessToken)return;
    reportRequest.current?.abort();const ctrl=new AbortController();reportRequest.current=ctrl;
    try{const data=await trustApi.myReports(session.accessToken,page,ctrl.signal);if(ctrl.signal.aborted)return;setReports(data.items);setReportPage(data.page);setMoreReports(data.hasMore);}
    catch(e){if(!ctrl.signal.aborted)setFeedback(e instanceof ApiRequestError?e.message:t("support.apiUnavailable"));}
  },[session?.accessToken,t,reportPage]);
  useFocusEffect(useCallback(()=>{void loadTickets();void loadReports();return()=>{listRequest.current?.abort();reportRequest.current?.abort();detailRequest.current?.abort();};},[loadTickets,loadReports]));
  async function createTicket(){
    if(!session?.accessToken||working)return;
    setWorking(true);setFeedback("");
    try{
      await trustApi.createTicket(session.accessToken,{category,subject:subject.trim(),
        description:description.trim()});
      setSubject("");setDescription("");setFeedback(strings.done);await loadTickets(1);
    }catch(e){setFeedback(e instanceof ApiRequestError?e.message:strings.description);}
    finally{setWorking(false);}
  }
  async function createReport(){
    if(!session?.accessToken||working)return;
    setWorking(true);setFeedback("");
    try{
      await trustApi.report(session.accessToken,{targetType,targetId:targetId.trim(),
        category:reportCategory,description:reportText.trim()});
      setTargetId("");setReportText("");setFeedback(strings.done);await loadReports(1);
    }catch(e){setFeedback(e instanceof ApiRequestError?e.message:strings.details);}
    finally{setWorking(false);}
  }
  async function viewTicket(id:string,page=1){
    if(!session?.accessToken)return;
    detailRequest.current?.abort();const ctrl=new AbortController();detailRequest.current=ctrl;
    setDetailBusy(true);
    if(page===1){setTicket(null);setEvents([]);setReply("");}
    try{
      const value=await trustApi.myTicket(session.accessToken,id,page,ctrl.signal);
      if(ctrl.signal.aborted||detailRequest.current!==ctrl||value.ticket.id!==id)return;
      setTicket(value.ticket);setEvents(value.events);setEventPage(value.eventPage);setOlderEvents(value.hasOlderEvents);
    }catch(e){if(!ctrl.signal.aborted)setFeedback(e instanceof ApiRequestError?e.message:strings.history);}
    finally{if(detailRequest.current===ctrl&&!ctrl.signal.aborted)setDetailBusy(false);}
  }
  async function replyToTicket(){
    if(!session?.accessToken||!ticket||reply.trim().length<3||working||detailBusy)return;
    setWorking(true);
    try{
      await trustApi.reply(session.accessToken,ticket.id,reply.trim());setReply("");
      await viewTicket(ticket.id);await loadTickets();
    }catch(e){setFeedback(e instanceof ApiRequestError?e.message:strings.answer);}
    finally{setWorking(false);}
  }
  const supportEmail=(process.env.EXPO_PUBLIC_SUPPORT_EMAIL??"").trim();

  const check=useCallback(async()=>{
    setBusy(true);
    setApiState("checking");
    setRequestId(null);
    try{
      const health=await systemApi.health();
      if(health.service!=="futsal-api"||health.status!=="ok")throw Error("INVALID_HEALTH");
      setApiState("online");
    }catch(error){
      setApiState("unavailable");
      if(error instanceof ApiRequestError) setRequestId(error.requestId);
    }finally{
      setBusy(false);
    }
  },[]);

  useEffect(()=>{void check();},[check]);

  const connection=!hasResolved?t("settings.connectionChecking"):isOnline?t("settings.connectionOnline"):t("settings.connectionOffline");
  const apiLabel=apiState==="online"?t("support.apiOnline"):t("support.apiUnavailable");

  if(busy)return <Screen showHeader><DataLoadingState variant="detail" minHeight={460}/></Screen>;

  return <Screen showHeader>
    <SectionHeader level="page" title={t("support.title")} description={t("support.subtitle")}/>

    <Card>
      <DiagnosticRow label={t("support.appVersion")} value={APP_VERSION} rtl={isRTL} ltr/>
      <DiagnosticRow label={t("support.connection")} value={connection} rtl={isRTL}/>
      <DiagnosticRow label={t("support.apiStatus")} value={apiLabel} rtl={isRTL}/>
      <DiagnosticRow label={t("support.apiHost")} value={systemApi.apiHost} rtl={isRTL} ltr/>
      {session?.user.id?<DiagnosticRow label={t("support.accountSupportId")} value={session.user.id} rtl={isRTL} ltr/>:null}
      {requestId?<DiagnosticRow label={t("support.requestId")} value={requestId} rtl={isRTL} ltr/>:null}
    </Card>

    <Button label={t("support.refresh")} onPress={()=>void check()} loading={busy}/>
    <ReleaseDiagnostics/>

    {session?.accessToken?<Card style={{gap:spacing.md}}>
      <AppText variant="bodyLarge" weight="bold">{strings.create}</AppText>
      <AppText weight="semibold">{strings.category}</AppText>
      <View style={{flexDirection:"row",gap:spacing.sm,flexWrap:"wrap"}}>
        {["TECHNICAL","BOOKINGS","PAYMENTS","ACCOUNT","SAFETY","OTHER"].map(v=>
          <Button key={v} label={v} variant="secondary" disabled={category===v} onPress={()=>setCategory(v)}/>)}
      </View>
      <TextField label={strings.subject} value={subject} onChangeText={setSubject}/>
      <TextField label={strings.description} value={description} onChangeText={setDescription} multiline/>
      <Button label={strings.send} loading={working} disabled={subject.trim().length<5||description.trim().length<10}
        onPress={()=>void createTicket()}/>
    </Card>:null}
    {session?.accessToken?<Card style={{gap:spacing.md}}>
      <AppText variant="bodyLarge" weight="bold">{strings.my}</AppText>
      <Button label={strings.refresh} variant="secondary" onPress={()=>void loadTickets()}/>
      {tickets.map(item=><View key={item.id} style={{gap:spacing.xs}}>
        <AppText weight="bold">{item.subject} · {item.status}</AppText>
        <Button label={strings.open} variant="secondary" disabled={working||detailBusy} onPress={()=>void viewTicket(item.id)}/>
      </View>)}
      <View style={{flexDirection:isRTL?"row-reverse":"row",gap:spacing.sm}}><Button label={strings.previous} variant="secondary" disabled={ticketPage<=1} onPress={()=>void loadTickets(ticketPage-1)}/><Button label={strings.next} variant="secondary" disabled={!moreTickets} onPress={()=>void loadTickets(ticketPage+1)}/></View>
      {detailBusy?<DataLoadingState variant="detail" minHeight={100}/>:null}
      {ticket?<View style={{gap:spacing.sm,borderTopWidth:1,borderColor:colors.border,paddingTop:spacing.md}}>
        <AppText weight="semibold">{ticket.subject} · {ticket.status}</AppText>
        <AppText>{ticket.description}</AppText>
        <AppText weight="semibold">{strings.history}</AppText>
        {events.map(ev=><View key={ev.id} style={{gap:2}}>
          <AppText variant="caption" muted>{ev.action} · {ev.createdAt.slice(0,16).replace("T"," ")}</AppText>
          <AppText>{ev.note}</AppText>
        </View>)}
        <View style={{flexDirection:isRTL?"row-reverse":"row",gap:spacing.sm,flexWrap:"wrap"}}><Button label={strings.newer} variant="secondary" disabled={detailBusy||working||eventPage<=1} onPress={()=>void viewTicket(ticket.id,eventPage-1)}/><Button label={strings.older} variant="secondary" disabled={detailBusy||working||!olderEvents} onPress={()=>void viewTicket(ticket.id,eventPage+1)}/></View>
        {ticket.status!=="CLOSED"?<>
          <TextField label={strings.answer} value={reply} onChangeText={setReply} multiline/>
          <Button label={strings.answer} loading={working} disabled={detailBusy||reply.trim().length<3}
            onPress={()=>void replyToTicket()}/>
        </>:null}
      </View>:null}
    </Card>:null}
    {session?.accessToken?<Card style={{gap:spacing.md}}>
      <AppText variant="bodyLarge" weight="bold">{strings.report}</AppText>
      <AppText weight="semibold">{strings.type}</AppText>
      <View style={{flexDirection:"row",gap:spacing.sm,flexWrap:"wrap"}}>
        {["USER","VENUE","POST","COMMENT","PROMOTION","REVIEW"].map(v=>
          <Button key={v} label={v} variant="secondary" disabled={targetType===v}
            onPress={()=>setTargetType(v)}/>)}
      </View>
      <TextField label={strings.target} value={targetId} onChangeText={setTargetId} forceLtr autoCapitalize="none"/>
      <View style={{flexDirection:"row",gap:spacing.sm,flexWrap:"wrap"}}>
        {["INAPPROPRIATE_CONTENT","HARASSMENT","SPAM","FRAUD","FAKE_VENUE","OTHER"].map(v=>
          <Button key={v} label={v.replaceAll("_"," ")} variant="secondary"
            disabled={reportCategory===v} onPress={()=>setReportCategory(v)}/>)}
      </View>
      <TextField label={strings.details} value={reportText} onChangeText={setReportText} multiline/>
      <Button label={strings.submit} loading={working}
        disabled={targetId.trim().length!==36||reportText.trim().length<10}
        onPress={()=>void createReport()}/>
    </Card>:null}
    {session?.accessToken?<Card style={{gap:spacing.sm}}><AppText weight="bold" variant="bodyLarge">{strings.reports}</AppText><Button label={strings.refreshReports} variant="secondary" onPress={()=>void loadReports()}/>{reports.map(r=><View key={r.id} style={{gap:3}}><AppText weight="semibold">{r.targetType} · {r.category} · {r.status}</AppText><AppText>{r.description}</AppText><AppText muted variant="caption">{r.createdAt.slice(0,10)}</AppText></View>)}<View style={{flexDirection:isRTL?"row-reverse":"row",gap:spacing.sm}}><Button label={strings.previous} variant="secondary" disabled={reportPage<=1} onPress={()=>void loadReports(reportPage-1)}/><Button label={strings.next} variant="secondary" disabled={!moreReports} onPress={()=>void loadReports(reportPage+1)}/></View></Card>:null}
    {feedback?<Card><AppText>{feedback}</AppText></Card>:null}
    <Card>
      <AppText weight="semibold">{t("support.contact")}</AppText>
      <AppText selectable forceLtr={Boolean(supportEmail)} style={supportEmail?undefined:{color:colors.textMuted}}>
        {supportEmail||t("support.contactUnavailable")}
      </AppText>
    </Card>
  </Screen>;
}

function DiagnosticRow({label,value,rtl,ltr=false}:{label:string;value:string;rtl:boolean;ltr?:boolean}){
  return <View style={{gap:2,paddingVertical:spacing.sm}}>
    <AppText variant="caption" muted>{label}</AppText>
    <AppText selectable weight="semibold" forceLtr={ltr} style={{textAlign:rtl&&!ltr?"right":"left"}}>{value}</AppText>
  </View>;
}

import {useConfirmationToast} from "../../providers/ConfirmationToastProvider";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as DocumentPicker from "expo-document-picker";
import {savePrivateAnnouncementAttachment} from "../../lib/team-announcement-files";
import {colors} from "@leaguekick/design-tokens";
import {router} from "expo-router";
import {useEffect,useRef,useState,type ComponentProps} from "react";
import {Alert,Modal,Pressable,ScrollView,StyleSheet,View} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {ApiRequestError,teamGrowthApi,type TeamGrowthAnnouncement,type AnnouncementInput,type AnnouncementStatus,type AnnouncementCategory,type AnnouncementPriority,type AnnouncementAudience,type AnnouncementRecipient,type AnnouncementRosterMember,type LocalAnnouncementAttachment} from "../../lib/api";
import {announcementLabel,announcementCategories,announcementPriorities,announcementStatuses,announcementAudiences} from "../../lib/team-announcement-labels";
import {formatCompetitionDateTime} from "../../lib/date-time";
import {useLocale} from "../../providers/LocaleProvider";
import {useSmartBackGuard} from "../../hooks/useSmartBackGuard";
import {AppText} from "../ui/AppText";
import {Button as BaseButton} from "../ui/Button";
import {TextField} from "../ui/TextField";
import {OptionSelect} from "../ui/OptionSelect";
import {DateTimePickerField} from "../ui/DateTimePickerField";
import {DataLoadingState} from "../ui/DataLoadingState";
import {Card} from "../ui/Card";

type Draft={title:string;body:string;category:AnnouncementCategory;priority:AnnouncementPriority;status:AnnouncementStatus;audience:AnnouncementAudience;selectedRecipientIds:string[];scheduledAt:string;pinned:boolean;notifyMembers:boolean;requireAcknowledgment:boolean};
const empty=():Draft=>({title:"",body:"",category:"GENERAL",priority:"NORMAL",status:"SENT",audience:"ALL",selectedRecipientIds:[],scheduledAt:"",pinned:false,notifyMembers:true,requireAcknowledgment:false});
const draftFrom=(a:TeamGrowthAnnouncement):Draft=>({title:a.title,body:a.body,category:a.category??"GENERAL",priority:a.priority??"NORMAL",status:a.status??"SENT",audience:a.audience??"ALL",selectedRecipientIds:a.selectedRecipientIds??[],scheduledAt:a.scheduledAt??"",pinned:!!a.pinned,notifyMembers:a.notifyMembers??true,requireAcknowledgment:!!a.requireAcknowledgment});
function Button(props:ComponentProps<typeof BaseButton>){return <BaseButton {...props} style={{minHeight:44,paddingHorizontal:8,paddingVertical:4,borderRadius:6,...props.style}} labelStyle={{fontSize:13,lineHeight:18,...props.labelStyle}}/>;}
function Toggle({label,value,onChange,disabled=false}:{label:string;value:boolean;onChange:()=>void;disabled?:boolean}){
 const {isRTL}=useLocale();return <Pressable accessibilityRole="checkbox" accessibilityState={{checked:value,disabled}} disabled={disabled} onPress={onChange} style={{minHeight:44,flexDirection:isRTL?"row-reverse":"row",alignItems:"center",gap:8}}><Ionicons name={value?"checkbox":"square-outline"} size={19} color={value?colors.primary:colors.textMuted}/><AppText style={{flex:1,fontSize:13}}>{label}</AppText></Pressable>;
}
export function TeamAnnouncementWorkspace({teamId,token,userId,canWrite,items,onItemsChange,createRequested,onCreateHandled}:{teamId:string;token:string;userId:string;canWrite:boolean;items:TeamGrowthAnnouncement[];onItemsChange:(items:TeamGrowthAnnouncement[])=>void;createRequested:boolean;onCreateHandled:()=>void}){
 const {t,language,isRTL}=useLocale(),l=(en:string,fa:string,ps:string)=>language==="fa-AF"?fa:language==="ps-AF"?ps:en,label=(v:string)=>announcementLabel(language,v);
 const date=(v:string)=>formatCompetitionDateTime(v,language),row={flexDirection:isRTL?"row-reverse" as const:"row" as const,alignItems:"center" as const,gap:6};
 const scope=token+":"+teamId,scopeRef=useRef(scope);scopeRef.current=scope;
 const mounted=useRef(true);useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const [query,setQuery]=useState(""),[filter,setFilter]=useState<"ALL"|AnnouncementStatus>("ALL"),[categoryFilter,setCategoryFilter]=useState<"ALL"|AnnouncementCategory>("ALL"),[oldest,setOldest]=useState(false);
 const [draft,setDraft]=useState<Draft>(empty),[editing,setEditing]=useState<string|null>(null),[open,setOpen]=useState(false),[preview,setPreview]=useState(false),baseline=useRef(JSON.stringify(empty()));
 const [detailId,setDetailId]=useState<string|null>(null),[menu,setMenu]=useState<string|null>(null),[announcementToDelete,setAnnouncementToDelete]=useState<string|null>(null);
 const [localAttachment,setLocalAttachment]=useState<LocalAnnouncementAttachment|null>(null),[removeAttachment,setRemoveAttachment]=useState(false),[downloadBusy,setDownloadBusy]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null),[message,setMessage]=[null,useConfirmationToast()] as const,mutation=useRef(false);
 const [roster,setRoster]=useState<AnnouncementRosterMember[]>([]),[rosterLoading,setRosterLoading]=useState(false),[rosterError,setRosterError]=useState(false),[rosterQuery,setRosterQuery]=useState("");
 const [receipts,setReceipts]=useState<AnnouncementRecipient[]>([]),[tracked,setTracked]=useState(false),[receiptLoading,setReceiptLoading]=useState(false),[receiptError,setReceiptError]=useState(false),[receiptFilter,setReceiptFilter]=useState("ALL"),[retry,setRetry]=useState(0);
 const original=items.find(a=>a.id===editing),detail=items.find(a=>a.id===detailId);
 const published=!!original&&["SENT","ARCHIVED"].includes(original.status??"SENT");
 const valid=draft.title.trim().length>=2&&draft.body.trim().length>=2&&(published||draft.audience!=="SELECTED"||draft.selectedRecipientIds.length>0);
 const validSchedule=draft.status!=="SCHEDULED"||Date.parse(draft.scheduledAt)>Date.now();
 const filtered=items.filter(a=>(filter==="ALL"||(a.status??"SENT")===filter)&&(categoryFilter==="ALL"||(a.category??"GENERAL")===categoryFilter)&&(a.title+" "+a.body).toLowerCase().includes(query.trim().toLowerCase())).sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||(oldest?1:-1)*(Date.parse(a.publishedAt??a.createdAt)-Date.parse(b.publishedAt??b.createdAt))||a.id.localeCompare(b.id));
 const patch=<K extends keyof Draft>(key:K,value:Draft[K])=>setDraft(d=>({...d,[key]:value}));
 function begin(a?:TeamGrowthAnnouncement,duplicate=false){const next=a?draftFrom(a):empty();if(duplicate){next.status="DRAFT";next.pinned=false;next.scheduledAt="";}baseline.current=JSON.stringify(next);setDraft(next);setEditing(a&&!duplicate?a.id:null);setLocalAttachment(null);setRemoveAttachment(false);setPreview(false);setRosterQuery("");setDetailId(null);setMenu(null);setError(null);setOpen(true);}
 useEffect(()=>{if(createRequested){if(canWrite)begin();onCreateHandled();}},[createRequested,canWrite]);
 useEffect(()=>{let active=true;if(!open||draft.audience!=="SELECTED"||published)return;setRoster([]);setRosterLoading(true);setRosterError(false);void teamGrowthApi.announcementRoster(token,teamId).then(r=>{if(active&&scopeRef.current===scope)setRoster(r.members.filter(m=>m.userId!==userId));}).catch(()=>{if(active)setRosterError(true);}).finally(()=>{if(active)setRosterLoading(false);});return()=>{active=false;};},[open,draft.audience,published,token,teamId,userId,retry,scope]);
 useEffect(()=>{let active=true;setReceipts([]);setTracked(false);setReceiptError(false);setReceiptFilter("ALL");if(!detailId)return;setReceiptLoading(true);void teamGrowthApi.announcementReceipts(token,teamId,detailId).then(r=>{if(active&&scopeRef.current===scope){setReceipts(r.recipients);setTracked(r.tracked);}}).catch(()=>{if(active)setReceiptError(true);}).finally(()=>{if(active)setReceiptLoading(false);});return()=>{active=false;};},[detailId,token,teamId,retry,scope]);
 useSmartBackGuard(open,busy);
 async function execute(fn:()=>Promise<unknown>,after?:()=>void){
   if(!canWrite||mutation.current||busy)return;mutation.current=true;setBusy(true);setError(null);setMessage(null);
   try{await fn();if(!mounted.current||scopeRef.current!==scope)return;after?.();setMessage(t("tm3.saved"));try{const value=await teamGrowthApi.list(token,teamId);if(mounted.current&&scopeRef.current===scope){onItemsChange(value.announcements);setRetry(v=>v+1);}}catch{if(mounted.current&&scopeRef.current===scope)setError(t("tm3.loadError"));}}
   catch(e){if(mounted.current&&scopeRef.current===scope)setError(e instanceof ApiRequestError?e.message:t("tm3.actionFailed"));}
   finally{mutation.current=false;if(mounted.current&&scopeRef.current===scope)setBusy(false);}
 }
 function closeAnnouncement(){if(busy)return;const discard=()=>{setOpen(false);setError(null);setDraft(empty());setEditing(null);};if(JSON.stringify(draft)!==baseline.current||localAttachment||removeAttachment)Alert.alert(t("phase88.discardTitle"),t("phase88.discardBody"),[{text:t("phase88.keepEditing"),style:"cancel"},{text:t("phase88.discard"),style:"destructive",onPress:discard}]);else discard();}
 async function chooseAttachment(){
  if(busy||published)return;
  try{const picked=await DocumentPicker.getDocumentAsync({type:["image/jpeg","image/png","application/pdf"],multiple:false,copyToCacheDirectory:true});
    if(picked.canceled||!picked.assets[0]||scopeRef.current!==scope||!mounted.current)return;
    const file=picked.assets[0],mimeType=file.mimeType??(/\.pdf$/i.test(file.name)?"application/pdf":/\.png$/i.test(file.name)?"image/png":"image/jpeg");
    if(file.size!=null&&file.size>2*1024*1024||!["image/jpeg","image/png","application/pdf"].includes(mimeType))throw Error("invalid");
    setLocalAttachment({uri:file.uri,filename:file.name,mimeType,...(file.size!=null?{size:file.size}:{})});setRemoveAttachment(false);setError(null);
  }catch{if(scopeRef.current===scope)setError(l("Choose a JPG, PNG or PDF up to 2 MB.","فایل JPG، PNG یا PDF تا ۲ مگابایت انتخاب کنید.","تر ۲ مېګابایټو JPG، PNG یا PDF وټاکئ."));}
 }
 async function download(id:string){
  if(downloadBusy)return;setDownloadBusy(true);setError(null);
  try{const saved=await savePrivateAnnouncementAttachment(token,teamId,id,()=>mounted.current&&scopeRef.current===scope);if(saved&&mounted.current&&scopeRef.current===scope)Alert.alert(l("Attachment saved","پیوست ذخیره شد","ضمیمه خوندي شوه"));}
  catch(e){if(scopeRef.current===scope)setError(e instanceof ApiRequestError?e.message:l("Attachment download failed","دریافت پیوست ناکام شد","د ضمیمې ښکته کول ناکام شول"));}
  finally{if(scopeRef.current===scope)setDownloadBusy(false);}
 }
 function submit(status:AnnouncementStatus){
  if(!valid||status==="SCHEDULED"&&!validSchedule)return;
  const input:AnnouncementInput={...draft,title:draft.title.trim(),body:draft.body.trim(),status,scheduledAt:status==="SCHEDULED"?draft.scheduledAt:null};
  void execute(async()=>{
   if(!localAttachment&&!removeAttachment)return editing?teamGrowthApi.updateAnnouncement(token,teamId,editing,input):teamGrowthApi.createAnnouncement(token,teamId,input);
   const staged:AnnouncementInput={...input,status:"DRAFT",scheduledAt:null};
   let id=editing;
   if(id)await teamGrowthApi.updateAnnouncement(token,teamId,id,staged);
   else {const created=await teamGrowthApi.createAnnouncement(token,teamId,staged);id=created.id;if(mounted.current&&scopeRef.current===scope)setEditing(id);}
   if(!mounted.current||scopeRef.current!==scope)return {id};
   if(localAttachment)await teamGrowthApi.uploadAnnouncementAttachment(token,teamId,id,localAttachment);
   else if(removeAttachment)await teamGrowthApi.deleteAnnouncementAttachment(token,teamId,id);
   if(!mounted.current||scopeRef.current!==scope)return {id};
   if(status!=="DRAFT")await teamGrowthApi.updateAnnouncement(token,teamId,id,input);
   return {id};
  },()=>{setOpen(false);setEditing(null);setDraft(empty());setLocalAttachment(null);setRemoveAttachment(false);});
 }
 function change(a:TeamGrowthAnnouncement,meta:Partial<AnnouncementInput>){void execute(()=>teamGrowthApi.updateAnnouncement(token,teamId,a.id,{title:a.title,body:a.body,...meta}));}
 const status=(a:TeamGrowthAnnouncement)=>a.status??"SENT";
 const receiptRows=receipts.filter(r=>receiptFilter==="ALL"||receiptFilter==="READ"&&!!r.readAt||receiptFilter==="UNREAD"&&!r.readAt||receiptFilter==="ACK"&&!!r.acknowledgedAt);
 const priority=(a:TeamGrowthAnnouncement)=>a.priority&&a.priority!=="NORMAL"?<AppText variant="caption" weight="semibold" style={{color:a.priority==="URGENT"?colors.danger:colors.warning}}>{label(a.priority)}</AppText>:null;
 function deleteConfirm(a:TeamGrowthAnnouncement){setMenu(null);setAnnouncementToDelete(a.id);}
 return <View style={{gap:6}}>
  <View testID="tm6-announcement-composer" style={{gap:4}}><View style={row}><Ionicons name="lock-closed-outline" size={15} color={colors.textMuted}/><AppText variant="caption" muted style={{flex:1}}>{t("tm6.membersOnly")}</AppText><Button variant="ghost" label={t("tm3.memberView")} onPress={()=>router.push({pathname:"/teams/[teamId]/announcements",params:{teamId}})}/></View></View>
  {error&&!open&&!detail?<Card><AppText style={{color:colors.danger}}>{error}</AppText><Button variant="secondary" label={t("common.retry")} disabled={busy} onPress={()=>void execute(async()=>{})}/></Card>:null}
  {message&&!open&&!detail?<AppText variant="caption" style={{color:colors.primary}}>{message}</AppText>:null}
  <View style={row}>{["SENT","SCHEDULED","DRAFT"].map(value=><Pressable key={value} accessibilityRole="button" accessibilityState={{selected:filter===value}} onPress={()=>setFilter(f=>f===value?"ALL":value as AnnouncementStatus)} style={{flex:1,minHeight:44,alignItems:"center",justifyContent:"center",backgroundColor:filter===value?colors.primarySoft:colors.surface,borderRadius:6,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border}}><AppText weight="semibold" style={{fontSize:16,color:colors.primary}}>{items.filter(a=>status(a)===value).length}</AppText><AppText variant="caption" muted>{label(value)}</AppText></Pressable>)}</View>
  <TextField compact hideLabel label={l("Search announcements","جستجوی اعلان‌ها","اعلانونه ولټوئ")} value={query} onChangeText={setQuery} maxLength={120}/>
  <View style={{flexDirection:isRTL?"row-reverse":"row",gap:6}}><View style={{flex:1,minWidth:0}}><OptionSelect compact hideLabel label={l("Status","وضعیت","حالت")} value={filter} options={["ALL",...announcementStatuses].map(value=>({value,label:label(value)}))} onChange={v=>setFilter(v as typeof filter)}/></View><View style={{flex:1,minWidth:0}}><OptionSelect compact hideLabel label={l("Category","دسته","کټګوري")} value={categoryFilter} options={["ALL",...announcementCategories].map(value=>({value,label:label(value)}))} onChange={v=>setCategoryFilter(v as typeof categoryFilter)}/></View></View>
  <View style={row}><AppText variant="caption" muted style={{flex:1}}>{filtered.length} {t("tm93.announcements")}</AppText><Button variant="ghost" label={oldest?l("Oldest","قدیمی‌ترین","تر ټولو پخوانی"):l("Newest","جدیدترین","تر ټولو نوی")} onPress={()=>setOldest(v=>!v)}/></View>
  {!filtered.length?<AppText muted>{items.length?t("tm6.noMatches"):t("tm3.noAnnouncements")}</AppText>:null}
  {filtered.map(a=><View key={a.id} style={styles.item}><View style={row}><Pressable accessibilityRole="button" onPress={()=>{setDetailId(a.id);setMenu(null);setError(null);}} style={{flex:1,gap:5,paddingVertical:6}}><View style={row}><Ionicons name="megaphone-outline" size={16} color={colors.primary}/><AppText variant="caption" muted style={{flex:1}}>{label(a.category??"GENERAL")} · {label(status(a))}</AppText>{priority(a)}{a.pinned?<Ionicons name="pin-outline" size={14} color={colors.primary}/>:null}</View><AppText weight="semibold" style={{fontSize:14,lineHeight:20}}>{a.title}</AppText><AppText numberOfLines={2} style={{fontSize:13,lineHeight:19}}>{a.body}</AppText>{a.attachment?<View style={row}><Ionicons name="attach-outline" size={15} color={colors.textMuted}/><AppText variant="caption" muted numberOfLines={1}>{a.attachment.filename}</AppText></View>:null}<View style={row}><AppText variant="caption" muted style={{flex:1}}>{date(a.scheduledAt??a.publishedAt??a.createdAt)}</AppText>{status(a)==="SENT"&&a.recipientTotal!=null?<AppText variant="caption" style={{color:colors.primary}}>{a.readCount??0}/{a.recipientTotal} {l("read","خوانده","لوستل شوي")}</AppText>:null}</View></Pressable><Pressable accessibilityRole="button" accessibilityLabel={t("tm3.edit")} style={styles.iconButton} onPress={()=>setMenu(v=>v===a.id?null:a.id)}><Ionicons name="ellipsis-vertical" size={18} color={colors.textMuted}/></Pressable></View>
  {menu===a.id?<View style={styles.actions}><Button variant="ghost" label={t("tm3.edit")} disabled={!canWrite||busy} onPress={()=>begin(a)}/><Button variant="ghost" label={l("Duplicate","کاپی","کاپي")} disabled={!canWrite||busy} onPress={()=>begin(a,true)}/><Button variant="ghost" label={t("tm3.delete")} disabled={!canWrite||busy} onPress={()=>deleteConfirm(a)}/></View>:null}
  {announcementToDelete===a.id?<View testID="tm6-announcement-delete-confirm" style={{gap:5,padding:8,borderWidth:1,borderColor:colors.danger,borderRadius:6}}><AppText style={{color:colors.danger}}>{t("tm6.confirmAnnouncementDelete")}</AppText><View style={styles.actions}><Button variant="danger" label={t("tm3.delete")} disabled={!canWrite||busy} loading={busy} onPress={()=>void execute(()=>teamGrowthApi.deleteAnnouncement(token,teamId,a.id),()=>setAnnouncementToDelete(null))}/><Button variant="secondary" label={t("common.cancel")} disabled={busy} onPress={()=>setAnnouncementToDelete(null)}/></View></View>:null}</View>)}
  {open?<Modal visible animationType="slide" onRequestClose={closeAnnouncement}><SafeAreaView style={styles.screen}><View style={[row,{paddingHorizontal:12}]}><AppText weight="semibold" style={{flex:1,fontSize:16}}>{editing?l("Edit announcement","ویرایش اعلان","اعلان سم کړئ"):t("tm3.newAnnouncement")}</AppText><Button variant="ghost" label={t("common.cancel")} disabled={busy} onPress={closeAnnouncement}/></View><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:12,gap:8}}>
  {error?<AppText accessibilityRole="alert" style={{color:colors.danger}}>{error}</AppText>:null}
  <AppText variant="caption" muted>{t("tm6.membersOnly")}</AppText>
  {preview?<View style={{gap:8}}><AppText variant="caption" muted>{label(draft.category)} · {label(draft.priority)} · {label(draft.audience)}</AppText><AppText weight="semibold" style={{fontSize:17,lineHeight:24}}>{draft.title}</AppText><AppText>{draft.body}</AppText></View>:<>
  <TextField compact label={t("tm3.announcementTitle")} value={draft.title} onChangeText={v=>patch("title",v)} maxLength={120}/><AppText variant="caption" muted forceLtr>{draft.title.length}/120</AppText>
  <View style={{flexDirection:isRTL?"row-reverse":"row",gap:6}}><View style={{flex:1,minWidth:0}}><OptionSelect compact label={l("Category","دسته","کټګوري")} value={draft.category} options={announcementCategories.map(value=>({value,label:label(value)}))} onChange={v=>patch("category",v as AnnouncementCategory)}/></View><View style={{flex:1,minWidth:0}}><OptionSelect compact label={l("Priority","اولویت","لومړیتوب")} value={draft.priority} options={announcementPriorities.map(value=>({value,label:label(value)}))} onChange={v=>patch("priority",v as AnnouncementPriority)}/></View></View>
  <TextField compact label={t("tm3.announcementBody")} value={draft.body} onChangeText={v=>patch("body",v)} maxLength={2000} multiline/><AppText variant="caption" muted forceLtr>{draft.body.length}/2000</AppText>
  <View style={{gap:4,borderTopWidth:StyleSheet.hairlineWidth,borderColor:colors.border,paddingTop:6}}>
  <AppText weight="medium" style={{fontSize:13}}>{l("Attachment","پیوست","ضمیمه")}</AppText>
  {localAttachment||original?.attachment&&!removeAttachment?<View style={row}><Ionicons name="attach-outline" size={17} color={colors.primary}/><AppText numberOfLines={2} style={{flex:1,fontSize:13}}>{localAttachment?.filename??original?.attachment?.filename}</AppText>{!published?<Button variant="ghost" label={l("Remove","حذف","لرې کول")} disabled={busy} onPress={()=>{setLocalAttachment(null);setRemoveAttachment(!!original?.attachment);}}/>:null}</View>:null}
  {!published?<><Button variant="secondary" label={l("Choose file","انتخاب فایل","دوتنه وټاکئ")} disabled={busy} onPress={()=>void chooseAttachment()}/><AppText variant="caption" muted>JPG / PNG / PDF · 2 MB</AppText></>:<AppText variant="caption" muted>{l("Attachments are locked after sending.","پیوست پس از ارسال قابل تغییر نیست.","ضمیمه له لېږلو وروسته نه بدلېږي.")}</AppText>}
  </View>
  {published?<AppText variant="caption" muted>{l("Published recipients are fixed.","گیرندگان اعلان نشرشده ثابت هستند.","د خپاره شوي اعلان ترلاسه کوونکي ثابت دي.")} · {label(draft.audience)}</AppText>:<><OptionSelect compact label={l("Recipients","گیرندگان","ترلاسه کوونکي")} value={draft.audience} options={announcementAudiences.map(value=>({value,label:label(value)}))} onChange={v=>setDraft(d=>({...d,audience:v as AnnouncementAudience,selectedRecipientIds:[]}))}/>
  {draft.audience==="SELECTED"?<View style={{gap:4}}><TextField compact hideLabel label={l("Search members","جستجوی اعضا","غړي ولټوئ")} value={rosterQuery} onChangeText={setRosterQuery}/><AppText variant="caption" muted>{draft.selectedRecipientIds.length} {l("selected","انتخاب‌شده","ټاکل شوي")}</AppText>{rosterLoading?<DataLoadingState variant="list" minHeight={100}/>:rosterError?<Button variant="secondary" label={t("common.retry")} onPress={()=>setRetry(v=>v+1)}/>:roster.filter(m=>m.displayName.toLowerCase().includes(rosterQuery.trim().toLowerCase())).map(m=><Toggle key={m.userId} label={m.displayName} value={draft.selectedRecipientIds.includes(m.userId)} onChange={()=>setDraft(d=>({...d,selectedRecipientIds:d.selectedRecipientIds.includes(m.userId)?d.selectedRecipientIds.filter(id=>id!==m.userId):[...d.selectedRecipientIds,m.userId]}))}/>)}</View>:null}</>}
  <Toggle label={l("Notify recipients","اطلاع‌رسانی به گیرندگان","ترلاسه کوونکو ته خبرتیا")} value={draft.notifyMembers} disabled={busy||published} onChange={()=>patch("notifyMembers",!draft.notifyMembers)}/>
  <Toggle label={l("Pin to top","سنجاق در بالا","په سر کې ټینګ کړئ")} value={draft.pinned} disabled={busy} onChange={()=>patch("pinned",!draft.pinned)}/>
  <Toggle label={l("Require acknowledgment","تأیید دریافت الزامی","تایید اړین دی")} value={draft.requireAcknowledgment} disabled={busy} onChange={()=>patch("requireAcknowledgment",!draft.requireAcknowledgment)}/>
  {!published?<><OptionSelect compact label={l("Publication","زمان نشر","د خپرېدو وخت")} value={draft.status==="SCHEDULED"?"SCHEDULED":"SENT"} options={[{value:"SENT",label:l("Send now","ارسال اکنون","اوس یې ولېږئ")},{value:"SCHEDULED",label:label("SCHEDULED")}]} onChange={v=>patch("status",v as AnnouncementStatus)}/>{draft.status==="SCHEDULED"?<DateTimePickerField compact label={l("Publish at","زمان نشر","د خپرېدو وخت")} value={draft.scheduledAt} minimumDate={new Date()} disabled={busy} onChange={v=>patch("scheduledAt",v)}/>:null}</>:null}
  </>}
  <Button variant="ghost" label={preview?t("tm3.edit"):l("Preview","پیش‌نمایش","مخکتنه")} disabled={busy} onPress={()=>setPreview(v=>!v)}/>
  <View style={styles.actions}>{!published?<Button variant="secondary" label={l("Save draft","ذخیره پیش‌نویس","مسوده خوندي کړئ")} disabled={!valid||busy||!canWrite} onPress={()=>submit("DRAFT")}/>:null}<Button label={published?l("Save changes","ذخیره تغییرات","بدلونونه خوندي کړئ"):draft.status==="SCHEDULED"?label("SCHEDULED"):t("tm3.sendAnnouncement")} disabled={!valid||busy||!canWrite||!validSchedule} loading={busy} onPress={()=>submit(published?draft.status:draft.status==="SCHEDULED"?"SCHEDULED":"SENT")}/></View>
  </ScrollView></SafeAreaView></Modal>:null}
  {detail?<Modal visible animationType="slide" onRequestClose={()=>{if(!busy)setDetailId(null);}}><SafeAreaView style={styles.screen}><View style={[row,{paddingHorizontal:12}]}><AppText weight="semibold" style={{flex:1,fontSize:16}}>{t("tm3.privateAnnouncements")}</AppText><Button variant="ghost" label={t("common.cancel")} disabled={busy} onPress={()=>setDetailId(null)}/></View><ScrollView contentContainerStyle={{padding:12,gap:9}}>
  {error?<AppText accessibilityRole="alert" style={{color:colors.danger}}>{error}</AppText>:null}
  <View style={row}><AppText variant="caption" muted style={{flex:1}}>{t("tm6.membersOnly")} · {label(status(detail))}</AppText>{priority(detail)}{detail.pinned?<Ionicons name="pin-outline" size={16} color={colors.primary}/>:null}</View>
  <AppText weight="semibold" style={{fontSize:17,lineHeight:24}}>{detail.title}</AppText><AppText variant="caption" muted>{label(detail.category??"GENERAL")} · {date(detail.scheduledAt??detail.publishedAt??detail.createdAt)}</AppText><AppText>{detail.body}</AppText>{detail.attachment?<View style={{gap:4}}><AppText variant="caption" muted>{detail.attachment.filename} · {Math.ceil(detail.attachment.sizeBytes/1024)} KB</AppText><Button variant="secondary" label={l("Save attachment","ذخیره پیوست","ضمیمه خوندي کړئ")} loading={downloadBusy} disabled={downloadBusy} onPress={()=>void download(detail.id)}/></View>:null}<AppText variant="caption" muted>{l("Recipients","گیرندگان","ترلاسه کوونکي")}: {label(detail.audience??"ALL")}</AppText>
  <View style={styles.actions}><Button variant="secondary" label={t("tm3.edit")} disabled={busy||!canWrite} onPress={()=>begin(detail)}/><Button variant="ghost" label={l("Duplicate","کاپی","کاپي")} disabled={busy||!canWrite} onPress={()=>begin(detail,true)}/><Button variant="ghost" label={detail.pinned?l("Unpin","برداشتن سنجاق","خوشې کړئ"):l("Pin","سنجاق","ټینګ کړئ")} disabled={busy||!canWrite} onPress={()=>change(detail,{pinned:!detail.pinned})}/>{["SENT","ARCHIVED"].includes(status(detail))?<Button variant="ghost" label={status(detail)==="ARCHIVED"?l("Restore","بازیابی","بیا راګرځول"):l("Archive","آرشیف","ارشیف")} disabled={busy||!canWrite} onPress={()=>change(detail,{status:status(detail)==="ARCHIVED"?"SENT":"ARCHIVED"})}/>:null}</View>
  {receiptLoading?<DataLoadingState variant="list" minHeight={100}/>:receiptError?<Button variant="secondary" label={t("common.retry")} onPress={()=>setRetry(v=>v+1)}/>:tracked&&["SENT","ARCHIVED"].includes(status(detail))?<View style={{gap:6,borderTopWidth:StyleSheet.hairlineWidth,borderColor:colors.border,paddingTop:8}}>
  <AppText weight="semibold" style={{fontSize:15}}>{l("Read status","وضعیت مطالعه","د لوستلو حالت")}</AppText>
  <View style={row}>{[[receipts.length,l("Recipients","گیرندگان","ترلاسه کوونکي")],[receipts.filter(r=>r.readAt).length,l("Read","خوانده","لوستل شوي")],[receipts.filter(r=>!r.readAt).length,l("Unread","نخوانده","نه لوستل شوي")]].map(([n,caption])=><View key={String(caption)} style={{flex:1,alignItems:"center",paddingVertical:5}}><AppText weight="semibold" style={{fontSize:18,color:colors.primary}}>{n}</AppText><AppText variant="caption" muted>{caption}</AppText></View>)}</View>
  {detail.requireAcknowledgment?<AppText variant="caption" muted>{receipts.filter(r=>r.acknowledgedAt).length}/{receipts.length} {l("acknowledged","تأیید کرده‌اند","تایید کړي")}</AppText>:null}
  <OptionSelect compact hideLabel label={l("Filter recipients","فلتر گیرندگان","ترلاسه کوونکي فلټر کړئ")} value={receiptFilter} options={[{value:"ALL",label:label("ALL")},{value:"READ",label:l("Read","خوانده","لوستل شوي")},{value:"UNREAD",label:l("Unread","نخوانده","نه لوستل شوي")},{value:"ACK",label:l("Acknowledged","تأیید‌شده","تایید شوي")}]} onChange={setReceiptFilter}/>
  {receiptRows.map(r=><View key={r.userId} style={[row,styles.item]}><View style={{flex:1}}><AppText weight="medium" style={{fontSize:13}}>{r.displayName}</AppText><AppText variant="caption" muted>{r.acknowledgedAt?l("Acknowledged","تأیید‌شده","تایید شوي"):r.readAt?date(r.readAt):l("Unread","نخوانده","نه لوستل شوي")}</AppText></View><Ionicons name={r.readAt?"checkmark-done":"time-outline"} color={r.readAt?colors.primary:colors.textMuted} size={17}/></View>)}
  {status(detail)==="SENT"?<Button variant="secondary" label={l("Remind unread members","یادآوری به نخوانده‌ها","نه لوستونکو ته یادونه")} disabled={busy||!canWrite||!receipts.some(r=>!r.readAt)} onPress={()=>Alert.alert(l("Send reminder?","یادآوری ارسال شود؟","یادونه ولېږل شي؟"),l("Only active unread recipients receive a reminder.","تنها گیرندگان فعال و نخوانده یادآوری دریافت می‌کنند.","یوازې فعال نه لوستونکي یادونه ترلاسه کوي."),[{text:t("common.cancel"),style:"cancel"},{text:l("Send","ارسال","لېږل"),onPress:()=>void execute(()=>teamGrowthApi.remindAnnouncement(token,teamId,detail.id))}])}/>:null}
  </View>:<AppText variant="caption" muted>{l("Recipient tracking is available for newly published announcements.","پیگیری گیرندگان برای اعلان‌های تازه نشرشده در دسترس است.","د نویو خپرو شویو اعلانونو لپاره تعقیب شته.")}</AppText>}
  </ScrollView></SafeAreaView></Modal>:null}
 </View>;
}
const styles=StyleSheet.create({screen:{flex:1,backgroundColor:colors.background},item:{borderBottomWidth:StyleSheet.hairlineWidth,borderColor:colors.border,paddingVertical:6,gap:4},actions:{flexDirection:"row",flexWrap:"wrap",gap:6,alignItems:"center"},iconButton:{minWidth:44,minHeight:44,alignItems:"center",justifyContent:"center"}});

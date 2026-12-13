import {smartBack} from "../../../../src/lib/smart-back";
import Ionicons from "@expo/vector-icons/Ionicons";
import {colors} from "@leaguekick/design-tokens";
import {useFocusEffect,useLocalSearchParams} from "expo-router";
import {useCallback,useEffect,useRef,useState} from "react";
import {Pressable,View,StyleSheet} from "react-native";
import {ApiRequestError,teamGrowthApi,type TeamGrowthAnnouncement} from "../../../../src/lib/api";
import {savePrivateAnnouncementAttachment} from "../../../../src/lib/team-announcement-files";
import {announcementLabel} from "../../../../src/lib/team-announcement-labels";
import {formatCompetitionDateTime} from "../../../../src/lib/date-time";
import {useAuth} from "../../../../src/providers/AuthProvider";
import {useLocale} from "../../../../src/providers/LocaleProvider";
import {AppText} from "../../../../src/components/ui/AppText";
import {Button} from "../../../../src/components/ui/Button";
import {Card} from "../../../../src/components/ui/Card";
import {DataLoadingState} from "../../../../src/components/ui/DataLoadingState";
import {Screen} from "../../../../src/components/ui/Screen";
import {TextField} from "../../../../src/components/ui/TextField";
import {OptionSelect} from "../../../../src/components/ui/OptionSelect";

export default function PrivateTeamAnnouncements(){
  const {teamId,announcementId}=useLocalSearchParams<{teamId:string;announcementId?:string}>();
  const {session}=useAuth(),{t,language,isRTL}=useLocale();
  const l=(en:string,fa:string,ps:string)=>language==="fa-AF"?fa:language==="ps-AF"?ps:en;
  const label=(value:string)=>announcementLabel(language,value);
  const [announcements,setAnnouncements]=useState<TeamGrowthAnnouncement[]>([]);
  const [loading,setLoading]=useState(true),[error,setError]=useState<string|null>(null);
  const [refresh,setRefresh]=useState(0),[query,setQuery]=useState(""),[filter,setFilter]=useState("ALL");
  const [selected,setSelected]=useState<string|null>(null),[detail,setDetail]=useState<TeamGrowthAnnouncement|null>(null);
  const [detailLoading,setDetailLoading]=useState(false),[detailError,setDetailError]=useState<string|null>(null),[detailRetry,setDetailRetry]=useState(0),[ackBusy,setAckBusy]=useState(false),[attachmentBusy,setAttachmentBusy]=useState(false);
  const scope=session&&teamId?session.accessToken+":"+teamId:null;
  const scopeRef=useRef(scope);scopeRef.current=scope;const selectedRef=useRef(selected);selectedRef.current=selected;
  const [loadedScope,setLoadedScope]=useState<string|null>(null),[detailScope,setDetailScope]=useState<string|null>(null);
  useFocusEffect(useCallback(()=>{
    let active=true;setAnnouncements([]);setLoadedScope(null);setError(null);setQuery("");setFilter("ALL");setSelected(announcementId??null);
    if(!session||!teamId){setLoading(false);return()=>{active=false;};}
    setLoading(true);
    void teamGrowthApi.announcements(session.accessToken,teamId).then(data=>{
      if(active){setAnnouncements(data.announcements);setLoadedScope(scope);setError(null);}
    }).catch(e=>{if(active){setAnnouncements([]);setLoadedScope(null);setError(e instanceof ApiRequestError?e.message:t("tm3.loadError"));}})
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[session?.accessToken,teamId,announcementId,refresh,t,scope]));
  useEffect(()=>{
    let active=true;setDetail(null);setDetailScope(null);setDetailError(null);setAckBusy(false);setAttachmentBusy(false);
    if(!selected||!session||!teamId){setDetailLoading(false);return;}
    setDetailLoading(true);
    void teamGrowthApi.openAnnouncement(session.accessToken,teamId,selected).then(({announcement})=>{
      if(active&&scopeRef.current===scope&&selectedRef.current===selected){setDetail(announcement);setDetailScope(scope);setAnnouncements(old=>old.map(a=>a.id===announcement.id?announcement:a));}
    }).catch(e=>{if(active)setDetailError(e instanceof ApiRequestError?e.message:t("tm3.loadError"));}).finally(()=>{if(active)setDetailLoading(false);});
    return()=>{active=false;};
  },[selected,session?.accessToken,teamId,scope,detailRetry,t]);
  async function acknowledge(){
    if(!detail||!session||!teamId||ackBusy||detailScope!==scope)return;
    const id=detail.id;setAckBusy(true);setDetailError(null);
    try{const {announcement}=await teamGrowthApi.openAnnouncement(session.accessToken,teamId,id,true);if(scopeRef.current===scope&&selectedRef.current===id){setDetail(announcement);setAnnouncements(old=>old.map(a=>a.id===id?announcement:a));}}
    catch(e){if(scopeRef.current===scope&&selectedRef.current===id)setDetailError(e instanceof ApiRequestError?e.message:t("tm3.actionFailed"));}
    finally{if(scopeRef.current===scope&&selectedRef.current===id)setAckBusy(false);}
  }
  async function saveAttachment(){
    if(!detail?.attachment||!session||!teamId||attachmentBusy||detailScope!==scope)return;
    const id=detail.id;setAttachmentBusy(true);setDetailError(null);
    try{await savePrivateAnnouncementAttachment(session.accessToken,teamId,id,()=>scopeRef.current===scope&&selectedRef.current===id);}
    catch(e){if(scopeRef.current===scope&&selectedRef.current===id)setDetailError(e instanceof Error?e.message:t("tm3.actionFailed"));}
    finally{if(scopeRef.current===scope&&selectedRef.current===id)setAttachmentBusy(false);}
  }
  const visible=scope&&loadedScope===scope?announcements:[];
  const filtered=visible.filter(a=>(filter==="ALL"||filter==="UNREAD"&&!a.readAt||filter==="IMPORTANT"&&["URGENT","IMPORTANT"].includes(a.priority??"NORMAL"))&&(a.title+" "+a.body).toLowerCase().includes(query.trim().toLowerCase()));
  const unread=visible.filter(a=>!a.readAt).length;
  const row={flexDirection:isRTL?"row-reverse" as const:"row" as const,alignItems:"center" as const,gap:8};
  const priority=(a:TeamGrowthAnnouncement)=>a.priority&&a.priority!=="NORMAL"?<AppText variant="caption" weight="semibold" style={{color:a.priority==="URGENT"?colors.danger:colors.warning}}>{label(a.priority)}</AppText>:null;
  const currentDetail=scope&&detailScope===scope&&detail?.id===selected?detail:null;
  return <Screen showHeader>
    <View style={{gap:4}}><AppText weight="semibold" style={{fontSize:17,lineHeight:24}}>{t("tm3.privateAnnouncements")}</AppText><View style={row}><Ionicons name="lock-closed-outline" color={colors.textMuted} size={14}/><AppText variant="caption" muted style={{flex:1}}>{t("tm3.memberOnly")}</AppText></View></View>
    {selected?<View style={{gap:8}}><Pressable accessibilityRole="button" onPress={()=>setSelected(null)} style={[row,{minHeight:44}]}><Ionicons name={isRTL?"arrow-forward":"arrow-back"} size={18} color={colors.primary}/><AppText style={{color:colors.primary,fontSize:13}}>{t("tm3.privateAnnouncements")}</AppText></Pressable>
    {detailLoading?<DataLoadingState variant="detail" minHeight={250}/>:null}
    {detailError?<Card><AppText accessibilityRole="alert" style={{color:colors.danger}}>{detailError}</AppText><Button label={t("common.retry")} variant="secondary" onPress={()=>setDetailRetry(v=>v+1)}/></Card>:null}
    {currentDetail?<><View style={row}><AppText variant="caption" muted style={{flex:1}}>{label(currentDetail.category??"GENERAL")}</AppText>{priority(currentDetail)}{currentDetail.pinned?<Ionicons name="pin-outline" size={16} color={colors.primary}/>:null}</View><AppText weight="semibold" style={{fontSize:17,lineHeight:24}}>{currentDetail.title}</AppText><AppText variant="caption" muted>{formatCompetitionDateTime(currentDetail.publishedAt??currentDetail.createdAt,language)}</AppText><AppText style={{fontSize:14,lineHeight:22}}>{currentDetail.body}</AppText>
    {currentDetail.attachment?<Card><View style={row}><Ionicons name="attach-outline" color={colors.primary} size={17}/><AppText style={{flex:1}}>{currentDetail.attachment.filename}</AppText></View><Button label={l("Save attachment","ذخیره پیوست","ضمیمه خوندي کړئ")} variant="secondary" loading={attachmentBusy} disabled={attachmentBusy} onPress={()=>void saveAttachment()}/></Card>:null}
    {currentDetail.requireAcknowledgment&&currentDetail.readAt?<>{currentDetail.acknowledgedAt?<AppText style={{color:colors.primary}}>{l("Acknowledged","تأیید‌شده","تایید شوي")} · {formatCompetitionDateTime(currentDetail.acknowledgedAt,language)}</AppText>:<Button label={l("Acknowledge","تأیید دریافت","تایید کړئ")} loading={ackBusy} disabled={ackBusy} onPress={()=>void acknowledge()}/>}</>:null}</>:null}</View>:<>
    {error?<Card><AppText style={{color:colors.danger}}>{error}</AppText><Button label={t("common.retry")} variant="secondary" onPress={()=>setRefresh(x=>x+1)}/></Card>:null}
    {loading?<DataLoadingState variant="list" minHeight={300}/>:<>
        <TextField compact hideLabel label={l("Search announcements","جستجوی اعلان‌ها","اعلانونه ولټوئ")} value={query} onChangeText={setQuery} maxLength={120}/>
        <OptionSelect compact hideLabel label={l("Filter announcements","فلتر اعلان‌ها","اعلانونه فلټر کړئ")} value={filter} options={[{value:"ALL",label:label("ALL")},{value:"UNREAD",label:l("Unread","نخوانده","نه لوستل شوي")+" ("+unread+")"},{value:"IMPORTANT",label:label("IMPORTANT")}]} onChange={setFilter}/>
        <AppText variant="caption" muted>{filtered.length} {t("tm93.announcements")}</AppText>
        {!filtered.length&&!error&&loadedScope===scope?<AppText muted>{visible.length?t("tm6.noMatches"):t("tm3.noAnnouncements")}</AppText>:null}
        {filtered.map(item=><Pressable key={item.id} accessibilityRole="button" onPress={()=>setSelected(item.id)} style={{gap:4,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:colors.border,paddingVertical:9}}>
          <View style={row}>{item.pinned?<Ionicons name="pin-outline" size={15} color={colors.primary}/>:<Ionicons name="megaphone-outline" size={15} color={colors.textMuted}/>}<AppText variant="caption" muted style={{flex:1}}>{label(item.category??"GENERAL")}</AppText>{priority(item)}</View>
          <View style={row}>{!item.readAt?<View style={{width:7,height:7,borderRadius:4,backgroundColor:colors.primary}}/>:null}<AppText weight={item.readAt?"medium":"semibold"} style={{flex:1,fontSize:14,lineHeight:20}}>{item.title}</AppText><Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={16} color={colors.textMuted}/></View>
          <AppText numberOfLines={2} style={{fontSize:13,lineHeight:19}}>{item.body}</AppText><AppText variant="caption" muted>{formatCompetitionDateTime(item.publishedAt??item.createdAt,language)}{item.acknowledgedAt?" · "+l("Acknowledged","تأیید‌شده","تایید شوي"):""}</AppText>
        </Pressable>)}
      </>}
    </>}
    <Button label={t("teams.backToTeams")} variant="ghost" onPress={()=>smartBack()}/>
  </Screen>;
}

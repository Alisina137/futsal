import {smartBack} from "../../../../src/lib/smart-back";
import Ionicons from "@expo/vector-icons/Ionicons";
import {colors} from "@leaguekick/design-tokens";
import {useFocusEffect,useLocalSearchParams} from "expo-router";
import {useCallback,useMemo,useState} from "react";
import {Pressable,View,StyleSheet} from "react-native";
import {ApiRequestError,teamGrowthApi,type TeamGrowthAnnouncement} from "../../../../src/lib/api";
import {formatCompetitionDateTime} from "../../../../src/lib/date-time";
import {useAuth} from "../../../../src/providers/AuthProvider";
import {useLocale} from "../../../../src/providers/LocaleProvider";
import {AppText} from "../../../../src/components/ui/AppText";
import {Button} from "../../../../src/components/ui/Button";
import {Card} from "../../../../src/components/ui/Card";
import {DataLoadingState} from "../../../../src/components/ui/DataLoadingState";
import {Screen} from "../../../../src/components/ui/Screen";
import {TextField} from "../../../../src/components/ui/TextField";

export default function PrivateTeamAnnouncements(){
  const {teamId,announcementId}=useLocalSearchParams<{teamId:string;announcementId?:string}>();
  const {session}=useAuth(),{t,language,isRTL}=useLocale();
  const l=(en:string,fa:string,ps:string)=>language==="fa-AF"?fa:language==="ps-AF"?ps:en;
  const [announcements,setAnnouncements]=useState<TeamGrowthAnnouncement[]>([]);
  const [loading,setLoading]=useState(true),[error,setError]=useState<string|null>(null);
  const [refresh,setRefresh]=useState(0),[query,setQuery]=useState("");
  const [selected,setSelected]=useState<string|null>(null);
  const scope=session&&teamId?session.accessToken+":"+teamId:null;
  const [loadedScope,setLoadedScope]=useState<string|null>(null);
  useFocusEffect(useCallback(()=>{
    let active=true;setAnnouncements([]);setLoadedScope(null);setError(null);setQuery("");setSelected(announcementId??null);
    if(!session||!teamId){setLoading(false);return()=>{active=false;};}
    setLoading(true);
    void teamGrowthApi.announcements(session.accessToken,teamId).then(data=>{
      if(active){setAnnouncements(data.announcements);setLoadedScope(scope);setError(null);}
    }).catch(e=>{if(active){setAnnouncements([]);setLoadedScope(null);setError(e instanceof ApiRequestError?e.message:t("tm3.loadError"));}})
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[session?.accessToken,teamId,announcementId,refresh,t,scope]));
  const visible=scope&&loadedScope===scope?announcements:[];
  const filtered=useMemo(()=>visible.filter(a=>(a.title+" "+a.body).toLowerCase().includes(query.trim().toLowerCase())),[visible,query]);
  const detail=selected?visible.find(a=>a.id===selected):null;
  const row={flexDirection:isRTL?"row-reverse" as const:"row" as const,alignItems:"center" as const,gap:8};
  return <Screen showHeader>
    <View style={{gap:4}}>
      <AppText weight="semibold" style={{fontSize:17,lineHeight:24}}>{t("tm3.privateAnnouncements")}</AppText>
      <View style={row}><Ionicons name="lock-closed-outline" color={colors.textMuted} size={14}/><AppText variant="caption" muted style={{flex:1}}>{t("tm3.memberOnly")}</AppText></View>
    </View>
    {error?<Card><AppText style={{color:colors.danger}}>{error}</AppText>
      <Button label={t("common.retry")} variant="secondary" onPress={()=>setRefresh(x=>x+1)}/></Card>:null}
    {loading?<DataLoadingState variant="list" minHeight={300}/>:detail?
      <View style={{gap:10}}><Pressable accessibilityRole="button" onPress={()=>setSelected(null)} style={[row,{minHeight:44}]}><Ionicons name={isRTL?"arrow-forward":"arrow-back"} size={18} color={colors.primary}/><AppText style={{color:colors.primary,fontSize:13}}>{t("tm3.privateAnnouncements")}</AppText></Pressable><AppText weight="semibold" style={{fontSize:17,lineHeight:24}}>{detail.title}</AppText><AppText variant="caption" muted>{formatCompetitionDateTime(detail.createdAt,language)}</AppText><AppText style={{fontSize:14,lineHeight:22}}>{detail.body}</AppText></View>
      :<>
        {selected&&loadedScope===scope?<AppText muted>{l("Announcement unavailable.","اعلان در دسترس نیست.","اعلان شتون نه لري.")}</AppText>:null}
        <TextField compact hideLabel label={l("Search announcements","جستجوی اعلان‌ها","اعلانونه ولټوئ")} value={query} onChangeText={setQuery} maxLength={120}/>
        <AppText variant="caption" muted>{filtered.length} {t("tm93.announcements")}</AppText>
        {!filtered.length&&!error&&loadedScope===scope?<AppText muted>{visible.length?t("tm6.noMatches"):t("tm3.noAnnouncements")}</AppText>:null}
        {filtered.map(item=><Pressable key={item.id} accessibilityRole="button" onPress={()=>setSelected(item.id)} style={{gap:4,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:colors.border,paddingVertical:9}}>
          <View style={row}><Ionicons name="megaphone-outline" size={17} color={colors.primary}/><AppText weight="semibold" style={{flex:1,fontSize:14,lineHeight:20}}>{item.title}</AppText><Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={16} color={colors.textMuted}/></View>
          <AppText variant="caption" muted>{formatCompetitionDateTime(item.createdAt,language)}</AppText>
          <AppText numberOfLines={2} style={{fontSize:13,lineHeight:19}}>{item.body}</AppText>
        </Pressable>)}
      </>}
    <Button label={t("teams.backToTeams")} variant="ghost" onPress={()=>smartBack()}/>
  </Screen>;
}

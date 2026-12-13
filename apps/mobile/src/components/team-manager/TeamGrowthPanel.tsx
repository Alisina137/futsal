import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type {TeamDto,TeamDirectoryItemDto} from "@leaguekick/contracts";
import {router} from "expo-router";
import {useEffect,useMemo,useRef,useState,type ComponentProps} from "react";
import {Alert,Image,Modal,Pressable,ScrollView,Share,StyleSheet,View,useWindowDimensions} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {ApiRequestError,marketingApi,resolveMediaImageUrl,teamApi,teamGrowthApi,
  type TeamGrowthData,type TeamGrowthPost} from "../../lib/api";
import {formatCompetitionDateTime} from "../../lib/date-time";
import {kabulDay,calendarMonthKey} from "../../lib/team-manager-schedule";
import {TeamAnalyticsPlayers} from "./TeamAnalyticsPlayers";
import {MediaPhotoSurface} from "./MediaPhotoSurface";
import {TeamAnnouncementWorkspace} from "./TeamAnnouncementWorkspace";
import {analyticsSeasons,rankedPlayerMetrics,teamSideSummary,scopedTeamAnalytics,
  type AnalyticsFilters,type AnalyticsRange,type PlayerMetric} from "../../lib/team-manager-analytics";
import {DirectoryFilterSelect} from "../social/DirectoryFilterSelect";
import {useLocale} from "../../providers/LocaleProvider";
import {useAuth} from "../../providers/AuthProvider";
import {AppText} from "../ui/AppText";
import {Button as BaseButton} from "../ui/Button";
import {Card} from "../ui/Card";
import {DataLoadingState} from "../ui/DataLoadingState";
import {DateTimePickerField} from "../ui/DateTimePickerField";
import {OptionSelect} from "../ui/OptionSelect";
import {useSmartBackGuard} from "../../hooks/useSmartBackGuard";
import {TextField} from "../ui/TextField";
import {managerChartPage} from "../../lib/team-manager-mobile-layout";
import {CompactActionEditor,CompactActionButton} from "../ui/CompactActionEditor";
import {challengeDirection,challengeDraftValid,challengePendingWith} from "../../lib/team-manager-matches";
import {navigationViewKey,readNavigationView,writeNavigationView} from "../../lib/navigation-view-state";

type Tab="media"|"statistics"|"matches";
function Button(props:ComponentProps<typeof BaseButton>){return <BaseButton {...props} style={{minHeight:44,paddingHorizontal:6,paddingVertical:4,borderRadius:6,borderWidth:1,...props.style}} labelStyle={{fontSize:13,lineHeight:18,...props.labelStyle}}/>;}
const resultColors=[colors.success,colors.textMuted,colors.danger];
function Counter({label,value,color}:{label:string;value:number|string;color?:string}){
 return <View style={styles.summaryMetric}><AppText weight="semibold" forceLtr style={{fontSize:18,lineHeight:24,color:color??colors.text}}>{value}</AppText><AppText variant="caption" muted>{label}</AppText></View>;
}
function Options({items,current,onChange,label}:{items:{id:string;name:string}[];current:string;onChange:(id:string)=>void;label?:string}){
  const {isRTL}=useLocale();
  const {fontScale}=useWindowDimensions();
  if(label)return <OptionSelect compact hideLabel label={label} value={current} onChange={onChange} options={items.map(x=>({value:x.id,label:x.name}))}/>;
  return <View accessibilityRole="tablist" style={{gap:4,alignItems:"stretch",flexDirection:isRTL?"row-reverse":"row",flexWrap:fontScale>1.25?"wrap":"nowrap"}}>
    {items.map(item=><Pressable key={item.id} onPress={()=>onChange(item.id)}
      accessibilityRole="tab" accessibilityState={{selected:current===item.id}}
      style={[styles.chip,fontScale>1.25&&{flexBasis:"40%"},item.id===current&&styles.active]}>
      <AppText variant="caption" weight="semibold" style={[styles.tabLabel,item.id===current&&{color:colors.onPrimary}]}>{item.name}</AppText>
    </Pressable>)}
  </View>;
}

export function TeamGrowthPanel({tab,team,token,canWrite}:{tab:Tab;team:TeamDto;token:string;canWrite:boolean}){
  const {t,language,isRTL}=useLocale();
  const {width,fontScale}=useWindowDimensions();
  const inlineFilters=width>=340&&fontScale<=1.15;
  const {session}=useAuth();
  const draftKey=session?.user.id?`@leaguekick:media-draft:v1:${session.user.id}:${team.id}`:null;
  const draftKeyRef=useRef(draftKey);
  const mutationRef=useRef(false),uploadRef=useRef(false);
  const scope=token+":"+team.id;
  const scopeRef=useRef(scope);scopeRef.current=scope;
  const [clock,setClock]=useState(()=>Date.now());
  useEffect(()=>{if(tab!=="matches")return;setClock(Date.now());const timer=setInterval(()=>setClock(Date.now()),15000);return()=>clearInterval(timer);},[tab]);
  draftKeyRef.current=draftKey;
  const tr=(key:string)=>t(`tm3.${key}` as never);
  const l=(en:string,fa:string,ps:string)=>language==="fa-AF"?fa:language==="ps-AF"?ps:en;
  const date=(x:string)=>formatCompetitionDateTime(x,language);
  const [data,setData]=useState<TeamGrowthData|null>(null);
  const [loadedDataKey,setLoadedDataKey]=useState<string|null>(null);
  const [teams,setTeams]=useState<TeamDirectoryItemDto[]>([]);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false),[uploading,setUploading]=useState(false);
  const [error,setError]=useState<string|null>(null),[message,setMessage]=useState<string|null>(null);
  const [refresh,setRefresh]=useState(0);
  const [postBody,setPostBody]=useState("");
  const [imageUrl,setImageUrl]=useState<string|null>(null);
  const [postEditing,setPostEditing]=useState<string|null>(null);
  const [composerOpen,setComposerOpen]=useState(false);
  const [draftAvailable,setDraftAvailable]=useState(false);
  const [draftBusy,setDraftBusy]=useState(false);
  const [postFilter,setPostFilter]=useState<"ALL"|"PHOTOS"|"TEXT">("ALL");
  const [postQuery,setPostQuery]=useState("");
  const [announcementOpen,setAnnouncementOpen]=useState(false);
  const [postDetail,setPostDetail]=useState<string|null>(null);
  const [photoViewer,setPhotoViewer]=useState<string|null>(null);
  const [photoMode,setPhotoMode]=useState(false);
  const [previewPost,setPreviewPost]=useState(false);
  const [postOldest,setPostOldest]=useState(false);
  const [photoOldest,setPhotoOldest]=useState(false);
  const [challengeTarget,setChallengeTarget]=useState("");
  const [challengeOpponent,setChallengeOpponent]=useState<TeamDirectoryItemDto|null>(null);
  const [opponentPage,setOpponentPage]=useState(1),[opponentMore,setOpponentMore]=useState(false),[opponentLoading,setOpponentLoading]=useState(false),[opponentError,setOpponentError]=useState(false),[opponentRetry,setOpponentRetry]=useState(0);
  const [opponentQuery,setOpponentQuery]=useState("");
  const friendlyViewKey=navigationViewKey(session?.user.id??"anonymous","/dashboard","friendlies:"+team.id);
  const [direction,setDirection]=useState<"ALL"|"INCOMING"|"OUTGOING">(()=>readNavigationView(friendlyViewKey+":direction","ALL"));
  const [challengeSearch,setChallengeSearch]=useState("");
  const [challengeTime,setChallengeTime]=useState("");
  const [challengeVenue,setChallengeVenue]=useState("");
  const [challengeMessage,setChallengeMessage]=useState("");
  const [showChallengeForm,setShowChallengeForm]=useState(false);
  const closeChallenge=()=>{
    if(busy||mutationRef.current)return;
    const discard=()=>{setChallengeTarget("");setChallengeOpponent(null);setChallengeSearch("");setChallengeTime("");setChallengeVenue("");setChallengeMessage("");setShowChallengeForm(false);setOpponentPage(1);setOpponentQuery("");setTeams([]);setOpponentMore(false);setError(null);};
    if(challengeTarget||challengeSearch.trim()||challengeTime||challengeVenue.trim()||challengeMessage.trim())Alert.alert(t("phase88.discardTitle"),t("phase88.discardBody"),[{text:t("phase88.keepEditing"),style:"cancel"},{text:t("phase88.discard"),style:"destructive",onPress:discard}]);else discard();
  };
  const [challengeFilter,setChallengeFilter]=useState<"PENDING"|"ACCEPTED"|"HISTORY"|"ALL">(()=>readNavigationView(friendlyViewKey,"PENDING"));
  const [cancelChallengeId,setCancelChallengeId]=useState<string|null>(null);
  const [mediaSection,setMediaSection]=useState<"POSTS"|"PHOTOS"|"ANNOUNCEMENTS">("POSTS");
  const [mediaRequest,setMediaRequest]=useState({key:"",offset:0,retry:0});
  const [mediaResult,setMediaResult]=useState<{key:string;posts:TeamGrowthPost[];total:number;postTotal:number;photoTotal:number;hasMore:boolean}|null>(null);
  const [mediaLoading,setMediaLoading]=useState(false),[mediaError,setMediaError]=useState(false);
  const mediaQuery=mediaSection==="PHOTOS"?"":postQuery.trim();
  const mediaFilter=mediaSection==="PHOTOS"?"PHOTOS":postFilter;
  const mediaOldest=mediaSection==="PHOTOS"?photoOldest:postOldest;
  const mediaKey=JSON.stringify([scope,refresh,mediaSection,mediaFilter,mediaQuery,mediaOldest]);
  const mediaOffset=mediaRequest.key===mediaKey?mediaRequest.offset:0;
  useEffect(()=>{setMediaRequest(old=>old.key===mediaKey?old:{key:mediaKey,offset:0,retry:0});},[mediaKey]);
  useEffect(()=>{
    if(tab!=="media"||mediaSection==="ANNOUNCEMENTS")return;
    let active=true;setMediaLoading(true);setMediaError(false);
    const timer=setTimeout(()=>{void teamGrowthApi.mediaPosts(token,team.id,{offset:mediaOffset,filter:mediaFilter,q:mediaQuery,oldest:mediaOldest}).then(value=>{
      if(active&&scopeRef.current===scope)setMediaResult(old=>({...value,key:mediaKey,posts:mediaOffset&&old?.key===mediaKey?[...old.posts.filter(p=>!value.posts.some(n=>n.id===p.id)),...value.posts]:value.posts}));
    }).catch(()=>{if(active)setMediaError(true);}).finally(()=>{if(active)setMediaLoading(false);});},mediaQuery?250:0);
    return()=>{active=false;clearTimeout(timer);};
  },[tab,mediaSection,mediaKey,mediaOffset,mediaRequest.retry,token,team.id,scope,mediaFilter,mediaQuery,mediaOldest]);
  const activeMedia=mediaResult?.key===mediaKey?mediaResult:null;
  function moreMedia(){if(!activeMedia?.hasMore||mediaLoading)return;setMediaRequest({key:mediaKey,offset:activeMedia.posts.length,retry:0});}
  function retryMedia(){setMediaRequest(old=>({key:mediaKey,offset:mediaOffset,retry:old.retry+1}));}
  const [deleteCandidate,setDeleteCandidate]=useState<string|null>(null);
  const [postMenu,setPostMenu]=useState<string|null>(null);
  const currentTeam=useRef(team.id);
  currentTeam.current=team.id;
  const [statSection,setStatSection]=useState<"PERFORMANCE"|"PLAYERS"|"TRENDS"|"HISTORY">("PERFORMANCE");
  const [statCompetition,setStatCompetition]=useState("ALL");
  const [statSeason,setStatSeason]=useState("ALL");
  const [statRange,setStatRange]=useState<AnalyticsRange>("ALL");
  const [statMetric,setStatMetric]=useState<PlayerMetric>("GOALS");
  const [statFiltersOpen,setStatFiltersOpen]=useState(false);
  const [chartPage,setChartPage]=useState(0);
  useEffect(()=>setChartPage(0),[statCompetition,statSeason,statRange,team.id,scope]);

  // Never retain an editable post or uploaded photo when switching licensed teams.
  useEffect(()=>{
    setPostBody("");setImageUrl(null);setPostEditing(null);setDeleteCandidate(null);
    setComposerOpen(false);setDraftAvailable(false);setDraftBusy(false);
    setPostFilter("ALL");setPostQuery("");setAnnouncementOpen(false);
    setUploading(false);setMediaSection("POSTS");
    setPostDetail(null);setPhotoViewer(null);setPhotoMode(false);setPreviewPost(false);setPostOldest(false);setPhotoOldest(false);
    setChallengeTarget("");setChallengeOpponent(null);setChallengeSearch("");setChallengeTime("");setChallengeVenue("");setOpponentPage(1);setOpponentQuery("");setOpponentMore(false);setOpponentError(false);setDirection(readNavigationView(friendlyViewKey+":direction","ALL"));
    setChallengeMessage("");setShowChallengeForm(false);setChallengeFilter(readNavigationView(friendlyViewKey,"PENDING"));
    setCancelChallengeId(null);setTeams([]);setBusy(false);setError(null);setMessage(null);
    mutationRef.current=false;uploadRef.current=false;
    setData(null);setLoadedDataKey(null);setMediaResult(null);setMediaRequest({key:"",offset:0,retry:0});
    setStatFiltersOpen(false);setStatSection("PERFORMANCE");setStatCompetition("ALL");
    setStatSeason("ALL");setStatRange("ALL");setStatMetric("GOALS");
    
  },[team.id,draftKey,scope]);
  useEffect(()=>{
    let active=true;setDraftAvailable(false);
    if(draftKey)void AsyncStorage.getItem(draftKey).then(value=>{
      if(active)setDraftAvailable(!!value);
    }).catch(()=>{});
    return()=>{active=false;};
  },[draftKey]);
  useEffect(()=>{
    let current=true;
    setLoading(true);setError(null);setData(null);setLoadedDataKey(null);
    void teamGrowthApi.list(token,team.id)
      .then(value=>{if(current){setData(value);setLoadedDataKey(draftKey);}})
      .catch(err=>{if(current){setData(null);setError(err instanceof ApiRequestError?err.message:t("tm3.loadError"));}})
      .finally(()=>{if(current)setLoading(false);});
    return()=>{current=false;};
  },[token,team.id,draftKey,refresh,t]);
  useEffect(()=>{if(!showChallengeForm)return;const timer=setTimeout(()=>{setOpponentQuery(challengeSearch.trim());setOpponentPage(1);setOpponentRetry(v=>v+1);},300);return()=>clearTimeout(timer);},[challengeSearch,showChallengeForm]);
  useEffect(()=>{
    if(tab!=="matches"||!showChallengeForm||opponentQuery!==challengeSearch.trim())return;
    let current=true;const controller=new AbortController();setOpponentLoading(true);setOpponentError(false);
    void teamApi.discover(token,{q:opponentQuery,province:"",city:"",district:"",sort:"alphabetical",scope:"all",page:opponentPage,limit:20},controller.signal).then(v=>{if(current){setTeams(old=>opponentPage===1?v.teams:[...old.filter(p=>!v.teams.some(n=>n.id===p.id)),...v.teams]);setOpponentMore(v.hasMore);}}).catch(()=>{if(current&&!controller.signal.aborted)setOpponentError(true);}).finally(()=>{if(current)setOpponentLoading(false);});
    return()=>{current=false;controller.abort();};
  },[tab,token,team.id,showChallengeForm,opponentQuery,challengeSearch,opponentPage,opponentRetry]);
  useEffect(()=>{if(tab==="matches"&&loadedDataKey===draftKey&&!loading){writeNavigationView(friendlyViewKey,challengeFilter);writeNavigationView(friendlyViewKey+":direction",direction);}},[tab,loadedDataKey,draftKey,loading,friendlyViewKey,challengeFilter,direction]);

  async function execute(fn:()=>Promise<unknown>,after?:()=>void){
    if(busy||mutationRef.current||!canWrite||loading||loadedDataKey!==draftKey)return;
    mutationRef.current=true;
    const teamAtStart=team.id,keyAtStart=draftKeyRef.current;
    const current=()=>currentTeam.current===teamAtStart&&draftKeyRef.current===keyAtStart&&scopeRef.current===scope;
    setBusy(true);setError(null);setMessage(null);
    try{
      await fn();
      if(!current())return;
      after?.();setMessage(t("tm3.saved"));setRefresh(v=>v+1);
    }catch(e){if(current())setError(e instanceof ApiRequestError?e.message:t("tm3.actionFailed"));}
    finally{if(current()){mutationRef.current=false;setBusy(false);}}
  }
  async function selectPhoto(){
    if(!canWrite||uploading||uploadRef.current||busy)return;
    uploadRef.current=true;setUploading(true);
    const selectedTeam=team.id;
    const draftAtStart=draftKeyRef.current;
    try{
      const permission=await ImagePicker.requestMediaLibraryPermissionsAsync();
      if(!permission.granted){
        if(currentTeam.current===selectedTeam&&draftKeyRef.current===draftAtStart&&scopeRef.current===scope)setError(tr("photoPermission"));
        return;
      }
      const result=await ImagePicker.launchImageLibraryAsync({mediaTypes:["images"],quality:0.8});
      if(result.canceled||!result.assets[0]||currentTeam.current!==selectedTeam||draftKeyRef.current!==draftAtStart||scopeRef.current!==scope)return;
      setUploading(true);setError(null);
      const asset=result.assets[0];
      const image=await marketingApi.uploadUserPostImage(token,{
        uri:asset.uri,mimeType:asset.mimeType??"image/jpeg",
        ...(asset.fileSize!==undefined?{size:asset.fileSize}:{}),
      });
      if(currentTeam.current===selectedTeam&&draftKeyRef.current===draftAtStart&&scopeRef.current===scope)setImageUrl(image.imageUrl);
    }catch(e){
      if(currentTeam.current===selectedTeam&&draftKeyRef.current===draftAtStart&&scopeRef.current===scope)
        setError(e instanceof ApiRequestError?e.message:t("tm3.uploadError"));
    }finally{if(currentTeam.current===selectedTeam&&draftKeyRef.current===draftAtStart&&scopeRef.current===scope){uploadRef.current=false;setUploading(false);}}
  }
  async function selectFilePhoto(){
    if(!canWrite||uploading||uploadRef.current||busy)return;
    uploadRef.current=true;setUploading(true);
    const teamAtStart=team.id,keyAtStart=draftKeyRef.current;
    try{
      const file=await DocumentPicker.getDocumentAsync({type:"image/*",multiple:false,copyToCacheDirectory:true});
      if(file.canceled||!file.assets[0]||currentTeam.current!==teamAtStart||
        draftKeyRef.current!==keyAtStart||scopeRef.current!==scope)return;
      const asset=file.assets[0];
      setUploading(true);setError(null);
      const image=await marketingApi.uploadUserPostImage(token,{
        uri:asset.uri,mimeType:asset.mimeType??"image/jpeg",
        ...(asset.size!==undefined?{size:asset.size}:{}),
      });
      if(currentTeam.current===teamAtStart&&draftKeyRef.current===keyAtStart&&scopeRef.current===scope)
        setImageUrl(image.imageUrl);
    }catch(e){
      if(currentTeam.current===teamAtStart&&draftKeyRef.current===keyAtStart&&scopeRef.current===scope)
        setError(e instanceof ApiRequestError?e.message:t("tm3.uploadError"));
    }finally{
      if(currentTeam.current===teamAtStart&&draftKeyRef.current===keyAtStart&&scopeRef.current===scope){uploadRef.current=false;setUploading(false);}
    }
  }
  function editPost(post:TeamGrowthPost){
    setPostEditing(post.id);setPostBody(post.body);setImageUrl(post.imageUrl);
    setPhotoMode(false);setPreviewPost(false);setComposerOpen(true);
  }
  function resetPost(){setPostBody("");setImageUrl(null);setPostEditing(null);setPreviewPost(false);setPhotoMode(false);}
  async function saveDraft(){
    if(!draftKey||draftBusy||(!postBody.trim()&&!imageUrl)||postEditing)return;
    setDraftBusy(true);setError(null);
    try{
      await AsyncStorage.setItem(draftKey,JSON.stringify({body:postBody.trim(),imageUrl}));
      if(draftKeyRef.current===draftKey){setDraftAvailable(true);setMessage(t("tm6.draftSaved"));}
    }catch{if(draftKeyRef.current===draftKey)setError(t("tm6.draftError"));}
    finally{if(draftKeyRef.current===draftKey)setDraftBusy(false);}
  }
  async function restoreDraft(){
    if(!draftKey||draftBusy)return;
    setDraftBusy(true);
    try{
      const stored=await AsyncStorage.getItem(draftKey);
      if(draftKeyRef.current!==draftKey)return;
      if(!stored){setDraftAvailable(false);return;}
      const content=JSON.parse(stored) as {body?:unknown;imageUrl?:unknown};
      setPostBody(typeof content.body==="string"?content.body.slice(0,2000):"");
      setImageUrl(typeof content.imageUrl==="string"?content.imageUrl:null);
      setPostEditing(null);setMediaSection("POSTS");setComposerOpen(true);
    }catch{if(draftKeyRef.current===draftKey)setError(t("tm6.draftError"));}
    finally{if(draftKeyRef.current===draftKey)setDraftBusy(false);}
  }
  async function discardDraft(){
    if(!draftKey||draftBusy)return;
    setDraftBusy(true);
    try{
      await AsyncStorage.removeItem(draftKey);
      if(draftKeyRef.current===draftKey){setDraftAvailable(false);setMessage(t("tm6.draftDiscarded"));}
    }catch{if(draftKeyRef.current===draftKey)setError(t("tm6.draftError"));}
    finally{if(draftKeyRef.current===draftKey)setDraftBusy(false);}
  }
  function newPost(){resetPost();setComposerOpen(true);setMediaSection("POSTS");}
  function newPhoto(){resetPost();setPhotoMode(true);setComposerOpen(true);void selectPhoto();}
  function newAnnouncement(){setAnnouncementOpen(true);}
  function sharePost(post:TeamGrowthPost){void Share.share({message:[team.name,post.body,post.imageUrl?resolveMediaImageUrl(post.imageUrl):null].filter(Boolean).join("\n\n")}).catch(()=>{});}
  function confirmRemovePhoto(post:TeamGrowthPost){if(!post.body.trim()){Alert.alert(tr("phase5ConfirmDelete"),l("This photo is the entire post. Delete the post instead.","این عکس تمام پست است. خود پست را حذف کنید.","دا عکس ټول پوسټ دی. پوسټ ړنګ کړئ."));return;}Alert.alert(tr("removePhoto"),l("Remove only the image and keep the text?","فقط عکس حذف شود و متن باقی بماند؟","یوازې عکس لرې او متن وساتل شي؟"),[{text:t("common.cancel"),style:"cancel"},{text:tr("removePhoto"),style:"destructive",onPress:()=>void execute(()=>teamGrowthApi.updatePost(token,team.id,post.id,{body:post.body,imageUrl:null}),()=>setPhotoViewer(null))}]);}
  const shownPosts=mediaSection==="POSTS"?activeMedia?.posts??[]:[];
  const photos=mediaSection==="PHOTOS"?activeMedia?.posts??[]:shownPosts.filter(p=>!!p.imageUrl);
  const photoGroups=useMemo(()=>{const groups=new Map<string,TeamGrowthPost[]>();for(const p of photos){const key=calendarMonthKey(p.publishedAt,language);groups.set(key,[...(groups.get(key)??[]),p]);}return [...groups.entries()];},[photos,language]);
  const viewedPhotoIndex=photos.findIndex(p=>p.id===photoViewer);
  const viewedPhoto=photos[viewedPhotoIndex];
  const viewedPost=activeMedia?.posts.find(p=>p.id===postDetail)??data?.posts.find(p=>p.id===postDetail);
  const analytics=data?.stats.analytics;
  const analyticsFilters:AnalyticsFilters=useMemo(()=>({competitionId:statCompetition,season:statSeason,range:statRange}),[statCompetition,statSeason,statRange]);
  const scoped=useMemo(()=>analytics?scopedTeamAnalytics(analytics,team.id,analyticsFilters):null,[analytics,team.id,analyticsFilters]);
  // All-time is still shown on servers that predate detailed analytics.
  const statistics=scoped?.stats??data?.stats;
  const monthly=scoped?.monthly??[];
  const goalPeak=Math.max(1,...monthly.flatMap(item=>[item.goalsFor,item.goalsAgainst]));
  const chart=managerChartPage(monthly,chartPage,width,fontScale);
  const teamLogo=resolveMediaImageUrl(team.logoUrl);
  useSmartBackGuard(Boolean(showChallengeForm||composerOpen),busy||uploading||draftBusy);
  const closeComposer=()=>{if(busy||uploading||draftBusy)return;const original=activeMedia?.posts.find(p=>p.id===postEditing)??data?.posts.find(p=>p.id===postEditing);const changed=original?original.body!==postBody||original.imageUrl!==imageUrl:!!postBody.trim()||!!imageUrl;const discard=()=>{resetPost();setComposerOpen(false);setError(null);};if(changed)Alert.alert(t("phase88.discardTitle"),t("phase88.discardBody"),[{text:t("phase88.keepEditing"),style:"cancel"},{text:t("phase88.discard"),style:"destructive",onPress:discard}]);else discard();};
  const seasons=analytics?analyticsSeasons(analytics.matches):[];
  const analyticsPlayers=scoped?.players??[];
  const analyticsScopeLabel=[statCompetition==="ALL"?t("tm7.allCompetitions"):data?.stats.competitionHistory.find(c=>c.id===statCompetition)?.name??t("tm7.unknownCompetition"),statSeason==="ALL"?t("tm7.allSeasons"):statSeason,statRange==="ALL"?t("tm7.allDates"):t(`tm7.range.${statRange}` as never)].join(" · ");
  const homeSummary=scoped?teamSideSummary(scoped.matches,team.id,"HOME"):null;
  const awaySummary=scoped?teamSideSummary(scoped.matches,team.id,"AWAY"):null;
  const statHistory=(data?.stats.competitionHistory??[]).filter(c=>
    (statCompetition==="ALL"||c.id===statCompetition)&&
    (statSeason==="ALL"&&statRange==="ALL"||
      !!scoped?.matchingCompetitionIds.has(c.id)));
  const filteredChallenges=data?.challenges.map(c=>({...c,status:c.status==="PENDING"&&Date.parse(c.proposedAt)<=clock?"EXPIRED":c.status})).filter(c=>challengeFilter==="ALL"||
    challengeFilter==="HISTORY"&&(["DECLINED","CANCELLED","EXPIRED"].includes(c.status)||(c.status==="ACCEPTED"&&Date.parse(c.proposedAt)<=clock))||
    c.status===challengeFilter&&(c.status!=="ACCEPTED"||Date.parse(c.proposedAt)>clock)).filter(c=>direction==="ALL"||challengeDirection(c,team.id)===direction).sort((a,b)=>challengeFilter==="HISTORY"?Date.parse(b.proposedAt)-Date.parse(a.proposedAt):Date.parse(a.proposedAt)-Date.parse(b.proposedAt))??[];
  const discovery=opponentQuery===challengeSearch.trim()?teams.filter(item=>item.id!==team.id&&item.status==="ACTIVE"):[];
  const opponentPending=!!challengeOpponent&&challengePendingWith(data?.challenges??[],team.id,challengeOpponent.id,clock);
  const validChallenge=challengeDraftValid({teamId:team.id,opponent:challengeOpponent,proposedAt:challengeTime,venue:challengeVenue,message:challengeMessage},clock)&&challengeTarget===challengeOpponent?.id&&!opponentPending;
  const confirmChallengeDecision=(c:{id:string;opponentName:string},decision:"ACCEPTED"|"DECLINED")=>{const title=tr(decision==="ACCEPTED"?"accept":"decline");Alert.alert(title,c.opponentName,[{text:t("common.cancel"),style:"cancel"},{text:title,style:decision==="DECLINED"?"destructive":"default",onPress:()=>void execute(()=>teamGrowthApi.decideChallenge(token,team.id,c.id,decision))}]);};

  const renderGoalsChart=()=>monthly.length?<View testID="tm91-monthly-goals" style={{gap:spacing.sm}}>
            <View style={[styles.actions,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText weight="semibold" style={{color:colors.primary}}>{tr("goalsFor")}</AppText><AppText muted>{tr("goalsAgainst")}</AppText></View>
            <View style={{gap:3,flexDirection:isRTL?"row-reverse":"row"}}>
              {chart.rows.map(item=><View key={item.month} style={styles.monthColumn}>
                <View style={styles.monthBars}>
                  <View style={[styles.goalBar,{height:Math.max(item.goalsFor?3:0,item.goalsFor/goalPeak*96),backgroundColor:colors.primary}]}/>
                  <View style={[styles.goalBar,{height:Math.max(item.goalsAgainst?3:0,item.goalsAgainst/goalPeak*96),backgroundColor:colors.textMuted}]}/>
                </View>
                <AppText variant="caption" weight="bold" forceLtr>{item.goalsFor} / {item.goalsAgainst}</AppText><AppText variant="caption" muted forceLtr style={{fontSize:10,textAlign:"center"}}>{item.month}</AppText>
              </View>)}
            </View>
            {chart.pages>1?<View style={[styles.mediaHeading,{flexDirection:isRTL?"row-reverse":"row"}]}><Button variant="ghost" label={t("tm5.previous")} disabled={chart.page===0} onPress={()=>setChartPage(chart.page-1)}/><AppText variant="caption" style={{flex:1,textAlign:"center"}}>{chart.page+1}/{chart.pages}</AppText><Button variant="ghost" label={t("tm5.next")} disabled={chart.page===chart.pages-1} onPress={()=>setChartPage(chart.page+1)}/></View>:null}
          </View>:null;
  return <View style={{gap:8}}>
    {error?<Card><AppText style={{color:colors.danger}}>{error}</AppText>
      <Button label={t("common.retry")} variant="secondary" onPress={()=>setRefresh(x=>x+1)}/></Card>:null}
    {message?<Card style={{backgroundColor:colors.primarySoft}}><AppText style={{color:colors.primary}}>{message}</AppText></Card>:null}
    {loading?<DataLoadingState variant="list" minHeight={300}/>:data&&loadedDataKey===draftKey?<>
      {tab==="media"?<>
        <View testID="tm6-media-header" style={{gap:6}}>
          <View style={[styles.mediaHeading,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <AppText weight="semibold" style={{flex:1,fontSize:15,lineHeight:20}}>{t("tm6.mediaTitle")}</AppText>
            <Button testID="tm6-new-post" label={mediaSection==="PHOTOS"?tr("addPhoto"):mediaSection==="ANNOUNCEMENTS"?tr("newAnnouncement"):tr("createPost")} variant="ghost" disabled={!canWrite||busy} onPress={mediaSection==="PHOTOS"?newPhoto:mediaSection==="ANNOUNCEMENTS"?newAnnouncement:newPost}/>
          </View>
          {draftAvailable&&mediaSection==="POSTS"?<Card style={styles.compactCard}><View style={[styles.actions,{flexDirection:isRTL?"row-reverse":"row"}]}><Button testID="tm6-restore-draft" variant="secondary" label={t("tm6.resumeDraft")} loading={draftBusy} onPress={()=>void restoreDraft()}/><Button variant="ghost" label={t("tm6.discardDraft")} disabled={draftBusy} onPress={()=>void discardDraft()}/></View><AppText variant="caption" muted>{t("tm6.draftDeviceHint")}</AppText></Card>:null}
        </View>
        <Options items={[{id:"POSTS",name:t("tm93.posts")+" ("+(activeMedia?.postTotal??data.posts.length)+")"},{id:"PHOTOS",name:t("tm93.photos")+" ("+(activeMedia?.photoTotal??data.posts.filter(p=>!!p.imageUrl).length)+")"},{id:"ANNOUNCEMENTS",name:t("tm93.announcements")+" ("+data.announcements.length+")"}]}
          current={mediaSection} onChange={id=>{setMediaSection(id as typeof mediaSection);setPostMenu(null);}}/>
        {mediaSection==="POSTS"||composerOpen?<>
          {composerOpen?<Modal visible animationType="slide" onRequestClose={closeComposer}>
            <SafeAreaView style={styles.composerScreen}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:10,gap:8}}><Card testID="tm6-post-composer" style={styles.compactCard}>
            {error?<AppText accessibilityRole="alert" style={{color:colors.danger}}>{error}</AppText>:null}
            <View style={[styles.mediaHeading,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText weight="semibold" style={{flex:1,fontSize:16,lineHeight:22}}>{postEditing?tr("editPost"):photoMode?tr("addPhoto"):tr("createPost")}</AppText><Button variant="ghost" label={t("common.cancel")} disabled={busy||uploading||draftBusy} onPress={closeComposer}/></View>
            <AppText variant="caption" muted>{tr("postHelp")}</AppText>
            {previewPost?<AppText>{postBody}</AppText>:<TextField compact label={tr("postBody")} value={postBody} multiline onChangeText={setPostBody} maxLength={2000}/>}
            <AppText variant="caption" muted forceLtr>{postBody.length}/2000</AppText>
            <Button variant="ghost" label={previewPost?tr("edit"):l("Preview","پیش‌نمایش","مخکتنه")} onPress={()=>setPreviewPost(v=>!v)} disabled={busy||uploading}/>
            <AppText variant="caption" muted>{t("tm6.publicOnly")}</AppText>
            {imageUrl?<Image source={{uri:resolveMediaImageUrl(imageUrl)??imageUrl}} resizeMode="cover" style={styles.mediaImage}/>:null}
            <View style={styles.actions}>
              <Button label={tr("addPhoto")} variant="secondary" loading={uploading} disabled={!canWrite||busy}
                onPress={()=>void selectPhoto()}/>
              <Button label={t("tm6.chooseFiles")} variant="secondary" loading={uploading}
                disabled={!canWrite||busy} onPress={()=>void selectFilePhoto()}/>
              {imageUrl?<Button label={tr("removePhoto")} variant="ghost" onPress={()=>setImageUrl(null)}/>:null}
            </View>
            <Button testID="tm6-publish-now" label={postEditing?tr("savePost"):t("tm6.publishNow")} loading={busy}
              disabled={!canWrite||busy||uploading||draftBusy||(!postBody.trim()&&!imageUrl)||(photoMode&&!imageUrl)}
              onPress={()=>void execute(async()=>{
                const input={body:postBody.trim(),imageUrl};
                if(postEditing)await teamGrowthApi.updatePost(token,team.id,postEditing,input);
                else await teamGrowthApi.createPost(token,team.id,input);
              },()=>{
                resetPost();setComposerOpen(false);
                if(!postEditing&&draftKey){
                  void AsyncStorage.removeItem(draftKey).then(()=>{
                    if(draftKeyRef.current===draftKey)setDraftAvailable(false);
                  }).catch(()=>{});
                }
              })}/>
            {!postEditing?<Button testID="tm6-save-draft" variant="secondary"
              label={t("tm6.saveDraft")} loading={draftBusy}
              disabled={!canWrite||draftBusy||busy||uploading||(!postBody.trim()&&!imageUrl)}
              onPress={()=>void saveDraft()}/>:null}
            <Button variant="ghost" label={t("common.cancel")}
              disabled={busy||uploading||draftBusy} onPress={closeComposer}/>
          </Card></ScrollView></SafeAreaView></Modal>:null}
          {mediaSection==="POSTS"?<Card testID="tm6-published-posts" style={styles.mediaList}>
            <AppText weight="semibold" style={{fontSize:15,lineHeight:20}}>{tr("publishedPosts")} ({activeMedia?.postTotal??data.posts.length})</AppText>
            <TextField compact hideLabel testID="tm6-post-search" label={t("tm6.searchPosts")}
              value={postQuery} onChangeText={setPostQuery} maxLength={100}/>
            <Options label={t("tm6.filter.ALL")} current={postFilter} onChange={next=>setPostFilter(next as typeof postFilter)}
              items={["ALL","PHOTOS","TEXT"].map(id=>({id,name:t(`tm6.filter.${id}` as never)}))}/>
            <View style={[styles.mediaHeading,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText variant="caption" muted style={{flex:1}}>{t("tm6.results",{count:activeMedia?.total??0})}</AppText><Button variant="ghost" label={postOldest?l("Oldest","قدیمی‌ترین","تر ټولو پخوانی"):l("Newest","جدیدترین","تر ټولو نوی")} onPress={()=>setPostOldest(v=>!v)}/></View>
            {mediaLoading&&!activeMedia?<DataLoadingState variant="list" minHeight={150}/>:null}
            {mediaError?<Button label={t("common.retry")} variant="secondary" onPress={retryMedia}/>:null}
            {!mediaLoading&&!mediaError&&!shownPosts.length?<AppText muted>{activeMedia?.postTotal?t("tm6.noMatches"):tr("noPosts")}</AppText>:null}
            {shownPosts.map(post=><View style={styles.postCard} key={post.id}>
              <View style={[styles.mediaHeading,{flexDirection:isRTL?"row-reverse":"row"}]}>
                {teamLogo?<Image source={{uri:teamLogo}} style={styles.postLogo}/>:<Ionicons name="shield-checkmark-outline" size={20} color={colors.primary}/>}
                <View style={{flex:1,minWidth:0}}><AppText weight="semibold" style={styles.smallLabel}>{team.name}</AppText><AppText variant="caption" muted>{date(post.publishedAt)}</AppText></View>
                <Pressable accessibilityRole="button" accessibilityLabel={tr("edit")} accessibilityState={{expanded:postMenu===post.id}} onPress={()=>setPostMenu(v=>v===post.id?null:post.id)} style={styles.menuButton}><Ionicons name="ellipsis-vertical" size={20} color={colors.textMuted}/></Pressable>
              </View>
              {post.body?<Pressable onPress={()=>setPostDetail(post.id)} accessibilityRole="button"><AppText numberOfLines={4}>{post.body}</AppText></Pressable>:null}
              {post.imageUrl?<Pressable accessibilityRole="button" onPress={()=>setPhotoViewer(post.id)}><Image source={{uri:resolveMediaImageUrl(post.imageUrl)??post.imageUrl}} resizeMode="cover" style={styles.mediaImage}/></Pressable>:null}
              <View style={[styles.engagement,{flexDirection:isRTL?"row-reverse":"row"}]}>
                <Ionicons name="heart-outline" color={colors.primary} size={16}/>
                <AppText variant="caption" muted>{t("tm6.likes",{count:post.likeCount??0})}</AppText>
                <Ionicons name="chatbubble-outline" color={colors.primary} size={16}/>
                <AppText variant="caption" muted>{t("tm6.comments",{count:post.commentCount??0})}</AppText>
              </View>
              <View style={styles.actions}>
                {postMenu===post.id?<><Button label={l("View post","دیدن پست","پوسټ وګورئ")} variant="ghost" onPress={()=>{setPostMenu(null);setPostDetail(post.id);}}/><Button label={l("Share","اشتراک‌گذاری","شریکول")} variant="ghost" onPress={()=>{setPostMenu(null);sharePost(post);}}/><Button label={tr("edit")} variant="secondary" disabled={!canWrite} onPress={()=>{setPostMenu(null);editPost(post);}}/>
                <Button label={tr("delete")} variant="ghost" disabled={!canWrite||busy}
                  onPress={()=>{setPostMenu(null);setDeleteCandidate(post.id);}}/></>:null}
                <Button label={tr("viewInteractions")} variant="ghost"
                  onPress={()=>router.push({pathname:"/posts/[postId]/comments",params:{postId:post.id}})}/>
              </View>
            </View>)}
            {activeMedia?.hasMore?<Button label={l("Load more","بیشتر","نور")} variant="secondary" loading={mediaLoading} disabled={mediaLoading} onPress={moreMedia}/>:null}
            {deleteCandidate?<Card style={{borderColor:colors.danger}}>
              <AppText weight="semibold">{tr("phase5ConfirmDelete")}</AppText>
              <View style={styles.actions}>
                <Button label={tr("delete")} variant="danger" disabled={!canWrite}
                  loading={busy} onPress={()=>void execute(
                    ()=>teamGrowthApi.deletePost(token,team.id,deleteCandidate),
                    ()=>setDeleteCandidate(null))}/>
                <Button label={t("common.cancel")} variant="secondary"
                  onPress={()=>setDeleteCandidate(null)}/>
              </View>
            </Card>:null}
          </Card>:null}
        </>:null}
        {mediaSection==="PHOTOS"?<>
          <Card style={styles.compactCard}>
            <AppText weight="semibold" style={{fontSize:15,lineHeight:20}}>{tr("phase5Photos")}</AppText>
            <View style={[styles.mediaHeading,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText variant="caption" muted style={{flex:1}}>{activeMedia?.total??0} {t("tm93.photos")}</AppText><Button variant="ghost" label={photoOldest?l("Oldest","قدیمی‌ترین","تر ټولو پخوانی"):l("Newest","جدیدترین","تر ټولو نوی")} onPress={()=>setPhotoOldest(v=>!v)}/></View>
            {mediaLoading&&!activeMedia?<DataLoadingState variant="list" minHeight={150}/>:null}{mediaError?<Button label={t("common.retry")} variant="secondary" onPress={retryMedia}/>:null}{!photos.length&&!mediaLoading&&!mediaError?<AppText muted>{tr("phase5NoPhotos")}</AppText>:photoGroups.map(([month,items])=><View key={month} style={{gap:4}}><AppText variant="caption" weight="semibold" forceLtr>{month}</AppText><View style={[styles.photoGrid,{flexDirection:isRTL?"row-reverse":"row"}]}>{items.map(post=><Pressable key={post.id} accessibilityRole="button" accessibilityLabel={post.body||tr("phase5Photos")} onPress={()=>setPhotoViewer(post.id)} style={styles.photoTile}><Image source={{uri:resolveMediaImageUrl(post.imageUrl)??post.imageUrl!}} style={styles.photoImage} resizeMode="cover"/></Pressable>)}</View></View>)}
          </Card>
          {activeMedia?.hasMore?<Button label={l("Load more","بیشتر","نور")} variant="secondary" loading={mediaLoading} disabled={mediaLoading} onPress={moreMedia}/>:null}
        </>:mediaSection==="ANNOUNCEMENTS"?<>
          <TeamAnnouncementWorkspace key={scope} teamId={team.id} token={token} userId={session?.user.id??""} canWrite={canWrite}
            items={data.announcements} createRequested={announcementOpen} onCreateHandled={()=>setAnnouncementOpen(false)}
            onItemsChange={announcements=>{if(scopeRef.current===scope)setData(old=>old?{...old,announcements}:old);}}/>
        </>:null}
        {viewedPhoto?<Modal visible animationType="fade" onRequestClose={()=>setPhotoViewer(null)}><SafeAreaView style={styles.friendlyScreen}><View style={[styles.mediaHeading,{paddingHorizontal:10,flexDirection:isRTL?"row-reverse":"row"}]}><Button variant="ghost" label={t("common.cancel")} onPress={()=>setPhotoViewer(null)}/><AppText weight="semibold" style={{flex:1,textAlign:"center"}} forceLtr>{viewedPhotoIndex+1}/{photos.length}</AppText><Button variant="ghost" label={l("Share","اشتراک‌گذاری","شریکول")} onPress={()=>sharePost(viewedPhoto)}/></View><ScrollView contentContainerStyle={{padding:10,gap:8}}><MediaPhotoSurface key={viewedPhoto.id} uri={resolveMediaImageUrl(viewedPhoto.imageUrl)??viewedPhoto.imageUrl!} height={Math.min(width,360)} previous={()=>{if(viewedPhotoIndex>0)setPhotoViewer(photos[viewedPhotoIndex-1]!.id);}} next={()=>{if(viewedPhotoIndex<photos.length-1)setPhotoViewer(photos[viewedPhotoIndex+1]!.id);}}/><View style={[styles.mediaHeading,{flexDirection:isRTL?"row-reverse":"row"}]}><Button variant="secondary" label={t("tm5.previous")} disabled={viewedPhotoIndex<=0} onPress={()=>setPhotoViewer(photos[viewedPhotoIndex-1]?.id??null)}/><View style={{flex:1}}/><Button variant="secondary" label={t("tm5.next")} disabled={viewedPhotoIndex>=photos.length-1} onPress={()=>setPhotoViewer(photos[viewedPhotoIndex+1]?.id??null)}/></View><AppText>{viewedPhoto.body}</AppText><AppText variant="caption" muted>{date(viewedPhoto.publishedAt)}</AppText><Button variant="secondary" label={l("Open original post","باز کردن پست اصلی","اصلي پوسټ پرانیزئ")} onPress={()=>{setPhotoViewer(null);setPostDetail(viewedPhoto.id);}}/><Button variant="ghost" label={tr("removePhoto")} disabled={!canWrite||busy} onPress={()=>confirmRemovePhoto(viewedPhoto)}/><Button variant="ghost" label={tr("editPost")} disabled={!canWrite||busy} onPress={()=>{setPhotoViewer(null);editPost(viewedPhoto);}}/></ScrollView></SafeAreaView></Modal>:null}
        {viewedPost?<Modal visible animationType="slide" onRequestClose={()=>setPostDetail(null)}><SafeAreaView style={styles.friendlyScreen}><View style={[styles.mediaHeading,{paddingHorizontal:10,flexDirection:isRTL?"row-reverse":"row"}]}><AppText weight="semibold" style={{flex:1,fontSize:16}}>{team.name}</AppText><Button variant="ghost" label={t("common.cancel")} onPress={()=>setPostDetail(null)}/></View><ScrollView contentContainerStyle={{padding:10,gap:8}}><AppText variant="caption" muted>{date(viewedPost.publishedAt)}</AppText><AppText>{viewedPost.body}</AppText>{viewedPost.imageUrl?<Image source={{uri:resolveMediaImageUrl(viewedPost.imageUrl)??viewedPost.imageUrl}} style={styles.mediaImage} resizeMode="contain"/>:null}<AppText variant="caption" muted>{t("tm6.likes",{count:viewedPost.likeCount??0})} · {t("tm6.comments",{count:viewedPost.commentCount??0})}</AppText><Button variant="secondary" label={tr("viewInteractions")} onPress={()=>{setPostDetail(null);router.push({pathname:"/posts/[postId]/comments",params:{postId:viewedPost.id}});}}/><View style={styles.actions}><Button variant="ghost" label={tr("editPost")} disabled={!canWrite||busy} onPress={()=>{setPostDetail(null);editPost(viewedPost);}}/><Button variant="ghost" label={l("Share","اشتراک‌گذاری","شریکول")} onPress={()=>sharePost(viewedPost)}/></View></ScrollView></SafeAreaView></Modal>:null}
      </>:null}

      {tab==="statistics"?<View testID="tm7-analytics" style={styles.analyticsWorkspace}>
        <View accessibilityRole="tablist" style={{flexDirection:isRTL?"row-reverse":"row",flexWrap:fontScale>1.25?"wrap":"nowrap",gap:2}}>{[{id:"PERFORMANCE",name:tr("stats.PERFORMANCE")},{id:"PLAYERS",name:t("tm93.players")},{id:"TRENDS",name:t("tm7.trends")},{id:"HISTORY",name:t("tm93.history")}].map(item=><Pressable key={item.id} accessibilityRole="tab" accessibilityState={{selected:statSection===item.id}} onPress={()=>setStatSection(item.id as typeof statSection)} style={[styles.analyticsTab,fontScale>1.25&&{flexBasis:"45%"},statSection===item.id&&{borderBottomColor:colors.primary}]}><AppText weight="medium" style={{fontSize:12,lineHeight:16,textAlign:"center",color:statSection===item.id?colors.primary:colors.textMuted}}>{item.name}</AppText></Pressable>)}</View>
        <Card testID="tm7-filters" style={styles.analyticsFilters}>
          <Pressable accessibilityRole="button" accessibilityLabel={l("Analytics filters","فلترهای تحلیل","د تحلیل فلټرونه")} accessibilityState={{expanded:statFiltersOpen}} onPress={()=>setStatFiltersOpen(v=>!v)} style={[styles.mediaHeading,{flexDirection:isRTL?"row-reverse":"row",minHeight:44}]}><Ionicons name="options-outline" color={colors.primary} size={17}/><View style={{flex:1,minWidth:0,gap:2}}><AppText weight="medium" style={{fontSize:13}}>{l("Filters","فلترها","فلټرونه")}</AppText><AppText variant="caption" muted>{analyticsScopeLabel}</AppText></View><Ionicons name={statFiltersOpen?"chevron-up":"chevron-down"} color={colors.textMuted} size={15}/></Pressable>
          {analytics?statFiltersOpen?<View style={{gap:6}}> <AppText variant="caption" muted>{t("tm7.verifiedOnly")}</AppText>
            <DirectoryFilterSelect testID="tm7-competition-select" compact
              label={t("tm7.competition")} allLabel={t("tm7.allCompetitions")}
              value={statCompetition==="ALL"?"":statCompetition}
              options={data.stats.competitionHistory.map(c=>({value:c.id,label:c.name}))}
              onSelect={value=>setStatCompetition(value||"ALL")}/>
            <View style={[styles.analyticsFilterRow,{flexDirection:inlineFilters?(isRTL?"row-reverse":"row"):"column"}]}>
              <View style={[styles.analyticsFilterHalf,!inlineFilters&&{width:"100%",flex:0}]}>
                <DirectoryFilterSelect testID="tm7-season-select" compact
                  label={t("tm7.season")} allLabel={t("tm7.allSeasons")}
                  value={statSeason==="ALL"?"":statSeason}
                  options={seasons.map(value=>({value,label:value}))}
                  onSelect={value=>setStatSeason(value||"ALL")}/>
              </View>
              <View style={[styles.analyticsFilterHalf,!inlineFilters&&{width:"100%",flex:0}]}>
                <DirectoryFilterSelect testID="tm7-range-select" compact
                  label={t("tm7.dateRange")} allLabel={t("tm7.allDates")}
                  value={statRange==="ALL"?"":statRange}
                  options={(["D30","D90","D365"] as const).map(value=>({
                    value,label:t(`tm7.range.${value}` as never),
                  }))}
                  onSelect={value=>setStatRange((value||"ALL") as AnalyticsRange)}/>
              </View>
            </View>
            {statCompetition!=="ALL"||statSeason!=="ALL"||statRange!=="ALL"?
              <Button label={t("tm7.clearFilters")} variant="secondary"
                onPress={()=>{setStatCompetition("ALL");setStatSeason("ALL");setStatRange("ALL");}}/>:null}
          </View>:null:<AppText variant="caption" muted>{t("tm7.updateRequired")}</AppText>}
        </Card>
        {statSection==="PERFORMANCE"&&statistics?<View testID="tm7-performance" style={styles.analyticsWorkspace}>
          <View style={[styles.metricGrid,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <Counter label={tr("played")} value={statistics.played}/>
            <Counter label={tr("winRate")} value={statistics.played?statistics.winRate+"%":"—"}/>
            <Counter label={tr("goalsFor")} value={statistics.goalsFor}/>
            <Counter label={tr("wins")} value={statistics.wins} color={colors.success}/>
            <Counter label={tr("draws")} value={statistics.draws} color={colors.textMuted}/>
            <Counter label={tr("losses")} value={statistics.losses} color={colors.danger}/>
          </View>
          <Card style={styles.analyticsFilters}>
            <AppText weight="semibold" style={{fontSize:15}}>{t("tm7.resultDistribution")}</AppText>
            {statistics.played>0?<><View testID="tm7-distribution" accessible accessibilityLabel={tr("wins")+": "+statistics.wins+", "+tr("draws")+": "+statistics.draws+", "+tr("losses")+": "+statistics.losses} style={[styles.distribution,{flexDirection:isRTL?"row-reverse":"row",height:12}]}>{[statistics.wins,statistics.draws,statistics.losses].map((v,i)=>v>0?<View key={i} style={{flex:v,backgroundColor:resultColors[i]}}/>:null)}</View><View style={[styles.mediaHeading,{flexDirection:isRTL?"row-reverse":"row",justifyContent:"space-between",flexWrap:"wrap"}]}>{[{label:tr("wins"),value:statistics.wins},{label:tr("draws"),value:statistics.draws},{label:tr("losses"),value:statistics.losses}].map((m,i)=><AppText key={m.label} variant="caption" style={{color:resultColors[i]}}>{m.value} {m.label}</AppText>)}</View></>:<AppText muted>{t("tm7.noVerifiedMatches")}</AppText>}
            <View style={styles.analyticsDivider}/><AppText weight="semibold" style={{fontSize:15}}>{l("Scoring performance","عملکرد گلزنی","د ګولونو کارکردګي")}</AppText>
            <View style={[styles.metricGrid,{flexDirection:isRTL?"row-reverse":"row"}]}><Counter label={tr("goalsFor")} value={statistics.goalsFor}/><Counter label={tr("goalsAgainst")} value={statistics.goalsAgainst}/><Counter label={tr("goalDifference")} value={(statistics.goalDifference>0?"+":"")+statistics.goalDifference}/><Counter label={l("Scored / match","گل در بازی","ګول پر لوبه")} value={statistics.played?(statistics.goalsFor/statistics.played).toFixed(2):"—"}/><Counter label={l("Conceded / match","گل خورده در بازی","خوړلي ګولونه پر لوبه")} value={statistics.played?(statistics.goalsAgainst/statistics.played).toFixed(2):"—"}/></View>
            <AppText variant="caption" muted>{tr("officialStatsHint")}</AppText>
          </Card>
          {homeSummary&&awaySummary?<Card style={styles.analyticsFilters}><AppText weight="semibold" style={{fontSize:15}}>{l("Home vs away","میزبان و مهمان","کور او بهر")}</AppText><View style={[styles.mediaHeading,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText variant="caption" muted style={{flex:1}}>{l("Side","موقعیت","ځای")}</AppText>{[tr("played"),tr("wins"),tr("draws"),tr("losses")].map((v,i)=><AppText key={i} variant="caption" muted style={{flex:1,textAlign:"center",fontSize:11}}>{v}</AppText>)}</View>{[{label:l("Home","میزبان","کور"),v:homeSummary},{label:l("Away","مهمان","بهر"),v:awaySummary}].map(m=><View key={m.label} style={[styles.mediaHeading,{flexDirection:isRTL?"row-reverse":"row",borderTopWidth:StyleSheet.hairlineWidth,borderColor:colors.border,paddingVertical:6}]}><AppText weight="medium" style={{flex:1,fontSize:13}}>{m.label}</AppText>{[m.v.played,m.v.wins,m.v.draws,m.v.losses].map((v,i)=><AppText key={i} forceLtr style={{flex:1,textAlign:"center",fontSize:13}}>{v}</AppText>)}</View>)}</Card>:null}
          {scoped?.trend.length?<Card style={styles.analyticsFilters}><View style={[styles.mediaHeading,{flexDirection:isRTL?"row-reverse":"row",flexWrap:"wrap"}]}><AppText weight="semibold" style={{flex:1,minWidth:90,fontSize:15}}>{t("tm7.recentForm")}</AppText>{[...scoped.trend.slice(0,5)].reverse().map(match=><Pressable key={match.id} accessibilityRole="button" accessibilityLabel={t(`tm7.result.${match.result}` as never)} onPress={()=>router.push({pathname:"/competitions/[competitionId]/matches/[matchId]",params:{competitionId:match.competitionId,matchId:match.id,managerTeamId:team.id}})} style={[styles.trendChip,{minHeight:44,minWidth:44}]}><AppText variant="caption" weight="bold" style={{color:match.result==="WIN"?colors.success:match.result==="DRAW"?colors.textMuted:colors.danger}}>{t(`tm7.short.${match.result}` as never)}</AppText></Pressable>)}</View></Card>:null}
          <Card style={styles.analyticsFilters}><View style={[styles.mediaHeading,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText weight="semibold" style={{flex:1,fontSize:15}}>{l("Player leaders","بازیکنان برتر","غوره لوبغاړي")}</AppText><Button variant="ghost" label={t("tm93.players")} onPress={()=>{setStatMetric("GOALS");setStatSection("PLAYERS");}}/></View>{([{metric:"GOALS",label:t("tm93.topScorers")},{metric:"ASSISTS",label:l("Top assists","بیشترین پاس گل","ډېر ګول پاسونه")},{metric:"APPEARANCES",label:l("Most appearances","بیشترین بازی","ډېرې لوبې")}] as {metric:PlayerMetric;label:string}[]).map(m=>{const p=rankedPlayerMetrics(analyticsPlayers,m.metric)[0];return <Pressable key={m.metric} accessibilityRole="button" onPress={()=>{setStatMetric(m.metric);setStatSection("PLAYERS");}} style={[styles.mediaHeading,{flexDirection:isRTL?"row-reverse":"row",minHeight:44,borderTopWidth:StyleSheet.hairlineWidth,borderColor:colors.border,paddingVertical:5}]}><Ionicons name="person-outline" size={17} color={colors.textMuted}/><View style={{flex:1,minWidth:0}}><AppText weight="medium" style={{fontSize:13}}>{p&&p.value!=null&&p.value>0?p.player.displayName:"—"}</AppText><AppText variant="caption" muted>{m.label}</AppText></View><AppText weight="semibold" forceLtr>{p&&p.value!=null&&p.value>0?p.value:"—"}</AppText><Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={14} color={colors.textMuted}/></Pressable>;})}</Card>
          <AppText variant="caption" muted>{tr("titles")}: {statCompetition==="ALL"&&statSeason==="ALL"&&statRange==="ALL"?data.stats.championships:t("tm7.titlesAllTime")} · {l("Verified knockout titles; full history upgrade follows.","قهرمانی‌های تأییدشده حذفی؛ تکمیل تاریخچه در مرحله بعد.","تایید شوي حذفي اتلولۍ؛ بشپړ تاریخ په بل پړاو کې.")}</AppText>
        </View>:null}

        {statSection==="PLAYERS"?(scoped?<TeamAnalyticsPlayers key={scope} players={analyticsPlayers} rows={scoped.playerRows} matches={scoped.matches} competitions={data.stats.competitionHistory} teamId={team.id} metric={statMetric} onMetric={setStatMetric} scopeLabel={analyticsScopeLabel}/>:<AppText muted>{t("tm7.updateRequired")}</AppText>):null}

        {statSection==="TRENDS"?<Card testID="tm7-trends" style={styles.analyticsFilters}>
          {renderGoalsChart()}
          <AppText weight="semibold" style={{fontSize:15,lineHeight:20}}>{t("tm7.recentForm")}</AppText>
          {!analytics?<AppText muted>{t("tm7.updateRequired")}</AppText>:
            !scoped?.trend.length?<AppText muted>{t("tm7.noDatedMatches")}</AppText>:<>
              <View style={[styles.trendChips,{flexDirection:isRTL?"row-reverse":"row"}]}>
                {[...scoped.trend].reverse().map(match=><View key={match.id}
                  accessibilityLabel={t(`tm7.result.${match.result}` as never)}
                  style={[styles.trendChip,{backgroundColor:match.result==="WIN"?colors.primarySoft:
                    match.result==="DRAW"?colors.surfaceMuted:colors.background}]}>
                  <AppText weight="bold" style={{color:match.result==="WIN"?colors.primary:
                    match.result==="DRAW"?colors.textMuted:colors.danger}}>
                    {t(`tm7.short.${match.result}` as never)}
                  </AppText>
                </View>)}
              </View>
              {scoped.trend.map(match=><View style={styles.item} key={match.id}>
                <View style={[styles.mediaHeading,{flexDirection:isRTL?"row-reverse":"row"}]}>
                  <AppText weight="semibold" style={{flex:1}}>{data.stats.competitionHistory
                    .find(c=>c.id===match.competitionId)?.name??t("tm7.unknownCompetition")}</AppText>
                  <AppText weight="bold">{match.goalsFor} : {match.goalsAgainst}</AppText>
                </View>
                <AppText variant="caption" muted>{date(match.startsAt)} · {t(`tm7.result.${match.result}` as never)}</AppText>
              </View>)}
            </>}
          <AppText variant="caption" muted>{t("tm7.trendsHint")}</AppText>
        </Card>:null}

        {statSection==="HISTORY"?<Card testID="tm7-history" style={styles.analyticsFilters}>
          <AppText weight="semibold" style={{fontSize:15,lineHeight:20}}>{tr("historyAndAwards")}</AppText>
          {!statHistory.length?<AppText muted>{tr("noHistory")}</AppText>:null}
          {(statSeason!=="ALL"||statRange!=="ALL")?
            <AppText variant="caption" muted>{t("tm7.historyPeriodHint")}</AppText>:null}
          {statHistory.map(c=><View key={c.id} style={styles.item}>
            <AppText weight="bold">{c.name} {c.champion?"🏆":""}</AppText>
            <AppText variant="caption" muted>{c.format.replaceAll("_"," ")} · {c.status.replaceAll("_"," ")} · {c.registrationStatus.replaceAll("_"," ")}</AppText>
            {c.champion?<AppText weight="semibold" style={{color:colors.primary}}>{tr("confirmedTitle")}</AppText>:null}
            {c.rewards.length?<><AppText weight="semibold">{tr("offeredRewards")}</AppText>
              {c.rewards.map((reward,i)=><AppText key={i} variant="caption">{reward.title} · {reward.prize} ({reward.category})</AppText>)}
            </>:null}
            <Button label={tr("competitionDetails")} variant="secondary" onPress={()=>router.push({
              pathname:"/competitions/[competitionId]",params:{competitionId:c.id},
            })}/>
          </View>)}
          <AppText variant="caption" muted>{tr("rewardCaution")}</AppText>
        </Card>:null}
      </View>:null}

      {tab==="matches"?<>
        <Card style={styles.friendlyCard}><View style={[styles.mediaHeading,{flexDirection:isRTL?"row-reverse":"row"}]}><AppText weight="semibold" style={{flex:1,fontSize:15}}>{tr("friendlyChallenges")}</AppText><Button label={tr("newChallenge")} variant="ghost" style={styles.friendlyAction} labelStyle={styles.friendlyLabel} disabled={!canWrite||busy} onPress={()=>{setError(null);setShowChallengeForm(true);}}/></View>
          {showChallengeForm?<CompactActionEditor title={tr("newChallenge")} busy={busy} error={error} onClose={closeChallenge} footer={<CompactActionButton label={tr("sendChallenge")} loading={busy} disabled={!canWrite||busy||!validChallenge} onPress={()=>{if(!challengeDraftValid({teamId:team.id,opponent:challengeOpponent,proposedAt:challengeTime,venue:challengeVenue,message:challengeMessage})||challengeTarget!==challengeOpponent?.id||challengePendingWith(data?.challenges??[],team.id,challengeTarget))return;void execute(()=>teamGrowthApi.challenge(token,team.id,{toTeamId:challengeTarget,proposedAt:challengeTime,venueName:challengeVenue.trim()||null,message:challengeMessage.trim()||null}),()=>{setChallengeTarget("");setChallengeOpponent(null);setChallengeTime("");setChallengeVenue("");setChallengeMessage("");setChallengeSearch("");setShowChallengeForm(false);setOpponentPage(1);setOpponentQuery("");setTeams([]);setOpponentMore(false);});}}/>}>
            <Card style={styles.compactCard}><AppText weight="semibold" style={{fontSize:14}}>{t("tm95c.opponent")}</AppText>
              {challengeOpponent?<View style={[styles.mediaHeading,{flexDirection:isRTL?"row-reverse":"row"}]}>{resolveMediaImageUrl(challengeOpponent.logoUrl)?<Image source={{uri:resolveMediaImageUrl(challengeOpponent.logoUrl)!}} style={styles.postLogo}/>:<Ionicons name="shield-outline" size={19} color={colors.primary}/>}<View style={{flex:1,minWidth:0}}><AppText weight="medium" style={styles.friendlyLabel}>{challengeOpponent.name}</AppText><AppText variant="caption" muted>{challengeOpponent.city}</AppText></View><CompactActionButton variant="ghost" label={t("tm95c.changeOpponent")} disabled={busy} onPress={()=>{setChallengeTarget("");setChallengeOpponent(null);}}/></View>:<>
               <TextField compact hideLabel label={tr("findOpponent")} placeholder={tr("findOpponent")} value={challengeSearch} onChangeText={value=>{setChallengeSearch(value);setOpponentPage(1);setTeams([]);setOpponentMore(false);}} maxLength={120} editable={!busy}/>
               {opponentError?<><AppText variant="caption" style={{color:colors.danger}}>{t("tm95c.opponentError")}</AppText><CompactActionButton variant="secondary" label={t("common.retry")} onPress={()=>setOpponentRetry(v=>v+1)}/></>:null}
               {(opponentLoading||opponentQuery!==challengeSearch.trim())&&opponentPage===1?<DataLoadingState variant="list" minHeight={130}/>:null}
               {!opponentLoading&&!opponentError&&opponentQuery===challengeSearch.trim()&&!discovery.length?<AppText variant="caption" muted>{t("tm95c.noOpponents")}</AppText>:null}
               {discovery.map(p=>{const pending=challengePendingWith(data?.challenges??[],team.id,p.id,clock),logo=resolveMediaImageUrl(p.logoUrl);return <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={p.name} disabled={busy||pending} onPress={()=>{setChallengeTarget(p.id);setChallengeOpponent(p);}} style={[styles.opponentRow,{flexDirection:isRTL?"row-reverse":"row",opacity:pending?0.55:1}]}>{logo?<Image source={{uri:logo}} style={styles.postLogo}/>:<Ionicons name="shield-outline" size={19} color={colors.primary}/>}<View style={{flex:1,minWidth:0}}><AppText weight="medium" style={styles.friendlyLabel}>{p.name}</AppText><AppText variant="caption" muted>{p.city}{pending?" · "+t("tm95c.pendingOpponent"):""}</AppText></View><Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={15} color={colors.textMuted}/></Pressable>;})}
               {opponentMore?<CompactActionButton variant="secondary" label={t("tm4.showMore")} disabled={opponentLoading||opponentPage>=500} loading={opponentLoading} onPress={()=>setOpponentPage(v=>Math.min(500,v+1))}/>:null}
              </>}
              {opponentPending?<AppText variant="caption" style={{color:colors.warning}}>{t("tm95c.pendingOpponent")}</AppText>:null}
            </Card>
            <Card style={styles.compactCard}><AppText weight="semibold" style={{fontSize:14}}>{t("tm95c.friendlySchedule")}</AppText>
              <DateTimePickerField compact disabled={busy} label={tr("proposedTime")} value={challengeTime} minimumDate={new Date(clock+30*60_000)} onChange={setChallengeTime}/>
              <TextField compact label={tr("venueName")} value={challengeVenue} onChangeText={setChallengeVenue} maxLength={160} editable={!busy}/>
              <TextField compact label={tr("challengeMessage")} value={challengeMessage} multiline onChangeText={setChallengeMessage} maxLength={500} editable={!busy}/>
            </Card>
            <AppText variant="caption" muted>{tr("friendlyHelp")}</AppText>
          </CompactActionEditor>:null}
          <View accessibilityRole="tablist" style={{flexDirection:isRTL?"row-reverse":"row",gap:3,flexWrap:fontScale>1.25?"wrap":"nowrap"}}>{(["PENDING","ACCEPTED","HISTORY","ALL"] as const).map(v=><Pressable key={v} accessibilityRole="tab" accessibilityState={{selected:challengeFilter===v}} onPress={()=>setChallengeFilter(v)} style={[styles.friendlyTab,challengeFilter===v&&{backgroundColor:colors.primarySoft},fontScale>1.25&&{flexBasis:"45%"}]}><AppText variant="caption" weight="medium" style={{textAlign:"center",color:challengeFilter===v?colors.primary:colors.textMuted}}>{t(v==="PENDING"?"tm5.friendlyPending":v==="ACCEPTED"?"tm5.friendlyAccepted":v==="HISTORY"?"tm5.friendlyHistory":"tm5.matchStatus.ALL")}</AppText></Pressable>)}</View>
          <OptionSelect compact hideLabel label={t("tm95c.direction")} value={direction} onChange={setDirection} options={["ALL","INCOMING","OUTGOING"].map(v=>({value:v as typeof direction,label:t(`tm95c.direction.${v}` as never)}))}/>
          {!filteredChallenges.length?<AppText muted>{tr("noChallenges")}</AppText>:null}
          {filteredChallenges.map(c=><View key={c.id} style={styles.friendlyItem}>
            <View style={[styles.mediaHeading,{flexDirection:isRTL?"row-reverse":"row"}]}><Ionicons name="shield-outline" size={20} color={colors.primary}/><View style={{flex:1,minWidth:0}}><AppText weight="semibold" style={styles.friendlyLabel}>{c.opponentName}</AppText><AppText variant="caption" muted>{date(c.proposedAt)} · {t(`tm95c.direction.${challengeDirection(c,team.id)??"ALL"}` as never)}</AppText></View><AppText variant="caption" style={{flexShrink:1,color:c.status==="ACCEPTED"?colors.success:c.status==="PENDING"?colors.warning:colors.textMuted}}>{tr("status."+c.status)}</AppText></View>
            {c.venueName?<AppText variant="caption">{c.venueName}</AppText>:null}
            {c.message?<AppText style={{fontSize:13,lineHeight:18}}>{c.message}</AppText>:null}
            {c.status==="ACCEPTED"?<AppText variant="caption" muted>{t("tm5.friendlyAcceptedHint")}</AppText>:null}
            {c.status==="EXPIRED"?
              <AppText variant="caption" style={{color:colors.warning}}>{t("tm5.friendlyExpired")}</AppText>:null}
            {c.toTeamId===team.id&&c.status==="PENDING"&&Date.parse(c.proposedAt)>Date.now()?
              <View style={[styles.actions,{flexDirection:isRTL?"row-reverse":"row"}]}>
              <Button label={tr("accept")} disabled={!canWrite||busy} loading={busy}
                onPress={()=>confirmChallengeDecision(c,"ACCEPTED")}/>
              <Button label={tr("decline")} variant="secondary" disabled={!canWrite||busy}
                onPress={()=>confirmChallengeDecision(c,"DECLINED")}/>
            </View>:null}
            {Date.parse(c.proposedAt)>clock&&(c.status==="ACCEPTED"||c.fromTeamId===team.id&&c.status==="PENDING")?<>
              <Button label={tr("cancelChallenge")} variant="secondary" disabled={!canWrite||busy}
                onPress={()=>setCancelChallengeId(c.id)}/>
              {cancelChallengeId===c.id?<View testID="tm5-friendly-cancel-confirm" style={styles.challengeConfirm}>
                <AppText variant="caption" style={{color:colors.danger}}>{t("tm5.confirmFriendlyCancel")}</AppText>
                <View style={[styles.actions,{flexDirection:isRTL?"row-reverse":"row"}]}>
                  <Button label={tr("cancelChallenge")} variant="danger" disabled={!canWrite||busy}
                    loading={busy} onPress={()=>void execute(()=>teamGrowthApi.cancelChallenge(token,team.id,c.id),
                      ()=>setCancelChallengeId(null))}/>
                  <Button label={t("common.cancel")} variant="secondary" onPress={()=>setCancelChallengeId(null)}/>
                </View>
              </View>:null}
            </>:null}
          </View>)}
        </Card>
      </>:null}
    </>:null}
  </View>;
}
const styles=StyleSheet.create({
  compactCard:{padding:10,gap:6,borderRadius:8},
  smallLabel:{fontSize:13,lineHeight:18},
  tabLabel:{fontSize:11,lineHeight:15,textAlign:"center"},
  postCard:{borderBottomWidth:StyleSheet.hairlineWidth,borderColor:colors.border,paddingVertical:8,gap:5,backgroundColor:colors.surface},
  postLogo:{width:30,height:30,borderRadius:15},
  metricGrid:{flexWrap:"wrap",gap:6},
  summaryMetric:{flexBasis:"30%",flexGrow:1,minWidth:0,backgroundColor:colors.surfaceMuted,borderRadius:6,padding:8,gap:3},
  analyticsTab:{flex:1,minWidth:0,minHeight:44,alignItems:"center",justifyContent:"center",borderBottomWidth:2,borderBottomColor:"transparent"},
  analyticsDivider:{height:StyleSheet.hairlineWidth,backgroundColor:colors.border,marginVertical:4},
  ring:{width:100,height:100,position:"relative",alignItems:"center",justifyContent:"center"},
  ringSegment:{position:"absolute",top:0,left:0,width:100,height:100,alignItems:"center"},
  ringCenter:{width:70,height:70,alignItems:"center",justifyContent:"center"},
  friendlyCard:{padding:10,gap:6,borderRadius:8},
  friendlyTab:{flex:1,minWidth:0,minHeight:44,padding:3,alignItems:"center",justifyContent:"center",borderRadius:6,backgroundColor:colors.surfaceMuted},
  opponentRow:{minHeight:48,alignItems:"center",gap:8,paddingVertical:4,borderTopWidth:StyleSheet.hairlineWidth,borderColor:colors.border},
  friendlyItem:{borderWidth:1,borderColor:colors.border,borderRadius:8,padding:8,gap:5},
  friendlyLabel:{fontSize:13,lineHeight:18},
  friendlyAction:{minHeight:44,paddingHorizontal:6,paddingVertical:4,borderRadius:6},
  friendlyScreen:{flex:1,backgroundColor:colors.background},
  composerScreen:{flex:1,backgroundColor:colors.background,paddingTop:spacing.lg},
  menuButton:{minWidth:44,minHeight:44,alignItems:"center",justifyContent:"center"},
  monthColumn:{flex:1,minWidth:0,alignItems:"center",gap:2},
  monthBars:{height:100,flexDirection:"row",alignItems:"flex-end",gap:4},
  goalBar:{width:9,borderTopLeftRadius:3,borderTopRightRadius:3},
  analyticsWorkspace:{gap:spacing.sm},
  analyticsFilters:{gap:6,padding:10,borderRadius:8},
  analyticsFilterRow:{gap:6,alignItems:"flex-start"},
  analyticsFilterHalf:{flex:1,minWidth:0},
  distribution:{height:16,flexDirection:"row",overflow:"hidden",
    borderRadius:radius.pill,backgroundColor:colors.surfaceMuted},
  distributionWin:{backgroundColor:colors.primary},
  distributionDraw:{backgroundColor:colors.textMuted},
  distributionLoss:{backgroundColor:colors.danger},
  rankBadge:{height:24,minWidth:24,paddingHorizontal:spacing.xs,
    borderRadius:radius.pill,backgroundColor:colors.primarySoft,alignItems:"center",justifyContent:"center"},
  trendChips:{gap:spacing.xs,flexWrap:"wrap"},
  trendChip:{minWidth:24,minHeight:24,alignItems:"center",justifyContent:"center",
    borderRadius:radius.md,borderWidth:1,borderColor:colors.border},
  mediaHeader:{gap:spacing.sm,borderWidth:1,borderColor:colors.border},
  mediaHeading:{alignItems:"center",gap:spacing.sm},
  mediaList:{gap:6,padding:8,borderRadius:8},
  engagement:{alignItems:"center",gap:spacing.xs,flexWrap:"wrap"},
  announcementForm:{gap:spacing.sm},
  confirmBox:{gap:spacing.sm,padding:spacing.md,borderRadius:radius.md,
    borderWidth:1,borderColor:colors.danger},
  challengeConfirm:{gap:spacing.sm,borderRadius:radius.md,borderWidth:1,
    borderColor:colors.danger,padding:spacing.md},
  item:{borderTopWidth:1,borderColor:colors.border,paddingTop:6,marginTop:2,gap:4},
  actions:{flexDirection:"row",flexWrap:"wrap",gap:spacing.sm,alignItems:"center"},
  mediaImage:{width:"100%",aspectRatio:1.7,borderRadius:radius.md,backgroundColor:colors.primarySoft},
  photoGrid:{flexDirection:"row",flexWrap:"wrap",gap:4,marginTop:4},
  photoTile:{width:"32%",aspectRatio:1,borderRadius:radius.md,overflow:"hidden"},
  photoImage:{height:"100%",width:"100%"},
  chip:{flex:1,minWidth:0,backgroundColor:colors.surface,padding:3,borderRadius:6,minHeight:44,justifyContent:"center",alignItems:"center"},
  active:{backgroundColor:colors.primary},
  stats:{flexDirection:"row",gap:4},
  stat:{minWidth:0,flexBasis:"44%",flexGrow:1,flexShrink:1,backgroundColor:colors.surface,borderRadius:8,borderWidth:1,borderColor:colors.border,padding:5,alignItems:"center",gap:2},
});

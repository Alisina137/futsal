import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import type {CompetitionDto,CompetitionMediaPostDto} from "@leaguekick/contracts";
import {useCallback,useRef,useState} from "react";
import {useFocusEffect} from "expo-router";
import {AppState,Image,Modal,Pressable,ScrollView,Share,StyleSheet,View} from "react-native";
import {ApiRequestError,competitionApi,resolveMediaImageUrl} from "../../lib/api";
import {formatPostTimeAgo} from "../../lib/date-time";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {Card} from "../ui/Card";
import {DataLoadingState} from "../ui/DataLoadingState";

type MediaView="UPDATES"|"PHOTOS";
type Sort="newest"|"oldest";
const PAGE_SIZE=12;

export function CompetitionMediaPanel({competition,view}:{
  competition:CompetitionDto;view:string;
}){
  const {t,isRTL,language}=useLocale();
  const kind:MediaView=view==="PHOTOS"?"PHOTOS":"UPDATES";
  const [sort,setSort]=useState<Sort>("newest");
  const [items,setItems]=useState<CompetitionMediaPostDto[]>([]);
  const [page,setPage]=useState(0);
  const [hasMore,setHasMore]=useState(false);
  const [loading,setLoading]=useState(true);
  const [loadingMore,setLoadingMore]=useState(false);
  const [error,setError]=useState(false);
  const [retry,setRetry]=useState(0);
  const [photoId,setPhotoId]=useState<string|null>(null);
  const [shareError,setShareError]=useState(false);
  const generation=useRef(0),pageBusy=useRef(false),shareBusy=useRef(false);
  const scope=competition.id+":"+kind+":"+sort;
  const scopeRef=useRef(scope);scopeRef.current=scope;
  const [loadedScope,setLoadedScope]=useState<string|null>(null);

  // Switching competition, media tab, sorting or refreshing invalidates in-flight pages.
  useFocusEffect(useCallback(()=>{
    const token=++generation.current;pageBusy.current=false;shareBusy.current=false;setLoadedScope(null);
    setItems([]);setPage(0);setHasMore(false);setError(false);
    setPhotoId(null);setLoading(true);setLoadingMore(false);setShareError(false);
    void competitionApi.mediaPage(competition.id,{
      page:1,limit:PAGE_SIZE,kind:kind==="PHOTOS"?"photos":"all",sort,
    }).then(result=>{
      if(token!==generation.current||scopeRef.current!==scope)return;
      setItems(result.posts.filter(post=>post.competitionId===competition.id&&
        post.status==="PUBLISHED"));
      setPage(result.page);setHasMore(result.hasMore);setLoadedScope(scope);
    }).catch(()=>{if(token===generation.current)setError(true);})
      .finally(()=>{if(token===generation.current)setLoading(false);});
    const resume=AppState.addEventListener("change",state=>{if(state==="active")setRetry(n=>n+1);});
    return()=>{generation.current++;resume.remove();};
  },[competition.id,kind,sort,retry,scope]));

  async function loadMore(){
    if(loading||loadingMore||pageBusy.current||!hasMore||loadedScope!==scope)return;
    pageBusy.current=true;
    const token=generation.current,nextPage=page+1;
    setLoadingMore(true);
    try{
      const result=await competitionApi.mediaPage(competition.id,{
        page:nextPage,limit:PAGE_SIZE,kind:kind==="PHOTOS"?"photos":"all",sort,
      });
      if(token!==generation.current)return;
      setItems(current=>{
        const seen=new Set(current.map(item=>item.id));
        return [...current,...result.posts.filter(post=>{
          if(post.competitionId!==competition.id||post.status!=="PUBLISHED"||seen.has(post.id))
            return false;
          seen.add(post.id);return true;
        })];
      });
      setPage(result.page);setHasMore(result.hasMore);setError(false);
    }catch(e){if(token===generation.current&&scopeRef.current===scope){
      if(e instanceof ApiRequestError&&["COMPETITION_NOT_FOUND","FORBIDDEN"].includes(e.code)){setItems([]);setPhotoId(null);setPage(0);setHasMore(false);}
      setError(true);
    }}finally{if(token===generation.current&&scopeRef.current===scope){pageBusy.current=false;setLoadingMore(false);}}
  }
  const visibleItems=loadedScope===scope?items:[];
  const photos=visibleItems.filter(post=>Boolean(resolveMediaImageUrl(post.imageUrl)));
  const photoIndex=photos.findIndex(post=>post.id===photoId);
  const selectedPhoto=photoIndex>=0?photos[photoIndex]:null;
  async function sharePost(post:CompetitionMediaPostDto){
    if(shareBusy.current||loadedScope!==scope)return;
    shareBusy.current=true;const token=generation.current;setShareError(false);
    try{
      const {posts}=await competitionApi.media(competition.id);
      if(token!==generation.current||scopeRef.current!==scope)return;
      const fresh=posts.find(p=>p.id===post.id&&p.status==="PUBLISHED");
      if(!fresh){setItems(old=>old.filter(p=>p.id!==post.id));setPhotoId(null);setShareError(true);return;}
      await Share.share({message:fresh.body.trim()||competition.name});
    }catch{if(token===generation.current)setShareError(true);}
    finally{if(token===generation.current)shareBusy.current=false;}
  }
  const crest=resolveMediaImageUrl(competition.logoUrl);
  const empty=kind==="PHOTOS"?t("competition.phase4.noPhotos"):t("competition.publicMediaEmpty");
  return <View testID="competition-phase7-media" style={styles.stack}>
    <View style={[styles.header,{flexDirection:isRTL?"row-reverse":"row"}]}>
      <View style={{flex:1,gap:2}}>
        <AppText weight="bold" variant="bodyLarge">
          {t(kind==="PHOTOS"?"competition.phase4.photos":"competition.profile.allPosts")}
        </AppText>
        <AppText variant="caption" muted>{t("competition.detail.phase7.publicOnly")}</AppText>
      </View>
      <Pressable accessibilityRole="button" testID="competition-media-refresh"
        accessibilityLabel={t("competition.detail.refresh")}
        onPress={()=>setRetry(n=>n+1)} style={styles.refresh}>
        <Ionicons name="refresh-outline" size={21} color={colors.primary}/>
      </Pressable>
    </View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false}
      contentContainerStyle={[styles.sortRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
      {(["newest","oldest"] as const).map(value=><Pressable key={value}
        testID={`competition-media-sort-${value}`} accessibilityRole="tab"
        accessibilityState={{selected:sort===value}} onPress={()=>setSort(value)}
        style={[styles.sortButton,sort===value&&styles.sortSelected]}>
        <Ionicons name={value==="newest"?"arrow-down-outline":"arrow-up-outline"}
          size={16} color={sort===value?"#FFFFFF":colors.primary}/>
        <AppText variant="caption" weight="semibold"
          style={{color:sort===value?"#FFFFFF":colors.primary}}>
          {t(value==="newest"?"competition.detail.phase7.newest":"competition.detail.phase7.oldest")}
        </AppText>
      </Pressable>)}
    </ScrollView>
    {shareError?<Card><AppText style={{color:colors.danger}}>
      {t("competition.detail.phase7.shareFailed")}
    </AppText></Card>:null}
    {loading?<DataLoadingState variant="list" minHeight={220}/>:null}
    {!loading&&visibleItems.length===0&&!error?<Card style={styles.empty}>
      <Ionicons name={kind==="PHOTOS"?"images-outline":"newspaper-outline"}
        color={colors.primary} size={26}/>
      <AppText muted style={{textAlign:"center"}}>{empty}</AppText>
    </Card>:null}
    {!loading&&kind==="UPDATES"?visibleItems.map(post=><Card key={post.id}
      testID={`competition-media-post-${post.id}`} style={styles.post}>
      <View style={[styles.header,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <View style={styles.crest}>{crest?<Image source={{uri:crest}} resizeMode="contain" style={{width:30,height:30}}/>:<Ionicons name="trophy-outline" color={colors.primary} size={21}/>}</View>
        <View style={{flex:1,gap:2}}>
          <AppText weight="semibold" numberOfLines={2}>{competition.name}</AppText>
          <AppText variant="caption" muted>{formatPostTimeAgo(post.publishedAt,language)}</AppText>
        </View>

      </View>
      {post.body.trim()?<AppText>{post.body}</AppText>:null}
      {resolveMediaImageUrl(post.imageUrl)?<Pressable accessibilityRole="button"
        accessibilityLabel={t("competition.phase4.openPhoto")}
        onPress={()=>setPhotoId(post.id)}>
        <Image source={{uri:resolveMediaImageUrl(post.imageUrl)!}}
          resizeMode="cover" style={styles.feedImage}/>
      </Pressable>:null}
      <View style={[styles.actions,{flexDirection:isRTL?"row-reverse":"row"}]}><Pressable accessibilityRole="button" accessibilityLabel={t("competition.detail.phase7.sharePost")} onPress={()=>void sharePost(post)} style={styles.postAction}><Ionicons name="share-social-outline" size={18} color={colors.primary}/><AppText variant="caption">{t("competition.detail.share")}</AppText></Pressable>{resolveMediaImageUrl(post.imageUrl)?<Pressable accessibilityRole="button" onPress={()=>setPhotoId(post.id)} style={styles.postAction}><Ionicons name="expand-outline" size={18} color={colors.primary}/><AppText variant="caption">{t("competition.phase4.openPhoto")}</AppText></Pressable>:null}</View>
    </Card>):null}
    {!loading&&kind==="PHOTOS"?<View testID="competition-phase7-gallery"
      style={[styles.gallery,{flexDirection:isRTL?"row-reverse":"row"}]}>
      {photos.map(post=><Pressable key={post.id}
        testID={`competition-phase7-photo-${post.id}`} accessibilityRole="button"
        accessibilityLabel={t("competition.phase4.openPhoto")} style={styles.photoTile}
        onPress={()=>setPhotoId(post.id)}>
        <Image source={{uri:resolveMediaImageUrl(post.imageUrl)!}}
          resizeMode="cover" style={styles.photo}/>
      </Pressable>)}
    </View>:null}
    {error&&!loading?<Card style={styles.stack}>
      <AppText style={{color:colors.danger}}>
        {t("competition.detail.phase7.pageError")}
      </AppText>
      <Pressable accessibilityRole="button" style={styles.action}
        testID="competition-media-retry"
        onPress={()=>{if(page===0)setRetry(n=>n+1);else void loadMore();}}>
        <AppText weight="semibold" style={{color:colors.primary}}>{t("common.retry")}</AppText>
      </Pressable>
    </Card>:null}
    {!loading&&hasMore&&!error?<Pressable accessibilityRole="button"
      testID="competition-media-load-more" disabled={loadingMore}
      onPress={()=>void loadMore()} style={styles.action}>
      <AppText weight="semibold" style={{color:colors.primary}}>
        {t(loadingMore?"competition.detail.phase7.loading":"competition.detail.phase7.loadMore")}
      </AppText>
    </Pressable>:null}
    <Modal visible={Boolean(selectedPhoto)} transparent animationType="fade"
      onRequestClose={()=>setPhotoId(null)}>
      <View style={styles.viewer}>
        <Pressable accessibilityRole="button" testID="competition-phase7-photo-close"
          accessibilityLabel={t("common.cancel")} onPress={()=>setPhotoId(null)}
          style={styles.close}>
          <Ionicons name="close" size={25} color="#FFFFFF"/>
        </Pressable>
        {selectedPhoto?<Image source={{uri:resolveMediaImageUrl(selectedPhoto.imageUrl)!}}
          resizeMode="contain" style={styles.viewerImage}/>:null}
        <View style={styles.viewerFooter}>
          <AppText variant="caption" style={{color:"#FFFFFF",textAlign:"center"}}>
            {photoIndex+1} / {photos.length} · {selectedPhoto?
              formatPostTimeAgo(selectedPhoto.publishedAt,language):""}
          </AppText>
          {selectedPhoto?.body.trim()?<AppText numberOfLines={3}
            style={{color:"#FFFFFF",textAlign:"center"}}>{selectedPhoto.body}</AppText>:null}
          <View style={[styles.viewerControls,{flexDirection:isRTL?"row-reverse":"row"}]}>
            {([-1,1] as const).map(direction=><Pressable key={direction}
              accessibilityRole="button" style={styles.viewerControl}
              accessibilityLabel={t(direction<0?"competition.detail.phase7.previous":"competition.detail.phase7.next")}
              disabled={photoIndex+direction<0||photoIndex+direction>=photos.length}
              onPress={()=>setPhotoId(photos[photoIndex+direction]?.id??null)}>
              <Ionicons name={direction<0?"chevron-back":"chevron-forward"}
                size={22} color={photoIndex+direction<0||photoIndex+direction>=photos.length?"#77818E":"#FFFFFF"}/>
            </Pressable>)}
          </View>
        </View>
      </View>
    </Modal>
  </View>;
}
const styles=StyleSheet.create({
  stack:{gap:12},header:{alignItems:"center",gap:spacing.sm},
  refresh:{width:44,height:44,borderRadius:22,backgroundColor:colors.primarySoft,
    alignItems:"center",justifyContent:"center"},
  sortRow:{gap:spacing.sm,alignItems:"center"},
  sortButton:{minHeight:44,borderRadius:radius.pill,paddingHorizontal:spacing.md,
    backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,
    flexDirection:"row",gap:6,alignItems:"center"},
  sortSelected:{backgroundColor:colors.primary,borderColor:colors.primary},
  post:{gap:8,padding:12,borderRadius:12,shadowOpacity:0,elevation:0},
  crest:{width:36,height:36,borderRadius:10,backgroundColor:colors.primarySoft,alignItems:"center",justifyContent:"center"},
  actions:{borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border,justifyContent:"space-around"},
  postAction:{minHeight:44,flex:1,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:6},
  feedImage:{width:"100%",height:200,borderRadius:radius.md,backgroundColor:colors.primarySoft},
  empty:{minHeight:130,alignItems:"center",justifyContent:"center",gap:spacing.sm},
  gallery:{flexWrap:"wrap",gap:4},
  photoTile:{width:"31.8%",aspectRatio:1,borderRadius:radius.md,overflow:"hidden",
    backgroundColor:colors.primarySoft},
  photo:{width:"100%",height:"100%"},
  action:{minHeight:46,borderRadius:radius.md,backgroundColor:colors.primarySoft,
    alignItems:"center",justifyContent:"center",paddingHorizontal:spacing.md},
  viewer:{flex:1,backgroundColor:"#071426",justifyContent:"center",padding:spacing.md},
  close:{position:"absolute",top:48,right:spacing.md,width:48,height:48,zIndex:2,
    borderRadius:24,backgroundColor:"#1E344D",alignItems:"center",justifyContent:"center"},
  viewerImage:{width:"100%",height:"67%"},
  viewerFooter:{gap:spacing.sm,paddingVertical:spacing.sm},
  viewerControls:{justifyContent:"space-between",paddingHorizontal:spacing.lg},
  viewerControl:{width:54,height:48,alignItems:"center",justifyContent:"center"},
});

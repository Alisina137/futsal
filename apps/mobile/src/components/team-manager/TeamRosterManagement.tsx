import {dashboardLiveRead} from "../../lib/api-cache";
import {useConfirmationToast} from "../../providers/ConfirmationToastProvider";
import Ionicons from "@expo/vector-icons/Ionicons";
import {colors} from "@leaguekick/design-tokens";
import type {TeamDto} from "@leaguekick/contracts";
import {router,useFocusEffect} from "expo-router";
import {useCallback,useRef,useState} from "react";
import {Alert,Image,Modal,Pressable,StyleSheet,View} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {ApiRequestError,resolveMediaImageUrl,teamApi,teamManagerApi} from "../../lib/api";
import {rosterMatches,rosterScopeAllowed,rosterShirtNumber,rosterTargetAllowed} from "../../lib/team-manager-roster";
import {smartBack} from "../../lib/smart-back";
import {useBackInterceptor} from "../../hooks/useSmartBackGuard";
import {useAuth} from "../../providers/AuthProvider";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {Card} from "../ui/Card";
import {Screen} from "../ui/Screen";
import {TextField} from "../ui/TextField";
import {OptionSelect} from "../ui/OptionSelect";
import {CompactActionButton,CompactActionEditor,CompactActionHeader} from "../ui/CompactActionEditor";
import {DataLoadingState} from "../ui/DataLoadingState";
import {InvitePlayerFields,type InviteRole} from "./InvitePlayerFields";
import {inviteShirtNumber} from "../../lib/team-manager-overview-editors";

type Member=TeamDto["members"][number];
type Editor={kind:"MENU"|"SHIRT"|"REMOVE"|"TRANSFER";id:string}|{kind:"CAPTAIN"|"INVITE"};
const positions=["ALL","UNSPECIFIED","GOALKEEPER","FIXO","ALA","PIVO","UNIVERSAL"] as const;
function MemberIdentity({member,number=true}:{member:Member;number?:boolean}){
 const {t,isRTL}=useLocale(),image=resolveMediaImageUrl(member.imageUrl);
 return <View style={[styles.identity,{flexDirection:isRTL?"row-reverse":"row"}]}>
  {image?<Image source={{uri:image}} style={styles.avatar}/>:<View style={styles.avatar}><Ionicons name="person-outline" size={15} color={colors.primary}/></View>}
  <View style={{flex:1,minWidth:0,gap:1}}><AppText weight="medium" style={styles.name}>{member.publicDisplayName}</AppText><AppText variant="caption" muted style={styles.meta}>{t(`teams.position.${member.position}` as never)} · {t(`teams.role.${member.role}` as never)}</AppText></View>
  {number?<AppText forceLtr weight="medium" style={styles.number}>{member.shirtNumber===null?"—":"#"+member.shirtNumber}</AppText>:null}
 </View>;
}
export function TeamRosterManagement({teamId}:{teamId:string}){
 const {session}=useAuth(),{t,isRTL}=useLocale();
 const token=session?.accessToken,actorId=session?.user.id??"";
 const roles=session?.user.roles??[];
 const [team,setTeam]=useState<TeamDto|null>(null),[writable,setWritable]=useState(false);
 const [loading,setLoading]=useState(true),[retry,setRetry]=useState(0),[error,setError]=useState<string|null>(null);
 const [query,setQuery]=useState(""),[position,setPosition]=useState<string>("ALL");
 const [editor,setEditor]=useState<Editor|null>(null),[draft,setDraft]=useState(""),[captainDraft,setCaptainDraft]=useState<string|null>(null),[captainSearch,setCaptainSearch]=useState("");
 const [inviteIdentifier,setInviteIdentifier]=useState(""),[inviteRole,setInviteRole]=useState<InviteRole>("PLAYER"),[inviteNumber,setInviteNumber]=useState("");
 const [busy,setBusy]=useState(false),[actionError,setActionError]=useState<string|null>(null),[notice,setNotice]=[null,useConfirmationToast()] as const;
 const generation=useRef(0),active=useRef(false),lock=useRef(false);
 const permitted=!!token&&roles.includes("TEAM_MANAGER")&&!!teamId;
 const roleKey=roles.slice().sort().join(",");
 useFocusEffect(useCallback(()=>{
  const current=++generation.current;active.current=true;setBusy(lock.current);setTeam(null);setWritable(false);setLoading(true);setError(null);
  if(!token||!permitted){setLoading(false);setError(t("tm94.managerOnly"));return()=>{active.current=false;generation.current++;};}
  void Promise.all([dashboardLiveRead(token,"manager-roster:"+teamId,()=>teamApi.roster(token,teamId)),dashboardLiveRead(token,"manager-overview:"+teamId,()=>teamManagerApi.overview(token,teamId))]).then(([result,overview])=>{
   if(generation.current!==current)return;
   if(!rosterScopeAllowed(result.team,teamId,actorId,roleKey.split(","))){setError(t("tm94.managerOnly"));return;}
   setTeam(result.team);setWritable(overview.canWrite===true);
  }).catch(cause=>{if(generation.current===current)setError(cause instanceof ApiRequestError?cause.message:t("teams.loadError"));}).finally(()=>{if(generation.current===current)setLoading(false);});
  return()=>{active.current=false;generation.current++;};
 },[token,teamId,actorId,roleKey,permitted,retry,t]));
 const canWrite=!!team&&permitted&&writable&&!loading&&rosterScopeAllowed(team,teamId,actorId,roles);
 const member=team&&editor&&"id" in editor?team.members.find(p=>p.userId===editor.id):undefined;
 const captain=team?.members.find(p=>p.userId===team?.captainUserId);
 const dismiss=()=>{setEditor(null);setActionError(null);setDraft("");setCaptainSearch("");setInviteIdentifier("");setInviteNumber("");setInviteRole("PLAYER");};
 const close=()=>{
  if(lock.current)return;
  const dirty=editor?.kind==="SHIRT"&&draft.trim()!==(member?.shirtNumber==null?"":String(member.shirtNumber))||editor?.kind==="CAPTAIN"&&captainDraft!==(team?.captainUserId??null)||editor?.kind==="INVITE"&&(!!inviteIdentifier.trim()||!!inviteNumber.trim()||inviteRole!=="PLAYER");
  if(dirty)Alert.alert(t("phase88.discardTitle"),t("phase88.discardBody"),[{text:t("phase88.keepEditing"),style:"cancel"},{text:t("phase88.discard"),style:"destructive",onPress:dismiss}]);else dismiss();
 };
 useBackInterceptor(70,()=>{if(!editor)return lock.current;close();return true;});
 const open=(next:Editor)=>{
  if(lock.current||!team)return;
  setActionError(null);setNotice(null);
  if(next.kind==="SHIRT"){const target=team.members.find(p=>p.userId===next.id);setDraft(target?.shirtNumber==null?"":String(target.shirtNumber));}
  if(next.kind==="CAPTAIN"){setCaptainDraft(team.captainUserId??null);setCaptainSearch("");}
  if(next.kind==="INVITE"){setInviteIdentifier("");setInviteRole("PLAYER");setInviteNumber("");}
  setEditor(next);
 };
 async function mutate(){
  if(!team||!token||!canWrite||!editor||lock.current||!active.current||editor.kind==="MENU")return;
  const current=generation.current,action=editor,shirt=rosterShirtNumber(draft),inviteShirt=inviteShirtNumber(inviteNumber);
  if("id" in action&&!rosterTargetAllowed(team.managerUserId,action.id,team.members,action.kind as "SHIRT"|"TRANSFER"|"REMOVE"))return;
  if(action.kind==="SHIRT"&&shirt===undefined||action.kind==="INVITE"&&(inviteShirt===undefined||inviteIdentifier.trim().length<3)||action.kind==="CAPTAIN"&&captainDraft!==null&&!rosterTargetAllowed(team.managerUserId,captainDraft,team.members,"CAPTAIN"))return;
  lock.current=true;setBusy(true);setActionError(null);setNotice(null);
  try{
   let updated:TeamDto|undefined;
   if(action.kind==="SHIRT"&&shirt!==undefined)updated=(await teamApi.updateMember(token,teamId,action.id,{shirtNumber:shirt})).team;
   else if(action.kind==="CAPTAIN")updated=(await teamApi.setCaptain(token,teamId,captainDraft)).team;
   else if(action.kind==="REMOVE")updated=(await teamApi.removeMember(token,teamId,action.id)).team;
   else if(action.kind==="TRANSFER")updated=(await teamApi.transferManager(token,teamId,action.id)).team;
   else if(action.kind==="INVITE"&&inviteShirt!==undefined)await teamApi.invite(token,teamId,{identifier:inviteIdentifier.trim(),role:inviteRole,shirtNumber:inviteShirt});
   if(generation.current!==current||!active.current)return;
   if(action.kind==="TRANSFER"){setTeam(null);setWritable(false);dismiss();lock.current=false;router.replace({pathname:"/teams/[teamId]",params:{teamId}});return;}
   if(updated){if(!rosterScopeAllowed(updated,teamId,actorId,roles)){setTeam(null);setWritable(false);dismiss();setError(t("tm94.managerOnly"));return;}setTeam(updated);}
   dismiss();setNotice(t(action.kind==="INVITE"?"tm95.invitationSent":"tm95.saved"));
  }catch(cause){if(generation.current===current)setActionError(cause instanceof ApiRequestError?cause.message:t("teams.memberActionError"));}
  finally{lock.current=false;if(active.current)setBusy(false);}
 }
 const header=<CompactActionHeader title={t("tm95.manageRoster")} busy={busy} onClose={()=>smartBack()}/>;
 const row=isRTL?"row-reverse" as const:"row" as const;
 const filtered=team?.members.filter(p=>rosterMatches(p,query,position))??[];
 const invalidShirt=rosterShirtNumber(draft)===undefined;
 const editorTitle=editor?.kind==="SHIRT"?t("teams.shirtNumber"):editor?.kind==="CAPTAIN"?t("tm95.changeCaptain"):editor?.kind==="REMOVE"?t("teams.removeMember"):editor?.kind==="TRANSFER"?t("teams.transferManager"):t("tm1.invitePlayer");
 const disabled=!canWrite||busy||editor?.kind==="SHIRT"&&(invalidShirt||draft.trim()===(member?.shirtNumber==null?"":String(member.shirtNumber)))||editor?.kind==="CAPTAIN"&&captainDraft===(team?.captainUserId??null)||editor?.kind==="INVITE"&&(inviteIdentifier.trim().length<3||inviteShirtNumber(inviteNumber)===undefined);
 const menuAction=(icon:keyof typeof Ionicons.glyphMap,label:string,onPress:()=>void,danger=false)=><Pressable accessibilityRole="button" onPress={onPress} style={[styles.menuRow,{flexDirection:row}]}><Ionicons name={icon} size={17} color={danger?colors.danger:colors.textMuted}/><AppText style={{flex:1,fontSize:13,color:danger?colors.danger:colors.text}}>{label}</AppText><Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={14} color={colors.textMuted}/></Pressable>;
 return <Screen compact fixedContent={header} testID="tm95-manage-roster">
  {loading?<DataLoadingState variant="list" minHeight={240}/>:error||!team?<Card style={styles.card}><AppText accessibilityRole="alert">{error??t("teams.loadError")}</AppText><CompactActionButton variant="secondary" label={t("common.retry")} onPress={()=>setRetry(v=>v+1)}/></Card>:<>
   <View style={[styles.heading,{flexDirection:row}]}><AppText weight="semibold" style={{flex:1,fontSize:14}}>{team.name}</AppText>{!canWrite?<AppText variant="caption" style={{color:colors.warning}}>{t("tmOverview.readOnly")}</AppText>:null}</View>
   {notice?<AppText accessibilityLiveRegion="polite" style={{color:colors.success,fontSize:13}}>{notice}</AppText>:null}
   <Card style={styles.card} testID="tm95-captain-summary">
    <View style={[styles.heading,{flexDirection:row}]}><AppText weight="semibold" style={{flex:1,fontSize:14}}>{t("teams.captain")}</AppText><CompactActionButton variant="ghost" label={t("tm95.changeCaptain")} disabled={!canWrite||busy} onPress={()=>open({kind:"CAPTAIN"})}/></View>
    {captain?<MemberIdentity member={captain}/>:<AppText variant="caption" muted>{t("tm95.noCaptain")}</AppText>}
   </Card>
   <View style={[styles.heading,{flexDirection:row}]}><AppText weight="semibold" style={{flex:1,fontSize:14}}>{t("teams.roster")} ({team.rosterCount})</AppText><CompactActionButton variant="ghost" label={t("teams.invite")} disabled={!canWrite||busy} onPress={()=>open({kind:"INVITE"})}/></View>
   <TextField compact hideLabel label={t("tmPlayers.searchHint")} placeholder={t("tmPlayers.search")} value={query} onChangeText={setQuery} maxLength={100}/>
   <OptionSelect<string> compact hideLabel label={t("tmPlayers.positionFilter")} value={position} onChange={setPosition} options={positions.map(value=>({value,label:value==="ALL"?t("tmPlayers.allPositions"):t(`teams.position.${value}` as never)}))}/>
   <Card style={styles.list} testID="tm95-roster-members">
    {!filtered.length?<AppText muted style={{padding:10,fontSize:13}}>{t("tmPlayers.noMatches")}</AppText>:null}
    {filtered.map((p,i)=><View key={p.userId} style={[styles.memberRow,{flexDirection:row},i>0&&styles.divider]}>
      <Pressable accessibilityRole="button" accessibilityLabel={p.publicDisplayName} style={{flex:1,minWidth:0,minHeight:44,justifyContent:"center"}} onPress={()=>router.push({pathname:"/players/[playerId]",params:{playerId:p.userId,returnTo:"team-players"}})}><MemberIdentity member={p}/></Pressable>
      <Pressable testID={"tm95-player-menu-"+p.userId} accessibilityRole="button" accessibilityLabel={t("tm95.playerActions")+": "+p.publicDisplayName} onPress={()=>open({kind:"MENU",id:p.userId})} style={styles.touch}><Ionicons name="ellipsis-vertical" size={17} color={colors.textMuted}/></Pressable>
    </View>)}
   </Card>
  </>}
  {editor?.kind==="MENU"&&member?<Modal transparent visible animationType="fade" onRequestClose={close}><Pressable style={styles.overlay} onPress={close}><Pressable style={styles.sheet} onPress={e=>e.stopPropagation()}><SafeAreaView edges={["bottom"]} style={{gap:3}}>
    <View style={[styles.heading,{flexDirection:row,padding:8}]}><MemberIdentity member={member}/><Pressable accessibilityRole="button" accessibilityLabel={t("common.cancel")} onPress={close} style={styles.touch}><Ionicons name="close" size={18} color={colors.textMuted}/></Pressable></View>
    {menuAction("person-outline",t("publicPlayer.title"),()=>{const id=member.userId;dismiss();router.push({pathname:"/players/[playerId]",params:{playerId:id,returnTo:"team-players"}});})}
    {canWrite?menuAction("shirt-outline",t("tm95.editShirt"),()=>open({kind:"SHIRT",id:member.userId})):null}
    {canWrite&&member.userId!==team?.managerUserId?<>
      {menuAction("star-outline",member.userId===team?.captainUserId?t("teams.removeCaptain"):t("teams.setCaptain"),()=>{open({kind:"CAPTAIN"});setCaptainDraft(member.userId===team?.captainUserId?null:member.userId);})}
      {menuAction("swap-horizontal-outline",t("teams.transferManager"),()=>open({kind:"TRANSFER",id:member.userId}))}
      {menuAction("person-remove-outline",t("teams.removeMember"),()=>open({kind:"REMOVE",id:member.userId}),true)}
    </>:null}
  </SafeAreaView></Pressable></Pressable></Modal>:null}
  {editor&&editor.kind!=="MENU"?<CompactActionEditor title={editorTitle} busy={busy} error={actionError} onClose={close} footer={<CompactActionButton label={editor.kind==="REMOVE"?t("teams.confirmRemove"):editor.kind==="TRANSFER"?t("teams.confirmTransfer"):editor.kind==="INVITE"?t("teams.sendInvite"):t("common.save")} variant={editor.kind==="REMOVE"?"danger":"primary"} loading={busy} disabled={disabled} onPress={()=>void mutate()}/>}>
    {member?<Card style={styles.card}><MemberIdentity member={member}/></Card>:null}
    {editor.kind==="SHIRT"?<TextField compact forceLtr label={t("teams.shirtNumber")} value={draft} onChangeText={setDraft} keyboardType="number-pad" maxLength={2} editable={!busy} error={invalidShirt?t("teams.shirtNumberInvalid"):undefined}/>:null}
    {editor.kind==="CAPTAIN"?<>
     <TextField compact hideLabel label={t("tmPlayers.searchHint")} placeholder={t("tmPlayers.search")} value={captainSearch} onChangeText={setCaptainSearch}/>
     <Card style={styles.list}>
      <Pressable accessibilityRole="radio" accessibilityState={{checked:captainDraft===null}} disabled={busy} onPress={()=>setCaptainDraft(null)} style={[styles.memberRow,{flexDirection:row}]}><Ionicons name={captainDraft===null?"radio-button-on":"radio-button-off"} size={19} color={colors.primary}/><AppText style={{fontSize:13,flex:1}}>{t("tm95.noCaptain")}</AppText></Pressable>
      {team?.members.filter(p=>p.userId!==team?.managerUserId&&rosterMatches(p,captainSearch)).map(p=><Pressable key={p.userId} accessibilityRole="radio" accessibilityState={{checked:captainDraft===p.userId}} disabled={busy} onPress={()=>setCaptainDraft(p.userId)} style={[styles.memberRow,styles.divider,{flexDirection:row}]}><Ionicons name={captainDraft===p.userId?"radio-button-on":"radio-button-off"} size={19} color={colors.primary}/><MemberIdentity member={p}/></Pressable>)}
     </Card>
    </>:null}
    {editor.kind==="REMOVE"||editor.kind==="TRANSFER"?<Card style={styles.card}><AppText style={{fontSize:13,color:editor.kind==="REMOVE"?colors.danger:colors.text}}>{t(editor.kind==="REMOVE"?"teams.removeMemberWarning":"teams.transferManagerWarning")}</AppText></Card>:null}
    {editor.kind==="INVITE"?<InvitePlayerFields teamName={team?.name??""} logo={resolveMediaImageUrl(team?.logoUrl)} identifier={inviteIdentifier} role={inviteRole} shirtNumber={inviteNumber} onIdentifier={setInviteIdentifier} onRole={setInviteRole} onShirtNumber={setInviteNumber} busy={busy}/>:null}
  </CompactActionEditor>:null}
 </Screen>;
}
const styles=StyleSheet.create({
 card:{padding:10,gap:6,borderRadius:8},list:{padding:0,gap:0,borderRadius:8,overflow:"hidden"},
 heading:{alignItems:"center",gap:6},identity:{flex:1,minWidth:0,alignItems:"center",gap:6},
 avatar:{width:32,height:32,borderRadius:16,backgroundColor:colors.primarySoft,alignItems:"center",justifyContent:"center"},
 name:{fontSize:13,lineHeight:18},meta:{fontSize:11,lineHeight:15},number:{fontSize:12,color:colors.primary,minWidth:24,textAlign:"center"},
 memberRow:{minHeight:48,paddingHorizontal:8,paddingVertical:3,alignItems:"center",gap:6},divider:{borderTopWidth:StyleSheet.hairlineWidth,borderColor:colors.border},
 touch:{width:44,height:44,alignItems:"center",justifyContent:"center"},
 overlay:{flex:1,backgroundColor:"rgba(0,0,0,.35)",justifyContent:"flex-end"},
 sheet:{backgroundColor:colors.surface,borderTopLeftRadius:12,borderTopRightRadius:12,padding:10},
 menuRow:{minHeight:44,alignItems:"center",gap:8,paddingHorizontal:8,borderTopWidth:StyleSheet.hairlineWidth,borderColor:colors.border},
});

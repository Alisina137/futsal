import {smartBack} from "../../../src/lib/smart-back";
import {useSmartBackGuard,useBackOverlay} from "../../../src/hooks/useSmartBackGuard";
import {useCallback,useRef,useState} from "react";
import {View} from "react-native";
import {router,useFocusEffect} from "expo-router";
import {colors,spacing} from "@leaguekick/design-tokens";
import {venueStaffPermissionSchema,venueStaffDirectorySchema,venueStaffIssueSchema,venueStaffDtoSchema,type VenueStaffDto,type VenueStaffDirectory,type VenueStaffPermission,type VenueStaffIssue} from "@leaguekick/contracts";
import {ownerApi,ApiRequestError} from "../../../src/lib/api";
import {useAuth} from "../../../src/providers/AuthProvider";
import {useLocale} from "../../../src/providers/LocaleProvider";
import {AppText} from "../../../src/components/ui/AppText";
import {Button} from "../../../src/components/ui/Button";
import {Card} from "../../../src/components/ui/Card";
import {Screen} from "../../../src/components/ui/Screen";
import {TextField} from "../../../src/components/ui/TextField";
import {DataLoadingState} from "../../../src/components/ui/DataLoadingState";
import {formatLocalDateTimeParts} from "../../../src/lib/date-time";
export default function VenueStaffScreen(){const {session}=useAuth();return <StaffManagement key={session?.user.id??"none"}/>;}
function StaffManagement(){
 const {session}=useAuth(),{t,isRTL,language}=useLocale();
 const token=session?.accessToken;
 const [data,setData]=useState<VenueStaffDirectory|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const [name,setName]=useState(""),[permissions,setPermissions]=useState<VenueStaffPermission[]>([]),[editing,setEditing]=useState<VenueStaffDto|null>(null);
 const [confirm,setConfirm]=useState<{kind:"suspend"|"reset";staff:VenueStaffDto}|null>(null);
 const [issued,setIssued]=useState<VenueStaffIssue|null>(null);
 const [revision,setRevision]=useState(0);
 useSmartBackGuard(!!issued||(editing?name!==editing.displayName||JSON.stringify(permissions)!==JSON.stringify(editing.permissions):!!name.trim()||permissions.length>0),busy);
 useBackOverlay(!!confirm,()=>setConfirm(null));
 const generation=useRef(0),writeLock=useRef(false);
 useFocusEffect(useCallback(()=>{
  const g=++generation.current,controller=new AbortController();
  setData(null);setIssued(null);setConfirm(null);setMessage("");setLoading(true);
  if(token)void ownerApi.staff(token,controller.signal).then(raw=>{if(g===generation.current)setData(venueStaffDirectorySchema.parse(raw));}).catch(()=>{if(g===generation.current)setMessage(t("phase85.error"));}).finally(()=>{if(g===generation.current)setLoading(false);});
  else setLoading(false);
  return()=>{controller.abort();generation.current++;setIssued(null);setConfirm(null);};
 },[token,revision,t]));
 const clear=()=>{setName("");setPermissions([]);setEditing(null);};
 const change=(row:VenueStaffDto)=>setData(prev=>prev?{...prev,staff:prev.staff.some(s=>s.userId===row.userId)?prev.staff.map(s=>s.userId===row.userId?row:s):[...prev.staff,row]}:prev);
 async function act(fn:()=>Promise<void>){
  if(writeLock.current||!token)return;
  writeLock.current=true;setBusy(true);setMessage("");setIssued(null);
  try{await fn();}catch(e){setMessage(e instanceof ApiRequestError&&e.code==="STAFF_CHANGED"?t("phase85.stale"):t("phase85.error"));}
  finally{writeLock.current=false;setBusy(false);}
 }
 function save(){
  if(!token||!data?.canManage||name.trim().length<2||name.trim().length>80)return;
  const g=generation.current,prior=editing;
  void act(async()=>{
   if(prior){const result=await ownerApi.editStaff(token,prior.userId,{displayName:name.trim(),permissions,expectedUpdatedAt:prior.updatedAt});if(g!==generation.current)return;change(venueStaffDtoSchema.parse(result.staff));}
   else{const result=venueStaffIssueSchema.parse(await ownerApi.createStaff(token,{displayName:name.trim(),permissions,preferredLanguage:language}));if(g!==generation.current)return;change(result.staff);setIssued(result);}
   clear();
  });
 }
 function perform(){
  if(!token||!confirm)return;const g=generation.current,{kind,staff}=confirm;setConfirm(null);
  void act(async()=>{
   if(kind==="reset"){const result=venueStaffIssueSchema.parse(await ownerApi.resetStaff(token,staff.userId,{expectedUpdatedAt:staff.updatedAt}));if(g!==generation.current)return;change(result.staff);setIssued(result);}
   else{const result=await ownerApi.suspendStaff(token,staff.userId,{expectedUpdatedAt:staff.updatedAt});if(g!==generation.current)return;change(venueStaffDtoSchema.parse(result.staff));}
   if(editing?.userId===staff.userId)clear();
  });
 }
 const fmt=(raw:string|null)=>{if(!raw||!Number.isFinite(Date.parse(raw)))return "—";const d=formatLocalDateTimeParts(raw,language);return d.date+" · "+d.time;};
 return <Screen embedded testID="phase85-staff-screen" style={{maxWidth:900}}>
  <View style={{gap:spacing.xs}}><AppText variant="title" weight="bold">{t("phase85.title")}</AppText><AppText muted>{t("phase85.body")}</AppText></View>
  <Card><AppText muted>{t("phase85.pendingHint")}</AppText><Button label={t("common.retry")} variant="secondary" disabled={busy||loading||!!issued} onPress={()=>setRevision(r=>r+1)}/></Card>
  {loading?<DataLoadingState variant="list" minHeight={240}/>:null}
  {message?<Card><AppText accessibilityRole="alert" style={{color:colors.danger}}>{message}</AppText></Card>:null}
  {issued?<Card testID="phase85-issued" style={{gap:spacing.sm,borderColor:colors.warning}}>
   <AppText variant="bodyLarge" weight="bold">{t("phase85.issued")}</AppText><AppText muted>{t("phase85.secretHint")}</AppText>
   <AppText muted>{t("phase85.username")}</AppText><AppText forceLtr selectable weight="bold">{issued.credentials.username}</AppText>
   <AppText muted>{t("phase85.password")}</AppText><AppText forceLtr selectable weight="bold">{issued.credentials.password}</AppText>
   <AppText muted>{t("phase85.expiry")}: {fmt(issued.credentials.expiresAt)}</AppText>
   <Button testID="phase85-dismiss" label={t("phase85.dismiss")} onPress={()=>setIssued(null)}/>
  </Card>:null}
  {data&&!data.canManage?<Card><AppText muted>{t("phase85.unavailable")}</AppText></Card>:null}
  {data?.canManage&&!issued?<Card style={{gap:spacing.sm}}>
   <AppText variant="bodyLarge" weight="bold">{t(editing?"phase85.edit":"phase85.create")}</AppText>
   <TextField testID="phase85-name" label={t("phase85.name")} value={name} onChangeText={setName} maxLength={80} editable={!busy}/>
   <AppText weight="semibold">{t("phase85.permissions")}</AppText><AppText muted variant="caption">{t("phase85.permissionHint")}</AppText>
   <View style={{gap:spacing.xs,flexWrap:"wrap",flexDirection:isRTL?"row-reverse":"row"}}>
    {venueStaffPermissionSchema.options.map(p=><Button key={p} testID={"phase85-permission-"+p} label={t(("phase85.permission."+p) as never)} variant="secondary" selected={permissions.includes(p)} disabled={busy} onPress={()=>setPermissions(old=>old.includes(p)?old.filter(v=>v!==p):[...old,p])}/>)}
   </View>
   <Button testID="phase85-save" label={t(editing?"phase85.save":"phase85.create")} loading={busy} disabled={name.trim().length<2} onPress={save}/>
   {editing?<Button label={t("phase85.cancel")} variant="ghost" disabled={busy} onPress={clear}/>:null}
  </Card>:null}
  {confirm?<Card style={{gap:spacing.sm,borderColor:colors.warning}}><AppText>{t(confirm.kind==="reset"?"phase85.confirmReset":"phase85.confirmSuspend")}</AppText>
   <Button testID="phase85-confirm" label={t(confirm.kind==="reset"?"phase85.reset":"phase85.suspend")} variant="danger" disabled={busy} onPress={perform}/>
   <Button label={t("phase85.cancel")} variant="secondary" onPress={()=>setConfirm(null)}/></Card>:null}
  {data?.staff.length===0?<Card><AppText muted>{t("phase85.empty")}</AppText></Card>:null}
  {data?.staff.map(row=><Card key={row.userId} testID={"phase85-staff-"+row.userId} style={{gap:spacing.sm}}>
   <View style={{flexDirection:isRTL?"row-reverse":"row",flexWrap:"wrap",justifyContent:"space-between",gap:spacing.sm}}><AppText variant="bodyLarge" weight="bold">{row.displayName}</AppText><AppText weight="semibold" style={{color:row.status==="ACTIVE"?colors.success:colors.warning}}>{t(("phase85.status."+row.status) as never)}</AppText></View>
   {row.username?<AppText forceLtr muted>@{row.username}</AppText>:null}
   <AppText muted variant="caption">{t("phase85.permissions")}: {row.permissions.map(p=>t(("phase85.permission."+p) as never)).join(" · ")||"—"}</AppText>
   {row.credentialExpiresAt?<AppText muted variant="caption">{t("phase85.expiry")}: {fmt(row.credentialExpiresAt)}</AppText>:null}
   <View style={{flexDirection:isRTL?"row-reverse":"row",flexWrap:"wrap",gap:spacing.sm}}>
    <Button label={t("phase85.edit")} variant="secondary" disabled={!data.canManage||busy||!!issued||!!confirm} onPress={()=>{setEditing(row);setName(row.displayName);setPermissions([...row.permissions]);}}/>
    <Button label={t("phase85.reset")} variant="secondary" disabled={!data.canManage||busy||!!issued||!!confirm} onPress={()=>setConfirm({kind:"reset",staff:row})}/>
    <Button label={t("phase85.suspend")} variant="danger" disabled={row.status==="SUSPENDED"||busy||!!issued||!!confirm} onPress={()=>setConfirm({kind:"suspend",staff:row})}/>
   </View>
  </Card>)}
  <Button label={t("owner.back")} variant="ghost" disabled={busy} onPress={()=>smartBack()}/>
 </Screen>;
}

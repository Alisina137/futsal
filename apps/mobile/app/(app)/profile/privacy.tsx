import {useConfirmationToast} from "../../../src/providers/ConfirmationToastProvider";
import {useCallback,useEffect,useRef,useState} from "react";
import {Alert,AppState,Share,View} from "react-native";
import {router,useFocusEffect} from "expo-router";
import {colors,spacing} from "@leaguekick/design-tokens";
import {AppText} from "../../../src/components/ui/AppText";
import {Button} from "../../../src/components/ui/Button";
import {Card} from "../../../src/components/ui/Card";
import {Screen} from "../../../src/components/ui/Screen";
import {TextField} from "../../../src/components/ui/TextField";
import {useAuth} from "../../../src/providers/AuthProvider";
import {useLocale} from "../../../src/providers/LocaleProvider";
import {privacyApi,ApiRequestError,type PrivacyStatus} from "../../../src/lib/api";

const labels={
 en:{title:"Privacy and data",intro:"Manage your personal information and account security.",password:"Current password",export:"Export account data",exportHint:"A private JSON snapshot of your account records. Do not share it with untrusted people. For media, full history or larger exports contact support.",share:"Share JSON",delete:"Request account deletion",deleteHint:"A verified request goes to support for review. Your account is not immediately deleted. Existing obligations must be resolved first.",confirm:"Confirm deletion request",confirmBody:"Request a review of your account for deletion?",sessions:"Active sessions",revoke:"Sign out all devices",revokeBody:"All sessions, including this one, will be revoked.",refresh:"Refresh",support:"Privacy support and request history",location:"Edit or clear saved location",notifications:"Notification privacy",player:"Player profile visibility",error:"Could not complete the action. Check your connection and try again.",success:"Request submitted. Track its status in Support.",blocked:"Resolve these obligations first:",ACTIVE_BOOKINGS:"Active bookings",OWNERSHIP:"Venue or team ownership",ACTIVE_SUBSCRIPTION:"Active subscription",ADMIN_ROLE:"Administrator role",empty:"No active sessions listed",email:"Verify your email first.",cancel:"Cancel",status:"Request status",unknown:"Unknown device",passwordError:"Incorrect current password.",exportReady:"Export ready. It is cleared when you leave this screen."},
 "fa-AF":{title:"حریم خصوصی و داده‌ها",intro:"اطلاعات شخصی و امنیت حساب خود را مدیریت کنید.",password:"رمز عبور فعلی",export:"دریافت داده‌های حساب",exportHint:"نسخه خصوصی JSON از اطلاعات حساب. با افراد غیرمطمئن شریک نسازید. برای رسانه‌ها، تاریخچه کامل یا داده‌های بیشتر با پشتیبانی تماس بگیرید.",share:"اشتراک JSON",delete:"درخواست حذف حساب",deleteHint:"درخواست تأییدشده برای بررسی به پشتیبانی ارسال می‌شود. حساب فوراً حذف نمی‌شود. تعهدات فعال باید حل شوند.",confirm:"تأیید درخواست حذف",confirmBody:"درخواست بررسی حذف حساب را ثبت می‌کنید؟",sessions:"نشست‌های فعال",revoke:"خروج از تمام دستگاه‌ها",revokeBody:"تمام نشست‌ها از جمله همین نشست لغو می‌شوند.",refresh:"تازه‌سازی",support:"پشتیبانی حریم خصوصی و تاریخچه درخواست‌ها",location:"ویرایش یا پاک کردن موقعیت ذخیره‌شده",notifications:"حریم خصوصی اعلان‌ها",player:"نمایش پروفایل بازیکن",error:"عملیات انجام نشد. اتصال را بررسی و دوباره تلاش کنید.",success:"درخواست ثبت شد. وضعیت را در پشتیبانی دنبال کنید.",blocked:"ابتدا این تعهدات را حل کنید:",ACTIVE_BOOKINGS:"رزروهای فعال",OWNERSHIP:"مالکیت سالن یا تیم",ACTIVE_SUBSCRIPTION:"اشتراک فعال",ADMIN_ROLE:"نقش مدیر سیستم",empty:"نشست فعالی ثبت نشده است",email:"ابتدا ایمیل را تأیید کنید.",cancel:"لغو",status:"وضعیت درخواست",unknown:"دستگاه نامشخص",passwordError:"رمز عبور فعلی نادرست است.",exportReady:"داده‌ها آماده است. با خروج از صفحه پاک می‌شود."},
 "ps-AF":{title:"محرمیت او معلومات",intro:"خپل شخصي معلومات او د حساب امنیت اداره کړئ.",password:"اوسنی پټنوم",export:"د حساب معلومات ترلاسه کړئ",exportHint:"د حساب د معلوماتو شخصي JSON کاپي. له نامطمئنو کسانو سره یې مه شریکوئ. د رسنیو، بشپړ تاریخ یا نورو معلوماتو لپاره ملاتړ سره اړیکه ونیسئ.",share:"JSON شریک کړئ",delete:"د حساب حذف غوښتنه",deleteHint:"تایید شوې غوښتنه د کتنې لپاره ملاتړ ته لېږل کېږي. حساب سمدستي نه حذف کېږي. لومړی پاتې مکلفیتونه حل کړئ.",confirm:"د حذف غوښتنه تایید کړئ",confirmBody:"د حساب حذف لپاره د کتنې غوښتنه کوئ؟",sessions:"فعالې ناستې",revoke:"له ټولو وسیلو ووځئ",revokeBody:"ټولې ناستې، د دې ناستې په ګډون، لغوه کېږي.",refresh:"تازه کړئ",support:"د محرمیت ملاتړ او د غوښتنو تاریخ",location:"خوندي شوی ځای سم یا پاک کړئ",notifications:"د خبرتیاوو محرمیت",player:"د لوبغاړي پروفایل لید",error:"عملیه ترسره نه شوه. اړیکه وګورئ او بیا هڅه وکړئ.",success:"غوښتنه ثبت شوه. حالت په ملاتړ کې وګورئ.",blocked:"لومړی دا مکلفیتونه حل کړئ:",ACTIVE_BOOKINGS:"فعال ریزرفونه",OWNERSHIP:"د میدان یا ټیم مالکیت",ACTIVE_SUBSCRIPTION:"فعال ګډون",ADMIN_ROLE:"د سیستم مدیر رول",empty:"فعاله ناسته نشته",email:"لومړی برېښنالیک تایید کړئ.",cancel:"لغوه",status:"د غوښتنې حالت",unknown:"نامعلومه وسیله",passwordError:"اوسنی پټنوم ناسم دی.",exportReady:"معلومات چمتو دي. له پاڼې وتلو سره پاکېږي."}
};
export default function PrivacyScreen(){
 const {session}=useAuth();
 return <PrivacyContent key={session?.user.id??"anonymous"}/>;
}
function PrivacyContent(){
 const {session,signOut}=useAuth();
 const {language}=useLocale();const c=labels[language];
 const [status,setStatus]=useState<PrivacyStatus|null>(null);
 const [password,setPassword]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=["",useConfirmationToast()] as const;
 const [data,setData]=useState("");
 const focused=useRef(false),epoch=useRef(0),loadSerial=useRef(0),lock=useRef(false);
 const token=session?.accessToken;
 const clearSensitive=useCallback(()=>{
   epoch.current++;loadSerial.current++;setPassword("");setData("");setNotice("");setStatus(null);
 },[]);
 const load=useCallback(async()=>{
   if(!token||!focused.current)return;
   const serial=++loadSerial.current,attempt=epoch.current;
   try{const result=await privacyApi.status(token);if(focused.current&&epoch.current===attempt&&serial===loadSerial.current)setStatus(result);}
   catch{if(focused.current&&epoch.current===attempt&&serial===loadSerial.current)setError(c.error);}
 },[token,c.error]);
 useFocusEffect(useCallback(()=>{
   focused.current=true;setError("");void load();
   return()=>{focused.current=false;clearSensitive();};
 },[load,clearSensitive]));
 useEffect(()=>{
   const subscription=AppState.addEventListener("change",state=>{
     if(state!=="active"){clearSensitive();}else if(focused.current)void load();
   });
   return()=>subscription.remove();
 },[clearSensitive,load]);
 async function run(kind:"export"|"delete"|"revoke"){
   if(!token||!password||lock.current||!focused.current||AppState.currentState!=="active")return;
   const attempt=epoch.current;
   const visible=()=>focused.current&&epoch.current===attempt;
   lock.current=true;setBusy(true);setError("");setNotice("");setData("");
   const secret=password;setPassword("");
   try{
     if(kind==="export"){const result=await privacyApi.export(token,secret);if(visible()){setData(JSON.stringify(result,null,2));setNotice(c.exportReady);}}
     if(kind==="delete"){await privacyApi.deletion(token,secret);if(visible()){setNotice(c.success);await load();}}
     if(kind==="revoke"){await privacyApi.revoke(token,secret);if(visible())await signOut();}
   }catch(e){if(visible()){setError(e instanceof ApiRequestError&&e.code==="PRIVACY_PASSWORD_INVALID"?c.passwordError:c.error);if(kind==="delete")await load();}}
   finally{lock.current=false;setBusy(false);}
 }
 function confirm(kind:"delete"|"revoke"){Alert.alert(kind==="delete"?c.confirm:c.revoke,kind==="delete"?c.confirmBody:c.revokeBody,[{text:c.cancel,style:"cancel"},{text:kind==="delete"?c.confirm:c.revoke,style:"destructive",onPress:()=>void run(kind)}]);}
 return <Screen showHeader>
  <AppText variant="title" weight="bold">{c.title}</AppText><AppText muted>{c.intro}</AppText>
  <Card style={{gap:spacing.sm}}>
   <Button variant="secondary" label={c.location} onPress={()=>router.push("/profile/account")}/>
   <Button variant="secondary" label={c.notifications} onPress={()=>router.push("/notifications/preferences")}/>
   {session?.user.roles.includes("PLAYER")?<Button variant="secondary" label={c.player} onPress={()=>router.push("/profile/player")}/>:null}
  </Card>
  <Card style={{gap:spacing.sm}}>
   <TextField label={c.password} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="current-password" editable={!busy}/>
   <AppText weight="bold">{c.export}</AppText><AppText muted>{c.exportHint}</AppText>
   <Button label={c.export} disabled={!password||busy} onPress={()=>void run("export")}/>
   {data?<View style={{gap:spacing.sm}}><Button label={c.share} onPress={()=>void Share.share({message:data}).catch(()=>{if(focused.current)setError(c.error);})}/><AppText selectable forceLtr>{data.length>12000?data.slice(0,12000)+"\n…":data}</AppText>{data.length>12000?<AppText variant="caption" muted>{c.exportHint}</AppText>:null}</View>:null}
  </Card>
  <Card style={{gap:spacing.sm}}>
   <AppText weight="bold">{c.sessions}</AppText>
   <Button variant="secondary" label={c.refresh} disabled={busy} onPress={()=>void load()}/>
   {status?.sessions.map(s=><View key={s.id}><AppText>{s.deviceLabel||c.unknown}</AppText><AppText muted forceLtr>{s.lastSeenAt}</AppText></View>)}
   {status&&status.sessions.length===0?<AppText muted>{c.empty}</AppText>:null}
   <Button variant="secondary" label={c.revoke} disabled={!password||busy} onPress={()=>confirm("revoke")}/>
  </Card>
  <Card style={{gap:spacing.sm}}>
   <AppText weight="bold">{c.delete}</AppText><AppText muted>{c.deleteHint}</AppText>
   {!session?.user.emailVerified?<Button variant="secondary" label={c.email} onPress={()=>router.push("/profile/email")}/>:null}
   {status?.blockers.length?<View><AppText weight="bold">{c.blocked}</AppText>{status.blockers.map(b=><AppText key={b}>{c[b as keyof typeof c]??b}</AppText>)}</View>:null}
   {status?.deletionRequest?<AppText forceLtr>{c.status}: {status.deletionRequest.status} · {status.deletionRequest.id}</AppText>:null}
   <Button variant="secondary" label={c.delete} disabled={!password||busy||!status||status.blockers.length>0||!session?.user.emailVerified} onPress={()=>confirm("delete")}/>
   <Button variant="secondary" label={c.support} onPress={()=>router.push("/support")}/>
  </Card>
  {notice?<AppText accessibilityLiveRegion="polite" style={{color:colors.success}}>{notice}</AppText>:null}
  {error?<AppText accessibilityRole="alert" style={{color:colors.danger}}>{error}</AppText>:null}
 </Screen>;
}

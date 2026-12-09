import {router} from "expo-router";
import {Linking} from "react-native";
import {useState} from "react";
import {AppText} from "../src/components/ui/AppText";
import {Button} from "../src/components/ui/Button";
import {Card} from "../src/components/ui/Card";
import {Screen} from "../src/components/ui/Screen";
import {useAuth} from "../src/providers/AuthProvider";
import {useLocale} from "../src/providers/LocaleProvider";
const copy={
 en:{title:"Futsal — Account deletion",intro:"Request deletion of your Futsal account and associated personal data. You can start the request in this browser or in the Android app.",steps:"Sign in, open Privacy and data, verify your email if necessary, enter your current password there and choose Request account deletion. You can track the request in Support.",review:"A verified request is reviewed by support. Active reservations, ownership, subscriptions or administrator responsibilities may need resolution. Requesting deletion is not immediate deletion. Records required for legitimate obligations may need to be retained; ask support about the applicable scope and status.",signin:"Sign in to continue",privacy:"Open Privacy and data",support:"Open Support",contact:"Contact support without signing in",noContact:"If you cannot sign in, use password recovery. A public support email must be configured before public store release.",forgot:"Recover password",failed:"Could not open the email application."},
 "fa-AF":{title:"فوتسال — حذف حساب",intro:"درخواست حذف حساب فوتسال و اطلاعات شخصی مرتبط را از این مرورگر یا اپلیکیشن اندروید آغاز کنید.",steps:"وارد حساب شوید، بخش حریم خصوصی و داده‌ها را باز کنید، در صورت نیاز ایمیل را تأیید کنید، رمز عبور فعلی را همان‌جا وارد کنید و درخواست حذف حساب را انتخاب کنید. وضعیت درخواست را در پشتیبانی دنبال کنید.",review:"پشتیبانی درخواست تأییدشده را بررسی می‌کند. ممکن است لازم باشد رزروها، مالکیت، اشتراک‌ها یا مسئولیت‌های مدیریتی فعال حل شوند. ثبت درخواست به معنای حذف فوری نیست. ممکن است نگهداری برخی سوابق برای تعهدات مشروع لازم باشد؛ از پشتیبانی درباره محدوده و وضعیت بپرسید.",signin:"ورود برای ادامه",privacy:"باز کردن حریم خصوصی و داده‌ها",support:"باز کردن پشتیبانی",contact:"تماس با پشتیبانی بدون ورود",noContact:"اگر نمی‌توانید وارد شوید، از بازیابی رمز عبور استفاده کنید. ایمیل عمومی پشتیبانی باید پیش از انتشار عمومی تنظیم شود.",forgot:"بازیابی رمز عبور",failed:"باز کردن برنامه ایمیل ممکن نشد."},
 "ps-AF":{title:"فوټسال — د حساب حذف",intro:"د فوټسال حساب او اړوندو شخصي معلوماتو د حذف غوښتنه له دې براوزر یا اندروید اپلیکیشن څخه پیل کړئ.",steps:"حساب ته ننوځئ، د محرمیت او معلوماتو برخه خلاصه کړئ، د اړتیا پر مهال برېښنالیک تایید کړئ، هلته اوسنی پټنوم ولیکئ او د حساب حذف غوښتنه وټاکئ. د غوښتنې حالت په ملاتړ کې وګورئ.",review:"ملاتړ تایید شوې غوښتنه څېړي. فعال ریزرفونه، مالکیت، ګډون یا اداري مسوولیتونه ښايي حل ته اړتیا ولري. غوښتنه سمدستي حذف نه دی. ځینې اسناد ښايي د مشروع مکلفیتونو لپاره وساتل شي؛ د حدودو او حالت په اړه له ملاتړ پوښتنه وکړئ.",signin:"د دوام لپاره ننوتل",privacy:"محرمیت او معلومات خلاص کړئ",support:"ملاتړ خلاص کړئ",contact:"له ننوتلو پرته له ملاتړ سره اړیکه",noContact:"که ننوتل ممکن نه وي، پټنوم بېرته ترلاسه کړئ. له عامه خپرولو مخکې د ملاتړ عامه برېښنالیک باید تنظیم شي.",forgot:"پټنوم بېرته ترلاسه کړئ",failed:"د برېښنالیک اپلیکیشن خلاص نه شو."}
} as const;
export default function AccountDeletion(){
 const {language}=useLocale(),{status,session}=useAuth(),c=copy[language];
 const [error,setError]=useState(false);
 const email=(process.env.EXPO_PUBLIC_SUPPORT_EMAIL??"").trim();
 const validEmail=/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email);
 const signedIn=status==="authenticated"&&!!session;
 return <Screen testID="phase71-account-deletion">
  <Card>
   <AppText accessibilityRole="header" variant="title" weight="bold">{c.title}</AppText>
   <AppText>{c.intro}</AppText>
   <AppText>{c.steps}</AppText>
   <AppText muted>{c.review}</AppText>
   <Button testID="phase71-deletion-continue" label={signedIn?c.privacy:c.signin} disabled={status==="hydrating"} onPress={()=>signedIn?router.push("/profile/privacy"):router.push({pathname:"/login",params:{next:"/account-deletion"}})}/>
   {signedIn?<Button label={c.support} variant="secondary" onPress={()=>router.push("/support")}/>:<Button label={c.forgot} variant="secondary" onPress={()=>router.push("/forgot-password")}/>}
   {validEmail?<Button label={c.contact} variant="secondary" onPress={()=>{setError(false);void Linking.openURL("mailto:"+email+"?subject="+encodeURIComponent("Futsal account deletion request")).catch(()=>setError(true));}}/>:<AppText muted variant="caption">{c.noContact}</AppText>}
   {error?<AppText accessibilityRole="alert">{c.failed}</AppText>:null}
  </Card>
 </Screen>;
}

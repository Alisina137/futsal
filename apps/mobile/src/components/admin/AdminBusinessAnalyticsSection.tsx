import type {AdminAnalyticsResponse,AdminBusinessAnalytics} from "@leaguekick/contracts";
import {colors,spacing} from "@leaguekick/design-tokens";
import {useMemo,useState} from "react";
import {View,useWindowDimensions} from "react-native";
import {billingColumns} from "./admin-subscription-display";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {Card} from "../ui/Card";
import {formatCalendarDate} from "../../lib/timetable-calendar";
import {AdminMetricChart} from "./AdminAnalyticsVisuals";
import {businessChange,type AnalyticsInterval} from "./admin-analytics-display";
const copy={
 en:{heading:"Business performance",current:"Current",previous:"Previous",change:"Change",newUsers:"New accounts",newVerifiedUsers:"New accounts verified by report time",engagedUsers:"Users with recorded actions",newBookings:"Bookings created",confirmedBookings:"Currently confirmed",cancelledBookings:"Currently cancelled",pendingBookings:"Currently pending",onlineBookings:"Online booking requests",posts:"Public posts",likes:"Retained public-post likes",comments:"Visible public-post comments",follows:"Retained follows",reviews:"Visible venue reviews",recordedRevenueAfn:"All recorded subscription receipts",voidedReceiptsAfn:"Voided receipt value",venueRevenueAfn:"Venue receipts",roleRevenueAfn:"Paid-role receipts",extraTeamRevenueAfn:"Extra-team receipts",activity:"Recorded engagement actions",attendance:"Attendance of elapsed confirmed bookings",completed:"Completed",noShow:"No-show",unknown:"Unknown",checkedIn:"Checked in",periodNote:"Equal Kabul calendar-day windows; today is incomplete. Historical statuses and retained actions reflect the current database snapshot.",activityNote:"Distinct users with retained booking, public social, follow or review records. Not app sessions, visits or retention; deleted actions and private posts are excluded.",financeNote:"Manual recorded receipts from all three sources, excluding voids. Not verified bank deposits, profit or booking GMV. Earlier role payments without receipts are excluded.",noBase:"No prior baseline"},
 "fa-AF":{heading:"عملکرد تجاری",current:"فعلی",previous:"قبلی",change:"تغییر",newUsers:"حساب‌های جدید",newVerifiedUsers:"حساب‌های جدید تأییدشده تا زمان گزارش",engagedUsers:"کاربران با فعالیت ثبت‌شده",newBookings:"رزروهای ایجادشده",confirmedBookings:"تأییدشده فعلی",cancelledBookings:"لغوشده فعلی",pendingBookings:"در انتظار فعلی",onlineBookings:"درخواست‌های آنلاین",posts:"پست‌های عمومی",likes:"پسندهای موجود پست عمومی",comments:"نظرهای قابل مشاهده",follows:"دنبال‌کردن‌های موجود",reviews:"نظرهای قابل مشاهده سالن",recordedRevenueAfn:"تمام رسیدهای ثبت‌شده اشتراک",voidedReceiptsAfn:"مبلغ رسیدهای باطل",venueRevenueAfn:"رسیدهای سالن",roleRevenueAfn:"رسیدهای نقش پولی",extraTeamRevenueAfn:"رسیدهای تیم اضافی",activity:"فعالیت‌های ثبت‌شده",attendance:"حضور رزروهای تأییدشده پایان‌یافته",completed:"تکمیل‌شده",noShow:"عدم حضور",unknown:"نامشخص",checkedIn:"حضور ثبت‌شده",periodNote:"بازه‌های مساوی روزهای کابل؛ امروز هنوز کامل نیست. وضعیت و فعالیت‌ها مطابق داده‌های موجود است.",activityNote:"کاربران یکتا با رزرو، فعالیت عمومی، دنبال‌کردن یا نظر موجود؛ نه بازدید یا نشست برنامه. فعالیت حذف‌شده و پست خصوصی شامل نیست.",financeNote:"رسیدهای دستی هر سه منبع بدون رسید باطل؛ نه واریز بانکی، سود یا ارزش رزرو. پرداخت‌های قدیمی بدون رسید شامل نیست.",noBase:"بدون مبنای قبلی"},
 "ps-AF":{heading:"سوداګریز فعالیت",current:"اوسنی",previous:"مخکینی",change:"بدلون",newUsers:"نوي حسابونه",newVerifiedUsers:"تر راپور پورې تایید شوي نوي حسابونه",engagedUsers:"کاروونکي له ثبت شوي فعالیت سره",newBookings:"جوړ شوي ریزرفونه",confirmedBookings:"اوس تایید شوي",cancelledBookings:"اوس لغوه شوي",pendingBookings:"اوس منتظر",onlineBookings:"آنلاین غوښتنې",posts:"عام پوسټونه",likes:"د عام پوسټ پاتې خوښونې",comments:"ښکاره تبصرې",follows:"پاتې تعقیبونه",reviews:"د میدان ښکاره نظرونه",recordedRevenueAfn:"ټول ثبت شوي ګډون رسیدونه",voidedReceiptsAfn:"لغوه شوي رسیدونه",venueRevenueAfn:"د میدان رسیدونه",roleRevenueAfn:"د رول رسیدونه",extraTeamRevenueAfn:"د اضافي ټیم رسیدونه",activity:"ثبت شوي فعالیتونه",attendance:"د پای ته رسېدلو تایید شویو ریزرفونو حاضري",completed:"بشپړ",noShow:"نه حاضري",unknown:"نامعلوم",checkedIn:"حاضري ثبت شوې",periodNote:"د کابل مساوي ورځې؛ نن لا بشپړ نه دی. حالتونه د اوسنیو معلوماتو له مخې دي.",activityNote:"د موجودو ریزرف، عام فعالیت، تعقیب یا نظر ځانګړي کاروونکي؛ نه د اپ لیدنې. حذف شوي فعالیتونه او شخصي پوسټونه نه شمېرل کېږي.",financeNote:"د درې سرچینو لاسي ثبت شوي رسیدونه پرته له لغوه شویو؛ نه بانکي تایید، ګټه یا د ریزرف ارزښت. پخوانۍ بې رسید تادیې نه شمېرل کېږي.",noBase:"مخکینی بنسټ نشته"},
};
const metricGroups=[
 {key:"growth",metrics:["newUsers","newVerifiedUsers","engagedUsers"]},
 {key:"bookings",metrics:["newBookings","confirmedBookings","cancelledBookings","pendingBookings","onlineBookings"]},
 {key:"engagement",metrics:["posts","likes","comments","follows","reviews"]},
 {key:"revenue",metrics:["recordedRevenueAfn","voidedReceiptsAfn","venueRevenueAfn","roleRevenueAfn","extraTeamRevenueAfn"]},
] as const;
export function AdminBusinessAnalyticsSection({data,interval}:{data:AdminAnalyticsResponse;interval:AnalyticsInterval}){
 const {language,isRTL,t}=useLocale();const l=copy[language]??copy.en;const b=data.business;
 const {fontScale}=useWindowDimensions();const [contentWidth,setContentWidth]=useState(0);
 const formatter=useMemo(()=>new Intl.NumberFormat(language==="en"?"en-US":language,{maximumFractionDigits:1}),[language]);
 if(!b)return null;
 const n=(v:number)=>formatter.format(v);
 const fmt=(k:keyof AdminBusinessAnalytics["current"],v:number)=>n(v)+(k.endsWith("Afn")?" AFN":"");
 const date=(d:string)=>formatCalendarDate(d,language,{year:"numeric",month:"short",day:"numeric"});
 const dir=isRTL?"row-reverse":"row";
 return <View onLayout={e=>setContentWidth(e.nativeEvent.layout.width)} style={{gap:spacing.md,minWidth:0}}>
  <Card style={{padding:spacing.lg,gap:spacing.sm}}>
   <AppText weight="bold" variant="bodyLarge">{l.heading}</AppText>
   <AppText muted variant="caption">{l.current}: {date(data.period.from)} — {date(data.period.to)}</AppText>
   <AppText muted variant="caption">{l.previous}: {date(b.previousPeriod.from)} — {date(b.previousPeriod.to)}</AppText>
   <AppText muted variant="caption">{l.periodNote}</AppText>
  </Card>
  <View style={{flexDirection:dir,flexWrap:"wrap",gap:spacing.md}}>
   {metricGroups.map(group=><Card key={group.key} style={{minWidth:0,flexGrow:1,flexBasis:billingColumns(contentWidth,fontScale)===2?(contentWidth-spacing.md)/2:"100%",padding:spacing.md,gap:spacing.sm}}>
    <AppText accessibilityRole="header" variant="bodyLarge" weight="bold">{t(`phase67.${group.key}` as const)}</AppText>
   {group.metrics.map(k=>{const change=businessChange(b.current[k],b.previous[k]);return <View key={k} style={{borderTopWidth:1,borderColor:colors.border,paddingVertical:spacing.sm,gap:spacing.xs}}>
    <AppText weight="semibold">{l[k]}</AppText>
    <View style={{flexDirection:dir,flexWrap:"wrap",gap:spacing.md}}><View style={{flexBasis:100,flexGrow:1}}><AppText muted variant="caption">{l.current}</AppText><AppText weight="bold" forceLtr>{fmt(k,b.current[k])}</AppText></View><View style={{flexBasis:100,flexGrow:1}}><AppText muted variant="caption">{l.previous}</AppText><AppText forceLtr>{fmt(k,b.previous[k])}</AppText></View><View style={{flexBasis:100,flexGrow:1}}><AppText muted variant="caption">{l.change}</AppText><AppText forceLtr={change!==null}>{change===null?l.noBase:(change>0?"+":"")+n(change)+"%"}</AppText></View></View>
   </View>;})}
    {group.key==="engagement"?<AppText muted variant="caption">{l.activityNote}</AppText>:group.key==="revenue"?<AppText muted variant="caption">{l.financeNote}</AppText>:null}
   </Card>)}
  </View>
  <View style={{flexDirection:dir,flexWrap:"wrap",gap:spacing.md}}>
   <AdminMetricChart data={data} businessField="recordedRevenueAfn" interval={interval} title={l.recordedRevenueAfn} currency color="#0F766E"/>
   <AdminMetricChart data={data} businessField="newBookings" interval={interval} title={l.newBookings}/>
   <AdminMetricChart data={data} businessField="engagementActions" interval={interval} title={l.activity}/>
  </View>
  <Card style={{padding:spacing.lg,gap:spacing.sm}}><AppText weight="bold" variant="bodyLarge">{l.attendance}</AppText><View style={{flexDirection:dir,flexWrap:"wrap",gap:spacing.md}}>{(["completed","noShow","unknown","checkedIn"] as const).map(k=><View key={k} style={{flexGrow:1,flexBasis:100}}><AppText muted variant="caption">{l[k]}</AppText><AppText weight="bold">{n(b.attendance[k])}</AppText></View>)}</View></Card>
 </View>;
}

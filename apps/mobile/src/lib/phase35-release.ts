export const phase35Copy={
  "en": {
    "title": "Release diagnostics",
    "hint": "Read-only information from this installed app. Compare the running update ID with the Android publication. An update group ID is not a running update ID.",
    "runtime": "Runtime",
    "channel": "Channel",
    "update": "Running update ID",
    "source": "Bundle source",
    "embedded": "Embedded APK",
    "downloaded": "Downloaded update",
    "unknown": "Unavailable",
    "web": "Web / development",
    "ready": "Production API",
    "version": "API version",
    "migration": "Migration",
    "refresh": "Check production readiness",
    "checking": "Checking…",
    "passed": "Ready",
    "failed": "Not verified",
    "offline": "Offline — live readiness unavailable",
    "checked": "Last checked",
    "privacy": "Share only these release details. Do not share the account support ID, passwords, or session tokens."
  },
  "fa-AF": {
    "title": "بررسی نسخه منتشرشده",
    "hint": "اطلاعات فقط خواندنی همین برنامه نصب‌شده. شناسه به‌روزرسانی در حال اجرا را با انتشار اندروید مقایسه کنید. شناسه گروه با شناسه نسخه در حال اجرا متفاوت است.",
    "runtime": "نسخه زمان اجرا",
    "channel": "کانال",
    "update": "شناسه به‌روزرسانی در حال اجرا",
    "source": "منبع بسته",
    "embedded": "بسته نصب اولیه",
    "downloaded": "به‌روزرسانی دریافت‌شده",
    "unknown": "در دسترس نیست",
    "web": "وب / توسعه",
    "ready": "آمادگی سرور",
    "version": "نسخه سرور",
    "migration": "مهاجرت دیتابیس",
    "refresh": "بررسی آمادگی سرور",
    "checking": "در حال بررسی…",
    "passed": "آماده",
    "failed": "تأیید نشده",
    "offline": "آفلاین — بررسی زنده ممکن نیست",
    "checked": "آخرین بررسی",
    "privacy": "فقط این اطلاعات نسخه را به اشتراک بگذارید. شناسه حساب، رمز عبور یا توکن نشست را ارسال نکنید."
  },
  "ps-AF": {
    "title": "د خپرې شوې نسخې کتنه",
    "hint": "د نصب شوي اپ یوازې لوستونکي معلومات. د روان اپډېټ پېژند له Android خپرونې سره پرتله کړئ. د ګروپ پېژند د روان اپډېټ پېژند نه دی.",
    "runtime": "د اجرا نسخه",
    "channel": "چینل",
    "update": "د روان اپډېټ پېژند",
    "source": "د بنډل سرچینه",
    "embedded": "اصلي APK",
    "downloaded": "ډاونلوډ شوی اپډېټ",
    "unknown": "شته نه دي",
    "web": "وېب / پراختیا",
    "ready": "د سرور چمتووالی",
    "version": "د سرور نسخه",
    "migration": "د ډیټابېس مهاجرت",
    "refresh": "د سرور چمتووالی وګورئ",
    "checking": "کتل کېږي…",
    "passed": "چمتو",
    "failed": "تایید نه شو",
    "offline": "آفلاین — ژوندۍ کتنه نشته",
    "checked": "وروستۍ کتنه",
    "privacy": "یوازې دا د نسخې معلومات شریک کړئ. د حساب پېژند، پټنوم او د ناستې ټوکن مه شریکوئ."
  }
} as const;
export type ReleaseReadiness={service:"futsal-api";status:"ready";version:string;migration:"0047"};
export function parsePhase34Readiness(value:unknown):ReleaseReadiness|null{
 if(!value||typeof value!=="object")return null;
 const v=value as Record<string,unknown>;
 if(v.service!=="futsal-api"||v.status!=="ready"||v.migration!=="0047"||typeof v.version!=="string"||!(/^[a-f0-9]{12}$/.test(v.version)))return null;
 return {service:"futsal-api",status:"ready",version:v.version,migration:"0047"};
}

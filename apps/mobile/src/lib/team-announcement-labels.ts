/** Phase 97 communication labels shared by the manager and member inboxes. */
const labels:Record<string,readonly [string,string,string]>={
 GENERAL:["General","عمومی","عمومي"],TRAINING:["Training","تمرین","تمرین"],MATCH:["Match","مسابقه","لوبه"],MEETING:["Meeting","جلسه","غونډه"],FINANCIAL:["Financial","مالی","مالي"],ADMINISTRATIVE:["Administrative","اداری","اداري"],EMERGENCY:["Emergency","اضطراری","بیړنی"],
 NORMAL:["Normal","عادی","عادي"],IMPORTANT:["Important","مهم","مهم"],URGENT:["Urgent","فوری","بیړنی"],
 DRAFT:["Draft","پیش‌نویس","مسوده"],SCHEDULED:["Scheduled","زمان‌بندی‌شده","مهالویش شوی"],SENT:["Sent","ارسال‌شده","لېږل شوی"],ARCHIVED:["Archived","آرشیف‌شده","ارشیف شوی"],
 ALL:["All","همه","ټول"],PLAYERS:["Players and captains","بازیکنان و کاپیتان‌ها","لوبغاړي او کپتانان"],CAPTAINS:["Captains","کاپیتان‌ها","کپتانان"],SELECTED:["Selected members","اعضای منتخب","ټاکل شوي غړي"],
};
export function announcementLabel(language:string,key:string){
 const value=labels[key];
 return value?.[language==="fa-AF"?1:language==="ps-AF"?2:0]??key;
}
export const announcementCategories=["GENERAL","TRAINING","MATCH","MEETING","FINANCIAL","ADMINISTRATIVE","EMERGENCY"] as const;
export const announcementPriorities=["NORMAL","IMPORTANT","URGENT"] as const;
export const announcementStatuses=["SENT","SCHEDULED","DRAFT","ARCHIVED"] as const;
export const announcementAudiences=["ALL","PLAYERS","CAPTAINS","SELECTED"] as const;

/** Web-only desktop navigation. Every destination is an existing owner route;
 * selecting a route never grants permission. Server-side owner checks remain authoritative. */
export const ownerDesktopGroups=[
 {key:"operations",label:"phase77.operations",items:[
  {key:"overview",href:"/owner/overview",label:"owner.dashboardNav.overview",icon:"grid-outline"},
  {key:"bookings",href:"/owner/bookings",label:"owner.dashboardNav.bookings",icon:"receipt-outline"},
  {key:"customers",href:"/owner/customers",label:"phase77.customers",icon:"people-outline"},
  {key:"schedule",href:"/owner/schedule",label:"schedule.subnav.calendar",icon:"calendar-outline"},
  {key:"weekly",href:"/owner/timetable/weekly",label:"schedule.subnav.weekly",icon:"repeat-outline"},
  {key:"exceptions",href:"/owner/timetable/exceptions",label:"schedule.subnav.special",icon:"time-outline"},
  {key:"blocks",href:"/owner/blocks",label:"schedule.subnav.blocks",icon:"ban-outline"},
 ]},
 {key:"growth",label:"phase77.growth",items:[
  {key:"competitions",href:"/owner/competitions",label:"owner.dashboardNav.competitions",icon:"trophy-outline"},
  {key:"teams",href:"/owner/manual-teams",label:"owner.dashboardSubnav.offlineTeams",icon:"people-outline"},
  {key:"posts",href:"/owner/posts",label:"owner.dashboardSubnav.posts",icon:"images-outline"},
  {key:"promotions",href:"/owner/promotions",label:"owner.dashboardSubnav.promotions",icon:"pricetag-outline"},
  {key:"profile",href:"/owner/media-profile",label:"owner.dashboardSubnav.publicProfile",icon:"business-outline"},
  {key:"reviews",href:"/owner/media-reviews",label:"owner.dashboardSubnav.reviews",icon:"star-outline"},
 ]},
 {key:"business",label:"phase77.business",items:[
  {key:"analytics",href:"/owner/analytics",label:"phase77.analytics",icon:"stats-chart-outline"},
  {key:"subscription",href:"/owner/subscription",label:"phase7.subscription.title",icon:"card-outline"},
  {key:"staff",href:"/owner/staff",label:"phase85.title",icon:"people-outline"},
  {key:"referees",href:"/owner/referees",label:"venueSettings.manageReferees",icon:"shield-checkmark-outline"},
  {key:"settings",href:"/owner/settings",label:"owner.dashboardNav.settings",icon:"settings-outline"},
 ]},
] as const;
export type OwnerDesktopItem=(typeof ownerDesktopGroups)[number]["items"][number];
export const ownerDesktopItems=ownerDesktopGroups.flatMap(g=>[...g.items] as OwnerDesktopItem[]);
export function ownerDesktopItemForPath(path:string):OwnerDesktopItem{
 const canonical=path.split(/[?#]/)[0]?.replace(/\/+$/,"")??"";
 const aliases:Record<string,OwnerDesktopItem["key"]>={
  "/owner":"overview","/owner/booking-series":"bookings","/owner/manual-booking":"schedule",
  "/owner/block-time":"blocks","/owner/timetable/edit":"weekly","/owner/timetable/exception":"exceptions","/owner/onboarding":"settings",
 };
 const alias=aliases[canonical];
 return ownerDesktopItems.find(item=>alias===item.key||canonical===item.href||canonical.startsWith(item.href+"/"))??ownerDesktopItems[0]!;
}
export function ownerDesktopLayout(width:number,web:boolean,fontScale=1){
 const wide=web&&Number.isFinite(width)&&width>=1024&&fontScale<=1.5;
 return {wide,sidebarWidth:wide?(width>=1440?260:224):0};
}

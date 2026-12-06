export type PublicDestination="/home"|"/venues"|"/teams"|"/competitions"|"/notifications";
export const publicDestinations: readonly PublicDestination[]=["/home","/venues","/teams","/competitions","/notifications"];
export function selectedPublicDestination(pathname:string):PublicDestination|null{
  const path=pathname.replace(/\/+$/,"")||"/";
  if(path==="/feed"||path.startsWith("/posts/"))return "/home";
  return publicDestinations.find(route=>path===route||path.startsWith(route+"/"))??null;
}
export function publicTabMinimumWidth(fontScale:number){return fontScale>1.3?104:72;}

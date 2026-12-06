export type PublicDestination="/home"|"/venues"|"/teams"|"/competitions"|"/notifications";
export const publicDestinations: readonly PublicDestination[]=["/home","/venues","/teams","/competitions","/notifications"];
export function selectedPublicDestination(pathname:string):PublicDestination|null{
  const path=pathname.replace(/\/+$/,"")||"/";
  if(path==="/feed"||path.startsWith("/posts/"))return "/home";
  return publicDestinations.find(route=>path===route||path.startsWith(route+"/"))??null;
}
export function publicTabMinimumWidth(fontScale:number){return fontScale>1.3?104:72;}

/** Fit all five English tabs at standard text sizes; retain scroll for narrow or large-text layouts. */
export function shouldFitPublicTabs(language:string,fontScale:number,viewportWidth:number){return language==="en"&&fontScale<=1.3&&viewportWidth>=320;}

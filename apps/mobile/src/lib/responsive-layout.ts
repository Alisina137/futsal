import {layout} from "@leaguekick/design-tokens";
export function pagePadding(width:number){
  return width<layout.compactWidth?layout.compactPadding:width>=layout.wideWidth?layout.widePadding:layout.pagePadding;
}
export function drawerMaxHeight(height:number,top:number,bottom:number){
  // Header starts 20dp below the adjusted top safe area; reserve both edges.
  return Math.max(0,height-top-bottom-44);
}

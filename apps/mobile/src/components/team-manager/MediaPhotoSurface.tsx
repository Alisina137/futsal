import {useRef,useState} from "react";
import {Image,View,PanResponder} from "react-native";
import {Button} from "../ui/Button";
import {useLocale} from "../../providers/LocaleProvider";
export function MediaPhotoSurface({uri,height,previous,next}:{uri:string;height:number;previous:()=>void;next:()=>void}){
 const {language,isRTL}=useLocale(),[zoom,setZoom]=useState(1),[translation,setTranslation]=useState({x:0,y:0});
 const current=useRef({zoom,translation,previous,next,isRTL});current.current={zoom,translation,previous,next,isRTL};
 const initial=useRef({zoom:1,x:0,y:0,distance:0,pinched:false});
 const responder=useRef(PanResponder.create({
  onStartShouldSetPanResponder:()=>true,
  onMoveShouldSetPanResponder:()=>true,
  onPanResponderTerminationRequest:()=>false,
  onPanResponderGrant:()=>{initial.current={zoom:current.current.zoom,x:current.current.translation.x,y:current.current.translation.y,distance:0,pinched:false};},
  onPanResponderMove:(e,g)=>{
   const touches=e.nativeEvent.touches;
   if(touches.length>=2){const a=touches[0]!,b=touches[1]!,d=Math.hypot(a.pageX-b.pageX,a.pageY-b.pageY);
    if(!initial.current.distance){initial.current.distance=d;initial.current.zoom=current.current.zoom;}
    initial.current.pinched=true;const z=Math.max(1,Math.min(3,initial.current.zoom*d/Math.max(1,initial.current.distance)));setZoom(z);if(z===1)setTranslation({x:0,y:0});
   }else if(current.current.zoom>1&&!initial.current.pinched){const bound=height*(current.current.zoom-1)/2;setTranslation({x:Math.max(-bound,Math.min(bound,initial.current.x+g.dx)),y:Math.max(-bound,Math.min(bound,initial.current.y+g.dy))});}
  },
  onPanResponderRelease:(_,g)=>{if(!initial.current.pinched&&current.current.zoom===1&&Math.abs(g.dx)>45&&Math.abs(g.dx)>Math.abs(g.dy)){if((g.dx<0)!==current.current.isRTL)current.current.next();else current.current.previous();}},
 })).current;
 const label=zoom>1?(language==="fa-AF"?"اندازه اصلی":language==="ps-AF"?"اصلي اندازه":"Reset zoom"):(language==="fa-AF"?"بزرگنمایی":language==="ps-AF"?"لویول":"Zoom in");
 return <View style={{gap:4}}><View {...responder.panHandlers} style={{width:"100%",height,overflow:"hidden"}}><Image source={{uri}} resizeMode="contain" style={{width:"100%",height,transform:[{translateX:translation.x},{translateY:translation.y},{scale:zoom}]}}/></View><Button variant="ghost" label={label} onPress={()=>{setZoom(v=>v>1?1:2);setTranslation({x:0,y:0});}}/></View>;
}

import type { NearbyVenueDto } from "@leaguekick/contracts";
import { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { resolveMediaImageUrl } from "../../lib/api";
import {useMapScrollIsolation} from "../ui/ScrollInteractionContext";

type Point={latitude:number;longitude:number};
type Props={
  position:Point;
  venues:NearbyVenueDto[];
  onSelect:(id:string)=>void;
  onFailed:()=>void;
  onReady:()=>void;
  /** Directory map can plot more filtered venues; Nearby retains its ten-pin limit. */
  maxPins?:number;showOrigin?:boolean;
};

function safeMapImageUrl(value:string|null){return value&&/^https?:\/\//i.test(value)?value:null;}

function createNearbyMapHtml(position:Point,venues:NearbyVenueDto[],maxPins=10,showOrigin=true):string{
  // Only serializable, bounded location data is passed to the embedded map.
  // Escape HTML-breaking characters so venue names never become executable script.
  const payload=JSON.stringify({
    position,showOrigin,
    venues:venues.slice(0,Math.min(25,Math.max(1,maxPins))).map(v=>({
      id:v.id,name:v.name,latitude:v.latitude,longitude:v.longitude,
      imageUrl:safeMapImageUrl(resolveMediaImageUrl(v.imageUrl)),
    })),
  }).replace(/</g,"\\u003c").replace(/>/g,"\\u003e").replace(/&/g,"\\u0026");

  return '<!doctype html><html lang="en"><head>'+
    '<meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"/>'+
    '<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>'+
    '<style>'+
    'html,body,#map{height:100%;width:100%;padding:0;margin:0;background:#e8eef6}'+
    '#map{position:absolute;inset:0}.leaflet-container{font-family:system-ui,Arial,sans-serif}'+
    '.leaflet-control-attribution{font-size:10px!important}'+
    '.venue-pin{background:none;border:0}'+
    '.venue-bubble{width:110px;min-height:56px;box-sizing:border-box;background:white;border:2px solid #145BD5;box-shadow:0 3px 9px rgba(20,35,64,.18);border-radius:12px;padding:4px;display:flex;align-items:center;gap:5px}'+
    '.venue-bubble img,.venue-fallback{flex:0 0 34px;width:34px;height:34px;object-fit:cover;border-radius:7px;background:#E5EEFF;display:flex;align-items:center;justify-content:center}'+
    '.venue-label{font-size:11px;line-height:13px;font-weight:700;color:#14233c;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}'+
    '.venue-group{box-sizing:border-box;width:44px;height:44px;border:3px solid white;border-radius:22px;background:#145BD5;color:white;font-size:17px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px #14233c55}'+
    '.venue-group-list{max-height:210px;overflow:auto;display:flex;flex-direction:column;gap:6px}'+
    '.venue-group-list button{min-height:44px;text-align:start;background:#f1f5fb;color:#14233c;border:1px solid #d3dfec;border-radius:7px;padding:6px 10px;font:inherit;cursor:pointer;overflow-wrap:anywhere}'+
    '.venue-bubble:after{content:"";position:absolute;left:49px;bottom:-9px;border-left:8px solid transparent;border-right:8px solid transparent;border-top:9px solid #145BD5}'+
    '</style></head><body><div id="map" role="application" aria-label="Nearby futsal venue map"></div>'+
    '<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>'+
    '<script>(function(){'+
    'var model='+payload+';'+
    'function send(type,id){if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(JSON.stringify({type:type,id:id||null}));}'+
    'if(!window.L){send("error");return;}'+
    'try{'+
    'var origin=[model.position.latitude,model.position.longitude];'+
    'var map=L.map("map",{zoomControl:true,attributionControl:true}).setView(origin,12);'+
    'var layer=L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"&copy; OpenStreetMap contributors"}).addTo(map);'+
    'var loaded=false;layer.on("tileload",function(){if(!loaded){loaded=true;send("ready");}});'+
    'setTimeout(function(){if(!loaded)send("error");},12000);'+
    'var features=[];if(model.showOrigin)features.push(L.circleMarker(origin,{radius:9,fillColor:"#145BD5",color:"white",weight:3,fillOpacity:1}).addTo(map));'+
    
    'var pins=L.layerGroup().addTo(map);'+
    'model.venues.forEach(function(v){features.push(L.latLng(v.latitude,v.longitude));});'+
    'function renderPins(){pins.clearLayers();var groups=[];'+
    'model.venues.forEach(function(v){var p=map.latLngToLayerPoint([v.latitude,v.longitude]);var hits=groups.filter(function(g){return g.some(function(m){return Math.abs(m.p.x-p.x)<116&&Math.abs(m.p.y-p.y)<68;});});var merged=[{v:v,p:p}];hits.forEach(function(g){merged=merged.concat(g);groups.splice(groups.indexOf(g),1);});groups.push(merged);});'+
    'groups.forEach(function(group){var venue=group[0].v;'+
    'if(group.length>1){var list=document.createElement("div");list.className="venue-group-list";'+
    'group.forEach(function(item){var button=document.createElement("button");button.type="button";button.dir="auto";button.textContent=item.v.name;button.addEventListener("click",function(){send("select",item.v.id);map.closePopup();});list.appendChild(button);});'+
    'var count=document.createElement("div");count.className="venue-group";count.textContent=String(group.length);'+
    'L.marker([venue.latitude,venue.longitude],{title:group.map(function(m){return m.v.name;}).join(", "),icon:L.divIcon({html:count.outerHTML,className:"venue-pin",iconSize:[44,44],iconAnchor:[22,22]})}).addTo(pins).bindPopup(list,{maxWidth:220});return;}'+
    'var bubble=document.createElement("div");bubble.className="venue-bubble";'+
    'if(venue.imageUrl){var photo=document.createElement("img");photo.loading="lazy";photo.src=venue.imageUrl;photo.alt="";bubble.appendChild(photo);}'+
    'else{var fallback=document.createElement("div");fallback.className="venue-fallback";fallback.textContent="⚽";bubble.appendChild(fallback);}'+
    'var label=document.createElement("span");label.className="venue-label";label.textContent=venue.name;bubble.appendChild(label);'+
    'var marker=L.marker([venue.latitude,venue.longitude],{title:venue.name,icon:L.divIcon({html:bubble.outerHTML,className:"venue-pin",iconSize:[110,64],iconAnchor:[55,64]})}).addTo(pins);'+
    'marker.on("click",function(){send("select",venue.id);});'+
    '});}'+
    'if(features.length>1)map.fitBounds(L.latLngBounds(features.map(function(f){return f.getLatLng?f.getLatLng():f;})).pad(.25),{maxZoom:14});'+
    'renderPins();map.on("zoomend",renderPins);'+
    'setTimeout(function(){map.invalidateSize();},300);'+
    '}catch(error){send("error");}'+
    '})();</script></body></html>';
}

export function NearbyVenuesMap({position,venues,onSelect,onFailed,onReady,maxPins=10,showOrigin=true}:Props){
  const gesture=useMapScrollIsolation();
  const html=useMemo(()=>createNearbyMapHtml(position,venues,maxPins,showOrigin),
    [position.latitude,position.longitude,venues,maxPins,showOrigin]);
  const source=useMemo(()=>({html}),[html]);
  function receive(event:WebViewMessageEvent){
    try{
      const message:unknown=JSON.parse(event.nativeEvent.data);
      if(!message||typeof message!=="object")return;
      const data=message as {type?:string;id?:string};
      if(data.type==="ready")onReady();
      if(data.type==="error"){gesture.release();onFailed();}
      if(data.type==="select"&&data.id&&venues.slice(0,Math.min(25,Math.max(1,maxPins))).some(venue=>venue.id===data.id))onSelect(data.id);
    }catch{}
  }
  return <View testID="nearby-venues-map" style={styles.root} collapsable={false} {...gesture.touchHandlers}>
    <WebView
      style={styles.web}
      source={source}
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={request=>request.url==="about:blank"||request.url.startsWith("data:text/html")}
      allowFileAccess={false}
      mixedContentMode="never"
      javaScriptEnabled
      domStorageEnabled={false}
      cacheEnabled
      nestedScrollEnabled
      onMessage={receive}
      onError={()=>{gesture.release();onFailed();}}
      onRenderProcessGone={()=>{gesture.release();onFailed();}}
      onContentProcessDidTerminate={()=>{gesture.release();onFailed();}}
      allowsBackForwardNavigationGestures={false}
      setSupportMultipleWindows={false}
    />
  </View>;
}

const styles=StyleSheet.create({
  root:{width:"100%",height:420,borderRadius:14,overflow:"hidden",backgroundColor:"#E8EEF6"},
  web:{flex:1,backgroundColor:"#E8EEF6"},
});

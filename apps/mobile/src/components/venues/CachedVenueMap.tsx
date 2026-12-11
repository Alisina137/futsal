import {useEffect,useState} from "react";
import {View} from "react-native";
import {NearbyVenuesMap} from "./VenueDiscoveryMap";
import {cachedVenuePins} from "../../lib/offline-venue-pins";
import {KABUL_CENTER} from "../../lib/offline-map-model";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import type {NearbyVenueDto} from "@leaguekick/contracts";
export function CachedVenueMap({province}:{province:string}){
 const {t}=useLocale();const [pins,setPins]=useState<NearbyVenueDto[]>([]),[selected,setSelected]=useState<string|null>(null),[failed,setFailed]=useState(false);
 useEffect(()=>{let active=true;setSelected(null);void cachedVenuePins(undefined,province).then(r=>{if(active)setPins(r.venues);});return()=>{active=false;};},[province]);
 const center=pins[0]?{latitude:pins[0].latitude,longitude:pins[0].longitude}:KABUL_CENTER;
 return <View style={{gap:8}}><AppText variant="caption" muted>{t("offlineMaps.cachedPins")}</AppText><NearbyVenuesMap position={center} venues={pins} showOrigin={false} maxPins={25} onSelect={setSelected} onReady={()=>setFailed(false)} onFailed={()=>setFailed(true)}/>{selected?<AppText weight="semibold">{pins.find(v=>v.id===selected)?.name}</AppText>:null}{failed?<AppText muted>{t("booking.nearbyMapUnavailable")}</AppText>:null}</View>;
}

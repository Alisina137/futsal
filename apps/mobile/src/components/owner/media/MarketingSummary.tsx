import {useCallback,useRef,useState} from "react";
import {useFocusEffect} from "expo-router";
import type {OwnerMarketingSummary} from "@leaguekick/contracts";
import {useAuth} from "../../../providers/AuthProvider";
import {useLocale} from "../../../providers/LocaleProvider";
import {useNetwork} from "../../../providers/NetworkProvider";
import {ownerApi} from "../../../lib/api";
import {phase30Text} from "../../../lib/phase30-marketing-text";
import {AppText} from "../../ui/AppText";
import {Button} from "../../ui/Button";
import {Card} from "../../ui/Card";
export function MarketingSummary(){
 const {session}=useAuth();const token=session?.accessToken;const {language,t}=useLocale();const c=phase30Text[language];
 const {isOnline,reconnectVersion,apiReconnectVersion}=useNetwork();
 const [data,setData]=useState<{token:string;value:OwnerMarketingSummary}|null>(null);const [busy,setBusy]=useState(false);
 const gen=useRef(0);const load=useCallback(async()=>{const id=++gen.current;setData(null);if(!token||!isOnline){setBusy(false);return;}setBusy(true);
  try{const value=await ownerApi.marketingSummary(token);if(id===gen.current)setData({token,value});}catch{}finally{if(id===gen.current)setBusy(false);}
 },[token,isOnline]);
 useFocusEffect(useCallback(()=>{void load();return()=>{gen.current++;};},[load,reconnectVersion,apiReconnectVersion]));
 const v=data?.token===token&&isOnline?data?.value:null;const n=new Intl.NumberFormat(language);
 return <Card testID="phase30-marketing-summary"><AppText variant="bodyLarge" weight="bold">{c.summary}</AppText>
 {v?<>{([[c.followers,v.followers],[c.likes,v.likes],[c.comments,v.comments],[c.published,v.publishedPosts],[c.actions,v.pendingActions],[c.offers,v.activePromotions],[c.booked,v.bookedClosures],[c.expired,v.expiredPromotions],[c.other,v.otherClosedPromotions]] as const).map(([label,value])=><AppText key={label}>{label}: {n.format(value)}</AppText>)}<AppText variant="caption" muted>{c.note}</AppText></>:<AppText muted>{c.unavailable}</AppText>}
 <Button label={t("common.retry")} variant="secondary" loading={busy} onPress={()=>void load()}/>
 </Card>;
}

import {useCallback,useRef,useState} from "react";
import {router,useFocusEffect} from "expo-router";
import {AppState,View,StyleSheet} from "react-native";
import {colors,spacing} from "@leaguekick/design-tokens";
import type {OwnerCustomerDirectory,OwnerCustomerDetail,OwnerCustomerKind,OwnerCustomerQuery,OwnerCustomerRow,OwnerCustomerSegment} from "@leaguekick/contracts";
import {ownerApi} from "../../../src/lib/api";
import {phase32Text} from "../../../src/lib/phase32-customer-text";
import {useAuth} from "../../../src/providers/AuthProvider";
import {useLocale} from "../../../src/providers/LocaleProvider";
import {useNetwork} from "../../../src/providers/NetworkProvider";
import {AppText} from "../../../src/components/ui/AppText";
import {Screen} from "../../../src/components/ui/Screen";
import {Card} from "../../../src/components/ui/Card";
import {Button} from "../../../src/components/ui/Button";
import {TextField} from "../../../src/components/ui/TextField";
import {DataLoadingState} from "../../../src/components/ui/DataLoadingState";
import {formatCompetitionDateTime} from "../../../src/lib/date-time";

const segments:OwnerCustomerSegment[]=["NEW","REPEAT","LOYAL","AT_RISK","LAPSED","PROSPECTIVE","MANUAL"];
const initial:OwnerCustomerQuery={page:1,pageSize:15,q:"",sort:"recent"};
export default function OwnerCustomersScreen(){const {session}=useAuth();return <CustomerContent key={session?.user.id??"anonymous"}/>;}
function CustomerContent(){
 const {session}=useAuth(),{language,isRTL,t}=useLocale(),{isOnline,reconnectVersion,apiReconnectVersion}=useNetwork();
 const token=session?.accessToken,c=phase32Text[language],number=new Intl.NumberFormat(language);
 const [query,setQuery]=useState<OwnerCustomerQuery>(initial),[search,setSearch]=useState("");
 const [selected,setSelected]=useState<{kind:OwnerCustomerKind;id:string}|null>(null),[historyPage,setHistoryPage]=useState(1);
 const [directory,setDirectory]=useState<{token:string;key:string;data:OwnerCustomerDirectory}|null>(null),[detail,setDetail]=useState<{token:string;key:string;data:OwnerCustomerDetail}|null>(null);
 const [busy,setBusy]=useState(true),[error,setError]=useState(false);
 const generation=useRef(0),actor=useRef(token);actor.current=token;
 const key=JSON.stringify([query,selected,historyPage]),activeKey=useRef(key);activeKey.current=key;
 const list=directory?.token===token&&directory?.key===key&&isOnline?directory?.data:null;
 const profile=detail?.token===token&&detail?.key===key&&isOnline?detail?.data:null;
 const load=useCallback(async()=>{
   const seq=++generation.current;setDirectory(null);setDetail(null);setError(false);
   if(!token||!isOnline){setBusy(false);return;}setBusy(true);
   const current=()=>seq===generation.current&&actor.current===token&&activeKey.current===key;
   try{
     const status=await ownerApi.getStatus(token);if(!current())return;
     if(!status.venue)throw Error("VENUE_REQUIRED");
     if(selected){const data=await ownerApi.customer(token,selected.kind,selected.id,historyPage);if(!current())return;
       if(data.venueId!==status.venue.id||data.customer.id!==selected.id||data.customer.kind!==selected.kind||data.page!==historyPage)throw Error("CUSTOMER_SCOPE_MISMATCH");
       setDetail({token,key,data});
     }else{const data=await ownerApi.customers(token,query);if(!current())return;
       if(data.venueId!==status.venue.id||data.page!==query.page||data.pageSize!==query.pageSize)throw Error("CUSTOMER_SCOPE_MISMATCH");
       setDirectory({token,key,data});}
   }catch{if(current())setError(true);}finally{if(current())setBusy(false);}
 },[token,isOnline,key,query,selected,historyPage]);
 useFocusEffect(useCallback(()=>{void load();const sub=AppState.addEventListener("change",state=>{if(state==="active")void load();});return()=>{generation.current++;sub.remove();};},[load,reconnectVersion,apiReconnectVersion]));
 const date=(d:string|null)=>d?formatCompetitionDateTime(d,language):"—";
 const stat=(label:string,value:string|number)=><View key={label} style={styles.stat}><AppText variant="caption" muted>{label}</AppText><AppText weight="bold">{typeof value==="number"?number.format(value):value}</AppText></View>;
 const metrics=(r:OwnerCustomerRow)=><View style={styles.grid}>{stat(c.bookings,r.bookingCount)}{stat(c.qualifying,r.qualifyingCount)}{stat(c.attended,r.attendedCount)}{stat(c.upcoming,r.upcomingCount)}{stat(c.pending,r.pendingCount)}{stat(c.cancelled,r.cancelledCount)}{stat(c.noShow,r.noShowCount)}{stat(c.value,number.format(r.bookingValueAfn)+" AFN")}</View>;
 const row=(r:OwnerCustomerRow)=><Card key={r.kind+":"+r.id} style={styles.stack}><AppText weight="bold" variant="bodyLarge">{r.name??c.noName}</AppText><AppText weight="semibold" style={{color:colors.primary}}>{c[r.segment]}</AppText><View style={styles.grid}>{stat(c.qualifying,r.qualifyingCount)}{stat(c.upcoming,r.upcomingCount)}</View><AppText variant="caption" muted>{c.last}: {date(r.lastQualifyingAt)}</AppText><Button label={c.detail} variant="secondary" onPress={()=>{setSelected({kind:r.kind,id:r.id});setHistoryPage(1);}}/></Card>;
 const setSegment=(segment?:OwnerCustomerSegment)=>setQuery(q=>{const {segment:_,...rest}=q;return {...rest,page:1,...(segment?{segment}:{})};});
 const pagination=(page:number,more:boolean,setPage:(p:number)=>void)=><View style={[styles.row,{flexDirection:isRTL?"row-reverse":"row"}]}><Button label={c.prev} variant="secondary" disabled={page<=1||busy} onPress={()=>setPage(page-1)}/><AppText muted>{c.page} {number.format(page)}</AppText><Button label={c.nextPage} variant="secondary" disabled={!more||busy||page>=1000} onPress={()=>setPage(page+1)}/></View>;
 return <Screen embedded refreshing={busy&&Boolean(list||profile)} onRefresh={()=>void load()}>
   <View testID="owner-phase32-customers" style={styles.stack}><AppText variant="title" weight="bold">{c.title}</AppText><AppText muted>{c.intro}</AppText>
   <Button label={selected?c.back:t("owner.dashboardNav.bookings")} variant="secondary" onPress={()=>selected?(setSelected(null),setHistoryPage(1)):router.replace("/owner/bookings")}/>
   {!isOnline?<Card><AppText muted>{c.offline}</AppText></Card>:null}
   {error?<Card style={styles.stack}><AppText style={{color:colors.danger}}>{c.error}</AppText><Button label={t("common.retry")} onPress={()=>void load()}/></Card>:null}
   {selected?<>
     {profile?<><Card style={styles.stack}><AppText variant="title" weight="bold">{profile.customer.name??c.noName}</AppText><AppText weight="semibold" style={{color:colors.primary}}>{c[profile.customer.segment]}</AppText>{metrics(profile.customer)}<AppText>{c.last}: {date(profile.customer.lastQualifyingAt)}</AppText><AppText>{c.next}: {date(profile.customer.nextBookingAt)}</AppText><AppText variant="caption" muted>{c.asOf}: {date(profile.generatedAt)}</AppText></Card>
     <AppText weight="bold" variant="bodyLarge">{c.history} · {number.format(profile.total)}</AppText>
     {profile.history.map(h=><Card key={h.id} style={styles.stack}><AppText weight="bold">{h.areaName}</AppText><AppText>{date(h.startsAt)} — {date(h.endsAt)}</AppText><AppText>{c[h.status]} · {h.source==="ONLINE"?c.ONLINE:c.MANUAL_SOURCE}</AppText><AppText muted>{c[h.attendance]}</AppText><AppText>{number.format(h.priceAfn)} AFN</AppText></Card>)}
     {pagination(profile.page,profile.hasMore,setHistoryPage)}</>:null}
   </>:<>
     {list?<Card style={styles.stack}><View style={styles.grid}>{stat(c.accounts,list.summary.accounts)}{stat(c.manual,list.summary.manualRecords)}{stat(c.repeat,list.summary.repeatAccounts)}{stat(c.loyal,list.summary.loyalAccounts)}{stat(c.risk,list.summary.atRiskAccounts)}{stat(c.lapsed,list.summary.lapsedAccounts)}{stat(c.upcoming,list.summary.upcomingAccounts)}{stat(c.repeatRate,list.summary.qualifyingAccounts?number.format(Math.round(100*list.summary.repeatAccounts/list.summary.qualifyingAccounts))+"%":"—")}</View><AppText variant="caption" muted>{c.repeatHint}</AppText><AppText variant="caption" muted>{c.asOf}: {date(list.generatedAt)}</AppText></Card>:null}
     <Card style={styles.stack}><TextField label={c.search} value={search} onChangeText={setSearch} maxLength={100}/><Button label={c.search} onPress={()=>setQuery(q=>({...q,page:1,q:search.trim()}))}/><View style={[styles.chips,{flexDirection:isRTL?"row-reverse":"row"}]}><Button label={c.all} variant={!query.segment?"primary":"secondary"} onPress={()=>setSegment()}/>{segments.map(s=><Button key={s} label={c[s]} variant={query.segment===s?"primary":"secondary"} onPress={()=>setSegment(s)}/>)}</View><View style={[styles.chips,{flexDirection:isRTL?"row-reverse":"row"}]}>{(["recent","loyalty","retention"] as const).map(s=><Button key={s} label={c[s]} variant={query.sort===s?"primary":"secondary"} onPress={()=>setQuery(q=>({...q,sort:s,page:1}))}/>)}</View></Card>
     {list?<><AppText variant="bodyLarge" weight="bold">{c.open} · {number.format(list.total)}</AppText>{list.items.length?list.items.map(row):<Card><AppText muted>{c.noResults}</AppText></Card>}{pagination(list.page,list.hasMore,p=>setQuery(q=>({...q,page:p})))}</>:null}
   </>}
   {busy&&isOnline?<DataLoadingState variant="list" minHeight={180}/>:null}
   <Card style={styles.stack}><AppText weight="bold">{c.retention}</AppText><AppText muted>{c.retentionHint}</AppText><Button label={c.promotion} variant="secondary" onPress={()=>router.push("/owner/promotions")}/></Card>
   <Card style={styles.stack}><AppText variant="caption" muted>{c.definitions}</AppText><AppText variant="caption" muted>{c.privacy}</AppText></Card>
   </View>
 </Screen>;
}
const styles=StyleSheet.create({stack:{gap:spacing.md},grid:{flexDirection:"row",flexWrap:"wrap",gap:spacing.sm},stat:{flexBasis:"45%",flexGrow:1,gap:spacing.xs},chips:{flexWrap:"wrap",gap:spacing.xs},row:{alignItems:"center",justifyContent:"space-between",gap:spacing.xs}});

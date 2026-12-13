import {useNavigationViewState} from "../../src/hooks/useNavigationViewState";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {colors,spacing} from "@leaguekick/design-tokens";
import {router} from "expo-router";
import {useEffect,useRef,useState} from "react";
import {View} from "react-native";
import {venueApi,teamApi,competitionApi} from "../../src/lib/api";
import {getApiReadSnapshot} from "../../src/lib/api-cache";
import {groupCText} from "../../src/lib/group-c-text";
import {recentSearchKey,recentSearches,rememberSearch} from "../../src/lib/discovery-preferences";
import {useAuth} from "../../src/providers/AuthProvider";
import {useLocale} from "../../src/providers/LocaleProvider";
import {AppText} from "../../src/components/ui/AppText";
import {Button} from "../../src/components/ui/Button";
import {Card} from "../../src/components/ui/Card";
import {TextField} from "../../src/components/ui/TextField";
import {Screen} from "../../src/components/ui/Screen";
import {DataLoadingState} from "../../src/components/ui/DataLoadingState";
import {FeedbackPanel} from "../../src/components/ui/FeedbackPanel";
import {SectionHeader} from "../../src/components/ui/SectionHeader";
type Kind="venues"|"teams"|"competitions";
type Result={id:string;name:string;detail:string};
const kinds:Kind[]=["venues","teams","competitions"];
type VenueSearchResult=Awaited<ReturnType<typeof venueApi.list>>;
function venueResults(r:VenueSearchResult):Result[]{return r.venues.slice(0,12).map(x=>({id:x.id,name:x.name,detail:[x.city,x.province].filter(Boolean).join(" · ")}));}
function warmVenues(q:string):Partial<Record<Kind,Result[]>>{
 if(!q)return {};
 const snapshot=getApiReadSnapshot<VenueSearchResult>("/api/v1/venues?"+new URLSearchParams({q}).toString());
 return snapshot?.fresh?{venues:venueResults(snapshot.value)}:{};
}
export default function SearchScreen(){
 const {session}=useAuth();
 return session&&!session.user.roles.includes("PLATFORM_ADMIN")?<SearchExperience key={session.accessToken} token={session.accessToken} userId={session.user.id}/>:null;
}
function SearchExperience({token,userId}:{token:string;userId:string}){
 const {t,language,isRTL}=useLocale(),copy=groupCText[language];
 const [query,setQuery]=useNavigationViewState("/search","query",""),[submitted,setSubmitted]=useNavigationViewState("/search","submitted","");
 const [recent,setRecent]=useState<string[]>([]),[loading,setLoading]=useState(Boolean(submitted));
 const [results,setResults]=useState<Partial<Record<Kind,Result[]>>>(()=>warmVenues(submitted));
 const [failed,setFailed]=useState<Kind[]>([]);
 const generation=useRef(0),recentRef=useRef<string[]>([]),recentRevision=useRef(0);
 const writes=useRef(Promise.resolve());
 const persist=(next:string[])=>{recentRef.current=next;setRecent(next);recentRevision.current++;const pending=writes.current.then(()=>AsyncStorage.setItem(recentSearchKey(userId),JSON.stringify(next)));writes.current=pending.catch(()=>undefined);};
 useEffect(()=>{let active=true;const revision=recentRevision.current;void AsyncStorage.getItem(recentSearchKey(userId)).then(raw=>{if(active&&revision===recentRevision.current){recentRef.current=recentSearches(raw);setRecent(recentRef.current);}}).catch(()=>undefined);return()=>{active=false;generation.current++;};},[userId]);
 const label=(kind:Kind)=>t(kind==="venues"?"booking.venuesTitle":kind==="teams"?"teams.title":"competition.title");
 async function run(input:string,remember=true){
  const q=input.trim().slice(0,120);if(!q)return;
  const request=++generation.current;setQuery(q);setSubmitted(q);setLoading(true);setResults(warmVenues(q));setFailed([]);
  if(remember)persist(rememberSearch(recentRef.current,q));
  const jobs:Promise<Result[]>[]=[
   venueApi.list({q}).then(venueResults),
   teamApi.discover(token,{q,province:"",city:"",district:"",sort:"recommended",scope:"all",page:1,limit:12}).then(r=>r.teams.map(x=>({id:x.id,name:x.name,detail:[x.city,x.province].filter(Boolean).join(" · ")}))),
   competitionApi.discover({q,province:"",city:"",fee:"any",sort:"recommended",scope:"all",phase:"all",page:1,limit:12}).then(r=>r.competitions.map(x=>({id:x.id,name:x.name,detail:x.venueName}))),
  ];
  const settled=await Promise.allSettled(jobs);if(request!==generation.current)return;
  const next:Partial<Record<Kind,Result[]>>={},errors:Kind[]=[];
  settled.forEach((item,i)=>{const kind=kinds[i];if(!kind)return;if(item.status==="fulfilled")next[kind]=item.value;else errors.push(kind);});
  setResults(next);setFailed(errors);setLoading(false);
 }
 const initialSearch=useRef(submitted);
 useEffect(()=>{if(initialSearch.current){const q=initialSearch.current;initialSearch.current="";void run(q,false);}},[]);
 function open(kind:Kind,id:string){
  if(kind==="venues")router.push({pathname:"/venues/[venueId]",params:{venueId:id}});
  else if(kind==="teams")router.push({pathname:"/teams/[teamId]",params:{teamId:id}});
  else router.push({pathname:"/competitions/[competitionId]",params:{competitionId:id}});
 }
 return <Screen showHeader>
  <SectionHeader level="page" title={copy.search} description={copy.searchHint}/>
  <TextField label={copy.searchPlaceholder} value={query} maxLength={120} onChangeText={setQuery} returnKeyType="search" onSubmitEditing={()=>void run(query)}/>
  <Button label={copy.search} disabled={!query.trim()} onPress={()=>void run(query)}/>
  {!submitted&&recent.length>0?<Card><SectionHeader title={copy.recent}/><View style={{flexDirection:isRTL?"row-reverse":"row",flexWrap:"wrap",gap:spacing.sm}}>{recent.map(q=><Button key={q} variant="secondary" label={q} onPress={()=>void run(q)}/>)}</View><Button variant="ghost" label={copy.clearRecent} onPress={()=>persist([])}/></Card>:null}
  {loading?<DataLoadingState variant="list"/>:null}
  {submitted?<><AppText muted>{submitted}</AppText>{failed.length>0?<FeedbackPanel compact tone="error" title={copy.partial} action={{label:t("common.retry"),onPress:()=>void run(submitted)}}/>:null}
  {kinds.filter(kind=>!loading||kind==="venues"&&results.venues!==undefined).map(kind=><Card key={kind}>
   <SectionHeader title={label(kind)}/>
   {failed.includes(kind)?<AppText muted>{copy.partial}</AppText>:results[kind]?.length?results[kind]?.map(item=><View key={item.id} style={{gap:spacing.xs,borderBottomWidth:1,borderBottomColor:colors.border,paddingBottom:spacing.sm}}><Button label={item.name} variant="ghost" onPress={()=>open(kind,item.id)}/>{item.detail?<AppText muted variant="caption">{item.detail}</AppText>:null}</View>):<AppText muted>{copy.noResults}</AppText>}
   <Button variant="secondary" label={label(kind)} onPress={()=>router.push(("/"+kind) as never)}/>
  </Card>)}</>:null}
 </Screen>;
}

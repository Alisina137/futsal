import {smartBack} from "../../../../src/lib/smart-back";
import {useSmartBackGuard} from "../../../../src/hooks/useSmartBackGuard";
import { colors, spacing } from "@leaguekick/design-tokens";
import type { AvailabilitySlotDto } from "@leaguekick/contracts";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, Switch, View } from "react-native";
import { ApiRequestError, ownerApi, venueApi } from "../../../../src/lib/api";
import { AppText } from "../../../../src/components/ui/AppText";
import { Button } from "../../../../src/components/ui/Button";
import { Card } from "../../../../src/components/ui/Card";
import { DataLoadingState } from "../../../../src/components/ui/DataLoadingState";
import { Screen } from "../../../../src/components/ui/Screen";
import { TextField } from "../../../../src/components/ui/TextField";
import { useAuth } from "../../../../src/providers/AuthProvider";
import { useLocale } from "../../../../src/providers/LocaleProvider";
import {useNetwork} from "../../../../src/providers/NetworkProvider";
import {phase30Text} from "../../../../src/lib/phase30-marketing-text";
import {normalizeLocalizedDigits,validTimetablePrice} from "../../../../src/lib/timetable-editor";
import {formatCompetitionDateTime} from "../../../../src/lib/date-time";

function todayKabul(){
  return new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kabul",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
}

export default function CreatePromotionScreen(){const {session}=useAuth();return <PromotionContent key={session?.user.id??"anonymous"}/>;}
function PromotionContent(){
  const params=useLocalSearchParams<{areaId?:string;date?:string;start?:string}>();
  const {session}=useAuth();
  const {t,language}=useLocale();const c=phase30Text[language];
  const {isOnline,reconnectVersion,apiReconnectVersion}=useNetwork();
  const token=session?.accessToken;const actor=useRef(token);actor.current=token;
  const liveInput=useRef("");
  const generation=useRef(0);const lock=useRef(false);
  const [loadedKey,setLoadedKey]=useState("");
  const [date,setDate]=useState(typeof params.date==="string"?params.date:todayKabul());
  const [slots,setSlots]=useState<AvailabilitySlotDto[]>([]);
  const [selected,setSelected]=useState<AvailabilitySlotDto|null>(null);
  const [title,setTitle]=useState("");
  const [price,setPrice]=useState("");
  const [note,setNote]=useState("");
  const [notifyFollowers,setNotifyFollowers]=useState(true);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null);

  const load=useCallback(async()=>{
    const id=++generation.current;setLoadedKey("");setSlots([]);setSelected(null);
    if(!session||!isOnline){setLoading(false);return;}
    setLoading(true);setError(null);
    try{
      const status=await ownerApi.getStatus(session.accessToken);
      if(!status.venue)throw new Error("VENUE_REQUIRED");
      const response=await venueApi.availabilityLive(status.venue.id,date);
      if(id!==generation.current||actor.current!==session.accessToken)return;
      if(response.date!==date||response.venue.id!==status.venue.id)throw Error("SLOT_SCOPE_MISMATCH");
      const nextSlots=response.slots.filter((slot)=>!slot.promotionId&&Date.parse(slot.startsAt)>Date.now());
      setLoadedKey(JSON.stringify([session.accessToken,date]));
      setSlots(nextSlots);
      const requestedArea=typeof params.areaId==="string"?params.areaId:"";
      const requestedStart=typeof params.start==="string"?params.start:"";
      const preferred=nextSlots.find((slot)=>
        slot.areaId===requestedArea
        &&(!requestedStart||new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kabul",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(slot.startsAt))===requestedStart)
      );
      if(preferred){
        setSelected(preferred);
        setTitle((current)=>current.trim()?current:t("ownerMarketing.defaultPromotionTitle"));
      }
    }catch(cause){
      if(id!==generation.current||actor.current!==session.accessToken)return;
      if(cause instanceof ApiRequestError&&cause.code==="VENUE_NOT_BOOKABLE")setError(t("ownerMarketing.entitlementRequired"));
      else setError(t("ownerMarketing.loadSlotsError"));
      setSlots([]);
    }finally{if(id===generation.current)setLoading(false);}
  },[date,params.areaId,params.start,session,t,isOnline]);

  useEffect(()=>{void load();return()=>{generation.current++;};},[load,reconnectVersion,apiReconnectVersion]);

  const live=loadedKey===JSON.stringify([token,date])&&isOnline;
  const discountedPrice=Number(normalizeLocalizedDigits(price));
  const validPrice=selected!==null&&validTimetablePrice(price)&&discountedPrice<selected.priceAfn;
  const canSubmit=Boolean(live&&selected&&Date.parse(selected.startsAt)>Date.now()&&title.trim().length>=2&&validPrice&&!busy);

  const fingerprint=JSON.stringify([token,date,live,selected?.startsAt,selected?.endsAt,selected?.priceAfn,price,title,note,notifyFollowers]);liveInput.current=fingerprint;
  async function submit(){
    if(!session||!selected||!canSubmit||lock.current||actor.current!==session.accessToken||liveInput.current!==fingerprint)return;
    lock.current=true;setBusy(true);setError(null);
    try{
      await ownerApi.createPromotion(session.accessToken,{
        areaId:selected.areaId,
        startsAt:selected.startsAt,
        discountedPriceAfn:discountedPrice,
        expectedOriginalPriceAfn:selected.priceAfn,expectedEndsAt:selected.endsAt,
        title:title.trim(),
        note,
        notifyFollowers,
      });
      if(actor.current===session.accessToken)router.replace("/owner/promotions");
    }catch(cause){
      if(actor.current!==session.accessToken)return;
      setLoadedKey("");setSelected(null);
      if(cause instanceof ApiRequestError&&cause.code==="PROMOTION_QUOTE_CHANGED")setError(c.quote);
      else if(cause instanceof ApiRequestError&&cause.code==="SLOT_UNAVAILABLE")setError(t("ownerMarketing.slotNoLongerAvailable"));
      else if(cause instanceof ApiRequestError&&cause.code==="PROMOTION_EXISTS")setError(t("ownerMarketing.promotionExists"));
      else if(cause instanceof ApiRequestError&&cause.code==="SUBSCRIPTION_REQUIRED")setError(t("ownerMarketing.entitlementRequired"));
      else setError(c.saving);
    }finally{lock.current=false;setBusy(false);}
  }

  const selectedLabel=useMemo(()=>selected?`${selected.priceAfn} AFN`:null,[selected]);

  useSmartBackGuard(!!(selected||title.trim()||price.trim()||note.trim()||!notifyFollowers),busy);
  if(loading)return <Screen embedded><DataLoadingState variant="form" minHeight={500}/></Screen>;

  return <Screen embedded>
    <AppText variant="title" weight="bold">{t("ownerMarketing.createPromotion")}</AppText>
    <AppText muted>{t("ownerMarketing.createPromotionBody")}</AppText>

    <TextField label={t("booking.date")} value={date} onChangeText={setDate} forceLtr hint="YYYY-MM-DD"/>
    <Button label={t("ownerMarketing.refreshSlots")} onPress={()=>void load()} loading={loading} variant="secondary"/>

    {!loading&&slots.length===0?<Card><AppText>{t("ownerMarketing.noPromotableSlots")}</AppText></Card>:null}
    {!isOnline?<AppText muted>{c.unavailable}</AppText>:null}
    {(live?slots:[]).map((slot)=><Pressable key={`${slot.areaId}-${slot.startsAt}`} onPress={()=>{
      setSelected(slot);
      if(!title.trim())setTitle(t("ownerMarketing.defaultPromotionTitle"));
    }}>
      <Card style={selected?.areaId===slot.areaId&&selected.startsAt===slot.startsAt?{borderColor:colors.primary,borderWidth:2}:undefined}>
        <AppText weight="bold" forceLtr>{slot.priceAfn} AFN</AppText>
        <AppText>{formatCompetitionDateTime(slot.startsAt,language)}</AppText>
      </Card>
    </Pressable>)}

    {selected?<Card style={{backgroundColor:colors.primarySoft}}>
      <AppText weight="bold">{t("ownerMarketing.selectedSlot")}</AppText>
      <AppText>{selectedLabel}</AppText>
      <AppText>{formatCompetitionDateTime(selected.startsAt,language)}</AppText>
    </Card>:null}

    <TextField label={t("ownerMarketing.promotionTitle")} value={title} onChangeText={setTitle}/>
    <TextField label={t("ownerMarketing.discountedPrice")} value={price} onChangeText={setPrice} keyboardType="number-pad" forceLtr hint={selected?`< ${selected.priceAfn} AFN`:""}/>
    {selected&&price.trim()&&!validPrice?<AppText style={{color:colors.danger}}>{t("ownerMarketing.discountValidation")}</AppText>:null}
    <TextField label={t("booking.noteOptional")} value={note} onChangeText={setNote} multiline/>

    <Card>
      <View style={{flexDirection:"row",justifyContent:"space-between",alignItems:"center",gap:spacing.md}}>
        <AppText style={{flex:1}}>{t("ownerMarketing.notifyFollowers")}</AppText>
        <Switch value={notifyFollowers} onValueChange={setNotifyFollowers}/>
      </View>
    </Card>

    {error?<Card><AppText style={{color:colors.danger}}>{error}</AppText></Card>:null}
    {selected&&live&&validPrice?<Card><AppText weight="bold">{c.review}</AppText><AppText>{c.original}: {selected.priceAfn} AFN</AppText><AppText>{c.final}: {discountedPrice} AFN</AppText><AppText>{c.discount}: {Math.round((1-discountedPrice/selected.priceAfn)*100)}%</AppText><AppText muted>{notifyFollowers?c.notify:c.noNotify}</AppText></Card>:null}
    <Button label={t("ownerMarketing.publishPromotion")} onPress={()=>{if(canSubmit&&selected)Alert.alert(c.review,`${title.trim()} · ${discountedPrice} AFN`,[{text:t("common.cancel"),style:"cancel"},{text:t("ownerMarketing.publishPromotion"),onPress:()=>void submit()}]);}} loading={busy} disabled={!canSubmit}/>
    <Button label={t("owner.back")} onPress={()=>smartBack()} variant="secondary"/>
  </Screen>;
}

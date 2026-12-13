import {useConfirmationToast} from "../../../src/providers/ConfirmationToastProvider";
import {useSmartBackGuard,useBackOverlay} from "../../../src/hooks/useSmartBackGuard";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, radius, spacing } from "@leaguekick/design-tokens";
import type { OwnerVenueSettingsDto,VenueAmenity } from "@leaguekick/contracts";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import {phase33Text} from "../../../src/lib/phase33-text";
import {useNetwork} from "../../../src/providers/NetworkProvider";
import { AppState, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { VenueGoogleMap } from "../../../src/components/owner/VenueGoogleMap";
import { VenueLocationWebMap } from "../../../src/components/owner/VenueLocationWebMap";
import { ApiRequestError, ownerApi } from "../../../src/lib/api";
import { AppText } from "../../../src/components/ui/AppText";
import { Button } from "../../../src/components/ui/Button";
import { Card } from "../../../src/components/ui/Card";
import { DataLoadingState } from "../../../src/components/ui/DataLoadingState";
import { Screen } from "../../../src/components/ui/Screen";
import { TextField } from "../../../src/components/ui/TextField";
import { useAuth } from "../../../src/providers/AuthProvider";
import { useLocale } from "../../../src/providers/LocaleProvider";
import { ownerVenueSettingsDirty } from "../../../src/lib/owner-venue-settings-draft";

const AMENITIES:VenueAmenity[]=[
  "LIGHTING","PARKING","CHANGING_ROOM","SHOWERS",
  "TOILETS","SEATING","DRINKING_WATER","EQUIPMENT_RENTAL",
];
type Section="GENERAL"|"BOOKING"|"COURT"|"ACCESS";
const sections:Section[]=["GENERAL","BOOKING","COURT","ACCESS"];
type MapPoint={latitude:number;longitude:number};

export default function VenueSettingsScreen(){const {session}=useAuth();return <VenueSettingsContent key={session?.user.id??"anonymous"}/>;}
function VenueSettingsContent(){
  const {session}=useAuth();
  const {t,isRTL,language}=useLocale();const c=phase33Text[language];
  const {isOnline,reconnectVersion,apiReconnectVersion}=useNetwork();
  const [fresh,setFresh]=useState(false),[reloadOpen,setReloadOpen]=useState(false),[reviewOpen,setReviewOpen]=useState(false);
  const [checkedAt,setCheckedAt]=useState<string|null>(null);const writeLock=useRef(false);
  const [locationPickerOpen,setLocationPickerOpen]=useState(false);
  const [savedAddressOpen,setSavedAddressOpen]=useState(false);
  const [savedAddressMapLoaded,setSavedAddressMapLoaded]=useState(false);
  const [savedAddressMapError,setSavedAddressMapError]=useState(false);
  const [savedAddressLinkError,setSavedAddressLinkError]=useState(false);
  const [draftMapPoint,setDraftMapPoint]=useState<MapPoint|null>(null);
  const [draftLatitude,setDraftLatitude]=useState("");
  const [draftLongitude,setDraftLongitude]=useState("");
  const [mapProvider,setMapProvider]=useState<"OSM"|"GOOGLE">("OSM");
  const [mapWebUnavailable,setMapWebUnavailable]=useState(false);
  const [mapWebReady,setMapWebReady]=useState(false);
  const token=session?.accessToken;
  const [record,setRecord]=useState<{token:string;value:OwnerVenueSettingsDto}|null>(null);
  const data=record&&record.token===token?record.value:null;
  const recordRef=useRef(record);recordRef.current=record;
  const generation=useRef(0);
  const loadedToken=useRef<string|null>(null);
  const dirtyRef=useRef(false);
  const draftSignature=useRef("");
  const currentToken=useRef(token);
  currentToken.current=token;
  const [confirmPause,setConfirmPause]=useState(false);
  const [section,setSection]=useState<Section>("GENERAL");
  const [loading,setLoading]=useState(true);
  const [savingToken,setSavingToken]=useState<string|null>(null);
  const saving=savingToken===token;
  const showConfirmation=useConfirmationToast();
  const saved=false;
  const setSaved=(value:boolean)=>{if(value)showConfirmation(t("venueSettings.saved"));};
  const [error,setError]=useState<string|null>(null);

  const [publicPhone,setPublicPhone]=useState("");
  const [whatsappPhone,setWhatsappPhone]=useState("");
  const [latitude,setLatitude]=useState("");
  const [longitude,setLongitude]=useState("");
  const [courtName,setCourtName]=useState("");
  const [duration,setDuration]=useState("90");
  const [basePrice,setBasePrice]=useState("0");
  const [bookingMode,setBookingMode]=useState<"INSTANT"|"APPROVAL">("INSTANT");
  const [onlineBookingEnabled,setOnlineBookingEnabled]=useState(true);
  const [noticeMinutes,setNoticeMinutes]=useState("0");
  const [advanceDays,setAdvanceDays]=useState("30");
  const [cancellationPolicy,setCancellationPolicy]=useState("");
  const [amenities,setAmenities]=useState<VenueAmenity[]>([]);
  const [houseRules,setHouseRules]=useState("");

  const hydrate=useCallback((next:OwnerVenueSettingsDto,actorToken:string)=>{
    setRecord({token:actorToken,value:next});
    setPublicPhone(next.publicPhone);
    setWhatsappPhone(next.whatsappPhone??"");
    setLatitude(next.latitude===null?"":String(next.latitude));
    setLongitude(next.longitude===null?"":String(next.longitude));
    setCourtName(next.court.name);
    setDuration(String(next.court.defaultSessionDurationMinutes));
    setBasePrice(String(next.court.basePriceAfn));
    setBookingMode(next.bookingMode);
    setOnlineBookingEnabled(next.onlineBookingEnabled);
    setNoticeMinutes(String(next.minimumBookingNoticeMinutes));
    setAdvanceDays(String(next.maximumAdvanceBookingDays));
    setCancellationPolicy(next.cancellationPolicy);
    setAmenities(next.amenities);
    setHouseRules(next.houseRules??"");
  },[]);

  const draft={
    publicPhone,whatsappPhone,latitude,longitude,courtName,duration,basePrice,
    bookingMode,onlineBookingEnabled,noticeMinutes,advanceDays,cancellationPolicy,
    amenities,houseRules,
  };
  const dirty=!!data&&ownerVenueSettingsDirty(data,draft);
  useSmartBackGuard(dirty,saving);
  useBackOverlay(confirmPause,()=>setConfirmPause(false));
  dirtyRef.current=dirty;
  draftSignature.current=JSON.stringify(draft);

  const load=useCallback(async(force=false)=>{
    if(!token||!isOnline){generation.current++;setFresh(false);setLoading(false);return;}
    if(writeLock.current)return;
    // Returning from timetable or subscription must never overwrite unsaved edits.
    const preserveDraft=loadedToken.current===token&&dirtyRef.current&&!force;
    const request=++generation.current;
    if(loadedToken.current!==token){setSaved(false);setConfirmPause(false);}
    setLoading(true);setFresh(false);setError(null);
    try{
      const status=await ownerApi.getStatus(token);
      if(request!==generation.current||currentToken.current!==token)return;
      const result=await ownerApi.settings(token);
      if(request!==generation.current||currentToken.current!==token)return;
      if(!status.venue||result.settings.venueId!==status.venue.id||!result.settings.revision)throw Error("SETTINGS_SCOPE_MISMATCH");
      if(preserveDraft){
        const previous=recordRef.current;
        if(previous?.token!==token||previous.value.revision!==result.settings.revision){setError(c.stale);return;}
        // The server revision is unchanged; keep the existing unsaved draft.
        setRecord({token,value:result.settings});
      }else hydrate(result.settings,token);
      setFresh(true);setCheckedAt(new Date().toISOString());
      loadedToken.current=token;
    }catch{
      if(request===generation.current&&currentToken.current===token)
        setError(t("venueSettings.loadError"));
    }finally{
      if(request===generation.current&&currentToken.current===token)setLoading(false);
    }
  },[hydrate,token,t,isOnline,c.stale]);

  useFocusEffect(useCallback(()=>{
    void load();
    const listener=AppState.addEventListener("change",state=>{if(state==="active")void load();});
    return ()=>{generation.current++;listener.remove();};
  },[load,reconnectVersion,apiReconnectVersion]));

  function discardDraft(){
    if(!data||!token)return;
    hydrate(data,token);
    setSaved(false);setError(null);
  }

  const numeric=useMemo(()=>({
    duration:Number(duration),
    basePrice:Number(basePrice),
    notice:Number(noticeMinutes),
    advance:Number(advanceDays),
    latitude:latitude.trim()===""?null:Number(latitude),
    longitude:longitude.trim()===""?null:Number(longitude),
  }),[advanceDays,basePrice,duration,latitude,longitude,noticeMinutes]);

  const savedMapCoordinate=useMemo(()=>{
    if(data?.latitude===null||data?.longitude===null||!data)return null;
    const latitudeValue=Number(data.latitude);
    const longitudeValue=Number(data.longitude);
    if(!Number.isFinite(latitudeValue)||!Number.isFinite(longitudeValue)||
      latitudeValue < -90||latitudeValue > 90||longitudeValue < -180||longitudeValue > 180)return null;
    return {latitude:latitudeValue,longitude:longitudeValue};
  },[data?.latitude,data?.longitude]);

  const mapCoordinate=useMemo(()=>{
    if(numeric.latitude===null||numeric.longitude===null)return null;
    if(!Number.isFinite(numeric.latitude)||!Number.isFinite(numeric.longitude))return null;
    return {latitude:numeric.latitude,longitude:numeric.longitude};
  },[numeric.latitude,numeric.longitude]);

  function setMapPoint(point:{latitude:number;longitude:number}){
    const next={latitude:Number(point.latitude.toFixed(6)),longitude:Number(point.longitude.toFixed(6))};
    setLatitude(String(next.latitude));
    setLongitude(String(next.longitude));
  }

  function clearMapPoint(){
    setLatitude("");
    setLongitude("");
  }

  function acceptDraftPoint(point:MapPoint){
    const next={
      latitude:Number(point.latitude.toFixed(6)),
      longitude:Number(point.longitude.toFixed(6)),
    };
    if(!Number.isFinite(next.latitude)||!Number.isFinite(next.longitude)||
      next.latitude < -90||next.latitude > 90||next.longitude < -180||next.longitude > 180)return;
    setDraftMapPoint(next);
    setDraftLatitude(String(next.latitude));
    setDraftLongitude(String(next.longitude));
  }

  function editDraftCoordinates(nextLatitude:string,nextLongitude:string){
    setDraftLatitude(nextLatitude);
    setDraftLongitude(nextLongitude);
    if(nextLatitude.trim()===""||nextLongitude.trim()===""){setDraftMapPoint(null);return;}
    const latitudeValue=Number(nextLatitude);
    const longitudeValue=Number(nextLongitude);
    if(!Number.isFinite(latitudeValue)||!Number.isFinite(longitudeValue)||
      latitudeValue < -90||latitudeValue > 90||longitudeValue < -180||longitudeValue > 180){
      setDraftMapPoint(null);return;
    }
    setDraftMapPoint({latitude:latitudeValue,longitude:longitudeValue});
  }

  function openSavedAddress(){
    setSavedAddressMapLoaded(false);
    setSavedAddressMapError(false);
    setSavedAddressLinkError(false);
    setSavedAddressOpen(true);
  }

  async function openSavedPinInGoogleMaps(){
    if(!savedMapCoordinate)return;
    const coordinates=`${savedMapCoordinate.latitude},${savedMapCoordinate.longitude}`;
    try{
      await Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(coordinates)}`);
      setSavedAddressLinkError(false);
    }catch{
      setSavedAddressLinkError(true);
    }
  }

  function openLocationPicker(){
    setDraftMapPoint(mapCoordinate);
    setDraftLatitude(latitude);
    setDraftLongitude(longitude);
    setMapProvider("OSM");
    setMapWebUnavailable(false);
    setMapWebReady(false);
    setLocationPickerOpen(true);
  }

  function confirmLocation(){
    if(!draftMapPoint)return;
    setMapPoint(draftMapPoint);
    setLocationPickerOpen(false);
  }

  function validate(){
    if([duration,basePrice,noticeMinutes,advanceDays].some(v=>!v.trim()))return c.required;
    if(publicPhone.trim().length<9)return t("venueSettings.validation.phone");
    if(!courtName.trim())return t("venueSettings.validation.court");
    if(!Number.isInteger(numeric.duration)||numeric.duration<30||numeric.duration>240)return t("venueSettings.validation.duration");
    if(!Number.isInteger(numeric.basePrice)||numeric.basePrice<0)return t("venueSettings.validation.price");
    if(!Number.isInteger(numeric.notice)||numeric.notice<0||numeric.notice>10080)return t("venueSettings.validation.notice");
    if(!Number.isInteger(numeric.advance)||numeric.advance<1||numeric.advance>180)return t("venueSettings.validation.advance");
    if((numeric.latitude===null)!==(numeric.longitude===null))return t("venueSettings.validation.coordinates");
    if(numeric.latitude!==null&&(!Number.isFinite(numeric.latitude)||numeric.latitude < -90||numeric.latitude > 90))return t("venueSettings.validation.coordinates");
    if(numeric.longitude!==null&&(!Number.isFinite(numeric.longitude)||numeric.longitude < -180||numeric.longitude > 180))return t("venueSettings.validation.coordinates");
    if(cancellationPolicy.trim().length<8)return t("venueSettings.validation.policy");
    return null;
  }

  async function save(pauseConfirmed=false,impactConfirmed=false){
    if(!token||saving||writeLock.current||!data||!data.revision||!fresh||!isOnline||data.venueStatus==="SUSPENDED")return;
    const validation=validate();
    if(validation){setError(validation);return;}
    if(data.onlineBookingEnabled&&!onlineBookingEnabled&&!pauseConfirmed){
      setConfirmPause(true);
      return;
    }
    if(!impactConfirmed&&(data.bookingMode!==bookingMode||data.onlineBookingEnabled!==onlineBookingEnabled||data.court.defaultSessionDurationMinutes!==numeric.duration||data.court.basePriceAfn!==numeric.basePrice||data.minimumBookingNoticeMinutes!==numeric.notice||data.maximumAdvanceBookingDays!==numeric.advance||data.cancellationPolicy!==cancellationPolicy.trim())){setReviewOpen(true);return;}
    writeLock.current=true;
    const beforeSave=draftSignature.current;
    const request=++generation.current;
    setSavingToken(token);setSaved(false);setError(null);
    try{
      const result=await ownerApi.updateSettings(token,{
        expectedRevision:data.revision,
        publicPhone:publicPhone.trim(),
        whatsappPhone:whatsappPhone.trim(),
        latitude:numeric.latitude,
        longitude:numeric.longitude,
        courtName:courtName.trim(),
        defaultSessionDurationMinutes:numeric.duration,
        basePriceAfn:numeric.basePrice,
        bookingMode,
        onlineBookingEnabled,
        minimumBookingNoticeMinutes:numeric.notice,
        maximumAdvanceBookingDays:numeric.advance,
        cancellationPolicy:cancellationPolicy.trim(),
        amenities,
        houseRules:houseRules.trim()||null,
      });
      if(request!==generation.current||currentToken.current!==token)return;
      if(result.settings.venueId!==data.venueId||!result.settings.revision)throw Error("SETTINGS_SCOPE_MISMATCH");
      loadedToken.current=token;setFresh(true);setCheckedAt(new Date().toISOString());
      if(draftSignature.current===beforeSave){
        hydrate(result.settings,token);
        setSaved(true);
      }else{
        // Changes typed during a save remain visible and dirty.
        setRecord({token,value:result.settings});
      }
    }catch(cause){
      if(request!==generation.current||currentToken.current!==token)return;
      setFresh(false);
      if(cause instanceof ApiRequestError&&cause.code==="SETTINGS_CHANGED")setError(c.stale);
      else if(cause instanceof ApiRequestError&&cause.code==="INVALID_VENUE_PHONE")setError(t("venueSettings.validation.phone"));
      else if(cause instanceof ApiRequestError&&cause.code==="VENUE_SUSPENDED")setError(t("venueSettings.suspendedError"));
      else setError(t("venueSettings.saveError"));
    }finally{
      writeLock.current=false;
      setSavingToken(current=>current===token?null:current);
    }
  }

  if(loading)return <Screen embedded><DataLoadingState variant="dashboard" minHeight={620}/></Screen>;

  if(!data)return <Screen embedded>
    <Card style={styles.errorCard}><AppText style={{color:colors.danger}}>{error??t("venueSettings.loadError")}</AppText><Button label={t("common.retry")} onPress={()=>void load()} variant="secondary"/></Card>
  </Screen>;

  return <Screen embedded>
    <View style={[styles.hero,{flexDirection:isRTL?"row-reverse":"row"}]}>
      <View style={styles.heroIcon}><Ionicons name="settings-outline" size={28} color="#FFFFFF"/></View>
      <View style={{flex:1,gap:3,alignItems:isRTL?"flex-end":"flex-start"}}>
        <AppText variant="title" weight="bold" style={{color:"#FFFFFF"}}>{t("venueSettings.title")}</AppText>
        <AppText style={{color:"#DBEAFE"}}>{t("venueSettings.subtitle")}</AppText>
      </View>
    </View>

    {!isOnline?<Card><AppText muted>{c.offline}</AppText></Card>:null}
    {!fresh?<Card style={{gap:spacing.sm}}><AppText muted>{c.stale}</AppText><Button label={c.reload} variant="secondary" disabled={!isOnline||saving} onPress={()=>dirty?setReloadOpen(true):void load(true)}/></Card>:null}
    {checkedAt?<AppText variant="caption" muted>{c.fresh}: {new Date(checkedAt).toLocaleString(language,{timeZone:"Asia/Kabul"})}</AppText>:null}
    <View style={styles.statusGrid}>
      <StatusCard icon="business-outline" label={t("venueSettings.venueStatus")} value={t(`venueSettings.status.${data.venueStatus}` as never)} good={data.venueStatus==="ACTIVE"}/>
      <StatusCard icon="shield-checkmark-outline" label={t("venueSettings.verification")} value={t(`venueSettings.verification.${data.verificationStatus}` as never)} good={data.verificationStatus==="VERIFIED"}/>
      <StatusCard icon="card-outline" label={t("venueSettings.subscription")} value={t(`owner.subscription.${data.subscription.state}` as never)} good={data.subscription.state==="ACTIVE"||data.subscription.state==="TRIAL"}/>
      <StatusCard icon="globe-outline" label={t("venueSettings.onlineBooking")} value={onlineBookingEnabled?t("venueSettings.enabled"):t("venueSettings.paused")} good={onlineBookingEnabled}/>
    </View>

    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
      {sections.map((item)=><Pressable key={item} onPress={()=>setSection(item)}
        accessibilityRole="tab" accessibilityState={{selected:section===item}}
        style={[styles.tab,section===item&&styles.tabActive]}>
        <AppText variant="caption" weight="bold" style={section===item?styles.tabTextActive:undefined}>{t(`venueSettings.section.${item}` as never)}</AppText>
      </Pressable>)}
    </ScrollView>

    {dirty?<Card style={styles.draftNotice}>
      <Ionicons name="create-outline" size={20} color={colors.primary}/>
      <View style={{flex:1,gap:3}}>
        <AppText weight="semibold">{t("owner.phase7.unsavedChanges")}</AppText>
        <AppText variant="caption" muted>{t("owner.phase7.unsavedChangesHint")}</AppText>
      </View>
    </Card>:null}

    {error?<Card style={styles.errorCard}><AppText style={{color:colors.danger}}>{error}</AppText></Card>:null}
    {saved?<Card style={styles.successCard}><View style={styles.inline}><Ionicons name="checkmark-circle" size={20} color={colors.success}/><AppText weight="semibold" style={{color:colors.success}}>{t("venueSettings.saved")}</AppText></View></Card>:null}

    {section==="GENERAL"?<>
      <SectionTitle icon="business-outline" title={t("venueSettings.identityTitle")} body={data.identityLocked?t("venueSettings.identityLocked"):t("venueSettings.identityEditable")}/>
      <Card style={styles.card}>
        <ReadOnlyRow label={t("owner.venueName")} value={data.name}/>
        <ReadOnlyRow label={t("owner.province")} value={data.province}/>
        <ReadOnlyRow label={t("owner.city")} value={data.city}/>
        <View style={[styles.savedAddressRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <AppText variant="caption" muted>{t("owner.address")}</AppText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("venueSettings.viewSavedAddress")}
            onPress={openSavedAddress}
            style={({pressed})=>[styles.savedAddressButton,pressed&&{opacity:.75}]}
          >
            <Ionicons name="eye-outline" size={17} color={colors.primary}/>
            <AppText variant="caption" weight="semibold" style={{color:colors.primary}}>{t("venueSettings.viewSavedAddress")}</AppText>
          </Pressable>
        </View>
        <ReadOnlyRow label={t("venueSettings.timezone")} value={data.timezone} ltr/>
        {!data.identityLocked?<Button label={t("venueSettings.editIdentity")} onPress={()=>router.push("/owner/onboarding")} variant="secondary"/>:null}
      </Card>

      <SectionTitle icon="call-outline" title={t("venueSettings.contactTitle")} body={t("venueSettings.contactBody")}/>
      <Card style={styles.card}>
        <TextField label={t("owner.publicPhone")} value={publicPhone} onChangeText={setPublicPhone} keyboardType="phone-pad" forceLtr/>
        <TextField label={t("owner.whatsappPhone")} value={whatsappPhone} onChangeText={setWhatsappPhone} keyboardType="phone-pad" forceLtr/>
      </Card>

      <SectionTitle icon="location-outline" title={t("venueSettings.mapTitle")} body={t("venueSettings.mapBody")}/>
      <Card style={styles.card}>
        {/* Keep the map action BESIDE the two coordinate inputs, not above an embedded map. */}
        <View style={[styles.coordinateSelector,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <View style={styles.coordinateFields}>
            <TextField label={t("venueSettings.latitude")} value={latitude} editable={false} forceLtr containerStyle={styles.coordinateField}/>
            <TextField label={t("venueSettings.longitude")} value={longitude} editable={false} forceLtr containerStyle={styles.coordinateField}/>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("venueSettings.chooseOnMap")}
            accessibilityHint={t("venueSettings.mapPickSubtitle")}
            onPress={openLocationPicker}
            style={({pressed})=>[styles.coordinateMapButton,pressed&&styles.coordinateMapButtonPressed]}
          >
            <Ionicons name="map-outline" size={27} color="#FFFFFF"/>
            <AppText variant="caption" weight="bold" style={styles.coordinateMapButtonLabel}>
              {t("venueSettings.mapButton")}
            </AppText>
          </Pressable>
        </View>

        <View style={[styles.mapActions,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <View style={{flex:1}}>
            <AppText variant="caption" muted>{mapCoordinate?t("venueSettings.coordinatesSelected"):t("venueSettings.coordinatesHint")}</AppText>
          </View>
          {mapCoordinate?<Pressable
            accessibilityRole="button"
            onPress={clearMapPoint}
            style={({pressed})=>[styles.clearMapButton,pressed&&{opacity:.7}]}
          >
            <Ionicons name="close-circle-outline" size={18} color={colors.danger}/>
            <AppText variant="caption" weight="semibold" style={{color:colors.danger}}>{t("venueSettings.clearLocation")}</AppText>
          </Pressable>:null}
        </View>
      </Card>
    </>:null}

    {section==="BOOKING"?<>
      <SectionTitle icon="globe-outline" title={t("venueSettings.onlineTitle")} body={t("venueSettings.onlineBody")}/>
      <Card style={styles.card}>
        <View style={[styles.switchRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <View style={{flex:1,gap:2}}>
            <AppText weight="bold">{t("venueSettings.acceptOnline")}</AppText>
            <AppText variant="caption" muted>{onlineBookingEnabled?t("venueSettings.acceptOnlineOn"):t("venueSettings.acceptOnlineOff")}</AppText>
          </View>
          <Switch value={onlineBookingEnabled} onValueChange={setOnlineBookingEnabled}/>
        </View>
      </Card>

      <SectionTitle icon="checkmark-done-outline" title={t("venueSettings.approvalTitle")} body={t("venueSettings.approvalBody")}/>
      <Card style={styles.card}>
        <ChoiceRow
          options={[
            {value:"INSTANT" as const,label:t("venueSettings.instant"),body:t("venueSettings.instantBody"),icon:"flash-outline" as const},
            {value:"APPROVAL" as const,label:t("venueSettings.approval"),body:t("venueSettings.approvalModeBody"),icon:"hourglass-outline" as const},
          ]}
          value={bookingMode}
          onChange={setBookingMode}
          isRTL={isRTL}
        />
        {bookingMode==="APPROVAL"?<View style={styles.infoBox}><Ionicons name="information-circle-outline" size={19} color={colors.primary}/><AppText variant="caption" style={{flex:1}}>{t("venueSettings.approvalHint")}</AppText></View>:null}
      </Card>

      <SectionTitle icon="time-outline" title={t("venueSettings.bookingWindowTitle")} body={t("venueSettings.bookingWindowBody")}/>
      <Card style={styles.card}>
        <TextField label={t("venueSettings.minimumNotice")} value={noticeMinutes} onChangeText={setNoticeMinutes} keyboardType="number-pad" forceLtr hint={t("venueSettings.minimumNoticeHint")}/>
        <QuickNumbers values={[0,30,60,120,360]} current={numeric.notice} onSelect={(value)=>setNoticeMinutes(String(value))} suffix={t("venueSettings.minutes")}/>
        <TextField label={t("venueSettings.advanceDays")} value={advanceDays} onChangeText={setAdvanceDays} keyboardType="number-pad" forceLtr hint={t("venueSettings.advanceDaysHint")}/>
        <QuickNumbers values={[7,14,30,60,90]} current={numeric.advance} onSelect={(value)=>setAdvanceDays(String(value))} suffix={t("venueSettings.days")}/>
      </Card>

      <SectionTitle icon="document-text-outline" title={t("venueSettings.policyTitle")} body={t("venueSettings.policyBody")}/>
      <Card style={styles.card}>
        <TextField label={t("venueSettings.cancellationPolicy")} value={cancellationPolicy} onChangeText={setCancellationPolicy} multiline maxLength={1000}/>
        <AppText variant="caption" muted>{t("venueSettings.policySnapshotHint")}</AppText>
        <TextField label={t("vd2.owner.houseRules")} value={houseRules}
          onChangeText={setHouseRules} multiline maxLength={1000}
          hint={t("vd2.owner.houseRulesHint")}/>
      </Card>
    </>:null}

    {section==="COURT"?<>
      <SectionTitle icon="football-outline" title={t("venueSettings.courtTitle")} body={t("venueSettings.courtBody")}/>
      <Card style={styles.card}>
        <TextField label={t("owner.areaName")} value={courtName} onChangeText={setCourtName}/>
        <TextField label={t("owner.durationMinutes")} value={duration} onChangeText={setDuration} keyboardType="number-pad" forceLtr/>
        <QuickNumbers values={[60,90,120]} current={numeric.duration} onSelect={(value)=>setDuration(String(value))} suffix={t("venueSettings.minutes")}/>
        <TextField label={t("owner.basePriceAfn")} value={basePrice} onChangeText={setBasePrice} keyboardType="number-pad" forceLtr/>
        <View style={styles.infoBox}><Ionicons name="information-circle-outline" size={19} color={colors.primary}/><AppText variant="caption" style={{flex:1}}>{t("venueSettings.priceOverrideHint")}</AppText></View>
      </Card>
      <SectionTitle icon="checkmark-circle-outline" title={t("vd2.owner.amenities")}
        body={t("vd2.owner.amenitiesHint")}/>
      <Card style={styles.card}>
        {AMENITIES.map(key=><View key={key} style={[styles.switchRow,
          {flexDirection:isRTL?"row-reverse":"row"}]}>
          <AppText style={{flex:1}}>{t(("vd2.amenity."+key) as never)}</AppText>
          <Switch value={amenities.includes(key)} accessibilityLabel={t(("vd2.amenity."+key) as never)}
            onValueChange={enabled=>setAmenities(current=>enabled
              ?[...current.filter(item=>item!==key),key]:current.filter(item=>item!==key))}/>
        </View>)}
      </Card>
      <ManagementLink icon="calendar-outline" title={t("venueSettings.manageTimetable")} body={t("venueSettings.manageTimetableBody")} onPress={()=>router.push("/owner/timetable/weekly")}/>
      <ManagementLink icon="calendar-number-outline" title={t("venueSettings.specialSchedule")} body={t("venueSettings.specialScheduleBody")} onPress={()=>router.push("/owner/timetable/exceptions")}/>
    </>:null}

    {section==="ACCESS"?<>
      <SectionTitle icon="shield-checkmark-outline" title={t("venueSettings.accessTitle")} body={t("venueSettings.accessBody")}/>
      <Card style={styles.card}>
        <ReadOnlyRow label={t("venueSettings.subscription")} value={t(`owner.subscription.${data.subscription.state}` as never)}/>
        <ReadOnlyRow label={t("venueSettings.accessMode")} value={t(`phase7.subscription.access.${data.subscription.accessMode}` as never)}/>
        <ReadOnlyRow label={t("venueSettings.verification")} value={t(`venueSettings.verification.${data.verificationStatus}` as never)}/>
        <ReadOnlyRow label={t("venueSettings.venueStatus")} value={t(`venueSettings.status.${data.venueStatus}` as never)}/>
      </Card>
      <ManagementLink icon="card-outline" title={t("venueSettings.manageSubscription")} body={t("venueSettings.manageSubscriptionBody")} onPress={()=>router.push("/owner/subscription")}/>
      <ManagementLink icon="images-outline" title={t("venueSettings.managePage")} body={t("venueSettings.managePageBody")} onPress={()=>router.push("/owner/posts")}/>
      <ManagementLink icon="people-outline" title={t("phase85.title")} body={t("phase85.body")} onPress={()=>router.push("/owner/staff")}/>
      <ManagementLink icon="people-outline" title={t("venueSettings.manageReferees")} body={t("venueSettings.manageRefereesBody")} onPress={()=>router.push("/owner/referees")}/>
      <ManagementLink icon="person-circle-outline" title={t("venueSettings.accountProfile")} body={t("venueSettings.accountProfileBody")} onPress={()=>router.push("/profile/account")}/>
      <Card style={styles.singleCourt}>
        <Ionicons name="information-circle-outline" size={21} color={colors.primary}/>
        <View style={{flex:1,gap:2}}>
          <AppText weight="bold">{t("venueSettings.singleCourtTitle")}</AppText>
          <AppText variant="caption" muted>{t("venueSettings.singleCourtBody")}</AppText>
        </View>
      </Card>
    </>:null}

    <View style={styles.draftActions}>
      {dirty?<Button label={t("owner.phase7.discardChanges")} onPress={discardDraft}
        variant="secondary" disabled={saving}/>:null}
      <Button label={t("venueSettings.save")} onPress={()=>void save()}
        loading={saving} disabled={!dirty||saving||!fresh||!isOnline||!data.revision||data.venueStatus==="SUSPENDED"}/>
    </View>

    {reloadOpen?<Modal transparent visible animationType="fade" onRequestClose={()=>setReloadOpen(false)}><View style={styles.confirmOverlay}><Card style={styles.confirmCard}><AppText weight="bold">{c.reload}</AppText><AppText>{c.reloadConfirm}</AppText><Button label={c.reloadNow} disabled={!isOnline||saving} onPress={()=>{setReloadOpen(false);void load(true);}}/><Button label={c.cancel} variant="secondary" onPress={()=>setReloadOpen(false)}/></Card></View></Modal>:null}
    {reviewOpen?<Modal transparent visible animationType="fade" onRequestClose={()=>setReviewOpen(false)}><View style={styles.confirmOverlay}><Card style={styles.confirmCard}><AppText weight="bold" variant="bodyLarge">{c.review}</AppText><AppText>{c.reviewHint}</AppText><AppText>{c.current}: {data.court.basePriceAfn} AFN / {data.court.defaultSessionDurationMinutes} min</AppText><AppText>{c.proposed}: {numeric.basePrice} AFN / {numeric.duration} min</AppText><Button label={c.confirm} disabled={!isOnline||!fresh||saving} onPress={()=>{setReviewOpen(false);void save(true,true);}}/><Button label={c.cancel} variant="secondary" onPress={()=>setReviewOpen(false)}/></Card></View></Modal>:null}
    {confirmPause?<Modal transparent visible animationType="fade"
      onRequestClose={()=>setConfirmPause(false)}>
      <View style={styles.confirmOverlay}>
        <Card style={styles.confirmCard}>
          <AppText variant="bodyLarge" weight="bold">{t("owner.phase7.pauseTitle")}</AppText>
          <AppText>{t("owner.phase7.pauseDescription")}</AppText>
          <Button label={t("owner.phase7.pauseConfirm")}
            onPress={()=>{setConfirmPause(false);void save(true);}}/>
          <Button label={t("owner.phase7.pauseCancel")} variant="secondary"
            onPress={()=>setConfirmPause(false)}/>
        </Card>
      </View>
    </Modal>:null}

    {savedAddressOpen?<Modal
      visible
      animationType="slide"
      onRequestClose={()=>setSavedAddressOpen(false)}
      statusBarTranslucent
    >
      <SafeAreaView style={styles.mapModalSafe} edges={["top","bottom","left","right"]}>
        <View style={[styles.mapModalHeader,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <View style={{flex:1,gap:2}}>
            <AppText variant="bodyLarge" weight="bold">{t("venueSettings.savedAddressTitle")}</AppText>
            <AppText variant="caption" muted>{t("venueSettings.savedAddressDescription")}</AppText>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={t("venueSettings.closeAddressPreview")}
            onPress={()=>setSavedAddressOpen(false)} style={styles.mapModalClose}>
            <Ionicons name="close" size={24} color={colors.text}/>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.savedAddressContent} showsVerticalScrollIndicator={false}>
          <Card style={styles.card}>
            <ReadOnlyRow label={t("owner.province")} value={data.province}/>
            <ReadOnlyRow label={t("owner.city")} value={data.city}/>
            <ReadOnlyRow label={t("owner.address")} value={data.address}/>
          </Card>
          {savedMapCoordinate?<>
            <AppText weight="bold">{t("venueSettings.savedAddressPinTitle")}</AppText>
            <View style={styles.savedAddressMapFrame}>
              <VenueLocationWebMap
                initialPoint={savedMapCoordinate}
                readOnly
                onPick={()=>{}}
                onReady={()=>{setSavedAddressMapLoaded(true);setSavedAddressMapError(false);}}
                onFailed={()=>{setSavedAddressMapLoaded(false);setSavedAddressMapError(true);}}
              />
              {!savedAddressMapLoaded&&!savedAddressMapError
                ?<View style={styles.mapBusyNotice} pointerEvents="none">
                  <AppText variant="caption" muted>{t("venueSettings.mapLoading")}</AppText>
                </View>:null}
              {savedAddressMapError?<View style={styles.mapErrorNotice} pointerEvents="none">
                <AppText variant="caption" muted>{t("venueSettings.savedAddressMapUnavailable")}</AppText>
              </View>:null}
            </View>
            <AppText variant="caption" forceLtr>
              {savedMapCoordinate.latitude.toFixed(6)} , {savedMapCoordinate.longitude.toFixed(6)}
            </AppText>
            <Button
              label={t("venueSettings.openSavedPinInGoogleMaps")}
              onPress={()=>void openSavedPinInGoogleMaps()}
              variant="secondary"
              icon={<Ionicons name="open-outline" size={18} color={colors.primary}/>}
            />
            {savedAddressLinkError
              ?<AppText variant="caption" style={{color:colors.danger}}>{t("venueSettings.savedAddressLinkError")}</AppText>
              :null}
          </>:<Card style={styles.card}>
            <AppText variant="caption" muted>{t("venueSettings.savedAddressNoPin")}</AppText>
          </Card>}
        </ScrollView>
        <View style={styles.savedAddressFooter}>
          <Button label={t("venueSettings.closeAddressPreview")} onPress={()=>setSavedAddressOpen(false)}/>
        </View>
      </SafeAreaView>
    </Modal>:null}

    {locationPickerOpen?<Modal
      visible
      animationType="slide"
      onRequestClose={()=>setLocationPickerOpen(false)}
      statusBarTranslucent
    >
      <SafeAreaView style={styles.mapModalSafe} edges={["top","bottom","left","right"]}>
        <View style={[styles.mapModalHeader,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <View style={{flex:1,gap:2}}>
            <AppText variant="bodyLarge" weight="bold">{t("venueSettings.mapTitle")}</AppText>
            <AppText variant="caption" muted>{t("venueSettings.mapPickSubtitle")}</AppText>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={t("venueSettings.cancelMapPicker")} onPress={()=>setLocationPickerOpen(false)} style={styles.mapModalClose}>
            <Ionicons name="close" size={24} color={colors.text}/>
          </Pressable>
        </View>
        <View style={[styles.mapProviderRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <Pressable accessibilityRole="button" accessibilityState={{selected:mapProvider==="OSM"}}
            onPress={()=>{setMapProvider("OSM");setMapWebUnavailable(false);setMapWebReady(false);}}
            style={[styles.mapProviderButton,mapProvider==="OSM"&&styles.mapProviderSelected]}>
            <AppText variant="caption" weight="bold" style={mapProvider==="OSM"?styles.mapProviderTextSelected:undefined}>{t("venueSettings.mapAlternative")}</AppText>
          </Pressable>
          {Platform.OS!=="web"?<Pressable accessibilityRole="button" accessibilityState={{selected:mapProvider==="GOOGLE"}}
            onPress={()=>setMapProvider("GOOGLE")}
            style={[styles.mapProviderButton,mapProvider==="GOOGLE"&&styles.mapProviderSelected]}>
            <AppText variant="caption" weight="bold" style={mapProvider==="GOOGLE"?styles.mapProviderTextSelected:undefined}>{t("venueSettings.mapGoogle")}</AppText>
          </Pressable>:null}
        </View>
        <View style={styles.mapViewport}>
          {mapProvider==="OSM"
            ?<VenueLocationWebMap
              initialPoint={mapCoordinate}
              onPick={acceptDraftPoint}
              onReady={()=>{setMapWebReady(true);setMapWebUnavailable(false);}}
              onFailed={()=>{setMapWebUnavailable(true);setMapWebReady(false);}}
            />
            :<VenueGoogleMap
              point={draftMapPoint}
              venueName={data.name}
              markerHint={t("venueSettings.mapMarkerHint")}
              onPick={acceptDraftPoint}
            />}
          {mapProvider==="OSM"&&!mapWebReady&&!mapWebUnavailable
            ?<View pointerEvents="none" style={styles.mapBusyNotice}>
              <AppText variant="caption" muted>{t("venueSettings.mapLoading")}</AppText>
            </View>:null}
          {mapProvider==="OSM"&&mapWebUnavailable
            ?<View pointerEvents="none" style={styles.mapErrorNotice}>
              <AppText variant="caption" style={{color:colors.danger}}>{t("venueSettings.mapUnavailable")}</AppText>
            </View>:null}
        </View>
        <View style={styles.mapModalFooter}>
          <AppText variant="caption" muted>{draftMapPoint?t("venueSettings.coordinatesSelected"):t("venueSettings.mapTapHint")}</AppText>
          {draftMapPoint?<AppText weight="semibold" forceLtr>{draftMapPoint.latitude.toFixed(6)} , {draftMapPoint.longitude.toFixed(6)}</AppText>:null}
          <View style={[styles.mapInputRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <TextField label={t("venueSettings.latitude")} value={draftLatitude} onChangeText={(value)=>editDraftCoordinates(value,draftLongitude)} keyboardType="numbers-and-punctuation" forceLtr containerStyle={{flex:1}}/>
            <TextField label={t("venueSettings.longitude")} value={draftLongitude} onChangeText={(value)=>editDraftCoordinates(draftLatitude,value)} keyboardType="numbers-and-punctuation" forceLtr containerStyle={{flex:1}}/>
          </View>
          <View style={[styles.mapModalButtons,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <Button label={t("venueSettings.cancelMapPicker")} onPress={()=>setLocationPickerOpen(false)} variant="secondary" style={{flex:1}}/>
            <Button label={t("venueSettings.confirmOnMap")} onPress={confirmLocation} disabled={!draftMapPoint} style={{flex:1}}/>
          </View>
        </View>
      </SafeAreaView>
    </Modal>:null}
  </Screen>;
}

function StatusCard({icon,label,value,good}:{icon:keyof typeof Ionicons.glyphMap;label:string;value:string;good:boolean}){
  return <Card style={styles.statusCard}>
    <View style={[styles.statusIcon,{backgroundColor:good?"#ECFDF5":colors.surfaceMuted}]}><Ionicons name={icon} size={19} color={good?colors.success:colors.textMuted}/></View>
    <AppText variant="caption" muted>{label}</AppText>
    <AppText variant="caption" weight="bold" numberOfLines={1}>{value}</AppText>
  </Card>;
}

function SectionTitle({icon,title,body}:{icon:keyof typeof Ionicons.glyphMap;title:string;body:string}){
  return <View style={styles.sectionTitle}><View style={styles.sectionIcon}><Ionicons name={icon} size={20} color={colors.primary}/></View><View style={{flex:1,gap:2}}><AppText variant="bodyLarge" weight="bold">{title}</AppText><AppText variant="caption" muted>{body}</AppText></View></View>;
}

function ReadOnlyRow({label,value,ltr=false}:{label:string;value:string;ltr?:boolean}){
  return <View style={styles.readRow}><AppText variant="caption" muted>{label}</AppText><AppText weight="semibold" forceLtr={ltr}>{value}</AppText></View>;
}

function QuickNumbers({values,current,onSelect,suffix}:{values:number[];current:number;onSelect:(value:number)=>void;suffix:string}){
  return <View style={styles.quickRow}>{values.map((value)=><Pressable key={value} onPress={()=>onSelect(value)} style={[styles.quickChip,current===value&&styles.quickChipActive]}><AppText variant="caption" weight="semibold" style={current===value?{color:colors.primary}:undefined}>{value} {suffix}</AppText></Pressable>)}</View>;
}

function ChoiceRow<T extends string>({options,value,onChange,isRTL}:{options:Array<{value:T;label:string;body:string;icon:keyof typeof Ionicons.glyphMap}>;value:T;onChange:(value:T)=>void;isRTL:boolean}){
  return <View style={{gap:spacing.sm}}>{options.map((item)=><Pressable key={item.value} onPress={()=>onChange(item.value)} style={[styles.choice,value===item.value&&styles.choiceActive,{flexDirection:isRTL?"row-reverse":"row"}]}><View style={styles.choiceIcon}><Ionicons name={item.icon} size={21} color={value===item.value?colors.primary:colors.textMuted}/></View><View style={{flex:1,gap:2,alignItems:isRTL?"flex-end":"flex-start"}}><AppText weight="bold">{item.label}</AppText><AppText variant="caption" muted>{item.body}</AppText></View>{value===item.value?<Ionicons name="checkmark-circle" size={21} color={colors.primary}/>:null}</Pressable>)}</View>;
}

function ManagementLink({icon,title,body,onPress}:{icon:keyof typeof Ionicons.glyphMap;title:string;body:string;onPress:()=>void}){
  return <Pressable onPress={onPress} style={({pressed})=>[styles.managementLink,pressed&&{opacity:.72}]}><View style={styles.managementIcon}><Ionicons name={icon} size={21} color={colors.primary}/></View><View style={{flex:1,gap:2}}><AppText weight="bold">{title}</AppText><AppText variant="caption" muted>{body}</AppText></View><Ionicons name="chevron-forward" size={19} color={colors.textMuted}/></Pressable>;
}

const styles=StyleSheet.create({
  hero:{alignItems:"center",gap:spacing.md,padding:spacing.md,borderRadius:radius.lg,backgroundColor:"#0F3D8C"},
  draftNotice:{flexDirection:"row",gap:spacing.sm,alignItems:"flex-start",backgroundColor:colors.primarySoft},
  draftActions:{gap:spacing.sm},
  confirmOverlay:{flex:1,backgroundColor:"#0008",justifyContent:"center",padding:spacing.lg},
  confirmCard:{maxWidth:480,width:"100%",alignSelf:"center",gap:spacing.md},
  heroIcon:{width:52,height:52,borderRadius:16,alignItems:"center",justifyContent:"center",backgroundColor:"rgba(255,255,255,.14)"},
  statusGrid:{flexDirection:"row",gap:spacing.xs,flexWrap:"wrap"},
  statusCard:{minWidth:"47%",flexGrow:1,gap:3,padding:spacing.sm},
  statusIcon:{width:32,height:32,borderRadius:10,alignItems:"center",justifyContent:"center"},
  tabs:{gap:spacing.xs,paddingVertical:2},
  tab:{minHeight:42,paddingHorizontal:spacing.md,borderRadius:radius.md,alignItems:"center",justifyContent:"center",backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border},
  tabActive:{backgroundColor:colors.primary,borderColor:colors.primary},
  tabTextActive:{color:"#FFFFFF"},
  errorCard:{borderColor:colors.danger},
  successCard:{borderColor:"#BBF7D0",backgroundColor:"#F0FDF4"},
  inline:{flexDirection:"row",alignItems:"center",gap:spacing.xs},
  sectionTitle:{flexDirection:"row",alignItems:"center",gap:spacing.sm,marginTop:spacing.xs},
  sectionIcon:{width:40,height:40,borderRadius:12,alignItems:"center",justifyContent:"center",backgroundColor:colors.primarySoft},
  card:{gap:spacing.md},
  coordinateSelector:{alignItems:"stretch",gap:spacing.sm},
  coordinateFields:{flex:1,minWidth:0,gap:spacing.sm},
  coordinateField:{width:"100%"},
  coordinateMapButton:{width:106,minHeight:120,padding:spacing.sm,borderRadius:radius.lg,backgroundColor:colors.primary,alignItems:"center",justifyContent:"center",gap:spacing.xs},
  coordinateMapButtonPressed:{opacity:.8},
  coordinateMapButtonLabel:{color:"#FFFFFF",textAlign:"center"},
  mapModalSafe:{flex:1,backgroundColor:colors.background},
  mapModalHeader:{alignItems:"center",gap:spacing.md,padding:spacing.md,backgroundColor:colors.surface,borderBottomWidth:1,borderBottomColor:colors.border},
  mapModalClose:{width:44,height:44,justifyContent:"center",alignItems:"center",borderRadius:radius.md,backgroundColor:colors.surfaceMuted},
  mapProviderRow:{gap:spacing.xs,padding:spacing.sm,backgroundColor:colors.surface,borderBottomWidth:1,borderBottomColor:colors.border},
  mapProviderButton:{flex:1,minHeight:40,paddingHorizontal:spacing.sm,alignItems:"center",justifyContent:"center",borderRadius:radius.md,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surfaceMuted},
  mapProviderSelected:{backgroundColor:colors.primary,borderColor:colors.primary},
  mapProviderTextSelected:{color:"#FFFFFF"},
  mapViewport:{flex:1,minHeight:230,position:"relative"},
  fullMap:{flex:1,width:"100%"},
  mapBusyNotice:{position:"absolute",top:spacing.md,left:spacing.md,right:spacing.md,padding:spacing.sm,backgroundColor:"#FFFFFFE8",borderRadius:radius.md,alignItems:"center"},
  mapErrorNotice:{position:"absolute",top:spacing.md,left:spacing.md,right:spacing.md,padding:spacing.md,backgroundColor:"#FFF3F3",borderRadius:radius.md,borderColor:"#FCA5A5",borderWidth:1},
  mapModalFooter:{gap:spacing.sm,padding:spacing.md,backgroundColor:colors.surface,borderTopWidth:1,borderTopColor:colors.border},
  mapInputRow:{gap:spacing.sm},
  mapModalButtons:{gap:spacing.sm},
  mapActions:{alignItems:"center",gap:spacing.sm},
  clearMapButton:{minHeight:38,flexDirection:"row",alignItems:"center",gap:4,paddingHorizontal:spacing.sm,borderRadius:radius.md,borderWidth:1,borderColor:"#FECACA",backgroundColor:"#FEF2F2"},
  savedAddressRow:{alignItems:"center",justifyContent:"space-between",gap:spacing.sm,minHeight:48,paddingVertical:spacing.xs,borderBottomWidth:1,borderBottomColor:colors.border},
  savedAddressButton:{flexDirection:"row",alignItems:"center",justifyContent:"center",gap:spacing.xs,minHeight:44,paddingHorizontal:spacing.sm,borderRadius:radius.md,borderWidth:1,borderColor:colors.primary,backgroundColor:colors.primarySoft},
  savedAddressContent:{width:"100%",maxWidth:720,alignSelf:"center",padding:spacing.md,paddingBottom:spacing.xl,gap:spacing.md,flexGrow:1},
  savedAddressMapFrame:{height:300,borderRadius:radius.lg,overflow:"hidden",borderWidth:1,borderColor:colors.border,backgroundColor:colors.surfaceMuted},
  savedAddressFooter:{padding:spacing.md,borderTopWidth:1,borderTopColor:colors.border,backgroundColor:colors.surface},
  readRow:{gap:2,paddingVertical:spacing.xs,borderBottomWidth:1,borderBottomColor:colors.border},
  switchRow:{alignItems:"center",gap:spacing.md},
  infoBox:{flexDirection:"row",gap:spacing.sm,padding:spacing.sm,borderRadius:radius.md,backgroundColor:"#EFF6FF",borderWidth:1,borderColor:"#BFDBFE"},
  quickRow:{flexDirection:"row",flexWrap:"wrap",gap:spacing.xs},
  quickChip:{minHeight:36,paddingHorizontal:spacing.sm,borderRadius:radius.pill,borderWidth:1,borderColor:colors.border,alignItems:"center",justifyContent:"center"},
  quickChipActive:{borderColor:colors.primary,backgroundColor:colors.primarySoft},
  choice:{alignItems:"center",gap:spacing.sm,padding:spacing.sm,borderRadius:radius.md,borderWidth:1,borderColor:colors.border},
  choiceActive:{borderColor:colors.primary,backgroundColor:colors.primarySoft},
  choiceIcon:{width:38,height:38,borderRadius:12,alignItems:"center",justifyContent:"center",backgroundColor:colors.surfaceMuted},
  managementLink:{minHeight:74,flexDirection:"row",alignItems:"center",gap:spacing.sm,padding:spacing.md,borderRadius:radius.md,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface},
  managementIcon:{width:42,height:42,borderRadius:13,alignItems:"center",justifyContent:"center",backgroundColor:colors.primarySoft},
  singleCourt:{flexDirection:"row",alignItems:"flex-start",gap:spacing.sm,backgroundColor:"#F8FBFF",borderColor:"#BFDBFE"},
});

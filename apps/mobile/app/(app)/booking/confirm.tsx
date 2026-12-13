import {stageBookingActivity} from "../../../src/lib/team-manager-booking";
import {CompactActionHeader,CompactActionButton} from "../../../src/components/ui/CompactActionEditor";
import {smartBack} from "../../../src/lib/smart-back";
import {useSmartBackGuard,useCompletedBack} from "../../../src/hooks/useSmartBackGuard";
import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing,touchTarget} from "@leaguekick/design-tokens";
import {router,useLocalSearchParams} from "expo-router";
import {useRef,useState} from "react";
import {ActivityIndicator,Pressable,StyleSheet,View} from "react-native";
import type {BookingDto} from "@leaguekick/contracts";
import {groupCText} from "../../../src/lib/group-c-text";
import {recurringText} from "../../../src/lib/recurring-text";
import {FeedbackPanel} from "../../../src/components/ui/FeedbackPanel";
import {ApiRequestError,bookingApi} from "../../../src/lib/api";
import {formatBookingPrice,formatBookingSlot} from "../../../src/lib/booking-confirm-display";
import {AppText} from "../../../src/components/ui/AppText";
import {Button} from "../../../src/components/ui/Button";
import {Card} from "../../../src/components/ui/Card";
import {Screen} from "../../../src/components/ui/Screen";
import {TextField} from "../../../src/components/ui/TextField";
import {useAuth} from "../../../src/providers/AuthProvider";
import {useLocale} from "../../../src/providers/LocaleProvider";
import {useNetwork} from "../../../src/providers/NetworkProvider";

export default function BookingConfirmScreen(){
  const params=useLocalSearchParams<{
    venueId:string;areaId:string;venueName:string;startsAt:string;
    endsAt:string;priceAfn:string;timeZone:string;originTeamId?:string;programOrigin?:string;
  }>();
  const {session}=useAuth();
  const teamBooking=!!params.originTeamId&&!!session?.user.roles.includes("TEAM_MANAGER");
  const {t,language,isRTL}=useLocale();
  const copy=groupCText[language];
  const [receipt,setReceipt]=useState<BookingDto|null>(null);
  const [uncertain,setUncertain]=useState(false);
  const [quoteChanged,setQuoteChanged]=useState(false);
  const actorRef=useRef(session?.user.id);actorRef.current=session?.user.id;
  const firstActor=useRef(session?.user.id);
  const {isOnline}=useNetwork();
  const [note,setNote]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null);
  useSmartBackGuard(!receipt&&!uncertain&&!!note.trim(),busy);
  useCompletedBack(receipt||uncertain?"/bookings":undefined);
  const submitting=useRef(false);
  // Retain one key across retries so network retries cannot duplicate the booking.
  const key=useRef(`booking-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const start=formatBookingSlot(params.startsAt,language,params.timeZone);
  const end=formatBookingSlot(params.endsAt,language,params.timeZone);
  const price=formatBookingPrice(params.priceAfn,language);
  const expectedPrice=Number(params.priceAfn);
  const validSlot=Boolean(params.areaId&&params.startsAt&&start&&end&&price&&Number.isInteger(expectedPrice)&&Date.parse(params.endsAt)>Date.parse(params.startsAt));
  const canConfirm=Boolean(session&&session.user.id===firstActor.current&&isOnline&&validSlot&&!busy&&!quoteChanged&&!receipt);
  const timeRange=start
    ?end
      ?`${start.time} – ${start.dayKey===end.dayKey?"":end.date+" · "}${end.time}`
      :start.time
    :null;

  async function confirm(){
    if(!session||!canConfirm||submitting.current)return;
    const actor=session.user.id;
    submitting.current=true;
    setBusy(true);setError(null);
    try{
      // The backend still determines live availability and final price. Never
      // trust the URL-provided price or end time for reservation creation.
      const result=await bookingApi.create(session.accessToken,{
        areaId:params.areaId,startsAt:params.startsAt,
        idempotencyKey:key.current,note:note.trim(),
        expectedPriceAfn:expectedPrice,expectedEndsAt:params.endsAt,
      });
      if(actorRef.current!==actor)return;
      setUncertain(false);setReceipt(result.booking);
    }catch(cause){
      if(actorRef.current!==actor)return;
      if(cause instanceof ApiRequestError&&cause.code==="BOOKING_QUOTE_CHANGED"){
        setQuoteChanged(true);setUncertain(false);setError(copy.reviewPrice);
      }else if(cause instanceof ApiRequestError&&cause.code==="SLOT_UNAVAILABLE"){
        setQuoteChanged(true);setUncertain(false);setError(t("booking.slotTaken"));
      }else if(cause instanceof ApiRequestError&&cause.isTransient){
        setUncertain(true);setError(copy.ambiguous);
      }else setError(t("booking.confirmError"));
    }finally{
      submitting.current=false;
      setBusy(false);
    }
  }

  if(receipt&&receipt.playerUserId===session?.user.id){
    const when=formatBookingSlot(receipt.startsAt,language,params.timeZone);
    const until=formatBookingSlot(receipt.endsAt,language,params.timeZone);
    return <Screen compact={teamBooking} style={teamBooking?{gap:8}:styles.page}>
      <FeedbackPanel tone={receipt.status==="CONFIRMED"?"success":"info"} title={copy.bookingReceived} description={receipt.status==="CONFIRMED"?copy.bookingConfirmed:copy.bookingPending}/>
      <Card><AppText variant="bodyLarge" weight="bold">{receipt.venueName}</AppText><AppText>{when?.date} · {when?.time} – {until?.time}</AppText><AppText weight="bold" forceLtr>{receipt.priceAfn} AFN</AppText><AppText variant="caption" muted>{t("booking.reserves.reference")}: {receipt.id.slice(0,8).toUpperCase()}</AppText></Card>
      {teamBooking&&receipt.status==="CONFIRMED"&&Date.parse(receipt.startsAt)>Date.now()?<CompactActionButton label={t("tm94.addToProgram")} onPress={()=>{if(session&&params.originTeamId&&stageBookingActivity(session.user.id,params.originTeamId,receipt,params.programOrigin==="PROGRAM"?"PROGRAM":"OVERVIEW"))router.replace("/dashboard");}}/>:null}
      <Button label={t("booking.myBookings")} onPress={()=>router.replace("/bookings")}/>
    </Screen>;
  }
  return <Screen compact={teamBooking} fixedContent={teamBooking?<CompactActionHeader title={t("booking.confirmTitle")} busy={busy} onClose={()=>smartBack()}/>:undefined} style={teamBooking?{gap:8}:styles.page}>
    {!teamBooking?<View style={[styles.heading,{flexDirection:isRTL?"row-reverse":"row"}]}>
      <View style={styles.headingIcon}>
        <Ionicons name="calendar-outline" size={24} color={colors.primary}/>
      </View>
      <View style={styles.headingText}>
        <AppText variant="title" weight="bold">{t("booking.confirmTitle")}</AppText>
        <AppText variant="caption" muted>{t("booking.summaryIntro")}</AppText>
      </View>
    </View>:null}

    <Card style={teamBooking?{padding:10,gap:6}:styles.summaryCard} testID="booking-confirm-summary">
      <View style={[styles.venueRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <View style={styles.venueIcon}>
          <Ionicons name="football-outline" size={22} color={colors.primary}/>
        </View>
        <View style={styles.venueText}>
          <AppText variant="caption" muted>{t("booking.venueLabel")}</AppText>
          <AppText variant="bodyLarge" weight="bold" numberOfLines={2}>
            {params.venueName?.trim()||"—"}
          </AppText>
        </View>
      </View>
      <View style={styles.divider}/>
      {start?<View style={styles.details}>
        <View style={[styles.dateRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <View style={styles.detailCell}>
            <View style={[styles.detailLabel,{flexDirection:isRTL?"row-reverse":"row"}]}>
              <Ionicons name="calendar-clear-outline" size={15} color={colors.textMuted}/>
              <AppText variant="caption" muted>{t("booking.date")}</AppText>
            </View>
            <AppText weight="semibold" style={styles.detailValue} numberOfLines={2}>
              {start.date}
            </AppText>
          </View>
          <View style={styles.dateDivider}/>
          <View style={styles.detailCell}>
            <View style={[styles.detailLabel,{flexDirection:isRTL?"row-reverse":"row"}]}>
              <Ionicons name="today-outline" size={15} color={colors.textMuted}/>
              <AppText variant="caption" muted>{t("booking.dayLabel")}</AppText>
            </View>
            <AppText weight="semibold" style={styles.detailValue} numberOfLines={2}>
              {start.day}
            </AppText>
          </View>
        </View>
        <View style={styles.timePanel}>
          <View style={[styles.detailLabel,{flexDirection:isRTL?"row-reverse":"row"}]}>
            <Ionicons name="time-outline" size={16} color={colors.primary}/>
            <AppText variant="caption" muted>{t("booking.timeLabel")}</AppText>
          </View>
          <AppText weight="bold" forceLtr style={styles.timeValue} numberOfLines={2}>
            {timeRange}
          </AppText>
        </View>
      </View>:<AppText style={styles.errorText} testID="booking-invalid-slot">
        {t("booking.detailsUnavailable")}
      </AppText>}
      <View style={[styles.priceRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <View style={[styles.priceLabel,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <Ionicons name="wallet-outline" size={17} color={colors.primary}/>
          <AppText weight="medium">{t("booking.priceLabel")}</AppText>
        </View>
        <AppText variant="bodyLarge" weight="bold" style={styles.priceValue} forceLtr>
          {price??"—"}
        </AppText>
      </View>
    </Card>

    <View style={styles.noteSection}>
      <TextField
        compact={teamBooking} label={t("booking.noteOptional")}
        placeholder={t("booking.noteOptional")}
        value={note}
        onChangeText={setNote}
        editable={!busy&&!uncertain&&!quoteChanged}
        maxLength={500}
        multiline
        numberOfLines={3}
        style={styles.noteInput}
      />
    </View>

    <View style={[styles.recheck,{flexDirection:isRTL?"row-reverse":"row"}]}>
      <Ionicons name="shield-checkmark-outline" size={21} color={colors.primary}/>
      <AppText variant="caption" muted style={styles.recheckText}>
        {t("booking.serverRecheck")}
      </AppText>
    </View>

    {!isOnline?<AppText style={styles.warningText} accessibilityLiveRegion="polite">
      {t("booking.confirmNeedsInternet")}
    </AppText>:null}
    {error?<AppText style={styles.errorText} accessibilityLiveRegion="polite">
      {error}
    </AppText>:null}

    <View style={styles.actions}>
      <Pressable
        testID="booking-confirm-button"
        accessibilityRole="button"
        accessibilityLabel={t("booking.confirmButton")}
        accessibilityState={{disabled:!canConfirm,busy}}
        disabled={!canConfirm}
        onPress={()=>void confirm()}
        style={({pressed})=>[
          styles.confirmButton,
          teamBooking&&{minHeight:44,borderRadius:8,paddingVertical:5},
          !canConfirm&&styles.confirmDisabled,
          pressed&&canConfirm&&styles.confirmPressed,
        ]}
      >
        <View style={[styles.confirmContents,{flexDirection:isRTL?"row-reverse":"row"}]}>
          {busy?<ActivityIndicator color="#FFFFFF" size="small"/>:
            <Ionicons name="checkmark-circle-outline" size={21} color="#FFFFFF"/>}
          {/* Keep the label visible while submitting: a spinner alone
              looked like a blank primary button on Android. */}
          <AppText weight="bold" style={styles.confirmText}>
            {t("booking.confirmButton")}
          </AppText>
        </View>
      </Pressable>
      {uncertain?<Button variant="secondary" label={t("booking.myBookings")} onPress={()=>router.replace("/bookings")} disabled={busy}/>:null}
      {!uncertain&&!quoteChanged?<Button label={recurringText[language].title} variant="secondary" disabled={!canConfirm} onPress={()=>router.push({pathname:"/booking/recurring",params:{areaId:params.areaId,startsAt:params.startsAt,timeZone:params.timeZone,venueName:params.venueName}})}/>:null}
      <Button label={t("booking.backToVenue")} onPress={()=>smartBack()}
        variant="secondary" disabled={busy}/>
    </View>
  </Screen>;
}

const styles=StyleSheet.create({
  page:{gap:spacing.md,paddingTop:spacing.lg},
  heading:{alignItems:"center",gap:spacing.sm},
  headingIcon:{width:48,height:48,borderRadius:radius.md,
    alignItems:"center",justifyContent:"center",backgroundColor:colors.primarySoft},
  headingText:{flex:1,minWidth:0,gap:2},
  summaryCard:{padding:spacing.md,gap:spacing.md},
  venueRow:{alignItems:"center",gap:spacing.sm},
  venueIcon:{width:44,height:44,borderRadius:radius.md,
    alignItems:"center",justifyContent:"center",backgroundColor:colors.primarySoft},
  venueText:{flex:1,minWidth:0,gap:2},
  divider:{height:1,backgroundColor:colors.border},
  details:{gap:spacing.md},
  dateRow:{alignItems:"stretch",gap:spacing.sm},
  detailCell:{flex:1,minWidth:0,gap:spacing.xs},
  dateDivider:{width:1,backgroundColor:colors.border},
  detailLabel:{alignItems:"center",gap:spacing.xs},
  detailValue:{lineHeight:23},
  timePanel:{padding:spacing.sm+4,backgroundColor:colors.surfaceMuted,
    borderRadius:radius.md,gap:spacing.xs},
  timeValue:{fontSize:16,lineHeight:24,color:colors.text},
  priceRow:{alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",
    paddingTop:spacing.sm,borderTopWidth:1,borderColor:colors.border,gap:spacing.sm},
  priceLabel:{alignItems:"center",gap:spacing.xs},
  priceValue:{color:colors.primary,fontSize:19},
  noteSection:{gap:spacing.xs},
  noteInput:{minHeight:86,textAlignVertical:"top",paddingTop:spacing.sm+4},
  recheck:{gap:spacing.sm,padding:spacing.md,borderRadius:radius.md,
    backgroundColor:colors.primarySoft,alignItems:"flex-start"},
  recheckText:{flex:1,minWidth:0,lineHeight:19},
  warningText:{color:colors.warning},
  errorText:{color:colors.danger},
  actions:{gap:spacing.sm},
  confirmButton:{minHeight:touchTarget+6,borderRadius:radius.md,
    backgroundColor:colors.primary,alignItems:"center",justifyContent:"center",
    paddingVertical:spacing.sm,paddingHorizontal:spacing.md},
  confirmContents:{alignItems:"center",justifyContent:"center",gap:spacing.sm},
  confirmText:{color:"#FFFFFF",textAlign:"center"},
  confirmDisabled:{opacity:0.48},
  confirmPressed:{backgroundColor:colors.primaryPressed},
});

import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import type {AvailabilitySlotDto,PublicVenueDto} from "@leaguekick/contracts";
import {router} from "expo-router";
import {useEffect,useMemo,useRef,useState} from "react";
import {ActivityIndicator,Pressable,StyleSheet,View,useWindowDimensions} from "react-native";
import {venueApi} from "../../lib/api";
import {formatAppClock} from "../../lib/clock-display";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";

const dateFormatters=new Map<string,Intl.DateTimeFormat>();
const kabulDateFormatter=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kabul",year:"numeric",month:"2-digit",day:"2-digit"});
function previewDateFormatter(locale:string){
  const cached=dateFormatters.get(locale);
  if(cached)return cached;
  const formatter=new Intl.DateTimeFormat(locale,{timeZone:"UTC",calendar:"gregory",weekday:"short",day:"numeric",month:"short"});
  dateFormatters.set(locale,formatter);
  return formatter;
}

type Props={
  venue:Pick<PublicVenueDto,"id"|"name"|"timezone">;
  date:string;
  slots:AvailabilitySlotDto[];
  availableCount:number;
  snapshotAt?:string|undefined;
  onRefresh:()=>void;
  onSeeAll:()=>void;
};

/** Chips reflect the SAME venue/date/price/time filters as the directory count.
 * A tap verifies live inventory by exact court+start+end before opening confirm.
 * A chip never performs a booking or trusts a cached public search snapshot. */
export function VenueSlotShortcuts({venue,date,slots,availableCount,snapshotAt,onRefresh,onSeeAll}:Props){
  const {t,language,isRTL}=useLocale();
  const {width,fontScale}=useWindowDimensions();
  const stackSlots=width<340||fontScale>1.3;
  const tr=(key:string,params?:Record<string,string|number>)=>
    t(("booking.preview."+key) as never,params);
  const [checking,setChecking]=useState<string|null>(null);
  const [error,setError]=useState<"taken"|"connection"|null>(null);
  const [unavailable,setUnavailable]=useState<string|null>(null);
  const running=useRef(false);
  const active=useRef(true);
  const epoch=useRef(0);
  useEffect(()=>{
    active.current=true;
    return()=>{active.current=false;epoch.current++;};
  },[]);
  // New search snapshots invalidate previous stale-slot warnings and async taps.
  useEffect(()=>{
    epoch.current++;
    running.current=false;
    setChecking(null);setError(null);setUnavailable(null);
  },[date,snapshotAt,venue.id]);
  const locale=language==="en"?"en-GB":language;
  const readableDate=useMemo(()=>previewDateFormatter(locale).format(new Date(date+"T12:00:00Z")),[locale,date]);
  const keyFor=(slot:AvailabilitySlotDto)=>slot.areaId+"-"+slot.startsAt;
  async function checkAndContinue(slot:AvailabilitySlotDto){
    const key=keyFor(slot);
    if(running.current||unavailable===key)return;
    running.current=true;
    const attempt=++epoch.current;
    setChecking(key);setError(null);
    try{
      const fresh=await venueApi.availabilityLive(venue.id,date);
      if(!active.current||epoch.current!==attempt)return;
      if(fresh.venue.id!==venue.id||fresh.date!==date||!fresh.live)throw Error("Mismatch");
      const match=fresh.slots.find(candidate=>
        candidate.areaId===slot.areaId&&candidate.startsAt===slot.startsAt&&
        candidate.endsAt===slot.endsAt&&candidate.venueId===venue.id);
      if(!match){
        setUnavailable(key);setError("taken");
        return;
      }
      // Confirmation itself independently revalidates occupancy/price.
      // Even a recently changed price is shown as a quote, not charged here.
      router.push({pathname:"/booking/confirm",params:{
        venueId:venue.id,areaId:match.areaId,venueName:venue.name,
        startsAt:match.startsAt,endsAt:match.endsAt,
        priceAfn:String(match.priceAfn),timeZone:venue.timezone,
      }});
    }catch{
      if(active.current&&epoch.current===attempt)setError("connection");
    }finally{
      if(active.current&&epoch.current===attempt){
        setChecking(null);running.current=false;
      }
    }
  }
  const todayParts=kabulDateFormatter.formatToParts(new Date());
  const todayRecord=Object.fromEntries(todayParts.map(part=>[part.type,part.value]));
  const today=todayRecord.year+"-"+todayRecord.month+"-"+todayRecord.day;
  const dateLabel=date===today?t("booking.filter.today"):readableDate;
  const direction=isRTL?"row-reverse":"row";
  return <View testID="venue-slot-previews" style={styles.frame}>
    <View style={[styles.heading,{flexDirection:direction}]}>
      <View style={[styles.headingCopy,{flexDirection:direction}]}>
        <AppText variant="caption" weight="bold">{t("booking.card.availableSlots")}</AppText>
        <View style={styles.datePill}><AppText variant="caption" weight="semibold" style={styles.dateText}>{dateLabel}</AppText></View>
        <AppText variant="caption" weight="bold" style={{color:availableCount>0?colors.success:colors.textMuted}}>
          {t("booking.card.availableCount",{count:availableCount})}
        </AppText>
      </View>
      <Pressable testID="venue-preview-see-all" accessibilityRole="button"
        accessibilityLabel={tr("seeAll")} onPress={onSeeAll} style={[styles.seeAll,{flexDirection:direction}]}>
        <AppText variant="caption" weight="semibold" style={{color:colors.primary,flexShrink:1}}>{tr("seeAll")}</AppText>
        <Ionicons name={isRTL?"chevron-back":"chevron-forward"} size={16} color={colors.primary}/>
      </Pressable>
    </View>
    {!availableCount||slots.length===0?<View testID="venue-preview-empty" style={styles.empty}>
      <AppText variant="caption" muted>{tr("none")}</AppText>
    </View>:
    <View style={[styles.chips,{flexDirection:stackSlots?"column":isRTL?"row-reverse":"row"}]}>
      {slots.slice(0,3).map(slot=>{
        const key=keyFor(slot),busy=checking===key,blocked=unavailable===key;
        const clock=formatAppClock(slot.startsAt,venue.timezone);
        return <Pressable key={key} testID={"venue-preview-slot-"+key}
          accessibilityRole="button"
          accessibilityLabel={clock+", "+
            slot.priceAfn+" AFN"}
          accessibilityHint={tr("tapHint")+". "+tr("verifyNote")}
          accessibilityState={{busy,disabled:blocked||checking!==null}}
          disabled={blocked||checking!==null}
          onPress={()=>void checkAndContinue(slot)}
          style={({pressed})=>[styles.chip,blocked&&styles.disabled,pressed&&styles.pressed]}>
          {busy?<ActivityIndicator size="small" color={colors.primary}/>:null}
          <AppText weight="bold" variant="caption" forceLtr
            style={styles.time}>
            {clock}
          </AppText>
          <AppText weight="bold" variant="caption" forceLtr
            style={styles.price}>{slot.priceAfn} AFN</AppText>
        </Pressable>;
      })}
    </View>
    }
    {error?<View style={[styles.errorRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
      <Ionicons name="alert-circle-outline" size={16} color={colors.danger}/>
      <AppText variant="caption" accessibilityLiveRegion="polite"
        style={{color:colors.danger,flex:1}}>{tr(error)}</AppText>
      <Pressable accessibilityRole="button" onPress={onRefresh} testID="venue-preview-refresh" style={{minHeight:44,justifyContent:"center"}}>
        <AppText variant="caption" weight="bold" style={{color:colors.primary}}>
          {t("common.retry")}
        </AppText>
      </Pressable>
    </View>:null}
  </View>;
}
const styles=StyleSheet.create({
  frame:{gap:spacing.xs},
  heading:{gap:spacing.xs,alignItems:"center",flexWrap:"wrap",justifyContent:"space-between"},
  headingCopy:{flex:1,minWidth:126,alignItems:"center",gap:spacing.xs,flexWrap:"wrap"},
  datePill:{borderRadius:radius.sm,backgroundColor:colors.primarySoft,paddingHorizontal:6,paddingVertical:2},
  dateText:{color:colors.primary},
  seeAll:{minHeight:44,maxWidth:"46%",alignItems:"center",gap:2},
  chips:{gap:6,alignItems:"stretch"},
  chip:{flex:1,minWidth:0,minHeight:60,borderRadius:radius.md,
    backgroundColor:colors.primarySoft,alignItems:"center",justifyContent:"center",
    paddingHorizontal:2,paddingVertical:spacing.xs,gap:2},
  disabled:{opacity:0.45},
  pressed:{backgroundColor:colors.primaryBorder},
  time:{fontSize:13,lineHeight:19,color:colors.text,textAlign:"center"},
  price:{fontSize:12,lineHeight:18,color:colors.primary,textAlign:"center"},
  errorRow:{gap:spacing.xs,alignItems:"center"},
  empty:{paddingVertical:spacing.xs},
});

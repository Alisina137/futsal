import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import type {VenueDirectorySort} from "@leaguekick/contracts";
import {useState} from "react";
import {Pressable,StyleSheet,TextInput,View} from "react-native";
import {useLocale} from "../../providers/LocaleProvider";
import {formatClock12From24Hour} from "../../lib/clock-display";
import {TimeOfDayPickerField} from "../ui/TimeOfDayPickerField";
import {AppText} from "../ui/AppText";
import {OptionSelect} from "../ui/OptionSelect";

export type VenuePeriod="any"|"morning"|"afternoon"|"evening"|"custom";
export type VenueFilterDraft={
  date:string;period:VenuePeriod;startTime:string;endTime:string;
  availableOnly:boolean;minPrice:string;maxPrice:string;sort:VenueDirectorySort;
};
export const venueToday=()=>{
  const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kabul",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const row=Object.fromEntries(parts.map(x=>[x.type,x.value]));
  return row.year+"-"+row.month+"-"+row.day;
};
export const venueDateAdd=(date:string,n:number)=>
  new Date(Date.parse(date+"T12:00:00Z")+n*86400000).toISOString().slice(0,10);
export const newVenueFilters=():VenueFilterDraft=>({
  date:venueToday(),period:"any",startTime:"06:00",endTime:"23:00",
  availableOnly:false,minPrice:"",maxPrice:"",sort:"recommended",
});
const sortOptions:VenueDirectorySort[]=["recommended","nearest","lowestPrice","mostFollowed","availableSoonest"];
const periods:VenuePeriod[]=["any","morning","afternoon","evening","custom"];
const localeOf=(language:string)=>language==="en"?"en-GB":language;
const displayDate=(date:string,language:string)=>
  new Intl.DateTimeFormat(localeOf(language),{timeZone:"UTC",calendar:"gregory",weekday:"short",day:"numeric",month:"short",year:"numeric"})
    .format(new Date(date+"T12:00:00Z"));

type Props={
  value:VenueFilterDraft;onChange:(draft:VenueFilterDraft)=>void;
  hasSavedLocation:boolean;error:string|null;
};
export function VenueAdvancedFilters({value,onChange,hasSavedLocation,error}:Props){
  const {t,isRTL,language}=useLocale();
  const tr=(key:string)=>t(("booking.filter."+key) as never);
  const [advanced,setAdvanced]=useState(false);
  const today=venueToday(),limit=venueDateAdd(today,60);
  const tomorrow=venueDateAdd(today,1);
  function set<K extends keyof VenueFilterDraft>(key:K,next:VenueFilterDraft[K]){
    onChange({...value,[key]:next});
  }
  function chooseDate(date:string){
    if(date<today||date>limit)return;
    set("date",date);
  }
  const dateOptions=Array.from({length:61},(_,index)=>{
    const date=venueDateAdd(today,index);
    const prefix=index===0?tr("today"):index===1?tr("tomorrow"):null;
    const formatted=displayDate(date,language);
    return {value:date,label:prefix?prefix+" · "+formatted:formatted,testID:"venue-date-"+date};
  });
  const selectedDateLabel=value.date===today?tr("today"):value.date===tomorrow?tr("tomorrow"):displayDate(value.date,language);
  const custom=value.period==="custom";
  return <View testID="venue-advanced-filters" style={styles.root}>
    <View testID="venue-date-time-row" style={[styles.dateTimeRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
      <OptionSelect label={tr("date")} testID="venue-date-select" leadingIcon="calendar-outline" containerStyle={styles.halfField}
        value={value.date} displayValue={selectedDateLabel} options={dateOptions} onChange={chooseDate}/>
      <OptionSelect label={tr("time")} testID="venue-time-select" leadingIcon="time-outline" containerStyle={styles.halfField}
        value={value.period} options={periods.map(period=>({value:period,label:tr(period)}))}
        onChange={period=>set("period",period)}/>
    </View>
    {custom?<View style={styles.customTimes}>
      <TimeOfDayPickerField label={tr("from")} value={value.startTime}
        onChange={time=>set("startTime",time)}/>
      <TimeOfDayPickerField label={tr("to")} value={value.endTime}
        onChange={time=>set("endTime",time)}/>
      <AppText variant="caption" muted>
        {formatClock12From24Hour(value.startTime)} – {formatClock12From24Hour(value.endTime)}
      </AppText>
    </View>:null}
    <Pressable testID="venue-advanced-toggle" accessibilityRole="button"
      accessibilityState={{expanded:advanced}} onPress={()=>setAdvanced(!advanced)}
      style={[styles.expand,{flexDirection:isRTL?"row-reverse":"row"}]}>
      <Ionicons name="options-outline" size={18} color={colors.primary}/>
      <AppText weight="semibold" style={{color:colors.primary,flex:1}}>{tr("more")}</AppText>
      <Ionicons name={advanced?"chevron-up":"chevron-down"} color={colors.primary} size={18}/>
    </Pressable>
    {advanced?<View testID="venue-advanced-panel" style={styles.details}>
      <Pressable testID="venue-available-only" accessibilityRole="switch"
        accessibilityState={{checked:value.availableOnly}} onPress={()=>set("availableOnly",!value.availableOnly)}
        style={[styles.switchRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <AppText weight="medium" style={{flex:1}}>{tr("availableOnly")}</AppText>
        <Ionicons name={value.availableOnly?"checkbox":"square-outline"} size={24} color={colors.primary}/>
      </Pressable>
      <AppText weight="semibold">{tr("price")}</AppText>
      <View style={[styles.prices,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <View style={{flex:1,gap:4}}>
          <AppText variant="caption">{tr("minimum")}</AppText>
          <TextInput testID="venue-min-price" keyboardType="number-pad" maxLength={7}
            value={value.minPrice} onChangeText={s=>set("minPrice",s.replace(/[^0-9]/g,""))}
            placeholder="AFN" placeholderTextColor={colors.textMuted}
            accessibilityLabel={tr("minimum")} style={styles.priceInput}/>
        </View>
        <View style={{flex:1,gap:4}}>
          <AppText variant="caption">{tr("maximum")}</AppText>
          <TextInput testID="venue-max-price" keyboardType="number-pad" maxLength={7}
            value={value.maxPrice} onChangeText={s=>set("maxPrice",s.replace(/[^0-9]/g,""))}
            placeholder="AFN" placeholderTextColor={colors.textMuted}
            accessibilityLabel={tr("maximum")} style={styles.priceInput}/>
        </View>
      </View>
      <OptionSelect label={tr("sort")} testID="venue-sort-select" inlineLabel
        value={value.sort} options={sortOptions.map(sort=>({value:sort,label:tr(sort)}))}
        onChange={sort=>set("sort",sort)}/>
      {value.sort==="nearest"&&!hasSavedLocation?<AppText variant="caption" muted>
        {tr("locationRequired")}
      </AppText>:null}
    </View>:null}
    {error?<AppText variant="caption" accessibilityLiveRegion="polite"
      style={{color:colors.danger}}>{error}</AppText>:null}
  </View>;
}
const styles=StyleSheet.create({
  root:{gap:spacing.sm},
  dateTimeRow:{gap:spacing.sm,alignItems:"flex-end"},
  halfField:{flex:1,minWidth:0},
  customTimes:{gap:spacing.sm},
  expand:{padding:spacing.sm,alignItems:"center",gap:spacing.xs,
    borderRadius:radius.md,backgroundColor:colors.primarySoft},
  details:{gap:spacing.sm,paddingTop:spacing.sm},
  switchRow:{minHeight:44,alignItems:"center",gap:spacing.sm},
  prices:{gap:spacing.sm},
  priceInput:{minHeight:45,borderColor:colors.border,borderWidth:1,borderRadius:radius.md,
    paddingHorizontal:spacing.md,color:colors.text,backgroundColor:colors.surface},
});

import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import type {VenueDirectorySort,VenueAmenity} from "@leaguekick/contracts";
import {useMemo,useState} from "react";
import {Pressable,StyleSheet,TextInput,View,useWindowDimensions} from "react-native";
import {useLocale} from "../../providers/LocaleProvider";
import {formatClock12From24Hour} from "../../lib/clock-display";
import {TimeOfDayPickerField} from "../ui/TimeOfDayPickerField";
import {AppText} from "../ui/AppText";
import {OptionSelect} from "../ui/OptionSelect";
import {normalizeVenuePriceInput,activeVenueFilterKeys,clearVenueFilter,isTonightVenueFilter,tonightVenueFilters,type VenueFilterKey} from "../../lib/venue-filter-actions";

export type VenuePeriod="any"|"morning"|"afternoon"|"evening"|"custom";
export type VenueFilterDraft={
  date:string;period:VenuePeriod;startTime:string;endTime:string;
  availableOnly:boolean;minPrice:string;maxPrice:string;sort:VenueDirectorySort;amenities?:VenueAmenity[];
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
  availableOnly:false,minPrice:"",maxPrice:"",sort:"recommended",amenities:[],
});
const facilityOptions:VenueAmenity[]=["LIGHTING","PARKING","CHANGING_ROOM","SHOWERS","TOILETS","SEATING","DRINKING_WATER","EQUIPMENT_RENTAL"];
const sortOptions:VenueDirectorySort[]=["recommended","nearest","lowestPrice","mostFollowed","availableSoonest"];
const periods:VenuePeriod[]=["any","morning","afternoon","evening","custom"];
const localeOf=(language:string)=>language==="en"?"en-GB":language;
const displayDate=(date:string,language:string)=>
  new Intl.DateTimeFormat(localeOf(language),{timeZone:"UTC",calendar:"gregory",weekday:"short",day:"numeric",month:"short",year:"numeric"})
    .format(new Date(date+"T12:00:00Z"));

type Props={
  value:VenueFilterDraft;onChange:(draft:VenueFilterDraft)=>void;
  hasSavedLocation:boolean;error:string|null;
  onApply:(draft:VenueFilterDraft)=>void;
  savedActions?:{busy:boolean;saveLabel:string;restoreLabel:string;onSave:()=>void;onRestore:()=>void}|undefined;
};
export function VenueAdvancedFilters({value,onChange,onApply,hasSavedLocation,error,savedActions}:Props){
  const {t,isRTL,language}=useLocale();
  const tr=(key:string)=>t(("booking.filter."+key) as never);
  const {width,fontScale}=useWindowDimensions();
  const stack=width<340||fontScale>1.3;
  const [advanced,setAdvanced]=useState(false);
  const [savedOpen,setSavedOpen]=useState(false);
  const today=venueToday(),limit=venueDateAdd(today,60);
  const tomorrow=venueDateAdd(today,1);
  function set<K extends keyof VenueFilterDraft>(key:K,next:VenueFilterDraft[K]){
    onChange({...value,[key]:next});
  }
  function chooseDate(date:string){
    if(date<today||date>limit)return;
    set("date",date);
  }
  const dateOptions=useMemo(()=>Array.from({length:61},(_,index)=>{
    const date=venueDateAdd(today,index);
    const prefix=index===0?tr("today"):index===1?tr("tomorrow"):null;
    const formatted=displayDate(date,language);
    return {value:date,label:prefix?prefix+" · "+formatted:formatted,testID:"venue-date-"+date};
  }),[today,language,t]);
  const selectedDateLabel=value.date===today?tr("today"):value.date===tomorrow?tr("tomorrow"):displayDate(value.date,language);
  const custom=value.period==="custom";
  const activeKeys=activeVenueFilterKeys(value,today);
  const tonight=isTonightVenueFilter(value,today);
  const direction=isRTL?"row-reverse":"row";
  const chipLabel=(key:VenueFilterKey)=>{
    switch(key){
      case "date":return selectedDateLabel;
      case "period":return custom?formatClock12From24Hour(value.startTime)+" – "+formatClock12From24Hour(value.endTime):tr(value.period);
      case "availableOnly":return tr("quickAvailable");
      case "minPrice":return tr("minimum")+": "+value.minPrice+" AFN";
      case "maxPrice":return tr("maximum")+": "+value.maxPrice+" AFN";
      case "sort":return tr(value.sort);
      default:return t(("vd2.amenity."+key.slice("amenity:".length)) as never);
    }
  };
  return <View testID="venue-advanced-filters" style={styles.root}>
    <View testID="venue-date-time-row" style={[styles.dateTimeRow,{flexDirection:stack?"column":isRTL?"row-reverse":"row"}]}>
      <OptionSelect label={tr("date")} testID="venue-date-select" leadingIcon="calendar-outline" containerStyle={stack?styles.fullField:styles.halfField}
        value={value.date} displayValue={selectedDateLabel} options={dateOptions} onChange={chooseDate}/>
      <OptionSelect label={tr("time")} testID="venue-time-select" leadingIcon="time-outline" containerStyle={stack?styles.fullField:styles.halfField}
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
    <View testID="venue-filter-quick-actions" style={[styles.quickRow,{flexDirection:stack?"column":direction}]}>
      <Pressable testID="venue-quick-available" accessibilityRole="switch" accessibilityState={{checked:value.availableOnly}}
        onPress={()=>set("availableOnly",!value.availableOnly)}
        style={[styles.quickAction,{flexDirection:direction},value.availableOnly&&styles.quickSelected]}>
        <Ionicons name={value.availableOnly?"checkmark-circle":"checkmark-circle-outline"} size={18} color={colors.primary}/>
        <AppText variant="caption" weight="semibold" style={styles.quickLabel}>{tr("quickAvailable")}</AppText>
      </Pressable>
      <Pressable testID="venue-quick-tonight" accessibilityRole="button" accessibilityState={{selected:tonight}}
        onPress={()=>onApply(tonightVenueFilters(value,today))}
        style={[styles.quickAction,{flexDirection:direction},tonight&&styles.quickSelected]}>
        <Ionicons name="moon-outline" size={18} color={colors.primary}/>
        <AppText variant="caption" weight="semibold" style={styles.quickLabel}>{tr("quickTonight")}</AppText>
      </Pressable>
    </View>
    <View style={[styles.filterHeader,{flexDirection:direction}]}>
      <Pressable testID="venue-advanced-toggle" accessibilityRole="button"
        accessibilityState={{expanded:advanced}} onPress={()=>setAdvanced(!advanced)}
        accessibilityLabel={tr("more")+", "+tr("activeCount").replace("{count}",String(activeKeys.length))}
        style={[styles.expand,{flexDirection:direction}]}>
        <Ionicons name="options-outline" size={18} color={colors.primary}/>
        <AppText weight="semibold" variant="caption" style={{color:colors.primary,flex:1}}>{tr("more")}</AppText>
        {activeKeys.length>0?<View style={styles.count}><AppText variant="caption" weight="bold" style={styles.countText}>{activeKeys.length}</AppText></View>:null}
        <Ionicons name={advanced?"chevron-up":"chevron-down"} color={colors.primary} size={18}/>
      </Pressable>
      <Pressable testID="venue-filter-reset" accessibilityRole="button" accessibilityState={{disabled:activeKeys.length===0}}
        disabled={activeKeys.length===0} onPress={()=>onApply(newVenueFilters())}
        style={[styles.reset,activeKeys.length===0&&styles.disabled]}>
        <AppText variant="caption" weight="semibold" style={{color:colors.primary}}>{tr("resetAdvanced")}</AppText>
      </Pressable>
    </View>
    {activeKeys.length>0?<View testID="venue-active-filter-chips" style={[styles.activeChips,{flexDirection:direction}]}>
      {activeKeys.map(key=><Pressable key={key} testID={"venue-clear-filter-"+key}
        accessibilityRole="button" accessibilityLabel={tr("removeFilter")+": "+chipLabel(key)}
        onPress={()=>onApply(clearVenueFilter(value,key,today))}
        style={[styles.activeChip,{flexDirection:direction}]}>
        <AppText variant="caption" weight="medium" style={styles.chipLabel}>{chipLabel(key)}</AppText>
        <Ionicons name="close" size={16} color={colors.primary}/>
      </Pressable>)}
    </View>:null}
    {advanced?<View testID="venue-advanced-panel" style={styles.details}>
      <Pressable testID="venue-available-only" accessibilityRole="switch"
        accessibilityState={{checked:value.availableOnly}} onPress={()=>set("availableOnly",!value.availableOnly)}
        style={[styles.switchRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <AppText weight="medium" style={{flex:1}}>{tr("availableOnly")}</AppText>
        <Ionicons name={value.availableOnly?"checkbox":"square-outline"} size={24} color={colors.primary}/>
      </Pressable>
      <AppText weight="semibold">{tr("price")}</AppText>
      <View style={[styles.prices,{flexDirection:stack?"column":isRTL?"row-reverse":"row"}]}>
        <View style={{flex:1,gap:4}}>
          <AppText variant="caption">{tr("minimum")}</AppText>
          <TextInput testID="venue-min-price" keyboardType="number-pad" maxLength={7}
            value={value.minPrice} onChangeText={s=>set("minPrice",normalizeVenuePriceInput(s))}
            placeholder="AFN" placeholderTextColor={colors.textMuted}
            accessibilityLabel={tr("minimum")} style={styles.priceInput}/>
        </View>
        <View style={{flex:1,gap:4}}>
          <AppText variant="caption">{tr("maximum")}</AppText>
          <TextInput testID="venue-max-price" keyboardType="number-pad" maxLength={7}
            value={value.maxPrice} onChangeText={s=>set("maxPrice",normalizeVenuePriceInput(s))}
            placeholder="AFN" placeholderTextColor={colors.textMuted}
            accessibilityLabel={tr("maximum")} style={styles.priceInput}/>
        </View>
      </View>
      <AppText weight="semibold">{tr("facilities")}</AppText>
      <AppText variant="caption" muted>{tr("facilitiesHint")}</AppText>
      <View testID="venue-facility-filters" style={[styles.activeChips,{flexDirection:direction}]}>
        {facilityOptions.map(amenity=>{
          const selected=(value.amenities??[]).includes(amenity);
          return <Pressable key={amenity} testID={"venue-facility-"+amenity}
            accessibilityRole="checkbox" accessibilityState={{checked:selected}}
            onPress={()=>set("amenities",selected?(value.amenities??[]).filter(item=>item!==amenity):[...(value.amenities??[]),amenity])}
            style={[styles.facilityOption,{flexDirection:direction},selected&&styles.quickSelected]}>
            <Ionicons name={selected?"checkbox":"square-outline"} size={18} color={colors.primary}/>
            <AppText variant="caption" style={styles.chipLabel}>{t(("vd2.amenity."+amenity) as never)}</AppText>
          </Pressable>;
        })}
      </View>
      <OptionSelect label={tr("sort")} testID="venue-sort-select" inlineLabel
        value={value.sort} options={sortOptions.map(sort=>({value:sort,label:tr(sort)}))}
        onChange={sort=>set("sort",sort)}/>
      {value.sort==="nearest"&&!hasSavedLocation?<AppText variant="caption" muted>
        {tr("locationRequired")}
      </AppText>:null}
    </View>:null}
    {savedActions?<View style={styles.savedSection}>
      <Pressable testID="venue-saved-filters-toggle" accessibilityRole="button" accessibilityState={{expanded:savedOpen,disabled:savedActions.busy}}
        disabled={savedActions.busy} onPress={()=>setSavedOpen(open=>!open)}
        style={[styles.savedToggle,{flexDirection:direction}]}>
        <Ionicons name="bookmark-outline" color={colors.primary} size={18}/>
        <AppText variant="caption" weight="semibold" style={{flex:1,color:colors.primary}}>{tr("savedMenu")}</AppText>
        <Ionicons name={savedOpen?"chevron-up":"chevron-down"} color={colors.primary} size={18}/>
      </Pressable>
      {savedOpen?<View testID="venue-saved-filters-menu" style={styles.savedMenu}>
        <Pressable testID="venue-save-filters" accessibilityRole="button" disabled={savedActions.busy}
          onPress={()=>{setSavedOpen(false);savedActions.onSave();}} style={[styles.savedItem,{flexDirection:direction}]}>
          <Ionicons name="save-outline" size={18} color={colors.primary}/><AppText style={{flex:1}} variant="caption">{savedActions.saveLabel}</AppText>
        </Pressable>
        <Pressable testID="venue-restore-filters" accessibilityRole="button" disabled={savedActions.busy}
          onPress={()=>{setSavedOpen(false);savedActions.onRestore();}} style={[styles.savedItem,{flexDirection:direction}]}>
          <Ionicons name="refresh-outline" size={18} color={colors.primary}/><AppText style={{flex:1}} variant="caption">{savedActions.restoreLabel}</AppText>
        </Pressable>
      </View>:null}
    </View>:null}
    {error?<AppText variant="caption" accessibilityLiveRegion="polite"
      style={{color:colors.danger}}>{error}</AppText>:null}
  </View>;
}
const styles=StyleSheet.create({
  root:{gap:spacing.sm},
  dateTimeRow:{gap:spacing.sm,alignItems:"flex-end"},
  halfField:{flex:1,minWidth:0},
  fullField:{width:"100%",minWidth:0},
  customTimes:{gap:spacing.sm},
  quickRow:{gap:spacing.sm},
  quickAction:{flex:1,minWidth:0,minHeight:44,paddingHorizontal:spacing.sm,paddingVertical:spacing.xs,
    borderWidth:1,borderColor:colors.border,borderRadius:radius.md,alignItems:"center",justifyContent:"center",gap:spacing.xs,backgroundColor:colors.surface},
  quickSelected:{backgroundColor:colors.primarySoft,borderColor:colors.primary},
  quickLabel:{color:colors.primary,flexShrink:1},
  filterHeader:{alignItems:"center",gap:spacing.xs},
  expand:{flex:1,minWidth:0,minHeight:44,padding:spacing.sm,alignItems:"center",gap:spacing.xs,
    borderRadius:radius.md,backgroundColor:colors.primarySoft},
  count:{minWidth:23,minHeight:23,borderRadius:radius.pill,backgroundColor:colors.primary,alignItems:"center",justifyContent:"center",paddingHorizontal:spacing.xs},
  countText:{color:colors.onPrimary},
  reset:{minHeight:44,justifyContent:"center",paddingHorizontal:spacing.sm},
  disabled:{opacity:.45},
  activeChips:{flexWrap:"wrap",gap:spacing.xs},
  activeChip:{maxWidth:"100%",minHeight:44,borderRadius:radius.pill,backgroundColor:colors.primarySoft,
    paddingHorizontal:spacing.sm,paddingVertical:spacing.xs,alignItems:"center",gap:spacing.xs},
  chipLabel:{color:colors.primary,flexShrink:1},
  facilityOption:{minHeight:44,maxWidth:"100%",borderRadius:radius.md,borderWidth:1,borderColor:colors.border,paddingHorizontal:spacing.sm,paddingVertical:spacing.xs,alignItems:"center",gap:spacing.xs},
  savedSection:{gap:spacing.xs},
  savedToggle:{minHeight:44,alignItems:"center",gap:spacing.sm,paddingHorizontal:spacing.sm},
  savedMenu:{borderWidth:1,borderColor:colors.border,borderRadius:radius.md,backgroundColor:colors.surface,paddingHorizontal:spacing.sm},
  savedItem:{minHeight:44,alignItems:"center",gap:spacing.sm,paddingVertical:spacing.xs},
  details:{gap:spacing.sm,paddingTop:spacing.sm},
  switchRow:{minHeight:44,alignItems:"center",gap:spacing.sm},
  prices:{gap:spacing.sm},
  priceInput:{minHeight:45,borderColor:colors.border,borderWidth:1,borderRadius:radius.md,
    paddingHorizontal:spacing.md,color:colors.text,backgroundColor:colors.surface},
});

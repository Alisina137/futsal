import {ownerConfirm} from "../../../../src/lib/owner-confirmation";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, radius, spacing } from "@leaguekick/design-tokens";
import type { VenueTimetableConflict, VenueTimetableDto, VenueTimetableListResponse } from "@leaguekick/contracts";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { ownerApi } from "../../../../src/lib/api";
import { formatCalendarDate } from "../../../../src/lib/timetable-calendar";
import {formatCompetitionDateTime} from "../../../../src/lib/date-time";
import { AppText } from "../../../../src/components/ui/AppText";
import { Button } from "../../../../src/components/ui/Button";
import { Card } from "../../../../src/components/ui/Card";
import { DataLoadingState } from "../../../../src/components/ui/DataLoadingState";
import { Screen } from "../../../../src/components/ui/Screen";
import { useAuth } from "../../../../src/providers/AuthProvider";
import { useLocale } from "../../../../src/providers/LocaleProvider";

export default function WeeklyTimetableScreen(){
  const {session}=useAuth();
  const {t,language}=useLocale();
  const token=session?.accessToken;
  const [data,setData]=useState<VenueTimetableListResponse|null>(null);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState<string|null>(null);
  const [error,setError]=useState<string|null>(null);
  const [conflicts,setConflicts]=useState<VenueTimetableConflict[]>([]);
  const [preview,setPreview]=useState<{token:string;item:VenueTimetableDto}|null>(null);
  const activeToken=useRef(token);activeToken.current=token;
  const generation=useRef(0);
  const writeLock=useRef(false);

  const load=useCallback(async()=>{
    if(!token)return;
    const request=++generation.current;
    setLoading(true);setError(null);setPreview(null);setConflicts([]);setData(null);
    try{const result=await ownerApi.timetables(token);if(request===generation.current&&activeToken.current===token)setData(result);}
    catch{if(request===generation.current&&activeToken.current===token)setError(t("schedule.loadTimetableError"));}
    finally{if(request===generation.current&&activeToken.current===token)setLoading(false);}
  },[t,token]);

  useFocusEffect(useCallback(()=>{void load();return()=>{generation.current++;setPreview(null);setConflicts([]);};},[load]));

  // Navigate with a source identifier only. A draft must not be created until
  // the owner deliberately taps Save draft (or Publish) in the editor.
  function openUnsavedVersion(item:VenueTimetableDto){
    router.push({pathname:"/owner/timetable/edit",
      params:{sourceTimetableId:item.id}});
  }

  async function previewPublication(item:VenueTimetableDto){
    if(!token||busy||writeLock.current)return;
    writeLock.current=true;
    const request=generation.current;
    setBusy(`preview-${item.id}`);setError(null);setPreview(null);setConflicts([]);
    try{
      const result=await ownerApi.previewTimetable(token,item);
      if(activeToken.current!==token||request!==generation.current)return;
      setConflicts(result.conflicts);
      if(!result.conflicts.length)setPreview({token,item});
    }catch{if(activeToken.current===token&&request===generation.current)setError(t("schedule.phase28.previewError"));}
    finally{writeLock.current=false;setBusy(null);}
  }

  async function publish(item:VenueTimetableDto){
    if(!token||busy||writeLock.current||preview?.token!==token||preview.item.id!==item.id)return;
    writeLock.current=true;
    const request=generation.current;
    setBusy(`publish-${item.id}`);setError(null);setConflicts([]);setPreview(null);
    try{
      const result=await ownerApi.publishTimetable(token,item.id,item.updatedAt);
      if(activeToken.current!==token||request!==generation.current)return;
      if(result.conflicts.length)setConflicts(result.conflicts);
      else await load();
    }catch{if(activeToken.current===token&&request===generation.current)setError(t("schedule.publishTimetableError"));}
    finally{writeLock.current=false;setBusy(null);}
  }

  function deleteDraft(item:VenueTimetableDto){
    if(!token)return;
    ownerConfirm(t("schedule.deleteDraftTitle"),t("schedule.deleteDraftBody"),[
      {text:t("common.cancel"),style:"cancel"},
      {text:t("schedule.deleteDraft"),style:"destructive",onPress:()=>void(async()=>{
        setBusy(`delete-${item.id}`);
        try{await ownerApi.deleteTimetable(token,item.id);await load();}
        catch{setError(t("schedule.deleteTimetableError"));}
        finally{setBusy(null);}
      })()},
    ]);
  }

  function deleteHistory(item:VenueTimetableDto){
    if(!token||busy)return;
    ownerConfirm(
      t("schedule.deleteArchivedTitle"),
      `${item.name}\n\n${t("schedule.deleteArchivedBody")}`,
      [
        {text:t("common.cancel"),style:"cancel"},
        {text:t("schedule.deleteArchived"),style:"destructive",onPress:()=>void(async()=>{
          setBusy(`delete-history-${item.id}`);setError(null);
          try{
            await ownerApi.deleteArchivedTimetable(token,item.id);
            // Remove from the archived list immediately without flashing
            // the full-page loading skeleton after a successful deletion.
            setData(previous=>previous?{
              ...previous,archived:previous.archived.filter(version=>version.id!==item.id),
            }:null);
          }catch{setError(t("schedule.deleteArchivedError"));}
          finally{setBusy(null);}
        })()},
      ],
    );
  }

  async function archive(item:VenueTimetableDto){
    if(!token)return;
    setBusy(`archive-${item.id}`);
    try{await ownerApi.archiveTimetable(token,item.id);await load();}
    catch{setError(t("schedule.archiveTimetableError"));}
    finally{setBusy(null);}
  }

  if(loading)return <Screen embedded><DataLoadingState variant="list" minHeight={460}/></Screen>;

  return <Screen embedded>
    <Card style={styles.pageHeader} testID="owner-weekly-header">
      <View style={styles.headerCopy}>
        <View style={styles.titleRow}>
          <View style={styles.headingIcon}>
            <Ionicons name="calendar-outline" size={23} color={colors.primary}/>
          </View>
          <AppText variant="title" weight="bold" style={styles.headerTitle}>
            {t("schedule.subnav.weekly")}
          </AppText>
        </View>
        <AppText muted style={styles.headerDescription}>
          {t("schedule.weeklyIntro")}
        </AppText>
      </View>
      <Button label={t("schedule.createWeekly")}
        onPress={()=>router.push("/owner/timetable/edit")}
        style={styles.headerButton}/>
    </Card>

    {error?<Card style={styles.errorCard}>
      <AppText style={{color:colors.danger}}>{error}</AppText>
      <Button label={t("common.retry")} onPress={()=>void load()} variant="secondary"/>
    </Card>:null}

    {conflicts.length?<Card style={styles.conflictCard}>
      <View style={styles.titleRow}>
        <Ionicons name="warning-outline" size={22} color={colors.warning}/>
        <AppText variant="bodyLarge" weight="bold" style={{flex:1}}>{t("schedule.publishConflictTitle")}</AppText>
      </View>
      <AppText>{t("schedule.publishConflictBody")}</AppText>
      <AppText weight="bold">{t("schedule.conflictCount",{count:conflicts.length})}</AppText>
      {conflicts.slice(0,10).map((item,index)=><View key={`${item.areaId}-${item.startsAt}-${index}`} style={styles.conflictRow}>
        <AppText weight="semibold">{item.areaName} · {item.title}</AppText>
        <AppText variant="caption" muted forceLtr>{formatCompetitionDateTime(item.startsAt,language)} → {formatCompetitionDateTime(item.endsAt,language)}</AppText>
      </View>)}
    </Card>:null}

    {preview&&preview.token===token?<Card testID="phase28-weekly-preview">
      <AppText weight="bold">{preview.item.name}</AppText>
      <AppText>{t("schedule.phase28.previewClear")}</AppText>
      <Button label={t("schedule.publish")} onPress={()=>void publish(preview.item)} disabled={Boolean(busy)}/>
      <Button label={t("common.cancel")} onPress={()=>setPreview(null)} variant="secondary"/>
    </Card>:null}

    <Section title={t("schedule.currentTimetable")}>
      {data?.current?<VersionCard
        item={data.current}
        language={language}
        t={t}
        actions={[
          {label:t("schedule.updateTimetable"),onPress:()=>openUnsavedVersion(data.current!)},
        ]}
      />:<AppText muted>{t("schedule.noTimetable")}</AppText>}
    </Section>

    <Section title={t("schedule.draftTimetables")}>
      {data?.drafts.length?data.drafts.map((item)=><VersionCard
        key={item.id}
        item={item}
        language={language}
        t={t}
        actions={[
          {label:t("schedule.editWeekly"),onPress:()=>router.push({pathname:"/owner/timetable/edit",params:{timetableId:item.id}})},
          {label:t("schedule.phase28.preview"),onPress:()=>void previewPublication(item),loading:busy===`preview-${item.id}`},
          {label:t("schedule.duplicate"),onPress:()=>openUnsavedVersion(item)},
          {label:t("schedule.deleteDraft"),onPress:()=>deleteDraft(item),danger:true,loading:busy===`delete-${item.id}`},
        ]}
      />):<AppText muted>{t("schedule.noEvents")}</AppText>}
    </Section>

    {data?.future.length?<Section title={t("schedule.futureTimetables")}>
      {data.future.map((item)=><VersionCard
        key={item.id}
        item={item}
        language={language}
        t={t}
        actions={[
          {label:t("schedule.newVersion"),onPress:()=>openUnsavedVersion(item)},
          {label:t("schedule.archiveTimetable"),onPress:()=>void archive(item),loading:busy===`archive-${item.id}`},
        ]}
      />)}
    </Section>:null}

    {data?.archived.length?<Section title={t("schedule.archivedTimetables")}>
      {data.archived.map((item)=><VersionCard
        key={item.id}
        item={item}
        language={language}
        t={t}
        actions={[
          {label:t("schedule.newVersion"),onPress:()=>openUnsavedVersion(item)},
          {label:t("schedule.deleteArchived"),onPress:()=>deleteHistory(item),danger:true,
            loading:busy===`delete-history-${item.id}`},
        ]}
      />)}
    </Section>:null}
  </Screen>;
}

function Section({title,children}:{title:string;children:ReactNode}){
  return <Card>
    <AppText variant="bodyLarge" weight="bold">{title}</AppText>
    {children}
  </Card>;
}

function VersionCard({
  item,language,t,actions,
}:{
  item:VenueTimetableDto;
  language:"fa-AF"|"ps-AF"|"en";
  t:ReturnType<typeof useLocale>["t"];
  actions:Array<{label:string;onPress:()=>void;danger?:boolean;loading?:boolean}>;
}){
  return <View style={styles.versionCard}>
    <View style={styles.titleRow}>
      <View style={{flex:1,gap:2}}>
        <AppText weight="bold">{item.name}</AppText>
        <AppText variant="caption" muted>
          {formatCalendarDate(item.effectiveFrom,language,{year:"numeric",month:"long",day:"numeric"})}
          {" → "}
          {item.effectiveUntil
            ?formatCalendarDate(item.effectiveUntil,language,{year:"numeric",month:"long",day:"numeric"})
            :t("schedule.forever")}
        </AppText>
      </View>
      <View style={styles.statusBadge}>
        <AppText variant="caption" weight="bold" style={{color:colors.primary}}>
          {t(`schedule.status.${item.status}` as never)}
        </AppText>
      </View>
    </View>
    <AppText variant="caption" muted forceLtr>
      {item.defaultSlotDurationMinutes} min · +{item.bufferMinutes} min
    </AppText>
    <View style={styles.actions}>
      {actions.map((action)=><Button
        key={action.label}
        label={action.label}
        onPress={action.onPress}
        loading={action.loading??false}
        variant={action.danger?"danger":"secondary"}
        style={styles.actionButton}
      />)}
    </View>
  </View>;
}

const styles=StyleSheet.create({
  pageHeader:{gap:spacing.md,padding:spacing.md,alignItems:"stretch",
    backgroundColor:colors.primarySoft},
  headerCopy:{gap:spacing.sm,width:"100%"},
  headingIcon:{width:42,height:42,borderRadius:radius.md,backgroundColor:colors.surface,
    alignItems:"center",justifyContent:"center",flexShrink:0},
  headerTitle:{flex:1,minWidth:0,flexShrink:1},
  headerDescription:{lineHeight:23},
  headerButton:{width:"100%",alignSelf:"stretch"},
  errorCard:{borderColor:colors.danger},
  conflictCard:{borderColor:colors.warning},
  titleRow:{flexDirection:"row",alignItems:"center",gap:spacing.sm},
  conflictRow:{paddingVertical:spacing.sm,borderBottomWidth:1,borderBottomColor:colors.border},
  versionCard:{padding:spacing.sm,borderRadius:radius.md,borderWidth:1,borderColor:colors.border,gap:spacing.sm},
  statusBadge:{paddingHorizontal:spacing.sm,paddingVertical:spacing.xs,borderRadius:radius.pill,backgroundColor:colors.primarySoft},
  actions:{flexDirection:"row",flexWrap:"wrap",gap:spacing.sm},
  actionButton:{flexGrow:1,minWidth:135},
});
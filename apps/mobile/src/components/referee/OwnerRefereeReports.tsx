import {colors,spacing,radius} from "@leaguekick/design-tokens";
import {useCallback,useEffect,useRef,useState} from "react";
import {Linking,Pressable,View,StyleSheet} from "react-native";
import {refereeCareerApi,refereePhase2Api,type OrganizerRefereeReport} from "../../lib/api";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {Card} from "../ui/Card";
import {TextField} from "../ui/TextField";

export function OwnerRefereeReports({token,competitionId,onApproved}:{
  token:string;competitionId:string;onApproved:()=>void;
}){
  const {t}=useLocale();
  const tr=(key:string)=>t(("rf2."+key) as never);
  const scope=token+":"+competitionId;
  const currentScope=useRef(scope);currentScope.current=scope;
  const requestRef=useRef<string|null>(null);
  const generation=useRef(0);
  const [reports,setReports]=useState<OrganizerRefereeReport[]>([]);
  const [expanded,setExpanded]=useState<string|null>(null);
  const [feedback,setFeedback]=useState("");
  const [confirmImpact,setConfirmImpact]=useState(false);
  const [reviewConfirmation,setReviewConfirmation]=useState<{
    matchId:string;action:"APPROVE"|"RETURN";
  }|null>(null);
  const [busy,setBusy]=useState<string|null>(null);
  const [error,setError]=useState<string|null>(null);
  const load=useCallback(async()=>{
    const version=++generation.current;
    try{const result=await refereePhase2Api.organizerReports(token,competitionId);
      if(currentScope.current!==scope||generation.current!==version)return;
      setReports(result.reports);setError(null);}
    catch(e){if(currentScope.current===scope&&generation.current===version)setError(e instanceof Error?e.message:tr("loadFailed"));}
  },[token,competitionId,t]);
  useEffect(()=>{setReports([]);setExpanded(null);setFeedback("");setConfirmImpact(false);setReviewConfirmation(null);setBusy(null);void load();return()=>{generation.current++;};},[load]);
  async function review(matchId:string,action:"APPROVE"|"RETURN"){
    if(busy||requestRef.current===scope)return;
    const report=reports.find(r=>r.matchId===matchId);
    if(!report)return;
    requestRef.current=scope;
    setBusy(matchId);setError(null);
    try{
      await refereePhase2Api.review(token,matchId,action,feedback,confirmImpact,report.revision);
      if(currentScope.current!==scope)return;
      setExpanded(null);setFeedback("");setConfirmImpact(false);
      setReviewConfirmation(null);
      await load();if(currentScope.current===scope&&action==="APPROVE")onApproved();
    }catch(e){if(currentScope.current===scope)setError(e instanceof Error?e.message:tr("actionFailed"));}
    finally{if(requestRef.current===scope)requestRef.current=null;if(currentScope.current===scope)setBusy(null);}
  }
  async function download(matchId:string){
    setBusy(matchId);setError(null);
    try{
      const {token:ticket}=await refereeCareerApi.pdfTicket(token,matchId,true);
      await Linking.openURL(refereeCareerApi.pdfUrl(ticket));
    }catch(e){setError(e instanceof Error?e.message:tr("actionFailed"));}
    finally{setBusy(null);}
  }
  return <View style={{gap:spacing.sm}}>
    <AppText variant="bodyLarge" weight="bold">{tr("ownerReports")}</AppText>
    <AppText variant="caption" muted>{tr("approvalHint")}</AppText>
    {error?<Card><AppText style={{color:colors.danger}}>{error}</AppText>
      <Button variant="secondary" label={tr("retry")} onPress={()=>void load()}/></Card>:null}
    {reports.length===0?<Card><AppText muted>{tr("noReports")}</AppText></Card>:null}
    {reports.map(report=><Card key={report.matchId} style={{gap:spacing.sm}}>
      <View style={styles.header}>
        <View style={{flex:1,gap:spacing.xs}}>
          <AppText weight="bold">{report.homeTeamName} VS {report.awayTeamName}</AppText>
          <AppText variant="caption" muted>{report.refereeName}</AppText>
          <AppText variant="caption" muted>{tr("reportStatus")}: {tr("status."+report.status)}</AppText>
        </View>
        <AppText variant="title" weight="bold">
          {report.score.homeScore} : {report.score.awayScore}</AppText>
      </View>
      <Button label={expanded===report.matchId?tr("hideReport"):tr("viewReport")}
        variant="secondary" onPress={()=>{setExpanded(old=>old===report.matchId?null:report.matchId);
          setFeedback("");setConfirmImpact(false);setReviewConfirmation(null);}}/>
      {expanded===report.matchId?<View style={{gap:spacing.sm}}>
        <AppText weight="semibold">{tr("summary")}</AppText>
        <AppText muted>{report.summary||"—"}</AppText>
        <AppText weight="semibold">{tr("timeline")}</AppText>
        {report.events.map(event=><View key={event.id} style={styles.line}>
          <AppText>{tr("kind."+event.kind)} · {event.side?tr("side."+event.side):""}</AppText>
          <AppText variant="caption" muted>{tr("period")} {event.period} · {Math.floor(event.elapsedSeconds/60)}:{String(event.elapsedSeconds%60).padStart(2,"0")}</AppText>
          {event.details?<AppText variant="caption" muted>{event.details}</AppText>:null}
        </View>)}
        {report.status==="APPROVED"?<Button label={t("rf3.downloadPdf")} variant="secondary"
          disabled={busy!==null} loading={busy===report.matchId}
          onPress={()=>void download(report.matchId)}/>:null}
        {report.status==="APPROVING"?<Button label={tr("recoverApproval")} variant="secondary"
          disabled={busy!==null} onPress={()=>setReviewConfirmation({
            matchId:report.matchId,action:"APPROVE"})}/>:null}
        {report.status==="SUBMITTED"||report.status==="APPROVING"?<>
          <TextField label={tr("reviewFeedback")} value={feedback}
            onChangeText={setFeedback} maxLength={800}/>
          <Pressable accessibilityRole="checkbox" accessibilityState={{checked:confirmImpact}}
            onPress={()=>setConfirmImpact(v=>!v)} style={styles.header}>
            <AppText weight="semibold">{confirmImpact?"☑":"☐"} {tr("confirmImpact")}</AppText>
          </Pressable>
          <View style={styles.actions}>
            <Button label={tr("approveReport")} disabled={busy!==null}
              loading={busy===report.matchId}
              onPress={()=>setReviewConfirmation({
                matchId:report.matchId,action:"APPROVE"})}/>
            <Button label={tr("returnReport")} variant="secondary"
              disabled={busy!==null||feedback.trim().length<3||["COMPLETED","CORRECTED"].includes(report.matchStatus)}
              onPress={()=>setReviewConfirmation({
                matchId:report.matchId,action:"RETURN"})}/>
          </View>
        </>:null}
        {reviewConfirmation?.matchId===report.matchId?<Card
          testID="referee-owner-report-review-confirmation" style={styles.reviewConfirmation}>
          <AppText variant="bodyLarge" weight="bold">
            {tr("ownerConfirmTitle")}</AppText>
          <AppText variant="caption" muted>{tr(reviewConfirmation.action==="APPROVE"?
            "ownerConfirmApprove":"ownerConfirmReturn")}</AppText>
          <AppText weight="semibold">{report.homeTeamName} {report.score.homeScore} :
            {report.score.awayScore} {report.awayTeamName}</AppText>
          {reviewConfirmation.action==="RETURN"?<AppText variant="caption" muted>
            {tr("reviewFeedback")}: {feedback}</AppText>:null}
          <View style={styles.actions}>
            <Button label={tr("ownerConfirmAction")} disabled={busy!==null||
              reviewConfirmation.action==="RETURN"&&feedback.trim().length<3}
              loading={busy===report.matchId}
              onPress={()=>{
                const decision=reviewConfirmation;
                if(!decision||decision.matchId!==report.matchId)return;
                void review(report.matchId,decision.action);
              }}/>
            <Button label={tr("cancel")} variant="secondary"
              disabled={busy!==null} onPress={()=>setReviewConfirmation(null)}/>
          </View>
        </Card>:null}
      </View>:null}
    </Card>)}
  </View>;
}
const styles=StyleSheet.create({
  reviewConfirmation:{gap:spacing.md,borderColor:colors.primary,
    backgroundColor:colors.primarySoft},
  header:{flexDirection:"row",alignItems:"center",gap:spacing.md},
  actions:{flexDirection:"row",flexWrap:"wrap",gap:spacing.sm},
  line:{borderTopWidth:1,borderColor:colors.border,paddingVertical:spacing.sm,gap:spacing.xs},
});

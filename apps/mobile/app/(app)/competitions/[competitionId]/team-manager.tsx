import {useLocalSearchParams} from "expo-router";
import {ManagerCompetitionDetail} from "../../../../src/components/team-manager/ManagerCompetitionDetail";
import {useAuth} from "../../../../src/providers/AuthProvider";
export default function ManagerCompetitionRoute(){
 const {competitionId,teamId,roster}=useLocalSearchParams<{competitionId:string;teamId?:string;roster?:string}>();
 const {session}=useAuth();
 const id=typeof competitionId==="string"?competitionId:"",team=typeof teamId==="string"?teamId:"";
 return <ManagerCompetitionDetail key={(session?.accessToken??"anonymous")+":"+team+":"+id+":"+roster} teamId={team} competitionId={id} initialRoster={roster==="1"}/>;
}

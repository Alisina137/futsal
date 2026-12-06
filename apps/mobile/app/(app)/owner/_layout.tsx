import { colors, layout } from "@leaguekick/design-tokens";
import { Redirect, Slot, usePathname } from "expo-router";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { OwnerTopNav } from "../../../src/components/owner/OwnerTopNav";
import { OwnerManagementSubNav } from "../../../src/components/owner/OwnerManagementSubNav";
import { useAuth } from "../../../src/providers/AuthProvider";
import { isTimetableRoute, TimetableSubNav } from "../../../src/components/owner/timetable/TimetableSubNav";
import {pagePadding} from "../../../src/lib/responsive-layout";
import { AppHeader } from "../../../src/components/ui/AppHeader";

export default function OwnerLayout(){
  const pathname=usePathname();
  const {width}=useWindowDimensions();
  const {session}=useAuth();
  // While auth hydrates, never mount a private owner shell with a missing identity.
  if(!session)return null;
  if(!session.user.roles.includes("VENUE_OWNER"))return <Redirect href="/dashboard"/>;
  const showTimetableNav=isTimetableRoute(pathname);
  return <SafeAreaView key={session.user.id} style={styles.safe} edges={["top","left","right","bottom"]}>
    <AppHeader/>
    <View style={[styles.navFrame,{paddingHorizontal:pagePadding(width)}]}>
      <OwnerTopNav/>
      {showTimetableNav?<TimetableSubNav/>:<OwnerManagementSubNav/>}
    </View>
    <View style={styles.content}>
      <Slot/>
    </View>
  </SafeAreaView>;
}

const styles=StyleSheet.create({
  safe:{
    flex:1,
    backgroundColor:colors.background,
  },
  navFrame:{
    width:"100%",
    maxWidth:layout.contentMaxWidth,
    alignSelf:"center",
    paddingHorizontal:layout.pagePadding,
  },
  content:{
    flex:1,
    minHeight:0,
  },
});
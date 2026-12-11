import {OwnerDesktopHeader,OwnerDesktopSidebar} from "../../../src/components/owner/OwnerDesktopChrome";
import {OwnerWorkspaceContext} from "../../../src/components/owner/OwnerWorkspaceContext";
import {ownerDesktopLayout} from "../../../src/lib/owner-desktop-navigation";
import {useLocale} from "../../../src/providers/LocaleProvider";
import { colors, layout } from "@leaguekick/design-tokens";
import { Redirect, Slot, usePathname } from "expo-router";
import { Platform, StyleSheet, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { OwnerTopNav } from "../../../src/components/owner/OwnerTopNav";
import { OwnerManagementSubNav } from "../../../src/components/owner/OwnerManagementSubNav";
import { useAuth } from "../../../src/providers/AuthProvider";
import { isTimetableRoute, TimetableSubNav } from "../../../src/components/owner/timetable/TimetableSubNav";
import {pagePadding} from "../../../src/lib/responsive-layout";
import { AppHeader } from "../../../src/components/ui/AppHeader";

export default function OwnerLayout(){
  const pathname=usePathname();
  const {width,fontScale}=useWindowDimensions();
  const {isRTL}=useLocale();
  const {wide,sidebarWidth}=ownerDesktopLayout(width,Platform.OS==="web",fontScale);
  const {session}=useAuth();
  // While auth hydrates, never mount a private owner shell with a missing identity.
  if(!session)return null;
  if(!session.user.roles.includes("VENUE_OWNER"))return <Redirect href="/dashboard"/>;
  const showTimetableNav=isTimetableRoute(pathname);
  return <SafeAreaView key={session.user.id} style={styles.safe} edges={["top","left","right","bottom"]}>
    <View style={[styles.workspace,{flexDirection:wide?(isRTL?"row-reverse":"row"):"column"}]}>
      {wide?<OwnerDesktopSidebar width={sidebarWidth}/>:null}
      <View style={styles.content}>
        {wide?<OwnerDesktopHeader/>:<><AppHeader/>
          <View style={[styles.navFrame,{paddingHorizontal:pagePadding(width)}]}>
            <OwnerTopNav/>
            {showTimetableNav?<TimetableSubNav/>:<OwnerManagementSubNav/>}
          </View></>}
        <OwnerWorkspaceContext.Provider value={wide}>
          <View style={styles.content}><Slot/></View>
        </OwnerWorkspaceContext.Provider>
      </View>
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
  workspace:{flex:1,minWidth:0,minHeight:0},
  content:{
    flex:1,
    minWidth:0,
    minHeight:0,
  },
});
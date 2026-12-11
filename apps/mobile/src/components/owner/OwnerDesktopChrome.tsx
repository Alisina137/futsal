import Ionicons from "@expo/vector-icons/Ionicons";
import {colors,radius,spacing} from "@leaguekick/design-tokens";
import {router,usePathname} from "expo-router";
import {Pressable,ScrollView,StyleSheet,View} from "react-native";
import {ownerDesktopGroups,ownerDesktopItemForPath} from "../../lib/owner-desktop-navigation";
import {useAuth} from "../../providers/AuthProvider";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";

export function OwnerDesktopSidebar({width}:{width:number}){
 const {t,isRTL}=useLocale(),pathname=usePathname(),active=ownerDesktopItemForPath(pathname);
 const {session,signOut}=useAuth();
 return <View testID="phase77-owner-sidebar" style={[styles.sidebar,{width,borderLeftWidth:isRTL?1:0,borderRightWidth:isRTL?0:1}]}>
  <View style={[styles.brand,{flexDirection:isRTL?"row-reverse":"row"}]}>
   <View style={styles.brandIcon}><Ionicons name="business-outline" size={24} color={colors.onPrimary}/></View>
   <View style={{flex:1,minWidth:0}}><AppText weight="bold" variant="bodyLarge">{t("common.appName")}</AppText><AppText muted variant="caption">{t("phase77.workspace")}</AppText></View>
  </View>
  <ScrollView style={{flex:1}} contentContainerStyle={styles.navigation} keyboardShouldPersistTaps="handled">
   {ownerDesktopGroups.map(group=><View key={group.key} style={styles.group}>
    <AppText variant="caption" muted weight="semibold" style={styles.groupLabel}>{t(group.label)}</AppText>
    {group.items.map(item=>{
     const selected=active.key===item.key;
     return <Pressable key={item.key} testID={"phase77-nav-"+item.key} accessibilityRole="link" accessibilityState={{selected}} accessibilityLabel={t(item.label)}
      onPress={()=>{if(pathname!==item.href)router.replace(item.href);}}
      style={({pressed,hovered})=>[styles.link,{flexDirection:isRTL?"row-reverse":"row"},selected&&styles.selected,(pressed||hovered)&&!selected&&styles.hover]}>
       <Ionicons name={item.icon} size={19} color={selected?colors.primary:colors.textMuted}/>
       <AppText weight={selected?"bold":"medium"} style={[styles.linkText,selected&&{color:colors.primary}]}>{t(item.label)}</AppText>
      </Pressable>;
    })}
   </View>)}
  </ScrollView>
  <View style={styles.account}>
    <AppText weight="semibold" numberOfLines={1}>{session?.user.displayName}</AppText>
    <AppText variant="caption" muted numberOfLines={1}>{t("rf1.dashboardRole.VENUE_OWNER")}</AppText>
    <Button variant="ghost" label={t("common.signOut")} onPress={()=>void signOut()} testID="phase77-owner-signout"/>
  </View>
 </View>;
}
export function OwnerDesktopHeader(){
 const {t,isRTL,language,setLanguage}=useLocale(),active=ownerDesktopItemForPath(usePathname());
 return <View testID="phase77-owner-header" style={[styles.header,{flexDirection:isRTL?"row-reverse":"row"}]}>
   <View style={{flex:1,minWidth:0}}><AppText muted variant="caption">{t("phase77.workspace")}</AppText><AppText accessibilityRole="header" weight="bold" variant="title">{t(active.label)}</AppText></View>
   <View style={[styles.headerActions,{flexDirection:isRTL?"row-reverse":"row"}]}>
    {(["en","fa-AF","ps-AF"] as const).map((code,i)=><Pressable accessibilityRole="button" accessibilityState={{selected:language===code}} accessibilityLabel={["English","دری","پښتو"][i]} key={code} onPress={()=>void setLanguage(code)} style={[styles.language,language===code&&styles.selected]}><AppText variant="caption" weight="bold">{["EN","دری","پښتو"][i]}</AppText></Pressable>)}
    <Button label={t("profile.title")} variant="secondary" onPress={()=>router.push("/profile/account")}/>
    <Button label={t("phase76.management")} variant="ghost" onPress={()=>router.replace("/dashboard")}/>
   </View>
 </View>;
}
const styles=StyleSheet.create({
 sidebar:{backgroundColor:colors.surface,borderColor:colors.border,flexShrink:0,minHeight:0},
 brand:{padding:spacing.md,gap:spacing.sm,alignItems:"center",borderBottomWidth:1,borderColor:colors.border},
 brandIcon:{width:42,height:42,borderRadius:radius.md,backgroundColor:colors.primary,alignItems:"center",justifyContent:"center"},
 navigation:{padding:spacing.sm,gap:spacing.md},
 group:{gap:2},groupLabel:{paddingHorizontal:spacing.sm,paddingVertical:spacing.xs},
 link:{minHeight:44,paddingHorizontal:spacing.sm,paddingVertical:spacing.sm,gap:spacing.sm,alignItems:"center",borderRadius:radius.sm},
 linkText:{flex:1,minWidth:0},selected:{backgroundColor:colors.primarySoft},hover:{backgroundColor:colors.surfaceMuted},
 account:{padding:spacing.md,borderTopWidth:1,borderColor:colors.border,gap:spacing.xs},
 header:{paddingHorizontal:spacing.lg,paddingVertical:spacing.md,backgroundColor:colors.surface,borderBottomWidth:1,borderColor:colors.border,alignItems:"center",gap:spacing.md,flexWrap:"wrap"},
 headerActions:{alignItems:"center",gap:spacing.xs,flexWrap:"wrap"},
 language:{minWidth:42,minHeight:44,alignItems:"center",justifyContent:"center",borderRadius:radius.sm,paddingHorizontal:spacing.sm},
});

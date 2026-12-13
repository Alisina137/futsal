import { resolveMediaImageUrl } from "../../lib/api";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, radius, spacing, touchTarget } from "@leaguekick/design-tokens";
import { router, usePathname } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Image, Modal, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { drawerMaxHeight } from "../../lib/responsive-layout";
import {useReducedMotion} from "../../hooks/useReducedMotion";
import { useAuth } from "../../providers/AuthProvider";
import {availableDashboardRoles} from "../../lib/dashboard-role-options";
import { useLocale } from "../../providers/LocaleProvider";
import { AppText } from "./AppText";

type IconName = keyof typeof Ionicons.glyphMap;


export function AppHeader({compact=false}:{compact?:boolean}={}){
  const {session,signOut}=useAuth();
  const {t,isRTL}=useLocale();
  const insets=useSafeAreaInsets();
  const {height:windowHeight,fontScale}=useWindowDimensions();
  const reduced=useReducedMotion();
  const pathname=usePathname();
  const [menuOpen,setMenuOpen]=useState(false);
  useEffect(()=>setMenuOpen(false),[pathname,session?.user.id]);
  const user=session?.user;
  const isPlatformAdmin=Platform.OS==="web"&&(user?.roles.includes("PLATFORM_ADMIN")??false);
  // Do not offer a role dashboard to basic users without an assigned role.
  const hasDashboard=availableDashboardRoles(user?.roles??[],Platform.OS!=="web"&&session?.clientPlatform==="MOBILE").length>0;

  const initials=useMemo(()=>{
    const words=(user?.displayName??"LK").trim().split(/\s+/).filter(Boolean);
    return words.slice(0,2).map((word)=>word[0]?.toUpperCase()??"").join("")||"LK";
  },[user?.displayName]);

  const items:Array<{key:string;label:string;icon:IconName;href:string}>=isPlatformAdmin?[
    {key:"admin",label:t("phase7.admin.title"),icon:"shield-checkmark-outline",href:"/admin"},
    {key:"profile",label:t("profile.title"),icon:"person-circle-outline",href:"/settings"},
  ]:[
    {
      key:"home",
      label:t("home.title"),
      icon:"home-outline",
      href:"/home",
    },
    ...(hasDashboard?[{
      key:"dashboard",
      label:t("dashboard.title"),
      icon:"grid-outline" as IconName,
      href:"/dashboard",
    }]:[]),
    // One Dashboard menu entry: /dashboard selects the signed-in account's role-specific view.
    {key:"venues",label:t("booking.venuesTitle"),icon:"football-outline",href:"/venues"},
    {key:"teams",label:t("teams.title"),icon:"people-outline",href:"/teams"},
    {key:"competitions",label:t("competition.title"),icon:"trophy-outline",href:"/competitions"},
    {key:"bookings",label:t("booking.myBookings"),icon:"calendar-outline",href:"/bookings"},
    {key:"profile",label:t("profile.title"),icon:"person-circle-outline",href:"/settings"},
  ];

  const managementItems:Array<{key:string;label:string;icon:IconName;href:string}>=Platform.OS==="web"?[
    {key:"management",label:t("phase76.management"),icon:"grid-outline",href:"/dashboard"},
    ...(isPlatformAdmin?[{key:"admin",label:t("phase7.admin.title"),icon:"shield-checkmark-outline" as IconName,href:"/admin"}]:[]),
    ...(user?.roles.includes("VENUE_OWNER")?[{key:"owner",label:t("rf1.dashboardRole.VENUE_OWNER"),icon:"business-outline" as IconName,href:"/owner/overview"}]:[]),
    ...(user?.roles.includes("COMPETITION_ADMIN")?[{key:"competitionAdmin",label:t("phase78.workspace"),icon:"trophy-outline" as IconName,href:"/competition-admin"}]:[]),
    {key:"account",label:t("profile.title"),icon:"person-circle-outline",href:"/profile/account"},
    {key:"deletion",label:t("phase76.deletion"),icon:"shield-outline",href:"/account-deletion"},
    {key:"signout",label:t("common.signOut"),icon:"log-out-outline",href:"signout"},
  ]:items;

  function navigate(href:string){
    setMenuOpen(false);
    if(href==="signout"){void signOut();return;}
    if(pathname!==href)router.navigate(href as never);
  }

  return <>
    <View style={[styles.header,compact&&styles.compactHeader]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("navigation.openMenu")}
        accessibilityState={{expanded:menuOpen}}
        onPress={()=>setMenuOpen(true)}
        style={({pressed})=>[styles.headerButton,compact&&styles.compactButton,pressed&&styles.buttonPressed]}
      >
        <Ionicons name="menu-outline" size={compact?20:26} color={colors.primary}/>
      </Pressable>

      <View style={styles.brand}>
        <View style={[styles.brandIdentity,{flexDirection:isRTL?"row-reverse":"row"}]}>
          <Image
            source={require("../../../assets/icon.png")}
            style={[styles.brandLogo,compact&&{width:25,height:25}]}
            accessibilityLabel={t("common.appName")}
          />
          <AppText variant="bodyLarge" weight="bold" style={[styles.brandTitle,compact&&{fontSize:15,lineHeight:20}]} numberOfLines={fontScale>1.3?2:1}>
            {t("common.appName")}
          </AppText>
        </View>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("profile.openProfile")}
        onPress={()=>{if(Platform.OS==="web")router.navigate("/profile/account");else router.navigate("/settings");}}
        style={({pressed})=>[styles.profileButton,compact&&styles.compactProfile,pressed&&styles.buttonPressed]}
      >
        {user?.profileImageUrl
          ?<Image source={{uri:resolveMediaImageUrl(user.profileImageUrl)!}} style={styles.profileImage}/>
          :<AppText weight="bold" style={{color:colors.primary}}>{initials}</AppText>}
      </Pressable>
    </View>

    <Modal
      visible={menuOpen}
      transparent
      animationType={reduced?"none":"fade"}
      statusBarTranslucent
      onRequestClose={()=>setMenuOpen(false)}
    >
      <Pressable
        accessible={false}
        style={styles.modalRoot}
        onPress={()=>setMenuOpen(false)}
      >
        <Pressable
          accessible={false} accessibilityViewIsModal
          onPress={(event)=>event.stopPropagation()}
          style={[
            styles.drawer,
            {
              marginTop:insets.top+spacing.sm+20,
              marginLeft:spacing.sm,
              maxHeight:drawerMaxHeight(windowHeight,insets.top,insets.bottom),
            },
          ]}
        >
          <View style={styles.drawerHeader}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("navigation.closeMenu")}
              onPress={()=>setMenuOpen(false)}
              style={({pressed})=>[styles.closeButton,pressed&&styles.buttonPressed]}
            >
              <Ionicons name="close-outline" size={25} color={colors.text}/>
            </Pressable>
            <View style={[styles.drawerIdentity,{alignItems:isRTL?"flex-end":"flex-start"}]}>
              <AppText variant="bodyLarge" weight="bold">{t("common.appName")}</AppText>
              <AppText variant="caption" muted>{user?.displayName??""}</AppText>
            </View>
            <Image source={require("../../../assets/icon.png")} style={styles.drawerBrandLogo} accessibilityLabel={t("common.appName")}/>
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled" contentContainerStyle={styles.menuList}
            showsVerticalScrollIndicator={false}
          >
            {managementItems.map((item)=>{
              const active=pathname===item.href||pathname.startsWith(item.href+"/");
              return <Pressable
                key={item.key}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                accessibilityState={{selected:active}}
                onPress={()=>navigate(item.href)}
                style={({pressed})=>[
                  styles.menuItem,
                  {flexDirection:isRTL?"row-reverse":"row"},
                  active&&styles.menuItemActive,
                  pressed&&styles.menuItemPressed,
                ]}
              >
                <View style={[styles.menuIcon,active&&styles.menuIconActive]}>
                  <Ionicons name={item.icon} size={21} color={active?colors.primary:"#526274"}/>
                </View>
                <AppText weight={active?"bold":"medium"} style={[styles.menuLabel,active&&styles.menuLabelActive]}>
                  {item.label}
                </AppText>
                <Ionicons
                  name={isRTL?"chevron-back":"chevron-forward"}
                  size={18}
                  color={active?colors.primary:colors.textMuted}
                />
              </Pressable>;
            })}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  </>;
}

const styles=StyleSheet.create({
  compactHeader:{minHeight:48,paddingHorizontal:10,paddingVertical:2,gap:4},
  compactButton:{width:44,height:44,backgroundColor:"transparent",borderWidth:0,borderRadius:8},
  compactProfile:{width:44,height:44,borderWidth:0,shadowOpacity:0,elevation:0,backgroundColor:colors.surfaceMuted},
  header:{
    width:"100%",
    maxWidth:720,
    alignSelf:"center",
    minHeight:68,
    paddingHorizontal:spacing.md,
    paddingVertical:spacing.sm,
    flexDirection:"row",
    alignItems:"center",
    gap:spacing.sm,
    backgroundColor:colors.surface,
    borderBottomWidth:1,
    borderBottomColor:colors.border,
  },
  headerButton:{
    width:touchTarget,
    height:touchTarget,
    borderRadius:radius.md,
    alignItems:"center",
    justifyContent:"center",
    backgroundColor:colors.surfaceMuted,
    borderWidth:1,
    borderColor:colors.border,
  },
  brand:{
    flex:1,
    minWidth:0,
    alignItems:"center",
    justifyContent:"center",
  },
  brandIdentity:{
    flexDirection:"row",
    alignItems:"center",
    justifyContent:"center",
    gap:spacing.sm,
    minWidth:0,
  },
  brandLogo:{
    width:33,
    height:33,
    resizeMode:"contain",
  },
  brandTitle:{
    color:colors.primary,
    textAlign:"center",
    flexShrink:1,
  },
  profileButton:{
    width:touchTarget,
    height:touchTarget,
    borderRadius:radius.pill,
    alignItems:"center",
    justifyContent:"center",
    overflow:"hidden",
    backgroundColor:colors.primarySoft,
    borderWidth:1,
    borderColor:"#B9CEF8",
    shadowColor:colors.primary,
    shadowOpacity:0.1,
    shadowRadius:8,
    shadowOffset:{width:0,height:3},
    elevation:2,
  },
  profileImage:{
    width:"100%",
    height:"100%",
  },
  buttonPressed:{
    opacity:0.76,
    transform:[{scale:0.97}],
  },
  modalRoot:{
    flex:1,
    alignItems:"flex-start",
    backgroundColor:"rgba(7,26,43,0.46)",
  },
  drawer:{
    width:272,
    maxWidth:"82%",
    alignSelf:"flex-start",
    paddingHorizontal:spacing.sm,
    paddingTop:0,
    paddingBottom:spacing.md,
    backgroundColor:colors.surface,
    borderRadius:radius.lg,
    shadowColor:"#071A2B",
    shadowOpacity:0.2,
    shadowRadius:20,
    shadowOffset:{width:6,height:4},
    elevation:16,
  },
  drawerHeader:{
    minHeight:62,
    flexDirection:"row",
    alignItems:"center",
    gap:spacing.sm,
    borderBottomWidth:1,
    borderBottomColor:colors.border,
    marginBottom:spacing.md,
  },
  drawerIdentity:{
    flex:1,minWidth:0,
    gap:2,
  },
  drawerBrandLogo:{width:38,height:38,resizeMode:"contain"},
  closeButton:{
    width:touchTarget,
    height:touchTarget,
    alignItems:"center",
    justifyContent:"center",
    borderRadius:radius.md,
  },
  menuList:{
    gap:spacing.xs,
    paddingBottom:spacing.xs,
  },
  menuItem:{
    minHeight:52,
    alignItems:"center",
    gap:spacing.sm,
    paddingHorizontal:spacing.sm,
    borderRadius:radius.md,
  },
  menuItemActive:{
    backgroundColor:colors.primarySoft,
  },
  menuItemPressed:{
    opacity:0.72,
  },
  menuIcon:{
    width:40,
    height:40,
    borderRadius:12,
    alignItems:"center",
    justifyContent:"center",
    backgroundColor:colors.surfaceMuted,
  },
  menuIconActive:{
    backgroundColor:"#FFFFFF",
  },
  menuLabel:{
    flex:1,
  },
  menuLabelActive:{
    color:colors.primary,
  },
});

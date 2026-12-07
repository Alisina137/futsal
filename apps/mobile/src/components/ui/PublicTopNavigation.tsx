import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, layout, spacing, typography } from "@leaguekick/design-tokens";
import { router, useFocusEffect, usePathname } from "expo-router";
import { useCallback, useState } from "react";
import { AppState, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { notificationApi } from "../../lib/api";
import { onNotificationUnreadChange, publishNotificationUnread } from "../../lib/notification-events";
import { useAuth } from "../../providers/AuthProvider";
import { useLocale } from "../../providers/LocaleProvider";
import {useVisibleTab} from "../../hooks/useVisibleTab";
import {selectedPublicDestination,publicTabMinimumWidth,shouldFitPublicTabs,publicTabFitWeight,englishTabHorizontalPadding} from "../../lib/public-navigation";
import { AppText } from "./AppText";

type NavItem={
  key:"home"|"venues"|"teams"|"competitions"|"notifications";
  href:"/home"|"/venues"|"/teams"|"/competitions"|"/notifications";
  label:string;
  icon:keyof typeof Ionicons.glyphMap;
  selectedIcon:keyof typeof Ionicons.glyphMap;
};

/**
 * Shared Facebook-inspired top navigation. These five public destinations have
 * identical behavior across Normal User, Player, Venue Owner, Team Manager and
 * Referee. The platform admin uses a completely separate management interface.
 */
export function PublicTopNavigation(){
  const {session}=useAuth();
  const {t,isRTL,language}=useLocale();
  const pathname=usePathname();
  const [badgeState,setBadgeState]=useState<{token:string;count:number}|null>(null);
  const {fontScale,width}=useWindowDimensions();
  const [viewportWidth,setViewportWidth]=useState<number|null>(null);
  const fitTabs=shouldFitPublicTabs(language,fontScale,viewportWidth??Math.min(width,layout.contentMaxWidth));
  const selected=selectedPublicDestination(pathname);
  const tabNav=useVisibleTab<string>(selected??"");

  const isPlatformAdmin=session?.user.roles.includes("PLATFORM_ADMIN")??false;
  const token=!isPlatformAdmin?session?.accessToken:undefined;
  const unread=badgeState?.token===token?badgeState?.count??0:0;

  useFocusEffect(useCallback(()=>{
    if(!token){setBadgeState(null);return;}
    let active=true;
    const unsubscribe=onNotificationUnreadChange((source,count)=>{
      if(active&&source===token)setBadgeState({token,count});
    });
    const reload=()=>{
      notificationApi.unreadCount(token).then(({unreadCount})=>{
        if(active){setBadgeState({token,count:unreadCount});publishNotificationUnread(token,unreadCount);}
      }).catch(()=>{
        // Keep the last confirmed badge while offline; never show a fabricated zero.
      });
    };
    const resume=AppState.addEventListener("change",state=>{
      if(state==="active")reload();
    });
    reload();
    return ()=>{active=false;unsubscribe();resume.remove();};
  },[token]));

  if(isPlatformAdmin)return null;

  const items:NavItem[]=[
    {key:"home",href:"/home",label:t("home.title"),icon:"home-outline",selectedIcon:"home"},
    {key:"venues",href:"/venues",label:t("booking.venuesTitle"),icon:"football-outline",selectedIcon:"football"},
    {key:"teams",href:"/teams",label:t("teams.title"),icon:"people-outline",selectedIcon:"people"},
    {key:"competitions",href:"/competitions",label:t("competition.title"),icon:"trophy-outline",selectedIcon:"trophy"},
    {key:"notifications",href:"/notifications",label:t("notifications.title"),icon:"notifications-outline",selectedIcon:"notifications"},
  ];

  return <View style={styles.container}>
    <ScrollView horizontal ref={tabNav.scrollRef} scrollEnabled={!fitTabs} showsHorizontalScrollIndicator={false} onLayout={event=>{setViewportWidth(event.nativeEvent.layout.width);tabNav.onViewport(event);}} onContentSizeChange={tabNav.onContentSize} contentContainerStyle={[styles.row,fitTabs&&styles.fitRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
      {items.map(item=>{
        const active=selected===item.href;
        const badge=item.key==="notifications"&&unread>0;
        const accessibilityLabel=badge?`${item.label}, ${unread} ${t("notifications.unread")}`:item.label;
        return <Pressable
          key={item.key}
          testID={`public-nav-${item.key}`}
          accessibilityRole="tab"
          accessibilityLanguage={language==="en"?"en-GB":language}
          accessibilityLabel={accessibilityLabel}
          accessibilityState={{selected:active}}
          onPress={()=>{if(pathname!==item.href)router.navigate(item.href);}}
          onLayout={event=>tabNav.cellLayout(item.href,event)}
          style={({pressed})=>[styles.tab,fitTabs?[styles.fitTab,{flexGrow:publicTabFitWeight(item.href)}]:{minWidth:publicTabMinimumWidth(fontScale)},language==="en"&&{paddingHorizontal:englishTabHorizontalPadding(item.href)},pressed&&styles.pressed]}
        >
          <View style={styles.iconArea}>
            <Ionicons name={active?item.selectedIcon:item.icon} size={23} color={active?colors.primary:colors.textMuted}/>
            {badge?<View style={styles.badge} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <AppText variant="caption" weight="bold" style={styles.badgeText} forceLtr>{unread>99?"99+":String(unread)}</AppText>
            </View>:null}
          </View>
          <AppText numberOfLines={fontScale>1.3?undefined:2}
            variant="caption" weight={active?"bold":"medium"}
            style={[styles.label,language==="en"&&styles.englishLabel,active&&styles.labelActive]}>{item.label}</AppText>
          <View style={[styles.indicator,active&&styles.indicatorActive]}/>
        </Pressable>;
      })}
    </ScrollView>
  </View>;
}

const styles=StyleSheet.create({
  container:{width:"100%",maxWidth:layout.contentMaxWidth,alignSelf:"center",backgroundColor:colors.surface,borderBottomWidth:1,borderBottomColor:colors.border},
  row:{flexGrow:1,alignItems:"stretch"},
  tab:{flexGrow:1,flexShrink:0,flexBasis:0,minHeight:layout.navMinHeight,alignItems:"center",justifyContent:"flex-end",paddingTop:spacing.xs,paddingHorizontal:spacing.xs},
  fitRow:{width:"100%"},
  fitTab:{flexShrink:1,minWidth:0},
  englishLabel:{fontSize:typography.size.caption-1,lineHeight:typography.lineHeight.caption-1},
  pressed:{backgroundColor:colors.surfaceMuted},
  iconArea:{height:34,minHeight:34,alignItems:"center",justifyContent:"center"},
  label:{color:colors.textMuted,textAlign:"center",fontSize:typography.size.caption,lineHeight:typography.lineHeight.caption,marginBottom:spacing.xs,width:"100%"},
  labelActive:{color:colors.primary},
  indicator:{height:3,width:"100%",backgroundColor:"transparent",borderTopLeftRadius:4,borderTopRightRadius:4},
  indicatorActive:{backgroundColor:colors.primary},
  badge:{position:"absolute",top:0,right:-16,minWidth:19,height:19,paddingHorizontal:3,borderRadius:10,backgroundColor:"#DC2626",
    alignItems:"center",justifyContent:"center",borderColor:colors.surface,borderWidth:1},
  badgeText:{fontSize:10,lineHeight:13,color:"#FFFFFF"},
});

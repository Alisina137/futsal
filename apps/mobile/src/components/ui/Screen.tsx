import {useFocusEffect,usePathname} from "expo-router";
import {useAuth} from "../../providers/AuthProvider";
import {navigationViewKey,readNavigationView,writeNavigationView,clampScrollOffset,validScrollOffset} from "../../lib/navigation-view-state";
import {useOwnerDesktopWorkspace} from "../owner/OwnerWorkspaceContext";
import { colors, layout, spacing } from "@leaguekick/design-tokens";
import {useCallback,useEffect,useRef,useState,type Ref,type ReactNode} from "react";
import {ScrollInteractionContext} from "./ScrollInteractionContext";
import {createScrollInteractionLock} from "../../lib/scroll-interaction-lock";
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions, type ViewProps } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { pagePadding } from "../../lib/responsive-layout";
import { AppHeader } from "./AppHeader";
import { PublicTopNavigation } from "./PublicTopNavigation";

type ScreenProps = ViewProps & {
  showHeader?: boolean;
  compact?:boolean;
  fixedContent?: ReactNode;
  publicNav?: boolean;
  embedded?: boolean;
  scrollRef?: Ref<ScrollView>;
  refreshing?:boolean;
  onRefresh?:()=>void;
  stickyHeaderIndices?:number[];
  onScrollBeginDrag?:()=>void;
  restoreScrollKey?:string|undefined;
  restoreScrollReady?:boolean;
};

export function Screen({ children, style, showHeader = false, compact=false, fixedContent, publicNav = false, embedded = false, scrollRef, refreshing = false, onRefresh,stickyHeaderIndices,onScrollBeginDrag,restoreScrollKey,restoreScrollReady=true,...viewProps }: ScreenProps) {
  const {width}=useWindowDimensions();
  const [interactionLocked,setInteractionLocked]=useState(false);
  const nativeScroll=useRef<ScrollView|null>(null);
  const lockRef=useRef<ReturnType<typeof createScrollInteractionLock>|null>(null);
  if(!lockRef.current)lockRef.current=createScrollInteractionLock(locked=>{
    // Apply the native scroll flag immediately, then keep declarative state in sync.
    if(Platform.OS!=="web")nativeScroll.current?.setNativeProps({scrollEnabled:!locked});
    setInteractionLocked(locked);
  });
  const attachScroll=useCallback((node:ScrollView|null)=>{
    nativeScroll.current=node;
    if(typeof scrollRef==="function")scrollRef(node);else if(scrollRef)scrollRef.current=node;
  },[scrollRef]);
  const desktop=useOwnerDesktopWorkspace()&&Platform.OS==="web";
  const {session}=useAuth();const pathname=usePathname();
  // Only directory/overview routes use shared scroll restoration. Form screens and explicit scroll refs retain their own behavior.
  const restoreScroll=Platform.OS==="android"&&!scrollRef&&(!!restoreScrollKey||["/home","/venues","/bookings","/notifications","/search","/settings","/owner/overview","/owner/bookings","/owner/schedule"].includes(pathname));
  const focusedScroll=useRef(false),pendingOffset=useRef<number|null>(null),contentHeight=useRef(0),viewportHeight=useRef(0),currentOffset=useRef(0);
  const actorScope=(session?.user.id??"anonymous")+":"+(session?.user.roles??[]).slice().sort().join(",");
  const scrollKey=useRef("");
  const restoreReady=useRef(restoreScrollReady);restoreReady.current=restoreScrollReady;
  const restorePending=()=>{
    if(!focusedScroll.current||!restoreReady.current||pendingOffset.current===null||!nativeScroll.current)return;
    const target=clampScrollOffset(pendingOffset.current,contentHeight.current,viewportHeight.current);
    if(target===null)return;
    pendingOffset.current=null;currentOffset.current=target;
    nativeScroll.current.scrollTo({y:target,animated:false});
  };
  const saveOffset=()=>{if(focusedScroll.current&&restoreReady.current&&pendingOffset.current===null&&scrollKey.current)writeNavigationView(scrollKey.current,currentOffset.current);};
  useFocusEffect(useCallback(()=>{
    focusedScroll.current=restoreScroll;
    scrollKey.current=navigationViewKey(actorScope,pathname,restoreScrollKey?"screenScroll:"+restoreScrollKey:"screenScroll");
    const y=restoreScroll?validScrollOffset(readNavigationView(scrollKey.current,0)):0;
    currentOffset.current=y;
    pendingOffset.current=restoreScrollKey?y:y>0?y:null;
    const frame=requestAnimationFrame(restorePending);
    return()=>{cancelAnimationFrame(frame);saveOffset();focusedScroll.current=false;pendingOffset.current=null;};
  },[pathname,restoreScroll,actorScope,restoreScrollKey]));

  useEffect(()=>{if(restoreScrollReady){const frame=requestAnimationFrame(restorePending);return()=>cancelAnimationFrame(frame);}},[restoreScrollReady]);
  const content = <>
    {!embedded && showHeader ? <AppHeader compact={compact}/> : null}
    {!embedded && showHeader && publicNav ? <PublicTopNavigation/> : null}
    {fixedContent?<View style={[styles.fixed,{paddingHorizontal:compact?10:pagePadding(width)}]}>{fixedContent}</View>:null}
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        ref={attachScroll}
        scrollEventThrottle={64}
        onScroll={event=>{if(focusedScroll.current&&restoreReady.current&&pendingOffset.current===null)currentOffset.current=validScrollOffset(event.nativeEvent.contentOffset.y);}}
        onLayout={event=>{viewportHeight.current=event.nativeEvent.layout.height;restorePending();}}
        onContentSizeChange={(_w,h)=>{contentHeight.current=h;restorePending();}}
        onMomentumScrollEnd={saveOffset}
        onScrollEndDrag={saveOffset}
        scrollEnabled={!interactionLocked}
        stickyHeaderIndices={stickyHeaderIndices}
        onScrollBeginDrag={()=>{if(focusedScroll.current)pendingOffset.current=null;onScrollBeginDrag?.();}}
        refreshControl={onRefresh?<RefreshControl enabled={!interactionLocked} refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]}/>:undefined}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, {paddingHorizontal:compact?10:pagePadding(width),...(compact?{gap:8,paddingTop:8}:{})}, desktop&&{maxWidth:1520,paddingHorizontal:spacing.lg}, style]}
      >
        <ScrollInteractionContext.Provider value={lockRef.current}>{children}</ScrollInteractionContext.Provider>
      </ScrollView>
    </KeyboardAvoidingView>
  </>;

  if (embedded) return <View {...viewProps} style={styles.safe}>{content}</View>;

  return <SafeAreaView {...viewProps} style={styles.safe} edges={["top", "left", "right", "bottom"]}>
    {content}
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  fixed:{width:"100%",maxWidth:layout.contentMaxWidth,alignSelf:"center",gap:spacing.xs,backgroundColor:colors.background},
  content: {
    width: "100%",
    maxWidth: layout.contentMaxWidth,
    alignSelf: "center",
    paddingHorizontal: spacing.md,
    paddingTop: spacing.lg,
    paddingBottom: layout.bottomPadding,
    gap: layout.sectionGap,
    flexGrow: 1,
  },
});

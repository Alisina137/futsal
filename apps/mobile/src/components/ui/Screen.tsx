import {useOwnerDesktopWorkspace} from "../owner/OwnerWorkspaceContext";
import { colors, layout, spacing } from "@leaguekick/design-tokens";
import {useCallback,useRef,useState,type Ref} from "react";
import {ScrollInteractionContext} from "./ScrollInteractionContext";
import {createScrollInteractionLock} from "../../lib/scroll-interaction-lock";
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions, type ViewProps } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { pagePadding } from "../../lib/responsive-layout";
import { AppHeader } from "./AppHeader";
import { PublicTopNavigation } from "./PublicTopNavigation";

type ScreenProps = ViewProps & {
  showHeader?: boolean;
  publicNav?: boolean;
  embedded?: boolean;
  scrollRef?: Ref<ScrollView>;
  refreshing?:boolean;
  onRefresh?:()=>void;
  stickyHeaderIndices?:number[];
  onScrollBeginDrag?:()=>void;
};

export function Screen({ children, style, showHeader = false, publicNav = false, embedded = false, scrollRef, refreshing = false, onRefresh,stickyHeaderIndices,onScrollBeginDrag,...viewProps }: ScreenProps) {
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
  const content = <>
    {!embedded && showHeader ? <AppHeader/> : null}
    {!embedded && showHeader && publicNav ? <PublicTopNavigation/> : null}
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        ref={attachScroll}
        scrollEnabled={!interactionLocked}
        stickyHeaderIndices={stickyHeaderIndices}
        onScrollBeginDrag={onScrollBeginDrag}
        refreshControl={onRefresh?<RefreshControl enabled={!interactionLocked} refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]}/>:undefined}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, {paddingHorizontal:pagePadding(width)}, desktop&&{maxWidth:1520,paddingHorizontal:spacing.lg}, style]}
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

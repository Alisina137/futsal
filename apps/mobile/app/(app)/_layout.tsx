import {isWebSessionAllowed,webProtectedDestination} from "../../src/lib/web-platform-access";
import {isNativeSessionAllowed,mobileProtectedDestination} from "../../src/lib/mobile-platform-access";
import { Redirect, Stack, usePathname } from "expo-router";
import {colors,spacing} from "@leaguekick/design-tokens";
import {ActivityIndicator,Platform,View} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {AppText} from "../../src/components/ui/AppText";
import {useLocale} from "../../src/providers/LocaleProvider";
import { useAuth } from "../../src/providers/AuthProvider";

const adminMode = Platform.OS==="web" && process.env.EXPO_PUBLIC_ADMIN_MODE === "true";

export default function ProtectedLayout() {
  const { status,session } = useAuth();
  const {t}=useLocale();
  const pathname=usePathname();

  if(status==="hydrating"||(status!=="anonymous"&&!session))return <SafeAreaView style={{flex:1,backgroundColor:colors.background,alignItems:"center",justifyContent:"center"}}><View accessible accessibilityRole="progressbar" accessibilityState={{busy:true}} accessibilityLabel={t("phase67.loadingSession")} style={{gap:spacing.md,alignItems:"center",padding:spacing.lg}}><ActivityIndicator color={colors.primary}/><AppText muted>{t("phase67.loadingSession")}</AppText></View></SafeAreaView>;
  if (status === "anonymous") {
    return <Redirect href={adminMode ? { pathname: "/login", params: { next: "/admin" } } : "/login"} />;
  }

  if(Platform.OS!=="web"){
    if(!session||!isNativeSessionAllowed(session))return <Redirect href="/login"/>;
    const destination=mobileProtectedDestination(pathname,session.user.roles);
    if(destination)return <Redirect href={destination}/>;
  }else{
    if(!session||!isWebSessionAllowed(session))return <Redirect href="/login"/>;
    const destination=webProtectedDestination(pathname,session.user.roles);
    if(destination)return <Redirect href={destination}/>;
  }
  return <Stack key={Platform.OS==="android"?session!.user.id+":"+[...session!.user.roles].sort().join(","):"web"} screenOptions={{ headerShown: false, animation: "none" }}>
    <Stack.Screen
      name="posts/[postId]/comments"
      options={{
        headerShown:false,
        presentation:"transparentModal",
        animation:"slide_from_bottom",
        gestureEnabled:false,
      }}
    />
  </Stack>;
}

import {webLoginDestination} from "../../src/lib/web-platform-access";
import { Platform } from "react-native";
import { Redirect, Stack, useGlobalSearchParams } from "expo-router";
import { useAuth } from "../../src/providers/AuthProvider";

import {loginDestination} from "../../src/lib/login-destination";

const adminMode = Platform.OS==="web" && process.env.EXPO_PUBLIC_ADMIN_MODE === "true";

export default function AuthLayout() {
  const { status,session } = useAuth();
  const {next}=useGlobalSearchParams<{next?:string}>();

  if (status === "authenticated") {
    return <Redirect href={Platform.OS==="web"?webLoginDestination(adminMode?"/admin":next,session?.user.roles??[]):loginDestination(next,adminMode,Platform.OS!=="web")} />;
  }

  return <Stack screenOptions={{ headerShown: false, animation: "none" }} />;
}

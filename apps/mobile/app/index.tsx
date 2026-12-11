import {webLoginDestination} from "../src/lib/web-platform-access";
import { colors } from "@leaguekick/design-tokens";
import { Redirect } from "expo-router";
import { ActivityIndicator, Platform, View } from "react-native";
import { useAuth } from "../src/providers/AuthProvider";

const adminMode = Platform.OS==="web" && process.env.EXPO_PUBLIC_ADMIN_MODE === "true";

export default function Index() {
  const { status,session } = useAuth();

  if (status === "hydrating") {
    return <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.background }}>
      <ActivityIndicator color={colors.primary} />
    </View>;
  }

  if (status === "authenticated") {
    return <Redirect href={Platform.OS==="web"?webLoginDestination(adminMode?"/admin":undefined,session?.user.roles??[]):"/home"} />;
  }

  return <Redirect href={adminMode ? { pathname: "/login", params: { next: "/admin" } } : "/login"} />;
}

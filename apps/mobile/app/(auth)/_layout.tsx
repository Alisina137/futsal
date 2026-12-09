import { Redirect, Stack, useGlobalSearchParams } from "expo-router";
import { useAuth } from "../../src/providers/AuthProvider";

import {loginDestination} from "../../src/lib/login-destination";

const adminMode = process.env.EXPO_PUBLIC_ADMIN_MODE === "true";

export default function AuthLayout() {
  const { status } = useAuth();
  const {next}=useGlobalSearchParams<{next?:string}>();

  if (status === "authenticated") {
    return <Redirect href={loginDestination(next,adminMode)} />;
  }

  return <Stack screenOptions={{ headerShown: false, animation: "none" }} />;
}

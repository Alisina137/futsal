import { Redirect, Stack } from "expo-router";
import { useAuth } from "../../src/providers/AuthProvider";
import {AccountHydrationScreen} from "../../src/components/ui/AccountHydrationScreen";
import {useLocale} from "../../src/providers/LocaleProvider";

const adminMode = process.env.EXPO_PUBLIC_ADMIN_MODE === "true";

export default function AuthLayout() {
  const { status } = useAuth();
  const {ready}=useLocale();

  if(status==="hydrating"||!ready)return <AccountHydrationScreen/>;
  if (status === "authenticated") {
    return <Redirect href={adminMode ? "/admin" : "/home"} />;
  }

  return <Stack screenOptions={{ headerShown: false, animation: "none" }} />;
}

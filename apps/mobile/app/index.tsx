import {AccountHydrationScreen} from "../src/components/ui/AccountHydrationScreen";
import {useLocale} from "../src/providers/LocaleProvider";
import { Redirect } from "expo-router";
import { useAuth } from "../src/providers/AuthProvider";

const adminMode = process.env.EXPO_PUBLIC_ADMIN_MODE === "true";

export default function Index() {
  const { status } = useAuth();

  const {ready}=useLocale();
  if(status==="hydrating"||!ready)return <AccountHydrationScreen/>;

  if (status === "authenticated") {
    return <Redirect href={adminMode ? "/admin" : "/home"} />;
  }

  return <Redirect href={adminMode ? { pathname: "/login", params: { next: "/admin" } } : "/login"} />;
}

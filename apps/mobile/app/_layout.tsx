import { Vazirmatn_400Regular, Vazirmatn_500Medium, Vazirmatn_600SemiBold, Vazirmatn_700Bold, useFonts } from "@expo-google-fonts/vazirmatn";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect,useRef } from "react";
import { LogBox,View,ActivityIndicator } from "react-native";
import {colors} from "@leaguekick/design-tokens";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AccountSuspensionOverlay } from "../src/components/AccountSuspensionOverlay";
import { AppCrashBoundary } from "../src/components/AppCrashBoundary";
import { ConnectivityBanner } from "../src/components/ConnectivityBanner";
import {PushNotificationsBridge} from "../src/components/PushNotificationsBridge";
import {SmartBackController} from "../src/providers/SmartBackController";
import { AuthProvider } from "../src/providers/AuthProvider";
import {ConfirmationToastProvider} from "../src/providers/ConfirmationToastProvider";
import { LocaleProvider,useLocale } from "../src/providers/LocaleProvider";
import { NetworkProvider } from "../src/providers/NetworkProvider";

if (__DEV__) {
  LogBox.ignoreLogs(["Cannot connect to Expo CLI."]);
}

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

function RootContent({fontsReady}:{fontsReady:boolean}){
  const {ready}=useLocale();
  const started=useRef(Date.now());
  useEffect(()=>{
    if(fontsReady&&ready){
      void SplashScreen.hideAsync().catch(()=>undefined);
      if(__DEV__)console.info("[startup] fonts and locale ready in "+(Date.now()-started.current)+"ms");
    }
  },[fontsReady,ready]);
  if(!fontsReady||!ready)return <View style={{flex:1,backgroundColor:colors.background,justifyContent:"center",alignItems:"center"}}><ActivityIndicator color={colors.primary}/></View>;
  return <PushNotificationsBridgeAndStack/>;
}
function PushNotificationsBridgeAndStack(){
  return <><PushNotificationsBridge/><StatusBar style="dark"/><ConnectivityBanner/><AccountSuspensionOverlay/><Stack screenOptions={{headerShown:false,animation:"none"}} /><SmartBackController/></>;
}
export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ Vazirmatn_400Regular, Vazirmatn_500Medium, Vazirmatn_600SemiBold, Vazirmatn_700Bold });
  return <SafeAreaProvider><LocaleProvider><AppCrashBoundary><NetworkProvider><AuthProvider><ConfirmationToastProvider><RootContent fontsReady={fontsLoaded||Boolean(fontError)}/></ConfirmationToastProvider></AuthProvider></NetworkProvider></AppCrashBoundary></LocaleProvider></SafeAreaProvider>;
}

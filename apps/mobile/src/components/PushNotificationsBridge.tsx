import Constants from "expo-constants";
import {router} from "expo-router";
import {useEffect,useRef} from "react";
import {Alert,AppState,Platform} from "react-native";
import {useLocale} from "../providers/LocaleProvider";
import {notificationApi} from "../lib/api";
import {publishNotificationUnread} from "../lib/notification-events";
import {safeNotificationDeepLink} from "../lib/notification-routing";
import {onPushPreferenceChange} from "../lib/push-events";
import {useAuth} from "../providers/AuthProvider";

/**
 * Remote push requires a development/production build plus EAS project ID and
 * APNs/FCM credentials. Expo Go (SDK 57) can use the in-app inbox only.
 * Import the native module lazily to keep Expo Go/web safe.
 */
let deviceQueue=Promise.resolve();
function serializeDevice(action:()=>Promise<void>){const next=deviceQueue.then(action);deviceQueue=next.catch(()=>undefined);return next;}
export function PushNotificationsBridge(){
  const {session,status,accessState}=useAuth();
  const {language}=useLocale();
  const accessToken=status==="authenticated"&&accessState==="active"?session?.accessToken:undefined;
  const actor=accessToken?session?.user.id:undefined;
  const current=useRef({actor,accessToken,language});current.current={actor,accessToken,language};
  useEffect(()=>{
    if(!actor||!accessToken||Platform.OS==="web"||Constants.appOwnership==="expo")return;
    const tokenNow=()=>current.current.actor===actor?current.current.accessToken:undefined;
    let alive=true;
    let registeredToken:string|null=null;
    let registrationAccessToken:string|null=null;
    let subscriptions:Array<{remove:()=>void}>=[];
    let refreshDevice:(()=>Promise<void>)|null=null;
    const refreshUnread=async()=>{
      try{
        const token=tokenNow();if(!token)return;
        const response=await notificationApi.unreadCount(token);
        if(alive&&tokenNow()===token)publishNotificationUnread(token,response.unreadCount);
      }catch{/* In-app inbox remains accessible when network is offline. */}
    };
    const navigateFromResponse=async(data:Record<string,unknown>|undefined)=>{
      const token=tokenNow(),id=data?.notificationId;
      if(!alive||!token||typeof id!=="string"||!/^[0-9a-f-]{36}$/i.test(id))return;
      try{
        const {notification}=await notificationApi.openPush(token,id);
        if(!alive||tokenNow()!==token)return;
        const destination=safeNotificationDeepLink(notification.deepLink);
        const labels=current.current.language==="fa-AF"?{open:"باز کردن",close:"بستن"}:current.current.language==="ps-AF"?{open:"پرانیستل",close:"بندول"}:{open:"Open",close:"Close"};
        Alert.alert(notification.title,notification.body,[{text:labels.close,style:"cancel"},...(destination?[{text:labels.open,onPress:()=>{if(alive&&tokenNow()===token)router.push(destination as never);}}]:[])]);
      }catch{/* Never open another account’s notification or trust the payload route. */}
    };
    const start=async()=>{
      try{
        const Notifications=await import("expo-notifications");
        if(!alive)return;
        Notifications.setNotificationHandler({
          handleNotification:async()=>({
            shouldShowBanner:true,shouldShowList:true,shouldPlaySound:true,shouldSetBadge:false,
          }),
        });
        subscriptions.push(Notifications.addNotificationResponseReceivedListener(response=>{
          void navigateFromResponse(response.notification.request.content.data as Record<string,unknown>);
        }));
        subscriptions.push(Notifications.addNotificationReceivedListener(()=>{void refreshUnread();}));
        const last=await Notifications.getLastNotificationResponseAsync();
        if(last){
          void navigateFromResponse(last.notification.request.content.data as Record<string,unknown>);
          await Notifications.clearLastNotificationResponseAsync().catch(()=>undefined);
        }
        let registering=false;
        const syncDevice=async()=>{
          if(registering||!alive)return;
          registering=true;
          try{
            const initial=tokenNow();if(!initial)return;
            const prefs=await notificationApi.preferences(initial);
            if(!alive)return;
            if(!prefs.preferences.pushEnabled){
              if(registeredToken){
                const old=registeredToken;registeredToken=null;
                await serializeDevice(async()=>{const token=tokenNow();if(token)await notificationApi.unregisterDevice(token,old).catch(()=>undefined);});
              }
              return;
            }
            const projectId=Constants.easConfig?.projectId??Constants.expoConfig?.extra?.eas?.projectId;
            if(typeof projectId!=="string"||!projectId)return;
            if(Platform.OS==="android"){
              await Notifications.setNotificationChannelAsync("futsal-updates",{
                name:"Futsal updates",importance:Notifications.AndroidImportance.HIGH,
              });
            }
            const current=await Notifications.getPermissionsAsync();
            const permission=current.granted?current:await Notifications.requestPermissionsAsync();
            if(!permission.granted||!alive)return;
            const token=(await Notifications.getExpoPushTokenAsync({projectId})).data;
            if(!alive||!token)return;
            await serializeDevice(async()=>{
              const auth=tokenNow();if(!alive||!auth||token===registeredToken)return;
              await notificationApi.registerDevice(auth,{expoPushToken:token,platform:Platform.OS==="ios"?"IOS":"ANDROID"});
              if(!alive||!tokenNow()){await notificationApi.unregisterDevice(auth,token).catch(()=>undefined);return;}
              registeredToken=token;registrationAccessToken=auth;
            });
          }catch(e){
            if(__DEV__)console.warn("Push registration not active:",e);
          }finally{registering=false;}
        };
        refreshDevice=syncDevice;
        await syncDevice();
        if(!alive)return;
        subscriptions.push(Notifications.addPushTokenListener(()=>{
          void syncDevice();
        }));
      }catch(e){
        // Missing APNs/FCM credentials, unsupported environment and temporary
        // connectivity must not break the in-app notification center.
        if(__DEV__)console.warn("Push notifications not active:",e);
      }
    };
    void start();
    const offPreference=onPushPreferenceChange(()=>{if(refreshDevice)void refreshDevice();});
    const appState=AppState.addEventListener("change",next=>{
      if(next==="active"){
        void refreshUnread();
        if(refreshDevice)void refreshDevice();
      }
    });
    return ()=>{
      alive=false;
      offPreference();
      appState.remove();
      for(const subscription of subscriptions)subscription.remove();
      const old=registeredToken,auth=registrationAccessToken;
      if(old&&auth)void serializeDevice(()=>notificationApi.unregisterDevice(auth,old)).catch(()=>undefined);
    };
  },[actor]);
  return null;
}

import { authResponseSchema, type AuthResponse } from "@leaguekick/contracts";
import { isNativeSessionAllowed } from "./mobile-platform-access";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const SESSION_KEY = "leaguekick.auth.session.v1";
type BrowserStorage={getItem:(key:string)=>string|null;setItem:(key:string,value:string)=>void;removeItem:(key:string)=>void;};
function stores(){
 return globalThis as unknown as {localStorage?:BrowserStorage;sessionStorage?:BrowserStorage};
}
function isAdmin(session:AuthResponse){return session.user.roles.includes("PLATFORM_ADMIN")||process.env.EXPO_PUBLIC_ADMIN_MODE==="true";}
export async function readStoredSession():Promise<AuthResponse|null>{
 try{
  if(Platform.OS==="web"){
    const s=stores();
    const temporary=s.sessionStorage?.getItem(SESSION_KEY);
    if(temporary){s.localStorage?.removeItem(SESSION_KEY);return JSON.parse(temporary) as AuthResponse;}
    const raw=s.localStorage?.getItem(SESSION_KEY);
    if(!raw)return null;
    const session=JSON.parse(raw) as AuthResponse;
    // Never restore an old administrator token from persistent browser storage.
    if(isAdmin(session)){s.localStorage?.removeItem(SESSION_KEY);return null;}
    return session;
  }
  const value=await SecureStore.getItemAsync(SESSION_KEY);
  if(!value)return null;
  const parsed=authResponseSchema.safeParse(JSON.parse(value));
  if(!parsed.success){await SecureStore.deleteItemAsync(SESSION_KEY);return null;}
  // Return well-formed legacy sessions to the provider for safe cleanup;
  // never restore them as authenticated native sessions.
  return parsed.data;
 }catch{
  // Corrupt native storage is never treated as an authenticated session.
  if(Platform.OS!=="web")await SecureStore.deleteItemAsync(SESSION_KEY).catch(()=>undefined);
  return null;
 }
}
export async function writeStoredSession(session:AuthResponse):Promise<void>{
 const value=JSON.stringify(session);
 if(Platform.OS==="web"){
   const s=stores();
   if(isAdmin(session)){s.localStorage?.removeItem(SESSION_KEY);(s.sessionStorage??null)?.setItem(SESSION_KEY,value);}
   else{s.sessionStorage?.removeItem(SESSION_KEY);s.localStorage?.setItem(SESSION_KEY,value);}
   return;
 }
 if(!isNativeSessionAllowed(session))throw new Error("Refusing to persist an unscoped native session.");
 await SecureStore.setItemAsync(SESSION_KEY,value,{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY});
}
export async function clearStoredSession():Promise<void>{
 if(Platform.OS==="web"){const s=stores();s.sessionStorage?.removeItem(SESSION_KEY);s.localStorage?.removeItem(SESSION_KEY);return;}
 await SecureStore.deleteItemAsync(SESSION_KEY);
}

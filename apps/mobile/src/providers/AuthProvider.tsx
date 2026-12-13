import { isWebSessionAllowed } from "../lib/web-platform-access";
import type { AccountProfileUpdateRequest, AuthResponse, LoginRequest, RegisterRequest } from "@leaguekick/contracts";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState, Platform } from "react-native";
import { isNativeSessionAllowed } from "../lib/mobile-platform-access";
import { useNetwork } from "./NetworkProvider";
import { accountCheckDelay } from "../lib/api-reachability";
import { classifySessionFailure, createSingleFlight } from "../lib/session-recovery";
import { ApiRequestError, authApi, setAccountAccessListener, type LocalMediaUpload } from "../lib/api";
import { clearActiveUserApiCache, setApiCacheUserScope } from "../lib/api-cache";
import { clearStoredSession, readStoredSession, writeStoredSession } from "../lib/auth-storage";

type AuthStatus = "hydrating" | "anonymous" | "authenticated";
type AccountAccessState = "active" | "suspended";
type AccountCheckResult = "active" | "suspended" | "offline" | "signed_out" | "unchanged";

type AuthContextValue = {
  status: AuthStatus;
  accessState: AccountAccessState;
  session: AuthResponse | null;
  signIn: (input: LoginRequest) => Promise<AuthResponse>;
  register: (input: RegisterRequest) => Promise<AuthResponse>;
  updateProfile: (input: AccountProfileUpdateRequest) => Promise<AuthResponse>;
  uploadProfileImage: (source:LocalMediaUpload) => Promise<AuthResponse>;
  signOut: () => Promise<void>;
  revalidate: () => Promise<AccountCheckResult>;
};

const AuthContext = createContext<AuthContextValue | null>(null);


function isSuspendedError(error: unknown) {
  return error instanceof ApiRequestError && error.code === "ACCOUNT_SUSPENDED";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("hydrating");
  const [accessState, setAccessState] = useState<AccountAccessState>("active");
  const [session, setSession] = useState<AuthResponse | null>(null);
  const currentSession = useRef<AuthResponse | null>(null);
  const actorEpoch = useRef(0);
  const refreshFlight = useRef(createSingleFlight<AccountCheckResult>());
  const accountFlight=useRef(createSingleFlight<AccountCheckResult>());
  const { isOnline, apiReachable, apiReconnectVersion, reconnectVersion } = useNetwork();
  // Serialize SecureStore writes and deletes; a late refresh must not restore
  // credentials after sign-out or overwrite a newer session.
  const storageQueue = useRef(Promise.resolve());
  const persist = useCallback((operation: () => Promise<void>) => {
    const pending = storageQueue.current.then(operation);
    storageQueue.current = pending.catch(() => undefined);
    return pending;
  }, []);

  const clearSession = useCallback(async () => {
    actorEpoch.current += 1;
    currentSession.current = null;
    const cacheCleanup = clearActiveUserApiCache();
    setSession(null);
    setStatus("anonymous");
    setAccessState("active");
    await Promise.all([cacheCleanup, persist(clearStoredSession)]);
  }, [persist]);

  const adopt = useCallback(async (next: AuthResponse) => {
    if(!(Platform.OS==="web"?isWebSessionAllowed(next):isNativeSessionAllowed(next))){
      await clearSession();
      void authApi.logout(next.refreshToken,next.accessToken).catch(()=>undefined);
      throw new ApiRequestError("SESSION_PLATFORM_MISMATCH","Sign in again on this platform.",401);
    }
    currentSession.current = next;
    setApiCacheUserScope(next.user.id,next.accessToken);
    setSession(next);
    setStatus("authenticated");
    setAccessState("active");
    await persist(() => writeStoredSession(next));
    return next;
  }, [persist, clearSession]);


  useEffect(() => {
    setAccountAccessListener((event, accessToken) => {
      if(!accessToken||currentSession.current?.accessToken!==accessToken)return;
      if(event==="ACCOUNT_SUSPENDED"){setApiCacheUserScope(null,null);setAccessState("suspended");}
      else void clearSession().catch(()=>undefined);
    });
    return () => setAccountAccessListener(null);
  }, [clearSession]);

  // Only one rotation per refresh token; overlapping foreground, periodic
  // and manual checks share the same result. Never replay an ambiguous POST.
  const refreshSession = useCallback(async (): Promise<AccountCheckResult> => {
    const snapshot = currentSession.current;
    if (!snapshot) return "signed_out";
    const epoch = actorEpoch.current;
    return refreshFlight.current.run(snapshot.refreshToken, async () => {
      try {
        const refreshed = await authApi.refresh(snapshot.refreshToken);
        if (epoch !== actorEpoch.current || currentSession.current?.refreshToken !== snapshot.refreshToken) {
          void authApi.logout(refreshed.refreshToken,refreshed.accessToken).catch(()=>undefined);return "unchanged";
        }
        await adopt(refreshed);
        return "active";
      } catch (error) {
        if (epoch !== actorEpoch.current || currentSession.current?.refreshToken !== snapshot.refreshToken) return "unchanged";
        const outcome = classifySessionFailure(error);
        if (outcome === "suspended"){setApiCacheUserScope(null,null);setAccessState("suspended");}
        if (outcome === "signed_out") await clearSession();
        return outcome;
      }
    });
  }, [adopt, clearSession]);

  useEffect(() => {
    let active = true;
    const epoch = actorEpoch.current;
    void (async () => {
      const stored = await readStoredSession();
      if (!active || epoch !== actorEpoch.current) return;
      if (!stored) {
        setStatus("anonymous");
        return;
      }
      if(!(Platform.OS==="web"?isWebSessionAllowed(stored):isNativeSessionAllowed(stored))){
        // Existing clients sign in once for their immutable platform session.
        // Do not relabel, reuse or display a legacy or wrong-platform token.
        await clearSession().catch(()=>undefined);
        void authApi.logout(stored.refreshToken,stored.accessToken).catch(()=>undefined);
        return;
      }
      setApiCacheUserScope(stored.user.id,stored.accessToken);
      currentSession.current = stored;
      setSession(stored);
      setStatus("authenticated");
      // The foreground account check below validates the stored access token
      // and rotates only when required; avoid an unnecessary startup POST.
    })();
    return () => { active = false; };
  }, [clearSession]);

  const checkAccount = useCallback(async (): Promise<AccountCheckResult> => {
    const snapshot = currentSession.current;
    if (!snapshot) return "signed_out";
    const epoch = actorEpoch.current;
    return accountFlight.current.run(snapshot.accessToken+":"+epoch,async()=>{
    const stillCurrent = () => epoch === actorEpoch.current && currentSession.current?.refreshToken === snapshot.refreshToken;
    if (!isOnline || apiReachable === false) return "offline";
    if (refreshFlight.current.has(snapshot.refreshToken)) return refreshSession();
    if (Date.parse(snapshot.accessTokenExpiresAt) <= Date.now()) return refreshSession();

    try {
      const { user } = await authApi.me(snapshot.accessToken);
      if (!stillCurrent()) return "unchanged";
      const currentRoles = [...snapshot.user.roles].sort().join(",");
      const nextRoles = [...user.roles].sort().join(",");
      // Drop all old-role snapshots before requesting a token with the new grants.
      if (currentRoles !== nextRoles) setApiCacheUserScope(null,null);
      if (currentRoles !== nextRoles) return refreshSession();
      setApiCacheUserScope(snapshot.user.id,snapshot.accessToken);
      setAccessState("active");
      if (JSON.stringify(snapshot.user) !== JSON.stringify(user)) {
        await adopt({ ...snapshot, user });
      }
      return "active";
    } catch (error) {
      if (!stillCurrent()) return "unchanged";
      if (error instanceof ApiRequestError && error.isTransient) return "offline";
      if (isSuspendedError(error)) {
        setApiCacheUserScope(null,null);
        setAccessState("suspended");
        return "suspended";
      }
      if (error instanceof ApiRequestError && error.code === "INVALID_ACCESS_TOKEN") {
        return refreshSession();
      }
      if (error instanceof ApiRequestError && (error.code === "ACCOUNT_UNAVAILABLE" || error.code === "SESSION_REVOKED" || error.code==="ADMIN_ACCESS_REVOKED" || error.code==="SESSION_PLATFORM_MISMATCH" || error.code==="PLATFORM_ROLE_DENIED")) {
        await clearSession();
        return "signed_out";
      }
      return "unchanged";
    }
    });
  }, [adopt, clearSession, refreshSession, isOnline, apiReachable]);

  useEffect(()=>{
    if(status!=="authenticated"||!session||!isOnline||apiReachable===false)return;
    let disposed=false,revision=0,failures=0;
    let timer:ReturnType<typeof setTimeout>|undefined;
    const stop=()=>{revision++;clearTimeout(timer);};
    const active=()=>AppState.currentState==="active"||AppState.currentState===null;
    const tick=async()=>{
      const run=++revision;clearTimeout(timer);
      if(disposed||!active())return;
      const result=await checkAccount().catch(()=>"offline" as const);
      if(disposed||run!==revision||!active()||result==="signed_out")return;
      failures=result==="offline"?failures+1:0;
      const current=currentSession.current;if(!current)return;
      const interval=accountCheckDelay(result,failures,Date.parse(current.accessTokenExpiresAt)-Date.now());
      timer=setTimeout(()=>{void tick();},interval);
    };
    void tick();
    const appStateSubscription=AppState.addEventListener("change",nextState=>{
      if (nextState === "active")void tick();else stop();
    });
    return()=>{disposed=true;stop();appStateSubscription.remove();};
  },[checkAccount,session?.accessToken,status,isOnline,apiReachable,apiReconnectVersion,reconnectVersion]);

  const signIn = useCallback(async (input: LoginRequest) => {
    const epoch = ++actorEpoch.current;
    const next = await authApi.login(input);
    if (epoch !== actorEpoch.current) {
      void authApi.logout(next.refreshToken,next.accessToken).catch(()=>undefined);
      throw new Error("Sign-in was superseded.");
    }
    return adopt(next);
  }, [adopt]);
  const register = useCallback(async (input: RegisterRequest) => {
    const next=await authApi.register(input);
    // Registration UI intentionally returns to login rather than adopting a session.
    if(Platform.OS!=="web")void authApi.logout(next.refreshToken,next.accessToken).catch(()=>undefined);
    return next;
  }, []);

  const updateProfile = useCallback(async (input: AccountProfileUpdateRequest) => {
    if (!session) throw new Error("Authentication is required.");
    const epoch = actorEpoch.current;
    const { user } = await authApi.updateProfile(session.accessToken, input);
    const current = currentSession.current;
    if (epoch !== actorEpoch.current || !current || current.user.id !== session.user.id) throw new Error("Account changed.");
    return adopt({ ...current, user });
  }, [adopt, session]);

  const uploadProfileImage = useCallback(async (source:LocalMediaUpload)=>{
    if(!session)throw new Error("Authentication is required.");
    const epoch = actorEpoch.current;
    const {user}=await authApi.uploadProfileImage(session.accessToken,source);
    const current=currentSession.current;
    if(epoch!==actorEpoch.current||!current||current.user.id!==session.user.id)throw new Error("Account changed.");
    return adopt({...current,user});
  },[adopt,session]);

  const signOut = useCallback(async () => {
    const current = currentSession.current;
    await clearSession();
    if (current) await authApi.logout(current.refreshToken,current.accessToken).catch(() => undefined);
  }, [clearSession, session]);

  const value = useMemo(
    () => ({
      status,
      accessState,
      session,
      signIn,
      register,
      updateProfile,
      uploadProfileImage,
      signOut,
      revalidate: checkAccount,
    }),
    [status, accessState, session, signIn, register, updateProfile, uploadProfileImage, signOut, checkAccount],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}

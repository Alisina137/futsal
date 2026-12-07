import NetInfo from "@react-native-community/netinfo";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import { systemApi } from "../lib/api";
import {advanceApiProbe,initialApiProbeState,apiProbeDelay} from "../lib/api-reachability";

type NetworkContextValue = {
  isOnline: boolean;
  hasResolved: boolean;
  reconnectVersion: number;
  apiReachable: boolean | null;
  apiHasResolved: boolean;
  apiReconnectVersion: number;
  checkApiNow: () => Promise<boolean | null>;
};

const NetworkContext = createContext<NetworkContextValue | null>(null);
export function NetworkProvider({ children }: { children: ReactNode }) {
  const [isOnline, setOnline] = useState(true);
  const [hasResolved, setResolved] = useState(false);
  const [reconnectVersion, setReconnectVersion] = useState(0);
  const [apiReachable, setApiReachable] = useState<boolean | null>(null);
  const [apiHasResolved, setApiHasResolved] = useState(false);
  const [apiReconnectVersion, setApiReconnectVersion] = useState(0);
  const probing = useRef<{epoch:number;promise:Promise<boolean|null>}|null>(null);
  const apiReachableRef = useRef<boolean | null>(null);
  const apiProbeHistory = useRef(initialApiProbeState());
  const isOnlineRef = useRef(true);
  // A pending health fetch from before a connectivity change must not publish
  // a stale response after Wi-Fi/data disconnects or reconnects.
  const probeEpoch = useRef(0);

  const commitApiReachability = useCallback((next: boolean | null) => {
    apiReachableRef.current = next;
    setApiReachable(next);
  }, []);

  const resetApiProbeHistory = useCallback(() => {
    apiProbeHistory.current = initialApiProbeState();
    probeEpoch.current += 1;
  }, []);

  const checkApiNow = useCallback(():Promise<boolean|null> => {
    if(!isOnlineRef.current)return Promise.resolve(null);
    const epoch=probeEpoch.current;
    if(probing.current?.epoch===epoch)return probing.current.promise;
    const promise=(async()=>{
      const succeeded=await systemApi.probe().catch(()=>false);
      if(epoch!==probeEpoch.current||!isOnlineRef.current)return null;
      const result=advanceApiProbe(apiProbeHistory.current,succeeded,Date.now());
      apiProbeHistory.current=result.state;
      if(result.state.reachable!==apiReachableRef.current)commitApiReachability(result.state.reachable);
      if(result.state.reachable!==null)setApiHasResolved(true);
      if(result.recovered)setApiReconnectVersion(value=>value+1);
      return succeeded;
    })().finally(()=>{if(probing.current?.promise===promise)probing.current=null;});
    probing.current={epoch,promise};return promise;
  },[commitApiReachability]);

  useEffect(() => NetInfo.addEventListener((state) => {
    const next = state.isConnected !== false && state.isInternetReachable !== false;
    const previous=isOnlineRef.current;
    if (next!==previous) {
      isOnlineRef.current=next;
      resetApiProbeHistory();
      commitApiReachability(null);
      setApiHasResolved(false);
      if (!previous && next) setReconnectVersion(value=>value+1);
    }
    setOnline(next);
    setResolved(true);
  }), [commitApiReachability, resetApiProbeHistory]);

  useEffect(()=>{
    if(!isOnline)return;
    let disposed=false,revision=0;
    let timer:ReturnType<typeof setTimeout>|undefined;
    const stop=()=>{revision++;clearTimeout(timer);};
    const active=()=>AppState.currentState==="active"||AppState.currentState===null;
    const tick=async()=>{
      const run=++revision;clearTimeout(timer);
      if(disposed||!active())return;
      await checkApiNow();
      if(!disposed&&run===revision&&active())timer=setTimeout(()=>{void tick();},apiProbeDelay(apiProbeHistory.current));
    };
    void tick();
    const subscription=AppState.addEventListener("change",state=>{
      if(state==="active")void tick();else stop();
    });
    return()=>{disposed=true;stop();subscription.remove();};
  },[checkApiNow,isOnline]);

  const value = useMemo(() => ({
    isOnline,
    hasResolved,
    reconnectVersion,
    apiReachable,
    apiHasResolved,
    apiReconnectVersion,
    checkApiNow,
  }), [isOnline, hasResolved, reconnectVersion, apiReachable, apiHasResolved, apiReconnectVersion, checkApiNow]);

  return <NetworkContext.Provider value={value}>{children}</NetworkContext.Provider>;
}

export function useNetwork() {
  const context = useContext(NetworkContext);
  if (!context) throw new Error("useNetwork must be used inside NetworkProvider");
  return context;
}

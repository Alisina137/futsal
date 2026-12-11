import {createContext,useContext} from "react";
export const OwnerWorkspaceContext=createContext(false);
export function useOwnerDesktopWorkspace(){return useContext(OwnerWorkspaceContext);}

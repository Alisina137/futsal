import {randomUUID} from "node:crypto";
import type {UserRole} from "@leaguekick/contracts";
import type {TokenService,AccessSnapshot,AccessAccountStatus} from "../src/modules/auth/token.service.js";
/** Test-only persisted session fixtures; no production authorization bypass. */
const fixtures=new WeakMap<TokenService,{rows:Map<string,{userId:string;snapshot:AccessSnapshot}>;status:AccessAccountStatus}>();
function state(tokens:TokenService){
 let fixture=fixtures.get(tokens);
 if(!fixture){
  fixture={rows:new Map(),status:"ACTIVE"};fixtures.set(tokens,fixture);
  const local=fixture;
  tokens.setSnapshotValidator(async(userId,sid)=>{
   const row=sid?local.rows.get(sid):undefined;
   return row?.userId===userId?{...row.snapshot,status:local.status}:{status:null,roles:[],sessionActive:false,revokedAt:null,clientPlatform:null};
  });
 }
 return fixture;
}
export function setTestAccessStatus(tokens:TokenService,status:AccessAccountStatus){state(tokens).status=status;}
export function issueTestAccessToken(tokens:TokenService,userId:string,roles:UserRole[]){
 const fixture=state(tokens),sid=randomUUID(),clientPlatform=roles.includes("PLATFORM_ADMIN")?"WEB" as const:undefined;
 fixture.rows.set(sid,{userId,snapshot:{status:"ACTIVE",roles,sessionActive:true,revokedAt:null,clientPlatform:clientPlatform??null}});
 return tokens.createAccessToken(userId,roles,sid,Date.now(),clientPlatform);
}

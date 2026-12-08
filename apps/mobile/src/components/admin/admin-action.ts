/** A confirmed admin action; false refresh denotes a read-only inspection. */
export type AdminAction=(task:()=>Promise<unknown>,success:string,refresh?:boolean,target?:string)=>Promise<void>;

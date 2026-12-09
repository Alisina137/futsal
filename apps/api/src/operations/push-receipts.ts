type Receipt={status:"ok"|"error";details?:{error?:string}};
type ReceiptTransport=(ids:string[])=>Promise<Record<string,Receipt>>;
/** Expo receipts prove provider handoff, never handset delivery. Bounded, best-effort process memory. */
export const expoReceiptTransport:ReceiptTransport=async ids=>{
  const response=await fetch("https://exp.host/--/api/v2/push/getReceipts",{method:"POST",
    headers:{"Content-Type":"application/json",Accept:"application/json",...(process.env.EXPO_ACCESS_TOKEN?{Authorization:"Bearer "+process.env.EXPO_ACCESS_TOKEN}:{})},
    body:JSON.stringify({ids}),signal:AbortSignal.timeout(10_000)});
  if(!response.ok)throw Error("Receipt gateway unavailable");
  const result=await response.json() as {data?:Record<string,Receipt>;errors?:unknown[]};
  if(result.errors?.length||!result.data||typeof result.data!=="object")throw Error("Invalid receipt response");
  return result.data;
};
export function createReceiptTracker(send:ReceiptTransport=expoReceiptTransport,clock=Date.now,emit:(record:object)=>void=record=>console.info(JSON.stringify(record))){
  const pending=new Map<string,{created:number;next:number}>();
  const maxPending=2000,delay=15*60_000,expiry=23*60*60_000;
  let providerAccepted=0,providerRejected=0,unknown=0,lookupFailures=0,unregistered=0;
  function accept(id:string|undefined){
    if(!id||!/^[-a-zA-Z0-9]{1,128}$/.test(id)){unknown++;return;}
    if(pending.has(id))return;
    if(pending.size>=maxPending){unknown++;return;}
    const now=clock();pending.set(id,{created:now,next:now+delay});
  }
  async function poll(){
    const now=clock();
    for(const [id,item] of pending)if(now-item.created>=expiry){pending.delete(id);unknown++;}
    const ids=[...pending].filter(([,item])=>item.next<=now).slice(0,100).map(([id])=>id);
    if(!ids.length)return;
    for(const id of ids)pending.get(id)!.next=now+5*60_000;
    try{
      const receipts=await send(ids);
      for(const id of ids){
        const receipt=Object.hasOwn(receipts,id)?receipts[id]:undefined;
        if(receipt?.status==="ok"){pending.delete(id);providerAccepted++;}
        else if(receipt?.status==="error"){pending.delete(id);providerRejected++;if(receipt.details?.error==="DeviceNotRegistered")unregistered++;}
      }
      emit({event:"push_receipt_batch",providerAccepted,providerRejected,unregistered,unknown,pending:pending.size});
    }catch{lookupFailures++;emit({event:"push_receipt_lookup_failed",lookupFailures});}
  }
  return {accept,poll,snapshot:()=>({scope:"PROCESS_LOCAL_BEST_EFFORT",pending:pending.size,providerAccepted,providerRejected,unknown,lookupFailures,unregistered})};
}

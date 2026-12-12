/** Independent owners prevent one map unmount from releasing another map's gesture. */
export function createScrollInteractionLock(onChange:(locked:boolean)=>void){
 const owners=new Set<symbol>();
 return (owner:symbol,locked:boolean)=>{
  const before=owners.size>0;
  if(locked)owners.add(owner);else owners.delete(owner);
  const after=owners.size>0;
  if(before!==after)onChange(after);
 };
}

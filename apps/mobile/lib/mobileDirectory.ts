export function matchesDirectory(term:string,...values:unknown[]){
  return values.join(" ").toLowerCase().includes(term.trim().toLowerCase());
}

export function filterAccess<T extends {adminOnly?:boolean;label:string}>(items:T[],admin:boolean,term=""){
  return items.filter(item=>(!item.adminOnly||admin)&&matchesDirectory(term,item.label));
}

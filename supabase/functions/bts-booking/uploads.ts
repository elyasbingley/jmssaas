import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
const bucket="inbox-attachments";
const formats:Record<string,string>={"image/jpeg":"jpg","video/mp4":"mp4","video/quicktime":"mov","application/pdf":"pdf"};
type FileSpec={name:string;path:string;mime:string};
export async function prepare(db:SupabaseClient,tenant:string,types:string[]){
 if(!Array.isArray(types)||!types.length||types.length>16||types.some(t=>typeof t!=="string"||!Object.hasOwn(formats,t)))throw Error();
 for(const [prefix,max] of [["image",10],["video",3],["application",3]] as const)if(types.filter(t=>t.startsWith(prefix)).length>max)throw Error();
 const id=crypto.randomUUID();
 const files=types.map((mime,i)=>{
   const name="attachment-"+(i+1)+"."+formats[mime];
   return {mime,name,path:tenant+"/website/"+crypto.randomUUID()+"/"+name};
 });
 const {error}=await db.from("bts_upload_batches").insert({id,files});if(error)throw error;
 const urls=await Promise.all(files.map(async f=>{
   const {data,error}=await db.storage.from(bucket).createSignedUploadUrl(f.path);
   if(error||!data)throw Error();return data.signedUrl;
 }));
 return Response.json({batch:id,urls},{headers:{"Cache-Control":"no-store"}});
}
export async function verify(db:SupabaseClient,batch:string,photo:boolean){
 const {data,error}=await db.from("bts_upload_batches").select("files").eq("id",batch).is("message_id",null).gt("created_at",new Date(Date.now()-7200000).toISOString()).single();
 if(error||!data)throw Error();
 const files=data.files as FileSpec[];
 if(photo&&!files.some(f=>f.mime==="image/jpeg"))throw Error();
 return await Promise.all(files.map(async f=>{
  const store=db.storage.from(bucket);
  // Read only the signature. Use the object response itself for size and type:
  // Storage /info metadata varies across SDK and service versions.
  const {data:url}=await store.createSignedUrl(f.path,60);
  if(!url)throw Error("Cannot verify attachment");
  const res=await fetch(url.signedUrl,{headers:{Range:"bytes=0-15","Accept-Encoding":"identity"},signal:AbortSignal.timeout(15000)});
  const range=/^bytes 0-\d+\/(\d+)$/i.exec(res.headers.get("content-range")||"");
  const bytes=Number(res.status===206?range?.[1]:res.headers.get("content-length"));
  const mime=res.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if(![200,206].includes(res.status)||!Number.isSafeInteger(bytes)||bytes<8||
    bytes>(f.mime.startsWith("video/")?50:15)*1e6||mime!==f.mime||!res.body){
    await res.body?.cancel();throw Error("Invalid attachment metadata");
  }
  const reader=res.body.getReader();
  const u=new Uint8Array(8);
  let offset=0;
  try {
    while(offset<u.length){
      const {value,done}=await reader.read();
      if(done)throw Error("Truncated attachment");
      const chunk=value.subarray(0,u.length-offset);
      u.set(chunk,offset);offset+=chunk.length;
    }
  } finally {await reader.cancel();}
  const s=String.fromCharCode(...u);
  if(f.mime==="application/pdf"?!s.startsWith("%PDF-"):f.mime==="image/jpeg"?!(u[0]===255&&u[1]===216&&u[2]===255):s.slice(4,8)!=="ftyp")throw Error();
  return {...f,bytes};
 }));
}
// A signed PUT expires after two hours. Only reap older unclaimed batches.
export async function clean(db:SupabaseClient){
 const {data}=await db.from("bts_upload_batches").select("id,files").is("message_id",null).lt("created_at",new Date(Date.now()-10800000).toISOString()).limit(10);
 for(const row of data||[]){
  const {error}=await db.storage.from(bucket).remove(row.files.map((f:FileSpec)=>f.path));
  if(!error)await db.from("bts_upload_batches").delete().eq("id",row.id).is("message_id",null);
 }
}
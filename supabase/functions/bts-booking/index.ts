import {prepare,verify,clean} from "./uploads.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const tenant = "00000000-0000-0000-0000-000000000001";
const digest = "b04cc8bc8a6ba5c527eaea4e45bd92f4a5f7a84f81287d335e4b4eec34a69eb3";
async function hash(text: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), x=>x.toString(16).padStart(2,"0")).join("");
}
const reply = (status:number, result:string) => Response.json({result},{status});

Deno.serve(async req=>{
  if (req.method !== "POST") return reply(405,"method");
  const tokenHash = await hash(req.headers.get("x-booking-token") ?? "");
  if (tokenHash !== digest) return reply(401,"unauthorized");
  if (Number(req.headers.get("content-length")) > 3800000) return reply(413,"size");
  const b = await req.json().catch(()=>null);
  const db = createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
  if(b?.action==="prepare"){
    try{await clean(db);return await prepare(db,tenant,b.types)}catch{return reply(400,"upload")}
  }
  const inquiry=b?.source!=="Booking request"&&b?.action==="submit";
  const claim=b?.source==="Warranty claim";
  if(inquiry){
   if(typeof b.message!=="string"||!b.message.trim()||b.message.length>6000||(!claim&&!b.batch&&b.standardEnquiry!==true)||(claim&&!String(b.address||"").trim()))return reply(400,"fields");
   b.address=b.address||"Address pending";b.preference="Contact customer";b.priceAccepted="Pending";
  }
  if (!b || !["requestId","name","mobile","address","suburb","service","preference","priceAccepted"].every(k=>typeof b[k]==="string" && b[k].trim() && b[k].length<=150)
    || !Array.isArray(b.photos) || b.photos.length>3 || b.photos.join("").length>3500000
    || !/^(?:0|\+?61)4\d{8}$/.test(b.mobile)) return reply(400,"fields");
  const draft = inquiry ? {
    source:claim?"bts_warranty":"bts_enquiry",client_name:b.name,client_phone:b.mobile,
    address_line1:b.address,suburb:b.suburb,state:"NSW",title:b.service,description:b.message,batch:b.batch||null
  } : {
    batch:b.batch||null,
    source:"bts_booking",client_name:b.name,client_phone:b.mobile,
    address_line1:b.address,suburb:b.suburb,state:"NSW",title:b.service,
    preference:b.preference, price_accepted:b.priceAccepted,confidence:"high",
    description:["Requested: "+b.preference,"Price accepted: "+b.priceAccepted,
      "Mobile: "+b.mobile,b.notes ? "Customer notes: "+String(b.notes).slice(0,1000) : ""].filter(Boolean).join("\n")
  };
  const key = await hash(JSON.stringify([tenant,b.requestId,draft,b.photos]));
  const id = [key.slice(0,8),key.slice(8,12),"4"+key.slice(13,16),"a"+key.slice(17,20),key.slice(20,32)].join("-");

  // Keep attribution out of the idempotency hash. Never accept arbitrary
  // URLs, query strings or campaign values in the reporting dimensions.
  const a = b.acquisition;
  const path = (value: unknown) => typeof value === "string" &&
    /^\/[a-z0-9/-]{0,140}$/i.test(value) ? value : "/unknown";
  const channels = ["google_organic","google_paid","other_paid","campaign",
    "referral","direct_unknown","internal_unknown"];
  if (a && channels.includes(a.channel)) {
    Object.assign(draft, { acquisition: {
      landing: path(a.landing), channel: a.channel, submitted_on: path(a.submitted_on)
    } });
  }
  const bucket = db.storage.from("inbox-attachments");
  const files:{path:string,name:string,bytes:number}[]=[];
  const cleanup = async()=>{ if (files.length) await bucket.remove(files.map(f=>f.path)); };
  let committing = false;
  try {
    const {data:existing,error:lookup} = await db.from("inbox_messages").select("id").eq("tenant_id",tenant).eq("id",id).maybeSingle();
    if (lookup) throw lookup;
    if (existing) return reply(200,"duplicate");
    if(b.batch){
      if(b.photos.length)return reply(400,"mixed");
      const checked=await verify(db,b.batch,b.service==="Drip-Free House Call");
      const {data,error}=await db.rpc("enqueue_bts_visit",{request_id:id,draft,files:checked});
      if(error)throw error;
      return reply(200,data?"queued":"duplicate");
    }
    if(b.action==="submit"&&b.service==="Drip-Free House Call")return reply(400,"photo");
    for (const p of b.photos) {
      const bytes = Uint8Array.from(atob(p), c=>c.charCodeAt(0));
      if (bytes[0]!==255 || bytes[1]!==216 || bytes[2]!==255 || bytes.at(-2)!==255 || bytes.at(-1)!==217) throw Error("jpeg");
      const name = "visit-"+(files.length+1)+".jpg";
      const path = tenant+"/"+id+"/"+crypto.randomUUID()+"-"+name;
      const {error} = await bucket.upload(path,bytes,{contentType:"image/jpeg"});
      if (error) throw error;
      files.push({path,name,bytes:bytes.length});
    }
    committing = true;
    const {data,error} = await db.rpc("enqueue_bts_visit",{request_id:id,draft,files});
    if (error) {
      if (error.code) await cleanup();
      throw error;
    }
    if (data===false) await cleanup();
    return reply(200,data ? "queued" : "duplicate");
  } catch {
    if (!committing) await cleanup();
    return reply(503,"queue_failed");
  }
});

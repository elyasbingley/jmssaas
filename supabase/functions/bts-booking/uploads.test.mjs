// Run with node --test on Node 22.18+.
import test from "node:test";
import assert from "node:assert/strict";
import { verify } from "./uploads.ts";

test("private attachment verification uses response headers and checks actual bytes",async t=>{
 const file={path:"fixture",name:"attachment-1.pdf",mime:"application/pdf"};
 const db={from(){return this},select(){return this},eq(){return this},is(){return this},gt(){return this},single(){return {data:{files:[file]}}},storage:{from(){return this},createSignedUrl(){return {data:{signedUrl:"https://example.invalid"}}}}};
 const response=(status=206,mime=file.mime,size=1640,body="%PDF-1.4")=>t.mock.method(globalThis,"fetch",async()=>new Response(body,{status,headers:{"content-type":mime,"content-range":"bytes 0-15/"+size,"content-length":String(status===206?16:size)}}));
 for(const status of [200,206]){response(status);assert.equal((await verify(db,"fixture",false))[0].bytes,1640)}
 await assert.rejects(verify(db,"fixture",true));
 for(const opts of [[206,"text/html"],[206,file.mime,15000001],[206,file.mime,123,"invalid!"],[206,file.mime,123,"tiny"],[404]]){
   response(...opts);await assert.rejects(verify(db,"fixture",false));
 }
 file.mime="image/jpeg";response(206,file.mime,500,new Uint8Array([255,216,255,0,0,0,0,0]));assert.equal((await verify(db,"fixture",true))[0].bytes,500);
 file.mime="video/mp4";response(206,file.mime,50000000,"0000ftyp");assert.equal((await verify(db,"fixture",false))[0].bytes,50000000);
});
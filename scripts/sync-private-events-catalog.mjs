/**
 * Publish approved public copy and images, never customer/payment data.
 */
import fs from "node:fs";
const SOURCE="https://kweider-private-events-staging.abdokweider1.workers.dev/api/public-catalog";
const ids=new Set(["venue-only","breakfast","lunch","dinner","sweets-coffee","wedding","special-events","corporate-cultural"]);
const response=await fetch(SOURCE,{headers:{"Accept":"application/json","Cache-Control":"no-cache"},signal:AbortSignal.timeout(20000)});
if(!response.ok)throw Error("Public catalogue unavailable: "+response.status);
const data=await response.json();
if(!/^[a-f0-9]{64}$/i.test(data?.version||"")||data.menuVerified!==true||data.reviewCount!==0)throw Error("Public catalogue not approved");
const content=data?.catalog?.content,categories=data?.catalog?.categories;
if(!content||typeof content!=="object"||!Array.isArray(categories)||categories.length!==8)throw Error("Unexpected catalogue schema");
const txt=(v,max=15000)=>{if(typeof v!=="string"||v.length>max)throw Error("Invalid public content");return v;};
const editorial={};
for(const key of ["title","titleAr","intro","introAr","heroImage","video","tableUrl","terms","termsAr","contactUrl"])editorial[key]=txt(content[key]??"");
const cats=categories.map(c=>{
 if(!c||!ids.has(c.id)||typeof c.active!=="boolean")throw Error("Invalid category");
 return {id:c.id,name:txt(c.name,200),ar:txt(c.ar,200),description:txt(c.description??""),active:c.active,image:txt(c.image??"",2000)};
});
if(new Set(cats.map(c=>c.id)).size!==8||!cats.some(c=>c.active))throw Error("Categories missing or duplicated");
const output=JSON.stringify({version:data.version,menuVerified:true,reviewCount:0,catalog:{content:editorial,categories:cats}},null,2)+"\n";
if(output.length>20000)throw Error("Unexpected snapshot size");
const file="published-catalog.json",previous=fs.existsSync(file)?fs.readFileSync(file,"utf8"):"";
if(output!==previous){fs.writeFileSync(file,output,"utf8");console.log("Updated approved content",data.version);}
else console.log("Content unchanged",data.version);

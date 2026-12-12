/**
 * Publish ONLY customer-visible approved menu content and prices from KWEIDER D1.
 * Never copy bookings, personal information, staff details or secrets.
 */
import fs from "node:fs";
const SOURCE="https://kweider-private-events-staging.abdokweider1.workers.dev/api/public-catalog";
const ids=new Set(["venue-only","breakfast","lunch","dinner","sweets-coffee","wedding","special-events","corporate-cultural"]);
const response=await fetch(SOURCE,{headers:{Accept:"application/json","Cache-Control":"no-cache"},signal:AbortSignal.timeout(25000)});
if(!response.ok)throw Error("Catalogue fetch HTTP "+response.status);
const d=await response.json();
if(!/^[a-f0-9]{64}$/.test(d?.version||"")||d.menuVerified!==true||d.reviewCount!==0)
 throw Error("Catalogue is not approved or is under review");
const raw=d.catalog,cc=raw?.content,categories=raw?.categories;
if(!cc||typeof cc!=="object"||!Array.isArray(categories)||categories.length!==8)throw Error("Invalid catalogue");
const str=(v,n=15000)=>{if(typeof v!=="string"||v.length>n)throw Error("Invalid text");return v;};
const price=(v)=>{if(typeof v!=="number"||!Number.isFinite(v)||v<0||v>100000||Math.abs(v*100-Math.round(v*100))>1e-6)throw Error("Invalid price");return v;};
const content={};
for(const k of ["title","titleAr","intro","introAr","heroImage","video","tableUrl","terms","termsAr","contactUrl"])content[k]=str(cc[k]??"");
const publicCategories=categories.map(c=>{
 if(!c||!ids.has(c.id)||typeof c.active!=="boolean"||!["fixed","per-guest","quote"].includes(c.kind))throw Error("Invalid category");
 return {
  id:c.id,name:str(c.name,200),ar:str(c.ar,200),description:str(c.description??""),
  active:c.active,image:str(c.image??"",2000),kind:c.kind,min:c.min,max:c.max,
  durations:(c.durations||[]).map(x=>({hours:x.hours,price:price(x.price)})),
  coffeeChoices:(c.coffeeChoices||[]).map(x=>str(x,200)),
  tiers:(c.tiers||[]).map(t=>({
   id:str(t.id,60),name:str(t.name,200),ar:str(t.ar??"",200),
   price:price(t.price),active:t.active===true,coverage:t.coverage===true,
   included:str(t.included??""),includedAr:str(t.includedAr??""),
   description:str(t.description??""),descriptionAr:str(t.descriptionAr??""),
   image:str(t.image??"",2000),
   choices:(t.choices||[]).map(i=>({
    id:str(i.id,60),name:str(i.name,300),ar:str(i.ar??"",300),
    price:price(i.price),active:i.active===true,
    image:str(i.image??"",2000),unit:str(i.unit??"",100),
    coveragePerUnit:Number.isInteger(i.coveragePerUnit)?i.coveragePerUnit:1,
    hasMenuRef:!!i.menuRef,menuLinked:i.menuLinked===true,menuUnavailable:i.menuUnavailable===true,
    menuOffer:i.menuOffer===true,allowMenuOffer:i.allowMenuOffer===true
   }))
  }))
 };
});
if(new Set(publicCategories.map(x=>x.id)).size!==8||!publicCategories.some(x=>x.active))throw Error("Unapproved categories");
const payload={version:d.version,menuVerified:true,reviewCount:0,catalog:{content,categories:publicCategories}};
const output=JSON.stringify(payload,null,2)+"\n";
if(output.length>250000)throw Error("Public catalogue is unexpectedly large");
const file="published-catalog.json";
if(!fs.existsSync(file)||fs.readFileSync(file,"utf8")!==output){
 fs.writeFileSync(file,output,"utf8");
 console.log("Published verified event options",d.version);
}else console.log("Event options already up to date",d.version);

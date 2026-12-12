/* KWEIDER Private Events - management UI and decision route.
 * Compiled into the existing authenticated staging Worker; no secrets here.
 */

// Confirmation is intentionally separate from the deposit invoice.
// It requires a verified paid Shopify order, a current booking version,
// and an available time slot. It sends no payment request or customer email.
async function managerConfirmPaidBooking(env,body) {
 const ref=body?.reference,version=body?.version;
 if(typeof ref!=="string"||!/^PE-[0-9]{8}-[A-Z0-9]{8}$/.test(ref)||
   !/^[a-f0-9]{64}$/.test(version||""))return json({error:"INVALID_CONFIRM_REQUEST"},400);
 const lock=crypto.randomUUID();
 const held=await env.EVENT_CATALOG.prepare("INSERT OR IGNORE INTO event_booking_write_lock(id,token) VALUES(1,?)").bind(lock).run();
 if(!held.success||held.meta?.changes!==1)return json({error:"BOOKING_WRITE_BUSY"},409);
 try{
  const conn=await bookingConnection(env);
  if(!conn.canWrite)return json({error:"BOOKING_WRITE_SCOPE_REQUIRED"},403);
  const nodes=await readBookingNodes(conn),node=nodes.find(n=>mapBooking(n).id===ref);
  if(!node)return json({error:"BOOKING_NOT_FOUND"},404);
  if(await bookingVersion(node)!==version)return json({error:"BOOKING_CHANGED_REFRESH"},409);
  const booking=mapBooking(node);
  if(String(booking.status).toLowerCase()!=="quoted"||
     !booking.draftOrderId||!booking.paymentLink||
     !Number.isFinite(booking.depositRequested)||booking.depositRequested<=0)
   return json({error:"BOOKING_NOT_READY_FOR_CONFIRMATION"},409);
  const payment=await linkedPayment(env,ref);
  if(payment.state!=="LINKED_ORDER_VERIFIED"||payment.financialStatus!=="PAID"||
     !Number.isFinite(payment.net)||payment.net+0.001<booking.depositRequested)
   return json({error:"DEPOSIT_NOT_VERIFIED",paymentStatus:payment.state},409);
  const available=await availabilityCheck(env,{
   id:ref,date:booking.date,time:booking.time,duration:booking.duration,guests:booking.guests
  });
  if(!available.available||booking.date<new Date().toISOString().slice(0,10))
   return json({error:"BOOKING_TIME_UNAVAILABLE"},409);
  const date=new Date().toISOString();
  const original=String(node.fields.find(f=>f.key==="internal_notes")?.value||"");
  const entry="[Manager "+date+"] Booking confirmed after Shopify verified paid order. Net received: £"+
   payment.net.toFixed(2)+". Check outstanding balance separately.";
  if(original.length+entry.length>14000)return json({error:"NOTES_FULL"},409);
  const mutation="mutation ConfirmPaidBooking($id:ID!,$input:MetaobjectUpdateInput!){metaobjectUpdate(id:$id,metaobject:$input){metaobject{id} userErrors{field message code}}}";
  const result=await conn.gql(mutation,{id:node.id,input:{fields:[
   {key:"status",value:"Confirmed"},
   {key:"confirmed_at",value:date},
   {key:"internal_notes",value:original?original+"\n\n"+entry:entry}
  ]}},"WRITE");
  if(result.errors?.length||result.data?.metaobjectUpdate?.userErrors?.length||
     result.data?.metaobjectUpdate?.metaobject?.id!==node.id)
   return json({error:"CONFIRMATION_WRITE_UNCERTAIN"},503);
  return json({ok:true,confirmed:true,reference:ref,verifiedNet:payment.net});
 }catch(e){
  console.error("Paid booking confirmation failed",e?.name||"Error");
  return json({error:"CONFIRMATION_FAILED_CHECK_SHOPIFY"},503);
 }finally{
  await env.EVENT_CATALOG.prepare("DELETE FROM event_booking_write_lock WHERE id=1 AND token=?").bind(lock).run();
 }
}

async function managerReview(req,env,url){
 const path=url.pathname;
 if(path==="/review"||path==="/review/app.js"){
  if(!["GET","HEAD"].includes(req.method))return json({error:"METHOD_NOT_ALLOWED"},405);
  const target="https://raw.githubusercontent.com/kweider-sweets/KWEIDER-LUXURY-EVENT/afdff50a96439d6a61c68727c0f3f1dee4911927/"+(path==="/review"?"manager-review.html":"manager-review.js");
  let r;try{r=await fetch(target,{method:req.method,redirect:"manual",signal:AbortSignal.timeout(12000)});}
  catch{return json({error:"MANAGER_UI_UNAVAILABLE"},503);}
  if(!r.ok||new URL(r.url).hostname!=="raw.githubusercontent.com")return json({error:"MANAGER_UI_UNAVAILABLE"},503);
  const headers=new Headers({"Content-Type":path==="/review"?"text/html; charset=utf-8":"application/javascript; charset=utf-8",
    "Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex,nofollow",
    "Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"});
  return new Response(r.body,{status:r.status,headers});
 }
 if(!["/api/manager/booking","/api/manager/decision","/api/manager/payment-check","/api/manager/confirm"].includes(path))return json({error:"NOT_FOUND"},404);
 if((["/api/manager/booking","/api/manager/payment-check"].includes(path)&&req.method!=="GET")||(["/api/manager/decision","/api/manager/confirm"].includes(path)&&req.method!=="POST"))return json({error:"METHOD_NOT_ALLOWED"},405);
 if(req.method==="POST"&&req.headers.get("Origin")!==url.origin)return json({error:"INVALID_ORIGIN"},403);
 const auth=await adminAPI(new Request(new URL("/api/admin/me",url.origin),{method:"GET",headers:{"Cookie":req.headers.get("Cookie")||""}}),env,
    {loadSeed:()=>loadSeed(env,url),loadMenu});
 if(!auth.ok)return json({error:"SIGN_IN_REQUIRED"},401);
 if(path==="/api/manager/payment-check"){
   const ref=url.searchParams.get("ref")||"";
   if(!/^PE-[0-9]{8}-[A-Z0-9]{8}$/.test(ref))return json({error:"INVALID_REFERENCE"},400);
   try{return json({payment:await linkedPayment(env,ref)});}
   catch{return json({error:"PAYMENT_CHECK_FAILED"},503);}
 }
 if(path==="/api/manager/confirm"){
   if(!(req.headers.get("Content-Type")||"").includes("application/json"))
     return json({error:"INVALID_CONTENT_TYPE"},415);
   try{const raw=await req.text();if(raw.length>600)return json({error:"REQUEST_TOO_LARGE"},413);
     return managerConfirmPaidBooking(env,JSON.parse(raw));}
   catch{return json({error:"INVALID_CONFIRM_REQUEST"},400);}
 }
 if(path.endsWith("/booking")){
   const ref=url.searchParams.get("ref")||"";
   if(!/^PE-[0-9]{8}-[A-Z0-9]{8}$/.test(ref))return json({error:"INVALID_REFERENCE"},400);
   try{
     const rows=await readBookings(env),booking=rows.find(r=>r.id===ref);
     return booking?json({booking}):json({error:"NOT_FOUND"},404);
   }catch{return json({error:"BOOKING_READ_FAILED"},503);}
 }
 if(!(req.headers.get("Content-Type")||"").includes("application/json"))return json({error:"INVALID_CONTENT_TYPE"},415);
 let b;try{const raw=await req.text();if(raw.length>6000)return json({error:"TOO_LARGE"},413);b=JSON.parse(raw);}
 catch{return json({error:"INVALID_JSON"},400);}
 if(!/^PE-[0-9]{8}-[A-Z0-9]{8}$/.test(b.reference||"")||
    !/^[a-f0-9]{64}$/.test(b.version||"")||!["approve","reject"].includes(b.decision))
    return json({error:"INVALID_REQUEST"},400);
 const staff=typeof b.staffNote==="string"?b.staffNote.trim():"";
 const client=typeof b.customerMessage==="string"?b.customerMessage.trim():"";
 if(staff.length>1000||client.length<10||client.length>1200)return json({error:"INVALID_NOTES"},400);
 const token=crypto.randomUUID();
 const held=await env.EVENT_CATALOG.prepare("INSERT OR IGNORE INTO event_booking_write_lock(id,token) VALUES(1,?)").bind(token).run();
 if(!held.success||held.meta?.changes!==1)return json({error:"BOOKING_WRITE_BUSY"},409);
 try{
  const conn=await bookingConnection(env);
  if(!conn.canWrite)return json({error:"BOOKING_WRITE_SCOPE_REQUIRED"},403);
  const nodes=await readBookingNodes(conn),node=nodes.find(n=>mapBooking(n).id===b.reference);
  if(!node)return json({error:"BOOKING_NOT_FOUND"},404);
  if(await bookingVersion(node)!==b.version)return json({error:"BOOKING_CHANGED_REFRESH"},409);
  const values=Object.fromEntries(node.fields.map(f=>[f.key,f.value]));
  if(!["new","pending","quoted"].includes(String(values.status||"").toLowerCase())||
     String(values.draft_order_id||"").trim()||String(values.payment_link||"").trim()||
     String(values.payment_action||"").trim())return json({error:"BOOKING_ALREADY_HANDLED"},409);
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email||""))return json({error:"INVALID_CUSTOMER_EMAIL"},400);
  const previous=String(values.internal_notes||"");
  const addition="[Manager "+new Date().toISOString()+"] "+(b.decision==="approve"?"Approved quotation":"Rejected")+
    (staff?"\nStaff: "+staff:"")+"\nCustomer reply "+(b.decision==="approve"?"(for invoice)":"(PENDING SEND)")+": "+client;
  if(previous.length+addition.length>14000)return json({error:"NOTES_FULL"},409);
  const fields=[{key:"status",value:b.decision==="approve"?"Quoted":"Rejected"},
    {key:"internal_notes",value:previous?previous+"\n\n"+addition:addition}];
  let deposit=0;
  if(b.decision==="approve"){
    const cents=x=>typeof x==="number"&&Number.isFinite(x)&&x>0&&x<=100000&&
      Math.abs(x*100-Math.round(x*100))<1e-6?Math.round(x*100):null;
    const total=cents(b.total),charge=cents(b.deposit);
    if(total===null||charge===null||charge<Math.ceil(total/2)||charge>total)
      return json({error:"DEPOSIT_MUST_BE_50_PERCENT_OR_MORE"},400);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(values.preferred_date||"")||
       !/^([01]\d|2[0-3]):[0-5]\d$/.test(values.preferred_time||""))
      return json({error:"EVENT_DATE_TIME_REQUIRED"},400);
    // Recheck confirmed-booking clashes and management closures before requesting money.
    const available=await availabilityCheck(env,{
      id:b.reference,date:values.preferred_date,time:values.preferred_time,
      duration:Number(values.duration_hours),guests:Number(values.guest_count)
    });
    if(!available.available)return json({error:"BOOKING_TIME_UNAVAILABLE"},409);
    deposit=charge/100;
    fields.push({key:"final_agreed_total",value:JSON.stringify({amount:(total/100).toFixed(2),currency_code:"GBP"})},
      {key:"deposit_amount",value:JSON.stringify({amount:deposit.toFixed(2),currency_code:"GBP"})},
      {key:"payment_type",value:charge===total?"Full Payment":"Deposit"},
      {key:"payment_action",value:"Send Invoice"});
  }
  const mutation="mutation ManagerReview($id:ID!,$input:MetaobjectUpdateInput!){metaobjectUpdate(id:$id,metaobject:$input){metaobject{id} userErrors{field message code}}}";
  const result=await conn.gql(mutation,{id:node.id,input:{fields}},"WRITE");
  if(result.errors?.length||result.data?.metaobjectUpdate?.userErrors?.length||
    result.data?.metaobjectUpdate?.metaobject?.id!==node.id)return json({error:"BOOKING_UPDATE_FAILED"},503);
  return json({ok:true,decision:b.decision,invoiceSent:false,invoicePending:b.decision==="approve",
    paymentAmount:deposit,reference:b.reference,
    shopifyAdminUrl:"https://admin.shopify.com/store/b5mva3-20/content/entries/private_event_request/"+node.id.split("/").pop()});
 }catch(e){
  console.error("manager decision failed",e?.name||"Error");
  return json({error:"MANAGER_DECISION_UNCERTAIN",message:"Check Shopify before attempting again."},503);
 }finally{
  await env.EVENT_CATALOG.prepare("DELETE FROM event_booking_write_lock WHERE id=1 AND token=?").bind(token).run();
 }
}

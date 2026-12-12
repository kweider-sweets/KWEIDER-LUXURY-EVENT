"use strict";
(function(){
const $=id=>document.getElementById(id), q=new URLSearchParams(location.search);
const ref=(q.get("ref")||"").toUpperCase(), money=x=>"£"+Number(x||0).toFixed(2);
let booking=null, sending=false;
const note=(message,type)=>{ $("notice").textContent=message;$("notice").className="notice"+(type?" "+type:""); };
const show=(id,yes)=>{$(id).hidden=!yes;};
if(ref&&!/^PE-[0-9]{8}-[A-Z0-9]{8}$/.test(ref)){note("رقم الحجز غير صحيح.","error");return;}
function currentDecision(){return document.querySelector("input[name=decision]:checked").value;}
function calculate(){
 const total=Number($("total").value),mode=$("depositType").value;
 const deposit=mode==="custom"?Number($("customDeposit").value):Math.round(total*Number(mode))/100;
 $("charge").textContent=money(deposit);
 return {total,deposit};
}
function toggle(){
 const approve=currentDecision()==="approve";
 show("moneyFields",approve);show("rejectHelp",!approve);
 $("total").required=approve;$("customDeposit").required=approve&&$("depositType").value==="custom";
 show("customDepositWrap",approve&&$("depositType").value==="custom");
 $("submit").textContent=approve?"موافقة وإرسال فاتورة Shopify":"رفض وحفظ القرار وفتح رسالة للزبون";
 $("promise").textContent=approve?"ستُرسل فاتورة دفع حقيقية إلى بريد العميل بعد التأكيد. الدفع يتم فقط بواسطة العميل.":"لن تُنشأ فاتورة عند الرفض، وسيُفتح بريد جاهز للرد اليدوي.";
 const current=$("customerMessage").dataset.kind;
 if(current!==String(approve)){
   $("customerMessage").value=approve?
     "Thank you for choosing KWEIDER for your private event. Please use the secure Shopify payment link to pay your deposit. Your booking is subject to final confirmation.":
     "Thank you for your interest in KWEIDER Private Events. We regret that we are unable to accommodate this booking request. Please contact us if you would like to discuss an alternative date.";
   $("customerMessage").dataset.kind=String(approve);
 }
 calculate();
}
async function request(path,options){const r=await fetch(path,{credentials:"same-origin",cache:"no-store",...options});let x={};try{x=await r.json();}catch{};if(!r.ok){const e=new Error(x.message||x.error||("HTTP_"+r.status));e.status=r.status;throw e;}return x;}
let allRequests=[];
async function loadInbox(){
 try{
  const data=await request("/api/admin/bookings");
  if(!Array.isArray(data.bookings))throw Error("بيانات الطلبات غير متاحة");
  allRequests=data.bookings.slice().sort((a,b)=>String(b.submitted||"").localeCompare(String(a.submitted||"")));
  show("login",false);show("requests",true);show("booking",false);
  drawInbox();
  note("تم تحميل طلبات الحجوزات من Shopify.","success");
 }catch(e){
  if(e.status===401){show("login",true);show("requests",false);note("سجّل الدخول إلى لوحة المدير لعرض طلبات الحجوزات.");}
  else{show("requests",false);note("تعذر قراءة الحجوزات: "+(e.message||"يرجى تحديث الصفحة"),"error");}
 }
}
function drawInbox(){
 const el=$("requestRows");el.textContent="";
 const onlyOpen=$("requestFilter").value==="open";
 const visible=allRequests.filter(x=>!onlyOpen||["new","pending","quoted"].includes(String(x.status||"").toLowerCase()));
 if(!visible.length){const msg=document.createElement("p");msg.className="muted";msg.textContent="لا توجد طلبات ضمن هذا التصنيف.";el.append(msg);return;}
 for(const b of visible.slice(0,100)){
   if(!/^PE-[0-9]{8}-[A-Z0-9]{8}$/.test(b.id||""))continue;
   const item=document.createElement("div");item.className="card";item.style.margin="9px 0";item.style.padding="12px";
   const row=document.createElement("div");row.className="row";
   const details=document.createElement("div");
   const title=document.createElement("strong");title.textContent=b.id+" — "+(b.status||"");
   const desc=document.createElement("div");desc.className="muted";
   desc.textContent=[b.experience,b.package,b.date,b.time,((b.guests||"—")+" ضيف")].filter(Boolean).join(" · ");
   details.append(title,desc);
   const link=document.createElement("a");link.href="/review?ref="+encodeURIComponent(b.id);
   link.className="button";link.textContent="مراجعة الحجز";
   row.append(details,link);item.append(row);el.append(item);
 }
}
$("requestFilter").onchange=drawInbox;
$("refreshRequests").onclick=loadInbox;
async function load(){
 if(!ref)return loadInbox();

  try{
    const data=await request("/api/manager/booking?ref="+encodeURIComponent(ref));
    booking=data.booking;
    if(!booking||booking.id!==ref)throw Error("BOOKING_MISMATCH");
    show("login",false);show("booking",true);
    $("ref").textContent=booking.id;$("status").textContent=booking.status;
    $("name").textContent=booking.name||"—";$("email").textContent=booking.email||"—";$("phone").textContent=booking.phone||"—";
    $("event").textContent=[booking.experience,booking.package].filter(Boolean).join(" — ");
    $("date").textContent=[booking.date,booking.time].filter(Boolean).join(" · ")+" · "+(booking.duration||"—")+" h";
    $("guests").textContent="Guests: "+(booking.guests||"—");
    $("estimate").textContent=money(booking.estimated);
    $("selected").textContent=booking.selected||"—";$("special").textContent=booking.notes||"";
    $("total").value=(booking.final??booking.estimated??0).toFixed(2);
    note("تم تحميل طلب الحجز. راجع التفاصيل وحدد قرار الإدارة.","success");
    const status=String(booking.status).toLowerCase();
    const hasInvoice=!!booking.draftOrderId||!!booking.paymentLink;
    const locked=!["new","pending","quoted"].includes(status)||hasInvoice;
    show("decisionForm",!locked);
    show("paymentBox",status==="quoted"&&hasInvoice);
    if(locked){
      note(hasInvoice&&status==="quoted"?
        "هناك فاتورة عربون مرتبطة بالحجز. تحقق من وصول الدفع ثم أكد المناسبة إذا كان الموعد متاحاً.":
        "هذا الحجز مغلق أو مُعالج سابقاً، ولا يمكن تكرار إرسال الفاتورة.","success");
    }
    toggle();
  }catch(e){
    if(e.status===401){show("login",true);show("booking",false);note("سجّل الدخول بصلاحية المدير للمتابعة.");}
    else{show("login",false);show("booking",false);note("تعذّر جلب الطلب: "+(e.message||"error"),"error");}
  }
}
$("loginForm").onsubmit=async e=>{e.preventDefault();const password=$("password").value;if(!password)return;
  try{await request("/api/admin/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:"owner",password,remember:false})});$("password").value="";await load();}
  catch(err){note("تعذر الدخول: "+(err.message||"تحقق من كلمة المرور"),"error");}
};
document.querySelectorAll("input[name=decision]").forEach(x=>x.onchange=toggle);
$("depositType").onchange=toggle;
$("total").oninput=calculate;$("customDeposit").oninput=calculate;
$("checkPayment").onclick=async ()=>{
 if(!booking)return;
 $("checkPayment").disabled=true;$("confirmBooking").disabled=true;
 $("paymentInfo").textContent="جارٍ التحقق من Shopify...";
 $("paymentInfo").className="notice";
 try{
  const x=await request("/api/manager/payment-check?ref="+encodeURIComponent(booking.id));
  const p=x.payment||{};
  const required=Number(booking.depositRequested);
  const paid=p.state==="LINKED_ORDER_VERIFIED"&&p.financialStatus==="PAID"&&
    Number.isFinite(Number(p.net))&&Number(p.net)+0.001>=required&&required>0;
  if(paid){
   $("paymentInfo").textContent="تم التحقق من استلام "+money(p.net)+" في Shopify. يمكن تأكيد المناسبة بعد مراجعة الموعد.";
   $("paymentInfo").className="notice success";
   $("confirmBooking").disabled=false;
  }else{
   $("paymentInfo").textContent="لم يتم إثبات دفع العربون بعد. الحالة: "+
     (p.state==="NO_COMPLETED_ORDER"?"الفاتورة غير مدفوعة":(p.state||"غير مؤكد"))+
     ". لن يُسمح بتأكيد الحجز.";
   $("paymentInfo").className="notice";
  }
 }catch(e){
  $("paymentInfo").textContent="فشل التحقق من الدفع: "+(e.message||"أعد المحاولة لاحقاً.");
  $("paymentInfo").className="notice error";
 }finally{$("checkPayment").disabled=false;}
};
$("confirmBooking").onclick=async ()=>{
 if(!booking||sending||$("confirmBooking").disabled)return;
 if(!confirm("هل تؤكد المناسبة بعد التحقق من استلام العربون وتوفر الموعد؟"))return;
 sending=true;$("confirmBooking").disabled=true;
 $("paymentInfo").textContent="جارٍ تأكيد الحجز في Shopify...";
 try{
  const outcome=await request("/api/manager/confirm",{
   method:"POST",headers:{"Content-Type":"application/json"},
   body:JSON.stringify({reference:booking.id,version:booking.version})
  });
  if(!outcome.confirmed)throw new Error("لم يتم تأكيد حالة الطلب.");
  show("paymentBox",false);show("booking",false);show("result",true);
  $("resultTitle").textContent="تم تأكيد المناسبة بعد التحقق من العربون";
  $("resultText").textContent="تم تغيير حالة الحجز إلى Confirmed في Shopify. دفع العربون "+
    money(outcome.verifiedNet)+" مؤكد. لم تُنشأ فاتورة إضافية.";
  const subject="KWEIDER Private Events — Booking Confirmed "+booking.id;
  const body="Dear "+(booking.name||"Customer")+",\n\nWe are pleased to confirm your private event booking at KWEIDER.\n\n"+
    "Booking reference: "+booking.id+"\nEvent: "+booking.experience+" — "+booking.package+
    "\nDate: "+booking.date+"\nTime: "+booking.time+
    "\nGuests: "+booking.guests+"\n\nThank you,\nKWEIDER Private Events";
  $("replyLink").href="https://mail.google.com/mail/?view=cm&fs=1&to="+encodeURIComponent(booking.email)+
    "&su="+encodeURIComponent(subject)+"&body="+encodeURIComponent(body);
  $("replyLink").target="_blank";$("replyLink").rel="noopener noreferrer";
  $("replyLink").textContent="فتح رسالة تأكيد جاهزة في Gmail";
  show("replyLink",true);
  note("تم حفظ تأكيد الحجز. أرسل رسالة التأكيد من Gmail إذا أردت إشعاراً إضافياً.","success");
 }catch(e){
  $("paymentInfo").textContent="لم يكتمل التأكيد: "+(e.message||"تحقق من Shopify قبل تكرار العملية.");
  $("paymentInfo").className="notice error";
  $("checkPayment").disabled=false;
 }finally{sending=false;}
};

$("decisionForm").onsubmit=async e=>{
 e.preventDefault();if(!booking||sending)return;
 const approve=currentDecision()==="approve",v=calculate(),text=$("customerMessage").value.trim(),staff=$("staffNote").value.trim();
 if(!text){note("أضف رسالة للزبون.","error");return;}
 if(approve&&(!Number.isFinite(v.total)||v.total<=0||v.total>100000||!Number.isInteger(Math.round(v.total*100))||!Number.isFinite(v.deposit)||v.deposit+0.001<v.total*.5||v.deposit>v.total)){note("تحقق من المبلغ والعربون. الحد الأدنى للعربون 50%.","error");return;}
 const confirmed=confirm(approve?
  "تأكيد إرسال فاتورة Shopify فعلية إلى "+booking.email+" بقيمة "+money(v.deposit)+"؟":
  "تأكيد تسجيل رفض الطلب؟ سيُفتح بريد جاهز للرد، ويجب الضغط على إرسال من البريد.");
 if(!confirmed)return;
 sending=true;$("submit").disabled=true;note("جارٍ حفظ القرار...");
 try{
  const result=await request("/api/manager/decision",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({reference:booking.id,version:booking.version,decision:approve?"approve":"reject",total:v.total,deposit:v.deposit,staffNote:staff,customerMessage:text})});
  show("booking",false);show("result",true);
  if(staff){
    const staffSubject="KWEIDER Private Events — Staff Instructions "+booking.id;
    const staffBody="Booking: "+booking.id+"\nEvent: "+booking.experience+" — "+booking.package+
      "\nDate: "+booking.date+" "+booking.time+"\nGuests: "+booking.guests+
      "\n\nManager instructions:\n"+staff+"\n\nKWEIDER Private Events";
    $("staffLink").href="https://mail.google.com/mail/?view=cm&fs=1&to="+
      encodeURIComponent("orders@kweidersweets.co.uk")+"&su="+
      encodeURIComponent(staffSubject)+"&body="+encodeURIComponent(staffBody);
    $("staffLink").target="_blank";$("staffLink").rel="noopener noreferrer";
    show("staffLink",true);
  }else{show("staffLink",false);}
  if(typeof result.shopifyAdminUrl==="string"&&result.shopifyAdminUrl.startsWith("https://admin.shopify.com/store/b5mva3-20/content/entries/private_event_request/")){
    $("backToAdmin").href=result.shopifyAdminUrl;
    $("backToAdmin").textContent="فتح سجل الحجز في Shopify";
  }
  if(approve){
    $("resultTitle").textContent="تم حفظ العرض وبدء إجراء الفاتورة";
    $("resultText").textContent="أرسل النظام أمر دفع العربون إلى Shopify بقيمة "+money(v.deposit)+" للعميل "+booking.email+". الإرسال يتم عبر Shopify في الخلفية؛ راجع سجل الحجز للتحقق من إتمامه. لم يُحصّل أي مبلغ تلقائياً.";
    show("replyLink",false);
  }else{
    $("resultTitle").textContent="تم تسجيل رفض الحجز";
    $("resultText").textContent="تم تحديث حالة الحجز في Shopify. افتح الرد الجاهز في Gmail، واختر المرسل orders@kweidersweets.co.uk، ثم اضغط إرسال.";
    const subject="KWEIDER Private Events — Booking "+booking.id;
    const body="Dear "+(booking.name||"Customer")+",\n\n"+text+"\n\nBooking reference: "+booking.id+"\n\nKWEIDER Private Events\norders@kweidersweets.co.uk";
    $("replyLink").href="https://mail.google.com/mail/?view=cm&fs=1&to="+encodeURIComponent(booking.email)+"&su="+encodeURIComponent(subject)+"&body="+encodeURIComponent(body);
    $("replyLink").target="_blank"; $("replyLink").rel="noopener noreferrer";
    $("replyLink").textContent="فتح الرد في Gmail";
    show("replyLink",true);
  }
  note("تم حفظ القرار بنجاح.","success");
 }catch(err){
   note("لم يكتمل الإجراء: "+(err.message||"راجع حالة الحجز في Shopify قبل تكراره."),"error");
   $("submit").disabled=false;
 }finally{sending=false;}
};
load();
})();
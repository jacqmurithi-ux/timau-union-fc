import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-paystack-signature", "Access-Control-Allow-Methods": "POST, OPTIONS", "Content-Type": "application/json" };
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
const hex=(bytes)=>[...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,"0")).join("");
const signature=async(secret,body)=>hex(await crypto.subtle.sign("HMAC",await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-512"},false,["sign"]),body));
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),paystack=Deno.env.get("PAYSTACK_SECRET_KEY");
 if(!url||!anon||!service||!paystack)return json({error:"Shop payment service is not configured"},503);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const raw=new Uint8Array(await req.arrayBuffer());
 const isWebhook=req.headers.has("x-paystack-signature");
 if(isWebhook){
  const supplied=req.headers.get("x-paystack-signature")||"",expected=await signature(paystack,raw);
  if(supplied.length!==expected.length||![...expected].every((c,i)=>c===supplied[i]))return json({error:"Invalid signature"},401);
  let event;try{event=JSON.parse(new TextDecoder().decode(raw));}catch{return json({error:"Invalid event"},400);}
  if(event.event!=="charge.success")return json({received:true});
  const ref=String(event.data?.reference||"");
  const {data:payment}=await admin.from("shop_payments").select("id,order_id,amount_kes,status").eq("reference",ref).maybeSingle();
  if(!payment)return json({received:true});
  const amount=Number(event.data?.amount)/100;
  if(event.data?.currency!=="KES"||amount!==Number(payment.amount_kes))return json({error:"Payment amount or currency mismatch"},400);
  const {data:order}=await admin.from("shop_orders").select("id,status").eq("id",payment.order_id).maybeSingle();
  if(order?.status!=="paid"){
   await admin.from("shop_payments").update({status:"success",provider_payload:event.data,verified_at:new Date().toISOString()}).eq("id",payment.id);
   await admin.from("shop_orders").update({status:"paid",paid_at:new Date().toISOString()}).eq("id",payment.order_id).neq("status","paid");
  }
  return json({received:true});
 }
 let body;try{body=JSON.parse(new TextDecoder().decode(raw));}catch{return json({error:"Invalid request"},400);}
 const auth=req.headers.get("authorization")||"";
 const token=auth.startsWith("Bearer ")?auth.slice(7):"";
 if(body.action==="initialize"){
  const client=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:"Bearer "+token}}});
  const {data:created,error}=await client.rpc("shop_create_order",{_items:body.items,_customer_name:body.customer_name,_customer_email:body.customer_email,_customer_phone:body.customer_phone,_fulfillment:body.fulfillment,_delivery_details:body.delivery_details||""});
  if(error)return json({error:error.message},400);
  const reference="TUF_"+crypto.randomUUID().replaceAll("-","");
  const {data:order}=await admin.from("shop_orders").select("id,order_number,amount_kes,customer_email").eq("id",created.order_id).single();
  const response=await fetch("https://api.paystack.co/transaction/initialize",{method:"POST",headers:{"Authorization":"Bearer "+paystack,"Content-Type":"application/json"},body:JSON.stringify({email:order.customer_email,amount:Math.round(Number(order.amount_kes)*100),currency:"KES",reference,metadata:{order_id:order.id,order_number:order.order_number},callback_url:"https://timauunionfc.co.ke/shop.html"})});
  const result=await response.json();
  if(!response.ok||!result.status){await admin.from("shop_orders").update({status:"payment_failed"}).eq("id",order.id);return json({error:"Could not initialize payment"},502);}
  await admin.from("shop_payments").insert({order_id:order.id,reference,amount_kes:order.amount_kes,provider_payload:{authorization_url:result.data.authorization_url}});
  return json({authorization_url:result.data.authorization_url,reference,order_number:order.order_number});
 }
 if(body.action==="verify"){
  const reference=String(body.reference||"");
  if(!/^[A-Za-z0-9_-]{8,100}$/.test(reference))return json({error:"Invalid payment reference"},400);
  const verify=await fetch("https://api.paystack.co/transaction/verify/"+encodeURIComponent(reference),{headers:{Authorization:"Bearer "+paystack}});
  const result=await verify.json();
  if(!verify.ok||!result.status||result.data?.status!=="success")return json({error:"Payment has not been verified"},402);
  const {data:payment}=await admin.from("shop_payments").select("id,order_id,amount_kes,status").eq("reference",reference).maybeSingle();
  if(!payment)return json({error:"Unknown payment reference"},404);
  if(result.data.currency!=="KES"||Number(result.data.amount)/100!==Number(payment.amount_kes))return json({error:"Payment amount or currency mismatch"},400);
  await admin.from("shop_payments").update({status:"success",provider_payload:result.data,verified_at:new Date().toISOString()}).eq("id",payment.id);
  await admin.from("shop_orders").update({status:"paid",paid_at:new Date().toISOString()}).eq("id",payment.order_id).neq("status","paid");
  return json({verified:true,order_number:result.data.metadata?.order_number||null});
 }
 return json({error:"Unknown action"},400);
});

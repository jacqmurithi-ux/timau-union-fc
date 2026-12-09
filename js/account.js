import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const CONFIG=window.TIMAU_SUPABASE_CONFIG||{};
const URL=CONFIG.url||"https://owvvimydkjsjlrmnzvdi.supabase.co";
const KEY=CONFIG.anonKey||"sb_publishable_fLCaYsS1Pbp1Kd9blLXHSA_s-_9NNtF";
const FUNCTION=(CONFIG.functionsUrl||URL+"/functions/v1")+"/club-shop";
const db=createClient(URL,KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const $=id=>document.getElementById(id);
function message(value,kind="info"){$("account-message").textContent=value;$("account-message").dataset.kind=kind;}
async function invoke(body){const {data:{session}}=await db.auth.getSession();const response=await fetch(FUNCTION,{method:"POST",headers:{"Content-Type":"application/json","apikey":KEY,Authorization:"Bearer "+(session?.access_token||KEY)},body:JSON.stringify(body)});const result=await response.json();if(!response.ok)throw new Error(result.error||"Account service unavailable");return result;}
function money(value){return "KSh "+Number(value||0).toLocaleString("en-KE",{minimumFractionDigits:2,maximumFractionDigits:2});}
function date(value){return value?new Date(value).toLocaleDateString("en-KE",{day:"numeric",month:"short",year:"numeric"}):"—";}
function safe(value){return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function status(value){return String(value||"pending").replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase());}
async function loadOrders(){
 const host=$("orders-list");host.textContent="Loading your orders…";
 try{const {orders=[]}=await invoke({action:"account_orders"});if(!orders.length){host.innerHTML='<p>You do not have any purchases linked to this account yet. Orders made as a guest using this verified email will appear here.</p>';return;}
 host.innerHTML=orders.map(o=>'<article class="account-order"><div class="account-order-head"><strong>'+safe(o.order_number)+'</strong><strong>'+money(o.amount_kes)+'</strong></div><p class="account-small">Placed '+date(o.created_at)+' · Payment: '+safe(status(o.payment_status))+' · Order: '+safe(status(o.status))+' · Fulfilment: '+safe(status(o.fulfillment_status))+'</p><ul>'+o.items.map(i=>'<li>'+safe(i.product_name)+' × '+Number(i.quantity)+' · '+money(i.line_total_kes)+(i.selected_size?' · Size '+safe(i.selected_size):'')+'</li>').join("")+'</ul><p class="account-small">'+(o.estimated_ready_date?'Ready for pickup estimate: '+date(o.estimated_ready_date):'')+(o.estimated_dispatch_date?' · Dispatch estimate: '+date(o.estimated_dispatch_date):'')+(o.estimated_delivery_from?' · Delivery window: '+date(o.estimated_delivery_from)+' – '+date(o.estimated_delivery_to):'')+'</p></article>').join("");
 }catch(e){host.textContent=e.message;}
}
async function refresh(){
 const {data:{session}}=await db.auth.getSession();
 $("auth-panel").classList.toggle("account-hidden",!!session);
 $("member-panel").classList.toggle("account-hidden",!session);
 if(session){$("member-email").textContent=session.user.email||"";await loadOrders();}
}
$("account-form").addEventListener("submit",async e=>{e.preventDefault();const fd=new FormData(e.currentTarget);try{const {error}=await db.auth.signInWithPassword({email:String(fd.get("email")).trim(),password:String(fd.get("password"))});if(error)throw error;message("Signed in successfully.","success");await refresh();}catch(err){message(err.message,"error");}});
let signupMode=false;
$("signup").addEventListener("click",async()=>{const wrap=$("confirm-wrap");if(!signupMode){signupMode=true;wrap.classList.remove("account-hidden");$("confirm").required=true;$("signin").classList.add("account-hidden");$("signup").textContent="Create account";message("Choose a password and confirm it to register.");return;}const fd=new FormData($("account-form")),email=String(fd.get("email")||"").trim(),password=String(fd.get("password")||""),confirm=String(fd.get("confirm")||"");if(!email||password.length<8||password!==confirm){message("Enter a valid email, password of at least 8 characters, and matching confirmation.","error");return;}try{const {data,error}=await db.auth.signUp({email,password,options:{emailRedirectTo:location.origin+"/account.html"}});if(error)throw error;if(data.session){message("Account created and signed in.","success");await refresh();}else message("Account created. Check your email and confirm your address before signing in.","success");}catch(err){message(err.message,"error");}});
$("signin").addEventListener("click",()=>{signupMode=false;$("confirm-wrap").classList.add("account-hidden");$("confirm").required=false;$("signin").classList.remove("account-hidden");$("signup").textContent="Create account";});
$("reset").addEventListener("click",async()=>{const email=String(new FormData($("account-form")).get("email")||"").trim();if(!email){message("Enter your email address first.","error");return;}try{const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:location.origin+"/account.html"});if(error)throw error;message("If an account exists for that email, a password reset link has been sent.","success");}catch(err){message(err.message,"error");}});
$("signout").addEventListener("click",async()=>{const {error}=await db.auth.signOut();if(error)message(error.message,"error");await refresh();});
db.auth.onAuthStateChange(()=>{setTimeout(()=>refresh(),0);});
refresh();

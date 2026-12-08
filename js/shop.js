import {createClient} from "https://esm.sh/@supabase/supabase-js@2";
const CONFIG=window.TIMAU_SUPABASE_CONFIG||{};
const URL=CONFIG.url||"https://owvvimydkjsjlrmnzvdi.supabase.co";
const KEY=CONFIG.anonKey||"sb_publishable_fLCaYsS1Pbp1Kd9blLXHSA_s-_9NNtF";
const FUNCTION=(CONFIG.functionsUrl||URL+"/functions/v1")+"/club-shop";
const db=createClient(URL,KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const $=id=>document.getElementById(id);let products=[],basket=new Map(),captchaToken="",donationCaptchaToken="",activeCategory="All",bestsellerIds=[];
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=n=>"KSh "+Number(n).toLocaleString("en-KE",{minimumFractionDigits:2,maximumFractionDigits:2});
function note(s,kind="info"){$("shop-notice").textContent=s;$("shop-notice").dataset.kind=kind;}
function paymentReturnNotice(message,kind="info"){
 const host=$("shop-notice");
 host.textContent=message+" ";
 host.dataset.kind=kind;
 const link=document.createElement("a");
 link.href="/shop.html";
 link.textContent="Return to the club shop";
 link.className="button button-dark";
 link.style.marginLeft=".5rem";
 host.appendChild(link);
}
function clearPaymentReturnUrl(){
 const cleanUrl=location.pathname+location.hash;
 history.replaceState(null,"",cleanUrl);
}
const galleryIndex=new Map();
function productCard(p){
 const available=Number(p.stock_quantity)||0,images=Array.isArray(p.product_images)&&p.product_images.length?p.product_images:(p.image_url?[p.image_url]:[]);
 const active=Math.min(galleryIndex.get(p.id)||0,Math.max(0,images.length-1)),image=images[active];
 const media=image?'<button type="button" class="shop-image-open" data-view-photo="'+p.id+'" data-index="'+active+'" aria-label="Open '+esc(p.name)+' photo full screen"><img class="shop-main-image" src="'+esc(image)+'" alt="'+esc(p.name)+'" loading="lazy"></button>':'<div class="shop-image-placeholder" aria-hidden="true">TUFC</div>';
 const controls=images.length>1?'<button type="button" class="shop-gallery-arrow shop-gallery-prev" data-gallery="prev" data-id="'+p.id+'" aria-label="Previous photo">‹</button><button type="button" class="shop-gallery-arrow shop-gallery-next" data-gallery="next" data-id="'+p.id+'" aria-label="Next photo">›</button><span class="shop-gallery-count">'+(active+1)+' / '+images.length+'</span>':'';
 const thumbs=images.length>1?'<div class="shop-thumbnails">'+images.map((url,i)=>'<button type="button" class="shop-thumb '+(i===active?'is-active':'')+'" data-photo="'+p.id+'" data-index="'+i+'" aria-label="View product photo '+(i+1)+'"><img src="'+esc(url)+'" alt=""></button>').join("")+'</div>':'';
 const sizes=Array.isArray(p.size_options)?p.size_options:[];
 const sizeControl=sizes.length?'<label class="shop-small shop-variant">Size <select data-size="'+p.id+'" required><option value="">Choose size</option>'+sizes.map(v=>'<option value="'+esc(v)+'">'+esc(v)+'</option>').join("")+'</select></label>':'';
 const colors=Array.isArray(p.color_options)?p.color_options:[];
 const colorControl=colors.length?'<label class="shop-small shop-variant">Colour <select data-color="'+p.id+'" required><option value="">Choose colour</option>'+colors.map(v=>'<option value="'+esc(v)+'">'+esc(v)+'</option>').join("")+'</select></label>':'';
 const fee=Number(p.customization_fee_kes)||0;
 const customControl=p.customization_enabled?'<fieldset class="shop-personalise"><legend>Personalise Your Kit</legend><label><input type="radio" name="personalise-'+p.id+'" value="none" checked> No Custom</label><label><input type="radio" name="personalise-'+p.id+'" value="custom"> Custom</label><div class="shop-custom-fields" data-custom-fields hidden><strong>Add Name and Number</strong><p class="shop-small">Personalisation charge: '+money(fee)+' per item</p><label>Add Name <input type="text" maxlength="10" autocomplete="off" data-custom-name placeholder="Name (max 10)"></label><label>Add Number <input type="text" inputmode="numeric" pattern="[0-9]{1,2}" maxlength="2" data-custom-number placeholder="Number (max 2 digits)"></label></div></fieldset>':'';
 return '<article class="shop-card"><div class="shop-card-media" data-swipe-gallery="'+p.id+'">'+media+controls+thumbs+'</div><div class="shop-card-body"><p class="eyebrow">'+esc(p.category||"Club merchandise")+'</p><h3><button type="button" class="shop-product-title" data-product="'+p.id+'">'+esc(p.name)+'</button></h3><p class="shop-card-desc">'+(p.description?esc(p.description):'Official Timau Union FC merchandise.')+'</p><div class="shop-price-row"><span class="shop-price">'+money(p.price_kes)+'</span><span class="shop-stock">'+available+' available</span></div>'+sizeControl+colorControl+customControl+'<p class="shop-product-total" data-product-total>Total Price: '+money(p.price_kes)+' per item</p><div class="shop-card-actions"><label class="shop-small">Qty <input aria-label="Quantity for '+esc(p.name)+'" type="number" min="1" max="'+Math.min(50,available)+'" value="1" data-qty="'+p.id+'"></label><button class="button button-dark" type="button" data-add="'+p.id+'" '+(available<1?'disabled':'')+'>Add to basket</button></div></div></article>';
}
function getProductImages(p){return Array.isArray(p.product_images)&&p.product_images.length?p.product_images:(p.image_url?[p.image_url]:[]);}
let viewerProductId=null,viewerIndex=0,viewerMode="image";
function showShopViewer(id,index,mode){
 const p=products.find(x=>x.id===id);if(!p)return;const images=getProductImages(p);if(!images.length)return;
 viewerProductId=id;viewerIndex=Math.max(0,Math.min(Number(index)||0,images.length-1));viewerMode=mode;
 let host=$("shop-product-viewer");
 if(!host){host=document.createElement("div");host.id="shop-product-viewer";host.className="shop-product-viewer";host.hidden=true;document.body.appendChild(host);}
 const detail=mode==="details"?'<div class="shop-viewer-details"><p class="eyebrow">'+esc(p.category||"Club merchandise")+'</p><h2>'+esc(p.name)+'</h2><strong>'+money(p.price_kes)+'</strong><p>'+esc(p.description||"Official Timau Union FC merchandise.")+'</p><p class="shop-small">'+Number(p.stock_quantity||0)+' currently available. Choose size and colour on the product card before adding to basket.</p></div>':'';
 host.innerHTML='<button type="button" class="shop-viewer-close" data-viewer-close aria-label="Close">×</button>'+(images.length>1?'<button type="button" class="shop-viewer-arrow shop-viewer-prev" data-viewer-move="-1" aria-label="Previous photo">‹</button><button type="button" class="shop-viewer-arrow shop-viewer-next" data-viewer-move="1" aria-label="Next photo">›</button>':'')+'<div class="shop-viewer-content"><img id="shop-viewer-image" src="'+esc(images[viewerIndex])+'" alt="'+esc(p.name)+' photo '+(viewerIndex+1)+'"><p class="shop-viewer-caption">'+esc(p.name)+' · '+(viewerIndex+1)+' of '+images.length+'</p>'+detail+'</div>';
 host.hidden=false;document.body.classList.add("shop-modal-open");
}
function moveGallery(id,direction){
 const p=products.find(x=>x.id===id);if(!p)return;const images=getProductImages(p);if(images.length<2)return;
 const next=((galleryIndex.get(id)||0)+direction+images.length)%images.length;galleryIndex.set(id,next);render();
}
function closeShopViewer(){const v=$("shop-product-viewer");if(v)v.hidden=true;document.body.classList.remove("shop-modal-open");}
document.addEventListener("click",e=>{
 const close=e.target.closest("[data-viewer-close]");if(close){closeShopViewer();return;}
 const move=e.target.closest("[data-viewer-move]");if(move&&viewerProductId){const p=products.find(x=>x.id===viewerProductId);if(p)showShopViewer(viewerProductId,(viewerIndex+Number(move.dataset.viewerMove)+getProductImages(p).length)%getProductImages(p).length,viewerMode);}
});
document.addEventListener("keydown",e=>{
 if(e.key==="Escape")closeShopViewer();
 const v=$("shop-product-viewer");if(!v||v.hidden||!viewerProductId)return;
 const p=products.find(x=>x.id===viewerProductId);if(!p)return;
 if(e.key==="ArrowRight")showShopViewer(viewerProductId,(viewerIndex+1)%getProductImages(p).length,viewerMode);
 if(e.key==="ArrowLeft")showShopViewer(viewerProductId,(viewerIndex-1+getProductImages(p).length)%getProductImages(p).length,viewerMode);
});
function render(){
 const host=$("catalogue"),categories=["All",...new Set(products.map(p=>p.category||"Other"))];
 $("category-filters").innerHTML=categories.map(c=>'<button type="button" class="button button-dark" data-category="'+esc(c)+'" aria-pressed="'+(activeCategory===c)+'">'+esc(c)+'</button>').join("");
 if(!products.length){host.innerHTML='<div class="shop-empty"><p class="eyebrow">COMING SOON</p><h2>Catalogue coming soon</h2><p>Our merchandise catalogue is being prepared. Please check back soon.</p></div>';["popular-section","related-section"].forEach(id=>$(id).classList.add("shop-hidden"));return;}
 const visible=activeCategory==="All"?products:products.filter(p=>(p.category||"Other")===activeCategory);
 host.innerHTML=visible.map(productCard).join("");
 const popular=bestsellerIds.map(id=>products.find(p=>p.id===id)).filter(Boolean);
 $("popular-section").classList.toggle("shop-hidden",popular.length===0);
 $("popular-grid").innerHTML=popular.map(productCard).join("");
 const seed=visible[0]||products[0],related=seed?products.filter(p=>p.id!==seed.id&&(p.category||"Other")===(seed.category||"Other")).slice(0,4):[];
 $("related-section").classList.toggle("shop-hidden",related.length===0);
 $("related-grid").innerHTML=related.map(productCard).join("");
}
$("category-filters").addEventListener("click",e=>{const b=e.target.closest("[data-category]");if(!b)return;activeCategory=b.dataset.category;render();});
function renderBasket(){
 const host=$("basket");if(!basket.size){host.textContent="Your basket is empty.";return;}
 let total=0;
 host.innerHTML='<div class="shop-list">'+[...basket].map(([key,item])=>{const p=products.find(x=>x.id===item.product_id);if(!p)return "";const fee=Number(item.customization_fee_kes)||0,line=(Number(p.price_kes)+fee)*item.quantity;total+=line;const choices=[item.size,item.custom_name?'Name: '+item.custom_name:'',item.custom_number?'Number: '+item.custom_number:''].filter(Boolean).join(" · ");return '<div class="shop-row"><div><strong>'+esc(p.name)+'</strong><div class="shop-small">'+(item.color?'Colour: '+esc(item.color)+' · ':'')+(choices?esc(choices)+' · ':'')+item.quantity+' × '+money(p.price_kes)+(fee?' + '+money(fee)+' personalisation per item':'')+'</div></div><div>'+money(line)+' <button type="button" class="button button-dark" data-remove="'+esc(key)+'">Remove</button></div></div>';}).join("")+'</div><p><strong>Estimated total: '+money(total)+'</strong></p>';
}
function handleProductAdd(e){
 const b=e.target.closest("[data-add]");if(!b)return;
 const id=b.dataset.add,p=products.find(x=>x.id===id),card=b.closest(".shop-card"),input=card?.querySelector("[data-qty]"),qty=Number(input?.value);
 const size=card?.querySelector("[data-size]")?.value||null;
 const color=card?.querySelector("[data-color]")?.value||null;
 const mode=card?.querySelector('input[name="personalise-'+id+'"]:checked')?.value||"none";
 const customName=mode==="custom"?(card?.querySelector("[data-custom-name]")?.value||"").trim():"";
 const customNumber=mode==="custom"?(card?.querySelector("[data-custom-number]")?.value||"").trim():"";
 if(!p||!Number.isInteger(qty)||qty<1||qty>50||qty>p.stock_quantity)return note("Select a valid available quantity.","error");
 if((p.size_options||[]).length&&!size)return note("Please choose a size before adding this item.","error");
 if((p.color_options||[]).length&&!color)return note("Please choose a colour before adding this item.","error");
 if(mode==="custom"&&!p.customization_enabled)return note("Personalisation is not available for this product.","error");
 if(mode==="custom"&&!customName&&!customNumber)return note("Enter a name, a number, or both for personalisation.","error");
 if(customName.length>10||customNumber.length>2||(customNumber&&!/^[0-9]{1,2}$/.test(customNumber)))return note("Name must be up to 10 characters and number must be 1–2 digits.","error");
 const fee=mode==="custom"?(Number(p.customization_fee_kes)||0):0;
 const key=[id,size||"",color||"",mode,customName,customNumber].join("::"),existing=basket.get(key),next=(existing?.quantity||0)+qty;
 const reserved=[...basket.values()].filter(x=>x.product_id===id).reduce((n,x)=>n+x.quantity,0);
 if(next+reserved-(existing?.quantity||0)>p.stock_quantity)return note("Your basket exceeds the available shared stock for this product.","error");
 basket.set(key,{product_id:id,quantity:next,size,color,custom_name:customName||null,custom_number:customNumber||null,customization_fee_kes:fee});renderBasket();
}
["catalogue","popular-grid","related-grid"].forEach(id=>{
 const host=$(id);
 host.addEventListener("click",e=>{
  const thumb=e.target.closest("[data-photo]"),arrow=e.target.closest("[data-gallery]"),title=e.target.closest("[data-product]"),photo=e.target.closest("[data-view-photo]");
  if(thumb){galleryIndex.set(thumb.dataset.photo,Number(thumb.dataset.index));render();return;}
  if(arrow){moveGallery(arrow.dataset.id,arrow.dataset.gallery==="next"?1:-1);return;}
  if(title){showShopViewer(title.dataset.product,galleryIndex.get(title.dataset.product)||0,"details");return;}
  if(photo){showShopViewer(photo.dataset.viewPhoto,photo.dataset.index,"image");return;}
  handleProductAdd(e);
 });
 let startX=0;
 host.addEventListener("touchstart",e=>{const media=e.target.closest("[data-swipe-gallery]");if(media)startX=e.touches[0].clientX;},{passive:true});
 host.addEventListener("touchend",e=>{const media=e.target.closest("[data-swipe-gallery]");if(!media||!startX)return;const dx=e.changedTouches[0].clientX-startX;startX=0;if(Math.abs(dx)>45)moveGallery(media.dataset.swipeGallery,dx<0?1:-1);},{passive:true});
});
["catalogue","popular-grid","related-grid"].forEach(id=>$(id).addEventListener("change",e=>{const card=e.target.closest(".shop-card");if(!card)return;if(e.target.matches('input[type="radio"][name^="personalise-"]')){const fields=card.querySelector("[data-custom-fields]");if(fields)fields.hidden=e.target.value!=="custom";const id=card.querySelector("[data-add]")?.dataset.add,p=products.find(x=>x.id===id),total=card.querySelector("[data-product-total]");if(p&&total)total.textContent="Total Price: "+money(Number(p.price_kes)+(e.target.value==="custom"?(Number(p.customization_fee_kes)||0):0))+" per item";}}));
$("basket").addEventListener("click",e=>{const b=e.target.closest("[data-remove]");if(b){basket.delete(b.dataset.remove);renderBasket();}});
function setupTurnstile(){
 const checkoutHost=$("turnstile-widget"),donationHost=$("donation-turnstile-widget");
 const checkoutButton=$("checkout-submit"),donationButton=$("donation-submit");
 const sitekey=checkoutHost?.dataset.sitekey||donationHost?.dataset.sitekey||"";
 if(!sitekey||sitekey.startsWith("REPLACE_")){note("Secure checkout protection is awaiting its site key. Payments are not yet enabled.","error");return;}
 window.onClubShopTurnstileReady=()=>{
  if(checkoutHost)window.turnstile.render(checkoutHost,{sitekey,action:"checkout",callback:token=>{captchaToken=token;checkoutButton.disabled=false;checkoutButton.textContent="Continue to secure payment";},"expired-callback":()=>{captchaToken="";checkoutButton.disabled=true;checkoutButton.textContent="Complete security check first";},"error-callback":()=>{captchaToken="";checkoutButton.disabled=true;note("Security verification could not load. Refresh the page and try again.","error");}});
  if(donationHost)window.turnstile.render(donationHost,{sitekey,action:"donate",callback:token=>{donationCaptchaToken=token;donationButton.disabled=false;donationButton.textContent="Support the club";},"expired-callback":()=>{donationCaptchaToken="";donationButton.disabled=true;donationButton.textContent="Complete security check first";},"error-callback":()=>{donationCaptchaToken="";donationButton.disabled=true;$("donation-notice").textContent="Security verification could not load. Refresh the page and try again."; }});
 };
 const script=document.createElement("script");script.src="https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onClubShopTurnstileReady&render=explicit";script.async=true;script.defer=true;script.onerror=()=>note("Security verification could not load. Please refresh the page.","error");document.head.appendChild(script);
}
async function invoke(body){const {data:{session}}=await db.auth.getSession();const response=await fetch(FUNCTION,{method:"POST",headers:{"Content-Type":"application/json","apikey":KEY,Authorization:"Bearer "+(session?.access_token||KEY)},body:JSON.stringify(body)});const result=await response.json();if(!response.ok)throw new Error(result.error||"Shop service unavailable");return result;}
$("checkout-form").addEventListener("submit",async e=>{e.preventDefault();if(!basket.size)return note("Add an item before checkout.","error");if(!captchaToken)return note("Complete the security check before checkout.","error");const button=$("checkout-submit");button.disabled=true;button.textContent="Preparing secure checkout…";try{const fd=new FormData(e.currentTarget),result=await invoke({action:"initialize",captcha_token:captchaToken,items:[...basket.values()].map(item=>({product_id:item.product_id,quantity:item.quantity,size:item.size,color:item.color,customize:!!(item.custom_name||item.custom_number),custom_name:item.custom_name,custom_number:item.custom_number})),customer_name:fd.get("customer_name"),customer_email:fd.get("customer_email"),customer_phone:fd.get("customer_phone"),fulfillment:fd.get("fulfillment"),delivery_details:fd.get("delivery_details"),callback_url:location.origin+"/shop.html?payment=return"});location.assign(result.authorization_url);}catch(err){note(err.message,"error");captchaToken="";button.disabled=true;button.textContent="Complete security check first";}});
function syncAnonymousDonation(){
 // Anonymous is a public-display preference only. Keep the donor's real name
 // collected for the private Shop Manager reconciliation record.
 const nameInput=$("donation-form").elements.donor_name;
 nameInput.required=true;nameInput.disabled=false;
}
$("donate-anonymously").addEventListener("change",syncAnonymousDonation);
syncAnonymousDonation();

async function refreshRecentDonations(){
 const host=$("recent-donations-list");
 try{
  const result=await invoke({action:"recent_donations"});
  const rows=Array.isArray(result.donations)?result.donations:[];
  host.replaceChildren();
  if(!rows.length){const empty=document.createElement("p");empty.className="donation-empty";empty.textContent="Be the first to support the club. Your contribution can help build our future.";host.appendChild(empty);return;}
  for(const row of rows){
   const item=document.createElement("div");item.className="recent-donation-row";
   const identity=document.createElement("div");
   const name=document.createElement("span");name.className="recent-donation-name";name.textContent=row.display_name||"Supporter";
   const time=document.createElement("time");time.className="recent-donation-time";time.dateTime=row.donated_at;
   time.textContent=new Date(row.donated_at).toLocaleString("en-KE",{timeZone:"Africa/Nairobi",dateStyle:"medium",timeStyle:"short"});
   identity.append(name,time);
   const amount=document.createElement("strong");amount.className="recent-donation-amount";amount.textContent=money(row.amount_kes);
   item.append(identity,amount);host.appendChild(item);
  }
 }catch{host.textContent="Recent supporters are temporarily unavailable. Please check again soon.";}
}

$("donation-form").addEventListener("submit",async e=>{
 e.preventDefault();const form=e.currentTarget,button=$("donation-submit");
 if(!donationCaptchaToken){$("donation-notice").textContent="Complete the security check before continuing.";return;}
 const fd=new FormData(form),amount=Number(fd.get("amount_kes")),anonymous=$("donate-anonymously").checked;
 if(!Number.isSafeInteger(amount)||amount<1){$("donation-notice").textContent="Enter a whole-number contribution of at least KSh 1.";return;}
 button.disabled=true;button.textContent="Preparing secure contribution…";
 try{const result=await invoke({action:"donate_initialize",captcha_token:donationCaptchaToken,donor_name:fd.get("donor_name"),is_anonymous:anonymous,donor_email:fd.get("donor_email"),donor_phone:fd.get("donor_phone"),amount_kes:amount,callback_url:location.origin+"/shop.html?donation=return"});location.assign(result.authorization_url);}
 catch(err){$("donation-notice").textContent=err.message;donationCaptchaToken="";button.disabled=true;button.textContent="Complete security check first";}
});
async function start(){
 setupTurnstile();
 refreshRecentDonations();
 const params=new URLSearchParams(location.search);
 if(params.get("donation")==="return"){const ref=params.get("reference")||params.get("trxref");if(ref){try{const result=await invoke({action:"donate_verify",reference:ref});$("donation-notice").textContent=result.status==="success"?"Thank you. Your contribution has been verified and recorded for Timau Union FC.":"Your contribution is not confirmed yet. Please contact the club before trying again.";}catch{$("donation-notice").textContent="We could not verify this contribution. If you completed payment, please contact the club before paying again.";}}else{$("donation-notice").textContent="No payment reference was received. No contribution has been confirmed.";}history.replaceState(null,"",location.pathname+location.hash);}
 if(params.get("payment")==="return"){
  const ref=params.get("reference")||params.get("trxref");
  if(ref){
   try{
    const result=await invoke({action:"verify",reference:ref});
    basket.clear();renderBasket();
    if(result.status==="paid")paymentReturnNotice("Payment verified. Order "+(result.order_number||"")+" is confirmed. Thank you for supporting Timau Union FC.","success");
    else paymentReturnNotice("We could not confirm this payment yet. Please do not pay again until the club has checked the transaction.","warning");
   }catch{
    paymentReturnNotice("This payment reference could not be verified. If you completed a payment, please contact the club before trying again.","info");
   }
  }else{
   paymentReturnNotice("No payment reference was provided, so no payment has been confirmed.","info");
  }
  clearPaymentReturnUrl();
 }
 const {data,error}=await db.from("shop_products").select("id,name,category,description,image_url,product_images,price_kes,stock_quantity,size_options,customization_enabled,customization_fee_kes,color_options").eq("active",true).gt("stock_quantity",0).order("created_at",{ascending:false});
 if(error){note("The shop catalogue is temporarily unavailable. Please try again later.","error");return;}
 products=data||[];try{const popular=await invoke({action:"bestsellers"});bestsellerIds=Array.isArray(popular.product_ids)?popular.product_ids:[];}catch{bestsellerIds=[];}render();
 if(!params.has("payment"))note(!($("turnstile-widget")?.dataset.sitekey||"").startsWith("REPLACE_")&&$("turnstile-widget")?.dataset.sitekey?"Complete the security check before checkout.":"Secure checkout protection is awaiting its site key. Payments are not yet enabled.");
}
start().catch(e=>note(e.message,"error"));

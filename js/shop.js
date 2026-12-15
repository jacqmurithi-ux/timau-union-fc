import {createClient} from "https://esm.sh/@supabase/supabase-js@2";
const CONFIG=window.TIMAU_SUPABASE_CONFIG||{};
const SUPABASE_URL=CONFIG.url||"https://owvvimydkjsjlrmnzvdi.supabase.co";
const KEY=CONFIG.anonKey||"sb_publishable_fLCaYsS1Pbp1Kd9blLXHSA_s-_9NNtF";
const FUNCTION=(CONFIG.functionsUrl||SUPABASE_URL+"/functions/v1")+"/club-shop";
const db=createClient(SUPABASE_URL,KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const $=id=>document.getElementById(id);const BASKET_KEY="tufc_shop_basket_v1";const REFERRAL_CODE=(new URLSearchParams(location.search).get("ref")||"").trim().toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,16);let products=[],variantsByProduct=new Map(),basket=new Map(),captchaToken="",donationCaptchaToken="",activeCategory="All",bestsellerIds=[];try{const saved=JSON.parse(localStorage.getItem(BASKET_KEY)||"[]");if(Array.isArray(saved))basket=new Map(saved.filter(x=>Array.isArray(x)&&x.length===2&&x[1]&&Number.isInteger(Number(x[1].quantity))));}catch{basket=new Map();}function persistBasket(){try{localStorage.setItem(BASKET_KEY,JSON.stringify([...basket]));}catch{note("Your basket could not be saved on this device. Keep this page open while shopping.","warning");}}
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=n=>"KSh "+Number(n).toLocaleString("en-KE",{minimumFractionDigits:2,maximumFractionDigits:2});
function note(s,kind="info"){$("shop-notice").textContent=s;$("shop-notice").dataset.kind=kind;}
function addedToCartNotice(){const host=$("shop-notice");host.replaceChildren();host.dataset.kind="success";const message=document.createElement("strong");message.textContent="Added to your basket. What would you like to do next?";const actions=document.createElement("div");actions.className="shop-cart-next-actions";const keep=document.createElement("a");keep.href="#catalogue";keep.className="button button-light";keep.textContent="Continue shopping";const checkout=document.createElement("a");checkout.href="#checkout";checkout.className="button button-primary";checkout.textContent="Proceed to checkout";for(const link of [keep,checkout])link.addEventListener("click",()=>{if(link===keep){$("catalogue").scrollIntoView({behavior:"smooth",block:"start"});}else{$("checkout").scrollIntoView({behavior:"smooth",block:"start"});}});actions.append(keep,checkout);host.append(message,actions);}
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
function productCard(p){
 const images=getProductImages(p),image=images[0]||"";
 const raw=String(p.short_description||p.description||"Official Timau Union FC merchandise.").replace(/\s+/g," ").trim();
 const subtitle=raw.length>88?raw.slice(0,85).trim()+"…":raw;
 const media=image?'<img class="shop-main-image" src="'+esc(image)+'" alt="'+esc("Timau Union FC "+p.name+" product photo 1")+'" loading="lazy">':'<div class="shop-image-placeholder" aria-hidden="true">TUFC</div>';
 return '<article class="shop-card"><button type="button" class="shop-card-media shop-card-image-button" data-product="'+p.id+'" aria-label="View details for '+esc(p.name)+'">'+media+'</button><div class="shop-card-body"><h3><a class="shop-product-title" data-product-page href="'+esc(productPageUrl(p))+'">'+esc(p.name)+'</a></h3><p class="shop-card-desc">'+esc(subtitle)+'</p><button type="button" class="button button-dark shop-now-button" data-product="'+p.id+'">SHOP NOW</button></div></div></article>';
}
function getProductImages(p){return Array.isArray(p.product_images)&&p.product_images.length?p.product_images:(p.image_url?[p.image_url]:[]);}
function productVariants(p){return p?variantsByProduct.get(p.id)||[]:[];}
function selectedVariant(p,card){const size=card?.querySelector("[data-variant-size]")?.value||"",color=card?.querySelector("[data-variant-color]")?.value||"";return productVariants(p).find(v=>v.size===size&&v.color===color)||null;}
function updateVariantAvailability(card,p){const size=card.querySelector("[data-variant-size]")?.value||"",color=card.querySelector("[data-variant-color]")?.value||"",requires=(p.size_options||[]).length>0||(p.color_options||[]).length>0;const variant=requires?productVariants(p).find(v=>v.size===size&&v.color===color):null;const qty=card.querySelector("[data-qty]"),add=card.querySelector("[data-add]"),stock=variant?Number(variant.stock_quantity):(!requires?Number(p.stock_quantity):0);const status=card.querySelector("[data-variant-stock]");if(status)status.textContent=requires?(variant&&stock>0?stock+" available":"Select an available size and colour combination"):(stock>0?stock+" available":"Currently out of stock");if(qty){qty.max=String(Math.min(50,stock));qty.disabled=requires?!variant||stock<1:stock<1;if(Number(qty.value)>stock)qty.value=String(Math.max(1,stock));}if(add)add.disabled=requires?!variant||stock<1:stock<1;return variant;}
function productCollection(p){return p.category||"Other";}
function productPageUrl(p){return new URL("/products/"+encodeURIComponent(p.id)+"/",location.origin).href;}
function updateMeta(selector,attribute,value){let el=document.querySelector(selector);if(!el){el=document.createElement("meta");el.setAttribute(selector.includes("[property=")?"property":"name",selector.split('"')[1]);document.head.appendChild(el);}el.setAttribute("content",value);}
function setProductMetadata(p){
 const description=String(p.description||p.short_description||("Official "+p.name+" merchandise from Timau Union FC.")).replace(/\s+/g," ").trim().slice(0,300);
 const url=productPageUrl(p),images=getProductImages(p),image=images[0]||"https://timauunionfc.co.ke/assets/club-crest.jpg";
 document.title=p.name+" | Official Timau Union FC Shop";
 updateMeta('meta[name="description"]',"content",description);
 const canonical=document.querySelector('link[rel="canonical"]');if(canonical)canonical.href=url;
 updateMeta('meta[property="og:title"]',"content",document.title);updateMeta('meta[property="og:description"]',"content",description);updateMeta('meta[property="og:url"]',"content",url);updateMeta('meta[property="og:image"]',"content",image);
 updateMeta('meta[name="twitter:title"]',"content",document.title);updateMeta('meta[name="twitter:description"]',"content",description);updateMeta('meta[name="twitter:image"]',"content",image);
 let script=document.getElementById("shop-product-jsonld");if(!script){script=document.createElement("script");script.id="shop-product-jsonld";script.type="application/ld+json";document.head.appendChild(script);}
 const product={"@context":"https://schema.org","@type":"Product",name:p.name,description,brand:{"@type":"Brand",name:"Timau Union FC"},category:p.category||undefined,image:images.length?images:undefined,url,offers:{"@type":"Offer",url,priceCurrency:"KES",price:Number(p.price_kes).toFixed(2),availability:Number(p.stock_quantity)>0?"https://schema.org/InStock":"https://schema.org/OutOfStock",itemCondition:"https://schema.org/NewCondition",seller:{"@type":"Organization",name:"Timau Union FC",url:"https://timauunionfc.co.ke/"}}};
 script.textContent=JSON.stringify(product);
}
function restoreShopMetadata(){
 document.title="Official Timau Union FC Merchandise | Club Shop";
 const description="Shop official Timau Union FC merchandise in Kenya. Explore supporter shirts, club collections and accessories, and support community football in Timau, Meru County.";
 const canonical=document.querySelector('link[rel="canonical"]');if(canonical)canonical.href="https://timauunionfc.co.ke/shop.html";
 updateMeta('meta[name="description"]',"content",description);
 const url="https://timauunionfc.co.ke/shop.html",image="https://timauunionfc.co.ke/assets/club-crest.jpg";
 [["og:title",document.title],["og:description",description],["og:url",url],["og:image",image]].forEach(([key,value])=>updateMeta('meta[property="'+key+'"]',"content",value));
 [["twitter:title",document.title],["twitter:description",description],["twitter:image",image]].forEach(([key,value])=>updateMeta('meta[name="'+key+'"]',"content",value));
 document.getElementById("shop-product-jsonld")?.remove();
}
let viewerProductId=null,viewerIndex=0;
function showProductDetails(id,index=0){
 const p=products.find(x=>x.id===id);if(!p)return;
 const images=getProductImages(p);
 setProductMetadata(p);
 viewerProductId=id;viewerIndex=Math.max(0,Math.min(Number(index)||0,Math.max(0,images.length-1)));
 let host=$("shop-product-viewer");
 if(!host){host=document.createElement("div");host.id="shop-product-viewer";host.className="shop-product-viewer";host.hidden=true;document.body.appendChild(host);}
 const image=images[viewerIndex]||"";
 const gallery=images.length?'<div class="shop-detail-gallery"><img id="shop-viewer-image" src="'+esc(image)+'" alt="'+esc("Timau Union FC "+p.name+" product photo "+(viewerIndex+1))+'">'+(images.length>1?'<button type="button" class="shop-gallery-arrow shop-gallery-prev" data-detail-move="-1" aria-label="Previous photo">‹</button><button type="button" class="shop-gallery-arrow shop-gallery-next" data-detail-move="1" aria-label="Next photo">›</button><span class="shop-gallery-count">'+(viewerIndex+1)+' / '+images.length+'</span>':'')+'</div>':'<div class="shop-image-placeholder">TUFC</div>';
 const thumbs=images.length>1?'<div class="shop-detail-thumbnails">'+images.map((url,i)=>'<button type="button" class="shop-thumb '+(i===viewerIndex?'is-active':'')+'" data-detail-photo="'+i+'" aria-label="View photo '+(i+1)+'"><img src="'+esc(url)+'" alt=""></button>').join("")+'</div>':'';
 const sizes=Array.isArray(p.size_options)?p.size_options:[],colors=Array.isArray(p.color_options)?p.color_options:[],requires=(sizes.length+colors.length)>0;
 const sizeControl=sizes.length?'<label class="shop-detail-option">Choose size<select data-variant-size><option value="">Select size</option>'+sizes.map(v=>'<option value="'+esc(v)+'">'+esc(v)+'</option>').join("")+'</select></label>':'';
 const colorControl=colors.length?'<label class="shop-detail-option">Choose colour<select data-variant-color><option value="">Select colour</option>'+colors.map(v=>'<option value="'+esc(v)+'">'+esc(v)+'</option>').join("")+'</select></label>':'';
 const stock=requires?0:Number(p.stock_quantity)||0;
 host.innerHTML='<button type="button" class="shop-viewer-close" data-viewer-close aria-label="Close product details">×</button><div class="shop-detail-layout"><div class="shop-detail-media">'+gallery+thumbs+'</div><article class="shop-detail-card"><p class="eyebrow">'+esc(productCollection(p))+'</p><h2>'+esc(p.name)+'</h2><strong class="shop-detail-price">'+money(p.price_kes)+'</strong><p class="shop-detail-description">'+esc(p.description||"Official Timau Union FC merchandise.")+'</p><p class="shop-detail-stock" data-variant-stock>'+(requires?'Select an available size and colour combination':stock>0?stock+' available':'Currently out of stock')+'</p><div class="shop-detail-options">'+sizeControl+colorControl+'<label class="shop-detail-option">Quantity<input type="number" min="1" max="'+Math.min(50,stock)+'" value="1" data-qty="'+p.id+'" '+(stock<1?'disabled':'')+'></label></div><div class="shop-card-actions"><button class="button button-dark shop-detail-add" type="button" data-add="'+p.id+'" '+(stock<1?'disabled':'')+'>Add to Cart</button></div><p class="shop-small shop-detail-hint">Choose your size and colour combination before adding to your cart.</p></article></div>';
 if(requires)updateVariantAvailability(host.querySelector(".shop-detail-card"),p);
 host.hidden=false;document.body.classList.add("shop-modal-open");
}
function closeShopViewer(){const v=$("shop-product-viewer");if(v)v.hidden=true;document.body.classList.remove("shop-modal-open");viewerProductId=null;const url=new URL(location.href);if(url.searchParams.has("product")){url.searchParams.delete("product");history.replaceState({}, "", url);}restoreShopMetadata();}
document.addEventListener("click",e=>{
 const close=e.target.closest("[data-viewer-close]");if(close){closeShopViewer();return;}
 const variantSelect=e.target.closest("[data-variant-size],[data-variant-color]");
 if(variantSelect){const card=variantSelect.closest(".shop-detail-card"),p=products.find(x=>x.id===viewerProductId);if(card&&p)updateVariantAvailability(card,p);return;}
 const move=e.target.closest("[data-detail-move]");
 if(move&&viewerProductId){const images=getProductImages(products.find(x=>x.id===viewerProductId));showProductDetails(viewerProductId,(viewerIndex+Number(move.dataset.detailMove)+images.length)%images.length);return;}
 const photo=e.target.closest("[data-detail-photo]");
 if(photo&&viewerProductId){showProductDetails(viewerProductId,Number(photo.dataset.detailPhoto));return;}
 const add=e.target.closest("[data-add]");
 if(add&&add.closest(".shop-detail-card")){handleProductAdd(e);return;}
});
window.addEventListener("popstate",()=>{const id=new URLSearchParams(location.search).get("product");if(id&&products.some(p=>p.id===id))showProductDetails(id,0);else closeShopViewer();});
document.addEventListener("keydown",e=>{
 const v=$("shop-product-viewer");if(e.key==="Escape"){closeShopViewer();return;}
 if(!v||v.hidden||!viewerProductId)return;
 const images=getProductImages(products.find(x=>x.id===viewerProductId));if(images.length<2)return;
 if(e.key==="ArrowRight")showProductDetails(viewerProductId,(viewerIndex+1)%images.length);
 if(e.key==="ArrowLeft")showProductDetails(viewerProductId,(viewerIndex-1+images.length)%images.length);
});
function setupShopRailAutoplay(){
 ["catalogue","popular-grid","related-grid"].forEach(id=>{
  if(window.matchMedia("(max-width: 650px)").matches)return;
  const track=$(id);if(!track||track.dataset.autoplayReady==="true"||!track.querySelector(".shop-card"))return;
  track.dataset.autoplayReady="true";
  if(window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;
  let pauseUntil=0;const pauseBriefly=()=>{pauseUntil=Date.now()+7000;};
  track.addEventListener("pointerdown",pauseBriefly,{passive:true});
  track.addEventListener("touchstart",pauseBriefly,{passive:true});
  track.addEventListener("wheel",pauseBriefly,{passive:true});
  window.setInterval(()=>{
   if(document.hidden||track.matches(":hover")||track.contains(document.activeElement)||Date.now()<pauseUntil)return;
   const card=track.querySelector(".shop-card");if(!card)return;
   const gap=parseFloat(getComputedStyle(track).columnGap)||0,step=card.getBoundingClientRect().width+gap,end=track.scrollWidth-track.clientWidth;
   if(end<=4)return;
   const next=track.scrollLeft+step;
   track.scrollTo({left:next>=end-4?0:next,behavior:"smooth"});
  },4200);
 });
}
function render(){
 const host=$("catalogue"),categories=["All",...new Set(products.map(productCollection))];
 $("category-filters").innerHTML=categories.map(c=>'<button type="button" class="button button-dark" data-category="'+esc(c)+'" aria-pressed="'+(activeCategory===c)+'">'+esc(c)+'</button>').join("");
 if(!products.length){host.innerHTML='<div class="shop-empty"><p class="eyebrow">COMING SOON</p><h2>Catalogue coming soon</h2><p>Our merchandise catalogue is being prepared. Please check back soon.</p></div>';["popular-section","related-section"].forEach(id=>$(id).classList.add("shop-hidden"));return;}
 const visible=activeCategory==="All"?products:products.filter(p=>productCollection(p)===activeCategory);
 host.innerHTML=visible.map(productCard).join("");
 const popular=bestsellerIds.map(id=>products.find(p=>p.id===id)).filter(Boolean);
 $("popular-section").classList.toggle("shop-hidden",popular.length===0);
 $("popular-grid").innerHTML=popular.map(productCard).join("");
 const seed=visible[0]||products[0],related=seed?products.filter(p=>p.id!==seed.id&&productCollection(p)===productCollection(seed)).slice(0,4):[];
 $("related-section").classList.toggle("shop-hidden",related.length===0);
 $("related-grid").innerHTML=related.map(productCard).join("");
 setupShopRailAutoplay();
}
$("category-filters").addEventListener("click",e=>{const b=e.target.closest("[data-category]");if(!b)return;activeCategory=b.dataset.category;render();});

function basketTotals(){
 let count=0,total=0;
 for(const item of basket.values()){count+=Number(item.quantity||0);const p=products.find(x=>x.id===item.product_id);if(p)total+=(Number(p.price_kes)+(Number(item.customization_fee_kes)||0))*Number(item.quantity||0);}
 return {count,total};
}
function ensureMiniCart(){
 let drawer=$("shop-mini-cart");if(drawer)return drawer;
 drawer=document.createElement("aside");drawer.id="shop-mini-cart";drawer.className="shop-mini-cart";drawer.hidden=true;drawer.setAttribute("aria-label","Your shopping basket");
 drawer.innerHTML='<div class="shop-mini-cart-backdrop" data-cart-close></div><section class="shop-mini-cart-panel" role="dialog" aria-modal="true" aria-labelledby="mini-cart-title"><header><div><p class="eyebrow">YOUR SELECTION</p><h2 id="mini-cart-title">Added to your basket</h2></div><button type="button" class="shop-mini-cart-close" data-cart-close aria-label="Close basket">×</button></header><div class="shop-mini-cart-items" id="shop-mini-cart-items"></div><footer><div class="shop-mini-cart-total"><span>Subtotal</span><strong id="shop-mini-cart-total">KSh 0.00</strong></div><p class="shop-small">Delivery or pickup details are confirmed at checkout.</p><button type="button" class="button button-dark shop-mini-continue" data-cart-close>Continue shopping</button><button type="button" class="button button-primary shop-mini-checkout" data-cart-checkout>Proceed to checkout</button></footer></section>';
 document.body.appendChild(drawer);
 drawer.addEventListener("click",e=>{
  if(e.target.closest("[data-cart-close]")){closeMiniCart();return;}
  if(e.target.closest("[data-cart-checkout]")){closeMiniCart();$("checkout").scrollIntoView({behavior:"smooth",block:"start"});return;}
  const qty=e.target.closest("[data-cart-quantity]");if(!qty)return;
  const key=qty.dataset.key,item=basket.get(key),p=item&&products.find(x=>x.id===item.product_id);if(!item||!p)return;
  const next=item.quantity+Number(qty.dataset.cartQuantity);
  if(next<1)basket.delete(key);else{
   const other=[...basket.entries()].filter(([k,v])=>k!==key&&v.product_id===item.product_id&&v.variant_id===(item.variant_id||null)).reduce((n,[,v])=>n+v.quantity,0);
   const available=item.variant_id?Number(productVariants(p).find(v=>v.id===item.variant_id)?.stock_quantity||0):Number(p.stock_quantity||0);
   if(next+other>available)return note("Your basket exceeds the available stock for this variant.","error");
   item.quantity=next;basket.set(key,item);
  }
  persistBasket();renderBasket();
 });
 return drawer;
}
function openMiniCart(){const drawer=ensureMiniCart();drawer.hidden=false;document.body.classList.add("shop-cart-open");drawer.querySelector(".shop-mini-cart-close")?.focus();}
function closeMiniCart(){const drawer=$("shop-mini-cart");if(drawer)drawer.hidden=true;document.body.classList.remove("shop-cart-open");}
function renderBasket(){
 const host=$("basket"),totals=basketTotals(),count=totals.count;
 document.querySelectorAll("[data-cart-count]").forEach(el=>el.textContent=String(count));
 document.querySelectorAll("[data-cart-link]").forEach(el=>{el.classList.toggle("has-items",count>0);el.setAttribute("aria-label",count+" items in basket. Open basket");});
 if(!basket.size){host.innerHTML='<div class="shop-basket-empty"><strong>Your basket is empty.</strong><p>Choose an item from the collection to get started.</p><a class="button button-primary" href="#catalogue">Continue shopping</a></div>';}
 else{
  let checkoutTotal=0;
  host.innerHTML='<div class="shop-list">'+[...basket].map(([key,item])=>{const p=products.find(x=>x.id===item.product_id);if(!p)return "";const fee=Number(item.customization_fee_kes)||0,line=(Number(p.price_kes)+fee)*item.quantity;checkoutTotal+=line;const choices=[item.size,item.color?"Colour: "+item.color:"",item.custom_name?"Name: "+item.custom_name:"",item.custom_number?"Number: "+item.custom_number:""].filter(Boolean).join(" · ");return '<div class="shop-row"><div><strong>'+esc(p.name)+'</strong><div class="shop-small">'+(choices?esc(choices)+" · ":"")+item.quantity+" × "+money(p.price_kes)+(fee?" + "+money(fee)+" personalisation per item":"")+'</div></div><div>'+money(line)+' <button type="button" class="button button-dark" data-remove="'+esc(key)+'">Remove</button></div></div>';}).join("")+'</div><p><strong>Estimated total: '+money(checkoutTotal)+'</strong></p>';
 }
 const drawer=ensureMiniCart(),items=$("shop-mini-cart-items");
 items.innerHTML=basket.size?[...basket].map(([key,item])=>{const p=products.find(x=>x.id===item.product_id);if(!p)return "";const image=getProductImages(p)[0]||"",line=(Number(p.price_kes)+(Number(item.customization_fee_kes)||0))*item.quantity;const details=[item.size,item.color,item.custom_name?"Name: "+item.custom_name:"",item.custom_number?"#"+item.custom_number:""].filter(Boolean).join(" · ");return '<article class="shop-mini-cart-item"><img src="'+esc(image)+'" alt=""><div class="shop-mini-cart-copy"><strong>'+esc(p.name)+'</strong><small>'+esc(details||"Official club merchandise")+'</small><div class="shop-mini-cart-qty"><button type="button" data-cart-quantity="-1" data-key="'+esc(key)+'" aria-label="Decrease quantity">−</button><span>'+item.quantity+'</span><button type="button" data-cart-quantity="1" data-key="'+esc(key)+'" aria-label="Increase quantity">+</button></div></div><strong class="shop-mini-cart-line">'+money(line)+'</strong></article>';}).join(""):'<p class="shop-basket-empty">Your basket is empty.</p>';
 $("shop-mini-cart-total").textContent=money(totals.total);
}

function handleProductAdd(e){
 const b=e.target.closest("[data-add]");if(!b)return;
 const id=b.dataset.add,p=products.find(x=>x.id===id),card=b.closest(".shop-card, .shop-detail-card"),input=card?.querySelector("[data-qty]"),qty=Number(input?.value);
 const size=card?.querySelector("[data-variant-size]")?.value||null;
 const color=card?.querySelector("[data-variant-color]")?.value||null;
 const variant=selectedVariant(p,card),requiresVariant=!!((p?.size_options||[]).length||(p?.color_options||[]).length);
 const available=requiresVariant?Number(variant?.stock_quantity||0):Number(p?.stock_quantity||0);
 const mode=card?.querySelector('input[name="personalise-'+id+'"]:checked')?.value||"none";
 const customName=mode==="custom"?(card?.querySelector("[data-custom-name]")?.value||"").trim():"";
 const customNumber=mode==="custom"?(card?.querySelector("[data-custom-number]")?.value||"").trim():"";
 if(!p||!Number.isInteger(qty)||qty<1||qty>50||qty>available)return note("Select a valid available quantity for this variant.","error");
 if(requiresVariant&&!variant)return note("Please choose an available size and colour combination.","error");
 if(mode==="custom"&&!p.customization_enabled)return note("Personalisation is not available for this product.","error");
 if(mode==="custom"&&!customName&&!customNumber)return note("Enter a name, a number, or both for personalisation.","error");
 if(customName.length>10||customNumber.length>2||(customNumber&&!/^[0-9]{1,2}$/.test(customNumber)))return note("Name must be up to 10 characters and number must be 1–2 digits.","error");
 const fee=mode==="custom"?(Number(p.customization_fee_kes)||0):0;
 const key=[id,variant?.id||"",size||"",color||"",mode,customName,customNumber].join("::"),existing=basket.get(key),next=(existing?.quantity||0)+qty;
 const reserved=[...basket.values()].filter(x=>x.product_id===id&&x.variant_id===(variant?.id||null)).reduce((n,x)=>n+x.quantity,0);
 if(next+reserved-(existing?.quantity||0)>available)return note("Your basket exceeds the available stock for this variant.","error");
 basket.set(key,{product_id:id,variant_id:variant?.id||null,quantity:next,size,color,custom_name:customName||null,custom_number:customNumber||null,customization_fee_kes:fee});persistBasket();renderBasket();openMiniCart();if(card?.classList.contains("shop-detail-card"))closeShopViewer();
}
["catalogue","popular-grid","related-grid"].forEach(id=>{
 const host=$(id);
 host.addEventListener("click",e=>{
  const product=e.target.closest("[data-product]");
  if(product){if(product.tagName==="A")e.preventDefault();const url=new URL(location.href);url.searchParams.set("product",product.dataset.product);history.pushState({shopProduct:product.dataset.product},"",url);showProductDetails(product.dataset.product,0);return;}
  handleProductAdd(e);
 });
});
["catalogue","popular-grid","related-grid"].forEach(id=>$(id).addEventListener("change",e=>{const card=e.target.closest(".shop-card");if(!card)return;if(e.target.matches('input[type="radio"][name^="personalise-"]')){const fields=card.querySelector("[data-custom-fields]");if(fields)fields.hidden=e.target.value!=="custom";const id=card.querySelector("[data-add]")?.dataset.add,p=products.find(x=>x.id===id),total=card.querySelector("[data-product-total]");if(p&&total)total.textContent="Total Price: "+money(Number(p.price_kes)+(e.target.value==="custom"?(Number(p.customization_fee_kes)||0):0))+" per item";}}));
document.querySelectorAll("[data-cart-link]").forEach(link=>link.addEventListener("click",e=>{e.preventDefault();openMiniCart();}));
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeMiniCart();});
$("basket").addEventListener("click",e=>{const b=e.target.closest("[data-remove]");if(b){basket.delete(b.dataset.remove);persistBasket();renderBasket();}});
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
function syncFulfilmentFields(){const fulfillment=$("checkout-form").elements.fulfillment.value,delivery=fulfillment==="delivery";$("delivery-fields").hidden=!delivery;$("pickup-fields").hidden=delivery;["delivery_county","delivery_town","delivery_address"].forEach(name=>{$("checkout-form").elements[name].required=delivery;});}
$("checkout-form").elements.fulfillment.addEventListener("change",syncFulfilmentFields);syncFulfilmentFields();
$("checkout-form").addEventListener("submit",async e=>{e.preventDefault();if(!basket.size)return note("Add an item before checkout.","error");const unavailable=[...basket.values()].some(item=>!products.some(p=>p.id===item.product_id));if(unavailable)return note("One or more basket items are no longer in the catalogue. Please contact the club before continuing.","error");if(!captchaToken)return note("Complete the security check before checkout.","error");const button=$("checkout-submit");button.disabled=true;button.textContent="Preparing secure checkout…";try{const fd=new FormData(e.currentTarget),delivery=[fd.get("delivery_county"),fd.get("delivery_town"),fd.get("delivery_address"),fd.get("delivery_landmark"),fd.get("delivery_instructions")].map(v=>String(v||"").trim()).filter(Boolean).join("\n"),result=await invoke({action:"initialize",captcha_token:captchaToken,referral_code:REFERRAL_CODE||undefined,items:[...basket.values()].map(item=>({product_id:item.product_id,variant_id:item.variant_id||undefined,quantity:item.quantity,size:item.size,color:item.color,customize:!!(item.custom_name||item.custom_number),custom_name:item.custom_name,custom_number:item.custom_number})),customer_name:fd.get("customer_name"),customer_email:fd.get("customer_email"),customer_phone:fd.get("customer_phone"),fulfillment:fd.get("fulfillment"),delivery_details:fd.get("fulfillment")==="delivery"?delivery:"",callback_url:location.origin+"/shop.html?payment=return"});location.assign(result.authorization_url);}catch(err){note(err.message,"error");captchaToken="";button.disabled=true;button.textContent="Complete security check first";}});
function syncAnonymousDonation(){
 // Anonymous is a public-display preference only. Keep the donor's real name
 // collected for the private Shop Manager reconciliation record.
 const nameInput=$("donation-form").elements.donor_name;
 nameInput.required=true;nameInput.disabled=false;
}
$("donate-anonymously").addEventListener("change",syncAnonymousDonation);
syncAnonymousDonation();

async function refreshImpactSummary(){
 const units=$("shop-units-sold"),sales=$("shop-sales-total"),support=$("club-support-total");
 try{
  const result=await invoke({action:"impact_summary"});
  if(units)units.textContent=Number(result.units_sold||0).toLocaleString("en-KE");
  if(sales)sales.textContent=money(result.merchandise_sales_kes||0);
  if(support)support.textContent=money(result.support_received_kes||0);
 }catch{
  if(units)units.textContent="Temporarily unavailable";
  if(sales)sales.textContent="Temporarily unavailable";
  if(support)support.textContent="Temporarily unavailable";
 }
}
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
async function loadShopHeroCollage(){
 const grid=$("shop-hero-collage-grid");if(!grid)return;
 try{
  const {data,error}=await db.from("shop_hero_collages").select("images").eq("active",true).order("updated_at",{ascending:false}).limit(1).maybeSingle();
  if(error||!data||!Array.isArray(data.images)||!data.images.length)return;
  const items=data.images.slice(0,6);let active=0;
  const render=()=>{
   grid.replaceChildren(...items.map((item,index)=>{
    const img=document.createElement("img");img.src=item.url;img.alt=String(item.alt||"").trim()||"Timau Union FC official merchandise campaign image "+(index+1);img.loading=index===0?"eager":"lazy";img.decoding="async";
    img.className=index===active?"hero-slide hero-slide-active":"hero-slide";img.setAttribute("aria-hidden",index===active?"false":"true");return img;
   }));
  };
  render();
  if(items.length>1){
   let timer=setInterval(()=>{
    active=(active+1)%items.length;
    const images=[...grid.querySelectorAll("img")];
    images.forEach((img,index)=>{img.classList.toggle("hero-slide-active",index===active);img.setAttribute("aria-hidden",index===active?"false":"true");});
   },4500);
   document.addEventListener("visibilitychange",()=>{if(document.hidden){clearInterval(timer);}else{clearInterval(timer);timer=setInterval(()=>{active=(active+1)%items.length;const images=[...grid.querySelectorAll("img")];images.forEach((img,index)=>{img.classList.toggle("hero-slide-active",index===active);img.setAttribute("aria-hidden",index===active?"false":"true");});},4500);}});
  }
 }catch(error){console.warn("Shop hero campaign images could not be loaded; default hero remains visible.",error);}
}
async function start(){
 if("scrollRestoration" in history)history.scrollRestoration="manual";
 setupTurnstile();loadShopHeroCollage();
 renderBasket();refreshRecentDonations();refreshImpactSummary();
 const params=new URLSearchParams(location.search);
 if(params.get("donation")==="return"){const ref=params.get("reference")||params.get("trxref");if(ref){try{const result=await invoke({action:"donate_verify",reference:ref});$("donation-notice").textContent=result.status==="success"?"Thank you. Your contribution has been verified and recorded for Timau Union FC.":"Your contribution is not confirmed yet. Please contact the club before trying again.";if(result.status==="success")refreshImpactSummary();}catch{$("donation-notice").textContent="We could not verify this contribution. If you completed payment, please contact the club before paying again.";}}else{$("donation-notice").textContent="No payment reference was received. No contribution has been confirmed.";}history.replaceState(null,"",location.pathname+location.hash);}
 if(params.get("payment")==="return"){
  const ref=params.get("reference")||params.get("trxref");
  if(ref){
   try{
    const result=await invoke({action:"verify",reference:ref});
    basket.clear();persistBasket();renderBasket();
    if(result.status==="paid"){
     refreshImpactSummary();
     const fmtDate=value=>value?new Intl.DateTimeFormat("en-KE",{day:"numeric",month:"long",year:"numeric",timeZone:"Africa/Nairobi"}).format(new Date(value+"T12:00:00")):"";
     const estimate=result.estimated_ready_date||result.estimated_dispatch_date;
     let estimateText=estimate?(result.estimated_dispatch_date?"Estimated dispatch: ":"Estimated ready for pickup: ")+fmtDate(estimate):"";
     if(result.estimated_delivery_from&&result.estimated_delivery_to)estimateText+=". Estimated delivery window: "+fmtDate(result.estimated_delivery_from)+" – "+fmtDate(result.estimated_delivery_to);
     paymentReturnNotice("Payment verified. Order "+(result.order_number||"")+" is confirmed. "+(estimateText?estimateText+". ":"")+"Our team will now begin processing it. Dates exclude Sundays and Kenyan public holidays. Thank you for supporting Timau Union FC.","success");
    }
    else paymentReturnNotice("We could not confirm this payment yet. Please do not pay again until the club has checked the transaction.","warning");
   }catch{
    paymentReturnNotice("This payment reference could not be verified. If you completed a payment, please contact the club before trying again.","info");
   }
  }else{
   paymentReturnNotice("No payment reference was provided, so no payment has been confirmed.","info");
  }
  clearPaymentReturnUrl();
 }
 const {data,error}=await db.from("shop_products").select("id,name,category,description,image_url,product_images,price_kes,stock_quantity,size_options,customization_enabled,customization_fee_kes,color_options").eq("active",true).order("created_at",{ascending:false});
 if(error){note("The shop catalogue is temporarily unavailable. Please try again later.","error");return;}
 products=data||[];
 const {data:variantRows,error:variantError}=await db.from("shop_product_variants").select("id,product_id,size,color,stock_quantity").eq("active",true);
 if(variantError)throw variantError;
 variantsByProduct=new Map();for(const variant of variantRows||[]){const rows=variantsByProduct.get(variant.product_id)||[];rows.push(variant);variantsByProduct.set(variant.product_id,rows);}
 renderBasket();try{const popular=await invoke({action:"bestsellers"});bestsellerIds=Array.isArray(popular.product_ids)?popular.product_ids:[];}catch{bestsellerIds=[];}render();const catalogue=$("catalogue");const requestedProduct=params.get("product");if(requestedProduct&&products.some(p=>p.id===requestedProduct)){window.scrollTo({top:0,left:0,behavior:"instant"});showProductDetails(requestedProduct,0);}else if(location.hash!=="#support-club"&&location.hash!=="#checkout"){history.scrollRestoration="manual";window.scrollTo({top:0,left:0,behavior:"instant"});}
 if(!params.has("payment"))note(!($("turnstile-widget")?.dataset.sitekey||"").startsWith("REPLACE_")&&$("turnstile-widget")?.dataset.sitekey?"Complete the security check before checkout.":"Secure checkout protection is awaiting its site key. Payments are not yet enabled.");
}
start().catch(e=>note(e.message,"error"));

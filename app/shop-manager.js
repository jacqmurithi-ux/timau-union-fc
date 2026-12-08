import {createClient} from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
const CONFIG=window.TIMAU_SUPABASE_CONFIG||{};
const db=createClient(CONFIG.url||"https://owvvimydkjsjlrmnzvdi.supabase.co",CONFIG.anonKey||"sb_publishable_fLCaYsS1Pbp1Kd9blLXHSA_s-_9NNtF",{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}}),$=id=>document.getElementById(id),form=$("product-form");
const note=(s,k="info")=>{$("notice").textContent=s;$("notice").dataset.kind=k;},esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=n=>"KSh "+Number(n).toLocaleString("en-KE",{minimumFractionDigits:2,maximumFractionDigits:2});
let currentImages=[];
let currentArtwork=[];
let pendingPhotoFiles=[];
let pendingArtworkFiles=[];
let previewObjectUrls=[];
let removedPhotoUrls=[];
let removedArtworkPaths=[];
const IMAGE_MIME_BY_EXTENSION={jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",webp:"image/webp",gif:"image/gif",bmp:"image/bmp",avif:"image/avif",heic:"image/heic",heif:"image/heif",tif:"image/tiff",tiff:"image/tiff"};
function imageMime(file){
 const declared=(file.type||"").toLowerCase();
 const allowed=new Set(Object.values(IMAGE_MIME_BY_EXTENSION));
 if(allowed.has(declared))return declared;
 if(declared.startsWith("image/"))return declared;
 const extension=(file.name.split(".").pop()||"").toLowerCase();
 return IMAGE_MIME_BY_EXTENSION[extension]||"";
}
async function validateImage(file,maxBytes){
 if(!file||file.size<1||file.size>maxBytes)return false;
 const mime=imageMime(file);if(!mime)return false;
 return true;
}
async function addImageFiles(files,target,maxBytes,label){
 const accepted=[];let rejected=0;
 for(const file of files){if(!(await validateImage(file,maxBytes))){rejected++;continue;}accepted.push(file);}
 target.push(...accepted);
 if(rejected)note(label+" skipped "+rejected+" unsupported or unreadable file(s). Choose an image file within the size limit.","error");
 else if(accepted.length)note(accepted.length+" image file(s) ready to upload.","success");
}
async function showArtwork(paths=currentArtwork){
 currentArtwork=Array.isArray(paths)?paths:[];
 const host=$("artwork-list");if(!host)return;
 const links=await Promise.all(currentArtwork.map(async(path,index)=>{
  const {data,error}=await db.storage.from("shop-product-artwork").createSignedUrl(path,300);
  return '<span class="sm-artwork-file">'+esc(path.split("/").pop())+(error?"":' <a href="'+esc(data.signedUrl)+'" target="_blank" rel="noopener">View</a>')+' <button type="button" data-remove-artwork="'+index+'" aria-label="Remove artwork file">'+'Remove</button></span>';
 }));
 const pending=pendingArtworkFiles.map((file,index)=>'<span class="sm-artwork-file">'+esc(file.name)+' · Pending <button type="button" data-remove-pending-artwork="'+index+'">Remove</button></span>');
 host.innerHTML=[...links,...pending].join("")||"No artwork uploaded yet.";
}
form.elements.product_artwork_files?.addEventListener("change",async e=>{
 const files=Array.from(e.target.files||[]);e.target.value="";
 await addImageFiles(files,pendingArtworkFiles,20*1024*1024,"Artwork uploads");
 await showArtwork();
});
async function uploadProductArtwork(files,existing=[]){
 const paths=[...existing];
 for(const file of files){
  const mime=imageMime(file),extension=(file.name.split(".").pop()||"img").toLowerCase();
  const path="products/"+crypto.randomUUID()+"."+extension;
  const {error}=await db.storage.from("shop-product-artwork").upload(path,file,{contentType:mime,upsert:false});
  if(error)throw error;paths.push(path);
 }
 return paths;
}
function previewImages(){
 const host=$("photo-preview");if(!host)return;
 previewObjectUrls.forEach(url=>URL.revokeObjectURL(url));previewObjectUrls=[];
 const entries=[...currentImages.map(url=>({url,existing:true})),...pendingPhotoFiles.map(file=>{const url=URL.createObjectURL(file);previewObjectUrls.push(url);return {url,file};})];
 host.innerHTML=entries.map((item,index)=>'<span class="sm-photo-item"><img src="'+esc(item.url)+'" alt="Product photo '+(index+1)+'"><button type="button" data-remove-photo="'+index+'">Remove</button></span>').join("")||"No product photos selected.";
}
form.elements.product_photos?.addEventListener("change",async e=>{
 const files=Array.from(e.target.files||[]);e.target.value="";
 await addImageFiles(files,pendingPhotoFiles,8*1024*1024,"Product photos");
 previewImages();
});
async function uploadProductPhotos(files,existing=[]){
 const urls=[...existing];
 for(const file of files){
  const mime=imageMime(file),extension=(file.name.split(".").pop()||"img").toLowerCase();
  const path="products/"+crypto.randomUUID()+"."+extension;
  const result=await db.storage.from("shop-product-images").upload(path,file,{contentType:mime,upsert:false});
  if(result.error)throw result.error;
  urls.push(db.storage.from("shop-product-images").getPublicUrl(path).data.publicUrl);
 }
 return urls;
}
$("photo-preview").addEventListener("click",e=>{
 const b=e.target.closest("[data-remove-photo]");if(!b)return;
 const index=Number(b.dataset.removePhoto);
 if(index<currentImages.length)removedPhotoUrls.push(currentImages.splice(index,1)[0]);else pendingPhotoFiles.splice(index-currentImages.length,1);
 previewImages();
});
$("artwork-list").addEventListener("click",e=>{
 const existing=e.target.closest("[data-remove-artwork]"),pending=e.target.closest("[data-remove-pending-artwork]");
 if(existing){removedArtworkPaths.push(currentArtwork.splice(Number(existing.dataset.removeArtwork),1)[0]);showArtwork();}
 if(pending){pendingArtworkFiles.splice(Number(pending.dataset.removePendingArtwork),1);showArtwork();}
});

const withTimeout=(promise,message,ms=12000)=>Promise.race([promise,new Promise((_,reject)=>setTimeout(()=>reject(new Error(message)),ms))]);
async function load(){const {data:{session}}=await withTimeout(db.auth.getSession(),"Secure sign-in check timed out. Please reload the page and sign in again.");if(!session){location.replace("/app/");return;}const {data:allowed,error}=await withTimeout(db.rpc("shop_manager_access"),"Role verification timed out. Please reload and try again.");if(error)throw error;if(allowed!==true){note("Access denied. Shop management is restricted to active Admin and Chairman roles.","error");return;}$("manager").hidden=false;await refresh();}
async function refresh(){const {data,error}=await db.from("shop_products").select("*").order("created_at",{ascending:false});if(error)throw error;
$("products").innerHTML=data.length?data.map(p=>'<article class="sm-row"><div><strong>'+esc(p.name)+'</strong><div>'+esc(p.category)+' · '+esc(p.description)+' · '+money(p.price_kes)+' · Stock '+p.stock_quantity+' · Sizes '+esc((p.size_options||[]).join(', ')||'N/A')+' · Colours '+esc((p.color_options||[]).join(', ')||'N/A')+' · Personalisation '+(p.customization_enabled?'On · '+money(p.customization_fee_kes)+' per item':'Off')+' · '+(p.active?'Published':'Hidden')+'</div></div><div><button class="button button-dark" data-edit="'+p.id+'">Edit</button> <button class="button button-dark" data-toggle="'+p.id+'">'+(p.active?'Unpublish':'Publish')+'</button></div></article>').join(""):"No products yet.";
const stockSelect=$("stock-form")?.querySelector('select[name="product_id"]');if(stockSelect)stockSelect.innerHTML=data.map(p=>'<option value="'+p.id+'">'+esc(p.name)+' (stock '+p.stock_quantity+')</option>').join("");
const [moves,orders]=await Promise.all([
 db.from("shop_stock_movements").select("id,movement_type,quantity_change,quantity_before,quantity_after,reason,created_at,shop_products(name)").order("created_at",{ascending:false}).limit(100),
 db.from("shop_orders").select("id,order_number,customer_name,customer_email,customer_phone,fulfillment,delivery_details,amount_kes,status,created_at,shop_order_items(product_name,unit_price_kes,quantity,line_total_kes,selected_size,selected_color,custom_name,custom_number,customization_fee_kes),shop_payments(reference,status)").order("created_at",{ascending:false}).limit(100)
]);
if(moves.error)throw moves.error;if(orders.error)throw orders.error;
$("stock-history").innerHTML=moves.data.length?moves.data.map(m=>'<div class="sm-row"><div><strong>'+esc(m.shop_products?.name||"Product")+'</strong><div>'+esc(m.movement_type)+' · '+(m.quantity_change>0?'+':'')+m.quantity_change+' ('+m.quantity_before+' → '+m.quantity_after+') · '+esc(m.reason)+'</div></div><small>'+new Date(m.created_at).toLocaleString('en-KE')+'</small></div>').join(""):"No stock movements recorded.";
$("orders").innerHTML=orders.data.length?orders.data.map(o=>{const payment=Array.isArray(o.shop_payments)?o.shop_payments[0]:o.shop_payments;return '<article class="sm-card"><div class="sm-row"><div><strong>'+esc(o.order_number)+'</strong> · '+esc(o.status)+'<div>'+esc(o.customer_name)+' · '+esc(o.customer_phone)+' · '+esc(o.customer_email)+'</div><div>'+esc(o.fulfillment)+(o.delivery_details?' · '+esc(o.delivery_details):'')+' · '+money(o.amount_kes)+'</div><div>'+(o.shop_order_items||[]).map(i=>esc(i.product_name)+(i.selected_size?' · '+esc(i.selected_size):'')+(i.selected_color?' · '+esc(i.selected_color):'')+(i.custom_name?' · Name: '+esc(i.custom_name):'')+(i.custom_number?' · Number: '+esc(i.custom_number):'')+(Number(i.customization_fee_kes)>0?' · Personalisation '+money(i.customization_fee_kes)+' each':'')+' × '+i.quantity).join(', ')+'</div><small>Payment: '+esc(payment?.status||"not recorded")+' · '+esc(payment?.reference||"")+'</small></div>'+(o.status==="paid"?'<button class="button button-dark" data-fulfill="'+o.id+'">Mark fulfilled</button>':'')+'</div></article>';}).join(""):"No customer orders yet.";
await refreshDonations();
}
async function refreshDonations(){
 const {data,error}=await db.from("club_donations").select("id,donor_name,is_anonymous,donor_email,donor_phone,amount_kes,status,reference,created_at,verified_at").order("created_at",{ascending:false}).limit(100);
 if(error)throw error;
 const rows=data||[],total=rows.filter(d=>d.status==="success").reduce((sum,d)=>sum+Number(d.amount_kes),0);
 $("donation-total").innerHTML="<strong>Verified contributions</strong><strong>"+money(total)+"</strong>";
 $("donations").innerHTML=rows.length?rows.map(d=>'<article class="sm-row"><div><strong>'+esc(d.donor_name)+'</strong> · '+money(d.amount_kes)+'<div>'+esc(d.donor_phone)+' · '+esc(d.donor_email)+'</div><small>'+(d.is_anonymous?"Public display: Anonymous · ":"Public display: Named · ")+esc(d.reference)+' · '+esc(d.status)+'</small></div><small>'+new Date(d.created_at).toLocaleString("en-KE")+(d.verified_at?" · Verified "+new Date(d.verified_at).toLocaleString("en-KE"):"")+'</small></article>').join(""):"No contributions recorded yet.";
}
const apparelCategories=["Jerseys & Match Kits","Training Wear","Round Neck T-Shirts","Polo Collection"];
function suggestApparelSizes(){if(!form.elements.id.value&&apparelCategories.includes(form.elements.category.value)&&!form.elements.size_options.value.trim())form.elements.size_options.value="Small, Medium, Large, 2XL, 3XL";}
form.elements.category.addEventListener("change",suggestApparelSizes);suggestApparelSizes();
form.addEventListener("submit",async e=>{e.preventDefault();const fd=new FormData(form),id=fd.get("id"),opening=Number(fd.get("stock_quantity")||0),row={name:fd.get("name").trim(),category:fd.get("category"),price_kes:Number(fd.get("price_kes")),image_url:fd.get("image_url")||null,description:fd.get("description"),active:fd.get("active")==="on",size_options:String(fd.get("size_options")||"").split(",").map(v=>v.trim()).filter(Boolean),color_options:[...new Set(String(fd.get("color_options")||"").split(",").map(v=>v.trim()).filter(Boolean))],customization_enabled:fd.get("customization_enabled")==="on",customization_fee_kes:fd.get("customization_enabled")==="on"?Number(fd.get("customization_fee_kes")):null};try{if(row.customization_enabled&&(!Number.isFinite(row.customization_fee_kes)||row.customization_fee_kes<0||String(fd.get("customization_fee_kes")||"").trim()===""))throw new Error("Enter an approved personalisation charge for this product.");row.product_images=await uploadProductPhotos(pendingPhotoFiles,currentImages);row.product_artwork=await uploadProductArtwork(pendingArtworkFiles,currentArtwork);row.image_url=row.product_images[0]||null;let result;if(id){result=await db.from("shop_products").update(row).eq("id",id);}else{row.stock_quantity=opening;result=await db.from("shop_products").insert(row);}if(result.error)throw result.error;
if(removedPhotoUrls.length){const paths=removedPhotoUrls.map(url=>{const marker="/storage/v1/object/public/shop-product-images/";const at=url.indexOf(marker);return at>=0?decodeURIComponent(url.slice(at+marker.length)):null;}).filter(Boolean);if(paths.length)await db.storage.from("shop-product-images").remove(paths);}
if(removedArtworkPaths.length)await db.storage.from("shop-product-artwork").remove(removedArtworkPaths);
form.reset();form.elements.stock_quantity.disabled=false;currentImages=[];currentArtwork=[];pendingPhotoFiles=[];pendingArtworkFiles=[];removedPhotoUrls=[];removedArtworkPaths=[];previewImages();await showArtwork([]);note("Product saved with "+row.product_images.length+" photo(s) and "+row.product_artwork.length+" artwork file(s).","success");await refresh();}catch(err){note(err.message,"error");}});
$("stock-form").addEventListener("submit",async e=>{e.preventDefault();const fd=new FormData(e.currentTarget);try{const {error}=await db.rpc("shop_adjust_stock",{_product_id:fd.get("product_id"),_quantity_change:Number(fd.get("quantity_change")),_reason:fd.get("reason")});if(error)throw error;e.currentTarget.reset();note("Stock movement recorded.","success");await refresh();}catch(err){note(err.message,"error");}});
$("products").addEventListener("click",async e=>{const edit=e.target.closest("[data-edit]"),toggle=e.target.closest("[data-toggle]");try{if(edit){const {data,error}=await db.from("shop_products").select("*").eq("id",edit.dataset.edit).single();if(error)throw error;for(const [k,v] of Object.entries(data)){const field=form.elements[k];if(!field||k==="stock_quantity"||k==="product_images"||k==="product_artwork")continue;if(Array.isArray(v))field.value=v.join(", ");if(field.type==="checkbox")field.checked=!!v;else field.value=v??"";}currentImages=Array.isArray(data.product_images)?data.product_images:[];if(!currentImages.length&&data.image_url)currentImages=[data.image_url];currentArtwork=Array.isArray(data.product_artwork)?data.product_artwork:[];pendingPhotoFiles=[];pendingArtworkFiles=[];previewImages();await showArtwork(currentArtwork);form.elements.stock_quantity.disabled=true;form.scrollIntoView({behavior:"smooth"});}if(toggle){const {data,error}=await db.from("shop_products").select("active").eq("id",toggle.dataset.toggle).single();if(error)throw error;const update=await db.from("shop_products").update({active:!data.active}).eq("id",toggle.dataset.toggle);if(update.error)throw update.error;await refresh();}}catch(err){note(err.message,"error");}});
$("orders").addEventListener("click",async e=>{const b=e.target.closest("[data-fulfill]");if(!b)return;try{const {error}=await db.rpc("shop_mark_fulfilled",{_order_id:b.dataset.fulfill});if(error)throw error;note("Order marked fulfilled.","success");await refresh();}catch(err){note(err.message,"error");}});
$("clear").addEventListener("click",()=>{form.reset();suggestApparelSizes();currentImages=[];currentArtwork=[];pendingPhotoFiles=[];pendingArtworkFiles=[];removedPhotoUrls=[];removedArtworkPaths=[];previewImages();showArtwork([]);form.elements.stock_quantity.disabled=false;});$("signout").addEventListener("click",async()=>{await db.auth.signOut();location.replace("/app/");});previewImages();showArtwork([]);load().catch(e=>{console.error("Shop Manager failed to initialise:",e);note(e.message||"Shop Manager could not finish loading. Please reload and try again.","error");});

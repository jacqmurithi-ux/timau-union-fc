import {createClient} from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
const CONFIG=window.TIMAU_SUPABASE_CONFIG||{};
const db=createClient(CONFIG.url||"https://owvvimydkjsjlrmnzvdi.supabase.co",CONFIG.anonKey||"sb_publishable_fLCaYsS1Pbp1Kd9blLXHSA_s-_9NNtF",{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}}),$=id=>document.getElementById(id),form=$("product-form");
const note=(s,k="info")=>{$("notice").textContent=s;$("notice").dataset.kind=k;},esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=n=>"KSh "+Number(n).toLocaleString("en-KE",{minimumFractionDigits:2,maximumFractionDigits:2});
let currentImages=[];
let pendingPhotoFiles=[];
let previewObjectUrls=[];
let removedPhotoUrls=[];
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
form.addEventListener("submit",async e=>{e.preventDefault();const fd=new FormData(form),id=fd.get("id"),opening=Number(fd.get("stock_quantity")||0),row={name:fd.get("name").trim(),category:fd.get("category"),price_kes:Number(fd.get("price_kes")),image_url:fd.get("image_url")||null,description:fd.get("description"),active:fd.get("active")==="on",size_options:String(fd.get("size_options")||"").split(",").map(v=>v.trim()).filter(Boolean),color_options:[...new Set(String(fd.get("color_options")||"").split(",").map(v=>v.trim()).filter(Boolean))],customization_enabled:fd.get("customization_enabled")==="on",customization_fee_kes:fd.get("customization_enabled")==="on"?Number(fd.get("customization_fee_kes")):null};try{if(row.customization_enabled&&(!Number.isFinite(row.customization_fee_kes)||row.customization_fee_kes<0||String(fd.get("customization_fee_kes")||"").trim()===""))throw new Error("Enter an approved personalisation charge for this product.");row.product_images=await uploadProductPhotos(pendingPhotoFiles,currentImages);row.image_url=row.product_images[0]||null;let result;if(id){result=await db.from("shop_products").update(row).eq("id",id);}else{row.stock_quantity=opening;result=await db.from("shop_products").insert(row);}if(result.error)throw result.error;
if(removedPhotoUrls.length){const paths=removedPhotoUrls.map(url=>{const marker="/storage/v1/object/public/shop-product-images/";const at=url.indexOf(marker);return at>=0?decodeURIComponent(url.slice(at+marker.length)):null;}).filter(Boolean);if(paths.length)await db.storage.from("shop-product-images").remove(paths);}

form.reset();form.elements.stock_quantity.disabled=false;currentImages=[];pendingPhotoFiles=[];removedPhotoUrls=[];previewImages();note("Product saved with "+row.product_images.length+" photo(s).","success");await refresh();}catch(err){note(err.message,"error");}});
$("stock-form").addEventListener("submit",async e=>{e.preventDefault();const fd=new FormData(e.currentTarget);try{const {error}=await db.rpc("shop_adjust_stock",{_product_id:fd.get("product_id"),_quantity_change:Number(fd.get("quantity_change")),_reason:fd.get("reason")});if(error)throw error;e.currentTarget.reset();note("Stock movement recorded.","success");await refresh();}catch(err){note(err.message,"error");}});
$("products").addEventListener("click",async e=>{const edit=e.target.closest("[data-edit]"),toggle=e.target.closest("[data-toggle]");try{if(edit){const {data,error}=await db.from("shop_products").select("*").eq("id",edit.dataset.edit).single();if(error)throw error;for(const [k,v] of Object.entries(data)){const field=form.elements[k];if(!field||k==="stock_quantity"||k==="product_images")continue;if(Array.isArray(v))field.value=v.join(", ");if(field.type==="checkbox")field.checked=!!v;else field.value=v??"";}currentImages=Array.isArray(data.product_images)?data.product_images:[];if(!currentImages.length&&data.image_url)currentImages=[data.image_url];pendingPhotoFiles=[];pendingArtworkFiles=[];previewImages();form.elements.stock_quantity.disabled=true;form.scrollIntoView({behavior:"smooth"});}if(toggle){const {data,error}=await db.from("shop_products").select("active").eq("id",toggle.dataset.toggle).single();if(error)throw error;const update=await db.from("shop_products").update({active:!data.active}).eq("id",toggle.dataset.toggle);if(update.error)throw update.error;await refresh();}}catch(err){note(err.message,"error");}});
$("orders").addEventListener("click",async e=>{const b=e.target.closest("[data-fulfill]");if(!b)return;try{const {error}=await db.rpc("shop_mark_fulfilled",{_order_id:b.dataset.fulfill});if(error)throw error;note("Order marked fulfilled.","success");await refresh();}catch(err){note(err.message,"error");}});
$("clear").addEventListener("click",()=>{form.reset();suggestApparelSizes();currentImages=[];currentArtwork=[];pendingPhotoFiles=[];pendingArtworkFiles=[];removedPhotoUrls=[];removedArtworkPaths=[];previewImages();showArtwork([]);form.elements.stock_quantity.disabled=false;});$("signout").addEventListener("click",async()=>{await db.auth.signOut();location.replace("/app/");});previewImages();showArtwork([]);load().catch(e=>{console.error("Shop Manager failed to initialise:",e);note(e.message||"Shop Manager could not finish loading. Please reload and try again.","error");});

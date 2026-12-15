import {createClient} from "https://esm.sh/@supabase/supabase-js@2";
const CONFIG=window.TIMAU_SUPABASE_CONFIG||{};
const db=createClient(CONFIG.url||"https://owvvimydkjsjlrmnzvdi.supabase.co",CONFIG.anonKey||"sb_publishable_fLCaYsS1Pbp1Kd9blLXHSA_s-_9NNtF",{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}}),$=id=>document.getElementById(id),form=$("product-form");
const note=(s,k="info")=>{$("notice").textContent=s;$("notice").dataset.kind=k;},withTimeout=async(promise,label,ms=12000)=>{let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(label+" timed out after "+Math.round(ms/1000)+" seconds. Check your connection and retry.")),ms);})]);}finally{clearTimeout(timer);}},esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=n=>"KSh "+Number(n).toLocaleString("en-KE",{minimumFractionDigits:2,maximumFractionDigits:2});
async function compressUploadImage(file,{maxDimension=1800,quality=.84}={}){
 if(!file||!file.type.startsWith("image/"))throw new Error("Choose a valid image file.");
 if(file.size>15*1024*1024)throw new Error("Image must be 15 MB or smaller.");
 const url=URL.createObjectURL(file);
 try{
  const img=await new Promise((resolve,reject)=>{const el=new Image();el.onload=()=>resolve(el);el.onerror=()=>reject(new Error("Image could not be decoded. Please use JPG, PNG or WebP."));el.src=url;});
  const scale=Math.min(1,maxDimension/Math.max(img.naturalWidth,img.naturalHeight));
  const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
  const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Image compression is unavailable in this browser.");
  ctx.drawImage(img,0,0,canvas.width,canvas.height);
  const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("Image compression failed.")),"image/webp",quality));
  if(blob.size>=file.size&&scale===1&&file.type==="image/webp")return file;
  return new File([blob],(file.name.replace(/\\.[^.]+$/,"")||"image")+".webp",{type:"image/webp",lastModified:Date.now()});
 }finally{URL.revokeObjectURL(url)}
}
let currentImages=[];
let heroCollageId=null,heroCollageItems=[],heroCollagePreviewUrls=[];
const heroForm=$("hero-collage-form"),heroFileInput=$("hero-collage-files");
function heroStatus(message,error=false){$("hero-collage-status").textContent=message;$("hero-collage-status").dataset.kind=error?"error":"success";}
function renderHeroCollagePreview(){
 heroCollagePreviewUrls.forEach(url=>URL.revokeObjectURL(url));heroCollagePreviewUrls=[];
 const host=$("hero-collage-preview");if(!host)return;
 const entries=heroCollageItems.map(entry=>{if(entry.type==="saved")return {url:entry.item.url,label:entry.item.alt||"Campaign image",alt:entry.item.alt||""};const url=URL.createObjectURL(entry.item);heroCollagePreviewUrls.push(url);return {url,label:entry.item.name,alt:entry.alt||""};});
 host.innerHTML=entries.map((item,index)=>'<span class="sm-photo-item sm-collage-tile" draggable="true" data-collage-index="'+index+'"><img src="'+esc(item.url)+'" alt="'+esc(item.label)+'"><small>'+(index===0?"Main image":"Image "+(index+1))+'</small><label class="sm-collage-alt">Image description (alt text)<input type="text" maxlength="240" data-collage-alt="'+index+'" value="'+esc(item.alt)+'" placeholder="Describe what is visible in this image"></label><button type="button" data-collage-remove="'+index+'">Remove</button></span>').join("")||"<small>No campaign images selected yet.</small>";
}
async function loadHeroCollage(){
 const {data,error}=await db.from("shop_hero_collages").select("*").order("updated_at",{ascending:false}).limit(1);
 if(error)throw error;const row=data?.[0];if(!row){renderHeroCollagePreview();return;}
 heroCollageId=row.id;heroCollageItems=(Array.isArray(row.images)?row.images:[]).map(item=>({type:"saved",item}));
 for(const key of ["eyebrow","headline","description","button_label"])if(row[key]!=null)heroForm.elements[key].value=row[key];
 heroForm.elements.active.checked=!!row.active;renderHeroCollagePreview();
}
heroFileInput.addEventListener("change",e=>{
 const files=[...e.target.files],accepted=files.filter(f=>/^image\/(jpeg|png|webp|avif)$/.test(f.type)&&f.size>0&&f.size<=8*1024*1024);
 if(accepted.length!==files.length)heroStatus("Some files skipped. Use JPG, PNG, WebP or AVIF up to 8 MB each.",true);
 const available=Math.max(0,6-heroCollageItems.length);
 heroCollageItems.push(...accepted.slice(0,available).map(item=>({type:"pending",item,alt:""})));
 if(accepted.length>available)heroStatus("Only 6 images can be used.",true);
 e.target.value="";renderHeroCollagePreview();
});
$("hero-collage-preview").addEventListener("input",e=>{
 const field=e.target.closest("[data-collage-alt]");if(!field)return;
 const entry=heroCollageItems[Number(field.dataset.collageAlt)];if(!entry)return;
 if(entry.type==="saved")entry.item={...entry.item,alt:field.value};else entry.alt=field.value;
});
$("hero-collage-preview").addEventListener("click",e=>{
 const b=e.target.closest("[data-collage-remove]");if(!b)return;
 heroCollageItems.splice(Number(b.dataset.collageRemove),1);renderHeroCollagePreview();
});
let heroDragIndex=null;
$("hero-collage-preview").addEventListener("dragstart",e=>{const tile=e.target.closest("[data-collage-index]");if(tile)heroDragIndex=Number(tile.dataset.collageIndex);});
$("hero-collage-preview").addEventListener("dragover",e=>{if(e.target.closest("[data-collage-index]"))e.preventDefault();});
$("hero-collage-preview").addEventListener("drop",e=>{
 const tile=e.target.closest("[data-collage-index]");if(!tile||heroDragIndex===null)return;e.preventDefault();
 const [moved]=heroCollageItems.splice(heroDragIndex,1);heroCollageItems.splice(Number(tile.dataset.collageIndex),0,moved);heroDragIndex=null;renderHeroCollagePreview();
});
heroForm.addEventListener("submit",async e=>{
 e.preventDefault();const button=heroForm.querySelector('[type="submit"]');button.disabled=true;button.textContent="Saving collage…";const uploaded=[];
 try{
  const images=[];
  for(const entry of heroCollageItems){
   if(entry.type==="saved"){const alt=String(entry.item.alt||"").trim();if(alt.length<8)throw new Error("Add a clear image description for every collage photo before saving.");images.push({...entry.item,alt});continue;}
   const file=entry.item,alt=String(entry.alt||"").trim();if(alt.length<8)throw new Error("Add a clear image description for every collage photo before saving.");const ext=file.name.split(".").pop().toLowerCase().replace(/[^a-z0-9]/g,"")||"jpg",path="shop-hero/"+crypto.randomUUID()+"."+ext;
   const {error}=await db.storage.from("shop-product-images").upload(path,file,{contentType:file.type,upsert:false,cacheControl:"3600"});
   if(error)throw error;uploaded.push(path);
   const {data}=db.storage.from("shop-product-images").getPublicUrl(path);images.push({url:data.publicUrl,alt});
  }
  if(!images.length)throw new Error("Upload at least one campaign image.");
  const fd=new FormData(heroForm),row={eyebrow:String(fd.get("eyebrow")).trim(),headline:String(fd.get("headline")).trim(),description:String(fd.get("description")).trim(),button_label:String(fd.get("button_label")).trim(),images,active:fd.get("active")==="on",updated_at:new Date().toISOString()};
  if(!row.eyebrow||!row.headline||!row.button_label)throw new Error("Complete the campaign eyebrow, headline and button label.");
  let result;
  if(heroCollageId)result=await db.from("shop_hero_collages").update(row).eq("id",heroCollageId);
  else{const user=(await db.auth.getUser()).data.user;row.created_by=user?.id;row.updated_by=user?.id;result=await db.from("shop_hero_collages").insert(row).select("id").single();if(!result.error)heroCollageId=result.data.id;}
  if(result.error)throw result.error;
  heroCollageItems=images.map(item=>({type:"saved",item}));renderHeroCollagePreview();
  heroStatus(row.active?"Hero collage saved and published.":"Hero collage saved as a draft. Enable publishing to show it.");
 }catch(error){if(uploaded.length)await db.storage.from("shop-product-images").remove(uploaded);heroStatus(error.message||"Could not save collage.",true);}
 finally{button.disabled=false;button.textContent="Save hero collage";}
});
$("hero-collage-clear").addEventListener("click",()=>{heroCollageItems=heroCollageItems.filter(entry=>entry.type==="saved");renderHeroCollagePreview();heroStatus("New unsaved uploads cleared. Saved images are unchanged.");});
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
function addCollection(name,select=true){
 const value=String(name||'').trim();
 if(!value||value.length>80)return false;
 const selectEl=form.elements.category;
 const existing=[...selectEl.options].find(o=>o.value.toLowerCase()===value.toLowerCase());
 if(existing){if(select)selectEl.value=existing.value;return true;}
 const option=document.createElement('option');option.value=value;option.textContent=value;
 const other=[...selectEl.options].find(o=>o.value==='Other');
 selectEl.insertBefore(option,other||null);
 if(select)selectEl.value=value;
 return true;
}
const apparelCategories=["Jerseys & Match Kits","Training Wear","Round Neck T-Shirts","Polo Collection","Girls Club","Mountain Heritage"];
function suggestApparelSizes(){if(!form.elements.id.value&&apparelCategories.includes(form.elements.category.value)&&!form.elements.size_options.value.trim())form.elements.size_options.value="Small, Medium, Large, 2XL, 3XL";}

const photoInput=form.elements.product_photos;
function previewImages(){
 previewObjectUrls.forEach(url=>URL.revokeObjectURL(url));previewObjectUrls=[];
 const host=$("photo-preview");if(!host)return;
 const entries=[...currentImages.map((url,index)=>({url,index,existing:true})),...pendingPhotoFiles.map((file,index)=>{const url=URL.createObjectURL(file);previewObjectUrls.push(url);return {url,index,existing:false};})];
 host.innerHTML=entries.map(item=>'<span class="sm-photo-item"><img src="'+esc(item.url)+'" alt="Product photo preview"><button type="button" data-remove-photo="'+(item.existing?'existing':'pending')+'" data-index="'+item.index+'">Remove</button></span>').join("")||"<small>No product photos selected.</small>";
}
async function uploadProductPhotos(files,existing){
 const uploaded=[],urls=[...existing];
 try{
  for(const file of files){
   const mime=imageMime(file);if(!mime)throw new Error("Unsupported product photo: "+file.name);
   const extension=(file.name.split(".").pop()||"jpg").toLowerCase().replace(/[^a-z0-9]/g,"")||"jpg";
   const path=crypto.randomUUID()+"."+extension;
   const {error}=await db.storage.from("shop-product-images").upload(path,file,{contentType:mime,upsert:false,cacheControl:"3600"});
   if(error)throw error;
   uploaded.push(path);
   const {data}=db.storage.from("shop-product-images").getPublicUrl(path);
   if(!data?.publicUrl)throw new Error("Could not create a public URL for an uploaded product photo.");
   urls.push(data.publicUrl);
  }
  return urls;
 }catch(error){if(uploaded.length)await db.storage.from("shop-product-images").remove(uploaded);throw error;}
}
photoInput?.addEventListener("change",async e=>{await addImageFiles([...e.target.files],pendingPhotoFiles,8*1024*1024,"Product photos");e.target.value="";previewImages();});
$("photo-preview").addEventListener("click",e=>{
 const b=e.target.closest("[data-remove-photo]");if(!b)return;
 const index=Number(b.dataset.index);
 if(b.dataset.removePhoto==="existing"){const [url]=currentImages.splice(index,1);if(url)removedPhotoUrls.push(url);}
 else pendingPhotoFiles.splice(index,1);
 previewImages();
});
async function loadVariants(){
 const {data:rows,error}=await db.from("shop_product_variants").select("id,product_id,size,color,sku,stock_quantity,active,shop_products(name)").order("created_at",{ascending:false}).limit(500);
 if(error)throw error;
 const host=$("variant-list");
 host.innerHTML=(rows||[]).map(v=>'<article class="sm-row"><div><strong>'+esc(v.shop_products?.name||"Product")+'</strong> · '+esc(v.size||"One size")+' / '+esc(v.color||"Any colour")+'<div>SKU: '+esc(v.sku||"—")+' · Available: <strong>'+Number(v.stock_quantity)+'</strong> · '+(v.active?"Active":"Inactive")+'</div></div><div><input aria-label="Quantity change" type="number" step="1" min="-10000" max="10000" data-variant-change="'+v.id+'" placeholder="+ / − quantity" style="width:130px"><input aria-label="Reason" type="text" maxlength="500" data-variant-reason="'+v.id+'" placeholder="Reason" style="width:180px"><button type="button" data-variant-adjust="'+v.id+'">Adjust</button></div></article>').join("")||"No variants allocated yet.";
}
$("variant-form").addEventListener("submit",async e=>{
 e.preventDefault();const fd=new FormData(e.currentTarget),productId=String(fd.get("product_id")||""),size=String(fd.get("size")||"").trim(),color=String(fd.get("color")||"").trim(),quantity=Number(fd.get("stock_quantity")||0);
 try{
  const {data:product,error}=await db.from("shop_products").select("size_options,color_options").eq("id",productId).single();if(error)throw error;
  if(!product.size_options?.includes(size)&&!product.color_options?.includes(color))throw new Error("Enter a size or colour configured on this product.");
  if(product.size_options?.length&&!product.size_options.includes(size))throw new Error("Choose a size from the product's configured size options.");
  if(product.color_options?.length&&!product.color_options.includes(color))throw new Error("Choose a colour from the product's configured colour options.");
  const {error:insertError}=await db.from("shop_product_variants").insert({product_id:productId,size,color,sku:String(fd.get("sku")||"").trim()||null,stock_quantity:quantity,active:true});
  if(insertError)throw insertError;
  e.currentTarget.reset();note("Variant created. Opening allocation recorded; aggregate product stock remains unchanged.","success");await refresh();
 }catch(err){note(err.message,"error");}
});
$("variant-list").addEventListener("click",async e=>{
 const b=e.target.closest("[data-variant-adjust]");if(!b)return;
 const id=b.dataset.variantAdjust,quantity=Number($("[data-variant-change='"+id+"']")?.value),reason=$("[data-variant-reason='"+id+"']")?.value.trim();
 try{if(!Number.isInteger(quantity)||quantity===0)throw new Error("Enter a non-zero whole-number stock change.");if(!reason)throw new Error("Enter a reason for the adjustment.");
  const {error}=await db.rpc("shop_adjust_variant_stock",{_variant_id:id,_quantity_change:quantity,_reason:reason});if(error)throw error;
  note("Variant stock adjusted and movement recorded.","success");await refresh();
 }catch(err){note(err.message,"error");}
});
async function refresh(){
 const {data:products,error}=await db.from("shop_products").select("*").order("created_at",{ascending:false}).limit(200);
 if(error)throw error;
 const rows=products||[];
 $("products").innerHTML=rows.length?rows.map(p=>'<article class="sm-row"><div><strong>'+esc(p.name)+'</strong> · '+money(p.price_kes)+'<div>'+esc(p.category)+' · Stock: '+Number(p.stock_quantity||0)+' · '+(p.active?"Published":"Unpublished")+'</div><small>Sizes: '+esc((p.size_options||[]).join(", ")||"Not applicable")+' · Colours: '+esc((p.color_options||[]).join(", ")||"Not applicable")+'</small></div><div><button type="button" data-edit="'+p.id+'">Edit</button> <button type="button" data-toggle="'+p.id+'">'+(p.active?"Unpublish":"Publish")+'</button></div></article>').join(""):"No products in the catalogue.";
 $("stock-form").elements.product_id.innerHTML=rows.map(p=>'<option value="'+p.id+'">'+esc(p.name)+' (stock '+Number(p.stock_quantity||0)+')</option>').join("");
 $("variant-form").elements.product_id.innerHTML=rows.map(p=>'<option value="'+p.id+'">'+esc(p.name)+'</option>').join("");
 const {data:orders,error:orderError}=await db.from("shop_orders").select("*").order("created_at",{ascending:false}).limit(100);
 if(orderError)throw orderError;
 const orderRows=orders||[],ids=orderRows.map(o=>o.id);
 let items=[],payments=[];
 if(ids.length){
  const [ir,pr]=await Promise.all([
   db.from("shop_order_items").select("*").in("order_id",ids),
   db.from("shop_payments").select("order_id,reference,amount_kes,status,verified_at").in("order_id",ids)
  ]);
  if(ir.error)throw ir.error;if(pr.error)throw pr.error;items=ir.data||[];payments=pr.data||[];
 }
 $("orders").innerHTML=orderRows.length?orderRows.map(o=>{
  const lines=items.filter(i=>i.order_id===o.id).map(i=>esc(i.product_name)+" × "+i.quantity+(i.selected_size?" · "+esc(i.selected_size):"")+(i.selected_color?" · "+esc(i.selected_color):"")).join("<br>");
  const payment=payments.find(p=>p.order_id===o.id);
  const stage=o.fulfillment_status|| (o.status==="fulfilled"?"completed":"awaiting_processing");
  const labels={awaiting_processing:"Awaiting processing",processing:"Processing",ready_for_pickup:"Ready for pickup",dispatched:"Dispatched",completed:"Completed"};
  const next=stage==="awaiting_processing"?"processing":stage==="processing"?(o.fulfillment==="pickup"?"ready_for_pickup":"dispatched"):(stage==="ready_for_pickup"||stage==="dispatched"?"completed":null);
  const nextLabel={processing:"Start processing",ready_for_pickup:"Mark ready for pickup",dispatched:"Mark dispatched",completed:"Confirm received / completed"};
  return '<article class="sm-row"><div><strong>'+esc(o.order_number||o.id)+'</strong> · '+money(o.amount_kes)+'<div>'+esc(o.customer_name)+' · '+esc(o.customer_phone)+' · '+esc(o.customer_email)+'</div><small>'+lines+'</small><div><small>Payment: '+esc(payment?.status||"Not recorded")+' · Order: '+esc(o.status)+'</small></div><div><strong>Fulfilment: '+esc(labels[stage]||stage)+'</strong> · '+(o.fulfillment==="pickup"?"Pickup at MJ TEES":"Delivery")+'</div>'+(o.estimated_ready_date?'<div><strong>Estimated '+(o.fulfillment==="pickup"?"ready for pickup":"dispatch")+':</strong> '+new Date(o.estimated_ready_date+"T12:00:00").toLocaleDateString("en-KE",{day:"numeric",month:"long",year:"numeric"})+'</div>':"")+(o.estimated_delivery_from&&o.estimated_delivery_to?'<div><strong>Estimated delivery window:</strong> '+new Date(o.estimated_delivery_from+"T12:00:00").toLocaleDateString("en-KE",{day:"numeric",month:"short"})+' – '+new Date(o.estimated_delivery_to+"T12:00:00").toLocaleDateString("en-KE",{day:"numeric",month:"short",year:"numeric"})+'</div>':"")+'</div><div><small>'+new Date(o.created_at).toLocaleString("en-KE")+'</small>'+(payment?.status==="success"&&next?'<br><button type="button" data-fulfillment-order="'+o.id+'" data-fulfillment-status="'+next+'">'+nextLabel[next]+'</button>':"")+'</div></article>';
 }).join(""):"No customer orders recorded yet.";
 const {data:movements,error:movementError}=await db.from("shop_stock_movements").select("*,shop_products(name)").order("created_at",{ascending:false}).limit(100);
 if(movementError)throw movementError;
 $("stock-history").innerHTML=(movements||[]).map(m=>'<article class="sm-row"><div><strong>'+esc(m.shop_products?.name||"Product")+'</strong> · '+esc(m.movement_type)+' · '+(m.quantity_change>0?"+":"")+m.quantity_change+' ('+m.quantity_before+' → '+m.quantity_after+')<div>'+esc(m.reason)+'</div></div><small>'+new Date(m.created_at).toLocaleString("en-KE")+'</small></article>').join("")||"No stock movements recorded.";
 await loadVariants();
}
async function load(){
 const {data:{session},error:sessionError}=await withTimeout(db.auth.getSession(),"Supabase sign-in session check");if(sessionError)throw sessionError;
 if(!session){note("Please sign in with an active Admin or Chairman account.","error");return;}
 const {data:allowed,error}=await withTimeout(db.rpc("shop_manager_access"),"Admin/Chairman access verification");if(error)throw error;
 if(allowed!==true){note("Access denied. Only active Admin and Chairman roles can manage the shop.","error");return;}
 $("manager").hidden=false;note("Shop Manager ready.","success");
 await refresh();await refreshDonations();await loadHeroCollage();
}

$("add-category").addEventListener("click",()=>{
 const input=form.elements.new_category;
 const value=input.value.trim();
 if(!value){note("Enter a collection name first.","error");input.focus();return;}
 if(!addCollection(value)){note("Collection names must be between 1 and 80 characters.","error");return;}
 input.value="";
 note("Collection added. It is selected for this product. Save the product to use it in the shop.","success");
});
form.elements.new_category.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();$("add-category").click();}});
form.elements.category.addEventListener("change",suggestApparelSizes);suggestApparelSizes();
form.addEventListener("submit",async e=>{e.preventDefault();const fd=new FormData(form),id=fd.get("id"),opening=Number(fd.get("stock_quantity")||0),row={name:fd.get("name").trim(),category:fd.get("category"),price_kes:Number(fd.get("price_kes")),image_url:fd.get("image_url")||null,description:fd.get("description"),active:fd.get("active")==="on",size_options:String(fd.get("size_options")||"").split(",").map(v=>v.trim()).filter(Boolean),color_options:[...new Set(String(fd.get("color_options")||"").split(",").map(v=>v.trim()).filter(Boolean))],customization_enabled:fd.get("customization_enabled")==="on",customization_fee_kes:fd.get("customization_enabled")==="on"?Number(fd.get("customization_fee_kes")):null};try{if(row.customization_enabled&&(!Number.isFinite(row.customization_fee_kes)||row.customization_fee_kes<0||String(fd.get("customization_fee_kes")||"").trim()===""))throw new Error("Enter an approved personalisation charge for this product.");row.product_images=await uploadProductPhotos(pendingPhotoFiles,currentImages);row.image_url=row.product_images[0]||null;let result;if(id){result=await db.from("shop_products").update(row).eq("id",id);}else{row.stock_quantity=opening;result=await db.from("shop_products").insert(row);}if(result.error)throw result.error;
if(removedPhotoUrls.length){const paths=removedPhotoUrls.map(url=>{const marker="/storage/v1/object/public/shop-product-images/";const at=url.indexOf(marker);return at>=0?decodeURIComponent(url.slice(at+marker.length)):null;}).filter(Boolean);if(paths.length)await db.storage.from("shop-product-images").remove(paths);}

form.reset();form.elements.stock_quantity.disabled=false;currentImages=[];pendingPhotoFiles=[];removedPhotoUrls=[];previewImages();note("Product saved with "+row.product_images.length+" photo(s).","success");await refresh();}catch(err){note(err.message,"error");}});
$("stock-form").addEventListener("submit",async e=>{e.preventDefault();const fd=new FormData(e.currentTarget);try{const {error}=await db.rpc("shop_adjust_stock",{_product_id:fd.get("product_id"),_quantity_change:Number(fd.get("quantity_change")),_reason:fd.get("reason")});if(error)throw error;e.currentTarget.reset();note("Stock movement recorded.","success");await refresh();}catch(err){note(err.message,"error");}});
$("products").addEventListener("click",async e=>{const edit=e.target.closest("[data-edit]"),toggle=e.target.closest("[data-toggle]");try{if(edit){const {data,error}=await db.from("shop_products").select("*").eq("id",edit.dataset.edit).single();if(error)throw error;if(data.category)addCollection(data.category,false);for(const [k,v] of Object.entries(data)){const field=form.elements[k];if(!field||k==="stock_quantity"||k==="product_images")continue;if(Array.isArray(v))field.value=v.join(", ");if(field.type==="checkbox")field.checked=!!v;else field.value=v??"";}currentImages=Array.isArray(data.product_images)?data.product_images:[];if(!currentImages.length&&data.image_url)currentImages=[data.image_url];pendingPhotoFiles=[];previewImages();form.elements.stock_quantity.disabled=true;form.scrollIntoView({behavior:"smooth"});}if(toggle){const {data,error}=await db.from("shop_products").select("active").eq("id",toggle.dataset.toggle).single();if(error)throw error;const update=await db.from("shop_products").update({active:!data.active}).eq("id",toggle.dataset.toggle);if(update.error)throw update.error;await refresh();}}catch(err){note(err.message,"error");}});
$("orders").addEventListener("click",async e=>{const b=e.target.closest("[data-fulfillment-order]");if(!b)return;const label=b.textContent;b.disabled=true;b.textContent="Updating…";try{const {error}=await db.rpc("shop_update_fulfillment",{_order_id:b.dataset.fulfillmentOrder,_new_status:b.dataset.fulfillmentStatus,_note:"Updated in Shop Manager"});if(error)throw error;note("Order fulfilment updated to "+b.dataset.fulfillmentStatus.replaceAll("_"," ")+".","success");await refresh();}catch(err){b.disabled=false;b.textContent=label;note(err.message,"error");}});
$("clear").addEventListener("click",()=>{form.reset();form.elements.new_category.value="";suggestApparelSizes();currentImages=[];pendingPhotoFiles=[];removedPhotoUrls=[];previewImages();form.elements.stock_quantity.disabled=false;});$("signout").addEventListener("click",async()=>{await db.auth.signOut();location.replace("/app/");});previewImages();load().catch(e=>{console.error("Shop Manager failed to initialise:",e);note(e.message||"Shop Manager could not finish loading. Please reload and try again.","error");});

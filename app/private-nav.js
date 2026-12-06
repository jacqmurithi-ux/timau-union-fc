import {createClient} from "https://esm.sh/@supabase/supabase-js@2";
import {PAGE_ACCESS,PAGE_HOME,PAGE_LABELS,ROLE_LABELS,SECTION_ACCESS,SECTION_LABELS} from "./role-navigation.js?v=role-nav-20261206-2";

const db=createClient("https://owvvimydkjsjlrmnzvdi.supabase.co","sb_publishable_fLCaYsS1Pbp1Kd9blLXHSA_s-_9NNtF",{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const $=s=>document.querySelector(s);
// Resilient private-workspace sign-out and sponsor-links navigation.
let signOutInProgress=false;
const authSignOut=async()=>{
 if(signOutInProgress)return;
 signOutInProgress=true;
 const buttons=[...document.querySelectorAll("#signout,#sign-out")];
 buttons.forEach(b=>{b.disabled=true;b.textContent="Signing out…";});
 try{
  const {error}=await db.auth.signOut({scope:"local"});
  if(error)throw error;
 }catch(error){
  console.error("Supabase sign-out failed; clearing this browser's local club session.",error);
 }finally{
  // Remove only this Supabase project's persisted auth session as a fallback.
  try{
   for(const storage of [window.localStorage,window.sessionStorage]){
    for(let i=storage.length-1;i>=0;i--){
     const key=storage.key(i);
     if(key&&key.startsWith("sb-owvvimydkjsjlrmnzvdi-auth-token"))storage.removeItem(key);
    }
   }
  }catch(error){console.error("Could not clear persisted session storage.",error);}
  location.replace("/app/?signedout=1");
 }
};
document.addEventListener("click",e=>{const sign=e.target.closest("#signout,#sign-out");if(sign){e.preventDefault();e.stopImmediatePropagation();authSignOut();return;}const a=e.target.closest("a");if(a&&(a.textContent||"").trim().startsWith("Sponsor account links")){e.preventDefault();location.assign("/app/sponsor-links/");}},true);
document.addEventListener("DOMContentLoaded",()=>{for(const a of document.querySelectorAll("a")){if((a.textContent||"").trim().startsWith("Sponsor account links")){a.href="/app/sponsor-links/";a.textContent="Sponsor account links";}}});
const roleSet=roles=>new Set(Array.isArray(roles)?roles:[]);
const routePages=new Set([...Object.keys(PAGE_ACCESS),"news.html"]);
const currentPage=()=>{
 const part=location.pathname.split("/").filter(Boolean).pop()||"index.html";
 if(part==="app")return "index.html";
 if(part.endsWith(".html"))return part;
 const candidate=part+".html";
 return routePages.has(candidate)?candidate:"index.html";
};
const routeFor=page=>page==="index.html"?"/app/":page==="news.html"?"/app/news.html":"/app/"+page.replace(/\.html$/,"")+"/";
const readableRole=role=>ROLE_LABELS[role]||String(role||"").replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase());
const roleNames=roles=>[...roles].map(readableRole);
function seedLocalTabs(){
 const page=currentPage();
 const spec={
  "workspace.html":{selector:".ws-tabs",attribute:"type"},
  "coach.html":{selector:".coach-tabs",attribute:"section"},
  "treasurer.html":{selector:".tw-tabs",attribute:"tab"},
  "secretary.html":{selector:".sec-tabs",attribute:"secretary"},
  "media.html":{selector:".media-tabs",attribute:"tab"},
  "social-stats.html":{selector:".ss-tabs",attribute:"tab"}
 }[page];
 if(!spec)return;
 const nav=$(spec.selector),labels=SECTION_LABELS[page];
 if(!nav||!labels||nav.dataset.centralizedTabs==="true")return;
 nav.replaceChildren();
 for(const [key,label] of Object.entries(labels)){
  const button=document.createElement("button");
  button.type="button";button.className="button button-dark";button.textContent=label;button.dataset[spec.attribute==="secretary"?(["player","fixture","news","sponsor","activity"].includes(key)?"legacyType":"section"):spec.attribute]=key;
  button.setAttribute("aria-pressed","false");
  nav.append(button);
 }
 nav.dataset.centralizedTabs="true";
}
seedLocalTabs();
const isAllowed=(allowed,roles)=>allowed.some(role=>roles.has(role));
function homeFor(roles){
 const entry=PAGE_HOME.find(item=>isAllowed(item.roles,roles));
 return entry?.page||"index.html";
}
function addStyle(){
 if($("#private-nav-styles"))return;
 const style=document.createElement("style");
 style.id="private-nav-styles";
 style.textContent=`
 /* Keep every authenticated portal screen centred and comfortably readable on wide displays. */
 .site-header .container{width:calc(100% - 2rem);max-width:1180px;margin-inline:auto}
 body>main#main{width:calc(100% - 2rem);max-width:1180px;margin-inline:auto}
 body>main#main>.container{width:100%;max-width:100%;margin-inline:auto}
 body>main#main>.ws,body>main#main>.tw,body>main#main>.sec{width:100%;max-width:1180px;margin-inline:auto}
 body>main#main .ws-grid,body>main#main .tw-grid,body>main#main .sec-grid{min-width:0}
 body>main#main .ws-panel,body>main#main .tw-panel,body>main#main .sec-panel{min-width:0}
 @media(min-width:1200px){body>main#main{padding-left:clamp(1rem,2vw,1.5rem);padding-right:clamp(1rem,2vw,1.5rem)}}
 .site-header .header-inner{display:flex;align-items:center;justify-content:space-between;gap:.65rem;min-height:68px;flex-wrap:nowrap}
 .site-header .brand{display:flex;align-items:center;gap:.55rem;min-width:0;flex:1 1 auto}
 .site-header .brand-mark{width:40px;height:40px;flex:0 0 40px}
 .site-header .brand-copy{min-width:0}
 .site-header .brand-copy strong{display:block;white-space:nowrap;font-size:clamp(.78rem,3.6vw,.95rem);letter-spacing:0}
 .site-header .brand-copy small{display:none!important}
 .site-header .access-actions,.site-header .header-actions{display:flex;align-items:center;justify-content:flex-end;gap:0;flex:0 0 auto;min-width:0}
 .site-header .access-actions>a,.site-header .header-actions>a{display:none!important}
 .site-header #signout,.site-header #sign-out{flex:0 0 auto;min-height:40px;padding:.5rem .7rem;white-space:nowrap;font-size:.88rem}
 .private-workspace-tabs{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem;margin:0 auto 1.15rem;padding:.2rem 0 .85rem;width:100%;max-width:1200px}
 .private-workspace-tabs a,.private-workspace-tabs button{display:inline-flex;align-items:center;justify-content:center;min-height:42px;padding:.55rem .85rem;border:1px solid #171717;border-radius:8px;background:#171717;color:#fff;font:inherit;font-size:.9rem;font-weight:750;line-height:1.2;text-align:center;text-decoration:none;cursor:pointer;white-space:normal}
 .private-workspace-tabs a:hover,.private-workspace-tabs button:hover{background:#c8102e!important;border-color:#c8102e!important;color:#fff!important}
 .private-workspace-tabs a[aria-current=page],.private-workspace-tabs button[aria-pressed=true],.private-workspace-tabs button[aria-selected=true]{background:#c8102e!important;border-color:#c8102e!important;color:#fff!important}
 .private-workspace-tabs a:focus-visible,.private-workspace-tabs button:focus-visible,main button.button:focus-visible{outline:3px solid #c8102e;outline-offset:2px}
 .private-workspace-tabs [data-nav-type].ws-hidden,.private-workspace-tabs [hidden]{display:none!important}
 .private-workspace-tabs .ws-tabs,.private-workspace-tabs .coach-tabs,.private-workspace-tabs .tw-tabs,.private-workspace-tabs .sec-tabs,.private-workspace-tabs .media-tabs,.private-workspace-tabs .sl-tabs,.private-workspace-tabs .sp-tabs,.private-workspace-tabs .ss-tabs{display:contents!important;margin:0!important;padding:0!important;width:auto!important;max-width:none!important}
 /* Shared action-button system across every authenticated workspace. */
 main button.button{min-height:42px;padding:.55rem .85rem;border:1px solid #171717;border-radius:8px;background:#171717;color:#fff;font:inherit;font-weight:750;line-height:1.2;cursor:pointer}
 main button.button:hover:not(:disabled){background:#c8102e!important;border-color:#c8102e!important;color:#fff!important}
 main button:disabled{opacity:.7;cursor:wait}
 main button.button:focus-visible{outline:3px solid #c8102e;outline-offset:2px}
 main button[aria-pressed=true],main button[aria-selected=true]{background:#c8102e!important;border-color:#c8102e!important;color:#fff!important}
 @media(max-width:380px){.site-header .header-inner{gap:.35rem}.site-header .brand{gap:.4rem}.site-header .brand-mark{width:34px;height:34px;flex-basis:34px}.site-header .brand-copy strong{font-size:.76rem}.site-header #signout,.site-header #sign-out{padding:.45rem .55rem;font-size:.82rem}.private-workspace-tabs{gap:.4rem}.private-workspace-tabs a,.private-workspace-tabs button{min-height:40px;padding:.5rem .65rem;font-size:.85rem}}
 `;
 document.head.append(style);
}
function addNotice(message){
 const main=$("main");if(!main)return;
 let note=$("#private-nav-access-notice");
 if(!note){note=document.createElement("p");note.id="private-nav-access-notice";note.setAttribute("role","status");note.className="ws-note";main.insertBefore(note,main.children[1]||null);}
 note.textContent=message;
}
function filterLocalTabs(roles,page){
 const sectionMap=SECTION_ACCESS[page];
 const navs=[...document.querySelectorAll("main nav")].filter(nav=>!nav.classList.contains("private-workspace-tabs"));
 for(const nav of navs){
  const controls=[...nav.querySelectorAll("button[data-type],button[data-section],button[data-tab],button[data-legacy-type]")];
  if(!controls.length)continue;
  for(const button of controls){
   const key=button.dataset.type||button.dataset.section||button.dataset.tab||button.dataset.legacyType;
   if(!sectionMap)continue;
   const allowed=sectionMap[key]||[];
   const visible=isAllowed(allowed,roles);
   button.hidden=!visible;
   button.setAttribute("aria-hidden",String(!visible));
   button.tabIndex=visible?0:-1;
  }
 }
}
function buildTabs(roles,page){
 const main=$("main");if(!main)return;
 const nav=document.createElement("nav");nav.className="private-workspace-tabs";nav.setAttribute("aria-label","Workspace pages");
 const seen=new Set();
 // Treasurer workspace is a focused role dashboard: show its authorized section
 // buttons only, not links to unrelated workspaces or reports.
 for(const [href,allowed] of Object.entries(PAGE_ACCESS)){
  if(page==="treasurer.html"||href==="index.html"||!isAllowed(allowed,roles)||seen.has(href))continue;
  seen.add(href);
  const a=document.createElement("a");a.className="button button-dark";a.textContent=PAGE_LABELS[href]||href;a.href=routeFor(href);
  if(page===href)a.setAttribute("aria-current","page");
  nav.append(a);
 }
 main.insertBefore(nav,main.firstChild);
 const localSpec={
  "workspace.html":{selector:".ws-tabs",gate:"#workspace"},
  "coach.html":{selector:".coach-tabs",gate:"#dashboard"},
  "treasurer.html":{selector:".tw-tabs",gate:"#dashboard"},
  "secretary.html":{selector:".sec-tabs",gate:"#dashboard"},
  "media.html":{selector:".media-tabs",gate:"#workspace"},
  "social-stats.html":{selector:".ss-tabs",gate:"#app"},
  "sponsor-lead.html":{selector:".sl-tabs"},
  "sponsor.html":{selector:".sp-tabs",gate:"#portal"}
 }[page];
 const moveLocalNav=()=>{
  if(!localSpec)return false;
  const local=$(localSpec.selector),gate=localSpec.gate?$(localSpec.gate):null;
  if(!local||local.dataset.sharedNavigationMoved)return false;
  if(gate&&(gate.hidden||["ws-hidden","coach-hidden","tw-hidden","sec-hidden","media-hidden","sp-hidden","ss-hidden"].some(name=>gate.classList.contains(name))))return false;
  local.dataset.sharedNavigationMoved="true";
  nav.append(local);
  return true;
 };
 filterLocalTabs(roles,page);
 if(!moveLocalNav()&&localSpec){
  const mover=new MutationObserver(()=>{if(moveLocalNav())mover.disconnect()});
  mover.observe(main,{subtree:true,childList:true,attributes:true,attributeFilter:["class","hidden"]});
 }
 const observer=new MutationObserver(()=>filterLocalTabs(roles,page));
 observer.observe(main,{subtree:true,childList:true});
}
function updateRoleLabels(roles,page){
 const badge=$("#role-badge");
 if(badge){
  const readable="ROLE · "+(roles.size?roleNames(roles).join(" / "):"Platform Admin");
  badge.textContent=readable;
  const observer=new MutationObserver(()=>{if(badge.textContent!==readable)badge.textContent=readable});
  observer.observe(badge,{childList:true,characterData:true,subtree:true});
 }
 const title=$("main h1");
 const dashboardPages=new Set(["workspace.html","coach.html","treasurer.html","secretary.html","media.html","sponsor-lead.html","sponsor.html","kit.html"]);
 if(title&&dashboardPages.has(page)&&page===homeFor(roles)){
  const homeRole=PAGE_HOME.find(item=>item.page===page&&isAllowed(item.roles,roles))?.roles.find(role=>roles.has(role));
  const label=readableRole(homeRole||[...roles][0]||"admin");
  title.textContent=(["admin","chairman"].includes(homeRole)?"Club":label)+" workspace";
 }
}
async function setup(){
 addStyle();
 const root=$(".site-header .access-actions, .site-header .header-actions");
 if(root){
  const signout=$("#signout")||$("#sign-out");
  root.querySelectorAll("a").forEach(a=>a.remove());
  [...root.children].forEach(child=>{if(child!==signout)child.remove()});
  if(signout){signout.textContent="Sign out";signout.setAttribute("aria-label","Sign out");}
 }
 const {data:{session}}=await db.auth.getSession();
 if(!session)return;
 const {data,error}=await db.rpc("club_get_workspace_bundle");
 if(error||!data)return;
 const roles=roleSet(data.roles);
 if(Boolean(data.is_platform_admin))roles.add("admin");
 // Kit managers are assigned through the existing kit_managers relation, not role_assignments.
 if(session.user?.id){
  const {data:kitAssignment}=await db.from("kit_managers").select("user_id").eq("user_id",session.user.id).maybeSingle();
  if(kitAssignment?.user_id)roles.add("kit_manager");
 }
 const page=currentPage();
 const allowed=PAGE_ACCESS[page];
 if(page!=="index.html"&&((allowed&&!isAllowed(allowed,roles))||!allowed)){
  const home=homeFor(roles);
  location.replace(routeFor(home)+(routeFor(home).includes("?")?"&":"?")+"accessDenied=1");
  return;
 }
 updateRoleLabels(roles,page);
 buildTabs(roles,page);
 if(new URLSearchParams(location.search).get("accessDenied")==="1"){
  addNotice("You don't have access to that page.");
  const url=new URL(location.href);url.searchParams.delete("accessDenied");history.replaceState(null,"",url.pathname+url.search+url.hash);
 }
}
setup().catch(()=>{});

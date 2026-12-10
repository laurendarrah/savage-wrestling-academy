// The signed annual membership agreement (issue #488): the text the family saw, who signed it and when, the amounts and
// dates. Only the family who signed it and the owner can open it; anyone else gets "not found". Download keeps a copy.
import {toSignIn} from '../../lib/protected-page';
import {env} from 'cloudflare:workers';
import {ownerIdentity} from '../../lib/account-auth';
export const dynamic='force-dynamic';
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
export async function GET(request:Request){
 const auth=await ownerIdentity(request);
 if(!auth.user?.email_confirmed_at)return toSignIn(auth.headers);
 const url=new URL(request.url),id=url.searchParams.get('order');
 const notFound=()=>new Response('Agreement not found.',{status:404,headers:auth.headers});
 if(!id||!/^[0-9a-f-]{36}$/.test(id))return notFound();
 const o=await env.DB!.prepare("SELECT id,user_id,wrestler_name,terms_accepted FROM orders WHERE id=? AND kind='monthly' AND status IN ('paid','refunded')").bind(id).first<{id:string;user_id:string;wrestler_name:string;terms_accepted:string}>();
 if(!o||(!auth.owner&&o.user_id!==auth.user.id))return notFound();
 let a:any=null;try{a=JSON.parse(o.terms_accepted).agreement}catch{a=null}
 if(!a||a.agreement!=='annual'||!Array.isArray(a.text))return notFound();
 const when=new Date(a.signedAt).toLocaleString('en-US',{timeZone:'America/New_York',dateStyle:'long',timeStyle:'short'});
 auth.headers.set('Content-Type','text/html; charset=utf-8');auth.headers.set('Cache-Control','private, no-store');auth.headers.set('Referrer-Policy','no-referrer');auth.headers.set('X-Content-Type-Options','nosniff');
 auth.headers.set('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
 if(url.searchParams.get('download')==='1')auth.headers.set('Content-Disposition',`attachment; filename="SWA-Annual-Membership-Agreement-${o.id}.html"`);
 const body=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Annual membership agreement</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:720px;margin:24px auto;padding:0 16px;color:#141416}h1{font-size:22px}.draft{background:#FFF4D6;border:1px solid #E7B416;padding:10px 12px;border-radius:8px}.sig{border-top:1px solid #ccc;margin-top:24px;padding-top:12px}</style></head><body>`
  +`<h1>Annual membership agreement</h1>${a.draft?'<p class="draft">Draft agreement, signed while annual memberships were in test mode. No real payment was taken.</p>':''}`
  +`<p><strong>${esc(a.summary)}</strong></p>`+a.text.map((p:string)=>`<p>${esc(p)}</p>`).join('')
  +`<div class="sig"><p><strong>Acknowledged:</strong> ${esc(a.acknowledgment)}</p><p><strong>Signed:</strong> ${esc(a.signer)}, parent or guardian of ${esc(o.wrestler_name)}, on ${esc(when)} (New York time). Version ${esc(a.version)}.</p></div></body></html>`;
 return new Response(body,{headers:auth.headers});
}

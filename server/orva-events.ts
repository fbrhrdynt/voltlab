// Account activity log sent to ORVA Connected Apps (server to server).
// Env: ORVA_APP_KEY (orvaapp_…), optional ORVA_INGEST_URL. Without a key nothing
// is sent. Fire-and-forget: a slow or unreachable ORVA never blocks sign-in.
type Kind='signup'|'login'|'logout'|'login_failed'|'active';
type Who={id?:string;email?:string;name?:string}|null|undefined;
const lastActive=new Map<string,number>();
const ipOf=(req?:Request|null)=>req?.headers.get('x-real-ip')||'';
export function orvaEvent(kind:Kind,user:Who,req?:Request|null,extra:{method?:string;detail?:string;email?:string}={}){
 const key=process.env.ORVA_APP_KEY;if(!key)return;
 const body={kind,visitor_uid:user?.id?.replace(/[^A-Za-z0-9_-]/g,'')||undefined,account_ref:user?.id||undefined,email:user?.email||extra.email||undefined,name:user?.name||undefined,
  method:extra.method,detail:extra.detail,ip:ipOf(req),user_agent:req?.headers.get('user-agent')||'',path:req?new URL(req.url).pathname:''};
 fetch(process.env.ORVA_INGEST_URL||'https://orva.febro.id/api/connected/ingest',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(6000)})
  .then(async r=>{if(!r.ok&&r.status!==202)console.error(`ORVA event ${kind} ${r.status}: ${(await r.text()).slice(0,160)}`);})
  .catch(e=>console.error(`ORVA event ${kind} failed: ${e.message}`));
}
/** "Active" at most once per 30 minutes per user. */
export function orvaActive(user:Who,req?:Request|null){
 if(!user?.id)return;const now=Date.now();if(now-(lastActive.get(user.id)||0)<30*60000)return;
 lastActive.set(user.id,now);if(lastActive.size>20000)lastActive.clear();orvaEvent('active',user,req);
}

// Opt-in GitHub-authenticated community review. No scoring or notice mutations.
const DEFAULT_ORIGIN = "https://qryptoe.com";
const ROOT = "/notices/api/review/";
function reviewOrigin(env) {
  const raw=env.REVIEW_ORIGIN??DEFAULT_ORIGIN;
  try { const u=new URL(raw); if(typeof raw==="string"&&u.protocol==="https:"&&u.origin===raw)return u.origin; }catch {}
  return null;
}
const callbackUrl=env=>reviewOrigin(env)+ROOT+"callback";
const SESSION = "__Host-qryptoe-review";
const FLOW = "__Host-qryptoe-review-flow";
const ID = /^QRYP-\d{4}-\d{3}$/;
const VER = /^\d+\.\d+$/;
const HEX = /^[a-f0-9]{64}$/;
const TOKEN = /^[a-f0-9]{64}$/;
const LOGIN = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,38})$/;
const ACCOUNT = /^\d{1,20}$/;
const FIELDS = ["title", "summary", "verdict", "applies_if", "action_required", "board_line", "sources"];
const RESPONSES = ["corroborate", "challenge", "insufficient"];
const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);
const bytesHex = b => Array.from(b, x => x.toString(16).padStart(2,"0")).join("");
const random = () => bytesHex(crypto.getRandomValues(new Uint8Array(32)));
const digest = async s => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const hash = async s => bytesHex(await digest(s));
const challenge = async s => btoa(String.fromCharCode(...await digest(s))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const headers = {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
function json(data, status=200, extra={}) {
  return new Response(JSON.stringify(data), {status,headers:{...headers,"Content-Type":"application/json; charset=utf-8",...extra}});
}
function fail(status, error) { return json({error},status); }
function cookie(name,value,age) { return name+"="+value+"; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age="+age; }
function fromCookie(req,name) {
  const values=(req.headers.get("Cookie")||"").split(";").map(s=>s.trim()).filter(s=>s.startsWith(name+"=")).map(s=>s.slice(name.length+1));
  return values.length===1 && TOKEN.test(values[0]) ? values[0] : null;
}
function redirect(env, id, result, cookies=[]) {
  const h=new Headers({...headers,Location:reviewOrigin(env)+"/notices/?review="+result+(ID.test(id||"")?"#"+id:"")});
  for (const c of cookies) h.append("Set-Cookie",c);
  return new Response(null,{status:303,headers:h});
}
function configured(env) {
  return !!reviewOrigin(env) && env.REVIEW_ENABLED === "true" && !!env.REVIEW_DB &&
    typeof env.GITHUB_CLIENT_ID==="string" && !!env.GITHUB_CLIENT_ID &&
    typeof env.GITHUB_CLIENT_SECRET==="string" && !!env.GITHUB_CLIENT_SECRET &&
    typeof env.REVIEW_EDITOR_IDS==="string" && env.REVIEW_EDITOR_IDS.split(",").some(s=>ACCOUNT.test(s.trim()));
}
function editor(env, actor) { return !!actor && env.REVIEW_EDITOR_IDS.split(",").map(s=>s.trim()).includes(actor.github_id); }
function stmt(env,sql,...args) { return env.REVIEW_DB.prepare(sql).bind(...args); }
async function body(req,env) {
  if (req.headers.get("Origin")!==reviewOrigin(env)) throw new HttpError(403,"cross-origin request rejected");
  if ((req.headers.get("Content-Type")||"").split(";")[0].trim().toLowerCase()!=="application/json") throw new HttpError(415,"JSON required");
  if (+req.headers.get("Content-Length")>16384) throw new HttpError(413,"body too large");
  let size=0; const chunks=[]; const reader=req.body?.getReader();
  if (!reader) throw new HttpError(400,"JSON body required");
  for (;;) {
    const {done,value}=await reader.read(); if (done) break;
    size+=value.byteLength;
    if(size>16384){await reader.cancel();throw new HttpError(413,"body too large");}
    chunks.push(value);
  }
  const buf=new Uint8Array(size);let off=0;for(const c of chunks){buf.set(c,off);off+=c.length;}
  let v;try{v=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(buf));}catch{throw new HttpError(400,"invalid JSON");}
  if(!v||typeof v!=="object"||Array.isArray(v))throw new HttpError(400,"object required");
  return v;
}
class HttpError extends Error { constructor(status,message){super(message);this.status=status;} }
async function actorFor(req,env) {
  const token=fromCookie(req,SESSION); if(!token)return null;
  return await stmt(env,"SELECT github_id, login FROM review_sessions WHERE token_hash=? AND expires_at>?",await hash(token),now()).first();
}
async function notices(env) {
  const r=await env.ASSETS.fetch(new Request(reviewOrigin(env)+"/notices/notices.json"));
  if(!r.ok)throw new HttpError(503,"notice catalog unavailable");
  const data=await r.json();if(!Array.isArray(data))throw new HttpError(503,"notice catalog unavailable");
  return data;
}
async function current(env,id) {
  if(typeof id!=="string"||!ID.test(id))throw new HttpError(400,"invalid notice ID");
  const n=(await notices(env)).find(n=>n.id===id);
  if(!n)throw new HttpError(404,"notice not found");
  if(!VER.test(n.version)||!HEX.test(n.sha256)||typeof n.canonical_text!=="string"||await hash(n.canonical_text)!==n.sha256)
    throw new HttpError(503,"notice integrity unavailable");
  return n;
}
function text(v,max,min=0) {
  if(typeof v!=="string")throw new HttpError(400,"invalid text");
  const s=v.trim();if(s.length<min||s.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s))throw new HttpError(400,"invalid text length or characters");
  return s;
}
function evidence(v) {
  const s=text(v,2048,1);let u;
  try{u=new URL(s);}catch{throw new HttpError(400,"valid HTTPS evidence URL required");}
  if(u.protocol!=="https:"||u.username||u.password||!u.hostname.includes(".")||/[\s\\]/.test(s))
    throw new HttpError(400,"valid HTTPS evidence URL required");
  return u.href;
}
function reviewInput(v) {
  if(!RESPONSES.includes(v.response)||typeof v.version!=="string"||!VER.test(v.version)||typeof v.sha256!=="string"||!HEX.test(v.sha256))
    throw new HttpError(400,"invalid review");
  if(v.consent!==true)throw new HttpError(400,"explicit publication consent required");
  if(v.response==="challenge"){
    if(!FIELDS.includes(v.claim_field))throw new HttpError(400,"choose the disputed claim");
    return {response:v.response,claim_field:v.claim_field,rationale:text(v.rationale,3000,20),evidence_url:evidence(v.evidence_url),proposed_correction:text(v.proposed_correction,1500,10)};
  }
  return {response:v.response,claim_field:"",rationale:text(v.rationale??"",3000),evidence_url:v.evidence_url?evidence(v.evidence_url):"",proposed_correction:""};
}
async function start(req,env) {
  const v=await body(req,env), n=await current(env,v.id);
  const state=random(), browser=random(), verifier=random();
  await env.REVIEW_DB.batch([
    stmt(env,"DELETE FROM review_oauth WHERE expires_at<=?",now()),
    stmt(env,"DELETE FROM review_sessions WHERE expires_at<=?",now()),
    stmt(env,"INSERT INTO review_oauth VALUES (?,?,?,?,?)",await hash(state),await hash(browser),verifier,n.id,now()+600)
  ]);
  const u=new URL("https://github.com/login/oauth/authorize");
  for(const [k,val] of Object.entries({client_id:env.GITHUB_CLIENT_ID,redirect_uri:callbackUrl(env),scope:"",state,code_challenge:await challenge(verifier),code_challenge_method:"S256"}))u.searchParams.set(k,val);
  return json({url:u.href},200,{"Set-Cookie":cookie(FLOW,browser,600)});
}
// Network is deliberately limited to fixed GitHub endpoints; no evidence fetching.
async function github(url,init) {
  return fetch(url,{...init,redirect:"error",signal:AbortSignal.timeout(10000)});
}
async function callback(req,env) {
  const q=new URL(req.url).searchParams, state=q.get("state"), code=q.get("code"), browser=fromCookie(req,FLOW);
  const clear=cookie(FLOW,"",0);
  if(!browser||!state||!TOKEN.test(state))return redirect(env,"","failed",[clear]);
  const flow=await stmt(env,"DELETE FROM review_oauth WHERE state_hash=? AND browser_hash=? AND expires_at>? RETURNING verifier,notice_id",await hash(state),await hash(browser),now()).first();
  if(!flow||!code||code.length>512||q.has("error"))return redirect(env,flow?.notice_id,"failed",[clear]);
  try {
    const tokenRes=await github("https://github.com/login/oauth/access_token",{method:"POST",headers:{"Accept":"application/json","Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:env.GITHUB_CLIENT_ID,client_secret:env.GITHUB_CLIENT_SECRET,code,redirect_uri:callbackUrl(env),code_verifier:flow.verifier})});
    if(!tokenRes.ok)throw Error();
    const t=await tokenRes.json();
    if(typeof t.access_token!=="string"||!t.access_token||t.error||typeof t.scope!=="string"||t.scope.trim()!=="")throw Error();
    const userRes=await github("https://api.github.com/user",{headers:{"Accept":"application/vnd.github+json","Authorization":"Bearer "+t.access_token,"User-Agent":"Qryptoe-Notice-Review"}});
    if(!userRes.ok)throw Error();
    const u=await userRes.json();
    if(!Number.isSafeInteger(u.id)||u.id<=0||!LOGIN.test(u.login||""))throw Error();
    const sess=random(), old=fromCookie(req,SESSION);
    const changes=[stmt(env,"INSERT INTO review_sessions VALUES (?,?,?,?)",await hash(sess),String(u.id),u.login,now()+DAY)];
    if(old)changes.unshift(stmt(env,"DELETE FROM review_sessions WHERE token_hash=?",await hash(old)));
    await env.REVIEW_DB.batch(changes);
    return redirect(env,flow.notice_id,"signed-in",[clear,cookie(SESSION,sess,DAY)]);
  } catch { return redirect(env,flow.notice_id,"failed",[clear]); }
}
async function submit(req,env,actor) {
  const v=await body(req,env);
  if(!actor)throw new HttpError(401,"sign in with GitHub");
  const clean=reviewInput(v), n=await current(env,v.id);
  if(v.version!==n.version||v.sha256!==n.sha256)throw new HttpError(409,"notice changed; reload and review the current revision");
  const rid=crypto.randomUUID();
  const result=await env.REVIEW_DB.batch([
    stmt(env,"INSERT OR IGNORE INTO review_revisions VALUES (?,?,?,?)",n.id,n.version,n.sha256,n.canonical_text),
    stmt(env,"INSERT INTO reviews (review_id,notice_id,version,sha256,github_id,login,response,claim_field,rationale,evidence_url,proposed_correction,submitted_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(notice_id,version,sha256,github_id) DO NOTHING",rid,n.id,n.version,n.sha256,actor.github_id,actor.login,clean.response,clean.claim_field,clean.rationale,clean.evidence_url,clean.proposed_correction,now())
  ]);
  if(result[1].meta.changes!==1)throw new HttpError(409,"you have already submitted a review of this revision");
  return json({review_id:rid,status:"pending editorial review"},201);
}
const LAST="(SELECT decision FROM review_decisions WHERE review_id=r.review_id ORDER BY seq DESC LIMIT 1)";
const DECIDED_AT="(SELECT decided_at FROM review_decisions WHERE review_id=r.review_id ORDER BY seq DESC LIMIT 1)";
const PUBLIC_COLUMNS="r.review_id,r.notice_id,r.version,r.sha256,r.login,r.response,r.claim_field,r.rationale,r.evidence_url,r.proposed_correction,r.submitted_at";
async function history(req,env) {
  const q=new URL(req.url).searchParams, n=await current(env,q.get("id"));
  const offset=Number(q.get("offset")||0);
  if(!Number.isSafeInteger(offset)||offset<0||offset>10000)throw new HttpError(400,"invalid offset");
  const records=await stmt(env,"SELECT "+PUBLIC_COLUMNS+", "+LAST+" AS disposition, "+DECIDED_AT+" AS decided_at FROM reviews r WHERE r.notice_id=? AND "+LAST+" IN ('publish','redact') ORDER BY r.submitted_at DESC,r.review_id LIMIT 21 OFFSET ?",n.id,offset).all();
  // The public log preserves a redaction marker but never re-exposes removed content.
  const safe=records.results.slice(0,20).map(r=>r.disposition==="redact"?{review_id:r.review_id,notice_id:r.notice_id,version:r.version,sha256:r.sha256,disposition:r.disposition,decided_at:r.decided_at}:r);
  return json({id:n.id,version:n.version,sha256:n.sha256,reviews:safe,next_offset:records.results.length>20?offset+20:null});
}
async function queue(req,env,actor) {
  if(!editor(env,actor))throw new HttpError(403,"editor access required");
  const offset=Number(new URL(req.url).searchParams.get("offset")||0);
  if(!Number.isSafeInteger(offset)||offset<0||offset>10000)throw new HttpError(400,"invalid offset");
  const rows=await stmt(env,"SELECT "+PUBLIC_COLUMNS+", "+LAST+" AS last_decision, (SELECT canonical_text FROM review_revisions v WHERE v.notice_id=r.notice_id AND v.version=r.version AND v.sha256=r.sha256) AS canonical_text FROM reviews r WHERE "+LAST+" IS NULL OR "+LAST+"='publish' ORDER BY (last_decision IS NOT NULL),submitted_at,review_id LIMIT 21 OFFSET ?",offset).all();
  return json({reviews:rows.results.slice(0,20),next_offset:rows.results.length>20?offset+20:null});
}
async function moderate(req,env,actor) {
  const v=await body(req,env);
  if(!editor(env,actor))throw new HttpError(403,"editor access required");
  if(typeof v.review_id!=="string"||!/^[a-f0-9-]{36}$/.test(v.review_id)||!["publish","reject","redact"].includes(v.decision))throw new HttpError(400,"invalid decision");
  const reason=text(v.reason,1500,10);
  // Conditional INSERT is atomic: no stale approval or two competing decisions.
  const r=await stmt(env,"INSERT INTO review_decisions (review_id,editor_id,editor_login,decision,reason,decided_at) SELECT r.review_id,?,?,?,?,? FROM reviews r WHERE r.review_id=? AND ((? IN ('publish','reject') AND "+LAST+" IS NULL) OR (?='redact' AND "+LAST+"='publish')) AND r.github_id<>?",actor.github_id,actor.login,v.decision,reason,now(),v.review_id,v.decision,v.decision,actor.github_id).run();
  if(r.meta.changes!==1)throw new HttpError(409,"review not eligible for this decision (self-review prohibited)");
  return json({decision:v.decision,review_id:v.review_id});
}
export async function handleReview(req,env) {
  const url=new URL(req.url), route=url.pathname.slice(ROOT.length);
  if(!reviewOrigin(env))return fail(503,"invalid review service configuration");
  if(url.origin!==reviewOrigin(env))return fail(403,"invalid host");
  if(route==="session"&&req.method==="GET"&&!configured(env))return json({enabled:false});
  if(!configured(env))return fail(503,"community reviews not enabled");
  try {
    if(route==="callback"&&req.method==="GET")return await callback(req,env);
    if(route==="start"&&req.method==="POST")return await start(req,env);
    const actor=await actorFor(req,env);
    if(route==="session"&&req.method==="GET")return json({enabled:true,actor:actor?{login:actor.login,editor:editor(env,actor)}:null});
    if(route==="history"&&req.method==="GET")return await history(req,env);
    if(route==="submit"&&req.method==="POST")return await submit(req,env,actor);
    if(route==="queue"&&req.method==="GET")return await queue(req,env,actor);
    if(route==="moderate"&&req.method==="POST")return await moderate(req,env,actor);
    if(route==="logout"&&req.method==="POST"){
      await body(req,env);const token=fromCookie(req,SESSION);
      if(token)await stmt(env,"DELETE FROM review_sessions WHERE token_hash=?",await hash(token)).run();
      return json({ok:true},200,{"Set-Cookie":cookie(SESSION,"",0)});
    }
    return fail(404,"not found");
  } catch(e){return e instanceof HttpError?fail(e.status,e.message):fail(503,"review service unavailable");}
}

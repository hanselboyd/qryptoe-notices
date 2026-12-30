import {test,before,after} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import worker from "../worker/index.js";

const db=new DatabaseSync(":memory:");
db.exec("PRAGMA foreign_keys=ON");
db.exec(readFileSync(new URL("../migrations/0001_notice_reviews.sql",import.meta.url),"utf8"));
class Prepared{
  constructor(sql,args=[]){this.sql=sql;this.args=args;}
  bind(...args){return new Prepared(this.sql,args);}
  first(){return db.prepare(this.sql).get(...this.args)??null;}
  all(){return {results:db.prepare(this.sql).all(...this.args)};}
  run(){return {meta:{changes:Number(db.prepare(this.sql).run(...this.args).changes)}};}
}
const DB={prepare:s=>new Prepared(s),async batch(stmts){db.exec("BEGIN");try{let out=stmts.map(s=>s.run());db.exec("COMMIT");return out;}catch(e){db.exec("ROLLBACK");throw e;}}};
const catalog=JSON.parse(readFileSync(new URL("../notices/notices.json",import.meta.url),"utf8"));
const notice=catalog[0];
const env={REVIEW_ENABLED:"true",REVIEW_DB:DB,GITHUB_CLIENT_ID:"fake-client",GITHUB_CLIENT_SECRET:"fake-secret",REVIEW_EDITOR_IDS:"2",ASSETS:{fetch:async()=>Response.json(catalog)}};
const origin="https://qryptoe.com", root="/notices/api/review/";
async function call(route,{payload,cookie,headers={},host=origin,e=env}={}){
  return worker.fetch(new Request(host+root+route,{method:payload===undefined?"GET":"POST",headers:{...(payload===undefined?{}:{"Content-Type":"application/json",Origin:origin}),...(cookie?{Cookie:cookie}:{}),...headers},...(payload===undefined?{}:{body:JSON.stringify(payload)})}),e);
}
const status=async (promise,code)=>{let r=await promise;assert.equal(r.status,code,await r.clone().text());return r;};
const sessionCookie=(response,name)=>response.headers.getSetCookie().find(c=>c.startsWith(name+"=")).split(";")[0];
let fakeUser={id:1,login:"dev-one"}, tokenScope="", exchanges=0, githubFailure=false;
const originalFetch=globalThis.fetch;
before(()=>{globalThis.fetch=async (url,options)=>{
  if(url==="https://github.com/login/oauth/access_token"){
    exchanges++;assert.equal(options.body.get("redirect_uri"),origin+root+"callback");assert.match(options.body.get("code_verifier"),/^[0-9a-f]{64}$/);
    return Response.json({access_token:"TEST-ONLY",scope:tokenScope,token_type:"bearer"});
  }
  if(url==="https://api.github.com/user")return githubFailure?new Response("",{status:500}):Response.json(fakeUser);
  throw Error("unexpected outbound request");
};});
after(()=>{globalThis.fetch=originalFetch;db.close();});
async function start(){let r=await status(call("start",{payload:{id:notice.id}}),200);let d=await r.json(),u=new URL(d.url);assert.equal(u.origin,"https://github.com");assert.equal(u.searchParams.get("code_challenge_method"),"S256");assert.equal(u.searchParams.get("scope"),"");assert.ok(u.searchParams.get("code_challenge"));let c=sessionCookie(r,"__Host-qryptoe-review-flow");assert.match(r.headers.get("set-cookie"),/Secure; HttpOnly; SameSite=Lax/);return {c,state:u.searchParams.get("state")};}
async function login(id,login){
  fakeUser={id,login};let flow=await start();
  let r=await status(call("callback?state="+flow.state+"&code=TEST",{cookie:flow.c}),303);
  assert.match(r.headers.get("location"),/signed-in/);return sessionCookie(r,"__Host-qryptoe-review");
}
const good={id:notice.id,version:notice.version,sha256:notice.sha256,response:"challenge",claim_field:"summary",rationale:"Technical evidence contradicts this statement.",evidence_url:"https://example.com/test-results",proposed_correction:"Limit the claim to the demonstrated scope.",consent:true};
let dev,editor,other,reviewId;
test("disabled flag returns no enabled status or write access",async()=>{let e={...env,REVIEW_ENABLED:"false"};assert.deepEqual(await (await status(call("session",{e}),200)).json(),{enabled:false});await status(call("submit",{payload:good,e}),503);});
test("alternate host and foreign-origin POST rejected",async()=>{await status(call("session",{host:"https://example.com"}),403);await status(call("start",{payload:{id:notice.id},headers:{Origin:"https://evil.example"}}),403);});
test("OAuth flow is bound to browser and state, and consumed exactly once",async()=>{let f=await start(),before=exchanges;
  let fail=await status(call("callback?state="+f.state+"&code=TEST"),303);assert.match(fail.headers.get("location"),/failed/);assert.equal(exchanges,before);
  let wrong=await status(call("callback?state="+("c".repeat(64))+"&code=TEST",{cookie:f.c}),303);assert.match(wrong.headers.get("location"),/failed/);
  let ok=await status(call("callback?state="+f.state+"&code=TEST",{cookie:f.c}),303);assert.match(ok.headers.get("location"),/signed-in/);
  dev=sessionCookie(ok,"__Host-qryptoe-review");
  let re=await status(call("callback?state="+f.state+"&code=TEST",{cookie:f.c}),303);assert.match(re.headers.get("location"),/failed/);assert.equal(exchanges,before+1);
});
test("OAuth fails closed on unexpected permissions and GitHub error",async()=>{
  tokenScope="repo";let f=await start();let r=await status(call("callback?state="+f.state+"&code=TEST",{cookie:f.c}),303);assert.match(r.headers.get("location"),/failed/);assert.equal(r.headers.getSetCookie().length,1);tokenScope="";
  githubFailure=true;f=await start();r=await status(call("callback?state="+f.state+"&code=TEST",{cookie:f.c}),303);assert.match(r.headers.get("location"),/failed/);githubFailure=false;
});
test("session derives identity from GitHub and DB stores token hash, not access token",async()=>{
  let r=await status(call("session",{cookie:dev}),200);assert.deepEqual((await r.json()).actor,{login:"dev-one",editor:false});
  let token=dev.split("=")[1];assert.equal(db.prepare("SELECT count(*) n FROM review_sessions WHERE token_hash=?").get(token).n,0);
  assert.equal(db.prepare("SELECT count(*) n FROM review_sessions").get().n,1);
});
test("no anonymous submission; no missing consent, stale hash, unknown notice or false evidence",async()=>{
  await status(call("submit",{payload:good}),401);
  for(const [patch,code] of [[{consent:false},400],[{sha256:"0".repeat(64)},409],[{id:"QRYP-1900-999"},404],[{claim_field:""},400],[{rationale:"  "},400],[{proposed_correction:"short"},400],[{evidence_url:""},400],[{evidence_url:"javascript:alert(1)"},400],[{evidence_url:"http://example.com"},400],[{evidence_url:"https://foo:bar@example.com"},400]])await status(call("submit",{payload:{...good,...patch},cookie:dev}),code);
});
test("reject oversized or non-JSON requests",async()=>{
  await status(call("submit",{cookie:dev,payload:{...good,rationale:"x".repeat(17000)}}),413);
  await status(call("submit",{cookie:dev,payload:good,headers:{"Content-Type":"text/plain"}}),415);
});
test("challenge submission is pending and bound to actual GitHub identity and revision",async()=>{
  let r=await status(call("submit",{cookie:dev,payload:{...good,github_id:"2",login:"impersonated"}}),201);reviewId=(await r.json()).review_id;
  let row=db.prepare("SELECT * FROM reviews WHERE review_id=?").get(reviewId);assert.equal(row.github_id,"1");assert.equal(row.login,"dev-one");
  assert.equal(db.prepare("SELECT canonical_text FROM review_revisions").get().canonical_text,notice.canonical_text);
  let history=await (await status(call("history?id="+notice.id),200)).json();assert.deepEqual(history.reviews,[]);
});
test("duplicates prevented even if response changes; database rows are append-only",async()=>{
  await status(call("submit",{cookie:dev,payload:{...good,response:"corroborate"}}),409);
  assert.throws(()=>db.exec("UPDATE reviews SET rationale='rewritten'"),/append-only/);
  assert.throws(()=>db.exec("DELETE FROM review_revisions"),/append-only/);
});
test("moderation is restricted; editor cannot publish own review",async()=>{
  await status(call("queue",{cookie:dev}),403);
  await status(call("moderate",{cookie:dev,payload:{review_id:reviewId,decision:"publish",reason:"Reviewed evidence."}}),403);
  editor=await login(2,"editor-two");
  let r=await status(call("queue",{cookie:editor}),200);assert.equal((await r.json()).reviews[0].review_id,reviewId);
  let own=await (await status(call("submit",{cookie:editor,payload:{...good,response:"corroborate"}}),201)).json();
  await status(call("moderate",{cookie:editor,payload:{review_id:own.review_id,decision:"publish",reason:"Reviewed evidence."}}),409);
});
test("publication discloses only moderated fields; rejects repeat decision",async()=>{
  const decision={review_id:reviewId,decision:"publish",reason:"Approved for community visibility."};
  await status(call("moderate",{cookie:editor,payload:decision}),200);
  await status(call("moderate",{cookie:editor,payload:decision}),409);
  let r=await (await status(call("history?id="+notice.id),200)).json();
  assert.equal(r.reviews.length,1);assert.equal(r.reviews[0].login,"dev-one");assert.equal(r.reviews[0].sha256,notice.sha256);assert.equal(r.reviews[0].github_id,undefined);
  assert.throws(()=>db.exec("DELETE FROM review_decisions"),/append-only/);
});
test("privacy redaction removes public content, preserving audit decisions",async()=>{
  await status(call("moderate",{cookie:editor,payload:{review_id:reviewId,decision:"redact",reason:"Redaction requested by contributor."}}),200);
  let r=await (await status(call("history?id="+notice.id),200)).json();assert.equal(r.reviews.length,1);assert.equal(r.reviews[0].disposition,"redact");assert.equal(r.reviews[0].rationale,undefined);assert.equal(r.reviews[0].login,undefined);
  assert.equal(db.prepare("SELECT count(*) n FROM review_decisions WHERE review_id=?").get(reviewId).n,2);
});
test("insufficient-evidence and corroboration do not need links; logout invalidates session",async()=>{
  other=await login(3,"other-three");
  await status(call("submit",{cookie:other,payload:{...good,response:"insufficient",rationale:"",evidence_url:""}}),201);
  await status(call("logout",{cookie:other,payload:{}}),200);
  assert.equal((await (await status(call("session",{cookie:other}),200)).json()).actor,null);
});
test("replacement login rotates session and concurrent submissions create one review",async()=>{
  const old=await login(41,"first-user");
  const flow=await start();
  fakeUser={id:42,login:"second-user"};
  const response=await status(call("callback?state="+flow.state+"&code=TEST",{cookie:flow.c+"; "+old}),303);
  const cookie=sessionCookie(response,"__Host-qryptoe-review");
  assert.notEqual(cookie,old);
  await status(call("submit",{cookie:old,payload:good}),401);
  await status(call("submit",{cookie,payload:good,headers:{Origin:"https://other.example"}}),403);
  const replies=await Promise.all([1,2].map(()=>call("submit",{cookie,payload:good})));
  assert.deepEqual(replies.map(r=>r.status).sort(),[201,409]);
  assert.equal(db.prepare("SELECT count(*) AS n FROM reviews WHERE github_id='42'").get().n,1);
});

const fixtureEnv = data => ({...env, ASSETS:{fetch:async()=>Response.json(data)}});
test("catalog integrity controls", async()=>{
  const codes=[];
  for (const change of [{},{summary:"changed"},{version:"99.0"},{canonical_text:"changed"}]) {
    const e=fixtureEnv([{...notice,...change}]);
    codes.push((await call("history?id="+notice.id,{e})).status);
  }
  assert.deepEqual(codes,[200,503,503,503]);
});

test("invalid catalogs block history and authenticated submission before any writes",async()=>{
  const cookie=await login(73,"catalog-tester");
  const counts=()=>["reviews","review_revisions"].map(table=>
    db.prepare("SELECT count(*) AS n FROM "+table).get().n);
  const before=counts();
  const invalid=async(data,label)=>{
    const e=fixtureEnv(data);
    assert.equal((await call("history?id="+notice.id,{e})).status,503,label);
    assert.equal((await call("submit",{cookie,payload:good,e})).status,503,label);
    assert.deepEqual(counts(),before,label);
  };
  const fields=Object.keys(JSON.parse(notice.canonical_text));
  assert.equal(fields.length,12);
  for(const key of fields){
    const n=structuredClone(notice);
    if(key==="sources") n.sources[0].label+=" changed";
    else if(key==="amendments") n.amendments[0].note+=" changed";
    else if(key==="applies_if") n.applies_if[0]+=" changed";
    else if(key==="id") n.id="QRYP-2099-999";
    else if(key==="version") n.version="99.0";
    else n[key]+=" changed";
    await invalid([n],key);
    delete n[key];
    await invalid([n],"missing "+key);
  }
  for(const data of [null,{},[],[null],[notice,null],[notice,notice],
    [notice,{...catalog[1],summary:"altered sibling"}],
    [{...notice,sha256:"0".repeat(64)}]])await invalid(data,"bad catalog");
  for(const canonical_text of ["{","null",notice.canonical_text.replace("{",'{"summary":"duplicate",')]){
    const sha256=Buffer.from(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(canonical_text))).toString("hex");
    await invalid([{...notice,canonical_text,sha256}],"invalid canonical with matching digest");
  }
  for(const n of catalog)await status(call("history?id="+n.id),200);
  const e={...env,ASSETS:{fetch:async()=>new Response("{")}};
  await status(call("submit",{cookie,payload:good,e}),503);
  assert.deepEqual(counts(),before);
});

test("Python canonicalizer preserves Unicode, escaped strings and nested field ordering",async()=>{
  const {execFileSync}=await import("node:child_process");
  const python=String.raw`
import json, hashlib, sys
from build_hashes import canonical_text
n=json.loads(sys.argv[1])
n['canonical_text']=canonical_text(n)
n['sha256']=hashlib.sha256(n['canonical_text'].encode('utf-8')).hexdigest()
print(json.dumps([n]))
`;
  function fixture(n){
    return fixtureEnv(JSON.parse(execFileSync("python3",["-B","-c",python,JSON.stringify(n)],{
      cwd:new URL("../notices/",import.meta.url),timeout:5000,encoding:"utf8"
    })));
  }
  const n=structuredClone(notice);
  n.title='Line one\n“quoted” 🎯 e\u0301 \\ "';
  n.sources=[{url:"https://example.com/",label:"Résumé"}];
  await status(call("history?id="+n.id,{e:fixture(n)}),200);
  for(const change of [{sources:[null]},{amendments:[{date:1}]},{applies_if:[false]},
    {version:[n.version]},{title:null},{sources:[{...n.sources[0],extra:"unexpected"}]}]){
    await status(call("history?id="+n.id,{e:fixture({...n,...change})}),503);
  }
});

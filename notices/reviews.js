/* Opt-in, moderated community review — never changes editorial verdicts. */
(function () {
  "use strict";
  var root = "/notices/api/review/";
  var state = fetch(root+"session",{credentials:"same-origin",cache:"no-store"}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;});
  function el(tag,cls,text){var n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
  function button(text,fn){var n=el("button","btn-small",text);n.type="button";n.addEventListener("click",fn);return n;}
  function status(){var n=el("p","review-help","");n.setAttribute("role","status");return n;}
  function clear(n){while(n.firstChild)n.removeChild(n.firstChild);}
  async function api(path,payload){
    var options={credentials:"same-origin",cache:"no-store"};
    if(payload!==undefined){options.method="POST";options.headers={"Content-Type":"application/json"};options.body=JSON.stringify(payload);}
    var r=await fetch(root+path,options), data=await r.json();
    if(!r.ok)throw Error(data.error||"Request failed");
    return data;
  }
  function safeLink(raw){
    try{var u=new URL(raw);return u.protocol==="https:"&&!u.username&&!u.password?u.href:null;}catch(_){return null;}
  }
  function labelField(parent,label,type,max,required){
    var l=el("label","review-field",label), input=el(type==="textarea"?"textarea":"input","review-input");
    if(type!=="textarea")input.type=type;
    input.required=required;input.maxLength=max;if(type==="textarea")input.rows=3;
    l.appendChild(input);parent.appendChild(l);return input;
  }
  var names={corroborate:"Corroborate",challenge:"Challenge",insufficient:"Insufficient evidence"};
  var claims={title:"Title",summary:"Summary",verdict:"Verdict",applies_if:"Scope / applicability",action_required:"Recommended action",board_line:"Board / Slack line",sources:"Sources"};
  function showRecord(parent,r,notice){
    var item=el("article","review-record");
    if(r.disposition==="redact"){
      item.appendChild(el("strong","","Review redacted"));
      item.appendChild(el("p","review-help","v"+r.version+" · "+new Date(r.decided_at*1000).toISOString().slice(0,10)+" · "+r.review_id));
      item.appendChild(el("code","review-digest",r.sha256));
      parent.appendChild(item);return item;
    }
    item.appendChild(el("strong","",names[r.response]||r.response));
    item.appendChild(el("p","review-help", "@" + r.login + " · v"+r.version+" · "+new Date(r.submitted_at*1000).toISOString().slice(0,10)+(notice&&r.sha256!==notice.sha256?" · Earlier revision":"")));
    item.appendChild(el("code","review-digest",r.sha256));
    if(r.disposition==="publish")item.appendChild(el("p","review-help","Published after moderation on "+new Date(r.decided_at*1000).toISOString().slice(0,10)+". Evidence is not independently validated by publication."));
    if(r.claim_field)item.appendChild(el("p","","Disputed field: "+(claims[r.claim_field]||r.claim_field)));
    if(r.rationale)item.appendChild(el("p","review-text",r.rationale));
    var href=safeLink(r.evidence_url);
    if(href){var a=el("a","","View submitted evidence");a.href=href;a.target="_blank";a.rel="noopener noreferrer nofollow ugc";item.appendChild(a);}
    if(r.proposed_correction)item.appendChild(el("p","review-text","Proposed correction: "+r.proposed_correction));
    parent.appendChild(item);return item;
  }
  async function history(parent,notice,offset){
    if(offset===0)clear(parent);
    var msg=status();msg.textContent="Loading published reviews…";parent.appendChild(msg);
    try{
      var d=await api("history?id="+encodeURIComponent(notice.id)+"&offset="+offset);
      msg.remove();
      if(offset===0&&!d.reviews.length)parent.appendChild(el("p","review-help","No published reviews yet."));
      d.reviews.forEach(function(r){showRecord(parent,r,notice);});
      if(d.next_offset!==null){
        var next=button("Load more",function(){next.remove();history(parent,notice,d.next_offset);});parent.appendChild(next);
      }
    }catch(e){msg.textContent=e.message;}
  }
  function composer(parent,notice,response){
    clear(parent);
    var form=el("form","review-form"), title=el("h4","",names[response]+" this notice");form.appendChild(title);
    form.appendChild(el("p","review-help",notice.id+" · v"+notice.version+" · bound to its published SHA-256 digest."));
    var claim, rationale, evidence, correction;
    if(response==="challenge"){
      var lab=el("label","review-field","Which specific claim do you dispute?");
      claim=el("select","review-input");claim.required=true;
      var placeholder=el("option","","Choose a field");placeholder.value="";claim.appendChild(placeholder);
      Object.keys(claims).forEach(function(k){var o=el("option","",claims[k]);o.value=k;claim.appendChild(o);});
      lab.appendChild(claim);form.appendChild(lab);
      rationale=labelField(form,"Technical explanation (required)","textarea",3000,true);rationale.minLength=20;
      evidence=labelField(form,"HTTPS evidence link (paper, source, or reproducible test)","url",2048,true);
      correction=labelField(form,"Proposed correction (required)","textarea",1500,true);correction.minLength=10;
    }else{
      rationale=labelField(form,"Reasoning (optional)","textarea",3000,false);
      evidence=labelField(form,"HTTPS evidence link (optional)","url",2048,false);
    }
    var consent=el("label","review-consent"), tick=el("input");tick.type="checkbox";tick.required=true;
    consent.appendChild(tick);consent.appendChild(el("span","","I consent to Qryptoe storing my GitHub account ID and handle with this review, and publishing my handle and submission after moderation. I have not included secrets, personal data about others, or confidential material."));
    form.appendChild(consent);
    var submit=el("button","btn-small review-primary","Submit for review");submit.type="submit";form.appendChild(submit);
    form.appendChild(button("Cancel",function(){clear(parent);}));
    var message=status();form.appendChild(message);
    form.addEventListener("submit",async function(ev){
      ev.preventDefault();submit.disabled=true;message.textContent="Submitting…";
      try{
        var d=await api("submit",{id:notice.id,version:notice.version,sha256:notice.sha256,response:response,claim_field:claim?claim.value:"",rationale:rationale.value,evidence_url:evidence.value,proposed_correction:correction?correction.value:"",consent:tick.checked});
        clear(parent);var done=status();done.textContent="Submitted for editorial review. Not yet public. Reference: "+d.review_id;parent.appendChild(done);
      }catch(e){message.textContent=e.message;submit.disabled=false;}
    });
    parent.appendChild(form);
    if(claim)claim.focus();else rationale.focus();
  }
  function mount(card,notice){
    state.then(function(s){
      if(!s||!s.enabled||!card.isConnected)return;
      var box=el("section","community-review"), heading=el("h3","","Community review");
      box.appendChild(heading);
      box.appendChild(el("p","review-help","Assess the evidence, not the popularity. Community submissions do not change Qryptoe’s verdict."));
      var actions=el("div","review-actions"), panel=el("div"), msg=status();
      if(s.actor){
        box.appendChild(el("p","review-help","Signed in as @"+s.actor.login));
        Object.keys(names).forEach(function(k){actions.appendChild(button(names[k],function(){composer(panel,notice,k);}));});
        actions.appendChild(button("Sign out",async function(){try{await api("logout",{});location.reload();}catch(e){msg.textContent=e.message;}}));
      }else{
        Object.keys(names).forEach(function(k){actions.appendChild(button(names[k],function(){
          clear(panel);panel.appendChild(el("p","review-help","To "+names[k].toLowerCase()+", sign in with GitHub first. Nothing will be submitted until you confirm."));
        }));});
        actions.appendChild(button("Sign in with GitHub",async function(){
          try{var d=await api("start",{id:notice.id});var u=new URL(d.url);
            if(u.origin!=="https://github.com"||u.pathname!=="/login/oauth/authorize")throw Error("Invalid sign-in destination");
            location.assign(u.href);
          }catch(e){msg.textContent=e.message;}
        }));
        box.appendChild(el("p","review-help","Corroborate, challenge with evidence, or flag insufficient evidence. GitHub sign-in is required to submit; reading is open."));
        box.appendChild(el("p","review-help","Sign-in uses essential session cookies and your public GitHub identity. No repository permissions or email are requested."));
      }
      box.appendChild(actions);box.appendChild(msg);box.appendChild(panel);
      var details=el("details","review-history"), summary=el("summary","","Published community reviews"), list=el("div");
      details.appendChild(summary);details.appendChild(list);
      details.addEventListener("toggle",function(){if(details.open)history(list,notice,0);});
      box.appendChild(details);card.appendChild(box);
      var q=new URLSearchParams(location.search);
      if(location.hash==="#"+notice.id&&q.has("review")){
        msg.textContent=q.get("review")==="signed-in"&&s.actor?"GitHub sign-in complete. Choose a response.":"GitHub sign-in was not completed. Try again.";
      }
    });
  }
  function moderator(s){
    if(!s||!s.enabled||!s.actor||!s.actor.editor)return;
    var controls=document.querySelector(".controls");if(!controls)return;
    var box=el("details","community-review");
    box.appendChild(el("summary","","Editorial review queue"));var content=el("div");box.appendChild(content);controls.before(box);
    async function load(offset){
      clear(content);var msg=status();msg.textContent="Loading queue…";content.appendChild(msg);
      try{
        var data=await api("queue?offset="+offset);msg.remove();
        if(!data.reviews.length)content.appendChild(el("p","review-help","No reviews awaiting moderation or published reviews on this page."));
        data.reviews.forEach(function(r){
          var item=showRecord(content,r,null), form=el("form","review-form");
          item.appendChild(el("p","review-help",r.notice_id+" · "+(r.last_decision||"Pending")));
          var snapshot=el("details","review-history");snapshot.appendChild(el("summary","","Inspect exact notice revision"));snapshot.appendChild(el("pre","review-text",r.canonical_text));item.appendChild(snapshot);
          var reason=labelField(form,"Editorial reason (private audit record)","textarea",1500,true);reason.minLength=10;
          var info=status();var actions=r.last_decision==="publish"?["redact"]:["publish","reject"];
          actions.forEach(function(action){
            var b=button(action.charAt(0).toUpperCase()+action.slice(1),async function(){
              if(!form.reportValidity())return;
              try{b.disabled=true;await api("moderate",{review_id:r.review_id,decision:action,reason:reason.value});await load(offset);}
              catch(e){info.textContent=e.message;b.disabled=false;}
            });form.appendChild(b);
          });form.appendChild(info);item.appendChild(form);
        });
        if(offset>0)content.appendChild(button("Previous page",function(){load(Math.max(0,offset-20));}));
        if(data.next_offset!==null)content.appendChild(button("Next page",function(){load(data.next_offset);}));
      }catch(e){msg.textContent=e.message;}
    }
    box.addEventListener("toggle",function(){if(box.open)load(0);});
  }
  window.QryptoeReview={mount:mount};
  state.then(moderator);
})();

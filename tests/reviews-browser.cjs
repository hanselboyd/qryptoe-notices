// Run with: npm install --no-save playwright && npx playwright install chromium
// Then node tests/reviews-browser.cjs. Offline page/API fixtures only; no live OAuth.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium}=require("playwright");
const origin="https://qryptoe.com", base=path.resolve(__dirname,"../assets/notices");
const notice=JSON.parse(fs.readFileSync(path.join(base,"notices.json"),"utf8"))[0];
(async()=>{
  const browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}});
    let replacement=null;
    let actor={login:"test-developer",editor:false}, enabled=true, submits=[];
    await page.route(origin+"/notices/**",async route=>{
      const u=new URL(route.request().url()), p=u.pathname;
      if(p.endsWith("/api/review/session"))return route.fulfill({json:{enabled,actor}});
      if(p.includes("/api/review/history"))return route.fulfill({json:{reviews:[{review_id:"fixture",notice_id:notice.id,version:notice.version,sha256:notice.sha256,login:"fixture",response:"challenge",claim_field:"summary",rationale:"<img src=x onerror=alert(1)>",evidence_url:"javascript:alert(1)",proposed_correction:"Fixture only",submitted_at:1760000000,decided_at:1760000100,disposition:"publish"}],next_offset:null}});
      if(p.endsWith("/api/review/submit")){submits.push(route.request().postDataJSON());return route.fulfill({status:201,json:{review_id:"fixture-only"}});}
      if(p.endsWith("/api/event"))return route.fulfill({status:204});
      if(replacement && p.endsWith("/notices.json"))return route.fulfill({json:[replacement]});
      const file=p==="/notices/"?"index.html":p.slice("/notices/".length);
      if(!["index.html","styles.css","app.js","integrity.js","reviews.js","notices.json"].includes(file))return route.fulfill({status:404});
      const type=file.endsWith(".html")?"text/html":file.endsWith(".css")?"text/css":file.endsWith(".js")?"text/javascript":"application/json";
      return route.fulfill({body:fs.readFileSync(path.join(base,file)),contentType:type});
    });
    await page.goto(origin+"/notices/#"+notice.id);
    const card=page.locator("#"+notice.id), review=card.locator(".community-review");
    const challenge=review.getByRole("button",{name:"Challenge",exact:true});
    await challenge.focus();
    await page.keyboard.press("Enter");
    const field=review.getByLabel("Which specific claim");
    await field.waitFor();
    assert.ok(await field.evaluate(el=>el===document.activeElement));
    for(const width of [1440,390]){
      await page.setViewportSize({width,height:900});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(process.env.REVIEW_SCREENSHOTS)await review.screenshot({path:path.join(process.env.REVIEW_SCREENSHOTS,width+".png")});
    }
    await review.getByRole("button",{name:"Submit for review"}).click();assert.equal(submits.length,0);
    await review.getByLabel("Which specific claim").selectOption("summary");
    await review.getByLabel("Technical explanation").fill("This is a synthetic technical contradiction.");
    await review.getByLabel("HTTPS evidence link").fill("https://example.com/evidence");
    await review.getByLabel("Proposed correction").fill("Specify the limitations.");
    await review.getByRole("checkbox").check();
    await review.getByRole("button",{name:"Submit for review"}).click();
    await review.getByText("Submitted for editorial review.",{exact:false}).waitFor();
    assert.equal(submits.length,1);assert.equal(submits[0].sha256,notice.sha256);
    assert.equal(submits[0].response,"challenge");
    await review.getByText("Published community reviews").click();
    await review.getByText("<img src=x onerror=alert(1)>",{exact:true}).waitFor();
    assert.equal(await review.locator("img").count(),0);
    assert.equal(await review.locator('a[href^="javascript:"]').count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    actor=null;await page.reload();await review.getByRole("button",{name:"Sign in with GitHub"}).waitFor();
    await challenge.click();
    await review.getByText("sign in with GitHub first",{exact:false}).waitFor();
    assert.equal(submits.length,1);
    enabled=false;await page.reload();await card.getByRole("heading",{level:2}).waitFor();
    assert.equal(await card.locator(".community-review").count(),0);
    enabled=true;
    actor={login:"test-developer",editor:false};
    for(const change of [{summary:"Modified fixture"},{version:"99.0"},{sha256:"0".repeat(64)}]){
      replacement={...notice,...change};
      await page.reload();
      await card.locator(".integrity-summary").click();
      await card.getByRole("button",{name:"Verify hash in browser"}).click();
      await card.locator(".verify-status.error").waitFor();
      assert.match(await card.locator(".verify-status").textContent(),/mismatch/i);
      assert.equal(await page.locator(".community-review").count(),0);
    }
    console.log("PASS: altered summary, version and digest block verification and review controls");
    console.log("PASS: challenge form, consent, exact digest, literal hostile text, unsafe link suppression, responsive width, anonymous gating, disabled flag");
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

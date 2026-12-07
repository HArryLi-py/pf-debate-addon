const test=require("node:test");
const assert=require("node:assert/strict");
test("registry supports exact DOI matches, never requests a user-supplied host",async()=>{
  const page=require("node:fs").readFileSync("Audio.html","utf8");
  const registry=page.slice(page.indexOf("const cleanEvidence"),page.indexOf("let searchRevision"));
  const searchEvidence=require("node:vm").runInNewContext(registry+"\nsearchEvidence",{URL,AbortSignal});
  const work={DOI:"10.1234/PF",title:["Paper"],author:[{family:"Jones"}],published:{"date-parts":[[2024]]},abstract:"<p>Text</p>"};
  const request=async url=>{
    assert.equal(url.origin,"https://api.crossref.org");
    return Response.json({message:url.search ? {items:[work]} : work});
  };
  const exact=await searchEvidence("https://doi.org/10.1234/pf",request);
  assert.equal(exact.items[0].year,2024);
  assert.equal(exact.items[0].abstract,"Text");
  assert.equal((await searchEvidence("10.1234/wrong",request)).items.length,0);
  assert.equal((await searchEvidence("https://example.org/page",request)).exact,false);
});
test("speech language independent of analysis language and PF strategy context present",async()=>{
  const {speechOptions,flowMessages}=await import("../functions/flow.mjs");
  assert.equal(speechOptions({spoken:"en"}).language,"en");
  assert.match(speechOptions({spoken:"en"}).initial_prompt,/frontline/);
  assert.equal(speechOptions({spoken:"auto"}).language,undefined);
  assert.equal(speechOptions({spoken:"zh"}).initial_prompt,undefined);
  const prompt=flowMessages({phase:1},{lines:[],zh:true})[0].content;
  for(const word of ["double turns","citation","counterplans","collapse","Simplified Chinese"])assert.ok(prompt.includes(word));
});

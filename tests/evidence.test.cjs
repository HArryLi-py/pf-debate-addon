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

const page=require("node:fs").readFileSync("Audio.html","utf8");
const detector=page.slice(page.indexOf("function evidenceParts"),page.indexOf("function refreshEvidence"));
const {evidenceParts,collectEvidence}=require("node:vm").runInNewContext(detector+"\n({evidenceParts,collectEvidence})");
test("split independent English and Chinese citations without breaking decimals or author names",()=>{
  const parts=evidenceParts("Dr. Smith et al. (2022) found a 3.7% decline. Jones ’23 finds the opposite; 调查显示，增幅为百分之三。");
  assert.equal(parts.length,3);
  assert.equal(parts[0].year,"2022");
  assert.match(parts[0].text,/Dr\. Smith et al\..*3\.7%/);
  assert.equal(parts[1].year,"’23");
  assert.equal(parts[2].source,true);
  assert.equal(evidenceParts("In summary, weigh our impact first. We have 30 seconds for prep.").length,0);
  assert.equal(evidenceParts("Costs fell by twenty percent.")[0].source,false);
  assert.equal(evidenceParts("According to Jones, prices fell, but according to Chan, prices rose.").length,2);
});
test("combine split attribution and statistic only for adjacent speech of one seat and phase",()=>{
  const base={phase:1,role:"Pro-1"};
  const a={...base,id:1,text:"According to Smith (2023), attendance rose by"};
  const b={...base,id:2,text:"12% in rural districts."};
  const rows=collectEvidence([a,b]);
  assert.equal(rows.length,1);
  assert.equal(rows[0].text,a.text+"\n"+b.text);
  assert.equal(a.text.endsWith("by"),true);
  for(const change of [{phase:2},{role:"Con-1"},{manual:true}])
    assert.equal(collectEvidence([a,{...b,...change}]).length,2);
  assert.equal(collectEvidence([]).length,0);
});

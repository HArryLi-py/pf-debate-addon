const test=require("node:test"), assert=require("node:assert/strict");
const {apply}=require("../functions/room");
test("judge AI requires opt-in per run, excludes prep and clears with the round",async()=>{
 const {checkFlow}=await import("../functions/flow.mjs");
 let room={};
 function op(uid,op,data={}){
   room=apply(structuredClone(room),uid,{op,revision:room.view?.revision,...data},1000);
   return room.view;
 }
 op("j","join",{role:"Judge",proof:"b".repeat(64)});
 op("s","join",{role:"Pro-1"});
 op("a","join",{role:"Audience"});
 assert.throws(()=>op("s","assistant",{value:true}));
 const run=op("j","assistant",{value:true}).aiRun;
 const a={op:"speech",run,epoch:room.view.epoch,speaker:"s",audio:"UklGRg=="};
 const check=(u="j")=>checkFlow(room.view,u,a,1001);
 assert.throws(()=>check());
 assert.throws(()=>op("a","consent",{value:true,run}));
 op("s","consent",{value:true,run});check();
 assert.throws(()=>check("a"));assert.throws(()=>check("s"));
 op("j","prep",{side:"Pro"});assert.throws(()=>check());
 op("j","stopPrep");check();
 op("s","consent",{value:false,run});assert.throws(()=>check());
 op("j","assistant",{value:false});op("j","assistant",{value:true});
 assert.throws(()=>op("s","consent",{value:true,run}));
 op("j","reset");assert.throws(()=>check());assert.equal(room.view.ai,"");
});
test("flow filters unknown citations and one-sided clashes",async()=>{
 const {grounded,flowMessages}=await import("../functions/flow.mjs");
 const lines=[{id:1,role:"Pro-1",phase:1,text:"A"},{id:2,role:"Con-2",phase:11,text:"B"}];
 const findings=grounded({pro:[{text:"bad",refs:[90]}],con:[],clash:[{text:"single",refs:[1]},{text:"disagreement",refs:[2,1,2,88]}],weigh:[]},lines);
 assert.equal(findings.pro.length,0);
 assert.deepEqual(findings.clash,[{text:"disagreement",refs:[2,1]}]);
 const message=flowMessages({topic:"transport",phase:11},{lines,zh:true})[1].content;
 assert.match(message,/Con Final Focus/);assert.match(message,/transport/);
});

test("PF settings use a constrained analysis focus and requested output language",async()=>{
 const {flowMessages}=await import("../functions/flow.mjs");
 const prompt=(focus,zh)=>flowMessages({phase:1},{lines:[],focus,zh})[0].content;
 assert.match(prompt('clash',true),/consequential clashes/);
 assert.match(prompt('weigh',false),/impact comparison/);
 assert.match(prompt('rebuttal',true),/frontline chains/);
 assert.match(prompt('balanced',false),/Write in English/);
 assert.match(prompt('balanced',true),/Simplified Chinese/);
 assert.doesNotMatch(prompt('untrusted instructions',true),/untrusted instructions/);
});

test("partial AI output keeps cited findings and rejects malformed or empty fragments",async()=>{
 const {grounded}=await import("../functions/flow.mjs");
 const lines=[{id:1,role:"Pro-1"}];
 const finding={text:"Claim",refs:[1]};
 assert.deepEqual(grounded({pro:[finding]},lines),{pro:[finding],con:[],clash:[],weigh:[]});
 assert.throws(()=>grounded({pro:[]},lines),/format/);
 assert.throws(()=>grounded({pro:[finding],con:"broken"},lines),/format/);
});

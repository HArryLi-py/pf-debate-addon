const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const WebSocket = require('node:module').createRequire(require.resolve('../functions/package.json'))('ws');
const endpoint = process.argv[2] || 'ws://127.0.0.1:8787';
const key = createHash('sha256').update(randomUUID()).digest('hex');
const clients=[];
const origin='https://harryli-py.github.io';
async function connect(){
  const options={origin,handshakeTimeout:12000};
  if(process.env.PF_TEST_PROXY){
    const {HttpsProxyAgent}=require('node:module').createRequire(require.resolve('../functions/package.json'))('https-proxy-agent');
    options.agent=new HttpsProxyAgent(process.env.PF_TEST_PROXY);
  }
  const socket = new WebSocket(endpoint+'/room/'+key,options);
  clients.push(socket);
  await new Promise((ready,fail)=>{socket.once('open',ready);socket.once('error',fail)});
  let id=0;
  const pending=new Map();
  const client={send(op, fields={}){
    const n=++id;
    return new Promise((resolve,reject)=>{
      pending.set(n,{resolve,reject});
      socket.send(JSON.stringify({id:n,op,revision:client.view?.revision,...fields}));
    });
  },close(){socket.close()}};
  socket.on('message',raw=>{
    const m=JSON.parse(raw);
    if(m.view){client.view=m.view;return}
    const call=pending.get(m.id);pending.delete(m.id);
    if(m.error)call.reject(Error(m.error));else call.resolve(m.data);
  });
  return client;
}
async function until(test){
  const deadline=Date.now()+5000;
  while(!test()){
    if(Date.now()>deadline)throw Error('view timeout');
    await new Promise(r=>setTimeout(r,25));
  }
}
async function run(){
  const [a,b,j,c]=await Promise.all(Array.from({length:4},connect));
  await assert.rejects(a.send('token'),/expired/);
  await assert.rejects(j.send('join',{role:'Judge',proof:key}),/owner-required/);
  const owner=require('node:fs').readFileSync(0,'utf8').trim();
  await j.send('join',{role:'Judge',proof:key,owner});
  const codes=await j.send('codes');
  await assert.rejects(a.send('join',{role:'Pro-1',teamCode:codes.Con}),/team-key/);
  const contested=await Promise.allSettled([a,b].map(x=>x.send('join',{role:'Pro-1',teamCode:codes.Pro})));
  assert.equal(contested.filter(x=>x.status==='fulfilled').length,1);
  const [p,q]=contested[0].status==='fulfilled'?[a,b]:[b,a];
  await q.send('join',{role:'Audience'});
  await c.send('join',{role:'Con-1',teamCode:codes.Con});
  await assert.rejects(q.send('codes'),/denied/);
  await until(()=>Object.keys(p.view.members).length===4);
  assert.equal(p.view.judge,undefined);
  await assert.rejects(q.send('reset'),/denied/);
  await assert.rejects(q.send('token',{team:true}),/denied/);
  await assert.rejects(q.send('assistant',{value:true}),/denied/);
  await j.send('assistant',{value:true});
  const run=j.view.aiRun,epoch=j.view.epoch,speaker=contested.find(x=>x.status==='fulfilled').value.uid;
  const sample={run,epoch,speaker,audio:'UklGRg=='};
  await assert.rejects(j.send('speech',sample),/denied/);
  await p.send('consent',{value:true,run});
  await assert.rejects(q.send('speech',sample),/denied/);
  if(process.env.PF_AI_SAMPLE){
    const audio=require('fs').readFileSync(process.env.PF_AI_SAMPLE).toString('base64');
    const {text}=await j.send('speech',{...sample,audio});
    assert.match(text,/bus|school|attendance/i);
    const lines=[{id:1,role:'Pro-1',phase:1,text},{id:2,role:'Con-1',phase:2,text:'Free fares do not improve attendance. Rural students have no bus route, so adding routes matters more than changing prices.'}];
    const summary=await j.send('flow',{lines,run,epoch,zh:true});
    assert.ok(summary.pro.length && summary.con.length && summary.clash.length);
    assert.match(summary.clash[0].text,/[^\x00-\x7F]/);
    console.log('AI sample',text,summary.clash[0]);
    assert.ok(!JSON.stringify(j.view).includes(text));
  }
  await p.send('consent',{value:false,run});
  await assert.rejects(j.send('speech',sample),/denied/);
  await j.send('assistant',{value:false});
  await j.send('next');
  await until(()=>q.view.phase===2);
  await j.send('prep',{side:'Pro'});
  await until(()=>p.view.Pro.end>0);
  await j.send('stopPrep');
  await c.send('chat',{text:'integration'});
  await until(()=>p.view.chat?.[0]?.text==='integration');
  if(process.argv.includes('--test-media')){
    const pub=await p.send('token'),pro=await p.send('token',{team:true}),con=await c.send('token',{team:true});
    assert.match(pro.token,/^007/);
    assert.equal(new Set([pub.channel,pro.channel,con.channel]).size,3);
  }else await assert.rejects(p.send('token'),/media-unconfigured/);
  const session=contested.find(x=>x.status==='fulfilled').value;
  p.close();
  const fresh=await connect();
  await assert.rejects(fresh.send('resume',{uid:session.uid,secret:'bad'}),/expired/);
  await fresh.send('resume',session);
  assert.equal(fresh.view.members[session.uid].role,'Pro-1');
  assert.ok((await fresh.send('lobby')).taken.includes('Pro-1'));
  await fresh.send('leave');
  await until(()=>Object.keys(q.view.members).length===3);
  const replacement=await connect();
  await replacement.send('join',{role:'Pro-1',teamCode:codes.Pro});
  await j.send('reset');
  assert.equal(Object.keys(j.view.members).length,1);
  assert.deepEqual(j.view.chat,[]);
  assert.equal(j.view.topic,'');
  const late=await connect();
  await assert.rejects(late.send('join',{role:'Pro-1',teamCode:codes.Pro}),/team-key/);
  await assert.rejects(late.send('resume',session),/expired/);
  await j.send('leave');
  console.log('PASS: concurrent claims, permissions, clocks, chat, media isolation, disconnect, reclaim, reset');
}
const timer=setTimeout(()=>{console.error('Timed out');process.exit(1)},95000);
run().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>{
  clearTimeout(timer);
  clients.forEach(s=>s.terminate());
});

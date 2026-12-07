const { chromium } = require("playwright"),
  fs = require("fs"),
  assert = require("node:assert/strict"),
  read = (f) => fs.readFileSync(f + ".html", "utf8");
(async () => {
  const b = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--disable-background-networking"],
  });
  try {
    const p = await b.newPage(),
      errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("**/*", (r) => r.abort());
    const google =
      '<script>window.calls=[];window.google={script:{run:new Proxy({},{get(o,k){return (...args)=>{if(k==="withSuccessHandler")o.cb=args[0];else if(k!=="withFailureHandler"){calls.push([k,args]);let cb=o.cb;o.cb=null;if(cb)cb(({ping:"pong",getSettings:{language:"zh"},getRoundId:"doc-demo",generateCard:"success",docChat:{language:"zh",name:"Test",uid:"id",items:args[0]?[{n:"Test",uid:"id",t:args[0].text}]:[]}})[k])}return google.script.run}}})}}</script>';
    await p.setContent(google + read("Sidebar"));
    const a = await p.evaluate(async () => {
      const result = {
        status: $("status").textContent,
        link: $("audioLink").href,
      };
      $("destination").value = "append";
      $("saveSettingsBtn").click();
      for (const k of ["title", "quote", "citation"]) $(k).value = "test";
      $("genBtn").click();
      $("prepStart").click();
      $("debStart").click();
      await new Promise((r) => setTimeout(r, 1100));
      $("prepPause").click();
      $("debPause").click();
      return {
        ...result,
        save: calls.find((x) => x[0] === "setSettings")[1][0].cardDestination,
        end: $("status").textContent,
        times: [$("prepDisp").textContent, $("debDisp").textContent],
      };
    });
    console.log(a, errors);
    assert.equal(a.save, "append");
    assert.match(a.link, /lang=zh#room=doc-demo/);
    assert.equal(a.status, "pong");
    await p.click("#phoneToggle");
    const qr=async()=>p.evaluate(()=>$("phoneCanvas").toDataURL());
    const originalQR=await qr();
    assert(originalQR.length>1000);
    await p.fill("#roomCode","PF / 甲 + 2026");
    assert.notEqual(await qr(),originalQR);
    assert.equal(new URLSearchParams(new URL(await p.getAttribute("#audioLink","href")).hash.slice(1)).get("room"),"PF / 甲 + 2026");
    await p.fill("#roomCode","");
    assert.equal(await qr(),originalQR);
    await p.click("#phoneToggle");
    assert(await p.isHidden("#phonePanel"));
    assert.equal(a.end, "success");
    assert.deepEqual(a.times, ["02:59", "03:59"]);
    await p.goto("about:blank");
    await p.setContent(google + read("Chat"));
    await p.fill("#chatInput", "<hello>");
    await p.click("#chatSendBtn");
    assert.equal(await p.locator(".bubble").textContent(), "<hello>");
    console.log("chat OK");
    await p.goto("about:blank");
    await p.setContent(
      read("Audio")
        .replace(/<script>[\s\S]*?<\/script>/, "")
        .replace("init().catch(fail);", "renderClaim();"),
    );
    console.log("page errors", errors);
    const result = await p.evaluate(async () => {
      let writes = [],
        closed = 0,
        departed = 0,
        devices = 0,
        sub;
      const fake = () => ({
        stop() {},
        close() {
          closed++;
        },
        play() {},
        getVolumeLevel() {
          return 0;
        },
      });
      window.AgoraRTC = {
        createClient: () => ({
          remoteUsers: [],
          localTracks: [],
          on() {},
          join() {},
          async publish(x) {
            this.localTracks.push(x);
          },
          async unpublish() {},
          removeAllListeners() {},
          async leave() {
            departed++;
          },
        }),
        async createMicrophoneAudioTrack() {
          devices++;
          return fake();
        },
        async createCameraVideoTrack() {
          devices++;
          return fake();
        },
      };
      const v = {
        members: { u: { name: "A", role: "Pro-1", id: 101 } },
        phase: 1,
        revision: 1,
        Pro: { ms: 180000, end: 0 },
        Con: { ms: 180000, end: 0 },
        timer: { ms: 240000, end: 0 },
      };
      uid = "u";
      $("invite").value = "test";
      credentials=async()=>({key:'test'});
      openRoom = async () => ({
        number:"1234 5678 9012",
        request: async a=>{
          if(a.op==='lobby')return {created:true,taken:[]};
          if(a.op==='token')return {uid:101,channel:a.team?'private':'public'};
          writes.push(a.op);
          return {uid:'u'};
        },
        listen(fn){
          sub=()=>fn(structuredClone(v));
          sub();
          return ()=>{};
        },
        close(){}
      });
      await claimSeat("Pro-1");
      await new Promise((r) => setTimeout(r, 25));
      const result = {
        connections: media.length,
        devices,
        hidden: $("permPanel").hidden,
        display: $("timerNum").textContent,
      };
      $("qrOpen").click();
      result.inviteQR=$("qrDialog").open&&$("qrCanvas").width>160;
      $("qrClose").click();
      result.title=document.title;
      result.controls=["micAllBtn","micTeamBtn","camBtn"].every(id=>!$(id).hidden&&!$(id).disabled&&$(id).querySelector("svg"));
      await $("micAllBtn").onclick();
      result.live=$("micAllBtn").getAttribute("aria-pressed");
      result.mode = mode;
      v.Pro.end = Date.now() + 10000;
      sub();
      result.muted = !mic;
      result.prepUI=$("phNext").disabled&&$("tReset").disabled&&$("timerNum").textContent==="00:10"&&$("nowSpeaking").textContent.includes("Prep");
      await toggleDevice("all");
      result.blocked = !mic;
      await $("micTeamBtn").onclick();
      result.team = mode;
      await $("camBtn").onclick();
      result.privateCameraBlocked=!cam;
      v.Pro.end=0;sub();
      await $("camBtn").onclick();
      v.members.c={id:202,role:"Con-2",name:"C"};sub();
      result.cameraKept=!!cam;
      result.clockRestored=$("timerNum").textContent==="04:00"&&!$("phNext").disabled;
      v.phase=2;sub();
      await toggleDevice("all");
      result.outOfTurnBlocked=!mic;
      await leave();
      return { ...result, writes, closed, departed, devices, role: myRole };
    });
    console.log(result, errors);
    assert.deepEqual(errors, []);
    assert.deepEqual(result, {
      inviteQR:true,title:"Debate room #1234 5678 9012",controls:true,live:"true",
      connections: 2,
      devices: 3,privateCameraBlocked:true,cameraKept:true,outOfTurnBlocked:true,
      hidden: true,
      display: "04:00",
      mode: "all",
      muted: true,prepUI:true,clockRestored:true,
      blocked: true,
      team: "team",
      writes: ["join", "leave"],
      closed: 3,
      departed: 2,
      role: "",
    });
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.log(e.message.slice(0, 1100));
  process.exitCode = 1;
});

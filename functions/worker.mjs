import {checkFlow,infer} from "./flow.mjs";
import { DurableObject } from "cloudflare:workers";
import rtc from "agora-token/src/RtcTokenBuilder2.js";
import roomLogic from "./room.js";

const { apply, route, hash } = roomLogic;
// Only the judge receives team codes. No credentials are stored in the broadcast view.
function rotate(root) {
  root.codes = {Pro:crypto.randomUUID().slice(0,18), Con:crypto.randomUUID().slice(0,18)};
  root.sessions = {};
}
function requireAccess(ok, error="denied") { if (!ok) throw Error(error); }
const appId = "6fb557c64dc04c578ea45bbc0f29cac0";
const hasCertificate = env => /^[0-9a-f]{32}$/i.test(env.AGORA_SIGNING_KEY?.trim() || "");

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/health") {
      return Response.json({ service: "pf-room", media: hasCertificate(env) }, {
        headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" }
      });
    }
    const key = pathname.match(/^\/room\/([a-f0-9]{64})$/)?.[1];
    if (!key || request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return new Response("Expected a room socket", {status: 400});
    if (request.headers.get("Origin") !== env.SITE_ORIGIN)
      return new Response("Invalid origin", {status: 403});
    return env.ROOMS.get(env.ROOMS.idFromName("secure-v2:"+key)).fetch(request);
  }
};

export class DebateRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS state(id INTEGER PRIMARY KEY, data TEXT NOT NULL)");
  }

  fetch() {
    if (this.ctx.getWebSockets().length >= 110) return new Response("Full", {status: 429});
    const [client, server] = Object.values(new WebSocketPair());
    server.serializeAttachment({ uid: crypto.randomUUID(), start: Date.now(), count: 0 });
    this.ctx.acceptWebSocket(server);
    return new Response(null, {status: 101, webSocket: client});
  }

  read() {
    const row = this.sql.exec("SELECT data FROM state WHERE id = 1").toArray()[0];
    return row ? JSON.parse(row.data) : {};
  }

  // Synchronous SQLite access keeps each state transition in one event turn.
  save(root, notify = true) {
    this.sql.exec("INSERT OR REPLACE INTO state(id,data) VALUES(1,?)", JSON.stringify(root));
    if (!notify) return;
    const packet = JSON.stringify({view:root.view});
    for (const peer of this.ctx.getWebSockets()) {
      const id = peer.deserializeAttachment().uid;
      if (!root.view.members[id]) continue;
      try { peer.send(packet); } catch { /* disconnect cleanup handles closed peers */ }
    }
  }

  ticket(root, uid, team) {
    const r = route(root.view, uid, this.ctx.id.toString(), team, Date.now());
    if (!hasCertificate(this.env)) throw Error("media-unconfigured");
    const role = r.viewer ? rtc.Role.SUBSCRIBER : rtc.Role.PUBLISHER;
    const token = rtc.RtcTokenBuilder.buildTokenWithUid(
      appId, this.env.AGORA_SIGNING_KEY.trim(), r.channel, r.id, role, 600, 600
    );
    if (!token) throw Error("media-unconfigured");
    return {appId, channel:r.channel, uid:r.id, token};
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== "string" || raw.length > 550000) return ws.close(1009,"size");
    const session = ws.deserializeAttachment();
    let {uid} = session;
    const now = Date.now();
    if (now - session.start >= 10000) { session.start = now; session.count = 0; }
    if (++session.count > 60) return ws.close(1008,"rate");
    ws.serializeAttachment(session);
    let id;
    try {
      const action = JSON.parse(raw);
      if (!Number.isSafeInteger(action.id)) throw Error("invalid");
      id = action.id;
      if(raw.length>8192 && action.op!=="speech" && action.op!=="flow")throw Error("invalid");
      const root = this.read();
      if(action.op==="speech"||action.op==="flow"){
        checkFlow(root.view,uid,action,now);
        const audio=action.op==="speech";
        requireAccess(audio||raw.length<85000);
        const quota=root.aiUsage||={since:now,speech:0,flow:0};
        if(now-quota.since>=60000){quota.since=now;quota.speech=quota.flow=0}
        requireAccess(++quota[action.op]<=(audio?30:4),"rate");
        this.save(root,false);
        let data;
        try{data=await infer(this.env.AI,root.view,action)}
        catch(error){
          const reason=String(error.message);
          if (/quota|allocation|neurons|daily limit/i.test(reason)) throw Error("ai-quota");
          if (/rate.limit|too many requests|429/i.test(reason)) throw Error("rate");
          if (reason==="format" || error instanceof SyntaxError) throw Error("ai-format");
          if (/unauthorized|permission|forbidden/i.test(reason)) throw Error("ai-access");
          throw Error("ai-unavailable");
        }
        // A prep transition may occur during inference. The input was already
        // authenticated before prep. Still recheck the run, seat and consent.
        checkFlow(this.read().view,uid,action,Date.now(),true);
        requireAccess(ws.deserializeAttachment().uid===uid);
        ws.send(JSON.stringify({id,data}));
        return;
      }
      if (action.op === "lobby") {
        const taken = root.secure ? Object.values(root.view.members).filter(m=>m.until>now).map(m=>m.role).filter(r=>r!=="Audience") : [];
        ws.send(JSON.stringify({id,now,data:{created:!!root.secure,taken}}));
        return;
      }
      if (!root.secure && action.op === "join") {
        requireAccess(action.role==="Judge" && typeof action.owner==="string" &&
          !!this.env.OWNER_DIGEST && hash(action.owner)===this.env.OWNER_DIGEST,"owner-required");
        // Never import chat, permissions or first-claim credentials from a legacy room.
        for (const k of Object.keys(root)) delete root[k];
        root.secure=true;
        rotate(root);
      }
      requireAccess(root.secure,"expired");
      if (action.op === "join" && action.role!=="Judge" && action.role!=="Audience") {
        const side=String(action.role).split("-")[0];
        requireAccess(Object.hasOwn(root.codes,side) && root.codes[side]===action.teamCode,"team-key");
      }
      if (action.op === "resume") {
        const target=action.uid;
        requireAccess(!root.view.members[uid] && typeof target==="string" &&
          Object.hasOwn(root.sessions,target) && root.sessions[target]===hash(String(action.secret)) &&
          root.view.members[target]?.until>now,"expired");
        for (const peer of this.ctx.getWebSockets()) {
          if (peer.deserializeAttachment().uid===target) {
            peer.serializeAttachment({...peer.deserializeAttachment(),uid:crypto.randomUUID()});
            peer.close(4002,"replaced");
          }
        }
        session.uid=uid=target;
        ws.serializeAttachment(session);
        action.op="heartbeat";
        this.save(apply(root,uid,action,now));
        ws.send(JSON.stringify({id,now,data:{uid}}));
        return;
      }
      if(action.op==="codes"){
        requireAccess(root.view.members[uid]?.role==="Judge" && root.view.members[uid].until>now);
        ws.send(JSON.stringify({id,now,data:root.codes}));
        return;
      }
      if (action.op === "token") {
        const budget = root.budget ||= {start:now,count:0};
        if(now-budget.start>=60000){budget.start=now;budget.count=0}
        requireAccess(++budget.count<=240,"rate");
        if(!session.window || now-session.window>=60000){session.window=now;session.tokens=0}
        requireAccess(++session.tokens<=16,"rate");
        ws.serializeAttachment(session);
        const data = this.ticket(root, uid, action.team === true);
        this.save(root,false);
        ws.send(JSON.stringify({id,now,data}));
        return;
      }
      const before = JSON.stringify([root.view?.revision,root.view?.Pro,root.view?.Con,Object.keys(root.view?.members||{})]);
      apply(root,uid,action,now);
      const v = root.view;
      const data={uid};
      if(action.op==="reset"){
        const current=root.sessions[uid];
        rotate(root);
        root.sessions[uid]=current;
      }
      if(action.op==="join"){
        data.secret=crypto.randomUUID();
        root.sessions[uid]=hash(data.secret);
      }
      for(const key of Object.keys(root.sessions)) if(!v.members[key])delete root.sessions[key];
      const after = JSON.stringify([v.revision,v.Pro,v.Con,Object.keys(v.members)]);
      this.save(root, action.op !== "heartbeat" || before !== after);
      if (action.op === "reset") {
        for (const peer of this.ctx.getWebSockets())
          if (peer.deserializeAttachment().uid !== uid) peer.close(4001,"reset");
      }
      ws.send(JSON.stringify({id,now,data}));
    } catch (error) {
      const known = ["ai-unavailable","ai-quota","ai-format","ai-access","owner-required","team-key","rate","seat-taken","already-joined","denied","judge-key","full","expired","stale","running","phase","exhausted","message","media-unconfigured"];
      ws.send(JSON.stringify({id,error:known.includes(error.message)?error.message:"invalid"}));
    }
  }

  // Unexpected closure keeps the lease until expiry. Explicit leave releases immediately.
  webSocketClose(ws) {
    try { ws.close(1000,"closed"); } catch { /* already closed */ }
  }
  webSocketError(ws) { this.webSocketClose(ws); }
}

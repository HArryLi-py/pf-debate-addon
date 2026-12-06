import { DurableObject } from "cloudflare:workers";
import rtc from "agora-token/src/RtcTokenBuilder2.js";
import roomLogic from "./room.js";

const { apply, route } = roomLogic;
const appId = "6fb557c64dc04c578ea45bbc0f29cac0";
const hasCertificate = env => /^[0-9a-f]{32}$/i.test(env.AGORA_CERTIFICATE?.trim() || "");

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
    return env.ROOMS.get(env.ROOMS.idFromName(key)).fetch(request);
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
      appId, this.env.AGORA_CERTIFICATE.trim(), r.channel, r.id, role, 600, 600
    );
    if (!token) throw Error("media-unconfigured");
    return {appId, channel:r.channel, uid:r.id, token};
  }

  webSocketMessage(ws, raw) {
    if (typeof raw !== "string" || raw.length > 8192) return ws.close(1009,"size");
    const session = ws.deserializeAttachment();
    const {uid} = session;
    const now = Date.now();
    if (now - session.start >= 10000) { session.start = now; session.count = 0; }
    if (++session.count > 60) return ws.close(1008,"rate");
    ws.serializeAttachment(session);
    let id;
    try {
      const action = JSON.parse(raw);
      if (!Number.isSafeInteger(action.id)) throw Error("invalid");
      id = action.id;
      const root = this.read();
      if (action.op === "token") {
        const data = this.ticket(root, uid, action.team === true);
        ws.send(JSON.stringify({id,now,data}));
        return;
      }
      const before = JSON.stringify([root.view?.revision,root.view?.Pro,root.view?.Con,Object.keys(root.view?.members||{})]);
      apply(root,uid,action,now);
      const v = root.view;
      const after = JSON.stringify([v.revision,v.Pro,v.Con,Object.keys(v.members)]);
      this.save(root, action.op !== "heartbeat" || before !== after);
      if (action.op === "reset") {
        for (const peer of this.ctx.getWebSockets())
          if (peer.deserializeAttachment().uid !== uid) peer.close(4001,"reset");
      }
      ws.send(JSON.stringify({id,now,data:{uid}}));
    } catch (error) {
      const known = ["seat-taken","already-joined","denied","judge-key","full","expired","stale","running","phase","exhausted","message","media-unconfigured"];
      ws.send(JSON.stringify({id,error:known.includes(error.message)?error.message:"invalid"}));
    }
  }

  webSocketClose(ws) {
    const {uid} = ws.deserializeAttachment();
    const root = this.read();
    if (!root.view?.members?.[uid]) return;
    delete root.view.members[uid];
    delete root.view.grants[uid];
    this.save(root);
  }

  webSocketError(ws) { this.webSocketClose(ws); }
}

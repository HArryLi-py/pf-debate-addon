const { createHash } = require("node:crypto");
const hash = (s) => createHash("sha256").update(s).digest("hex");
const secs = [240, 240, 180, 240, 240, 180, 180, 180, 180, 120, 120];
const ids = {
  "Pro-1": 101,
  "Pro-2": 102,
  "Con-1": 201,
  "Con-2": 202,
  Judge: 301,
};
const sides = ["Pro", "Con"];
const clock = (ms) => ({ ms, end: 0 });
const left = (c, now) => (c.end ? Math.max(0, c.end - now) : c.ms);
function reset(v) {
  Object.assign(v, {
    phase: 1,
    timer: clock(secs[0] * 1000),
    Pro: clock(180000),
    Con: clock(180000),
    auto: false,
    grants: {},
    chat: [], topic: "", ai: "", aiRun: 0,
    epoch: (v.epoch || 0) + 1,
    revision: (v.revision || 0) + 1,
  });
}
function phase(v, n, now, run = false) {
  v.phase = n;
  v.timer = clock(secs[n - 1] * 1000);
  if (run) v.timer.end = now + v.timer.ms;
}
function settle(v, now) {
  for (const k of sides) if (v[k].end && v[k].end <= now) v[k] = clock(0);
  while (v.timer.end && v.timer.end <= now) {
    if (v.auto && v.phase < secs.length)
      phase(v, v.phase + 1, v.timer.end, true);
    else v.timer = clock(0);
    v.revision++;
  }
}
function seat(v, role) {
  return Object.values(v.members || {}).find((x) => x.role === role);
}
function check(condition, reason = "denied") {
  if (!condition) throw Error(reason);
}
function apply(root, uid, a, now) {
  const v = (root.view ||= {});
  if (!v.phase) reset(v);
  v.members ||= {};
  v.grants ||= {};
  for (const [key, x] of Object.entries(v.members))
    if (x.until <= now) {
      delete v.members[key];
      delete v.grants[key];
    }
  if(v.ai && !v.members[v.ai])v.ai="";
  settle(v, now);
  const m = v.members[uid];
  if (a.op === "join") {
    const r = a.role;
    check(typeof r === "string" && (Object.hasOwn(ids, r) || r === "Audience"));
    check(!m, "already-joined");
    check(r === "Audience" || !seat(v, r), "seat-taken");
    if (r === "Judge") {
      check(
        typeof a.proof === "string" &&
          /^[a-f0-9]{64}$/.test(a.proof) &&
          (!root.judge || root.judge === a.proof),
        "judge-key",
      );
      root.judge = a.proof;
    }
    check(Object.keys(v.members).length < 100, "full");
    let id = root.secure ? (v.serial = (v.serial || 1000) + 1) : ids[r] || 401;
    while (Object.values(v.members).some((x) => x.id === id)) id++;
    v.members[uid] = {
      role: r,
      id,
      name: String(a.name || "Debater").slice(0, 40),
      avatar: /^https:\/\//.test(a.avatar)
        ? String(a.avatar).slice(0, 512)
        : "",
      until: now + 90000,
    };
    return root;
  }
  check(m, "expired");
  const judge = m.role === "Judge";
  if (a.op === "leave") {
    if(v.ai===uid)v.ai="";
    delete v.members[uid];
    delete v.grants[uid];
    return root;
  }
  m.until = now + 90000;
  if (a.op === "heartbeat" || a.op === "tick") return root;
  if(a.op==="assistant"){
    check(judge && typeof a.value==="boolean");
    v.ai=a.value?uid:"";
    v.aiRun=(v.aiRun||0)+1;
    for(const x of Object.values(v.members))delete x.consent;
    return root;
  }
  if(a.op==="consent"){
    check(v.ai && a.run===v.aiRun && sides.includes(m.role.split("-")[0]) && typeof a.value==="boolean");
    m.consent=a.value?v.aiRun:0;
    return root;
  }
  if (a.op === "chat") {
    const text = String(a.text || "").trim();
    check(text && text.length <= 1000, "message");
    v.chat = [
      ...Object.values(v.chat || {}),
      { name: m.name, uid, text },
    ].slice(-100);
    return root;
  }
  if (a.op === "grant") {
    check(
      judge &&
        typeof a.target === "string" &&
        Object.hasOwn(v.members, a.target) &&
        Object.hasOwn(ids, v.members[a.target].role) &&
        a.target !== uid,
    );
    v.grants[a.target] = a.value === true;
    return root;
  }
  if (a.op === "reset") {
    check(judge);
    reset(v);
    v.members = { [uid]: m };
    delete v.sim;
    return root;
  }
  if (a.op === "simulate") {
    check(judge);
    v.sim = !v.sim;
    return root;
  }
  check(judge || v.grants[uid] === true);
  if (a.op === "topic") {
    v.topic = String(a.text || "").slice(0, 300);
    return root;
  }
  check(a.revision === v.revision, "stale");
  const prep = sides.find((k) => v[k].end);
  switch (a.op) {
    case "auto":
      v.auto = !v.auto;
      break;
    case "next":
    case "prev": {
      const n = v.phase + (a.op === "next" ? 1 : -1);
      check(n >= 1 && n <= secs.length && !prep, "phase");
      phase(v, n, now);
      break;
    }
    case "start":
      check(!prep && !v.timer.end, "running");
      v.timer.ms ||= secs[v.phase - 1] * 1000;
      v.timer.end = now + v.timer.ms;
      break;
    case "pause":
      v.timer = clock(left(v.timer, now));
      break;
    case "restart":
      phase(v, v.phase, now);
      break;
    case "prep": {
      const k = a.side;
      check(sides.includes(k) && !prep && !v.timer.end, "running");
      check(v[k].ms > 0, "exhausted");
      v[k].end = now + v[k].ms;
      break;
    }
    case "stopPrep":
      if (prep) v[prep] = clock(left(v[prep], now));
      break;
    default:
      throw Error("invalid");
  }
  v.revision++;
  return root;
}
function route(v, uid, room, team, now) {
  const m = v?.members?.[uid];
  check(m && m.until > now, "expired");
  const side = m.role.split("-")[0];
  check(!team || sides.includes(side));
  // A membership change creates a new private channel. A previous token cannot follow it.
  const members = Object.entries(v.members)
    .filter(([, x]) =>
      team ? x.role.startsWith(side + "-") : x.role !== "Audience",
    )
    .map(([k, x]) => k + x.role)
    .sort();
  const channel = hash(
    JSON.stringify([room, v.epoch, team ? side : "main", team ? members : []]),
  ).slice(0, 48);
  return { channel, id: m.id, viewer: m.role === "Audience" };
}
module.exports = { apply, route, hash, secs };

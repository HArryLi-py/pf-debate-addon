const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
const { apply, route, secs } = require("../functions/room");
const proof = "c".repeat(64);
function setup() {
  let root = {},
    now = 100000;
  function run(uid, op, args = {}) {
    root = apply(
      structuredClone(root),
      uid,
      { op, revision: root.view?.revision, ...args },
      now,
    );
    return root.view;
  }
  function host(op, args) {
    return run("j", op, args);
  }
  host("join", { role: "Judge", proof });
  return {
    host,
    run,
    get: () => root.view,
    advance: (n) => {
      now += n;
    },
  };
}
test("phase table and transitions", () => {
  const t = setup();
  assert.deepEqual(
    secs,
    JSON.parse(
      fs.readFileSync("schemas/pf-round-timing.schema.json"),
    ).sequence.map((p) => p.minutes * 60),
  );
  t.host("next");
  t.host("next");
  assert.equal(t.get().timer.ms, 180000);
  t.host("prev");
  assert.equal(t.get().timer.ms, 240000);
  t.host("start");
  t.advance(2200);
  t.host("pause");
  assert.equal(t.get().timer.ms, 237800);
  t.host("restart");
  assert.equal(t.get().timer.end, 0);
});
test("zero, restart, idempotent advance and last phase", () => {
  const t = setup();
  function elapse(n) {
    while (n > 0) {
      const dt = Math.min(n, 50000);
      t.advance(dt);
      n -= dt;
      t.host("heartbeat");
    }
  }
  t.host("start");
  elapse(240000);
  assert.deepEqual(t.get().timer, { ms: 0, end: 0 });
  t.host("start");
  assert.ok(t.get().timer.end);
  t.host("auto");
  elapse(240000);
  t.host("tick");
  t.host("tick");
  assert.equal(t.get().phase, 2);
  elapse(2400000);
  assert.equal(t.get().phase, 11);
  assert.equal(t.get().timer.end, 0);
});
test("prep cannot refill or overlap", () => {
  const t = setup();
  t.host("prep", { side: "Pro" });
  assert.throws(() => t.host("start"));
  assert.throws(() => t.host("prep", { side: "Con" }));
  t.advance(1000);
  t.host("stopPrep");
  assert.equal(t.get().Pro.ms, 179000);
  t.host("prep", { side: "Pro" });
  for (let i = 0; i < 4; i++) {
    t.advance(45000);
    t.host("tick");
  }
  assert.throws(() => t.host("prep", { side: "Pro" }), /exhausted/);
  assert.equal(t.get().Con.ms, 180000);
  t.host("reset");
  assert.equal(t.get().Pro.ms, 180000);
});
test("seats, judge, audience, stale writes and grants", () => {
  const t = setup();
  t.run("p", "join", { role: "Pro-1" });
  assert.throws(() => t.run("q", "join", { role: "Pro-1" }), /seat-taken/);
  t.run("a", "join", { role: "Audience" });
  for (const op of ["simulate", "grant", "reset", "start", "auto", "topic"])
    assert.throws(() => t.run("a", op));
  assert.throws(() => t.host("grant", { target: "a", value: true }));
  t.host("grant", { target: "p", value: true });
  const revision = t.get().revision;
  t.run("p", "next");
  assert.throws(() => t.host("next", { revision }), /stale/);
  t.host("simulate");
  assert.equal(t.get().members.p.role, "Pro-1");
  t.host("leave");
  assert.throws(() =>
    t.run("a2", "join", { role: "Judge", proof: "b".repeat(64) }),
  );
  t.run("p", "leave");
  t.run("p", "join", { role: "Audience" });
  assert.throws(() => t.run("p", "start"));
});
test("team channels separated from public and rekeyed after switch", () => {
  const t = setup();
  for (const [u, r] of Object.entries({
    p: "Pro-1",
    q: "Pro-2",
    c: "Con-1",
    a: "Audience",
  }))
    t.run(u, "join", { role: r });
  const channel = (u, private = true) =>
    route(t.get(), u, "x", private, 100000).channel;
  const pro = channel("p");
  assert.equal(pro, channel("q"));
  assert.notEqual(pro, channel("c"));
  assert.notEqual(pro, channel("p", false));
  assert.throws(() => channel("a"));
  assert.throws(() => channel("j"));
  t.run("q", "leave");
  assert.notEqual(pro, channel("p"));
  assert.throws(() => channel("q"));
  t.advance(91000);
  assert.throws(() => t.run("p", "heartbeat"), /expired/);
  t.run("n", "join", { role: "Pro-1" });
});
test("no credential in static site, no public database writes", () => {
  for (const f of ["Audio.html", "Code.gs", "firebase-config.js"])
    assert.doesNotMatch(fs.readFileSync(f, "utf8"), /APP_CERT|mkToken|doGet\(/);
  const r = require("../firebase-rules.json").rules;
  assert.equal(r[".write"], false);
  assert.equal(r[".read"], false);
  assert.match(r.pfV2.$room.view[".read"], /auth.uid/);
});

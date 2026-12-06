const test = require("node:test"),
  assert = require("node:assert/strict");
const db = require("node:module").createRequire(
  require.resolve("../functions"),
)("firebase-admin/database");

test("callable API rejects unsigned requests, handles aborted transactions and enforces membership", async () => {
  const data = {};
  let aborted = false,
    watchers = 0;
  function ref(key) {
    return {
      on(_, cb) {
        watchers++;
        return cb;
      },
      off() {
        watchers--;
      },
      child() {
        return { once: async () => ({ val: () => data[key]?.view }) };
      },
      once: async () => ({ val: () => data[key] }),
      transaction: async (fn) => {
        const next = fn(structuredClone(data[key] ?? null));
        if (!next || aborted) return { committed: false };
        data[key] = next;
        return { committed: true };
      },
    };
  }
  const previous = Object.getOwnPropertyDescriptor(db, "getDatabase");
  Object.defineProperty(db, "getDatabase", {
    configurable: true,
    value: () => ({ ref }),
  });
  try {
    const { pfRoom, pfMedia } = require("../functions");
    const call = (uid, op, extras = {}) => ({
      auth: uid ? { uid } : null,
      data: { room: "demo", op, ...extras },
    });
    await assert.rejects(pfRoom.run(call(null, "join")), /login/);
    aborted = true;
    await assert.rejects(
      pfRoom.run(call("a", "join", { role: "Pro-1" })),
      /conflict/,
    );
    aborted = false;
    const { key } = await pfRoom.run(call("a", "join", { role: "Pro-1" }));
    assert.equal(data["pfV2/" + key].view.members.a.id, 101);
    await assert.rejects(
      pfRoom.run(call("b", "join", { role: "Pro-1" })),
      /seat-taken/,
    );
    await assert.rejects(
      pfRoom.run(call("b", "join", { role: ["Judge"] })),
      /denied/,
    );
    await assert.rejects(
      pfMedia.run(call("b", "token", { team: true })),
      /expired/,
    );
    await pfRoom.run(call("b", "join", { role: "Audience" }));
    await assert.rejects(
      pfMedia.run(call("b", "token", { team: true })),
      /denied/,
    );
    assert.equal(watchers, 0);
  } finally {
    Object.defineProperty(db, "getDatabase", previous);
  }
});

const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm");
function setup() {
  const calls = [],
    rows = [],
    data = {},
    user = {},
    props = (o) => ({
      getProperty: (k) => o[k],
      setProperty: (k, v) => (o[k] = v),
    });
  const text = new Proxy(
    {},
    {
      get:
        (o, k) =>
        (...a) => {
          calls.push([k, ...a]);
          return text;
        },
    },
  );
  const para = {
    getType: () => 1,
    setHeading: (h) => calls.push(h),
    setAlignment: (a) => calls.push(a),
    editAsText: () => text,
  };
  const body = {
    getText: () => rows.join("\n"),
    appendParagraph: (s) => {
      rows.push(s);
      return para;
    },
  };
  const tab = {
    getTitle: () => "Evidence Cards",
    getId: () => "t.abc",
    asDocumentTab: () => ({
      getBody: () => body,
      newPosition: (t, n) => [t, n],
      addBookmark: (p) => {
        assert.equal(p[0], text);
        return { getId: () => "id.1" };
      },
    }),
  };
  const doc = {
    getId: () => "doc",
    getTabs: () => [{ getTitle: () => "Root", getChildTabs: () => [tab] }],
    getActiveTab: () => tab,
    getSelection: () => null,
    getCursor: () => ({
      getElement: () => para,
      insertText: (s) => {
        calls.push(s);
        return text;
      },
    }),
  };
  const ctx = {
    PropertiesService: {
      getDocumentProperties: () => props(data),
      getUserProperties: () => props(user),
    },
    DocumentApp: {
      getActiveDocument: () => doc,
      ElementType: { PARAGRAPH: 1 },
      ParagraphHeading: { HEADING1: "H1", HEADING2: "H2", NORMAL: "N" },
      HorizontalAlignment: { LEFT: "L", CENTER: "C" },
    },
    LockService: {
      getDocumentLock: () => ({ waitLock() {}, releaseLock() {} }),
    },
    Utilities: {
      getUuid: () => require("node:crypto").randomUUID(),
      newBlob: (s) => ({ getBytes: () => Buffer.from(s) }),
    },
  };
  vm.runInNewContext(fs.readFileSync("Code.gs", "utf8"), ctx);
  return { ctx, calls, rows, user, doc };
}
test("formatting, destination, cursor link and duplicate numbering", () => {
  const { ctx, calls, rows, doc, user } = setup();
  ctx.applyTitle();
  ctx.applyBlocks();
  ctx.applyNormal();
  assert.ok(
    calls.includes("L") && calls.includes("H1") && calls.includes("H2"),
  );
  rows.push("card 7: existing");
  const form = { title: "a", citation: "b", quote: "ab cd", highlight: "cd" };
  ctx.generateCard(form);
  assert.equal(rows.length, 5);
  assert.ok(calls.includes("card 8"));
  assert.equal(
    calls.at(-1)[1],
    "https://docs.google.com/document/d/doc/edit?tab=t.abc#bookmark=id.1",
  );
  assert.deepEqual(
    calls.find((x) => x[0] === "setBackgroundColor"),
    ["setBackgroundColor", 3, 4, "#FFF3A0"],
  );
  doc.getTabs = () => [];
  assert.throws(() => ctx.generateCard(form));
  ctx.setSettings({ ...ctx.getSettings(), cardDestination: "append" });
  ctx.generateCard(form);
  assert.ok(calls.includes("card 9"));
  assert.equal(user.pf_card_count, undefined);
  assert.throws(() => ctx.setSettings({ ...ctx.getSettings(), titleSize: -1 }));
});
test("chat identity and bounded shared history", () => {
  const { ctx, user } = setup();
  const one = ctx.docChat({ name: "x", text: "first" });
  delete user.pf_chat_uid;
  const two = ctx.docChat(null);
  assert.notEqual(one.uid, two.uid);
  assert.equal(two.items[0].t, "first");
  for (let i = 0; i < 10; i++)
    ctx.docChat({ name: "x", text: "哈".repeat(1000) });
  assert.ok(ctx.docChat(null).items.length <= 2);
});

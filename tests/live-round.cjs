// Opt-in live test. Uses a new random room and real Agora, Workers AI and Crossref.
// PF_AI_SAMPLE must point to a synthetic English debate WAV about school attendance.
// Supply the organizer code on stdin. Never use a personal recording.
const fs = require("fs"),
  { randomUUID } = require("crypto"),
  { chromium } = require("playwright"),
  assert = require("assert");
(async () => {
  assert(
    process.env.PF_AI_SAMPLE && fs.existsSync(process.env.PF_AI_SAMPLE),
    "Set PF_AI_SAMPLE",
  );
  const b = await chromium.launch({
    channel: "chrome",
    proxy: process.env.PF_TEST_PROXY
      ? { server: process.env.PF_TEST_PROXY }
      : undefined,
    args: [
      "--mute-audio",
      "--autoplay-policy=no-user-gesture-required",
      "--use-file-for-fake-audio-capture=" + process.env.PF_AI_SAMPLE,
      "--disable-background-timer-throttling",
      "--use-fake-device-for-media-stream",
    ],
  });
  const code = randomUUID(),
    pages = [],
    err = [];
  try {
    const roles = ["Judge", "Pro-1", "Pro-2", "Con-1", "Con-2", "Audience"];
    const [j, ...rest] = await Promise.all(
      roles.map(async (r) => {
        const p = await b.newPage({ permissions: ["microphone", "camera"] });
        pages.push(p);
        p.setDefaultTimeout(15500);
        p.on("pageerror", (e) => {
          err.push(e.name);
          console.error("page error", e.message.slice(0, 75));
        });
        await p.route("**/Audio.html?*", (route) =>
          route.fulfill({
            path: process.cwd() + "/Audio.html",
            contentType: "text/html",
          }),
        );
        await p.goto(
          "https://harryli-py.github.io/pf-debate-addon/Audio.html?lang=zh#room=" +
            code,
          { waitUntil: "domcontentloaded" },
        );
        await p.fill(
          "#pfName",
          {
            Judge: "Morgan",
            "Pro-1": "Alex",
            "Pro-2": "Jamie",
            "Con-1": "Sam",
            "Con-2": "Taylor",
          }[r] || r,
        );
        return p;
      }),
    );
    async function join(p, r, k) {
      await p.evaluate((r) => {
        void claimSeat(r);
      }, r);
      if (r !== "Audience") {
        await p
          .waitForSelector("#accessKey", { timeout: 25000 })
          .catch(async () => {
            throw Error(
              "join failed " + (await p.innerText("#claimStatus")).slice(0, 80),
            );
          });
        if (r === "Judge")
          await p.fill("#ownerKey", fs.readFileSync(0, "utf8").trim());
        await p.fill("#accessKey", k);
        await p.click("#accessOK");
      }
      await p.waitForFunction((r) => myRole === r, r);
    }
    await join(j, "Judge", randomUUID());
    const keys = await j.evaluate(() => command("codes"));
    await Promise.all(
      rest.map((p, i) =>
        join(p, roles[i + 1], keys[roles[i + 1].split("-")[0]]),
      ),
    );
    await j.waitForFunction(() => Object.keys(view.members).length === 6);
    console.log("six seats");
    const numbers = await Promise.all([j, ...rest].map((p) => p.title()));
    assert.equal(new Set(numbers).size, 1);
    assert.match(numbers[0], /^Debate room #\d{4} \d{4} \d{4}$/);
    const d = rest[0];
    await d.setViewportSize({ width: 390, height: 844 });
    assert(
      (await rest[4].isDisabled("#micAllBtn")) &&
        (await rest[4].isVisible("#camBtn")) &&
        (await rest[4].isDisabled("#camBtn")),
    );
    assert(await j.isHidden("#micTeamBtn"));
    await j.fill("#topicInput", "Schools should provide free bus transport");
    await j.locator("#topicInput").blur();
    const [pro, partner, con, other, guest] = rest;
    const wait = async (page, fn, step, timeout = 15000) => {
      try {
        await page.waitForFunction(fn, null, { timeout });
        console.log("PASS", step);
      } catch (e) {
        throw Error("Timeout: " + step);
      }
    };
    await wait(guest, () => view.topic.includes("Schools"), "topic");
    await pro.fill("#chatInput", "round check");
    await pro.click("#chatBtn");
    await wait(
      guest,
      () => $("chatList").textContent.includes("round check"),
      "chat",
    );
    await j.click("#permBtns button:first-child");
    await wait(pro, () => $("judgeCtrl").style.display === "flex", "grant");
    await pro.click("#tStart");
    await wait(guest, () => view.timer.end > 0, "timer");
    await pro.click("#tPause");
    await wait(j, () => !view.timer.end, "pause");
    await j.click("#permBtns button:first-child");
    await wait(pro, () => $("judgeCtrl").style.display === "none", "revoke");
    await wait(
      pro,
      () => media.length === 2 && media.every((x) => x.ready),
      "both channels",
      30000,
    );
    await pro.click("#camBtn");
    await wait(
      guest,
      () => $("av-Pro-1").querySelector("video")?.videoWidth > 0,
      "remote camera",
      22000,
    );
    await pro.click("#micAllBtn");
    await wait(
      j,
      () => media[0].client.remoteUsers.some((u) => u.audioTrack?.isPlaying),
      "remote public audio",
    );
    await j.click("#proPrepBtn");
    await wait(
      pro,
      () => prep() && !mic && !cam && $("camBtn").disabled,
      "prep closes A/V",
    );
    await wait(
      j,
      () => $("phNext").disabled && $("tReset").disabled && !captures.size,
      "prep lock",
    );
    await pro.click("#micTeamBtn");
    await wait(
      partner,
      () =>
        media
          .find((x) => x.team)
          .client.remoteUsers.some((u) => u.audioTrack?.isPlaying),
      "teammate hears private channel",
    );
    await j.waitForTimeout(1200);
    for (const p of [j, guest, con, other])
      assert(
        await p.evaluate(
          () =>
            !media.some((x) =>
              x.client.remoteUsers.some((u) => u.audioTrack?.isPlaying),
            ),
        ),
      );
    await j.click("#stopPrepBtn");
    await wait(pro, () => !prep() && !mic, "prep exit");
    const open = async () => {
      const done = j.waitForEvent("popup");
      await j.click("#aiBtn");
      const w = await done;
      w.setDefaultTimeout(10000);
      await w.setViewportSize({ width: 620, height: 860 });
      return w;
    };
    let w = await open();
    await w.click("#prefOpen");
    for (const [k, v] of Object.entries({
      spoken: "en",
      language: "zh",
      focus: "clash",
      interval: "manual",
      theme: "light",
    }))
      await w.selectOption("#pref-" + k, v);

    await w.click("#prefSave");
    await w.click("#flowStart");
    await j.waitForFunction(() => flowOn());
    await rest[0].click("#aiOpt");
    await rest[2].click("#aiOpt");
    await j.waitForFunction(
      () => view.members[seats["Pro-1"].key].consent === view.aiRun,
    );
    await j.click("#conPrepBtn");
    await wait(
      j,
      () =>
        prepSide() === "Con" &&
        $("flowClock").textContent === $("timerNum").textContent,
      "same prep clock in popup",
    );
    await pro.click("#micTeamBtn");
    await wait(
      partner,
      () =>
        media
          .find((x) => x.team)
          .client.remoteUsers.some((u) => u.audioTrack?.isPlaying),
      "team audio during AI",
    );
    assert(
      await j.evaluate(
        () => !captures.size && !transcript.length && !flowInFlight,
      ),
    );
    await j.click("#stopPrepBtn");
    await wait(pro, () => !prep() && !mic, "private channel muted");
    await pro.click("#micAllBtn");
    await wait(j, () => captures.size === 1, "capture public audio");
    await wait(
      j,
      () =>
        transcript.some((x) =>
          /attendance|contention|school|rebuttal/i.test(x.text),
        ),
      "English ASR over Agora",
      42000,
    );
    await pro.click("#aiOpt");
    await wait(j, () => captures.size === 0, "withdraw consent");
    await j.click("#phNext");
    await wait(pro, () => view.phase === 2 && !mic, "floor changed");
    await w.selectOption("#flowSeat", "Con-1");
    await w.fill(
      "#flowNote",
      "A 2024 survey found that 32% of rural families lack bus routes, so free fares alone cannot improve school attendance.",
    );
    await w.click("#flowAdd");
    await w.click("#evTab");
    await w.locator(".evRow").last().click();
    assert((await w.inputValue("#evQuote")).includes("32%"));
    await w.fill("#evQuery", "10.1038/nature12373");
    await w.click("#evSearch");
    await w.waitForFunction(
      () => !document.querySelector("#evSearch").disabled,
      null,
      { timeout: 22000 },
    );
    assert.equal(
      await w.locator("#evResults article").count(),
      1,
      "DOI lookup",
    );
    await w.click("#flowSummary");
    await w.click("#flowRefresh");
    await wait(
      j,
      () => !flowBusy && (flowReport.clash?.length || flowError),
      "AI response",
      65000,
    );
    console.log(
      "analysis",
      await j.evaluate(() => [flowError, flowReport.clash?.length]),
    );
    await w.locator(".flowRef").first().click();
    await w.waitForSelector("#flowLines .focus");
    await guest.evaluate(() => {
      api.close();
      void recover();
    });
    await wait(
      guest,
      () => !recovering && myRole === "Audience" && api && !api.interrupted,
      "resume",
    );
    await j.click("#aiStop");
    await wait(j, () => !flowOn(), "stop AI");
    for (let n = 3; n <= 11; n++) {
      await j.click("#phNext");
      await j.waitForFunction((n) => view.phase === n, n);
    }
    await wait(
      guest,
      () => view.phase === 11 && $("timerNum").textContent === "02:00",
      "all phases",
    );
    j.once("dialog", (d) => d.accept());
    await j.click("#resetBtn");
    await wait(
      j,
      () =>
        view.phase === 1 &&
        !view.topic &&
        !view.chat.length &&
        !transcript.length &&
        !$("evRows").children.length &&
        Object.keys(view.members).length === 1,
      "reset",
    );
    await wait(guest, () => !myRole, "release members");
    await j.waitForTimeout(300);
    assert(w.isClosed());
    console.log("browser errors", err);
    assert.equal(err.length, 0);
  } finally {
    await Promise.allSettled(pages.map((p) => p.evaluate(() => leave())));
    await b.close();
  }
})().catch((e) => {
  console.log(
    e.message.split("\n")[0].slice(0, 120),
    e.stack.split("\n").find((l) => l.includes("live-round.cjs:")),
  );
  process.exitCode = 1;
});

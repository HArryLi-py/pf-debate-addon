const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const { initializeApp } = require("firebase-admin/app");
const { getDatabase } = require("firebase-admin/database");
const { RtcRole, RtcTokenBuilder } = require("agora-token");
const { apply, route, hash } = require("./room");
initializeApp();
const certificate = defineSecret("AGORA_CERTIFICATE");
const appId = "6fb557c64dc04c578ea45bbc0f29cac0";
function context(req) {
  if (!req.auth) throw new HttpsError("unauthenticated", "login");
  const { room, ...a } = req.data || {};
  if (typeof room !== "string" || !room.trim() || room.length > 128)
    throw new HttpsError("invalid-argument", "room");
  const key = hash(room);
  return { key, ref: getDatabase().ref("pfV2/" + key), uid: req.auth.uid, a };
}
exports.pfRoom = onCall({ maxInstances: 5 }, async (req) => {
  const { ref, uid, a, key } = context(req);
  // Preload even on a cold worker. On contention the Admin SDK retries with fresh state.
  const keep = ref.on("value", () => {});
  try {
    await ref.once("value");
    let error;
    const tx = await ref.transaction(
      (root) => {
        try {
          return apply(root || {}, uid, a, Date.now());
        } catch (e) {
          error = e.message;
          return undefined;
        }
      },
      undefined,
      false,
    );
    if (!tx.committed)
      throw new HttpsError("failed-precondition", error || "conflict");
    return { key, now: Date.now() };
  } finally {
    ref.off("value", keep);
  }
});
exports.pfMedia = onCall(
  { secrets: [certificate], maxInstances: 5 },
  async (req) => {
    const { ref, uid, key, a } = context(req);
    const v = (await ref.child("view").once("value")).val();
    let r;
    try {
      r = route(v, uid, key, a.team === true, Date.now());
    } catch (e) {
      throw new HttpsError("permission-denied", e.message);
    }
    const token = RtcTokenBuilder.buildTokenWithUid(
      appId,
      certificate.value().trim(),
      r.channel,
      r.id,
      r.viewer ? RtcRole.SUBSCRIBER : RtcRole.PUBLISHER,
      600,
      600,
    );
    if (!token) throw new HttpsError("unavailable", "media");
    return { appId, channel: r.channel, uid: r.id, token };
  },
);

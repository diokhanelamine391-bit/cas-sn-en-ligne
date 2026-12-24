const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { io } = require("socket.io-client");
const { createCasServer } = require("../server");

function event(socket, name) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Événement attendu : " + name)), 6000);
    socket.once(name, value => { clearTimeout(timer); resolve(value); });
  });
}

test("deux personnes activent un accès, discutent et quittent le salon", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "cas-sn-chat-"));
  const instance = createCasServer({ mode: "free", publicUrl: "http://localhost", dataDir: directory, keys: {} });
  await new Promise(resolve => instance.server.listen(0, "127.0.0.1", resolve));
  const address = "http://127.0.0.1:" + instance.server.address().port;
  const refused = await fetch(address + "/api/bootstrap", { headers: { Origin: "https://evil.example" } });
  assert.equal(refused.status, 403);
  const refusedSocket = await fetch(address + "/socket.io/?EIO=4&transport=polling", { headers: { Origin: "https://evil.example" } });
  assert.equal(refusedSocket.status, 403);
  const sockets = [];
  async function visitor() {
    const initial = await fetch(address + "/api/bootstrap");
    const cookie = initial.headers.get("set-cookie").split(";")[0];
    const activated = await fetch(address + "/api/payments/free", { method: "POST", headers: { Cookie: cookie } });
    assert.equal((await activated.json()).access.active, true);
    const socket = io(address, { autoConnect: false, transports: ["websocket"], extraHeaders: { Cookie: cookie } });
    sockets.push(socket);
    const connected = event(socket, "connect");
    socket.connect();
    await connected;
    return socket;
  }
  try {
    const a = await visitor();
    const b = await visitor();
    const matchA = event(a, "matched"), matchB = event(b, "matched");
    a.emit("find-partner", { gender: "homme", target: "femme", topics: ["business"] });
    b.emit("find-partner", { gender: "femme", target: "homme", topics: ["tout"] });
    const firstMatch = await matchA;
    assert.equal(firstMatch.topic, "business");
    assert.equal((await matchB).partnerGender, "homme");
    const receivedA = event(a, "new-message"), receivedB = event(b, "new-message");
    a.emit("send-message", { roomId: firstMatch.roomId, text: "Bonjour !" });
    const original = await receivedA;
    assert.equal(original.sender, a.id);
    assert.equal((await receivedB).text, "Bonjour !");
    const quoted = event(a, "new-message");
    const replyResult = await new Promise((resolve, reject) => {
      b.timeout(3000).emit("send-message", { roomId: firstMatch.roomId, text: "Salut !", replyId: original.id },
        (error, result) => error ? reject(error) : resolve(result));
    });
    assert.equal(replyResult.ok, true);
    assert.equal((await quoted).reply.id, original.id);
    const invalidReply = await new Promise((resolve, reject) => {
      b.timeout(3000).emit("send-message", { roomId: firstMatch.roomId, text: "Erreur", replyId: "inconnu" },
        (error, result) => error ? reject(error) : resolve(result));
    });
    assert.equal(invalidReply.ok, false);
    const typing = event(b, "partner-typing");
    a.emit("typing", true);
    assert.equal(await typing, true);
    const recording = event(b, "partner-recording");
    a.emit("voice-recording", true);
    assert.equal(await recording, true);
    const voice = event(b, "new-voice");
    a.emit("send-voice", { roomId: firstMatch.roomId, audio: Buffer.from([1, 2, 3]), mimeType: "audio/webm" });
    assert.deepEqual((await voice).audio, Buffer.from([1, 2, 3]));
    const voiceReply = payload => new Promise((resolve, reject) => {
      a.timeout(3000).emit("send-voice", { ...payload, roomId: firstMatch.roomId }, (error, result) => {
        if (error) reject(error);
        else resolve(result);
      });
    });
    assert.equal((await voiceReply({ audio: Buffer.from([1]), mimeType: "text/html" })).ok, false);
    assert.equal((await voiceReply({ audio: Buffer.alloc(900001), mimeType: "audio/webm" })).ok, false);
    assert.equal((await voiceReply({ audio: Buffer.from([1]), mimeType: "audio/webm;codecs=opus" })).ok, true);
    assert.equal((await voiceReply({ audio: Buffer.from([1]), mimeType: 'audio/mp4;codecs="mp4a.40.2"' })).ok, true);
    const confirmation = await new Promise((resolve, reject) => {
      a.timeout(3000).emit("send-message", { roomId: firstMatch.roomId, text: "Encore !" }, (error, result) => {
        if (error) reject(error);
        else resolve(result);
      });
    });
    assert.equal(confirmation.ok, true);
    const c = await visitor();
    const waitingC = event(c, "searching");
    c.emit("find-partner", { gender: "femme", target: "homme", topics: ["business"] });
    await waitingC;
    const nextA = event(a, "matched"), nextC = event(c, "matched");
    const searchingB = event(b, "searching");
    const leftB = event(b, "partner-left");
    a.emit("next-partner", firstMatch.roomId);
    const secondMatch = await nextA;
    assert.notEqual(secondMatch.roomId, firstMatch.roomId);
    await nextC;
    assert.equal((await leftB).gender, "homme");
    await searchingB;
    const stale = await new Promise((resolve, reject) => {
      a.timeout(3000).emit("send-message", { roomId: firstMatch.roomId, text: "Ancien message" }, (error, result) => error ? reject(error) : resolve(result));
    });
    assert.equal(stale.ok, false);
    a.emit("next-partner", firstMatch.roomId);
    const searchingA = event(a, "searching");
    const leftA = event(a, "partner-left");
    c.disconnect();
    assert.equal((await leftA).gender, "femme");
    await searchingA;
    const d = await visitor();
    const rematchA = event(a, "matched"), rematchD = event(d, "matched");
    d.emit("find-partner", { gender: "femme", target: "homme", topics: ["business"] });
    await rematchA;
    await rematchD;
  } finally {
    sockets.forEach(socket => socket.disconnect());
    await new Promise(resolve => instance.close(resolve));
    for (const file of fs.readdirSync(directory)) fs.unlinkSync(path.join(directory, file));
    fs.rmdirSync(directory);
  }
});

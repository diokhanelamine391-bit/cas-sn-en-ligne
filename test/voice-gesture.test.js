const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const app = fs.readFileSync(path.join(__dirname, "../public/app.js"), "utf8");
const code = app.slice(app.indexOf("function finishVoiceRecording"), app.indexOf("// Musique d'accueil"));

function setup() {
  const elements = new Map(), sent = [], notices = [];
  let now = 1000;
  const element = id => {
    if (!elements.has(id)) {
      const handlers = {};
      elements.set(id, {
        handlers, classList: { toggle() {}, remove() {} },
        setPointerCapture() {},
        addEventListener(type, fn) { handlers[type] = fn; }
      });
    }
    return elements.get(id);
  };
  class Recorder {
    static isTypeSupported() { return true; }
    constructor() { this.state = "inactive"; this.mimeType = "audio/webm"; }
    start() { this.state = "recording"; }
    stop() {
      this.state = "inactive";
      this.ondataavailable({ data: new Blob(["son"]) });
      this.onstop();
    }
  }
  class Clock extends Date { static now() { return now; } }
  const socket = {
    connected: true, emit() {},
    timeout() { return { emit(name, payload, callback) { sent.push({ name, payload }); callback(null, { ok: true }); } }; }
  };
  const context = {
    $: element, window: { addEventListener() {} }, document: { addEventListener() {} },
    navigator: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } },
    MediaRecorder: Recorder, Blob, Date: Clock, socket, matched: true, chatRoomId: "salon-1",
    previewMode: false, setVoiceButton() {}, updateComposer() {}, showRecordingEffects() {},
    selectedReply: null, clearReply() {},
    cancelVoiceRecording() {}, toast: message => notices.push(message),
    setTimeout: () => 1, clearTimeout() {}
  };
  vm.runInNewContext("let voiceGesture=null, voiceSession=null, voiceRequest=0, voiceOpening=false;\n" + code, context);
  return {
    element, sent, notices, context, advance: () => { now += 1000; },
    async flush() { await new Promise(resolve => setImmediate(resolve)); },
    pointer(type, x) { element("voiceBtn").handlers[type]({ pointerId: 1, button: 0, clientX: x, preventDefault() {} }); }
  };
}

test("maintenir puis relâcher envoie une seule fois au bon salon", async () => {
  const ui = setup();
  ui.pointer("pointerdown", 100);
  await ui.flush();
  ui.advance();
  ui.pointer("pointerup", 100);
  await ui.flush();
  assert.equal(ui.sent.length, 1);
  assert.equal(ui.sent[0].name, "send-voice");
  assert.equal(ui.sent[0].payload.roomId, "salon-1");
});

test("glisser pour annuler et changer de salon n’envoie rien", async () => {
  const ui = setup();
  ui.pointer("pointerdown", 100);
  await ui.flush();
  ui.advance();
  ui.pointer("pointermove", 20);
  ui.pointer("pointerup", 20);
  await ui.flush();
  assert.equal(ui.sent.length, 0);
  ui.pointer("pointerdown", 100);
  await ui.flush();
  ui.advance();
  ui.context.chatRoomId = "salon-2";
  ui.pointer("pointerup", 100);
  await ui.flush();
  assert.equal(ui.sent.length, 0);
});

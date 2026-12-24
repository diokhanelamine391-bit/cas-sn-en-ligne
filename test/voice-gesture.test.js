const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const app = fs.readFileSync(path.join(__dirname, "../public/app.js"), "utf8");
const code = app.slice(app.indexOf("function finishVoiceRecording"), app.indexOf("// Musique d'accueil"));

function setup(options = {}) {
  const elements = new Map(), sent = [], notices = [];
  const recorderOptions = [], timeouts = [];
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
    static isTypeSupported(type) { return options.supportedFormats?.includes(type) ?? true; }
    constructor(stream, recorderOptionsArg = {}) {
      recorderOptions.push(recorderOptionsArg);
      if (options.throwFor?.includes(recorderOptionsArg.mimeType)) throw new Error("format indisponible");
      this.state = "inactive";
      this.mimeType = options.recorderMimeType ?? recorderOptionsArg.mimeType ?? "audio/webm";
    }
    start() { this.state = "recording"; }
    stop() {
      this.state = "inactive";
      this.ondataavailable({ data: new Blob(["son"], { type: options.chunkType ?? "" }) });
      this.onstop();
    }
  }
  class Clock extends Date { static now() { return now; } }
  const socket = {
    connected: true, emit() {},
    timeout(ms) { timeouts.push(ms); return { emit(name, payload, callback) { sent.push({ name, payload }); callback(null, { ok: true }); } }; }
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
    element, sent, notices, recorderOptions, timeouts, context, advance: () => { now += 1000; },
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

test("préfère MP4 si le téléphone le prend en charge et laisse du temps à l’envoi", async () => {
  const ui = setup({ supportedFormats: ["audio/mp4", "audio/webm;codecs=opus"] });
  ui.pointer("pointerdown", 100);
  await ui.flush();
  ui.advance();
  ui.pointer("pointerup", 100);
  await ui.flush();
  assert.equal(ui.recorderOptions[0].mimeType, "audio/mp4");
  assert.equal(ui.sent[0].payload.mimeType, "audio/mp4");
  assert.equal(ui.timeouts[0], 20000);
});

test("essaie un autre format si le constructeur refuse MP4", async () => {
  const ui = setup({ throwFor: ["audio/mp4"], supportedFormats: ["audio/mp4", "audio/webm;codecs=opus"] });
  ui.pointer("pointerdown", 100);
  await ui.flush();
  ui.advance();
  ui.pointer("pointerup", 100);
  await ui.flush();
  assert.equal(ui.recorderOptions[1].mimeType, "audio/webm;codecs=opus");
  assert.equal(ui.sent[0].payload.mimeType, "audio/webm;codecs=opus");
});

test("utilise le format réellement indiqué par les données audio", async () => {
  const ui = setup({ recorderMimeType: "", chunkType: "audio/mp4;codecs=\"mp4a.40.2\"" });
  ui.pointer("pointerdown", 100);
  await ui.flush();
  ui.advance();
  ui.pointer("pointerup", 100);
  await ui.flush();
  assert.equal(ui.sent[0].payload.mimeType, "audio/mp4;codecs=\"mp4a.40.2\"");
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

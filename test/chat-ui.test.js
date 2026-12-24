const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

test("un seul vocal est affiché après plusieurs entrées en discussion", () => {
  const app = fs.readFileSync(path.join(__dirname, "../public/app.js"), "utf8");
  function section(start, end) {
    const a = app.indexOf(start);
    const b = app.indexOf(end, a + start.length);
    assert.ok(a >= 0 && b > a);
    return app.slice(a, b);
  }
  const listeners = new Map();
  const connection = {
    id: "me",
    connected: true,
    on(name, handler) {
      const handlers = listeners.get(name) || [];
      handlers.push(handler);
      listeners.set(name, handlers);
    },
    connect() {},
    emit() {}
  };
  const nodes = {
    recordingIndicator: { hidden: true },
    chatStatus: { hidden: false },
    landing: { hidden: false },
    chatView: { hidden: true },
    locationShareBtn: { addEventListener() {} },
    locationStatus: { textContent: "" }
  };
  const voices = [];
  const context = vm.createContext({
    io: () => connection,
    $: id => nodes[id],
    window: { scrollTo() {} },
    stopWelcomeMusic() {},
    hidePartnerDeparture() {},
    stopPreview() {},
    savePreferences() {},
    searching() {},
    setPartnerActivity() {},
    playMessageSound() {},
    addVoiceMessage: (data, mine) => voices.push({ data, mine }),
    navigator: { vibrate() {} },
    canVibrate: false
  });
  vm.runInContext(
    "let socket = null, matched = true, previewMode = false, currentPrefs = null, sharedLocation = null;\n" +
    section("function bindVoiceEvents(", "function startChat(") +
    section("function startChat(", "function showLanding(") +
    section("function connectSocket()", '$("setupForm").addEventListener('),
    context
  );
  vm.runInContext(
    'connectSocket(); startChat({}); startChat({}); connectSocket();', context
  );
  assert.equal(listeners.get("new-voice").length, 1);
  assert.equal(listeners.get("partner-recording").length, 1);
  assert.equal(listeners.get("partner-typing").length, 1);
  for (const handler of listeners.get("new-voice")) {
    handler({ sender: "other", audio: new Uint8Array([1, 2, 3]) });
  }
  assert.equal(voices.length, 1);
  assert.equal(voices[0].mine, false);
});

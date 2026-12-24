const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

test("la musique continue pendant les choix et s’arrête à l’entrée du chat", async () => {
  const source = fs.readFileSync(path.join(__dirname, "../public/app.js"), "utf8");
  const start = source.indexOf('// Musique d\'accueil Cas.Sn');
  const end = source.indexOf("// Vérifier les paiements", start);
  assert.ok(start >= 0 && end > start);
  const handlers = {};
  const button = { hidden: false, textContent: "", contains: target => target === button,
    addEventListener() {} };
  const landing = { hidden: false };
  let audio;
  class AudioMock {
    constructor() { audio = this; this.paused = true; this.currentTime = 0; }
    play() { this.paused = false; return Promise.resolve(); }
    pause() { this.paused = true; }
    addEventListener() {}
  }
  const context = vm.createContext({
    Audio: AudioMock,
    communityRulesDialog: { open: false },
    $: id => id === "landing" ? landing : button,
    document: { addEventListener(name, fn) { handlers[name] = fn; } }
  });
  vm.runInContext(source.slice(start, end), context);
  await Promise.resolve();
  handlers.click({ target: {}, type: "click" });
  handlers.click({ target: {}, type: "click" });
  assert.equal(audio.paused, false);
  assert.equal(audio.loop, true);
  vm.runInContext("stopWelcomeMusic()", context);
  assert.equal(audio.paused, true);
  assert.equal(audio.currentTime, 0);
  assert.equal(button.hidden, true);
});

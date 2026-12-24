const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

test("le premier appui lance la lecture sans attendre le chargement", async () => {
  const source = fs.readFileSync(path.join(__dirname, "../public/app.js"), "utf8");
  const start = source.indexOf("function formatVoiceTime(");
  const end = source.indexOf("function renderPartnerActivity(", start);
  assert.ok(start >= 0 && end > start);
  const elements = [];
  let finishPlayback;
  let plays = 0;
  function createElement(tag) {
    const handlers = {};
    const element = {
      tag, style: {}, paused: true, currentTime: 0,
      classList: { add() {}, remove() {}, toggle() {} },
      setAttribute() {}, append() {},
      addEventListener(name, fn) { handlers[name] = fn; },
      fire(name) { return handlers[name]?.(); },
      load() { this.loaded = true; },
      pause() { this.paused = true; },
      play() {
        plays++;
        this.paused = false;
        return new Promise(resolve => { finishPlayback = resolve; });
      }
    };
    elements.push(element);
    return element;
  }
  const context = {
    document: { createElement, querySelectorAll: () => [] },
    window: {}, Blob, URL: { createObjectURL: () => "blob:test" },
    appendChatItem() {}, decorateMessage() {}, toast() {}, setTimeout, clearTimeout
  };
  vm.runInNewContext(source.slice(start, end) + '\naddVoiceMessage({audio: new Uint8Array([1, 2])}, false);', context);
  const audio = elements.find(el => el.tag === "audio");
  const play = elements.find(el => el.className === "voice-play");
  assert.equal(audio.preload, "auto");
  assert.equal(audio.loaded, true);
  assert.notEqual(audio.hidden, true);
  play.fire("click");
  assert.equal(plays, 1);
  play.fire("click");
  assert.equal(plays, 1);
  finishPlayback();
  await new Promise(resolve => setImmediate(resolve));
  play.fire("click");
  assert.equal(audio.paused, true);
});

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

test("glisser à gauche répond et un appui long ouvre le menu", () => {
  const source = fs.readFileSync(path.join(__dirname, "../public/app.js"), "utf8");
  const code = source.slice(source.indexOf("function enableMessageGestures("), source.indexOf("function decorateMessage("));
  const handlers = {}, replies = [];
  let timer, menu;
  const element = () => ({
    classList: { add() {}, remove() {} }, style: { setProperty() {}, removeProperty() {} },
    addEventListener(name, fn) { this.events ||= {}; this.events[name] = fn; },
    append(child) { this.child = child; }, remove() {}, contains() { return false; }, setPointerCapture() {}
  });
  const bubble = element();
  bubble.addEventListener = (name, fn) => { handlers[name] = fn; };
  const document = { createElement() { return element(); }, addEventListener() {}, removeEventListener() {} };
  const context = { document, setTimeout(fn) { timer = fn; return 1; }, clearTimeout() { timer = null; },
    selectReply: message => replies.push(message) };
  vm.runInNewContext("let closeActiveMessageMenu = null;\n" + code, context);
  const message = { id: "message" };
  context.enableMessageGestures(bubble, message);
  const event = (x, y = 0) => ({ button: 0, pointerId: 1, clientX: x, clientY: y, target: { closest() { return null; } } });
  handlers.pointerdown(event(100)); handlers.pointermove(event(25)); handlers.pointerup(event(25));
  assert.deepEqual(replies, [message]);
  handlers.pointerdown(event(100)); handlers.pointermove(event(100, 40)); handlers.pointerup(event(100, 40));
  assert.equal(replies.length, 1);
  handlers.pointerdown(event(100)); timer(); menu = bubble.child; handlers.pointerup(event(100));
  assert.equal(menu.className, "message-context-menu");
  menu.child.events.click();
  assert.deepEqual(replies, [message, message]);
});

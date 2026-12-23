const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

test("l’activité affiche la saisie ou l’enregistrement puis disparaît", () => {
  const app = fs.readFileSync(path.join(__dirname, "../public/app.js"), "utf8");
  const start = app.indexOf("function renderPartnerActivity()");
  const end = app.indexOf("function stopTyping()", start);
  assert.ok(start >= 0 && end > start);
  const elements = { partnerActivity: { hidden: true, dataset: {} }, partnerActivityText: {} };
  const context = vm.createContext({
    $: id => elements[id],
    matched: true,
    partnerActivity: { typing: false, voice: false },
    partnerActivityTimers: {},
    setTimeout: () => 1,
    clearTimeout() {}
  });
  vm.runInContext(app.slice(start, end), context);
  vm.runInContext('setPartnerActivity("typing", true)', context);
  assert.equal(elements.partnerActivity.hidden, false);
  assert.match(elements.partnerActivityText.textContent, /écrit/);
  vm.runInContext('setPartnerActivity("voice", true)', context);
  assert.match(elements.partnerActivityText.textContent, /enregistre un vocal/);
  assert.equal(context.partnerActivity.typing, false);
  vm.runInContext("resetPartnerActivity()", context);
  assert.equal(elements.partnerActivity.hidden, true);
});

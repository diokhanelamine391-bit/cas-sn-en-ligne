const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { openStore } = require("../lib/store");

test("seuls les signalements de personnes distinctes comptent", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "cas-sn-reports-"));
  const store = openStore(directory);
  try {
    const target = store.createVisitor().id;
    const reporter = store.createVisitor().id;
    assert.equal(store.addReport(target, target, "Test"), false);
    assert.equal(store.addReport(reporter, target, "Test"), true);
    assert.equal(store.addReport(reporter, target, "Encore"), false);
    assert.equal(store.isBlocked(target), false);
    for (let i = 0; i < 10; i++) store.addReport(store.createVisitor().id, target, "Test");
    assert.equal(store.isBlocked(target), true);
  } finally {
    store.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

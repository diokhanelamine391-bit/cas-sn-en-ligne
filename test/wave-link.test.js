const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createCasServer } = require("../server");
const { readConfig, DEFAULT_WAVE_URL, DURATION_MS } = require("../lib/config");

test("une demande Wave reste en attente jusqu’à sa validation", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "cas-sn-wave-"));
  const config = { ...readConfig({}), dataDir: directory };
  const instance = createCasServer(config);
  await new Promise(resolve => instance.server.listen(0, "127.0.0.1", resolve));
  const address = "http://127.0.0.1:" + instance.server.address().port;
  try {
    const initial = await fetch(address + "/api/bootstrap");
    const cookie = initial.headers.get("set-cookie").split(";")[0];
    const start = await initial.json();
    assert.equal(start.waveUrl, DEFAULT_WAVE_URL);
    assert.equal(start.access.active, false);
    const submitted = await fetch(address + "/api/payments/wave-request", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ reference: "TEST12345678" })
    });
    const pending = await submitted.json();
    assert.equal(pending.waveRequest.status, "pending");
    assert.equal(pending.access.active, false);
    const before = Date.now();
    instance.store.reviewWaveRequest(pending.waveRequest.id, true);
    const refreshed = await fetch(address + "/api/bootstrap", { headers: { Cookie: cookie } });
    const approved = await refreshed.json();
    assert.equal(approved.waveRequest.status, "approved");
    assert.equal(approved.access.active, true);
    assert.ok(approved.access.validUntil >= before + DURATION_MS);
    assert.throws(() => instance.store.reviewWaveRequest(pending.waveRequest.id, true));
  } finally {
    await new Promise(resolve => instance.close(resolve));
    for (const file of fs.readdirSync(directory)) fs.unlinkSync(path.join(directory, file));
    fs.rmdirSync(directory);
  }
});

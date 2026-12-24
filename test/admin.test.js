const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { readConfig } = require("../lib/config");
const { openStore } = require("../lib/store");
const { createCasServer } = require("../server");

test("l’espace propriétaire est protégé et peut bloquer puis débloquer un visiteur", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "cas-sn-admin-"));
  const store = openStore(directory);
  const visitor = store.createVisitor();
  const config = readConfig({ PAYMENT_MODE: "free", PUBLIC_URL: "http://localhost:3000", ADMIN_PASSWORD: "mot-de-passe-test-proprietaire-123" });
  const instance = createCasServer(config, { store });
  try {
    await new Promise(resolve => instance.server.listen(0, "127.0.0.1", resolve));
    const address = instance.server.address();
    const base = `http://127.0.0.1:${address.port}`;
    const origin = base;
    const authorization = "Basic " + Buffer.from("proprietaire:mot-de-passe-test-proprietaire-123").toString("base64");

    const privatePage = await fetch(base + "/admin");
    assert.equal(privatePage.status, 401);
    assert.match(privatePage.headers.get("www-authenticate"), /Cas\.Sn propriétaire/);
    const page = await fetch(base + "/admin", { headers: { Authorization: authorization } });
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Espace propriétaire/);

    const overview = await fetch(base + "/api/admin/overview", { headers: { Authorization: authorization } });
    assert.equal(overview.status, 200);
    assert.equal((await overview.json()).online, 0);

    const block = await fetch(base + "/api/admin/visitors/" + visitor.id + "/block", {
      method: "POST", headers: { Authorization: authorization, Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "Comportement signalé" })
    });
    assert.equal(block.status, 200);
    assert.equal(await store.isBlocked(visitor.id), true);

    const crossOrigin = await fetch(base + "/api/admin/visitors/" + visitor.id + "/unblock", {
      method: "POST", headers: { Authorization: authorization, Origin: "https://example.com", "Content-Type": "application/json" },
      body: JSON.stringify({})
    });
    assert.equal(crossOrigin.status, 403);

    const unblock = await fetch(base + "/api/admin/visitors/" + visitor.id + "/unblock", {
      method: "POST", headers: { Authorization: authorization, Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({})
    });
    assert.equal(unblock.status, 200);
    assert.equal(await store.isBlocked(visitor.id), false);
  } finally {
    await new Promise(resolve => instance.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

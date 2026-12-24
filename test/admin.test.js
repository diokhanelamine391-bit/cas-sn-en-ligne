const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { io } = require("socket.io-client");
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
    const initialData = await overview.json();
    assert.equal(initialData.online, 0);
    assert.equal(initialData.stats.knownVisitors, 1);
    assert.equal(initialData.stats.newVisitors24h, 1);

    const bootstrap = await fetch(base + "/api/bootstrap");
    const cookie = bootstrap.headers.get("set-cookie").split(";")[0];
    const clients = [0, 1].map(() => io(base, { autoConnect: false, transports: ["websocket"], extraHeaders: { Cookie: cookie } }));
    try {
      await Promise.all(clients.map(client => new Promise((resolve, reject) => {
        client.once("connect", resolve);
        client.once("connect_error", reject);
        client.connect();
      })));
      const initialOnline = await fetch(base + "/api/admin/overview", { headers: { Authorization: authorization } }).then(response => response.json());
      assert.equal(initialOnline.online, 1);
      assert.equal(initialOnline.visitors.length, 1);
      const shared = await new Promise(resolve => clients[0].emit("share-location", { latitude: 14.6928, longitude: -17.4467 }, resolve));
      assert.equal(shared.ok, true);
      const withLocation = await fetch(base + "/api/admin/overview", { headers: { Authorization: authorization } }).then(response => response.json());
      const connectedVisitor = withLocation.visitors.find(item => item.location);
      assert.deepEqual({ latitude: connectedVisitor.location.latitude, longitude: connectedVisitor.location.longitude }, { latitude: 14.69, longitude: -17.45 });
      const stopped = await new Promise(resolve => clients[0].emit("share-location", null, resolve));
      assert.equal(stopped.shared, false);
      const withoutLocation = await fetch(base + "/api/admin/overview", { headers: { Authorization: authorization } }).then(response => response.json());
      assert.equal(withoutLocation.visitors.some(item => item.location), false);
    } finally { clients.forEach(client => client.disconnect()); }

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

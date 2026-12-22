const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { openStore } = require("../lib/store");
const { DURATION_MS, PRICE } = require("../lib/config");
const { makePayDunya, refreshPayment } = require("../lib/payments");

test("une facture terminée active une seule fois les 72 heures", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "cas-sn-payment-"));
  const store = openStore(directory);
  try {
    const visitor = store.createVisitor();
    store.addPayment({ token: "test_1", visitorId: visitor.id, mode: "sandbox", provider: "wave", url: "https://app.paydunya.com/example" });
    const payment = store.getPayment("test_1");
    const gateway = { confirm: async () => ({ status: "completed", token: "test_1", amount: PRICE, mode: "test" }) };
    const before = Date.now();
    assert.equal(await refreshPayment(store, gateway, payment), "completed");
    const until = store.getUntil(visitor.id, "sandbox");
    assert.ok(until >= before + DURATION_MS);
    assert.equal(store.getUntil(visitor.id, "live"), 0);
    await refreshPayment(store, gateway, store.getPayment("test_1"));
    assert.equal(store.getUntil(visitor.id, "sandbox"), until);
  } finally {
    store.close();
    for (const file of fs.readdirSync(directory)) fs.unlinkSync(path.join(directory, file));
    fs.rmdirSync(directory);
  }
});

test("la facture PayDunya utilise le montant et le canal choisis", async () => {
  let sent;
  const gateway = makePayDunya({
    mode: "sandbox", publicUrl: "http://localhost:3000",
    keys: { master: "test", private: "test", token: "test" }
  }, async (url, options) => {
    sent = { url, body: JSON.parse(options.body) };
    return { ok: true, json: async () => ({
      response_code: "00", token: "test_1", response_text: "https://app.paydunya.com/sandbox-checkout/invoice/test_1"
    }) };
  });
  const result = await gateway.create("orange");
  assert.equal(result.token, "test_1");
  assert.match(sent.url, /sandbox-api\/v1\/checkout-invoice\/create$/);
  assert.equal(sent.body.invoice.total_amount, 150);
  assert.deepEqual(sent.body.invoice.channels, ["orange-money-senegal"]);
});

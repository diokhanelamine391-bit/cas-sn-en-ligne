const test = require("node:test");
const assert = require("node:assert/strict");
const { makeSasPay } = require("../lib/saspay");
const { readConfig } = require("../lib/config");
const id = "9c3f2a10-4b7e-4f1a-9d2e-9b6a7c1e4a02";

test("SasPay cible Wave Sénégal et vérifie le paiement côté serveur", async () => {
  const calls = [];
  const gateway = makeSasPay({ mode: "saspay-test", sasKey: "sk_test_example", publicUrl: "https://example.com" }, async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => url.endsWith("softpay/") ? { id, status: "PENDING" } :
      { id, status: "SUCCESS", requested_amount: "250.00", currency: "XOF", flow_direction: "INBOUND" } };
  });
  const invoice = await gateway.create("wave", { phone: "+221771234567", firstName: "Awa", lastName: "Fall", email: "awa@example.com", intent: "test-intent" });
  assert.equal(invoice.token, id);
  assert.equal(invoice.url, "");
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.network, "wave_sn");
  assert.equal(body.amount, "250.00");
  assert.deepEqual(body.customer, { phone: "+221771234567", first_name: "Awa", last_name: "Fall", email: "awa@example.com" });
  assert.equal(calls[0].options.headers["Idempotency-Key"], "test-intent");
  assert.equal((await gateway.confirm(id)).status, "completed");
  assert.match(calls[1].url, /sandbox-api.*\/verify\/$/);
});

test("un montant incorrect ne donne aucun accès", async () => {
  const gateway = makeSasPay({ mode: "saspay-live", sasKey: "sk_live_example" }, async () => ({
    ok: true, json: async () => ({ id, status: "SUCCESS", requested_amount: "1", currency: "XOF", flow_direction: "INBOUND" })
  }));
  await assert.rejects(gateway.confirm(id));
});

test("une clé de test ne permet pas le mode réel", () => {
  assert.throws(() => readConfig({ PAYMENT_MODE: "saspay-live", SASPAY_SECRET_KEY: "sk_test_example", PUBLIC_URL: "https://example.com" }));
});

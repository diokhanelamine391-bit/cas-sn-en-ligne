const test = require("node:test");
const assert = require("node:assert/strict");
const { makeSasPay } = require("../lib/saspay");
const { readConfig } = require("../lib/config");
const id = "9c3f2a10-4b7e-4f1a-9d2e-9b6a7c1e4a02";

test("SasPay ouvre une page hébergée et vérifie le paiement côté serveur", async () => {
  const calls = [];
  const transaction = "1a2b3c4d-4b7e-4f1a-9d2e-9b6a7c1e4a02";
  const gateway = makeSasPay({ mode: "saspay-test", sasKey: "sk_test_example", publicUrl: "https://example.com" }, async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => url.endsWith("checkout-sessions/") ? { id, checkout_url: "https://sandbox-checkout.saspay.me/checkout/example" } :
      url.endsWith("/status/") ? { id, status: "PAID", transaction_id: transaction, transaction_status: "SUCCESS" } :
      { id: transaction, status: "SUCCESS", requested_amount: "250.00", currency: "XOF", flow_direction: "INBOUND" } };
  });
  const invoice = await gateway.create("wave", { phone: "+221771234567", firstName: "Awa", lastName: "Fall", email: "awa@example.com", intent: "test-intent" });
  assert.equal(invoice.token, "checkout:" + id);
  assert.equal(invoice.url, "https://sandbox-checkout.saspay.me/checkout/example");
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.country, "SN");
  assert.equal(body.amount, "250.00");
  assert.equal(body.customer_phone, "+221771234567");
  assert.equal(body.customer_name, "Awa Fall");
  assert.equal((await gateway.confirm(invoice.token)).status, "completed");
  assert.match(calls[1].url, /sandbox-api.*\/status\/$/);
  assert.match(calls[2].url, /sandbox-api.*\/verify\/$/);
});

test("une session non payée ou une redirection étrangère ne donne pas accès", async () => {
  const gateway = makeSasPay({ mode: "saspay-live", sasKey: "sk_live_example", publicUrl: "https://example.com" }, async url => ({
    ok: true, json: async () => url.endsWith("/status/") ? { id, status: "PENDING" } : { id, checkout_url: "https://example.org/checkout" }
  }));
  assert.equal((await gateway.confirm("checkout:" + id)).status, "pending");
  await assert.rejects(gateway.create("wave", { phone: "+221771234567", firstName: "Awa", lastName: "Fall", email: "awa@example.com" }));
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

test("une adresse SasPay mal configurée utilise le lien officiel du slug", async () => {
  const gateway = makeSasPay({ mode: "saspay-live", sasKey: "sk_live_example", publicUrl: "https://example.com" }, async () => ({
    ok: true, json: async () => ({ id, slug: "abc_123==", checkout_url: "http://localhost:8000/checkout/abc_123==" })
  }));
  const result = await gateway.create("wave", { phone: "+221771234567", firstName: "Awa", lastName: "Fall", email: "awa@example.com" });
  assert.equal(new URL(result.url).hostname, "pay.saspay.me");
  assert.equal(result.token, "checkout:" + id);
});

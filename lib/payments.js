const { PRICE } = require("./config");

const CHANNELS = { wave: "wave-senegal", orange: "orange-money-senegal" };

function makePayDunya(config, fetcher = fetch) {
  const base = "https://app.paydunya.com/" + (config.mode === "sandbox" ? "sandbox-api" : "api") + "/v1/checkout-invoice/";
  const headers = {
    "Content-Type": "application/json",
    "PAYDUNYA-MASTER-KEY": config.keys.master,
    "PAYDUNYA-PRIVATE-KEY": config.keys.private,
    "PAYDUNYA-TOKEN": config.keys.token
  };
  async function request(url, options = {}) {
    const response = await fetcher(url, { ...options, headers, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error("PayDunya ne répond pas correctement.");
    const json = await response.json();
    const result = json.data || json;
    if (String(result.response_code) !== "00") throw new Error("La demande PayDunya a échoué.");
    return result;
  }
  async function create(provider) {
    if (!CHANNELS[provider]) throw new Error("Moyen de paiement inconnu.");
    const actions = {
      return_url: config.publicUrl + "/?payment=return",
      cancel_url: config.publicUrl + "/?payment=cancel"
    };
    if (config.publicUrl.startsWith("https://")) actions.callback_url = config.publicUrl + "/api/payments/notify";
    const result = await request(base + "create", {
      method: "POST",
      body: JSON.stringify({
        invoice: { total_amount: PRICE, description: "Cas.Sn - accès 3 jours", channels: [CHANNELS[provider]] },
        store: { name: "Cas.Sn" },
        actions
      })
    });
    if (!result.token || !result.response_text) throw new Error("Facture PayDunya incomplète.");
    const checkout = new URL(result.response_text);
    if (checkout.protocol !== "https:" || checkout.hostname !== "app.paydunya.com") {
      throw new Error("Adresse de paiement inattendue.");
    }
    return { token: result.token, url: checkout.href };
  }
  async function confirm(token) {
    const result = await request(base + "confirm/" + encodeURIComponent(token));
    const invoice = result.invoice || {};
    return {
      status: String(result.status || invoice.status || "").toLowerCase(),
      token: invoice.token,
      amount: Number(invoice.total_amount),
      mode: result.mode
    };
  }
  return { create, confirm };
}

async function refreshPayment(store, gateway, payment) {
  if (!payment || payment.status !== "pending") return payment?.status;
  const result = await gateway.confirm(payment.token);
  if (result.status === "completed") {
    const expectedMode = ["sandbox", "saspay-test"].includes(payment.mode) ? "test" : "live";
    if (result.token !== payment.token || result.amount !== PRICE || result.mode !== expectedMode) {
      throw new Error("Les données de la facture ne correspondent pas à l’accès demandé.");
    }
    await store.activatePayment(payment.token);
    return "completed";
  }
  if (["cancelled", "canceled", "failed"].includes(result.status)) {
    await store.setPaymentStatus(payment.token, result.status);
    return result.status;
  }
  return "pending";
}

module.exports = { makePayDunya, refreshPayment, CHANNELS };

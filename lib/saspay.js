const { PRICE } = require("./config");

function makeSasPay(config, fetcher = fetch) {
  const base = "https://" + (config.mode === "saspay-test" ? "sandbox-api" : "api") + ".saspay.me/api/v1/payments/";
  async function request(path, options = {}) {
    const response = await fetcher(base + path, {
      ...options,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + config.sasKey, ...options.headers },
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error("SasPay ne peut pas traiter la demande pour le moment.");
    const json = await response.json();
    return json.data || json;
  }
  async function create(provider, details = {}) {
    if (provider !== "wave" || !/^\+221[0-9]{9}$/.test(details.phone || "")) {
      throw new Error("Saisis un numéro sénégalais valide pour Wave.");
    }
    const result = await request("softpay/", {
      method: "POST",
      headers: { "Idempotency-Key": details.intent },
      body: JSON.stringify({
        amount: PRICE.toFixed(2), currency: "XOF", country: "SN", network: "wave_sn",
        description: "Cas.Sn - accès 3 jours",
        customer: { phone: details.phone },
        return_url: config.publicUrl + "/?payment=return"
      })
    });
    if (!/^[0-9a-f-]{36}$/i.test(result.id || "")) throw new Error("Réponse SasPay incomplète.");
    let url = "";
    if (result.checkout_url) {
      const target = new URL(result.checkout_url);
      if (target.protocol !== "https:" || target.username || target.password) throw new Error("Adresse de paiement invalide.");
      url = target.href;
    }
    return { token: result.id, url };
  }
  async function confirm(token) {
    if (!/^[0-9a-f-]{36}$/i.test(token)) throw new Error("Identifiant invalide.");
    const result = await request(encodeURIComponent(token) + "/verify/");
    const status = String(result.status || "").toUpperCase();
    if (result.id !== token || result.currency !== "XOF" || Number(result.requested_amount) !== PRICE ||
        result.flow_direction !== "INBOUND") throw new Error("Paiement SasPay incohérent.");
    return {
      token: result.id, amount: Number(result.requested_amount),
      mode: config.mode === "saspay-test" ? "test" : "live",
      status: status === "SUCCESS" ? "completed" : ["FAILED", "CANCELLED", "CANCELED", "EXPIRED"].includes(status) ? "failed" : "pending"
    };
  }
  return { create, confirm };
}
module.exports = { makeSasPay };

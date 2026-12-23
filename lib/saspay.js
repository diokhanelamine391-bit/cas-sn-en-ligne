const { PRICE } = require("./config");

function makeSasPay(config, fetcher = fetch) {
  const base = "https://" + (config.mode === "saspay-test" ? "sandbox-api" : "api") + ".saspay.me/api/v1/";
  async function request(path, options = {}) {
    const response = await fetcher(base + path, {
      ...options,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + config.sasKey, ...options.headers },
      signal: AbortSignal.timeout(15000)
    });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
      const knownCodes = ["api_key_scope_forbidden", "invalid_method", "prepayment_otp_missing", "invalid_api_key", "authentication_failed", "not_authenticated", "permission_denied", "validation_error", "insufficient_balance"];
      const code = knownCodes.includes(json.code) ? json.code : "unknown";
      const fields = ["customer", "phone", "email", "first_name", "last_name", "network", "amount", "country", "currency"].filter(field => Object.hasOwn(json, field) || Object.hasOwn(json.errors || {}, field) || Object.hasOwn(json.customer || {}, field));
      console.error("SasPay HTTP", response.status, code, "champs:", fields.join(",") || "non indiqués");
      const error = new Error("SasPay HTTP " + response.status + " " + code);
      error.publicMessage = response.status === 401 ? "SasPay refuse la clé API. Vérifie le mode Sandbox et la clé sur Render." :
        response.status === 403 ? "La clé SasPay doit autoriser l’encaissement." :
        response.status === 422 || response.status === 400 ? "SasPay refuse les informations du paiement. Vérifie ton numéro Wave. Référence erreur : " + response.status + " " + code + (fields.length ? " (" + fields.join(", ") + ")" : "") + "." :
        response.status === 429 ? "Trop de demandes. Réessaie dans quelques minutes." : "SasPay est temporairement indisponible. Réessaie plus tard.";
      throw error;
    }
    return json.data || json;
  }
  async function create(provider, details = {}) {
    if (provider !== "wave" || !/^\+221[0-9]{9}$/.test(details.phone || "")) {
      throw new Error("Saisis un numéro sénégalais valide pour Wave.");
    }
    const result = await request("checkout-sessions/", {
      method: "POST",
      body: JSON.stringify({
        amount: PRICE.toFixed(2), currency: "XOF", country: "SN",
        description: "Cas.Sn - accès 3 jours",
        customer_phone: details.phone, customer_name: details.firstName + " " + details.lastName, customer_email: details.email,
        fee_charge_mode: "DEDUCTED",
        return_url: config.publicUrl + "/?payment=return"
      })
    });
    if (!/^[0-9a-f-]{36}$/i.test(result.id || "")) throw new Error("Réponse SasPay incomplète.");
    let target;
    try { target = new URL(result.checkout_url); } catch {}
    const validTarget = target && target.protocol === "https:" && !target.username && !target.password && !target.port &&
      (target.hostname === "saspay.me" || target.hostname.endsWith(".saspay.me")) &&
      (config.mode !== "saspay-live" || !/^sandbox(?:-|\.)/.test(target.hostname));
    if (!validTarget) {
      // SasPay documents checkout URLs as /checkout/{slug}. Never redirect to an untrusted host.
      if (typeof result.slug !== "string" || !/^[A-Za-z0-9_-]{1,200}={0,2}$/.test(result.slug)) {
        console.error("SasPay : adresse de redirection non reconnue, slug absent ou invalide.");
        const error = new Error("Adresse de paiement invalide.");
        error.publicMessage = "SasPay n’a pas fourni de lien de paiement sécurisé. Contacte le support avant de réessayer.";
        throw error;
      }
      const host = config.mode === "saspay-test" ? "sandbox-checkout.saspay.me" : "pay.saspay.me";
      target = new URL("https://" + host + "/checkout/" + encodeURIComponent(result.slug));
    }
    return { token: "checkout:" + result.id, url: target.href };
  }
  async function confirm(token) {
    if (token.startsWith("checkout:")) {
      const id = token.slice("checkout:".length);
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Identifiant invalide.");
      const session = await request("checkout-sessions/" + id + "/status/");
      if (session.id !== id) throw new Error("Session SasPay incohérente.");
      if (session.status === "PAID" && session.transaction_status === "SUCCESS") {
        const payment = await confirm(session.transaction_id || "");
        return { ...payment, token };
      }
      return { token, mode: config.mode === "saspay-test" ? "test" : "live", status: ["CANCELLED", "CANCELED", "EXPIRED", "FAILED"].includes(session.status) ? "failed" : "pending" };
    }
    if (!/^[0-9a-f-]{36}$/i.test(token)) throw new Error("Identifiant invalide.");
    const result = await request("payments/" + encodeURIComponent(token) + "/verify/");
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

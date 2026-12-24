const path = require("node:path");

const PRICE = 250;
const DURATION_MS = 72 * 60 * 60 * 1000;
const DEFAULT_WAVE_URL = "https://pay.wave.com/m/M_sn_ubRgOiOOI7bV/c/sn/?amount=250";

function readConfig(env = process.env) {
  const mode = env.PAYMENT_MODE || "wave-link";
  if (!["wave-link", "free", "sandbox", "live", "saspay-test", "saspay-live"].includes(mode)) {
    throw new Error("PAYMENT_MODE est invalide.");
  }
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT doit être un numéro de port valide.");
  }
  const proxyHops = Number(env.TRUST_PROXY_HOPS || 0);
  if (!Number.isInteger(proxyHops) || proxyHops < 0 || proxyHops > 5) {
    throw new Error("TRUST_PROXY_HOPS doit être compris entre 0 et 5.");
  }
  const publicUrl = new URL(env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || ("http://localhost:" + port)).origin;
  const keys = {
    master: env.PAYDUNYA_MASTER_KEY || "",
    private: env.PAYDUNYA_PRIVATE_KEY || "",
    token: env.PAYDUNYA_TOKEN || ""
  };
  const sasKey = env.SASPAY_SECRET_KEY || "";
  if (mode.startsWith("saspay-") && !sasKey.startsWith(mode === "saspay-live" ? "sk_live_" : "sk_test_")) {
    throw new Error("Une clé SasPay correspondant au mode est nécessaire.");
  }
  if (mode === "saspay-live" && !publicUrl.startsWith("https://")) throw new Error("HTTPS requis pour SasPay.");
  const orangeEnabled = mode === "wave-link" && env.ORANGE_PAYDUNYA_ENABLED === "true";
  const waveUrl = new URL(env.WAVE_PAYMENT_URL || DEFAULT_WAVE_URL);
  if (waveUrl.protocol !== "https:" || waveUrl.hostname !== "pay.wave.com" || waveUrl.searchParams.get("amount") !== String(PRICE)) {
    throw new Error("WAVE_PAYMENT_URL doit être un lien pay.wave.com avec amount=250.");
  }
  if ((mode === "sandbox" || mode === "live" || orangeEnabled) && Object.values(keys).some(value => !value)) {
    throw new Error("Les trois clés PayDunya sont nécessaires en mode sandbox ou live.");
  }
  if ((mode === "live" || orangeEnabled) && !publicUrl.startsWith("https://")) {
    throw new Error("PUBLIC_URL doit utiliser HTTPS en mode live.");
  }
  return {
    port, mode, publicUrl, proxyHops, keys, sasKey, orangeEnabled, waveUrl: waveUrl.href,
    adminPassword: env.ADMIN_PASSWORD || "",
    dataDir: path.resolve(env.DATA_DIR || "./data")
  };
}

module.exports = { readConfig, PRICE, DURATION_MS, DEFAULT_WAVE_URL };

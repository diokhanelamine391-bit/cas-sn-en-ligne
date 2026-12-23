const { openStore } = require("./store");

async function openConfiguredStore(config) {
  if (process.env.DATABASE_URL) {
    return require("./postgres-store").openPostgresStore(process.env.DATABASE_URL);
  }
  return openStore(config.dataDir);
}

module.exports = { openConfiguredStore };

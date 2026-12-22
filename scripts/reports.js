const { readConfig } = require("../lib/config");
const { openStore } = require("../lib/store");
const store = openStore(readConfig().dataDir);
try {
  const reports = store.listReports();
  if (!reports.length) console.log("Aucun signalement enregistré.");
  for (const report of reports) {
    console.log("#" + report.id + " | " + new Date(report.created_at).toISOString() + " | " + report.reason);
  }
} finally {
  store.close();
}

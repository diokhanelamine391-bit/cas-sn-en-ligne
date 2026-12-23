const { readConfig } = require("../lib/config");
const { openConfiguredStore } = require("../lib/open-store");
(async () => {
  const store = await openConfiguredStore(readConfig());
  try {
    const reports = await store.listReports();
    if (!reports.length) console.log("Aucun signalement enregistré.");
    for (const report of reports) console.log("#" + report.id + " | " + new Date(report.created_at).toISOString() + " | " + report.reason);
  } finally { await store.close(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });

const { readConfig } = require("../lib/config");
const { openConfiguredStore } = require("../lib/open-store");
(async () => {
  const config = readConfig();
  if (config.mode !== "wave-link") throw new Error("Cette commande est disponible en mode wave-link.");
  const store = await openConfiguredStore(config);
  try {
    const action = process.argv[2];
    if (action === "list") {
      const requests = await store.listWaveRequests();
      if (!requests.length) console.log("Aucune demande Wave en attente.");
      for (const request of requests) console.log("#" + request.id + " | " + request.reference + " | " + new Date(request.created_at).toISOString());
    } else if (["approve", "reject"].includes(action)) {
      const id = Number(process.argv[3]);
      if (!Number.isSafeInteger(id) || id < 1) throw new Error("Indique le numéro de la demande.");
      await store.reviewWaveRequest(id, action === "approve");
      console.log(action === "approve" ? "Demande approuvée. Accès activé pour 72 heures." : "Demande refusée.");
    } else throw new Error("Action inconnue.");
  } finally { await store.close(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });

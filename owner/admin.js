const byId = id => document.getElementById(id);
const dateFormat = new Intl.DateTimeFormat("fr-SN", { dateStyle: "short", timeStyle: "short" });
let busy = false;
let observedDiscussionId = null;
let observationTimer = null;

function showNotice(message, error = false) {
  const notice = byId("notice");
  notice.textContent = message;
  notice.hidden = false;
  notice.classList.toggle("error", error);
}
function shortId(id) { return "Visiteur " + String(id).slice(0, 8).toUpperCase(); }
function formattedDate(value) {
  const date = new Date(Number(value));
  return Number.isNaN(date.getTime()) ? "—" : dateFormat.format(date);
}
function makeButton(label, className, action) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "button " + className;
  button.textContent = label;
  button.addEventListener("click", action);
  return button;
}
async function request(path, options = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    cache: "no-store",
    ...options,
    headers: { ...(options.headers || {}) }
  });
  let data = {};
  try { data = await response.json(); } catch {}
  if (!response.ok) throw new Error(data.error || "La demande n’a pas abouti.");
  return data;
}

function renderVisitors(visitors) {
  const body = byId("visitors");
  body.replaceChildren();
  if (!visitors.length) {
    const row = document.createElement("tr"), cell = document.createElement("td");
    cell.colSpan = 6;
    cell.className = "empty";
    cell.textContent = "Personne n’est connecté pour le moment.";
    row.append(cell);
    body.append(row);
    return;
  }
  for (const visitor of visitors) {
    const row = document.createElement("tr");
    const identity = document.createElement("td");
    identity.className = "visitor-id";
    identity.textContent = shortId(visitor.id);
    const status = document.createElement("td");
    const badge = document.createElement("span");
    badge.className = "state" + (visitor.blocked ? " blocked" : visitor.status === "En recherche" ? " searching" : "");
    badge.textContent = visitor.status;
    status.append(badge);
    const reports = document.createElement("td");
    reports.textContent = String(visitor.reportCount);
    const location = document.createElement("td");
    if (visitor.location && Number.isFinite(visitor.location.latitude) && Number.isFinite(visitor.location.longitude)) {
      const coordinate = new Intl.NumberFormat("fr-SN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      location.textContent = coordinate.format(visitor.location.latitude) + ", " + coordinate.format(visitor.location.longitude);
      location.title = "Zone approximative partagée volontairement";
    } else {
      location.textContent = "Non partagée";
      location.className = "muted";
    }
    const since = document.createElement("td");
    since.textContent = formattedDate(visitor.connectedAt);
    const action = document.createElement("td");
    if (visitor.manualBlocked) {
      action.append(makeButton("Débloquer", "secondary", () => moderate(visitor.id, false)));
    } else if (visitor.reportCount >= 11) {
      action.textContent = "Bloqué par signalements";
    } else {
      action.append(makeButton("Bloquer", "danger", () => moderate(visitor.id, true)));
    }
    row.append(identity, status, reports, location, since, action);
    body.append(row);
  }
}

function renderReports(reports, blockedIds) {
  const list = byId("reports");
  list.replaceChildren();
  if (!reports.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "Aucun signalement reçu.";
    list.append(empty);
    return;
  }
  for (const report of reports) {
    const card = document.createElement("article");
    card.className = "report-card";
    const copy = document.createElement("div");
    copy.className = "card-copy";
    const title = document.createElement("strong");
    title.textContent = shortId(report.visitor_id);
    const count = document.createElement("span");
    count.className = "report-count";
    count.textContent = report.report_count + " signalement(s) distinct(s)";
    const reason = document.createElement("span");
    reason.textContent = "Dernier motif : " + (report.latest_reason || "non précisé");
    const date = document.createElement("time");
    date.textContent = formattedDate(report.last_report_at);
    copy.append(title, count, reason, date);
    const id = report.visitor_id;
    if (Number(report.report_count) >= 11) {
      const label = document.createElement("span");
      label.className = "muted";
      label.textContent = "Accès bloqué automatiquement";
      card.append(copy, label);
    } else if (blockedIds.has(id)) {
      const label = document.createElement("span");
      label.className = "muted";
      label.textContent = "Bloqué par toi";
      card.append(copy, label);
    } else {
      card.append(copy, makeButton("Bloquer l’accès", "danger", () => moderate(id, true)));
    }
    list.append(card);
  }
}

function renderBlocks(blocks) {
  const list = byId("blocks");
  list.replaceChildren();
  if (!blocks.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "Aucun blocage manuel.";
    list.append(empty);
    return;
  }
  for (const block of blocks) {
    const card = document.createElement("article");
    card.className = "block-card";
    const copy = document.createElement("div");
    copy.className = "card-copy";
    const title = document.createElement("strong");
    title.textContent = shortId(block.visitor_id);
    const reason = document.createElement("span");
    reason.textContent = "Motif : " + (block.reason || "non précisé");
    const date = document.createElement("time");
    date.textContent = formattedDate(block.created_at);
    copy.append(title, reason, date);
    card.append(copy, makeButton("Débloquer", "secondary", () => moderate(block.visitor_id, false)));
    list.append(card);
  }
}

function renderDiscussions(discussions) {
  const list = byId("discussionsList");
  list.replaceChildren();
  if (!discussions.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "Aucune discussion active pour le moment.";
    list.append(empty);
    return;
  }
  for (const discussion of discussions) {
    const card = document.createElement("article");
    card.className = "discussion-card";
    const copy = document.createElement("div");
    copy.className = "card-copy";
    const title = document.createElement("strong");
    title.textContent = (discussion.participants || []).join(" · ") || "Deux personnes";
    const detail = document.createElement("span");
    detail.textContent = "Depuis " + formattedDate(discussion.startedAt);
    const state = document.createElement("span");
    state.className = "report-count";
    state.textContent = discussion.observed ? "Intervention déjà annoncée" : "Pas encore observée";
    copy.append(title, detail, state);
    const action = makeButton(
      discussion.observed ? "Ouvrir les messages" : "Intervenir (annoncé)",
      "primary",
      () => openDiscussion(discussion.id, discussion.observed)
    );
    card.append(copy, action);
    list.append(card);
  }
}

function stopObservation() {
  if (observationTimer) clearInterval(observationTimer);
  observationTimer = null;
  observedDiscussionId = null;
}

async function closeObservedDiscussion() {
  const id = observedDiscussionId;
  stopObservation();
  if (!id) return;
  try {
    await request("/api/admin/discussions/" + encodeURIComponent(id) + "/leave", { method: "POST" });
  } catch {}
}

function renderDiscussionMessages(messages) {
  const list = byId("discussionMessages");
  list.replaceChildren();
  if (!messages.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "En attente de nouveaux messages après l’annonce.";
    list.append(empty);
    return;
  }
  for (const message of messages) {
    const item = document.createElement("article");
    item.className = "moderation-message";
    const heading = document.createElement("div");
    heading.className = "moderation-message-heading";
    const sender = document.createElement("strong");
    sender.textContent = message.sender || "Participant";
    const time = document.createElement("time");
    time.textContent = formattedDate(message.createdAt);
    heading.append(sender, time);
    const content = document.createElement("p");
    content.textContent = message.text || (message.kind === "voice" ? "Message vocal" : "");
    item.append(heading, content);
    list.append(item);
  }
  list.scrollTop = list.scrollHeight;
}

async function refreshObservedDiscussion() {
  if (!observedDiscussionId) return;
  try {
    const data = await request("/api/admin/discussions/" + encodeURIComponent(observedDiscussionId));
    renderDiscussionMessages(data.messages || []);
  } catch (error) {
    stopObservation();
    renderDiscussionMessages([]);
    byId("discussionMessages").querySelector(".empty").textContent = error.message || "Cette discussion est terminée.";
  }
}

async function openDiscussion(id, alreadyObserved) {
  if (!alreadyObserved && !window.confirm("Les deux personnes verront une annonce dans le chat. Seuls les messages texte envoyés après cette annonce seront visibles ici. Continuer ?")) return;
  try {
    await request("/api/admin/discussions/" + encodeURIComponent(id) + "/observe", { method: "POST" });
    stopObservation();
    observedDiscussionId = id;
    byId("discussionDialog").showModal();
    await refreshObservedDiscussion();
    if (observedDiscussionId) observationTimer = setInterval(refreshObservedDiscussion, 2500);
  } catch (error) {
    showNotice(error.message, true);
    await refresh();
  }
}

async function refresh() {
  if (busy || document.hidden) return;
  busy = true;
  byId("refresh").disabled = true;
  try {
    const data = await request("/api/admin/overview");
    byId("online").textContent = String(data.online);
    byId("discussions").textContent = String(data.discussions);
    byId("searching").textContent = String(data.searching);
    byId("knownVisitors").textContent = String(data.stats?.knownVisitors ?? 0);
    byId("newVisitors24h").textContent = String(data.stats?.newVisitors24h ?? 0);
    byId("totalReports").textContent = String(data.stats?.totalReports ?? 0);
    byId("manualBlocks").textContent = String(data.stats?.manualBlocks ?? 0);
    renderDiscussions(data.activeDiscussions || []);
    renderVisitors(data.visitors || []);
    const blockedIds = new Set((data.blocks || []).map(block => block.visitor_id));
    renderReports(data.reports || [], blockedIds);
    renderBlocks(data.blocks || []);
    byId("updated").textContent = "Mis à jour à " + new Intl.DateTimeFormat("fr-SN", { timeStyle: "short" }).format(new Date());
    byId("notice").hidden = true;
  } catch (error) {
    showNotice(error.message, true);
  } finally {
    busy = false;
    byId("refresh").disabled = false;
  }
}

async function moderate(id, block) {
  if (block && !window.confirm("Bloquer cet accès anonyme et terminer sa discussion en cours ?")) return;
  let reason = "";
  if (block) reason = window.prompt("Motif du blocage (visible uniquement ici)", "Signalements ou comportement inadapté") ?? "";
  const action = block ? "block" : "unblock";
  try {
    await request("/api/admin/visitors/" + encodeURIComponent(id) + "/" + action, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason })
    });
    showNotice(block ? "Accès bloqué. La personne a été déconnectée." : "Blocage manuel retiré.");
    await refresh();
  } catch (error) {
    showNotice(error.message, true);
  }
}

byId("refresh").addEventListener("click", refresh);
byId("closeDiscussion").addEventListener("click", () => {
  byId("discussionDialog").close();
});
byId("discussionDialog").addEventListener("close", closeObservedDiscussion);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
refresh();
setInterval(refresh, 10000);

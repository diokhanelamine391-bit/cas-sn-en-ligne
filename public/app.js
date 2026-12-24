const $ = id => document.getElementById(id);
const topics = {
  business: "Business et argent",
  amour: "Amour et relations",
  vie: "Vie et mentalité",
  amitie: "Amitié",
  religion: "Religion",
  tout: "Discussion libre"
};
let state = null;
let resumingLegacy = false;
let socket = null;
let sharedLocation = null;
let currentPrefs = null;
let matched = false;
let chatRoomId = null;
let voiceGesture = null;
let voiceSession = null;
let voiceRequest = 0;
let voiceOpening = false;
let typingSent = false;
let typingTimer;
let lastTypingSignal = 0;
const partnerActivity = { typing: false, voice: false };
const partnerActivityTimers = {};
let toastTimer;
let departureTimer;
let selectedReply = null;
let closeActiveMessageMenu = null;
let previewMode = false;
let previewTimers = [];
let previewReply = 0;
let previewConversationIndex = 0;
const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
function readSetting(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function writeSetting(key, value) {
  try { localStorage.setItem(key, String(value)); } catch {}
}
const communityRulesDialog = $("communityRulesDialog");
if (communityRulesDialog && readSetting("cas_community_rules_v3") !== "accepted") {
  communityRulesDialog.showModal();
}
communityRulesDialog?.addEventListener("cancel", event => event.preventDefault());
$("communityRulesForm")?.addEventListener("submit", event => {
  event.preventDefault();
  writeSetting("cas_community_rules_v3", "accepted");
  communityRulesDialog.close();
  startWelcomeMusic();
});
function applyMotion(reduced) {
  document.documentElement.classList.toggle("reduce-motion", reduced);
  $("reduceMotion").checked = reduced;
  window.dispatchEvent(new CustomEvent("cas-motion-change", { detail: { reduced } }));
}
const savedMotion = readSetting("cas_reduce_motion");
applyMotion(savedMotion === null ? motionQuery.matches : savedMotion === "true");
$("reduceMotion").addEventListener("change", event => {
  writeSetting("cas_reduce_motion", event.target.checked);
  applyMotion(event.target.checked);
});
motionQuery.addEventListener("change", event => {
  if (readSetting("cas_reduce_motion") === null) applyMotion(event.matches);
});
const canVibrate = typeof navigator.vibrate === "function";
$("messageVibration").disabled = !canVibrate;
$("messageVibration").checked = canVibrate && readSetting("cas_vibration") === "true";
$("vibrationNote").textContent = canVibrate
  ? "Désactivé par défaut. Dépend du téléphone et du navigateur."
  : "La vibration n’est pas disponible dans ce navigateur.";
$("messageVibration").addEventListener("change", event => {
  writeSetting("cas_vibration", event.target.checked);
});

$("messageSound").checked = readSetting("cas_message_sound") !== "false";
let messageAudioContext = null;
let lastMessageSound = 0;
function unlockMessageSound() {
  if (!$("messageSound").checked) return;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  try {
    if (!messageAudioContext) messageAudioContext = new AudioContextClass();
    if (messageAudioContext.state === "suspended") messageAudioContext.resume().catch(() => {});
  } catch {}
}
function playMessageSound() {
  if (!$("messageSound").checked || messageAudioContext?.state !== "running") return;
  const now = Date.now();
  if (now - lastMessageSound < 700) return;
  lastMessageSound = now;
  const context = messageAudioContext;
  try {
    [660, 880].forEach((frequency, index) => {
      const start = context.currentTime + index * 0.075;
      const tone = context.createOscillator();
      const gain = context.createGain();
      tone.type = "sine";
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.035, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.085);
      tone.connect(gain);
      gain.connect(context.destination);
      tone.onended = () => { tone.disconnect(); gain.disconnect(); };
      tone.start(start);
      tone.stop(start + 0.09);
    });
  } catch {}
}
function playConnectionBell() {
  if (!$("messageSound").checked || messageAudioContext?.state !== "running") return;
  const context = messageAudioContext;
  try {
    [880, 1320].forEach((frequency, index) => {
      const start = context.currentTime + index * 0.11;
      const tone = context.createOscillator();
      const gain = context.createGain();
      tone.type = "sine";
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.055, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.38);
      tone.connect(gain);
      gain.connect(context.destination);
      tone.onended = () => { tone.disconnect(); gain.disconnect(); };
      tone.start(start);
      tone.stop(start + 0.4);
    });
  } catch {}
}
document.addEventListener("click", unlockMessageSound, true);
document.addEventListener("pointerdown", unlockMessageSound, true);
document.addEventListener("keydown", unlockMessageSound, true);
$("messageSound").addEventListener("change", event => {
  writeSetting("cas_message_sound", event.target.checked);
  if (event.target.checked) unlockMessageSound();
});

function toast(message) {
  $("toast").textContent = message;
  $("toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("show"), 3500);
}
async function api(url, body) {
  const response = await fetch(url, body === undefined ? {} : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "La demande a échoué.");
  return data;
}
function setError(id, message = "") {
  $(id).textContent = message;
  $(id).hidden = !message;
}
function updateState(data) {
  state = data;
  const freeAccess = state.mode === "free";
  const priceStrip = $("tarif");
  priceStrip.querySelector(".wave-logo-chip").style.display = freeAccess ? "none" : "";
  priceStrip.querySelector("strong").innerHTML = freeAccess ? "Accès gratuit" : "250 F CFA <span>/ 3 jours</span>";
  priceStrip.querySelector("small").textContent = freeAccess
    ? "Discussions ouvertes temporairement" : "Un accès de 72 heures aux discussions";
  $("accessHowCopy").textContent = freeAccess
    ? "L’accès aux discussions est gratuit temporairement."
    : "250 F CFA donnent accès aux discussions pendant 72 heures.";
  $("continueBtn").querySelector("span").textContent = "Lancer la discussion";
  $("photoPayBtn").querySelector("span").textContent = state.access.active ? "Voir mon accès" : state.mode === "free" ? "Choisir mes préférences" : "Payer avec Wave";
  $("formNote").querySelector("span").textContent = state.access.active
    ? "Ton accès est actif"
    : state.mode === "free" ? "Accès gratuit temporaire"
      : state.mode === "sandbox" ? "250 F CFA / 3 jours · test PayDunya"
        : "250 F CFA pour 3 jours d’accès";
  $("accessStatus").textContent = state.access.active
    ? "Accès actif jusqu’au " + new Date(state.access.validUntil).toLocaleString("fr-FR", {
      dateStyle: "medium", timeStyle: "short"
    }) + (["live", "wave-link"].includes(state.mode) ? "." : " (" + (state.mode === "free" ? "accès gratuit" : "test") + ").")
    : state.waveRequest?.status === "pending" ? "Ta demande Wave est en attente de validation." : "Aucun accès actif.";
  const wavePending = state.waveRequest?.status === "pending";
  $("recoveryBox").hidden = !state.access.active && !wavePending;
  $("refreshAccess").hidden = !wavePending;
  $("recoveryCode").textContent = state.recoveryCode.match(/.{1,4}/g).join("-");
  $("pendingBox").hidden = !state.pending;
  if (!state.pending?.legacy) resumingLegacy = false;
  $("paymentForm").hidden = Boolean(state.pending) && !resumingLegacy;
  $("resumeLegacyPayment").hidden = !state.pending?.legacy || resumingLegacy;
  if (state.pending) {
    $("resumePayment").hidden = !state.pending.url;
    if (state.pending.url) $("resumePayment").href = state.pending.url;
    $("resumePayment").textContent = "Reprendre avec " + (state.pending.provider === "wave" ? "Wave" : "Orange Money");
  }
  $("modeNotice").hidden = ["live", "wave-link", "saspay-live"].includes(state.mode);
  $("modeNotice").textContent = state.mode === "free"
    ? "Accès gratuit temporaire. Aucun paiement demandé."
    : "Mode test. Aucun paiement réel n’est effectué.";
  $("payBtn").querySelector("span").textContent = state.mode === "free"
    ? "Activer l’accès gratuit" : "Continuer vers le paiement";
  $("orangeChoice").hidden = !state.orangeEnabled || wavePending;
  $("orangeChoice").querySelector("input").disabled = !state.orangeEnabled || wavePending;
  if (!state.orangeEnabled || wavePending) $("paymentForm").querySelector('input[value="wave"]').checked = true;
  updatePaymentChoice();
}
function updatePaymentChoice() {
  if (!state) return;
  const provider = new FormData($("paymentForm")).get("provider");
  const sas = ["saspay-test", "saspay-live"].includes(state.mode);
  $("sasPhonePanel").hidden = !sas || (Boolean(state.pending) && !resumingLegacy);
  for (const id of ["sasPhone", "sasFirstName", "sasLastName", "sasEmail"]) $(id).required = sas && (!state.pending || resumingLegacy);
  const manual = state.mode === "wave-link" && provider === "wave" && !state.pending;
  $("payBtn").hidden = manual;
  $("waveManualPanel").hidden = !manual;
  if (!manual) return;
  const pending = state.waveRequest?.status === "pending";
  const rejected = state.waveRequest?.status === "rejected";
  $("waveOpen").href = state.waveUrl;
  $("waveOpen").hidden = pending;
  $("waveInstructions").hidden = pending;
  $("waveRequestForm").hidden = pending;
  $("waveRequestStatus").hidden = !pending && !rejected;
  $("waveRequestStatus").textContent = pending
    ? "Demande envoyée. Le responsable doit confirmer le paiement dans Wave Business avant d’activer ton accès."
    : rejected ? "La demande précédente a été refusée. Vérifie la référence avant de la renvoyer." : "";
  $("refreshWave").hidden = !pending;
}
function getPreferences() {
  const form = new FormData($("setupForm"));
  return { gender: form.get("gender"), target: "indifferent", topics: ["tout"] };
}

function validPreferences(prefs) {
  const allowed = [
    "business", "amour", "vie",
    "amitie", "religion", "tout"
  ];

  return prefs &&
    ["homme", "femme"].includes(prefs.gender) &&
    ["homme", "femme", "indifferent"].includes(prefs.target) &&
    Array.isArray(prefs.topics) &&
    prefs.topics.length > 0 &&
    prefs.topics.every(topic => allowed.includes(topic));
}

function savePreferences(prefs) {
  try {
    sessionStorage.setItem(
      "cas_preferences", JSON.stringify(prefs)
    );
  } catch {}
}

function restorePreferences() {
  try {
    const prefs = JSON.parse(
      sessionStorage.getItem("cas_preferences")
    );

    if (!validPreferences(prefs)) return null;

    const form = $("setupForm");

    form.querySelectorAll('input[name="gender"]')
      .forEach(input => {
        input.checked = input.value === prefs.gender;
      });

    form.querySelectorAll('input[name="target"]')
      .forEach(input => {
        input.checked = prefs.target === "indifferent" ||
          input.value === prefs.target;
      });

    form.querySelectorAll('input[name="topic"]')
      .forEach(input => {
        input.checked = prefs.topics.includes("tout") ||
          prefs.topics.includes(input.value);
      });

    return prefs;
  } catch {
    return null;
  }
}

function setMatched(value) {
  matched = value;
  if (!value) chatRoomId = null;
  $("voiceBtn").disabled = !value || previewMode;
  $("nextBtn").disabled = !value;
  if (!value) {
    stopTyping();
    resetPartnerActivity();
    cancelVoiceRecording();
  }
  updateComposer();
  $("messageInput").disabled = false;
  $("draftHint").hidden = value;
  $("sendBtn").disabled = !value;
  $("reportBtn").disabled = !value;
}
function clearMessages() {
  closeActiveMessageMenu?.();
  $("messages").querySelectorAll("audio").forEach(player => {
    player.pause();
    if (player.src.startsWith("blob:")) {
      URL.revokeObjectURL(player.src);
    }
  });

  $("messages").replaceChildren($("ephemeralLabel").content.cloneNode(true));
  $("newMessagesBtn").hidden = true;
}
function hidePartnerDeparture() {
  clearTimeout(departureTimer);
  $("partnerDeparture").hidden = true;
  $("partnerDeparture").textContent = "";
}
function showPartnerDeparture(gender) {
  const message = gender === "femme" ? "Elle a quitté la discussion."
    : gender === "homme" ? "Il a quitté la discussion."
    : "La personne a quitté la discussion.";
  clearTimeout(departureTimer);
  $("partnerDeparture").textContent = message;
  $("partnerDeparture").hidden = false;
  departureTimer = setTimeout(hidePartnerDeparture, 5000);
}
function later(callback, delay) {
  const reduced = document.documentElement.classList.contains("reduce-motion");
  previewTimers.push(setTimeout(() => { if (previewMode) callback(); }, reduced ? 0 : delay));
}
function showTyping() {
  setPartnerActivity("typing", true);
}
function previewIncoming(text) {
  resetPartnerActivity();
  addMessage(text, false);
  playMessageSound();
  if (canVibrate && $("messageVibration").checked) navigator.vibrate(15);
}
function stopPreview() {
  previewTimers.forEach(clearTimeout);
  previewTimers = [];
  resetPartnerActivity();
  previewMode = false;
  previewReply = 0;
  $("chatEyebrow").textContent = "Discussion anonyme";
  $("chatIdentity").textContent = "Identité privée";
  $("previewNotice").hidden = true;
  $("nextLabel").textContent = "Suivant";
  $("reportBtn").hidden = false;
}
function startPreview() {
  hidePartnerDeparture();
  stopWelcomeMusic();
  stopPreview();
  previewMode = true;
  currentPrefs = null;
  $("landing").hidden = true;
  $("chatView").hidden = false;
  $("chatEyebrow").textContent = "Aperçu de discussion";
  $("chatStatus").textContent = "Aperçu de discussion";
  $("chatTopic").textContent = "Conversation simulée";
  $("chatIdentity").textContent = "Sans paiement";
  $("previewNotice").hidden = false;
  $("nextLabel").textContent = "Suivant";
  $("reportBtn").hidden = false;
  setMatched(true);
  $("messageInput").disabled = true;
  $("sendBtn").disabled = true;
  clearMessages();
  const previews = [
    ["Salut 👋", "Salut ! Ça va ?", "Oui, merci ! Tu passes une bonne journée ?", "Oui, je suis à Dakar aujourd’hui 😊"],
    ["Bonjour 😊", "Salut ! Ravi de discuter avec toi.", "Quel sujet t’intéresse aujourd’hui ?", "J’aimerais parler de projets 🤝"],
    ["Coucou 👋", "Salut, comment vas-tu ?", "Ça va bien ! Tu écoutes de la musique ?", "Oui, j’aime le mbalax 🎶"]
  ];
  const [greeting, answer, reply, lastMessage] = previews[previewConversationIndex % previews.length];
  addMessage(greeting, false);
  later(() => addMessage(answer, true), 650);
  later(showTyping, 1200);
  later(() => previewIncoming(reply), 1900);
  later(() => addMessage(lastMessage, true), 2550);
  later(() => setPartnerActivity("voice", true), 3300);
  later(resetPartnerActivity, 5100);
  later(() => {
    $("messageInput").disabled = false;
    $("sendBtn").disabled = false;
  }, 2800);
  window.scrollTo({ top: 0, behavior: "auto" });
}
function searching() {
  if ($("nextDialog")?.open) $("nextDialog").close();
  const wasMatched = matched;
  setMatched(false);
  if (wasMatched) {
    $("messageInput").value = "";
    clearReply();
    updateComposer();
  }
  clearMessages();
  $("chatStatus").classList.add("is-searching");
  $("chatStatus").textContent = "Recherche en cours…";
  $("chatTopic").textContent = "Recherche automatique";
  // Le statut indique la recherche sans ajouter de message.
}
function nearChatBottom() {
  const list = $("messages");
  return list.scrollHeight - list.clientHeight - list.scrollTop < 80;
}

function appendChatItem(item, forceScroll = false) {
  const list = $("messages");
  const follow = forceScroll || nearChatBottom();
  list.append(item);
  if (follow) {
    list.scrollTop = list.scrollHeight;
    $("newMessagesBtn").hidden = true;
  } else {
    $("newMessagesBtn").hidden = false;
  }
}

function addSystem(text) {
  const item = document.createElement("div");
  item.className = "system-message";
  item.textContent = text;
  appendChatItem(item);
}

function clearReply() {
  selectedReply = null;
  $("replyComposer").hidden = true;
}
function replyLabel(message) {
  return message.kind === "voice" ? "Message vocal" : String(message.text || "").slice(0, 500);
}
function selectReply(message) {
  if (!matched) return;
  selectedReply = message;
  $("replyAuthor").textContent = "Réponse à " + (message.sender === socket?.id ? "ton message" : "ce message");
  $("replyText").textContent = replyLabel(message);
  $("replyComposer").hidden = false;
  $("messageInput").focus();
}
function enableMessageGestures(item, message) {
  let press = null;
  let menu = null;
  function closeMenu() {
    menu?.remove();
    menu = null;
    document.removeEventListener("pointerdown", outside, true);
    document.removeEventListener("keydown", escape);
    if (closeActiveMessageMenu === closeMenu) closeActiveMessageMenu = null;
  }
  function outside(event) { if (!menu?.contains(event.target)) closeMenu(); }
  function escape(event) { if (event.key === "Escape") closeMenu(); }
  function openMenu() {
    closeActiveMessageMenu?.();
    closeMenu();
    menu = document.createElement("div");
    menu.className = "message-context-menu";
    const action = document.createElement("button");
    action.type = "button";
    action.textContent = "↩ Répondre";
    action.addEventListener("click", () => { closeMenu(); selectReply(message); });
    menu.append(action);
    item.append(menu);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape);
    closeActiveMessageMenu = closeMenu;
  }
  function reset() {
    if (press) clearTimeout(press.timer);
    press = null;
    item.style.removeProperty("--swipe-offset");
    item.classList.remove("is-swiping");
  }
  item.addEventListener("pointerdown", event => {
    if (event.button !== 0 || event.target.closest("button, input, audio")) return;
    reset();
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, long: false };
    press.timer = setTimeout(() => {
      if (!press) return;
      press.long = true;
      openMenu();
    }, 500);
    try { item.setPointerCapture(event.pointerId); } catch {}
  });
  item.addEventListener("pointermove", event => {
    if (!press || press.id !== event.pointerId || press.long) return;
    const dx = event.clientX - press.x, dy = event.clientY - press.y;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) clearTimeout(press.timer);
    if (Math.abs(dy) > 22 && Math.abs(dy) > Math.abs(dx)) return reset();
    if (dx < -10 && Math.abs(dx) > Math.abs(dy)) {
      item.classList.add("is-swiping");
      item.style.setProperty("--swipe-offset", Math.max(-75, dx) + "px");
    }
  });
  item.addEventListener("pointerup", event => {
    if (!press || press.id !== event.pointerId) return;
    const dx = event.clientX - press.x, dy = event.clientY - press.y;
    const swipe = !press.long && dx < -50 && Math.abs(dx) > Math.abs(dy);
    reset();
    if (swipe) selectReply(message);
  });
  item.addEventListener("pointercancel", reset);
  item.addEventListener("lostpointercapture", reset);
  item.addEventListener("contextmenu", event => {
    if (event.target.closest("button, input, audio")) return;
    event.preventDefault();
    reset();
    openMenu();
  });
}
function decorateMessage(item, message) {
  if (message.reply) {
    const quote = document.createElement("button");
    quote.type = "button";
    quote.className = "message-quote";
    quote.textContent = replyLabel(message.reply);
    quote.addEventListener("click", () => {
      const original = Array.from($("messages").querySelectorAll("[data-message-id]"))
        .find(node => node.dataset.messageId === message.reply.id);
      if (original) {
        original.scrollIntoView({ block: "center", behavior: "smooth" });
        original.classList.add("quote-highlight");
        setTimeout(() => original.classList.remove("quote-highlight"), 1200);
      } else toast("Le message cité n’est plus disponible.");
    });
    item.prepend(quote);
  }
  if (!message.id) return;
  item.dataset.messageId = message.id;
  const reply = document.createElement("button");
  reply.type = "button";
  reply.className = "message-reply";
  reply.textContent = "Répondre";
  reply.addEventListener("click", () => selectReply(message));
  item.append(reply);
  enableMessageGestures(item, message);
}
$("cancelReply").addEventListener("click", clearReply);
function addMessage(text, mine, message = null) {
  const item = document.createElement("div");
  item.className = "bubble " + (mine ? "mine" : "theirs");
  const content = document.createElement("span");
  content.textContent = text;
  item.append(content);
  if (message) decorateMessage(item, message);
  appendChatItem(item, mine);
  return item;
}

$("messages").addEventListener("scroll", () => {
  if (nearChatBottom()) $("newMessagesBtn").hidden = true;
});
$("newMessagesBtn").addEventListener("click", () => {
  const smooth = !document.documentElement.classList.contains("reduce-motion");
  $("messages").scrollTo({ top: $("messages").scrollHeight, behavior: smooth ? "smooth" : "auto" });
  $("newMessagesBtn").hidden = true;
});

function formatVoiceTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  return Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
}

function addVoiceMessage(data, mine) {
  const bubble = document.createElement("div");
  bubble.className = "bubble voice-bubble " + (mine ? "mine" : "theirs");
  const player = document.createElement("div");
  player.className = "voice-player";
  const play = document.createElement("button");
  play.type = "button";
  play.className = "voice-play";
  const playIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
  const pauseIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zm6 0h4v14h-4z"/></svg>';
  play.innerHTML = playIcon;
  play.setAttribute("aria-label", "Lire le vocal");
  const body = document.createElement("div");
  body.className = "voice-player-body";
  const wave = document.createElement("div");
  wave.className = "voice-wave";
  const bars = Array.from({ length: 28 }, (_, index) => {
    const bar = document.createElement("span");
    bar.style.height = (5 + (Math.sin(index * 1.7) + Math.sin(index * .53) + 2) * 4) + "px";
    wave.append(bar);
    return bar;
  });
  const seek = document.createElement("input");
  seek.type = "range";
  seek.min = "0";
  seek.max = "1000";
  seek.value = "0";
  seek.disabled = true;
  seek.setAttribute("aria-label", "Position dans le vocal");
  wave.append(seek);
  const time = document.createElement("span");
  time.className = "voice-time";
  time.textContent = "0:00";
  const speed = document.createElement("button");
  speed.type = "button";
  speed.className = "voice-speed";
  speed.textContent = "1×";
  speed.setAttribute("aria-label", "Vitesse de lecture : 1 fois");
  const speeds = [1, 1.5, 2];
  const avatar = document.createElement("span");
  avatar.className = "voice-avatar";
  avatar.setAttribute("aria-hidden", "true");
  avatar.innerHTML = '<svg class="voice-avatar-person"><use href="#i-person"/></svg><span class="voice-avatar-mic"><svg><use href="#i-mic"/></svg></span>';
  let speedIndex = 0;
  let finishTimer;
  let playPending = false;
  const audio = document.createElement("audio");
  audio.preload = "auto";
  audio.className = "voice-audio";
  audio.setAttribute("playsinline", "");
  audio.setAttribute("webkit-playsinline", "");
  audio.setAttribute("aria-hidden", "true");
  audio.tabIndex = -1;
  audio.volume = 1;
  const blob = new Blob([data.audio], { type: data.mimeType || "audio/webm" });
  audio.src = URL.createObjectURL(blob);
  let decodedDuration = 0;
  const duration = () => Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : decodedDuration;
  function refresh() {
    const total = duration();
    const progress = total ? Math.min(1, audio.currentTime / total) : 0;
    seek.disabled = !total;
    seek.value = String(Math.round(progress * 1000));
    bars.forEach((bar, index) => bar.classList.toggle("played", index / bars.length < progress));
    time.textContent = formatVoiceTime(audio.paused && audio.currentTime === 0 ? total : audio.currentTime);
    play.innerHTML = audio.paused ? playIcon : pauseIcon;
    play.setAttribute("aria-label", audio.paused ? "Lire le vocal" : "Mettre le vocal en pause");
  }
  play.addEventListener("click", () => {
    if (playPending) return;
    if (!audio.paused) return audio.pause();
    clearTimeout(finishTimer);
    bubble.classList.remove("is-finished");
    document.querySelectorAll(".voice-player audio").forEach(other => {
      if (other !== audio) other.pause();
    });
    // Appeler play directement pendant le geste, même si le fichier charge encore.
    playPending = true;
    play.classList.add("is-loading");
    play.setAttribute("aria-label", "Chargement du vocal");
    let playback;
    try {
      if (audio.error) audio.load();
      playback = audio.play();
    } catch (error) {
      playback = Promise.reject(error);
    }
    Promise.resolve(playback).catch(() => {
      toast("Impossible de lire ce vocal. Réessaie.");
    }).finally(() => {
      playPending = false;
      play.classList.remove("is-loading");
      refresh();
    });
  });
  speed.addEventListener("click", () => {
    speedIndex = (speedIndex + 1) % speeds.length;
    audio.playbackRate = speeds[speedIndex];
    speed.textContent = String(speeds[speedIndex]).replace(".", ",") + "×";
    speed.setAttribute("aria-label", "Vitesse de lecture : " + speeds[speedIndex] + " fois");
  });
  seek.addEventListener("input", () => {
    if (duration()) audio.currentTime = Number(seek.value) / 1000 * duration();
    refresh();
  });
  ["loadedmetadata", "timeupdate", "play", "pause"].forEach(name => audio.addEventListener(name, refresh));
  audio.addEventListener("play", () => bubble.classList.add("is-playing"));
  audio.addEventListener("pause", () => bubble.classList.remove("is-playing"));
  audio.addEventListener("ended", () => {
    audio.currentTime = 0;
    refresh();
    bubble.classList.remove("is-playing");
    bubble.classList.add("is-finished");
    finishTimer = setTimeout(() => bubble.classList.remove("is-finished"), 650);
  });
  body.append(wave, time);
  player.append(play, body, speed, avatar, audio);
  bubble.append(player);
  decorateMessage(bubble, data);
  appendChatItem(bubble, mine);
  audio.load();

  // The duration and waveform also work for recordings without duration metadata.
  (async () => {
    try {
      const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!Offline) return;
      const decoded = await new Offline(1, 1, 44100).decodeAudioData(await blob.arrayBuffer());
      decodedDuration = decoded.duration;
      const samples = decoded.getChannelData(0);
      const peaks = bars.map((_, index) => {
        const start = Math.floor(index * samples.length / bars.length);
        const end = Math.floor((index + 1) * samples.length / bars.length);
        let peak = 0;
        for (let i = start; i < end; i += 32) peak = Math.max(peak, Math.abs(samples[i]));
        return peak;
      });
      const maximum = Math.max(...peaks, .001);
      bars.forEach((bar, index) => { bar.style.height = (5 + 22 * peaks[index] / maximum) + "px"; });
      refresh();
    } catch {}
  })();
}

function renderPartnerActivity() {
  const active = matched && (partnerActivity.voice || partnerActivity.typing);
  $("partnerActivity").hidden = !active;
  if (active) {
    $("partnerActivity").dataset.kind = partnerActivity.voice ? "voice" : "typing";
    $("partnerActivityText").textContent = partnerActivity.voice
      ? "L’autre personne enregistre un vocal…"
      : "L’autre personne écrit…";
  }
}
function setPartnerActivity(kind, active) {
  if (active === true) {
    const other = kind === "voice" ? "typing" : "voice";
    clearTimeout(partnerActivityTimers[other]);
    partnerActivity[other] = false;
  }
  clearTimeout(partnerActivityTimers[kind]);
  partnerActivity[kind] = active === true;
  if (active === true) {
    partnerActivityTimers[kind] = setTimeout(() => {
      partnerActivity[kind] = false;
      renderPartnerActivity();
    }, kind === "voice" ? 65000 : 3500);
  }
  renderPartnerActivity();
}
function resetPartnerActivity() {
  for (const kind of ["typing", "voice"]) {
    clearTimeout(partnerActivityTimers[kind]);
    partnerActivity[kind] = false;
  }
  renderPartnerActivity();
}
function stopTyping() {
  clearTimeout(typingTimer);
  if (typingSent && socket?.connected) socket.emit("typing", false);
  typingSent = false;
  lastTypingSignal = 0;
}
function signalTyping() {
  if (!matched || previewMode || !socket?.connected || !$("messageInput").value.trim()) {
    stopTyping();
    return;
  }
  const now = Date.now();
  if (!typingSent || now - lastTypingSignal >= 900) {
    socket.emit("typing", true);
    typingSent = true;
    lastTypingSignal = now;
  }
  clearTimeout(typingTimer);
  typingTimer = setTimeout(stopTyping, 1800);
}
function bindVoiceEvents(connection) {
  connection.on("partner-typing", active => {
    if (matched && !previewMode) setPartnerActivity("typing", active);
  });
  connection.on("partner-recording", active => {
    if (!matched || previewMode) return;
    setPartnerActivity("voice", active);
    if (active) setPartnerActivity("typing", false);
  });
  connection.on("new-voice", data => {
    if (!matched || previewMode || !data?.audio) return;
    const mine = data.sender === connection.id;
    if (!mine) {
      setPartnerActivity("voice", false);
      playMessageSound();
    }
    addVoiceMessage(data, mine);
    if (!mine && canVibrate && $("messageVibration").checked) navigator.vibrate(15);
  });
}

function startChat(prefs) {
  hidePartnerDeparture();
  stopWelcomeMusic();
  stopPreview();
  currentPrefs = prefs;
  savePreferences(prefs);
  $("landing").hidden = true;
  $("chatView").hidden = false;
  searching();
  window.scrollTo({ top: 0, behavior: "auto" });
  if (socket?.connected) socket.emit("find-partner", prefs);
}


function showLanding() {
  hidePartnerDeparture();
  if ($("nextDialog")?.open) $("nextDialog").close();
  stopPreview();
  const url = new URL(window.location.href);
  if (url.searchParams.has("preview")) {
    url.searchParams.delete("preview");
    window.history.replaceState({}, "", url.pathname + url.search + url.hash);
  }
  setMatched(false);
  $("chatView").hidden = true;
  $("landing").hidden = false;
  $("messageInput").value = "";
  clearReply();
  currentPrefs = null;
  clearMessages();
  resetWelcomeMusic();
}
function openPayment() {
    setError("paymentError", state?.access?.blocked
    ? "Discussion bloquée après 11 signalements. Un paiement ne la réactive pas."
    : "");
  if (!$("paymentDialog").open) $("paymentDialog").showModal();
}
$("photoPayBtn").addEventListener("click", () => {
  if (state?.mode === "free" && !state.access.active) {
    $("setupForm").scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  if (!state) return toast("Le site se charge. Réessaie dans un instant.");
  if (state.access.active) {
    setError("restoreError");
    $("accessDialog").showModal();
    return;
  }
  currentPrefs = null;
  try { sessionStorage.removeItem("cas_preferences"); } catch {}
  openPayment();
});
function connectSocket() {
  if (socket) return;
  socket = io({ autoConnect: false, transports: ["websocket", "polling"], tryAllTransports: true });
  bindVoiceEvents(socket);
  socket.on("connect", () => {
    if (sharedLocation) socket.emit("share-location", sharedLocation);
    if (!$("chatView").hidden && currentPrefs) {
      searching();
      socket.emit("find-partner", currentPrefs);
    }
  });
  socket.on("online-count", count => {
    if (Number.isSafeInteger(count) && count >= 0) $("onlineCount").textContent = count;
  });
  socket.on("searching", () => {
    if (!previewMode && !$("chatView").hidden &&
        (matched || $("chatStatus").textContent !== "Recherche en cours…")) searching();
  });
  socket.on("matched", data => {
    if (previewMode || $("chatView").hidden) return;
    const newConnection = chatRoomId !== data.roomId;
    resetPartnerActivity();
    setMatched(true);
    chatRoomId = data.roomId;
    clearMessages();
    $("chatStatus").classList.remove("is-searching");
    $("chatStatus").textContent = "En ligne · discussion en direct";
    $("chatTopic").textContent = (topics[data.topic] || "Discussion libre") +
      " · " + (data.partnerGender === "femme" ? "Une femme" : "Un homme");

    if (newConnection) playConnectionBell();
    $("messageInput").focus();
  });
  socket.on("moderator-joined", () => {
    if (previewMode || !matched || $("chatView").hidden) return;
    addSystem("Un modérateur Cas.Sn observe maintenant cette discussion. Les messages texte envoyés après cette annonce peuvent être consultés pour la modération, sans archivage. Tu peux quitter ou cliquer sur Suivant.");
  });
  socket.on("moderator-left", () => {
    if (previewMode || !matched || $("chatView").hidden) return;
    addSystem("Le modérateur Cas.Sn a quitté la discussion.");
  });
  socket.on("new-message", data => {
    if (matched && !previewMode && !$("chatView").hidden) {
      const mine = data.sender === socket.id;
      if (mine) return;
      setPartnerActivity("typing", false);
      addMessage(data.text, mine, data);
      playMessageSound();
      if (!mine && canVibrate && $("messageVibration").checked) navigator.vibrate(15);
    }
  });
  socket.on("chat-reset", () => {
    if (!previewMode && !$("chatView").hidden) {
      if (matched) searching();
      else clearMessages();
    }
  });
  socket.on("partner-left", data => {
    if (previewMode || $("chatView").hidden) return;
    searching();
    showPartnerDeparture(data?.gender);
    // Le serveur relance automatiquement la recherche.
  });
    socket.on("report-received", () => {
    showLanding();
    toast("Signalement enregistré. La discussion est terminée.");
  });

  socket.on("access-required", async () => {
    if (previewMode) return;

    const prefs = currentPrefs;
    showLanding();

    try {
      updateState(await api("/api/bootstrap"));
    } catch {
      toast("Impossible de vérifier ton accès.");
      return;
    }

    if (state.access.blocked) {
      toast("Discussion bloquée après 11 signalements.");
      return;
    }

    if (prefs) {
      currentPrefs = prefs;
      openPayment();
    }

    toast("Ton accès a expiré.");
  });
  socket.on("preferences-error", () => { showLanding(); toast("Vérifie tes préférences."); });
  socket.on("disconnect", () => {
    $("onlineCount").textContent = "—";
    if (!previewMode && !$("chatView").hidden) {
      if (matched) {
        $("messageInput").value = "";
        clearReply();
      }
      setMatched(false);
      $("chatStatus").textContent = "Reconnexion…";
      addSystem("Connexion interrompue. Nous allons relancer la recherche.");
    }
  });
  socket.connect();
}

function setLocationShare(active, message) {
  const button = $("locationShareBtn");
  const status = $("locationStatus");
  button.textContent = active ? "Arrêter le partage" : "Partager ma zone";
  button.setAttribute("aria-pressed", String(active));
  status.textContent = message;
}

function waitForSocket() {
  if (socket?.connected) return Promise.resolve();
  if (!socket) connectSocket();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error("Connexion indisponible. Réessaie.")), 10000);
    function cleanup() {
      clearTimeout(timer);
      socket.off("connect", onConnect);
      socket.off("connect_error", onError);
    }
    function finish(error) {
      cleanup();
      if (error) reject(error);
      else resolve();
    }
    function onConnect() { finish(); }
    function onError() { finish(new Error("Connexion indisponible. Réessaie.")); }
    socket.once("connect", onConnect);
    socket.once("connect_error", onError);
    if (socket.connected) finish();
  });
}

$("locationShareBtn").addEventListener("click", () => {
  if (sharedLocation) {
    sharedLocation = null;
    socket?.emit("share-location", null);
    setLocationShare(false, "Le partage de ta zone est arrêté.");
    return;
  }
  if (!navigator.geolocation) {
    setLocationShare(false, "La localisation n’est pas disponible sur cet appareil.");
    return;
  }
  const button = $("locationShareBtn");
  button.disabled = true;
  $("locationStatus").textContent = "Ton navigateur va demander ton autorisation.";
  navigator.geolocation.getCurrentPosition(async position => {
    button.disabled = false;
    const latitude = Math.round(position.coords.latitude * 100) / 100;
    const longitude = Math.round(position.coords.longitude * 100) / 100;
    sharedLocation = { latitude, longitude };
    try {
      await waitForSocket();
      const result = await new Promise(resolve => {
        socket.timeout(6000).emit("share-location", sharedLocation, (error, response) => resolve({ error, response }));
      });
      if (result.error || !result.response?.ok) throw new Error("Le partage n’a pas pu être confirmé. Réessaie.");
      setLocationShare(true, "Ta zone approximative est partagée pendant ta connexion.");
    } catch (error) {
      sharedLocation = null;
      setLocationShare(false, error.message);
    }
  }, error => {
    button.disabled = false;
    const message = error.code === error.PERMISSION_DENIED
      ? "Tu as refusé la localisation. Rien n’a été partagé."
      : "La zone n’a pas pu être obtenue. Réessaie si tu le souhaites.";
    setLocationShare(false, message);
  }, { enableHighAccuracy: false, maximumAge: 60000, timeout: 10000 });
});

$("setupForm").addEventListener("submit", async event => {
  event.preventDefault();  if (state?.access?.blocked) {
    toast("Discussion bloquée après 11 signalements.");
    return;
  }
  if (!state) return toast("Le site se charge. Réessaie dans un instant.");
  const prefs = getPreferences();
  if (!validPreferences(prefs)) return;
  savePreferences(prefs);
  currentPrefs = prefs;
  if (state.mode === "free" && !state.access.active) {
    try {
      updateState(await api("/api/payments/free", {}));
    } catch (error) {
      toast(error.message);
      return;
    }
  }
  if (state.access.active) startChat(prefs);
  else openPayment();
});
$("previewBtn").addEventListener("click", startPreview);
$("paymentForm").addEventListener("change", updatePaymentChoice);
$("paymentForm").addEventListener("submit", async event => {
  event.preventDefault();
    setError("paymentError", state?.access?.blocked
    ? "Discussion bloquée après 11 signalements. Un paiement ne la réactive pas."
    : "");
  if (!state) return;
  $("payBtn").disabled = true;
  try {
    const provider = new FormData($("paymentForm")).get("provider");
    if (state.mode === "wave-link" && provider === "wave") return;
    if (state.mode === "free") {
      updateState(await api("/api/payments/free", {}));
      $("paymentDialog").close();
      toast("Accès gratuit activé. Retrouve ton code dans Mon accès.");
      if (validPreferences(currentPrefs)) startChat(currentPrefs);
      else toast("Accès actif. Choisis tes préférences pour discuter.");
    } else {
      const result = await api("/api/payments/create", { provider, resumeHosted: resumingLegacy, phone: $("sasPhone").value, firstName: $("sasFirstName").value, lastName: $("sasLastName").value, email: $("sasEmail").value });
      if (result.url) window.location.assign(result.url);
      else {
        updateState(await api("/api/bootstrap"));
        toast("Confirme le paiement dans Wave, puis vérifie son état.");
      }
    }
  } catch (error) {
    setError("paymentError", error.message);
    try { updateState(await api("/api/bootstrap")); } catch {}
  } finally { $("payBtn").disabled = false; }
});
$("waveRequestForm").addEventListener("submit", async event => {
  event.preventDefault();
  setError("paymentError");
  const button = $("waveRequestForm").querySelector("button");
  button.disabled = true;
  try {
    updateState(await api("/api/payments/wave-request", { reference: $("waveReference").value }));
    $("waveReference").value = "";
  } catch (error) { setError("paymentError", error.message); }
  finally { button.disabled = false; }
});
async function refreshWaveStatus() {
  try {
    updateState(await api("/api/bootstrap"));
    if (state.access.active) {
      if ($("paymentDialog").open) $("paymentDialog").close();
      if ($("accessDialog").open) $("accessDialog").close();
      toast("Ton accès est actif.");
      if (validPreferences(currentPrefs)) startChat(currentPrefs);
    } else {
      toast(state.waveRequest?.status === "pending" ? "La validation est encore en attente." : "État actualisé.");
    }
  } catch (error) {
    if ($("paymentDialog").open) setError("paymentError", error.message);
    else setError("restoreError", error.message);
  }
}
$("refreshWave").addEventListener("click", refreshWaveStatus);
$("refreshAccess").addEventListener("click", refreshWaveStatus);
$("resumeLegacyPayment").addEventListener("click", () => {
  if (!state?.pending?.legacy) return;
  if (!window.confirm("Vérifie d’abord dans Wave que tu n’as pas été débité. Si tu as déjà payé, clique sur Vérifier l’état. Continuer vers une nouvelle page ?")) return;
  resumingLegacy = true;
  $("paymentForm").hidden = false;
  $("resumeLegacyPayment").hidden = true;
  updatePaymentChoice();
});
$("refreshPayment").addEventListener("click", async () => {
  setError("paymentError");
  $("refreshPayment").disabled = true;
  try {
    updateState(await api("/api/payments/refresh", {}));
    if (state.access.active) {
      $("paymentDialog").close();
      toast("Ton accès est actif.");
      if (currentPrefs) startChat(currentPrefs);
    } else {
      toast(state.pending ? "Le paiement est encore en attente." : "Aucun paiement en attente.");
    }
  } catch (error) { setError("paymentError", error.message); }
  finally { $("refreshPayment").disabled = false; }
});
$("accessBtn").addEventListener("click", () => {
  setError("restoreError");
  $("accessDialog").showModal();
});
$("restoreForm").addEventListener("submit", async event => {
  event.preventDefault();
  setError("restoreError");
  try {
    await api("/api/access/restore", { code: $("restoreCode").value });
    window.location.assign("/");
  } catch (error) { setError("restoreError", error.message); }
});
document.querySelectorAll("[data-close]").forEach(button => {
  button.addEventListener("click", () => $(button.dataset.close).close());
});
$("closeChatBtn").addEventListener("click", () => {
  if (!previewMode) socket?.emit("leave-chat");
  showLanding();
  window.scrollTo({ top: 0, behavior: "smooth" });
});
$("nextBtn").addEventListener("click", () => {
  if (!matched || $("nextDialog").open) return;
  $("nextDialog").showModal();
});
$("confirmNextBtn").addEventListener("click", () => {
  $("nextDialog").close();
  if (!matched) return;
  if (previewMode) {
    previewConversationIndex++;
    return startPreview();
  }
  if (!socket?.connected || !currentPrefs) return;
  const previousRoom = chatRoomId;
  searching();
  socket.emit("next-partner", previousRoom);
});
function updateComposer() {
  const input = $("messageInput");
  const hasText = input.value.trim().length > 0;
  $("sendBtn").hidden = !hasText;
  $("sendBtn").disabled = !matched || !hasText;
  $("voiceBtn").hidden = hasText && !voiceSession;
  if ($("voiceHint")) $("voiceHint").hidden = !matched || previewMode || Boolean(voiceSession);
  input.style.height = "auto";
  if (input.scrollHeight) input.style.height = Math.min(input.scrollHeight, 112) + "px";
}
function setVoiceButton(recording) {
  const button = $("voiceBtn");
  button.classList.toggle("recording", recording);
  button.querySelector("use").setAttribute("href", recording ? "#i-stop" : "#i-mic");
  button.setAttribute("aria-label", recording ? "Arrêter et envoyer le vocal" : "Enregistrer un vocal");
  button.title = recording ? "Arrêter et envoyer" : "Enregistrer un vocal";
}
$("messageInput").addEventListener("input", () => {
  updateComposer();
  signalTyping();
});
$("messageInput").addEventListener("blur", stopTyping);
$("messageInput").addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing && window.matchMedia("(pointer: fine)").matches) {
    event.preventDefault();
    if (!$("sendBtn").disabled && $("messageInput").value.trim()) $("messageForm").requestSubmit();
  }
});
document.querySelectorAll(".chat-actions button").forEach(button => {
  button.addEventListener("click", () => { $("chatMenu").open = false; });
});
document.addEventListener("click", event => {
  if (!$("chatMenu").contains(event.target)) $("chatMenu").open = false;
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") $("chatMenu").open = false;
});
updateComposer();
$("messageForm").addEventListener("submit", event => {
  event.preventDefault();
  const text = $("messageInput").value.trim();
  if (!matched || !text) return;
  stopTyping();
  if (previewMode) {
    addMessage(text, true);
    $("messageInput").value = "";
    updateComposer();
    $("messageInput").focus();
    $("messageInput").disabled = true;
    $("sendBtn").disabled = true;
    showTyping();
    const replies = ["Je vois 😊 Tu veux m’en dire un peu plus ?", "C’est intéressant ! Raconte-moi.", "Merci pour ton message 👋"];
    const reply = replies[previewReply++ % replies.length];
    later(() => {
      previewIncoming(reply);
      $("messageInput").disabled = false;
      $("sendBtn").disabled = false;
      $("messageInput").focus();
    }, 800);
    return;
  }
  if (!socket?.connected) return toast("Connexion interrompue. Réessaie après la reconnexion.");
  const reply = selectedReply;
  const item = addMessage(text, true);
  item.dataset.state = "pending";
  socket.timeout(8000).emit("send-message", { roomId: chatRoomId, text, replyId: reply?.id }, (error, response) => {
    if (!item.isConnected) return;
    if (error || !response?.ok) {
      item.dataset.state = "unconfirmed";
      toast("L’envoi de ce message n’a pas été confirmé.");
    } else {
      delete item.dataset.state;
      decorateMessage(item, { id: response.id, sender: socket.id, kind: "text", text, reply });
    }
  });
  clearReply();
  $("messageInput").value = "";
  updateComposer();
  $("messageInput").focus();
});
$("reportBtn").addEventListener("click", () => {
  if (!matched) return;
  $("reportReason").value = "";
  $("reportPreviewNotice").hidden = !previewMode;
  $("reportSubmitLabel").textContent = previewMode ? "Tester le signalement" : "Envoyer le signalement";
  $("reportDialog").showModal();
});
$("reportForm").addEventListener("submit", event => {
  event.preventDefault();
  const reason = $("reportReason").value.trim();
  if (!reason || !matched) return;
  if (previewMode) {
    $("reportDialog").close();
    return toast("Test terminé. Aucun signalement réel n’a été envoyé.");
  }
  if (!socket?.connected) return toast("Connexion interrompue. Réessaie après la reconnexion.");
  socket.emit("report-partner", reason);
  $("reportDialog").close();
});
document.querySelectorAll(".header-nav a").forEach(link => {
  link.addEventListener("click", () => {
    if (!$("chatView").hidden) {
      socket?.emit("leave-chat");
      showLanding();
    }
  });
});

async function initialize() {
  $("continueBtn").disabled = true;
  try {
    updateState(await api("/api/bootstrap"));
    connectSocket();
    const params = new URLSearchParams(window.location.search);
    if (params.get("preview") === "1") {
      startPreview();
      return;
    }
    const payment = params.get("payment");
    if (payment) {
      window.history.replaceState({}, "", window.location.pathname);
      currentPrefs = restorePreferences();
      if (payment === "return") {
        try { updateState(await api("/api/payments/refresh", {})); }
        catch (error) { toast(error.message); }
      }
      if (state.access.active) {
        if (currentPrefs) startChat(currentPrefs);
        else toast("Ton accès est actif. Choisis tes préférences pour discuter.");
      } else {
        openPayment();
        if (payment === "cancel") toast("Paiement annulé. Tu peux vérifier son état.");
      }
    }
  } catch {
    toast("Impossible de charger Cas.Sn. Vérifie que le serveur est démarré.");
  } finally { $("continueBtn").disabled = false; }
}
initialize();
function cancelVoiceRecording() {
  voiceRequest++;

  if (!voiceSession) return;

  voiceSession.cancelled = true;

  if (voiceSession.recorder.state === "recording") {
    voiceSession.recorder.stop();
  }
}

function showRecordingEffects(stream, session) {
  const panel = $("voiceRecordingPanel");
  const bars = Array.from($("recordingWave").children);
  const started = Date.now();
  panel.hidden = false;
  $("recordingTime").textContent = "0:00";
  let context, analyser, source, frame;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  try {
    if (AudioContextClass) {
      context = new AudioContextClass();
      analyser = context.createAnalyser();
      analyser.fftSize = 256;
      source = context.createMediaStreamSource(stream);
      source.connect(analyser);
      if (context.state === "suspended") context.resume().catch(() => {});
    }
  } catch {}
  const samples = analyser ? new Uint8Array(analyser.fftSize) : null;
  panel.classList.toggle("has-levels", Boolean(analyser));
  function draw() {
    $("recordingTime").textContent = formatVoiceTime((Date.now() - started) / 1000);
    if (analyser && samples) {
      analyser.getByteTimeDomainData(samples);
      bars.forEach((bar, index) => {
        const offset = Math.floor(index * samples.length / bars.length);
        const level = Math.abs(samples[offset] - 128) / 128;
        bar.style.height = (5 + Math.min(23, level * 90)) + "px";
      });
    }
    frame = requestAnimationFrame(draw);
  }
  frame = requestAnimationFrame(draw);
  session.stopEffects = () => {
    cancelAnimationFrame(frame);
    source?.disconnect();
    if (context && context.state !== "closed") context.close().catch(() => {});
    panel.hidden = true;
    panel.classList.remove("has-levels");
    bars.forEach(bar => { bar.style.height = ""; });
  };
}

function finishVoiceRecording(cancelled = false) {
  if (!voiceSession) {
    voiceRequest++;
    return;
  }
  if (cancelled) voiceSession.cancelled = true;
  if (voiceSession.recorder.state === "recording") voiceSession.recorder.stop();
}
$( "cancelVoiceBtn" ).addEventListener("click", () => finishVoiceRecording(true));
$( "sendVoiceBtn" ).addEventListener("click", () => finishVoiceRecording());

function createVoiceRecorder(stream) {
  const formats = ["audio/mp4", "audio/mp4;codecs=mp4a.40.2", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
  for (const mimeType of formats) {
    try {
      if (typeof MediaRecorder.isTypeSupported === "function" && !MediaRecorder.isTypeSupported(mimeType)) continue;
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 48000 });
      return { recorder, mimeType };
    } catch {}
  }
  const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 48000 });
  return { recorder, mimeType: "" };
}

async function startVoiceRecording(mode, gesture = null) {
  if (!matched || !chatRoomId || previewMode || !socket?.connected || voiceOpening || voiceSession) return;
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    toast("Le micro nécessite un navigateur compatible et une connexion HTTPS.");
    return;
  }
  voiceOpening = true;
  const request = ++voiceRequest;
  const roomId = chatRoomId;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (request !== voiceRequest || !matched || chatRoomId !== roomId || !socket?.connected) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    const { recorder, mimeType: requestedMimeType } = createVoiceRecorder(stream);
    const chunks = [];
    const session = { recorder, roomId, cancelled: false, started: Date.now() };
    voiceSession = session;
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onerror = () => { session.cancelled = true; toast("L’enregistrement a été interrompu."); };
    recorder.onstop = async () => {
      stream.getTracks().forEach(track => track.stop());
      clearTimeout(session.timer);
      session.stopEffects?.();
      if (socket?.connected && chatRoomId === roomId) socket.emit("voice-recording", false);
      try {
        if (session.cancelled) return;
        if (Date.now() - session.started < 250) {
          toast("Maintiens le micro un peu plus longtemps.");
          return;
        }
        const type = recorder.mimeType || chunks.find(chunk => chunk.type)?.type || requestedMimeType || "audio/webm";
        const blob = new Blob(chunks, { type });
        if (!blob.size) return toast("Aucun son enregistré. Réessaie.");
        if (blob.size > 900000) return toast("Le vocal est trop long. Réessaie plus court.");
        const audio = await blob.arrayBuffer();
        if (!matched || chatRoomId !== roomId || !socket?.connected) return;
        socket.timeout(20000).emit("send-voice", { audio, mimeType: type, roomId, replyId: selectedReply?.id }, (error, response) => {
          if (error || !response?.ok) toast("Le vocal n’a pas été confirmé. Vérifie la connexion.");
        });
        clearReply();
      } catch {
        toast("Impossible d’envoyer le vocal.");
      } finally {
        if (voiceSession === session) voiceSession = null;
        setVoiceButton(false);
        updateComposer();
        $("voiceStatus").hidden = true;
        $("voiceRecordingPanel").classList.remove("is-toggle", "will-cancel");
      }
    };
    recorder.start();
    if (gesture?.released || gesture?.locked) mode = "toggle";
    session.mode = mode;
    showRecordingEffects(stream, session);
    $("voiceRecordingPanel").classList.toggle("is-toggle", mode === "toggle");
    $("recordingHint").textContent = mode === "toggle" ? "Enregistrement en cours" : "Relâche pour envoyer · glisse pour annuler";
    socket.emit("voice-recording", true);
    setVoiceButton(true);
    updateComposer();
    session.timer = setTimeout(() => finishVoiceRecording(), 60000);
  } catch (error) {
    stream?.getTracks().forEach(track => track.stop());
    voiceSession = null;
    if (request === voiceRequest) toast(error?.name === "NotAllowedError" ? "Autorise le micro dans les réglages du navigateur." : "Impossible d’utiliser le micro.");
  } finally {
    voiceOpening = false;
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    voiceGesture = null;
    cancelVoiceRecording();
  }
});
const micButton = $("voiceBtn");
micButton.addEventListener("contextmenu", event => event.preventDefault());
micButton.addEventListener("pointerdown", event => {
  if (event.button !== 0 || !matched || previewMode) return;
  event.preventDefault();
  if (voiceSession) {
    if (voiceSession.mode === "toggle") finishVoiceRecording();
    return;
  }
  if (voiceGesture || voiceOpening) return;
  const gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, cancel: false, locked: false, released: false };
  voiceGesture = gesture;
  try { micButton.setPointerCapture(event.pointerId); } catch {}
  startVoiceRecording("hold", gesture);
});
micButton.addEventListener("pointermove", event => {
  if (!voiceGesture || voiceGesture.id !== event.pointerId) return;
  if (Number.isFinite(event.clientY) && Number.isFinite(voiceGesture.y) && event.clientY < voiceGesture.y - 75) voiceGesture.locked = true;
  voiceGesture.cancel = !voiceGesture.locked && event.clientX < voiceGesture.x - 65;
  $("voiceRecordingPanel").classList.toggle("will-cancel", voiceGesture.cancel);
  $("recordingHint").textContent = voiceGesture.locked ? "Enregistrement verrouillé" : voiceGesture.cancel ? "Relâche pour annuler" : "Relâche pour envoyer";
});
function endVoiceGesture(event, cancelled) {
  if (!voiceGesture || voiceGesture.id !== event.pointerId) return;
  const gesture = voiceGesture;
  voiceGesture = null;
  if (cancelled || gesture.cancel) {
    finishVoiceRecording(true);
    return;
  }
  gesture.released = true;
  if (!voiceSession) {
    gesture.locked = true;
    return;
  }
  if (gesture.locked || Date.now() - voiceSession.started < 300) {
    voiceSession.mode = "toggle";
    $("voiceRecordingPanel").classList.toggle("is-toggle", true);
    $("recordingHint").textContent = "Enregistrement en cours";
    return;
  }
  finishVoiceRecording();
}
micButton.addEventListener("pointerup", event => endVoiceGesture(event, false));
micButton.addEventListener("pointercancel", event => endVoiceGesture(event, true));
micButton.addEventListener("lostpointercapture", event => endVoiceGesture(event, true));
micButton.addEventListener("click", event => {
  if (event.detail !== 0) return;
  if (voiceSession) finishVoiceRecording();
  else startVoiceRecording("toggle");
});

// Musique d'accueil Cas.Sn
const welcomeMusic = new Audio("/accueil-mbalax.mp3");
welcomeMusic.preload = "auto";
welcomeMusic.loop = true;
welcomeMusic.volume = 0.7;

let welcomeMusicFinished = false;
let welcomeMusicPlaying = false;
let welcomePlayAttempt = 0;

function startWelcomeMusic() {
  if (welcomeMusicFinished || $("landing").hidden || communityRulesDialog?.open) return;
  const attempt = ++welcomePlayAttempt;
  welcomeMusicPlaying = true;
  $("welcomeSoundBtn").hidden = false;
  $("welcomeSoundBtn").textContent = "Couper le son d’accueil";
  welcomeMusic.play().then(() => {
    if (welcomeMusicFinished) welcomeMusic.pause();
  }).catch(() => {
    if (welcomeMusicFinished || attempt !== welcomePlayAttempt) return;
    welcomeMusicPlaying = false;
    $("welcomeSoundBtn").hidden = false;
    $("welcomeSoundBtn").textContent = "Activer le son d’accueil";
  });
}

function stopWelcomeMusic() {
  welcomePlayAttempt++;
  welcomeMusicFinished = true;
  welcomeMusicPlaying = false;
  welcomeMusic.pause();
  welcomeMusic.currentTime = 0;
  $("welcomeSoundBtn").hidden = true;
}

function resetWelcomeMusic() {
  welcomeMusicFinished = false;
  startWelcomeMusic();
}

function startWelcomeOnInteraction(event) {
  if (communityRulesDialog?.open) return;
  if ($("welcomeSoundBtn").contains(event.target)) return;
  if (!welcomeMusicPlaying && !welcomeMusicFinished && !$("landing").hidden) startWelcomeMusic();
}

$("welcomeSoundBtn").addEventListener("click", () => {
  if (welcomeMusicPlaying) stopWelcomeMusic();
  else startWelcomeMusic();
});
welcomeMusic.addEventListener("error", () => {
  welcomeMusicPlaying = false;
  $("welcomeSoundBtn").hidden = false;
  $("welcomeSoundBtn").textContent = "Réessayer le son d’accueil";
});
document.addEventListener("keydown", startWelcomeOnInteraction, true);
document.addEventListener("click", startWelcomeOnInteraction, true);

startWelcomeMusic();

// Vérifier les paiements en attente auprès du serveur.
let checkingSas = false;
setInterval(async () => {
  if (!state || !["saspay-test", "saspay-live"].includes(state.mode) || !state.pending || checkingSas || document.hidden) return;
  checkingSas = true;
  try {
    const next = await api("/api/payments/refresh", {});
    updateState(next);
    if (next.access.active) {
      if ($("paymentDialog").open) $("paymentDialog").close();
      toast("Paiement confirmé. Ton accès est actif.");
    }
  } catch {} finally { checkingSas = false; }
}, 8000);

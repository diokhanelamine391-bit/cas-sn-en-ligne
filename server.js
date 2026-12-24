const express = require("express");
const http = require("node:http");
const path = require("node:path");
const { randomUUID, createHash, timingSafeEqual } = require("node:crypto");
const { Server } = require("socket.io");
const { readConfig, PRICE, DURATION_MS } = require("./lib/config");
const { openStore } = require("./lib/store");
const { preferences, compatible, sharedTopic } = require("./lib/matching");
const { createLimiter, allowedOrigin, securityHeaders } = require("./lib/security");
const { makePayDunya, refreshPayment, CHANNELS } = require("./lib/payments");
const { makeSasPay } = require("./lib/saspay");

function sessionId(cookie = "") {
  const entry = cookie.split(";").map(part => part.trim()).find(part => part.startsWith("cas_session="));
  return entry ? entry.slice("cas_session=".length) : "";
}

function createCasServer(config, options = {}) {
  const store = options.store || openStore(config.dataDir);
  const sasEnabled = ["saspay-test", "saspay-live"].includes(config.mode);
  const gateway = options.gateway || (sasEnabled ? makeSasPay(config) : makePayDunya({ ...config, mode: config.mode === "wave-link" ? "live" : config.mode }));
  const paydunyaEnabled = ["sandbox", "live"].includes(config.mode) || Boolean(config.orangeEnabled);
  const app = express();
  const server = http.createServer(app);
  // Les vocaux de 900 Ko peuvent être encodés en base64 en mode polling.
  const limiter = createLimiter();
  // N’utiliser les adresses transmises que derrière un proxy de confiance configuré.
  function clientAddress(req) {
    const hops = config.proxyHops || 0;
    const forwarded = String(req.headers["x-forwarded-for"] || "").split(",").map(s => s.trim()).filter(Boolean);
    return hops && forwarded.length ? forwarded[Math.max(0, forwarded.length - hops)] : req.socket.remoteAddress;
  }
  const io = new Server(server, {
    maxHttpBufferSize: 1_250_000,
    allowRequest(req, callback) {
      const ok = allowedOrigin(req.headers.origin, config.publicUrl) &&
        req.headers["sec-fetch-site"] !== "cross-site" &&
        limiter.take("handshake:" + clientAddress(req), 120, 60000);
      callback(null, ok);
    }
  });
  const waiting = new Map();
  const rooms = new Map();
  const creating = new Set();
  const sasIntents = new Map();

  app.disable("x-powered-by");
  app.use(securityHeaders(config.publicUrl));
  app.use("/api", (req, res, next) => {
    if (req.headers["sec-fetch-site"] === "cross-site" ||
        !allowedOrigin(req.headers.origin, config.publicUrl)) {
      return res.status(403).json({ error: "Origine refusée." });
    }
    const ip = clientAddress(req);
    if (!limiter.take("api:" + ip, 600, 60000)) {
      res.setHeader("Retry-After", "60");
      return res.status(429).json({ error: "Trop de demandes. Réessaie dans une minute." });
    }
    if (req.path === "/access/restore" && !limiter.take("restore:" + ip, 10, 900000)) {
      res.setHeader("Retry-After", "900");
      return res.status(429).json({ error: "Trop de tentatives. Réessaie plus tard." });
    }
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use(express.json({ limit: "32kb" }));
  app.use(express.urlencoded({ extended: true, limit: "32kb" }));

  function setSession(res, id) {
    res.cookie("cas_session", id, {
      httpOnly: true, sameSite: "lax", secure: config.publicUrl.startsWith("https://"),
      maxAge: 365 * 24 * 60 * 60 * 1000, path: "/"
    });
  }
  async function accessInfo(id) {
  const until = await store.getUntil(id, config.mode);
  const blocked = await store.isBlocked(id);

  return {
    active: !blocked && until > Date.now(),
    validUntil: until || null,
    blocked
  };
}
  async function bootstrap(id) {
    const pending = !(paydunyaEnabled || sasEnabled) || (await accessInfo(id)).active ? [] : await store.pendingPayments(id, config.mode);
    return {
      mode: config.mode, price: PRICE, durationHours: DURATION_MS / 3600000,
      access: await accessInfo(id),
      recoveryCode: (await store.getVisitor(id)).recovery_code,
      waveUrl: config.mode === "wave-link" ? config.waveUrl : null,
      orangeEnabled: !sasEnabled && config.mode !== "free" && (config.mode !== "wave-link" || Boolean(config.orangeEnabled)),
      waveRequest: config.mode === "wave-link" ? await store.latestWaveRequest(id) || null : null,
      pending: pending[0] ? { provider: pending[0].provider, url: pending[0].checkout_url,
        legacy: sasEnabled && !pending[0].token.startsWith("checkout:") && !pending[0].checkout_url } : null
    };
  }
  const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  function requireAdmin(req, res, next) {
    res.setHeader("Cache-Control", "no-store");
    if (!config.adminPassword || config.adminPassword.length < 16) {
      return res.status(404).type("text").send("Espace propriétaire indisponible.");
    }
    const header = req.headers.authorization || "";
    let username = "", password = "";
    if (header.startsWith("Basic ")) {
      try {
        const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
        const separator = decoded.indexOf(":");
        if (separator >= 0) {
          username = decoded.slice(0, separator);
          password = decoded.slice(separator + 1);
        }
      } catch {}
    }
    const expected = createHash("sha256").update(config.adminPassword).digest();
    const supplied = createHash("sha256").update(password).digest();
    const valid = username === "proprietaire" && timingSafeEqual(expected, supplied);
    if (!valid) {
      const ip = clientAddress(req);
      if (!limiter.take("admin-auth:" + ip, 8, 900000)) {
        res.setHeader("Retry-After", "900");
        return res.status(429).type("text").send("Trop d’essais. Réessaie dans 15 minutes.");
      }
      res.setHeader("WWW-Authenticate", 'Basic realm="Cas.Sn propriétaire", charset="UTF-8"');
      return res.status(401).type("text").send("Connexion propriétaire requise.");
    }
    next();
  }
  function requireAdminSameOrigin(req, res, next) {
    if (!req.get("origin") || !allowedOrigin(req.get("origin"), config.publicUrl) || req.headers["sec-fetch-site"] === "cross-site") {
      return res.status(403).json({ error: "Origine refusée." });
    }
    next();
  }

  app.get("/admin", requireAdmin, (_req, res) => res.sendFile(path.join(__dirname, "owner", "admin.html")));
  app.get("/admin/assets/admin.css", requireAdmin, (_req, res) => res.sendFile(path.join(__dirname, "owner", "admin.css")));
  app.get("/admin/assets/admin.js", requireAdmin, (_req, res) => res.sendFile(path.join(__dirname, "owner", "admin.js")));

  app.get("/api/admin/overview", requireAdmin, asyncRoute(async (_req, res) => {
    const reports = await store.listAdminReports();
    const blocks = await store.listAdminBlocks();
    const stats = await store.adminStats();
    const reportById = new Map(reports.map(report => [report.visitor_id, report]));
    const manualBlocks = new Map(blocks.map(block => [block.visitor_id, block]));
    const liveVisitors = new Map();
    for (const socket of io.sockets.sockets.values()) {
      const id = socket.data.visitorId;
      if (!id) continue;
      let visitor = liveVisitors.get(id);
      if (!visitor) {
        visitor = { id, connectedAt: socket.data.connectedAt || Date.now(), inDiscussion: false, searching: false, location: null };
        liveVisitors.set(id, visitor);
      }
      visitor.connectedAt = Math.min(visitor.connectedAt, socket.data.connectedAt || visitor.connectedAt);
      visitor.inDiscussion ||= Boolean(socket.data.roomId);
      visitor.searching ||= waiting.has(socket.id);
      if (socket.data.location && (!visitor.location || socket.data.location.sharedAt > visitor.location.sharedAt)) {
        visitor.location = socket.data.location;
      }
    }
    const visitors = Array.from(liveVisitors.values(), visitor => {
      const report = reportById.get(visitor.id);
      const manualBlock = manualBlocks.get(visitor.id);
      const reportCount = Number(report?.report_count || 0);
      const blocked = Boolean(manualBlock) || reportCount >= 11;
      return {
        id: visitor.id,
        status: blocked ? "Bloqué" : visitor.inDiscussion ? "En discussion" : visitor.searching ? "En recherche" : "Sur le site",
        connectedAt: visitor.connectedAt,
        location: visitor.location,
        reportCount,
        blocked,
        manualBlocked: Boolean(manualBlock)
      };
    }).sort((a, b) => Number(b.status === "En discussion") - Number(a.status === "En discussion") || a.connectedAt - b.connectedAt);
    const searching = Array.from(liveVisitors.values()).filter(visitor => visitor.searching).length;
    const activeDiscussions = Array.from(rooms, ([roomId, room]) => {
      const participants = room.users.map((socketId, index) => ({
        socketId,
        label: `Participant ${index + 1}`,
        connected: io.sockets.sockets.has(socketId)
      }));
      return {
        id: roomId,
        startedAt: room.startedAt || null,
        observed: Boolean(room.observedAt),
        participants: participants.filter(participant => participant.connected).map(({ label }) => label)
      };
    }).filter(room => room.participants.length === 2);
    res.json({ online: visitors.length, discussions: rooms.size, activeDiscussions, searching, stats, visitors, reports, blocks });
  }));
  app.post("/api/admin/discussions/:roomId/observe", requireAdmin, requireAdminSameOrigin, (req, res) => {
    const room = rooms.get(req.params.roomId);
    if (!room || room.users.some(socketId => !io.sockets.sockets.has(socketId))) {
      return res.status(404).json({ error: "Cette discussion n’est plus active." });
    }
    if (!room.observedAt) {
      room.observedAt = Date.now();
      room.observedAfterSequence = room.messageCounter || 0;
      io.to(req.params.roomId).emit("moderator-joined");
    }
    res.json({ ok: true, observedAt: room.observedAt });
  });
  app.post("/api/admin/discussions/:roomId/leave", requireAdmin, requireAdminSameOrigin, (req, res) => {
    const room = rooms.get(req.params.roomId);
    if (room?.observedAt) {
      room.observedAt = null;
      room.observedAfterSequence = null;
      io.to(req.params.roomId).emit("moderator-left");
    }
    res.json({ ok: true });
  });
  app.get("/api/admin/discussions/:roomId", requireAdmin, (req, res) => {
    const room = rooms.get(req.params.roomId);
    if (!room || !room.observedAt) return res.status(404).json({ error: "Cette discussion n’est plus disponible." });
    const participants = new Map(room.users.map((socketId, index) => [socketId, `Participant ${index + 1}`]));
    const messages = Array.from(room.messages.values())
      .filter(message => message.sequence > (room.observedAfterSequence || 0))
      .map(message => ({
        sender: participants.get(message.sender) || "Participant",
        kind: message.kind,
        text: message.kind === "voice" ? "Message vocal (audio non accessible à l’admin)" : message.text,
        createdAt: message.createdAt
      }));
    res.json({ participants: room.users.length, observedAt: room.observedAt, messages });
  });
  app.post("/api/admin/visitors/:visitorId/block", requireAdmin, requireAdminSameOrigin, asyncRoute(async (req, res) => {
    const id = req.params.visitorId;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      return res.status(400).json({ error: "Identifiant invalide." });
    }
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 120) : "";
    if (!await store.blockVisitor(id, reason || "Blocage manuel par le propriétaire")) {
      return res.status(404).json({ error: "Visiteur introuvable." });
    }
    for (const participant of io.sockets.sockets.values()) {
      if (participant.data.visitorId !== id) continue;
      participant.data.access = { ...(participant.data.access || {}), blocked: true };
      leave(participant);
      participant.emit("access-required");
    }
    res.json({ ok: true });
  }));
  app.post("/api/admin/visitors/:visitorId/unblock", requireAdmin, requireAdminSameOrigin, asyncRoute(async (req, res) => {
    const id = req.params.visitorId;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      return res.status(400).json({ error: "Identifiant invalide." });
    }
    if (!await store.unblockVisitor(id)) return res.status(404).json({ error: "Blocage manuel introuvable." });
    for (const participant of io.sockets.sockets.values()) {
      if (participant.data.visitorId === id) participant.data.access = await accessInfo(id);
    }
    res.json({ ok: true });
  }));

  app.post("/api/payments/notify", asyncRoute(async (req, res) => {
    let data = req.body?.data || req.body;
    if (typeof data === "string") {
      try { data = JSON.parse(data); } catch { return res.sendStatus(400); }
    }
    const token = data?.invoice?.token || data?.token;
    const payment = typeof token === "string" ? await store.getPayment(token) : null;
    if (payment && payment.mode === config.mode && paydunyaEnabled) {
      await refreshPayment(store, gateway, payment);
    }
    res.sendStatus(200);
  }));

  app.use("/api", asyncRoute(async (req, res, next) => {
    let visitor = await store.getVisitor(sessionId(req.headers.cookie));
    if (!visitor) {
      if (!limiter.take("new-visitor:" + clientAddress(req), 60, 600000)) {
        return res.status(429).json({ error: "Trop de nouvelles sessions. Réessaie plus tard." });
      }
      visitor = await store.createVisitor();
      setSession(res, visitor.id);
    }
    req.visitor = visitor;
    next();
  }));
  app.get("/api/bootstrap", asyncRoute(async (req, res) => res.json(await bootstrap(req.visitor.id))));
  app.get("/api/status", (_req, res) => res.json({ online: io.sockets.sockets.size }));
  app.post("/api/access/restore", asyncRoute(async (req, res) => {
    const code = typeof req.body?.code === "string" ? req.body.code.replace(/[\s-]/g, "").toUpperCase() : "";
    const visitor = code ? await store.findRecovery(code) : null;
    const pending = visitor && config.mode === "wave-link" && (await store.latestWaveRequest(visitor.id))?.status === "pending";
    if (!visitor || (await store.getUntil(visitor.id, config.mode) <= Date.now() && !pending)) {
      return res.status(404).json({ error: "Code introuvable ou accès expiré." });
    }
    setSession(res, visitor.id);
    res.json(await bootstrap(visitor.id));
  }));
  app.post("/api/payments/free", asyncRoute(async (req, res) => {
    if (config.mode !== "free") return res.status(404).json({ error: "Accès gratuit indisponible." });
    await store.freePass(req.visitor.id);
    res.json(await bootstrap(req.visitor.id));
  }));
  app.post("/api/payments/wave-request", asyncRoute(async (req, res) => {
    if (config.mode !== "wave-link") return res.status(404).json({ error: "Paiement Wave par lien indisponible." });
    if ((await accessInfo(req.visitor.id)).active) return res.status(409).json({ error: "Ton accès est déjà actif." });
    if ((await store.pendingPayments(req.visitor.id, config.mode)).length) {
      return res.status(409).json({ error: "Un autre paiement est déjà en cours." });
    }
    const reference = typeof req.body?.reference === "string" ? req.body.reference.trim().toUpperCase() : "";
        if (!/^[A-Z0-9_-]{6,64}$/.test(reference)) {
      return res.status(400).json({ error: "Saisis la référence de transaction indiquée par Wave." });
    }
    try {
      await store.addWaveRequest(req.visitor.id, reference);
      res.json(await bootstrap(req.visitor.id));
    } catch (error) {
      res.status(409).json({ error: error.message });
    }
  }));
  app.post("/api/payments/create", asyncRoute(async (req, res) => {
    if (config.mode === "free") return res.status(400).json({ error: "Utilise l’accès gratuit." });
    const provider = req.body?.provider;
    if (!Object.hasOwn(CHANNELS, provider)) return res.status(400).json({ error: "Choisis Wave ou Orange Money." });
    if (config.mode === "wave-link" && (!config.orangeEnabled || provider !== "orange")) {
      return res.status(400).json({ error: "Utilise le lien Wave pour ce paiement." });
    }
    if (config.mode === "wave-link" && (await store.latestWaveRequest(req.visitor.id))?.status === "pending") {
      return res.status(409).json({ error: "Une demande Wave est déjà en attente." });
    }
    const id = req.visitor.id;
    if ((await accessInfo(id)).active) return res.status(409).json({ error: "Ton accès est déjà actif." });
    if (creating.has(id)) return res.status(409).json({ error: "Une demande est déjà en cours." });
    creating.add(id);
    try {
      for (const payment of await store.pendingPayments(id, config.mode)) {
        const status = await refreshPayment(store, gateway, payment);
        if (status === "completed") return res.status(409).json({ error: "Ton accès vient d’être activé. Actualise la page." });
        if (status === "pending") {
          if (sasEnabled && req.body?.resumeHosted === true) {
            if (payment.token.startsWith("checkout:") && payment.checkout_url) return res.json({ url: payment.checkout_url });
            if (!payment.checkout_url && !payment.token.startsWith("checkout:")) continue;
          }
          return res.status(409).json({ error: "Un paiement est déjà en cours. Reprends-le ou vérifie son état." });
        }
      }
      let details;
      if (sasEnabled) {
        const raw = String(req.body?.phone || "").replace(/[\s()-]/g, "");
        const phone = /^\d{9}$/.test(raw) ? "+221" + raw : raw;
        if (provider !== "wave" || !/^\+221\d{9}$/.test(phone)) return res.status(400).json({ error: "Saisis un numéro sénégalais valide." });
        const firstName = String(req.body?.firstName || "").trim();
        const lastName = String(req.body?.lastName || "").trim();
        const email = String(req.body?.email || "").trim();
        if (![firstName, lastName].every(v => v.length > 0 && v.length <= 80 && !/[\x00-\x1f]/.test(v)) || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return res.status(400).json({ error: "Renseigne ton prénom, ton nom et une adresse e-mail valide." });
        }
        const fingerprint = createHash("sha256").update(JSON.stringify([phone, firstName, lastName, email])).digest("hex");
        const now = Date.now();
        for (const [key, item] of sasIntents) if (now - item.time > 900000) sasIntents.delete(key);
        let intent = sasIntents.get(id);
        if (!intent || intent.fingerprint !== fingerprint) {
          intent = { fingerprint, intent: randomUUID(), time: now };
          sasIntents.set(id, intent);
        }
        details = { phone, firstName, lastName, email, intent: intent.intent };
      }
      const invoice = await gateway.create(provider, details);
      await store.addPayment({ ...invoice, visitorId: id, mode: config.mode, provider });
      if (sasEnabled) sasIntents.delete(id);
      res.json({ url: invoice.url });
    } finally {
      creating.delete(id);
    }
  }));
  app.post("/api/payments/refresh", asyncRoute(async (req, res) => {
    if (paydunyaEnabled || sasEnabled) {
      for (const payment of await store.pendingPayments(req.visitor.id, config.mode)) {
        if (await refreshPayment(store, gateway, payment) === "completed") break;
      }
    }
    res.json(await bootstrap(req.visitor.id));
  }));
  app.use("/vendor/three", express.static(path.join(__dirname, "node_modules", "three", "build")));
  app.use(express.static(path.join(__dirname, "public")));
  app.use((error, _req, res, _next) => {
    if (error.type === "entity.parse.failed" || error.type === "entity.too.large") {
      return res.status(error.type === "entity.too.large" ? 413 : 400).json({ error: "Demande invalide." });
    }
    console.error("Demande Cas.Sn interrompue :", error.message);
    res.status(503).json({ error: error.publicMessage || "La demande n’a pas abouti. Réessaie dans un instant." });
  });

  io.use((socket, next) => { (async () => {
    const visitor = await store.getVisitor(sessionId(socket.handshake.headers.cookie));
    if (!visitor) return next(new Error("Ouvre d’abord la page Cas.Sn."));
    socket.data.visitorId = visitor.id;
    socket.data.access = await accessInfo(visitor.id);
    next();
  })().catch(() => next(new Error("Connexion indisponible."))); });
  const hasAccess = socket => Boolean(socket.data.access && !socket.data.access.blocked && socket.data.access.validUntil > Date.now());
  function leave(socket, notify = true) {
    waiting.delete(socket.id);
    const roomId = socket.data.roomId;
    socket.data.roomId = null;
    if (!roomId) return;
    const room = rooms.get(roomId);
    rooms.delete(roomId);
    socket.leave(roomId);
    if (!room) return;
    const otherId = room.users.find(id => id !== socket.id);
    const other = io.sockets.sockets.get(otherId);
    if (other) {
      socket.data.lastPartnerVisitorId = other.data.visitorId;
      other.data.lastPartnerVisitorId = socket.data.visitorId;
      other.data.roomId = null;
      other.leave(roomId);
      if (notify && other.connected) {
        other.emit("partner-left", { gender: socket.data.prefs?.gender || null });
        if (other.data.prefs && hasAccess(other)) match(other, other.data.prefs);
      }
    }
    return other;
  }
  function match(socket, raw) {
    if (!hasAccess(socket)) return socket.emit("access-required");
    const prefs = preferences(raw);
    if (!prefs) return socket.emit("preferences-error");
    socket.data.prefs = prefs;
    waiting.delete(socket.id);
    for (const [otherId, otherPrefs] of waiting) {
      const other = io.sockets.sockets.get(otherId);
      if (!other || !other.connected || !hasAccess(other)) {
        waiting.delete(otherId);
        continue;
      }
      if (other.data.visitorId === socket.data.visitorId || !compatible(prefs, otherPrefs)) continue;
      if (other.data.visitorId === socket.data.lastPartnerVisitorId ||
          socket.data.visitorId === other.data.lastPartnerVisitorId) continue;
      waiting.delete(otherId);
      const roomId = randomUUID();
      const topic = sharedTopic(prefs, otherPrefs);
      rooms.set(roomId, { users: [socket.id, otherId], topic, startedAt: Date.now(), observedAt: null, observedAfterSequence: null, messageCounter: 0, messages: new Map() });
      socket.data.roomId = roomId;
      other.data.roomId = roomId;
      socket.join(roomId);
      other.join(roomId);
      socket.emit("matched", { roomId, topic, partnerGender: otherPrefs.gender });
      other.emit("matched", { roomId, topic, partnerGender: prefs.gender });
      return;
    }
    waiting.set(socket.id, prefs);
    socket.emit("searching");
  }
  // Regrouper les changements de présence lors des arrivées et départs en rafale.
  let onlineTimer = null, closing = false;
  function online() {
    if (closing || onlineTimer) return;
    onlineTimer = setTimeout(() => {
      onlineTimer = null;
      io.emit("online-count", io.sockets.sockets.size);
    }, 1000);
    onlineTimer.unref();
  }
  io.on("connection", socket => {
    socket.data.connectedAt = Date.now();
    function rememberMessage(kind, text, replyId) {
      const room = rooms.get(socket.data.roomId);
      if (!room) return null;
      const reply = replyId ? room.messages.get(replyId) : null;
      if (replyId && !reply) return null;
      const message = { id: randomUUID(), sender: socket.id, kind, text, createdAt: Date.now(), sequence: ++room.messageCounter };
      room.messages.set(message.id, message);
      if (room.messages.size > 100) room.messages.delete(room.messages.keys().next().value);
      return { ...message, reply: reply || null };
    }
    socket.emit("online-count", io.sockets.sockets.size);
    online();
    // Limite globale par connexion, y compris les indicateurs de saisie.
    socket.use((_packet, next) => {
      if (limiter.take("events:" + socket.id, 160, 10000)) next();
    });
    const limits = new Map();
    function allowed(kind, capacity, perSecond) {
      const now = Date.now();
      const bucket = limits.get(kind) || { tokens: capacity, at: now };
      bucket.tokens = Math.min(capacity, bucket.tokens + (now - bucket.at) * perSecond / 1000);
      bucket.at = now;
      const ok = bucket.tokens >= 1;
      if (ok) bucket.tokens--;
      limits.set(kind, bucket);
      return ok;
    }
    socket.on("share-location", (raw, acknowledge) => {
      const reply = typeof acknowledge === "function" ? acknowledge : () => {};
      if (!allowed("location", 3, 0.05)) return reply({ ok: false });
      if (raw === null) {
        socket.data.location = null;
        return reply({ ok: true, shared: false });
      }
      const latitude = Number(raw?.latitude);
      const longitude = Number(raw?.longitude);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return reply({ ok: false });
      // Ne conserver que la zone arrondie (environ 1 km), jamais les coordonnées précises.
      socket.data.location = {
        latitude: Math.round(latitude * 100) / 100,
        longitude: Math.round(longitude * 100) / 100,
        sharedAt: Date.now()
      };
      reply({ ok: true, shared: true });
    });
    socket.on("find-partner", async raw => {
      if (!allowed("search", 5, 2)) return;
      try {
        socket.data.access = await accessInfo(socket.data.visitorId);
        if (!socket.connected) return;
        if (!hasAccess(socket)) {
          leave(socket);
          return socket.emit("access-required");
        }
        // Une demande répétée ne doit pas interrompre un salon déjà trouvé.
        if (socket.data.roomId || waiting.has(socket.id)) return;
        match(socket, raw);
      } catch { socket.emit("access-required"); }
    });
    socket.on("next-partner", roomId => {
      if (!roomId || roomId !== socket.data.roomId || !allowed("search", 5, 2)) return;
      const prefs = socket.data.prefs;
      leave(socket);
      match(socket, prefs);
    });
    socket.on("leave-chat", () => { leave(socket); socket.emit("chat-reset"); });
    socket.on("typing", active => {
      if (!socket.data.roomId || !hasAccess(socket)) return;
      socket.to(socket.data.roomId).emit("partner-typing", active === true);
    });
    socket.on("voice-recording", active => {
  if (!socket.data.roomId || !hasAccess(socket)) return;

  socket.to(socket.data.roomId).emit(
    "partner-recording",
    active === true
  );
});

socket.on("send-voice", (voice, acknowledge) => {
  const reply = ok => { if (typeof acknowledge === "function") acknowledge({ ok }); };
  if (!socket.data.roomId || !hasAccess(socket)) return reply(false);
  if (!voice || voice.roomId !== socket.data.roomId || !Buffer.isBuffer(voice.audio) || !voice.audio.length || voice.audio.length > 900000) return reply(false);
  if (typeof voice.mimeType !== "string" || voice.mimeType.length > 200 ||
      !/^audio\/(webm|mp4|ogg)(?:\s*;\s*[a-z0-9_-]+\s*=\s*(?:"[^"\r\n;]{1,80}"|[a-z0-9=., _+-]{1,80}))*$/i.test(voice.mimeType)) return reply(false);
  if (!allowed("voice", 3, .3)) return reply(false);

  const message = rememberMessage("voice", "Message vocal", voice.replyId);
  if (!message) return reply(false);

  io.to(socket.data.roomId).emit("new-voice", {
    ...message,
    audio: voice.audio,
    mimeType: voice.mimeType
  });
  reply(true);
});
    socket.on("send-message", (raw, acknowledge) => {
      if (!hasAccess(socket)) {
        if (typeof acknowledge === "function") acknowledge({ ok: false });
        leave(socket);
        return socket.emit("access-required");
      }
      const message = raw?.roomId === socket.data.roomId && typeof raw?.text === "string" ? raw.text.trim().slice(0, 500) : "";
      if (!socket.data.roomId || !message) {
        if (typeof acknowledge === "function") acknowledge({ ok: false });
        return;
      }
      if (!allowed("message", 8, 2)) {
        if (typeof acknowledge === "function") acknowledge({ ok: false });
        return;
      }
      const entry = rememberMessage("text", message, raw.replyId);
      if (!entry) {
        if (typeof acknowledge === "function") acknowledge({ ok: false });
        return;
      }
      io.to(socket.data.roomId).emit("new-message", entry);
      if (typeof acknowledge === "function") acknowledge({ ok: true, id: entry.id });
    });
    socket.on("report-partner", async raw => { try {
      const room = rooms.get(socket.data.roomId);
      const reason = typeof raw === "string" ? raw.trim().slice(0, 120) : "";
      if (!room || !reason) return;
      const otherId = room.users.find(id => id !== socket.id);
      const other = io.sockets.sockets.get(otherId);
      if (!other) return;
      await store.addReport(socket.data.visitorId, other.data.visitorId, reason);
      const blocked = await store.isBlocked(other.data.visitorId);
      leave(socket, !blocked);

if (blocked) {
  for (const participant of io.sockets.sockets.values()) {
    if (participant.data.visitorId !== other.data.visitorId) continue;

    participant.data.access = { blocked: true };
    leave(participant);
    participant.emit("access-required");
  }
}
      socket.emit("report-received");
      socket.emit("chat-reset");
    } catch { socket.emit("report-error"); } });
    socket.on("disconnect", () => { leave(socket); online(); });
  });
  const expiryTimer = setInterval(() => {
    for (const socket of io.sockets.sockets.values()) {
      if ((socket.data.roomId || waiting.has(socket.id)) && !hasAccess(socket)) {
        leave(socket);
        socket.emit("access-required");
      }
    }
  }, 60000);
  expiryTimer.unref();
  function close(callback) {
    closing = true;
    clearTimeout(onlineTimer);
    clearInterval(expiryTimer);
    limiter.close();
    io.close(() => { Promise.resolve(store.close()).then(() => { if (callback) callback(); }).catch(() => { if (callback) callback(); }); });
  }
  return { app, server, io, store, close };
}

if (require.main === module) {
  const config = readConfig();
  (async () => {
  const store = await require("./lib/open-store").openConfiguredStore(config);
  const instance = createCasServer(config, { store });
  instance.server.listen(config.port, () => {
    console.log("Cas.Sn est disponible sur http://localhost:" + config.port);
    console.log("Mode de paiement : " + config.mode);
  });
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => instance.close(() => process.exit(0)));
  }
  })().catch(error => { console.error("Démarrage Cas.Sn impossible :", error.code || "configuration de la base"); process.exitCode = 1; });
}

module.exports = { createCasServer };

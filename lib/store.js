const { DatabaseSync } = require("node:sqlite");
const { randomUUID, randomBytes } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { DURATION_MS } = require("./config");

function openStore(directory) {
  fs.mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(path.join(directory, "cas-sn.sqlite"));
  db.exec("PRAGMA journal_mode = WAL; " +
    "CREATE TABLE IF NOT EXISTS visitors (id TEXT PRIMARY KEY, recovery_code TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);" +
    "CREATE TABLE IF NOT EXISTS passes (visitor_id TEXT NOT NULL, mode TEXT NOT NULL, valid_until INTEGER NOT NULL, PRIMARY KEY(visitor_id, mode));" +
    "CREATE TABLE IF NOT EXISTS payments (token TEXT PRIMARY KEY, visitor_id TEXT NOT NULL, mode TEXT NOT NULL, provider TEXT NOT NULL, checkout_url TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL, activated_at INTEGER);" +
    "CREATE TABLE IF NOT EXISTS wave_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, visitor_id TEXT NOT NULL, reference TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL, reviewed_at INTEGER, UNIQUE(visitor_id, reference));" +
    "CREATE UNIQUE INDEX IF NOT EXISTS wave_approved_reference ON wave_requests(reference) WHERE status = 'approved';" +
    "CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY AUTOINCREMENT, reporter_id TEXT NOT NULL, reported_id TEXT NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL);" +
    "CREATE INDEX IF NOT EXISTS reports_target_reporter ON reports(reported_id, reporter_id);" +
    "CREATE TABLE IF NOT EXISTS admin_blocks (visitor_id TEXT PRIMARY KEY, reason TEXT NOT NULL, created_at INTEGER NOT NULL);");

  const getVisitor = id => db.prepare("SELECT * FROM visitors WHERE id = ?").get(id);
  function createVisitor() {
    const visitor = {
      id: randomUUID(),
      recovery_code: randomBytes(16).toString("hex").toUpperCase(),
      created_at: Date.now()
    };
    db.prepare("INSERT INTO visitors (id, recovery_code, created_at) VALUES (?, ?, ?)")
      .run(visitor.id, visitor.recovery_code, visitor.created_at);
    return visitor;
  }
  function getUntil(id, mode) {
    return db.prepare("SELECT valid_until FROM passes WHERE visitor_id = ? AND mode = ?")
      .get(id, mode)?.valid_until || 0;
  }
  function setUntil(id, mode, until) {
    db.prepare("INSERT INTO passes (visitor_id, mode, valid_until) VALUES (?, ?, ?) " +
      "ON CONFLICT(visitor_id, mode) DO UPDATE SET valid_until = excluded.valid_until")
      .run(id, mode, until);
  }
  function freePass(id) {
    const now = Date.now();
    if (getUntil(id, "free") <= now) setUntil(id, "free", now + DURATION_MS);
    return getUntil(id, "free");
  }
  function addPayment(payment) {
    db.prepare("INSERT INTO payments (token, visitor_id, mode, provider, checkout_url, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)")
      .run(payment.token, payment.visitorId, payment.mode, payment.provider, payment.url, Date.now());
  }
  function getPayment(token) {
    return db.prepare("SELECT * FROM payments WHERE token = ?").get(token);
  }
  function pendingPayments(id, mode) {
    return db.prepare("SELECT * FROM payments WHERE visitor_id = ? AND mode = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 5")
      .all(id, mode);
  }
  function setPaymentStatus(token, status) {
    db.prepare("UPDATE payments SET status = ? WHERE token = ? AND status = 'pending'").run(status, token);
  }
  function activatePayment(token) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const payment = getPayment(token);
      if (!payment || payment.status !== "pending") {
        db.exec("COMMIT");
        return false;
      }
      const now = Date.now();
      const until = Math.max(now, getUntil(payment.visitor_id, payment.mode)) + DURATION_MS;
      setUntil(payment.visitor_id, payment.mode, until);
      db.prepare("UPDATE payments SET status = 'completed', activated_at = ? WHERE token = ?").run(now, token);
      db.exec("COMMIT");
      return true;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  function latestWaveRequest(id) {
    return db.prepare("SELECT id, reference, status, created_at FROM wave_requests WHERE visitor_id = ? ORDER BY created_at DESC, id DESC LIMIT 1").get(id);
  }
  function addWaveRequest(id, reference) {
    const latest = latestWaveRequest(id);
    if (latest?.status === "pending") return latest;
    const used = db.prepare("SELECT id FROM wave_requests WHERE reference = ? AND status = 'approved'").get(reference);
    if (used) throw new Error("Cette référence a déjà été utilisée.");
    const previous = db.prepare("SELECT id, status FROM wave_requests WHERE visitor_id = ? AND reference = ?").get(id, reference);
    if (previous) {
      db.prepare("UPDATE wave_requests SET status = 'pending', created_at = ?, reviewed_at = NULL WHERE id = ?")
        .run(Date.now(), previous.id);
    } else {
      db.prepare("INSERT INTO wave_requests (visitor_id, reference, status, created_at) VALUES (?, ?, 'pending', ?)")
        .run(id, reference, Date.now());
    }
    return latestWaveRequest(id);
  }
  function reviewWaveRequest(id, approved) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const request = db.prepare("SELECT * FROM wave_requests WHERE id = ?").get(id);
      if (!request || request.status !== "pending") throw new Error("Demande introuvable ou déjà traitée.");
      if (approved) {
        const used = db.prepare("SELECT id FROM wave_requests WHERE reference = ? AND status = 'approved'").get(request.reference);
        if (used) throw new Error("Cette référence a déjà été approuvée.");
        const now = Date.now();
        setUntil(request.visitor_id, "wave-link", Math.max(now, getUntil(request.visitor_id, "wave-link")) + DURATION_MS);
      }
      db.prepare("UPDATE wave_requests SET status = ?, reviewed_at = ? WHERE id = ?")
        .run(approved ? "approved" : "rejected", Date.now(), id);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  function addReport(reporter, reported, reason) {
    if (reporter === reported) return false;
    const result = db.prepare("INSERT INTO reports (reporter_id, reported_id, reason, created_at) " +
      "SELECT ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM reports WHERE reporter_id = ? AND reported_id = ?)")
      .run(reporter, reported, reason, Date.now(), reporter, reported);
    return result.changes > 0;
  }
  return {
    getVisitor, createVisitor, getUntil, freePass, addPayment, getPayment,
    pendingPayments, setPaymentStatus, activatePayment, addReport,
    latestWaveRequest, addWaveRequest, reviewWaveRequest,
    listWaveRequests: () => db.prepare("SELECT id, reference, status, created_at FROM wave_requests WHERE status = 'pending' ORDER BY id").all(),
    findRecovery: code => db.prepare("SELECT * FROM visitors WHERE recovery_code = ?").get(code),
        isBlocked: id => {
      if (db.prepare("SELECT 1 FROM admin_blocks WHERE visitor_id = ?").get(id)) return true;
      const result = db.prepare(
        "SELECT COUNT(DISTINCT reporter_id) AS total FROM reports WHERE reported_id = ?"
      ).get(id);

      return result.total >= 11;
    },

    listReports: () => db.prepare("SELECT id, reason, created_at FROM reports ORDER BY id DESC").all(),
    listAdminReports: () => db.prepare(
      "SELECT r.reported_id AS visitor_id, COUNT(DISTINCT r.reporter_id) AS report_count, MAX(r.created_at) AS last_report_at, " +
      "(SELECT latest.reason FROM reports latest WHERE latest.reported_id = r.reported_id ORDER BY latest.created_at DESC, latest.id DESC LIMIT 1) AS latest_reason " +
      "FROM reports r GROUP BY r.reported_id ORDER BY report_count DESC, last_report_at DESC LIMIT 200"
    ).all(),
    listAdminBlocks: () => db.prepare("SELECT visitor_id, reason, created_at FROM admin_blocks ORDER BY created_at DESC LIMIT 200").all(),
    adminStats: () => {
      const visitors = db.prepare(
        "SELECT COUNT(*) AS known_visitors, COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS new_visitors_24h FROM visitors"
      ).get(Date.now() - 24 * 60 * 60 * 1000);
      const reports = db.prepare("SELECT COUNT(*) AS total FROM reports").get();
      const blocks = db.prepare("SELECT COUNT(*) AS total FROM admin_blocks").get();
      return {
        knownVisitors: Number(visitors.known_visitors),
        newVisitors24h: Number(visitors.new_visitors_24h),
        totalReports: Number(reports.total),
        manualBlocks: Number(blocks.total)
      };
    },
    blockVisitor: (id, reason) => {
      if (!getVisitor(id)) return false;
      db.prepare("INSERT INTO admin_blocks (visitor_id, reason, created_at) VALUES (?, ?, ?) " +
        "ON CONFLICT(visitor_id) DO UPDATE SET reason = excluded.reason, created_at = excluded.created_at")
        .run(id, reason, Date.now());
      return true;
    },
    unblockVisitor: id => db.prepare("DELETE FROM admin_blocks WHERE visitor_id = ?").run(id).changes > 0,
    close: () => db.close()
  };
}

module.exports = { openStore };

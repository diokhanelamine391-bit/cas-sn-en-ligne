const { Pool } = require("pg");
const { randomUUID, randomBytes } = require("node:crypto");
const { DURATION_MS } = require("./config");

async function openPostgresStore(connectionString) {
  const pool = new Pool({ connectionString, max: 5, connectionTimeoutMillis: 15000 });
  // PostgreSQL returns bigint as text. All stored times are millisecond timestamps.
  const normalize = row => {
    if (!row) return undefined;
    for (const key of ["created_at", "valid_until", "activated_at", "reviewed_at"]) {
      if (row[key] != null) row[key] = Number(row[key]);
    }
    return row;
  };
  const one = async (sql, args = [], db = pool) => normalize((await db.query(sql, args)).rows[0]);
  const all = async (sql, args = []) => (await pool.query(sql, args)).rows.map(normalize);
  const transaction = async fn => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  };
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS visitors (id TEXT PRIMARY KEY, recovery_code TEXT UNIQUE NOT NULL, created_at BIGINT NOT NULL);
      CREATE TABLE IF NOT EXISTS passes (visitor_id TEXT NOT NULL, mode TEXT NOT NULL, valid_until BIGINT NOT NULL, PRIMARY KEY(visitor_id, mode));
      CREATE TABLE IF NOT EXISTS payments (token TEXT PRIMARY KEY, visitor_id TEXT NOT NULL, mode TEXT NOT NULL, provider TEXT NOT NULL, checkout_url TEXT NOT NULL, status TEXT NOT NULL, created_at BIGINT NOT NULL, activated_at BIGINT);
      CREATE TABLE IF NOT EXISTS wave_requests (id BIGSERIAL PRIMARY KEY, visitor_id TEXT NOT NULL, reference TEXT NOT NULL, status TEXT NOT NULL, created_at BIGINT NOT NULL, reviewed_at BIGINT, UNIQUE(visitor_id, reference));
      CREATE TABLE IF NOT EXISTS reports (id BIGSERIAL PRIMARY KEY, reporter_id TEXT NOT NULL, reported_id TEXT NOT NULL, reason TEXT NOT NULL, created_at BIGINT NOT NULL, UNIQUE(reporter_id, reported_id));
      CREATE TABLE IF NOT EXISTS admin_blocks (visitor_id TEXT PRIMARY KEY, reason TEXT NOT NULL, created_at BIGINT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS approved_wave_reference ON wave_requests(reference) WHERE status = 'approved';
    `);
  } catch (error) { await pool.end(); throw error; }
  const getVisitor = id => one("SELECT * FROM visitors WHERE id = $1", [id]);
  const getUntil = async (id, mode, db = pool) => (await one("SELECT valid_until FROM passes WHERE visitor_id = $1 AND mode = $2", [id, mode], db))?.valid_until || 0;
  const extendPass = async (id, mode, db) => {
    const now = Date.now();
    return (await one(`INSERT INTO passes(visitor_id, mode, valid_until) VALUES($1,$2,$3)
      ON CONFLICT(visitor_id, mode) DO UPDATE SET valid_until = GREATEST(passes.valid_until, $4) + $5 RETURNING valid_until`,
      [id, mode, now + DURATION_MS, now, DURATION_MS], db)).valid_until;
  };
  const getPayment = token => one("SELECT * FROM payments WHERE token = $1", [token]);
  const latestWaveRequest = id => one("SELECT id, reference, status, created_at FROM wave_requests WHERE visitor_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1", [id]);
  return {
    getVisitor, getUntil, getPayment, latestWaveRequest,
    async createVisitor() {
      const v = { id: randomUUID(), recovery_code: randomBytes(16).toString("hex").toUpperCase(), created_at: Date.now() };
      await pool.query("INSERT INTO visitors(id,recovery_code,created_at) VALUES($1,$2,$3)", [v.id,v.recovery_code,v.created_at]);
      return v;
    },
    findRecovery: code => one("SELECT * FROM visitors WHERE recovery_code = $1", [code]),
    async freePass(id) {
      const now = Date.now();
      return (await one(`INSERT INTO passes(visitor_id,mode,valid_until) VALUES($1,'free',$2)
        ON CONFLICT(visitor_id,mode) DO UPDATE SET valid_until = CASE WHEN passes.valid_until <= $3 THEN EXCLUDED.valid_until ELSE passes.valid_until END RETURNING valid_until`, [id, now + DURATION_MS, now])).valid_until;
    },
    addPayment: p => pool.query("INSERT INTO payments(token,visitor_id,mode,provider,checkout_url,status,created_at) VALUES($1,$2,$3,$4,$5,'pending',$6)", [p.token,p.visitorId,p.mode,p.provider,p.url,Date.now()]),
    pendingPayments: (id,mode) => all("SELECT * FROM payments WHERE visitor_id=$1 AND mode=$2 AND status='pending' ORDER BY created_at DESC LIMIT 5", [id,mode]),
    setPaymentStatus: (token,status) => pool.query("UPDATE payments SET status=$1 WHERE token=$2 AND status='pending'", [status,token]),
    activatePayment: token => transaction(async db => {
      const p = await one("SELECT * FROM payments WHERE token=$1 FOR UPDATE", [token], db);
      if (!p || p.status !== "pending") return false;
      await extendPass(p.visitor_id,p.mode,db);
      await db.query("UPDATE payments SET status='completed', activated_at=$1 WHERE token=$2", [Date.now(),token]);
      return true;
    }),
    async addWaveRequest(id,reference) {
      const latest = await latestWaveRequest(id);
      if (latest?.status === "pending") return latest;
      if (await one("SELECT id FROM wave_requests WHERE reference=$1 AND status='approved'", [reference])) throw new Error("Cette référence a déjà été utilisée.");
      await pool.query(`INSERT INTO wave_requests(visitor_id,reference,status,created_at) VALUES($1,$2,'pending',$3)
        ON CONFLICT(visitor_id,reference) DO UPDATE SET status='pending',created_at=EXCLUDED.created_at,reviewed_at=NULL WHERE wave_requests.status <> 'approved'`, [id,reference,Date.now()]);
      return latestWaveRequest(id);
    },
    reviewWaveRequest: (id,approved) => transaction(async db => {
      const r = await one("SELECT * FROM wave_requests WHERE id=$1 FOR UPDATE", [id], db);
      if (!r || r.status !== "pending") throw new Error("Demande introuvable ou déjà traitée.");
      if (approved) await extendPass(r.visitor_id,"wave-link",db);
      await db.query("UPDATE wave_requests SET status=$1, reviewed_at=$2 WHERE id=$3", [approved ? "approved" : "rejected",Date.now(),id]);
    }),
    async addReport(reporter,reported,reason) {
      if (reporter === reported) return false;
      return (await pool.query("INSERT INTO reports(reporter_id,reported_id,reason,created_at) VALUES($1,$2,$3,$4) ON CONFLICT(reporter_id,reported_id) DO NOTHING", [reporter,reported,reason,Date.now()])).rowCount > 0;
    },
    async isBlocked(id) {
      if (await one("SELECT 1 FROM admin_blocks WHERE visitor_id=$1", [id])) return true;
      return Number((await one("SELECT COUNT(DISTINCT reporter_id) AS total FROM reports WHERE reported_id=$1", [id])).total) >= 11;
    },
    listWaveRequests: () => all("SELECT id, reference, status, created_at FROM wave_requests WHERE status='pending' ORDER BY id"),
    listReports: () => all("SELECT id, reason, created_at FROM reports ORDER BY id DESC"),
    listAdminReports: () => all("SELECT r.reported_id AS visitor_id, COUNT(DISTINCT r.reporter_id)::int AS report_count, MAX(r.created_at) AS last_report_at, (ARRAY_AGG(r.reason ORDER BY r.created_at DESC, r.id DESC))[1] AS latest_reason FROM reports r GROUP BY r.reported_id ORDER BY report_count DESC, last_report_at DESC LIMIT 200"),
    listAdminBlocks: () => all("SELECT visitor_id, reason, created_at FROM admin_blocks ORDER BY created_at DESC LIMIT 200"),
    async adminStats() {
      const [visitors, reports, blocks] = await Promise.all([
        pool.query("SELECT COUNT(*)::int AS known_visitors, COUNT(*) FILTER (WHERE created_at >= $1)::int AS new_visitors_24h FROM visitors", [Date.now() - 24 * 60 * 60 * 1000]),
        pool.query("SELECT COUNT(*)::int AS total FROM reports"),
        pool.query("SELECT COUNT(*)::int AS total FROM admin_blocks")
      ]);
      return {
        knownVisitors: visitors.rows[0].known_visitors,
        newVisitors24h: visitors.rows[0].new_visitors_24h,
        totalReports: reports.rows[0].total,
        manualBlocks: blocks.rows[0].total
      };
    },
    async blockVisitor(id, reason) {
      const result = await pool.query("INSERT INTO admin_blocks(visitor_id,reason,created_at) SELECT id,$2,$3 FROM visitors WHERE id=$1 ON CONFLICT(visitor_id) DO UPDATE SET reason=EXCLUDED.reason, created_at=EXCLUDED.created_at RETURNING visitor_id", [id, reason, Date.now()]);
      return result.rowCount > 0;
    },
    async unblockVisitor(id) { return (await pool.query("DELETE FROM admin_blocks WHERE visitor_id=$1", [id])).rowCount > 0; },
    close: () => pool.end()
  };
}

module.exports = { openPostgresStore };

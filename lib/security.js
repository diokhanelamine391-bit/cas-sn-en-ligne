// Compteurs en mémoire, avec expiration et taille bornée.
function createLimiter() {
  const buckets = new Map();
  function take(key, capacity, windowMs) {
    const now = Date.now();
    let bucket = buckets.get(key);
    if (!bucket || now >= bucket.reset) {
      if (!bucket && buckets.size >= 20000) return false;
      bucket = { count: 0, reset: now + windowMs };
      buckets.set(key, bucket);
    }
    if (bucket.count >= capacity) return false;
    bucket.count++;
    return true;
  }
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) if (now >= bucket.reset) buckets.delete(key);
  }, 60000);
  cleanup.unref();
  return { take, close: () => clearInterval(cleanup) };
}

function allowedOrigin(origin, publicUrl) {
  if (!origin) return true; // Les clients non navigateurs peuvent omettre Origin.
  try {
    const url = new URL(origin);
    if (url.origin !== origin) return false;
    if (origin === new URL(publicUrl).origin) return true;
    // Les tests et le développement peuvent utiliser un port local différent.
    const configured = new URL(publicUrl);
    return configured.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(configured.hostname) &&
      url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch { return false; }
}

function securityHeaders(publicUrl) {
  const url = new URL(publicUrl);
  const socketOrigin = (url.protocol === "https:" ? "wss://" : "ws://") + url.host;
  return (req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "microphone=(self), camera=(), geolocation=(self), payment=()");
  res.setHeader("Content-Security-Policy", [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:", "media-src 'self' blob:", "connect-src 'self' " + socketOrigin,
    "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'", "form-action 'self'"
  ].join("; "));
  if (url.protocol === "https:") res.setHeader("Strict-Transport-Security", "max-age=31536000");
  next();
  };
}

module.exports = { createLimiter, allowedOrigin, securityHeaders };

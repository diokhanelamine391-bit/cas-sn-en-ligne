const test = require("node:test");
const assert = require("node:assert/strict");
const { createLimiter, allowedOrigin, securityHeaders } = require("../lib/security");

test("origines externes et origines invalides refusées", () => {
  assert.equal(allowedOrigin("https://cassnconnect.com", "https://cassnconnect.com"), true);
  assert.equal(allowedOrigin("https://evil.example", "https://cassnconnect.com"), false);
  assert.equal(allowedOrigin("null", "https://cassnconnect.com"), false);
  assert.equal(allowedOrigin("http://127.0.0.1:1234", "http://localhost:3000"), true);
});

test("limites indépendantes et bornées", () => {
  const limiter = createLimiter();
  try {
    assert.equal(limiter.take("a", 2, 60000), true);
    assert.equal(limiter.take("a", 2, 60000), true);
    assert.equal(limiter.take("a", 2, 60000), false);
    assert.equal(limiter.take("b", 2, 60000), true);
  } finally { limiter.close(); }
});

test("en-têtes de sécurité HTTPS", () => {
  const headers = {};
  let next = false;
  securityHeaders("https://cassnconnect.com")({}, { setHeader: (k, v) => { headers[k] = v; } }, () => { next = true; });
  assert.equal(next, true);
  assert.equal(headers["X-Content-Type-Options"], "nosniff");
  assert.match(headers["Content-Security-Policy"], /frame-ancestors 'none'/);
  assert.ok(headers["Content-Security-Policy"].includes("wss://cassnconnect.com"));
  assert.match(headers["Permissions-Policy"], /geolocation=\(self\)/);
  assert.ok(headers["Strict-Transport-Security"]);
});

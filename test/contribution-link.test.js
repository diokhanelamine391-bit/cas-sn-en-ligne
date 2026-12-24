const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("la contribution Wave volontaire est accessible depuis l’accueil", () => {
  const html = fs.readFileSync(path.join(__dirname, "../public/index.html"), "utf8");
  assert.match(html, /Tu aimes ce concept\s*\?/);
  assert.match(html, /contribution volontaire sur Wave/);
  assert.match(html, /href="https:\/\/pay\.wave\.com\/m\/M_sn_ubRgOiOOI7bV\/c\/sn\/" target="_blank" rel="noopener noreferrer"/);
});

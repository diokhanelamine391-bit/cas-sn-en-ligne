const test = require("node:test");
const assert = require("node:assert/strict");
const { preferences, compatible, sharedTopic } = require("../lib/matching");

test("les préférences sont réciproques et les thèmes correspondent", () => {
  const a = { gender: "homme", target: "femme", topics: ["business"] };
  const b = { gender: "femme", target: "homme", topics: ["tout"] };
  assert.deepEqual(preferences(a), a);
  assert.deepEqual(preferences({ ...a, topics: ["business", "tout"] }).topics, ["tout"]);
  assert.equal(compatible(a, b), true);
  assert.equal(sharedTopic(a, b), "business");
  assert.equal(compatible(a, { ...b, target: "femme" }), false);
  assert.equal(compatible(a, { ...b, topics: ["religion"] }), false);
  assert.equal(preferences({ gender: "homme" }), null);
});

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

test("la scène 3D se construit et son animation reste disponible", async () => {
  const three = await import("three");
  const source = fs.readFileSync(path.join(__dirname, "../public/scene.js"), "utf8")
    .replace('import * as THREE from "/vendor/three/three.module.js";', "");
  const gradient = { addColorStop() {} };
  const paint = new Proxy({}, {
    get: (_, key) => key.startsWith("create") ? () => gradient : () => {},
    set: () => true
  });
  const nodes = Object.fromEntries([
    "sceneStage", "sceneCanvas", "scenePoster", "sceneControls", "sceneTag", "scenePause", "scenePhoto"
  ].map(id => [id, {
    hidden: true, clientWidth: 800, clientHeight: 400,
    append() {}, addEventListener() {}, setAttribute() {}
  }]));
  let renderCount = 0;
  let animation;
  class Renderer {
    constructor() { this.domElement = { addEventListener() {} }; }
    setPixelRatio() {}
    setSize() {}
    render(scene, camera) {
      assert.ok(scene.children.length > 0);
      assert.ok(camera.isPerspectiveCamera);
      renderCount++;
    }
    setAnimationLoop(callback) { animation = callback; }
  }
  const document = {
    getElementById: id => nodes[id],
    createElement: () => ({ getContext: () => paint }),
    documentElement: { classList: { contains: () => false } },
    addEventListener() {}, hidden: false
  };
  vm.runInNewContext(source, {
    THREE: { ...three, WebGLRenderer: Renderer }, document,
    window: { devicePixelRatio: 1, addEventListener() {} },
    ResizeObserver: class { observe() {} }
  });
  assert.equal(nodes.sceneControls.hidden, false, "la scène ne doit pas utiliser la photo de secours");
  assert.equal(typeof animation, "function");
  animation(100);
  animation(150);
  assert.ok(renderCount >= 3);
});

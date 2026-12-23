import * as THREE from "/vendor/three/three.module.js";

const stage = document.getElementById("sceneStage");
const host = document.getElementById("sceneCanvas");
const poster = document.getElementById("scenePoster");
const controls = document.getElementById("sceneControls");
const tag = document.getElementById("sceneTag");
const pauseButton = document.getElementById("scenePause");
const photoButton = document.getElementById("scenePhoto");

function canvasTexture(width, height, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d"), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function paintTexture() {
  return canvasTexture(1024, 220, (ctx, w, h) => {
    ctx.fillStyle = "#125c9a"; ctx.fillRect(0, 0, w, h);
    const bands = [[0, 9, "#e9e5ce"], [9, 6, "#d52d39"], [15, 9, "#f3c74b"],
      [193, 8, "#f3c74b"], [201, 7, "#e64340"], [208, 12, "#e9e5ce"]];
    for (const [y, height, color] of bands) { ctx.fillStyle = color; ctx.fillRect(0, y, w, height); }
    function polygon(points, color) {
      ctx.fillStyle = color; ctx.beginPath();
      points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
      ctx.closePath(); ctx.fill();
    }
    for (let x = 0; x < w; x += 32) {
      polygon([[x, 25], [x + 16, 42], [x + 32, 25]], x % 64 ? "#f5e3b2" : "#e7433c");
      polygon([[x, 191], [x + 16, 177], [x + 32, 191]], x % 64 ? "#f2c54c" : "#e7433c");
    }
    ctx.fillStyle = "#e7e5cf"; ctx.fillRect(0, 46, w, 32);
    ctx.fillStyle = "#122d43"; ctx.font = "bold 23px sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("CAR RAPIDE   ·   SÉNÉGAL", w / 2, 62);
    for (const x of [112, 350, 674, 912]) {
      const y = 126;
      for (const [r, color] of [[42, "#f4e5b9"], [36, "#dc4238"], [27, "#f5c64a"], [18, "#13875f"], [8, "#f4e5b9"]]) {
        polygon([[x, y - r], [x + r * 1.45, y], [x, y + r], [x - r * 1.45, y]], color);
      }
    }
    ctx.fillStyle = "#dfdcbf";
    for (let x = 10; x < w; x += 25) { ctx.beginPath(); ctx.arc(x, 82, 2, 0, Math.PI * 2); ctx.fill(); }
  });
}

function windowTexture() {
  return canvasTexture(128, 128, (ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, w, h);
    sky.addColorStop(0, "#406d83"); sky.addColorStop(.5, "#19384c"); sky.addColorStop(1, "#112838");
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#c8efff22"; ctx.beginPath();
    ctx.moveTo(9, 0); ctx.lineTo(25, 0); ctx.lineTo(92, 128); ctx.lineTo(74, 128); ctx.fill();
    ctx.fillStyle = "#9bd8ed18"; ctx.fillRect(0, 90, w, 5);
  });
}

function skyTexture() {
  return canvasTexture(1024, 512, (ctx, w, h) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, "#0b1627"); gradient.addColorStop(.58, "#264964");
    gradient.addColorStop(1, "#7896a3");
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, w, h);
    const glow = ctx.createRadialGradient(720, 220, 0, 720, 220, 230);
    glow.addColorStop(0, "#9adfff55"); glow.addColorStop(1, "#9adfff00");
    ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#b3e4f3"; ctx.beginPath(); ctx.arc(720, 190, 29, 0, Math.PI * 2); ctx.fill();
  });
}

function buildingTexture(seed) {
  return canvasTexture(128, 256, (ctx, w, h) => {
    const colors = ["#243a50", "#2e485d", "#354a5d", "#273c51"];
    ctx.fillStyle = colors[seed % colors.length]; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#182b3c"; ctx.fillRect(0, 0, 7, h); ctx.fillRect(w - 5, 0, 5, h);
    for (let y = 17; y < h - 14; y += 31) {
      for (let x = 16; x < w - 12; x += 28) {
        ctx.fillStyle = ((x * 7 + y * 3 + seed * 13) % 9 < 3) ? "#79aec0" : "#1a3043";
        ctx.fillRect(x, y, 15, 17);
        ctx.fillStyle = "#91b4c033"; ctx.fillRect(x, y + 8, 15, 2);
      }
      ctx.fillStyle = "#172c3d66"; ctx.fillRect(6, y + 23, w - 12, 3);
    }
  });
}

function createScene() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.65));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  host.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = skyTexture();
  scene.fog = new THREE.Fog(0x29475d, 20, 65);
  const camera = new THREE.PerspectiveCamera(32, 1.95, .1, 120);
  camera.position.set(-4.5, 3.15, 7.4);
  camera.lookAt(0, 1.35, 0);

  const materials = new Map();
  function mat(color, roughness = .75) {
    const key = color + ":" + roughness;
    if (!materials.has(key)) materials.set(key, new THREE.MeshStandardMaterial({ color, roughness }));
    return materials.get(key);
  }
  function mesh(parent, geometry, material, x, y, z) {
    const object = new THREE.Mesh(geometry, material);
    object.position.set(x, y, z);
    parent.add(object);
    return object;
  }
  function box(parent, x, y, z, w, h, d, material) {
    return mesh(parent, new THREE.BoxGeometry(w, h, d), material, x, y, z);
  }
  function rod(parent, from, to, radius, material) {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const direction = b.clone().sub(a);
    const object = mesh(parent, new THREE.CylinderGeometry(radius, radius, direction.length(), 8),
      material, ...a.clone().add(b).multiplyScalar(.5).toArray());
    object.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    return object;
  }
  function bodyShape() {
    const s = new THREE.Shape();
    s.moveTo(-2.58, .69); s.lineTo(2.53, .69); s.lineTo(2.59, 1.76);
    s.lineTo(-2.60, 1.76); s.lineTo(-2.63, 1.56); s.lineTo(-2.63, .87);
    s.quadraticCurveTo(-2.63, .69, -2.58, .69);
    const g = new THREE.ExtrudeGeometry(s, {
      depth: 1.92, bevelEnabled: true, bevelThickness: .025, bevelSize: .025, bevelSegments: 2, curveSegments: 8
    });
    g.translate(0, 0, -.96);
    return g;
  }

  const yellow = mat(0xf6b820), roof = mat(0xffc73c), blue = mat(0x155e9d);
  const cream = mat(0xeee1b7), red = mat(0xd63a39), dark = mat(0x192735);
  const rubber = mat(0x101a22), metal = mat(0xa6bec9, .4);
  const glass = new THREE.MeshStandardMaterial({ map: windowTexture(), color: 0x8bb6c4,
    roughness: .23, metalness: .08, transparent: true, opacity: .24,
    depthWrite: false, side: THREE.DoubleSide });
  const paint = new THREE.MeshStandardMaterial({ map: paintTexture(), roughness: .72, side: THREE.DoubleSide });
  const bus = new THREE.Group();
  scene.add(bus);
  mesh(bus, bodyShape(), yellow, 0, 0, 0);
  box(bus, 0, .65, 0, 4.9, .19, 1.75, dark);
  box(bus, -.01, 1.18, 0, 5.19, .94, 1.98, blue);
  box(bus, -.01, 1.67, 0, 5.20, .10, 1.99, cream);
  box(bus, -.01, 1.74, 0, 5.19, .045, 2.01, red);
  box(bus, .10, 2.86, 0, 4.65, .13, 1.99, roof);
  const windowXs = [-1.88, -.96, -.04, .88, 1.80];
  for (const side of [-1, 1]) {
    const panel = mesh(bus, new THREE.PlaneGeometry(5.13, .90), paint, -.01, 1.20, side * 1.005);
    if (side < 0) panel.rotation.y = Math.PI;
    for (const x of windowXs) {
      for (const edge of [-1, 1]) {
        box(bus, x + edge * .415, 2.24, side * .99, .065, .96, .07, yellow);
        box(bus, x, 2.24 + edge * .39, side * 1.005, .82, .055, .055, cream);
      }
      const pane = mesh(bus, new THREE.PlaneGeometry(.67, .64), glass, x, 2.24, side * 1.042);
      if (side < 0) pane.rotation.y = Math.PI;
      box(bus, x + .18, 2.23, side * 1.05, .022, .66, .022, metal);
    }
    box(bus, .08, 2.69, side * .99, 4.68, .045, .045, cream);
  }

  const frontGlass = box(bus, -2.52, 2.22, 0, .018, .82, 1.72, glass);
  frontGlass.rotation.z = -.22;
  const centerBar = box(bus, -2.60, 2.20, 0, .035, .73, .035, cream);
  centerBar.rotation.z = -.22;
  for (const side of [-1, 1]) {
    rod(bus, [-2.64, 1.76, side * .94], [-2.34, 2.84, side * .94], .045, yellow);
    rod(bus, [2.54, 1.76, side * .94], [2.40, 2.84, side * .94], .055, yellow);
  }
  box(bus, -2.36, 2.77, 0, .12, .14, 1.94, yellow);
  box(bus, 2.48, 2.25, 0, .10, .95, 1.88, yellow);
  box(bus, -2.66, 1.28, 0, .10, .45, 1.89, blue);
  box(bus, -2.72, 1.25, 0, .06, .32, .93, dark);
  for (let z = -.40; z <= .41; z += .115) box(bus, -2.76, 1.25, z, .035, .27, .025, metal);
  box(bus, -2.75, .78, 0, .16, .15, 2.04, metal);
  for (const side of [-1, 1]) {
    const lamp = mesh(bus, new THREE.CylinderGeometry(.14, .14, .075, 20), mat(0xffe8ad), -2.74, 1.27, side * .73);
    lamp.rotation.z = Math.PI / 2;
    rod(bus, [-2.28, 2.50, side * .92], [-2.43, 2.43, side * 1.23], .025, metal);
    box(bus, -2.44, 2.37, side * 1.25, .11, .25, .12, dark);
    rod(bus, [-2.68, 1.91, side * .35], [-2.59, 2.20, side * .63], .014, rubber);
  }
  box(bus, 2.65, .82, 0, .14, .14, 1.95, metal);

  // Les voyageurs sont construits dans leur propre repère, face à +Z.
  function oval(parent, x, y, z, sx, sy, sz, material) {
    const object = mesh(parent, new THREE.SphereGeometry(1, 14, 12), material, x, y, z);
    object.scale.set(sx, sy, sz);
    return object;
  }
  const skins = [mat(0x79452f), mat(0x9b6041), mat(0x643a29), mat(0xac714c)];
  const clothes = [mat(0x2b78a6), mat(0xe5a536), mat(0x26806c), mat(0xd45d47), mat(0xe4d6ae)];
  const hair = mat(0x211b19), seat = mat(0x704535);
  function traveler(x, z, angle, index, driver = false) {
    const person = new THREE.Group();
    person.position.set(x, 0, z);
    person.rotation.y = angle;
    bus.add(person);
    const skin = skins[index % skins.length];
    const fabric = clothes[index % clothes.length];
    box(person, 0, 1.80, -.15, .47, .45, .10, seat);
    box(person, 0, 1.69, .02, .47, .10, .43, seat);
    oval(person, 0, 1.99, 0, .21, .29, .15, fabric);
    oval(person, 0, 2.23, 0, .075, .105, .075, skin);
    oval(person, 0, 2.43, .01, .16, .205, .16, skin);
    oval(person, 0, 2.43, .164, .045, .05, .055, skin);
    oval(person, 0, 2.56, -.025, .165, .105, .16, hair);
    for (const side of [-1, 1]) {
      oval(person, side * .158, 2.42, .005, .036, .056, .035, skin);
      oval(person, side * .065, 2.46, .151, .023, .015, .014, hair);
      const shoulder = [side * .17, 2.12, 0];
      const elbow = [side * .22, 1.93, .17];
      const hand = [side * (driver ? .13 : .14), driver ? 2.01 : 1.83, driver ? .39 : .26];
      rod(person, shoulder, elbow, .069, fabric);
      rod(person, elbow, hand, .043, skin);
      oval(person, ...hand, .05, .06, .05, skin);
    }
    if (index % 3 === 1) {
      oval(person, 0, 2.60, -.015, .17, .07, .17, mat(0xe3a34b));
      oval(person, 0, 2.65, -.035, .10, .08, .10, mat(0xe3a34b));
    }
  }
  traveler(-2.08, .45, -Math.PI / 2, 0, true);
  traveler(-.95, .54, 0, 1);
  traveler(.05, .54, 0, 2);
  traveler(1.02, .54, 0, 3);
  traveler(1.86, -.51, Math.PI, 4);
  traveler(.12, -.51, Math.PI, 5);
  const steering = mesh(bus, new THREE.TorusGeometry(.19, .022, 8, 24), dark, -2.43, 2.02, .45);
  steering.rotation.y = Math.PI / 2;
  steering.rotation.z = .35;
  rod(bus, [-2.43, 2.02, .45], [-2.55, 1.78, .45], .026, metal);

  const wheels = [];
  for (const x of [-1.64, 1.64]) {
    for (const side of [-1, 1]) {
      const wheel = new THREE.Group();
      wheel.position.set(x, .47, side * 1.015);
      bus.add(wheel); wheels.push(wheel);
      const tire = mesh(wheel, new THREE.CylinderGeometry(.47, .47, .23, 28), rubber, 0, 0, 0);
      tire.rotation.x = Math.PI / 2;
      const hub = mesh(wheel, new THREE.CylinderGeometry(.25, .25, .245, 24), metal, 0, 0, 0);
      hub.rotation.x = Math.PI / 2;
      const cap = mesh(wheel, new THREE.CylinderGeometry(.115, .115, .26, 18), red, 0, 0, 0);
      cap.rotation.x = Math.PI / 2;
      for (let i = 0; i < 6; i++) {
        const angle = i * Math.PI / 3;
        const bolt = mesh(wheel, new THREE.SphereGeometry(.026, 6, 5), dark,
          Math.cos(angle) * .18, Math.sin(angle) * .18, side * .129);
        bolt.scale.z = .5;
      }
      mesh(bus, new THREE.TorusGeometry(.515, .045, 8, 24, Math.PI), dark, x, .47, side * 1.085);
    }
  }
  for (const side of [-1, 1]) {
    const z = side * .79;
    for (const x of [-1.85, 0, 1.85]) rod(bus, [x, 2.92, z], [x, 3.19, z], .027, dark);
    rod(bus, [-2.03, 3.19, z], [2.06, 3.19, z], .037, blue);
    rod(bus, [-2.03, 3.33, z], [2.06, 3.33, z], .025, red);
  }
  for (let x = -2; x <= 2.01; x += .5) rod(bus, [x, 3.18, -.79], [x, 3.18, .79], .025, metal);
  box(bus, .68, 3.32, 0, 1.15, .25, 1.14, mat(0x9b6141));
  box(bus, .68, 3.46, 0, 1.13, .045, .11, cream);

  // Regroupe les pièces immobiles par matériau pour alléger le rendu.
  // Les vitres transparentes et les roues restent indépendantes.
  function batchStatic(root) {
    root.updateMatrixWorld(true);
    const inverse = root.matrixWorld.clone().invert();
    const groups = new Map();
    root.traverse(object => {
      if (!object.isMesh || object.material.transparent) return;
      for (let parent = object.parent; parent && parent !== root; parent = parent.parent) {
        if (wheels.includes(parent)) return;
      }
      const key = object.material;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(object);
    });
    for (const [material, objects] of groups) {
      if (objects.length < 2) continue;
      const positions = [], normals = [], uvs = [];
      for (const object of objects) {
        const geometry = object.geometry.index ? object.geometry.toNonIndexed() : object.geometry.clone();
        geometry.applyMatrix4(inverse.clone().multiply(object.matrixWorld));
        positions.push(...geometry.attributes.position.array);
        normals.push(...geometry.attributes.normal.array);
        uvs.push(...geometry.attributes.uv.array);
        geometry.dispose();
        object.removeFromParent();
        object.geometry.dispose();
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
      geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
      mesh(root, geometry, material, 0, 0, 0);
    }
  }
  batchStatic(bus);

  const shadow = mesh(scene, new THREE.CircleGeometry(1, 40),
    new THREE.MeshBasicMaterial({ color: 0x07101a, transparent: true, opacity: .48, depthWrite: false }), 0, .015, 0);
  shadow.rotation.x = -Math.PI / 2; shadow.scale.set(3.05, 1.35, 1);
  box(scene, 0, -.20, 0, 150, .24, 80, mat(0x263d48));
  box(scene, 0, -.065, 0, 150, .10, 7.8, mat(0x253443));
  box(scene, 0, -.005, -4.25, 150, .16, .62, mat(0x647684));
  box(scene, 0, -.005, 4.25, 150, .16, .62, mat(0x647684));
  box(scene, 0, .002, -3.45, 150, .018, .065, cream);
  box(scene, 0, .002, 3.45, 150, .018, .065, cream);
  const moving = [];
  for (let i = 0; i < 34; i++) {
    const mark = box(scene, -50 + i * 3, .005, 0, 1.30, .018, .075, cream);
    moving.push({ object: mark, start: mark.position.x, speed: 4.2, span: 102 });
  }
  const buildingMats = Array.from({ length: 4 }, (_, i) =>
    new THREE.MeshStandardMaterial({ map: buildingTexture(i), roughness: .9 }));
  for (let i = 0; i < 21; i++) {
    const x = -50 + i * 5;
    const h = 2.8 + ((i * 37) % 13) * .35;
    const building = box(scene, x, h / 2 - .1, -11 - (i % 3) * 1.4, 4.5, h, 3.2, buildingMats[i % 4]);
    moving.push({ object: building, start: x, speed: 4.2, span: 105 });
  }
  for (let i = 0; i < 15; i++) {
    const x = -49 + i * 7;
    const lamp = new THREE.Group();
    lamp.position.set(x, 0, -4.48);
    scene.add(lamp);
    rod(lamp, [0, 0, 0], [0, 3.8, 0], .045, dark);
    rod(lamp, [0, 3.8, 0], [0, 3.95, .45], .038, dark);
    box(lamp, 0, 3.93, .49, .18, .07, .32, mat(0xbce7ff));
    moving.push({ object: lamp, start: x, speed: 4.2, span: 105 });
  }
  scene.add(new THREE.HemisphereLight(0xd9efff, 0x26364d, 2.1));
  const key = new THREE.DirectionalLight(0xffe4bb, 2.7);
  key.position.set(-5, 9, 5); scene.add(key);
  const rim = new THREE.DirectionalLight(0x75cfff, 1.35);
  rim.position.set(3, 4, -5); scene.add(rim);
  return { renderer, scene, camera, bus, wheels, moving, shadow };
}

try {
  const { renderer, scene, camera, bus, wheels, moving, shadow } = createScene();
  let paused = document.documentElement.classList.contains("reduce-motion");
  let photo = false, visible = true, elapsed = 0, previous = null;
  function resize() {
    const width = Math.max(1, stage.clientWidth), height = Math.max(1, stage.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  }
  function frame(now) {
    if (previous !== null && now - previous < 32) return;
    if (previous !== null) elapsed += Math.min((now - previous) / 1000, .05);
    previous = now;
    bus.position.x = Math.sin(elapsed * .45) * .20;
    bus.position.y = .008 + Math.sin(elapsed * 10) * .007;
    bus.rotation.z = Math.sin(elapsed * 5) * .004;
    shadow.position.x = bus.position.x;
    wheels.forEach(wheel => { wheel.rotation.z = elapsed * 4.2 / .47; });
    moving.forEach(({ object, start, speed, span }) => {
      object.position.x = ((start + elapsed * speed + span / 2) % span + span) % span - span / 2;
    });
    renderer.render(scene, camera);
  }
  function sync() {
    previous = null;
    renderer.setAnimationLoop(!paused && !photo && visible && !document.hidden ? frame : null);
    pauseButton.textContent = paused ? "Relancer" : "Mettre en pause";
    pauseButton.disabled = photo;
    pauseButton.setAttribute("aria-pressed", String(paused));
    photoButton.textContent = photo ? "Voir la scène 3D" : "Voir la photo";
    photoButton.setAttribute("aria-pressed", String(photo));
    poster.hidden = !photo;
    host.hidden = photo;
    tag.hidden = photo;
    if (!photo) renderer.render(scene, camera);
  }
  resize();
  controls.hidden = false;
  sync();
  new ResizeObserver(resize).observe(stage);
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(entries => { visible = entries[0].isIntersecting; sync(); }).observe(stage);
  }
  pauseButton.addEventListener("click", () => { paused = !paused; sync(); });
  photoButton.addEventListener("click", () => { photo = !photo; sync(); });
  document.addEventListener("visibilitychange", sync);
  window.addEventListener("cas-motion-change", event => { paused = event.detail.reduced; sync(); });
  renderer.domElement.addEventListener("webglcontextlost", () => {
    renderer.setAnimationLoop(null);
    poster.hidden = false;
    host.hidden = true;
    tag.hidden = true;
    controls.hidden = true;
  });
} catch {
  poster.hidden = false;
  host.hidden = true;
  controls.hidden = true;
}

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const sceneElement = document.querySelector("#intersection-scene");
const messageElement = document.querySelector("#scene-loading");
const phaseNames = {
  north_south: "Xe Bắc ↔ Nam",
  east_west: "Xe Đông ↔ Tây",
};

try {
  startSimulator();
} catch (error) {
  if (messageElement) {
    messageElement.textContent = "Không tải được mô hình 3D. Hãy kiểm tra kết nối Internet rồi tải lại trang.";
  }
  const statusEl = document.querySelector("#sim-status");
  if (statusEl) statusEl.textContent = "Chưa tải được";
}

function startSimulator() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#e6effa");
  scene.fog = new THREE.Fog("#e6effa", 58, 125);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 160);
  camera.position.set(22, 24, 26);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  sceneElement.append(renderer.domElement);
  if (messageElement) messageElement.remove();

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 12;
  controls.maxDistance = 68;
  controls.maxPolarAngle = Math.PI / 2 - 0.06;
  controls.target.set(0, 0.5, 0);
  controls.update();

  // Camera presets
  const cameraPresets = {
    iso: { pos: [22, 24, 26], target: [0, 0.5, 0] },
    top: { pos: [0.01, 40, 0.01], target: [0, 0, 0] },
    street: { pos: [-13, 5.2, -16], target: [2, 1.2, 2] },
  };
  for (const [id, preset] of [
    ["#cam-iso", cameraPresets.iso],
    ["#cam-top", cameraPresets.top],
    ["#cam-street", cameraPresets.street],
  ]) {
    const btn = document.querySelector(id);
    if (btn) {
      btn.addEventListener("click", () => {
        camera.position.set(...preset.pos);
        controls.target.set(...preset.target);
        controls.update();
      });
    }
  }

  scene.add(new THREE.HemisphereLight("#ffffff", "#75816b", 2.0));
  const sunlight = new THREE.DirectionalLight("#fff6e3", 2.3);
  sunlight.position.set(-16, 32, 18);
  sunlight.castShadow = true;
  sunlight.shadow.mapSize.set(2048, 2048);
  sunlight.shadow.camera.left = -35;
  sunlight.shadow.camera.right = 35;
  sunlight.shadow.camera.top = 35;
  sunlight.shadow.camera.bottom = -35;
  scene.add(sunlight);

  const material = (color, roughness = 0.85, metalness = 0.05) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness });

  const grassMat = material("#93a884", 0.92);
  const asphaltMat = material("#3e4652", 0.88);
  const roadMarkMat = material("#f1f3ec", 0.6);
  const yellowLineMat = material("#eab308", 0.6);
  const curbMat = material("#c6c7be", 0.85);
  const sidewalkMat = material("#d6d5cc", 0.9);

  function box(width, height, depth, x, y, z, mat, parent = scene) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = height > 0.16;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  // Ground & Asphalt crossroad (width 10.8m for 3 incoming + 2-3 outgoing lanes)
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), grassMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.18;
  ground.receiveShadow = true;
  scene.add(ground);

  box(84, 0.16, 10.8, 0, -0.04, 0, asphaltMat);
  box(10.8, 0.16, 84, 0, -0.03, 0, asphaltMat);

  // Corner sidewalks
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    box(34, 0.18, 34, sx * 22.6, -0.02, sz * 22.6, sidewalkMat);
    box(34.2, 0.21, 0.35, sx * 22.6, -0.01, sz * 5.55, curbMat);
    box(0.35, 0.21, 34.2, sx * 5.55, -0.01, sz * 22.6, curbMat);
  }

  function addStrip(x, z, width, depth, mat = roadMarkMat, y = 0.06) {
    box(width, 0.025, depth, x, y, z, mat);
  }

  // Double yellow centerlines + dashed white lane dividers outside intersection box
  for (const offset of [-0.13, 0.13]) {
    addStrip(-24.5, offset, 32, 0.1, yellowLineMat);
    addStrip(24.5, offset, 32, 0.1, yellowLineMat);
    addStrip(offset, -24.5, 0.1, 32, yellowLineMat);
    addStrip(offset, 24.5, 0.1, 32, yellowLineMat);
  }

  for (let d = 9.2; d <= 38; d += 3.2) {
    for (const laneLine of [1.85, 3.35]) {
      addStrip(-d, laneLine, 1.5, 0.09);
      addStrip(-d, -laneLine, 1.5, 0.09);
      addStrip(d, laneLine, 1.5, 0.09);
      addStrip(d, -laneLine, 1.5, 0.09);
      addStrip(laneLine, -d, 0.09, 1.5);
      addStrip(-laneLine, -d, 0.09, 1.5);
      addStrip(laneLine, d, 0.09, 1.5);
      addStrip(-laneLine, d, 0.09, 1.5);
    }
  }

  // Zebra crosswalks at +/- 6.6m
  function crosswalk(axis, centerX, centerZ) {
    for (let i = -5; i <= 5; i += 1) {
      if (axis === "horizontal") addStrip(centerX + i * 0.86, centerZ, 0.42, 1.8, roadMarkMat, 0.07);
      else addStrip(centerX, centerZ + i * 0.86, 1.8, 0.42, roadMarkMat, 0.07);
    }
  }
  crosswalk("horizontal", 0, -6.6);
  crosswalk("horizontal", 0, 6.6);
  crosswalk("vertical", -6.6, 0);
  crosswalk("vertical", 6.6, 0);

  // Stop lines ONLY on incoming halves (+/- 8.2m)
  const stopBarHalf = 4.9;
  addStrip(-2.7, -8.2, stopBarHalf, 0.45, roadMarkMat, 0.07); // North incoming
  addStrip(2.7, 8.2, stopBarHalf, 0.45, roadMarkMat, 0.07);   // South incoming
  addStrip(8.2, -2.7, 0.45, stopBarHalf, roadMarkMat, 0.07);  // East incoming
  addStrip(-8.2, 2.7, 0.45, stopBarHalf, roadMarkMat, 0.07);  // West incoming

  // Lane directional arrows painted on road
  function addLaneArrow(symbol, x, z, rotationY) {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "rgba(241,243,236,0.9)";
    ctx.font = "900 92px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(symbol, 64, 64);
    const tex = new THREE.CanvasTexture(canvas);
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 1.15),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
    );
    plane.rotation.x = -Math.PI / 2;
    plane.rotation.z = rotationY;
    plane.position.set(x, 0.08, z);
    scene.add(plane);
  }
  // North incoming (facing +Z => rot Math.PI)
  addLaneArrow("↰", -1.1, -10.5, Math.PI);
  addLaneArrow("↑", -2.6, -10.5, Math.PI);
  addLaneArrow("↱", -4.1, -10.5, Math.PI);
  // South incoming (facing -Z => rot 0)
  addLaneArrow("↰", 1.1, 10.5, 0);
  addLaneArrow("↑", 2.6, 10.5, 0);
  addLaneArrow("↱", 4.1, 10.5, 0);
  // East incoming (facing -X => rot Math.PI/2)
  addLaneArrow("↰", 10.5, -1.1, Math.PI / 2);
  addLaneArrow("↑", 10.5, -2.6, Math.PI / 2);
  addLaneArrow("↱", 10.5, -4.1, Math.PI / 2);
  // West incoming (facing +X => rot -Math.PI/2)
  addLaneArrow("↰", -10.5, 1.1, -Math.PI / 2);
  addLaneArrow("↑", -10.5, 2.6, -Math.PI / 2);
  addLaneArrow("↱", -10.5, 4.1, -Math.PI / 2);

  // Compass markers
  function addCompass(text, x, z) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 96;
    const context = canvas.getContext("2d");
    context.fillStyle = "rgba(255,255,255,0.88)";
    context.beginPath();
    context.roundRect(4, 8, 248, 80, 18);
    context.fill();
    context.strokeStyle = "#cbd5e1";
    context.lineWidth = 4;
    context.stroke();
    context.fillStyle = "#1e293b";
    context.font = "800 42px Segoe UI, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(text, 128, 48);
    const texture = new THREE.CanvasTexture(canvas);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true }));
    sprite.position.set(x, 1.2, z);
    sprite.scale.set(4.5, 1.7, 1);
    scene.add(sprite);
  }
  addCompass("BẮC", 0, -25);
  addCompass("NAM", 0, 25);
  addCompass("TÂY", -25, 0);
  addCompass("ĐÔNG", 25, 0);

  // Corner urban environment (trees + stylized buildings)
  function addTree(x, z, scale = 1) {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14 * scale, 0.2 * scale, 1.4 * scale, 8), material("#6b4f3a"));
    trunk.position.y = 0.7 * scale;
    trunk.castShadow = true;
    g.add(trunk);
    const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(0.9 * scale, 1), material("#588157", 0.85));
    crown.position.y = 1.95 * scale;
    crown.castShadow = true;
    g.add(crown);
    g.position.set(x, 0.08, z);
    scene.add(g);
  }
  for (const [x, z] of [
    [-8.5, -13], [-8.5, -19], [8.5, -13], [8.5, -19],
    [-8.5, 13], [-8.5, 19], [8.5, 13], [8.5, 19],
    [-13, -8.5], [-19, -8.5], [-13, 8.5], [-19, 8.5],
    [13, -8.5], [19, -8.5], [13, 8.5], [19, 8.5],
  ]) {
    addTree(x, z, 0.95);
  }

  const buildingSpecs = [
    [-14.5, -14.5, 6.2, 6.2, 4.4, "#c4cdd4"],
    [14.5, -14.5, 6.0, 6.4, 5.8, "#d8d3c8"],
    [-14.5, 14.5, 6.4, 5.8, 5.1, "#b8c7c9"],
    [14.5, 14.5, 6.0, 6.0, 4.0, "#d7c9bc"],
    [-23, -15, 5.5, 5.5, 7.2, "#cbd5e1"],
    [23, 15, 5.5, 5.5, 6.6, "#cbd2d9"],
  ];
  for (const [x, z, w, d, h, col] of buildingSpecs) {
    box(w, h, d, x, h / 2, z, material(col, 0.82));
    box(w + 0.25, 0.25, d + 0.25, x, h + 0.05, z, material("#8a939e"));
    // Window accent strips
    for (let floor = 1.2; floor < h - 0.6; floor += 1.3) {
      box(w + 0.06, 0.36, d + 0.06, x, floor, z, material("#53687e", 0.35, 0.2));
    }
  }

  // Cantilever traffic signals with LED digital countdown display + pedestrian lights
  function makeSignal(rotation) {
    const root = new THREE.Group();
    const poleMat = material("#475569", 0.5, 0.35);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 4.4, 12), poleMat);
    pole.position.y = 2.2;
    pole.castShadow = true;
    root.add(pole);

    // Overhead arm extending toward incoming lane center
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 3.6, 10), poleMat);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(1.75, 4.25, 0);
    arm.castShadow = true;
    root.add(arm);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.72, 1.75, 0.5), material("#1e293b", 0.6));
    head.position.set(2.4, 4.25, 0);
    head.castShadow = true;
    root.add(head);

    const bulbs = {};
    const glowLights = {};
    for (const [index, color] of ["red", "yellow", "green"].entries()) {
      const tint = { red: "#ef4444", yellow: "#f59e0b", green: "#22c55e" }[color];
      const bulbMat = new THREE.MeshStandardMaterial({
        color: tint,
        emissive: tint,
        emissiveIntensity: 0.08,
        roughness: 0.25,
      });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), bulbMat);
      bulb.position.set(2.4, 4.8 - index * 0.54, 0.28);
      root.add(bulb);
      bulbs[color] = bulbMat;

      const glow = new THREE.PointLight(tint, 0, 3.2);
      glow.position.copy(bulb.position);
      root.add(glow);
      glowLights[color] = glow;
    }

    // LED Countdown panel next to signal head
    const timerCanvas = document.createElement("canvas");
    timerCanvas.width = 128;
    timerCanvas.height = 128;
    const timerCtx = timerCanvas.getContext("2d");
    const timerTex = new THREE.CanvasTexture(timerCanvas);
    const timerBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.92, 0.92, 0.28),
      material("#111827", 0.5),
    );
    timerBox.position.set(1.45, 4.25, 0);
    root.add(timerBox);
    const timerFace = new THREE.Mesh(
      new THREE.PlaneGeometry(0.82, 0.82),
      new THREE.MeshBasicMaterial({ map: timerTex }),
    );
    timerFace.position.set(1.45, 4.25, 0.16);
    root.add(timerFace);

    let lastTimerKey = "";
    function setCountdown(seconds, colorKey) {
      const displayNum = Math.max(0, Math.ceil(seconds));
      const key = `${displayNum}-${colorKey}`;
      if (key === lastTimerKey) return;
      lastTimerKey = key;
      timerCtx.fillStyle = "#090d16";
      timerCtx.fillRect(0, 0, 128, 128);
      timerCtx.strokeStyle = "#334155";
      timerCtx.lineWidth = 6;
      timerCtx.strokeRect(4, 4, 120, 120);
      timerCtx.fillStyle = colorKey === "green" ? "#4ade80" : colorKey === "yellow" ? "#fbbf24" : "#f87171";
      timerCtx.font = "900 68px Consolas, monospace";
      timerCtx.textAlign = "center";
      timerCtx.textBaseline = "middle";
      timerCtx.fillText(String(displayNum).padStart(2, "0"), 64, 68);
      timerTex.needsUpdate = true;
    }

    // Sidewalk pedestrian signal box facing crosswalk
    const pedBox = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.55, 0.25), material("#1e293b"));
    pedBox.position.set(0, 2.2, 0.12);
    root.add(pedBox);
    const pedBulbMat = new THREE.MeshStandardMaterial({
      color: "#ef4444",
      emissive: "#ef4444",
      emissiveIntensity: 0.9,
    });
    const pedBulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), pedBulbMat);
    pedBulb.position.set(0, 2.2, 0.26);
    root.add(pedBulb);

    root.rotation.y = rotation;
    scene.add(root);
    return { root, bulbs, glowLights, setCountdown, pedBulbMat };
  }

  const signalPositions = {
    north: { position: [-6.1, -8.5], rotation: Math.PI },
    south: { position: [6.1, 8.5], rotation: 0 },
    east: { position: [8.5, -6.1], rotation: Math.PI / 2 },
    west: { position: [-8.5, 6.1], rotation: -Math.PI / 2 },
  };
  const signals = Object.fromEntries(Object.entries(signalPositions).map(([direction, { position, rotation }]) => {
    const signal = makeSignal(rotation);
    const [x, z] = position;
    signal.root.position.set(x, 0.08, z);
    return [direction, signal];
  }));

  // Clean, right-hand traffic curves per (direction, routeName)
  const routeDefs = {
    north: {
      left: { pts: [[-1.1, -34], [-1.1, -8.2], [-1.1, -3.2], [0.5, -0.2], [3.8, 2.0], [8.2, 2.2], [34, 2.2]], stop: [-1.1, -8.2], entryDir: [0, 1] },
      through: { pts: [[-2.6, -34], [-2.6, -8.2], [-2.6, 8.2], [-2.6, 34]], stop: [-2.6, -8.2], entryDir: [0, 1] },
      right: { pts: [[-4.1, -34], [-4.1, -8.2], [-4.2, -5.8], [-5.8, -4.0], [-8.2, -3.4], [-34, -3.4]], stop: [-4.1, -8.2], entryDir: [0, 1] },
    },
    south: {
      left: { pts: [[1.1, 34], [1.1, 8.2], [1.1, 3.2], [-0.5, 0.2], [-3.8, -2.0], [-8.2, -2.2], [-34, -2.2]], stop: [1.1, 8.2], entryDir: [0, -1] },
      through: { pts: [[2.6, 34], [2.6, 8.2], [2.6, -8.2], [2.6, -34]], stop: [2.6, 8.2], entryDir: [0, -1] },
      right: { pts: [[4.1, 34], [4.1, 8.2], [4.2, 5.8], [5.8, 4.0], [8.2, 3.4], [34, 3.4]], stop: [4.1, 8.2], entryDir: [0, -1] },
    },
    east: {
      left: { pts: [[34, -1.1], [8.2, -1.1], [3.2, -1.1], [0.2, 0.5], [-2.0, 3.8], [-2.2, 8.2], [-2.2, 34]], stop: [8.2, -1.1], entryDir: [-1, 0] },
      through: { pts: [[34, -2.6], [8.2, -2.6], [-8.2, -2.6], [-34, -2.6]], stop: [8.2, -2.6], entryDir: [-1, 0] },
      right: { pts: [[34, -4.1], [8.2, -4.1], [5.8, -4.2], [4.0, -5.8], [3.4, -8.2], [3.4, -34]], stop: [8.2, -4.1], entryDir: [-1, 0] },
    },
    west: {
      left: { pts: [[-34, 1.1], [-8.2, 1.1], [-3.2, 1.1], [-0.2, -0.5], [2.0, -3.8], [2.2, -8.2], [2.2, -34]], stop: [-8.2, 1.1], entryDir: [1, 0] },
      through: { pts: [[-34, 2.6], [-8.2, 2.6], [8.2, 2.6], [34, 2.6]], stop: [-8.2, 2.6], entryDir: [1, 0] },
      right: { pts: [[-34, 4.1], [-8.2, 4.1], [-5.8, 4.2], [-4.0, 5.8], [-3.4, 8.2], [-3.4, 34]], stop: [-8.2, 4.1], entryDir: [1, 0] },
    },
  };

  // Precompute CatmullRom curves + exact arc-length stopDist for each (direction, routeName)
  const laneCurves = {};
  for (const [direction, routes] of Object.entries(routeDefs)) {
    laneCurves[direction] = {};
    for (const [routeName, def] of Object.entries(routes)) {
      const curve = new THREE.CatmullRomCurve3(def.pts.map(([x, z]) => new THREE.Vector3(x, 0.14, z)));
      const totalLen = curve.getLength();
      let bestU = 0;
      let bestDist = Infinity;
      for (let i = 0; i <= 400; i += 1) {
        const u = i / 400;
        const p = curve.getPointAt(u);
        const d2 = (p.x - def.stop[0]) ** 2 + (p.z - def.stop[1]) ** 2;
        if (d2 < bestDist) {
          bestDist = d2;
          bestU = u;
        }
      }
      laneCurves[direction][routeName] = {
        curve,
        totalLen,
        stopDist: bestU * totalLen,
        startPt: curve.getPointAt(0),
        entryDir: new THREE.Vector3(def.entryDir[0], 0, def.entryDir[1]),
      };
    }
  }

  const paintPalette = ["#3b82f6", "#ef4444", "#f59e0b", "#10b981", "#8b5cf6", "#ec4899", "#64748b", "#f8fafc"];

  function makeVehicleMesh(kind, routeName, idx) {
    const group = new THREE.Group();
    const paint = paintPalette[idx % paintPalette.length];

    let length = 1.85;
    let brakeMeshes = [];
    let blinkerMeshes = [];

    if (kind === "motorbike") {
      length = 1.05;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.92), material(paint, 0.45));
      frame.position.y = 0.28;
      frame.castShadow = true;
      group.add(frame);

      const rider = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.35, 4, 8), material("#334155"));
      rider.position.set(0, 0.66, -0.05);
      rider.castShadow = true;
      group.add(rider);

      const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), material("#f8fafc", 0.3));
      helmet.position.set(0, 1.02, 0.02);
      group.add(helmet);

      const tail = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.1, 0.06),
        new THREE.MeshStandardMaterial({ color: "#991b1b", emissive: "#ef4444", emissiveIntensity: 0.2 }),
      );
      tail.position.set(0, 0.38, -0.46);
      group.add(tail);
      brakeMeshes.push(tail.material);
    } else if (kind === "bus") {
      length = 3.0;
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.95, 2.85), material(idx % 2 === 0 ? "#0284c7" : "#16a34a", 0.45));
      body.position.y = 0.64;
      body.castShadow = true;
      group.add(body);

      const win = new THREE.Mesh(
        new THREE.BoxGeometry(1.08, 0.34, 2.4),
        material("#bae6fd", 0.2, 0.2),
      );
      win.position.set(0, 0.8, 0.12);
      group.add(win);

      for (const sx of [-0.36, 0.36]) {
        const tail = new THREE.Mesh(
          new THREE.BoxGeometry(0.2, 0.12, 0.05),
          new THREE.MeshStandardMaterial({ color: "#991b1b", emissive: "#ef4444", emissiveIntensity: 0.2 }),
        );
        tail.position.set(sx, 0.34, -1.44);
        group.add(tail);
        brakeMeshes.push(tail.material);
      }
      const wheelMat = material("#1e293b", 0.95);
      for (const sx of [-0.52, 0.52]) {
        for (const sz of [-0.9, 0.9]) {
          const w = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.14, 12), wheelMat);
          w.rotation.z = Math.PI / 2;
          w.position.set(sx, 0.2, sz);
          group.add(w);
        }
      }
    } else {
      length = 1.85;
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.42, 1.72), material(paint, 0.4));
      body.position.y = 0.33;
      body.castShadow = true;
      group.add(body);

      const cabin = new THREE.Mesh(
        new THREE.BoxGeometry(0.74, 0.32, 0.95),
        new THREE.MeshStandardMaterial({ color: "#cbd5e1", roughness: 0.2, metalness: 0.15 }),
      );
      cabin.position.set(0, 0.68, -0.05);
      cabin.castShadow = true;
      group.add(cabin);

      const wheelMat = material("#1e293b", 0.95);
      for (const sx of [-0.46, 0.46]) {
        for (const sz of [-0.52, 0.52]) {
          const w = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.12, 12), wheelMat);
          w.rotation.z = Math.PI / 2;
          w.position.set(sx, 0.18, sz);
          group.add(w);
        }
      }

      // Headlights (+Z front)
      for (const sx of [-0.3, 0.3]) {
        const head = new THREE.Mesh(
          new THREE.BoxGeometry(0.16, 0.1, 0.05),
          new THREE.MeshStandardMaterial({ color: "#fef9c3", emissive: "#fde047", emissiveIntensity: 0.5 }),
        );
        head.position.set(sx, 0.32, 0.87);
        group.add(head);
      }

      // Brake lights (-Z rear)
      for (const sx of [-0.3, 0.3]) {
        const tail = new THREE.Mesh(
          new THREE.BoxGeometry(0.18, 0.1, 0.05),
          new THREE.MeshStandardMaterial({ color: "#7f1d1d", emissive: "#ef4444", emissiveIntensity: 0.2 }),
        );
        tail.position.set(sx, 0.34, -0.87);
        group.add(tail);
        brakeMeshes.push(tail.material);
      }
    }

    // Turn signal blinkers if turning left or right
    if (routeName === "left" || routeName === "right") {
      // Local +Z is forward, so +X is car's left side, -X is car's right side
      const sideX = routeName === "left" ? (kind === "motorbike" ? 0.18 : 0.46) : (kind === "motorbike" ? -0.18 : -0.46);
      const zOff = length * 0.44;
      for (const sz of [-zOff, zOff]) {
        const blink = new THREE.Mesh(
          new THREE.SphereGeometry(0.08, 8, 8),
          new THREE.MeshStandardMaterial({ color: "#fbbf24", emissive: "#f59e0b", emissiveIntensity: 0.1 }),
        );
        blink.position.set(sideX, 0.36, sz);
        group.add(blink);
        blinkerMeshes.push(blink.material);
      }
    }

    scene.add(group);
    return { group, length, halfLen: length / 2, brakeMeshes, blinkerMeshes };
  }

  let carGroups = { north: [], south: [], east: [], west: [] };
  let stats = { passed: 0, totalWait: 0, vehiclesCounted: 0 };

  function setVehicleCounts(vehicles) {
    for (const direction of Object.keys(carGroups)) {
      for (const car of carGroups[direction]) scene.remove(car.object);
      carGroups[direction] = [];
      const counts = vehicles[direction];
      let globalIdx = 0;

      for (const [routeName, count] of [
        ["through", counts.straight],
        ["left", counts.left],
        ["right", counts.right],
      ]) {
        const laneInfo = laneCurves[direction][routeName];
        let cursorS = laneInfo.stopDist - 1.2;
        for (let i = 0; i < count; i += 1) {
          const kind = globalIdx % 7 === 4 ? "bus" : (globalIdx % 3 === 1 ? "motorbike" : "car");
          const built = makeVehicleMesh(kind, routeName, globalIdx);
          const s = cursorS - built.halfLen;
          cursorS = s - built.halfLen - 0.95;

          carGroups[direction].push({
            object: built.group,
            direction,
            routeName,
            laneInfo,
            s,
            initialS: s,
            speed: 0,
            maxSpeed: kind === "bus" ? 6.8 : (kind === "motorbike" ? 9.4 : 8.4),
            length: built.length,
            halfLen: built.halfLen,
            brakeMeshes: built.brakeMeshes,
            blinkerMeshes: built.blinkerMeshes,
            braking: true,
          });
          globalIdx += 1;
        }
      }
    }
    stats = { passed: 0, totalWait: 0, vehiclesCounted: 0 };
  }

  // Pedestrians with animated walking limbs
  const pedestrianGroups = { north: [], south: [], east: [], west: [] };
  function makePedestrian(color) {
    const group = new THREE.Group();
    const outfit = material(color, 0.7);
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.44, 4, 8), outfit);
    body.position.y = 0.62;
    body.castShadow = true;
    group.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), material("#e0b58d"));
    head.position.y = 1.04;
    group.add(head);

    const legMat = material("#334155");
    const legL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.34, 0.11), legMat);
    legL.position.set(-0.08, 0.22, 0);
    const legR = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.34, 0.11), legMat);
    legR.position.set(0.08, 0.22, 0);
    group.add(legL, legR);

    scene.add(group);
    return { group, legL, legR };
  }

  for (const group of Object.values(pedestrianGroups)) {
    for (const color of ["#3b82f6", "#10b981", "#f59e0b"]) {
      group.push(makePedestrian(color));
    }
  }

  let phases = [];
  let phaseIndex = 0;
  let phaseElapsed = 0;
  let playing = false;
  let simulationSpeed = 2;
  let lastFrame = 0;
  let blinkClock = 0;

  function phaseForNow() {
    return phases[phaseIndex] || null;
  }

  function updateSignals() {
    const phase = phaseForNow();
    const nextPhase = phases[(phaseIndex + 1) % Math.max(1, phases.length)] || null;
    for (const [direction, signal] of Object.entries(signals)) {
      const vehicleGreen = phase?.movement === "vehicles" && phase.active_approaches.includes(direction);
      const remaining = phase ? Math.max(0, phase.seconds - phaseElapsed) : 0;
      const inYellow = vehicleGreen && remaining <= 2.5;
      const lit = inYellow ? "yellow" : vehicleGreen ? "green" : "red";

      for (const [color, bulbMaterial] of Object.entries(signal.bulbs)) {
        const isLit = color === lit;
        bulbMaterial.emissiveIntensity = isLit ? 2.4 : 0.04;
        signal.glowLights[color].intensity = isLit ? 0.75 : 0;
      }

      if (phase) {
        const timerSec = vehicleGreen ? (inYellow ? remaining : Math.max(0, remaining - 2.5)) : remaining;
        signal.setCountdown(timerSec, lit);
      } else {
        signal.setCountdown(0, "red");
      }

      // Pedestrian signal on this road is green when cross traffic moves (meaning this road is red)
      const pedSafe = phase && !vehicleGreen && remaining > 2.5;
      signal.pedBulbMat.color.set(pedSafe ? "#22c55e" : "#ef4444");
      signal.pedBulbMat.emissive.set(pedSafe ? "#22c55e" : "#ef4444");
      signal.pedBulbMat.emissiveIntensity = pedSafe ? 1.5 : 0.7;
    }
  }

  function placeVehicleOnLane(car) {
    const { curve, totalLen, startPt, entryDir } = car.laneInfo;
    if (car.s < 0) {
      car.object.position.set(
        startPt.x + entryDir.x * car.s,
        0.14,
        startPt.z + entryDir.z * car.s,
      );
      car.object.rotation.y = Math.atan2(entryDir.x, entryDir.z);
      car.object.visible = car.s > -46;
    } else {
      const u = Math.min(1, car.s / totalLen);
      const pt = curve.getPointAt(u);
      const tan = curve.getTangentAt(u);
      car.object.position.copy(pt);
      car.object.rotation.y = Math.atan2(tan.x, tan.z);
      car.object.visible = true;
    }
  }

  function updateCars(delta) {
    const dt = delta * simulationSpeed;
    const phase = phaseForNow();
    const remaining = phase ? Math.max(0, phase.seconds - phaseElapsed) : 0;
    const inYellow = phase && remaining <= 2.5;
    const blinkOn = Math.sin(blinkClock * 9) > 0;

    let activeQueued = 0;

    for (const [direction, cars] of Object.entries(carGroups)) {
      const canEnter = playing && !inYellow
        && phase?.movement === "vehicles" && phase.active_approaches.includes(direction);

      // Group by lane (routeName) and process front-to-back to guarantee zero overlap
      const byRoute = { through: [], left: [], right: [] };
      for (const car of cars) byRoute[car.routeName].push(car);

      for (const laneCars of Object.values(byRoute)) {
        laneCars.sort((a, b) => b.s - a.s);

        for (let i = 0; i < laneCars.length; i += 1) {
          const car = laneCars[i];
          const { totalLen, stopDist } = car.laneInfo;
          const lead = i > 0 ? laneCars[i - 1] : null;

          if (playing) {
            let maxAllowedS = Infinity;
            if (lead && lead.s < totalLen - 1) {
              maxAllowedS = lead.s - (lead.halfLen + car.halfLen + 0.85);
            }
            const pastStopLine = car.s > stopDist + 0.15;
            if (!canEnter && !pastStopLine) {
              maxAllowedS = Math.min(maxAllowedS, stopDist - car.halfLen - 0.35);
            }

            const gap = maxAllowedS - car.s;
            if (gap <= 0.12) {
              car.speed = 0;
              car.braking = true;
            } else {
              const targetSpeed = gap < 3.5 ? Math.min(car.maxSpeed, gap * 2.4) : car.maxSpeed;
              car.speed += (targetSpeed - car.speed) * Math.min(1, dt * 4.5);
              const nextS = Math.min(maxAllowedS, car.s + car.speed * dt);
              car.braking = car.speed < 1.2 || gap < 1.6;
              car.s = nextS;
            }

            if (car.s <= stopDist && car.speed < 0.8) {
              activeQueued += 1;
              stats.totalWait += dt;
            }

            if (car.s >= totalLen) {
              stats.passed += 1;
              const minS = laneCars.reduce((mn, c) => (c === car ? mn : Math.min(mn, c.s - c.halfLen)), 0);
              car.s = Math.min(-car.halfLen - 1.5, minS - car.halfLen - 1.5);
              car.speed = 0;
            }
          } else {
            car.braking = !canEnter && car.s <= stopDist + 0.15;
            if (car.s <= stopDist) activeQueued += 1;
          }

          for (const bm of car.brakeMeshes) {
            bm.emissiveIntensity = car.braking ? 2.0 : 0.18;
          }
          for (const bl of car.blinkerMeshes) {
            bl.emissiveIntensity = blinkOn && car.s < stopDist + 11 ? 2.2 : 0.08;
          }

          placeVehicleOnLane(car);
        }
      }
    }

    const totalVehicles = Object.values(carGroups).reduce((acc, arr) => acc + arr.length, 0) || 1;
    const passedEl = document.querySelector("#sim-passed");
    const queuedEl = document.querySelector("#sim-queued");
    const waitEl = document.querySelector("#sim-avg-wait");
    if (passedEl) passedEl.textContent = `${stats.passed} lượt`;
    if (queuedEl) queuedEl.textContent = `${activeQueued} xe`;
    if (waitEl) waitEl.textContent = `${(stats.totalWait / Math.max(totalVehicles, stats.passed || totalVehicles)).toFixed(1)}s`;
  }

  function updatePedestrians() {
    const phase = phaseForNow();
    const remaining = phase ? Math.max(0, phase.seconds - phaseElapsed) : 0;
    const active = phase?.id === "north_south"
      ? ["east", "west"]
      : phase?.id === "east_west" ? ["north", "south"] : [];
    const safeToCross = playing && phase && remaining > 2.5;

    for (const [direction, people] of Object.entries(pedestrianGroups)) {
      const crossing = safeToCross && active.includes(direction);
      for (const [index, person] of people.entries()) {
        // Fixed speed bug: phaseElapsed already incorporates simulationSpeed!
        const progress = crossing ? Math.min(1, phaseElapsed / 4.8) : 0;
        const swing = crossing && progress < 1 ? Math.sin(phaseElapsed * 8 + index) * 0.45 : 0;
        person.legL.rotation.x = swing;
        person.legR.rotation.x = -swing;

        if (direction === "north" || direction === "south") {
          const z = direction === "north" ? -6.6 : 6.6;
          const startX = direction === "north" ? -6.2 : 6.2;
          const endX = -startX;
          person.group.position.set(startX + (endX - startX) * progress, 0.08, z + (index - 1) * 0.48);
          person.group.rotation.y = direction === "north" ? Math.PI / 2 : -Math.PI / 2;
        } else {
          const x = direction === "west" ? -6.6 : 6.6;
          const startZ = direction === "west" ? 6.2 : -6.2;
          const endZ = -startZ;
          person.group.position.set(x + (index - 1) * 0.48, 0.08, startZ + (endZ - startZ) * progress);
          person.group.rotation.y = direction === "west" ? Math.PI : 0;
        }
      }
    }
  }

  function updateTimeline() {
    const phase = phaseForNow();
    const label = document.querySelector("#phase-label");
    const clock = document.querySelector("#phase-clock");
    const bar = document.querySelector("#phase-progress-bar");
    label.textContent = phase ? `Pha ${phaseIndex + 1}/${phases.length}: ${phase.label}` : "Pha: —";
    clock.textContent = phase ? `${Math.max(0, phase.seconds - phaseElapsed).toFixed(1)} giây còn lại` : "—";
    bar.style.width = phase ? `${Math.min(100, phaseElapsed / phase.seconds * 100)}%` : "0";
    const timeline = document.querySelector("#phase-timeline");
    timeline.replaceChildren();
    phases.forEach((item, index) => {
      const entry = document.createElement("li");
      entry.textContent = `${index + 1}. ${phaseNames[item.id] || item.label} · ${item.seconds.toFixed(0)}s`;
      if (index === phaseIndex) entry.classList.add("active");
      timeline.append(entry);
    });
    document.querySelector("#sim-status").textContent = playing ? "Đang chạy" : "Đã tạm dừng";
    document.querySelector("#play-button").textContent = playing ? "Ⅱ Tạm dừng" : "▶ Phát";
  }

  function applyData(data) {
    phases = data.phases || [];
    phaseIndex = 0;
    phaseElapsed = 0;
    setVehicleCounts(data.inputs.vehicles);
    updateSignals();
    updateCars(0);
    updatePedestrians();
    updateTimeline();
    if (data.autoPlay) {
      playing = true;
      updateSignals();
      updateTimeline();
    }
  }

  document.querySelector("#play-button").addEventListener("click", () => {
    if (!phases.length) return;
    playing = !playing;
    updateSignals();
    updateTimeline();
  });

  document.querySelector("#reset-button").addEventListener("click", () => {
    playing = false;
    phaseIndex = 0;
    phaseElapsed = 0;
    stats = { passed: 0, totalWait: 0, vehiclesCounted: 0 };
    for (const cars of Object.values(carGroups)) {
      for (const car of cars) {
        car.s = car.initialS;
        car.speed = 0;
      }
    }
    updateSignals();
    updateCars(0);
    updatePedestrians();
    updateTimeline();
  });

  document.querySelector("#speed-control").addEventListener("change", (event) => {
    simulationSpeed = Number(event.target.value);
  });

  window.addEventListener("intersection:update", (event) => applyData(event.detail));

  function resize() {
    const width = sceneElement.clientWidth;
    const height = sceneElement.clientHeight;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  }
  new ResizeObserver(resize).observe(sceneElement);
  resize();

  let uiRefreshTimer = 0;
  function animate(timestamp) {
    requestAnimationFrame(animate);
    const delta = Math.min(0.06, lastFrame ? (timestamp - lastFrame) / 1000 : 0);
    lastFrame = timestamp;
    blinkClock += delta;

    if (playing && phases.length) {
      phaseElapsed += delta * simulationSpeed;
      uiRefreshTimer += delta;
      while (phaseElapsed >= phases[phaseIndex].seconds) {
        phaseElapsed -= phases[phaseIndex].seconds;
        phaseIndex = (phaseIndex + 1) % phases.length;
        uiRefreshTimer = 1;
      }
      if (uiRefreshTimer >= 0.15) {
        uiRefreshTimer = 0;
        updateTimeline();
      }
    }

    controls.update();
    updateSignals();
    updateCars(delta);
    updatePedestrians();
    renderer.render(scene, camera);
  }
  requestAnimationFrame(animate);
  if (window.currentIntersectionData) applyData(window.currentIntersectionData);
  else document.querySelector("#sim-status").textContent = "Nhập dữ liệu để bắt đầu";
}

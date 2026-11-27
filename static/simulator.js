import {signalColor, signalSecondsRemaining} from "./signal-status.js";

const sceneElement = document.querySelector("#intersection-scene");
const messageElement = document.querySelector("#scene-loading");
const phaseNames = {
  north_south: "Xe Bắc ↔ Nam",
  east_west: "Xe Đông ↔ Tây",
};

try {
  const THREE = await import("three");
  startSimulator(THREE);
} catch (error) {
  messageElement.textContent = "Không tải được thư viện 3D. Hãy kiểm tra kết nối Internet rồi tải lại trang.";
  document.querySelector("#sim-status").textContent = "Chưa tải được";
}

function startSimulator(THREE) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#e8f0fa");
  scene.fog = new THREE.Fog("#e8f0fa", 48, 100);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120);
  camera.position.set(19, 24, 24);
  camera.lookAt(0, 0, 0);

  const renderer = new THREE.WebGLRenderer({antialias: true, alpha: false});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  sceneElement.append(renderer.domElement);
  messageElement.remove();

  scene.add(new THREE.HemisphereLight("#ffffff", "#78836f", 2.1));
  const sunlight = new THREE.DirectionalLight("#fff5df", 2.4);
  sunlight.position.set(-12, 26, 13);
  sunlight.castShadow = true;
  sunlight.shadow.mapSize.set(1024, 1024);
  scene.add(sunlight);

  const material = (color, roughness = 0.86) =>
    new THREE.MeshStandardMaterial({color, roughness});
  const grass = material("#9eaf91");
  const asphalt = material("#444c58");
  const roadMark = material("#eef0e9", 0.65);
  const curb = material("#c8c8bd");
  const sidewalk = material("#d4d3c9");

  function box(width, height, depth, x, y, z, mat, parent = scene) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = height > 0.15;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(100, 100), grass);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.16;
  ground.receiveShadow = true;
  scene.add(ground);
  box(64, 0.16, 9, 0, -0.03, 0, asphalt);
  box(9, 0.16, 64, 0, -0.02, 0, asphalt);
  box(64, 0.22, 0.45, 0, -0.02, -4.75, curb);
  box(64, 0.22, 0.45, 0, -0.02, 4.75, curb);
  box(0.45, 0.22, 64, -4.75, -0.02, 0, curb);
  box(0.45, 0.22, 64, 4.75, -0.02, 0, curb);

  function addStrip(x, z, width, depth, color = roadMark, y = 0.065) {
    box(width, 0.025, depth, x, y, z, color);
  }

  for (let x = -30; x <= 30; x += 3) {
    if (Math.abs(x) > 5.5) {
      addStrip(x, 0, 1.4, 0.11);
    }
  }
  for (let z = -30; z <= 30; z += 3) {
    if (Math.abs(z) > 5.5) {
      addStrip(0, z, 0.11, 1.4);
    }
  }

  function crosswalk(axis, centerX, centerZ) {
    for (let i = -3; i <= 3; i += 1) {
      if (axis === "horizontal") addStrip(centerX + i * 0.58, centerZ, 0.28, 1.5, roadMark, 0.075);
      else addStrip(centerX, centerZ + i * 0.58, 1.5, 0.28, roadMark, 0.075);
    }
  }
  crosswalk("horizontal", 0, -5.7);
  crosswalk("horizontal", 0, 5.7);
  crosswalk("vertical", -5.7, 0);
  crosswalk("vertical", 5.7, 0);

  for (const [x, z, width, depth] of [
    [-7.2, 0, 4.4, 0.7], [7.2, 0, 4.4, 0.7],
    [0, -7.2, 0.7, 4.4], [0, 7.2, 0.7, 4.4],
  ]) {
    box(width, 0.035, depth, x, 0.07, z, roadMark);
  }

  function addCompass(text, x, z) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 96;
    const context = canvas.getContext("2d");
    context.fillStyle = "rgba(255,255,255,0.82)";
    context.beginPath();
    context.roundRect(4, 8, 248, 80, 18);
    context.fill();
    context.fillStyle = "#344256";
    context.font = "700 42px Segoe UI, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(text, 128, 48);
    const texture = new THREE.CanvasTexture(canvas);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({map: texture, transparent: true}));
    sprite.position.set(x, 0.15, z);
    sprite.scale.set(4.3, 1.6, 1);
    scene.add(sprite);
  }
  addCompass("BẮC", 0, -22);
  addCompass("NAM", 0, 22);
  addCompass("TÂY", -23, 0);
  addCompass("ĐÔNG", 23, 0);

  const countdownColors = {red: "#ff7777", yellow: "#ffd65a", green: "#64ee9e"};

  function makeSignalCountdown(root) {
    const canvas = document.createElement("canvas");
    canvas.width = 192;
    canvas.height = 96;
    const context = canvas.getContext("2d");
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }));
    sprite.position.y = 4.72;
    sprite.scale.set(3, 1.5, 1);
    sprite.visible = false;
    root.add(sprite);

    let lastColor;
    let lastSeconds;
    return (color, seconds) => {
      if (color === lastColor && seconds === lastSeconds) return;
      lastColor = color;
      lastSeconds = seconds;
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.beginPath();
      context.roundRect(3, 3, canvas.width - 6, canvas.height - 6, 16);
      context.fillStyle = "#111923";
      context.fill();
      context.strokeStyle = countdownColors[color];
      context.lineWidth = 4;
      context.stroke();
      context.fillStyle = countdownColors[color];
      context.font = "bold 70px monospace";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(String(seconds), canvas.width / 2, canvas.height / 2 + 3);
      texture.needsUpdate = true;
      sprite.visible = true;
    };
  }

  function makeSignal(rotation) {
    const root = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 3.2, 10), material("#555e68"));
    pole.position.y = 1.5;
    pole.castShadow = true;
    root.add(pole);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.65, 0.48), material("#26313a"));
    head.position.y = 3.15;
    root.add(head);
    const bulbs = {};
    const glowLights = {};
    for (const [index, color] of ["red", "yellow", "green"].entries()) {
      const tint = {red: "#df3b36", yellow: "#e5aa28", green: "#2e9b65"}[color];
      const bulbMaterial = new THREE.MeshStandardMaterial({
        color: tint,
        emissive: tint,
        emissiveIntensity: 0.12,
        roughness: 0.3,
      });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 12), bulbMaterial);
      bulb.position.set(0, 3.68 - index * 0.52, 0.26);
      root.add(bulb);
      bulbs[color] = bulbMaterial;
      const glow = new THREE.PointLight(tint, 0, 2.5);
      glow.position.copy(bulb.position);
      root.add(glow);
      glowLights[color] = glow;
    }
    const updateCountdown = makeSignalCountdown(root);
    root.rotation.y = rotation;
    scene.add(root);
    return {root, bulbs, glowLights, updateCountdown};
  }

  const signalPositions = {
    north: {position: [-6.1, -8.5], rotation: Math.PI},
    south: {position: [6.1, 8.5], rotation: 0},
    east: {position: [8.5, -6.1], rotation: Math.PI / 2},
    west: {position: [-8.5, 6.1], rotation: -Math.PI / 2},
  };
  const signals = Object.fromEntries(Object.entries(signalPositions).map(([direction, {position, rotation}]) => {
    const signal = makeSignal(rotation);
    const [x, z] = position;
    signal.root.position.set(x, 0, z);
    return [direction, signal];
  }));

  const buildingMats = ["#c4cbd0", "#d4d2c8", "#b8c5c6", "#d7c9ba"].map((color) => material(color));
  for (const [x, z, width, depth, height, index] of [
    [-12, -12, 5, 5, 3.2, 0], [12, -12, 5, 5, 4.4, 1],
    [-12, 12, 5, 5, 4.1, 2], [12, 12, 5, 5, 3.4, 3],
  ]) {
    box(width, height, depth, x, height / 2 - 0.12, z, buildingMats[index]);
    box(width + 0.1, 0.2, depth + 0.1, x, height - 0.15, z, material("#9b9d98"));
  }

  const directionColors = {
    north: "#3978be",
    south: "#d17942",
    east: "#657d4d",
    west: "#8c68a8",
  };
  const carGroups = Object.fromEntries(Object.keys(directionColors).map((direction) => [direction, []]));
  const carPaths = {
    north: {
      through: [[-1.45, -20], [-1.45, -6], [-1.45, 6], [-1.45, 20]],
      right: [[-1.45, -20], [-1.45, -6], [-1.5, -3], [-2.2, -2], [-4.3, -1.45], [-20, -1.45]],
      left: [[1.45, -20], [1.45, -6], [1.5, -3], [2.2, -1], [4.3, 1.45], [20, 1.45]],
    },
    south: {
      through: [[1.45, 20], [1.45, 6], [1.45, -6], [1.45, -20]],
      right: [[1.45, 20], [1.45, 6], [1.5, 3], [2.2, 2], [4.3, 1.45], [20, 1.45]],
      left: [[-1.45, 20], [-1.45, 6], [-1.5, 3], [-2.2, 1], [-4.3, -1.45], [-20, -1.45]],
    },
    east: {
      through: [[20, -1.45], [6, -1.45], [-6, -1.45], [-20, -1.45]],
      right: [[20, -1.45], [6, -1.45], [3, -1.5], [2, -2.2], [1.45, -4.3], [1.45, -20]],
      left: [[20, 1.45], [6, 1.45], [3, 1.5], [1, 2.2], [-1.45, 4.3], [-1.45, 20]],
    },
    west: {
      through: [[-20, 1.45], [-6, 1.45], [6, 1.45], [20, 1.45]],
      right: [[-20, 1.45], [-6, 1.45], [-3, 1.5], [-2, 2.2], [-1.45, 4.3], [-1.45, 20]],
      left: [[-20, -1.45], [-6, -1.45], [-3, -1.5], [-1, -2.2], [1.45, -4.3], [1.45, -20]],
    },
  };
  const approachStopLines = {
    north: (x, z) => (z + 7.2) ** 2,
    south: (x, z) => (z - 7.2) ** 2,
    east: (x, z) => (x - 7.2) ** 2,
    west: (x, z) => (x + 7.2) ** 2,
  };
  const approachLanes = {
    north: {axis: "z", direction: 1, stop: -7.2, offsets: [-0.8, -2.05, -3.3]},
    south: {axis: "z", direction: -1, stop: 7.2, offsets: [0.8, 2.05, 3.3]},
    east: {axis: "x", direction: -1, stop: 7.2, offsets: [-0.8, -2.05, -3.3]},
    west: {axis: "x", direction: 1, stop: -7.2, offsets: [0.8, 2.05, 3.3]},
  };

  function makeCar(direction, routeName, index) {
    const car = new THREE.Group();
    const bodyMaterial = material(directionColors[direction], 0.42);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.38, 1.05), bodyMaterial);
    body.position.y = 0.31;
    body.castShadow = true;
    car.add(body);
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(0.58, 0.28, 0.5),
      new THREE.MeshStandardMaterial({color: "#b8d2df", roughness: 0.2, metalness: 0.12}),
    );
    glass.position.set(0, 0.62, -0.04);
    car.add(glass);
    const wheelMat = material("#252a30", 0.95);
    for (const x of [-0.48, 0.48]) {
      for (const z of [-0.34, 0.34]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.11, 12), wheelMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(x * 0.82, 0.18, z);
        car.add(wheel);
      }
    }
    const approach = approachLanes[direction];
    const laneOffset = approach.offsets[index % approach.offsets.length];
    const queueRow = Math.floor(index / approach.offsets.length);
    const longitudinal = approach.stop
      - approach.direction * (2.2 + queueRow * 1.2);
    const lanePoint = (offset, position) => approach.axis === "z"
      ? new THREE.Vector3(offset, 0.25, position)
      : new THREE.Vector3(position, 0.25, offset);
    const route = carPaths[direction][routeName];
    const routeEntry = route[1];
    const routeAxisOffset = approach.axis === "z" ? routeEntry[0] : routeEntry[1];
    const routePoints = [
      lanePoint(laneOffset, longitudinal),
      lanePoint(laneOffset, approach.stop - approach.direction * 1.4),
      lanePoint(routeAxisOffset, approach.stop - approach.direction * 0.5),
      lanePoint(routeAxisOffset, approach.stop),
      ...route.slice(1).map(([x, z]) => new THREE.Vector3(x, 0.25, z)),
    ];
    const curve = new THREE.CatmullRomCurve3(routePoints);
    let stopProgress = 0;
    let stopDistance = Infinity;
    for (let sample = 0; sample <= 200; sample += 1) {
      const progress = sample / 200;
      const point = curve.getPointAt(progress);
      const distance = approachStopLines[direction](point.x, point.z);
      if (distance < stopDistance) {
        stopDistance = distance;
        stopProgress = progress;
      }
    }
    const startProgress = 0;
    scene.add(car);
    return {
      object: car,
      curve,
      progress: startProgress,
      startProgress,
      stopProgress,
      direction,
      index,
      routeName,
      laneOffset,
    };
  }

  function setVehicleCounts(vehicles) {
    for (const direction of Object.keys(carGroups)) {
      for (const car of carGroups[direction]) scene.remove(car.object);
      carGroups[direction] = [];
      const counts = vehicles[direction];
      let index = 0;
      for (const [route, count] of [
        ["through", counts.straight],
        ["left", counts.left],
        ["right", counts.right],
      ]) {
        for (let i = 0; i < count; i += 1) {
          carGroups[direction].push(makeCar(direction, route, index));
          index += 1;
        }
      }
    }
  }

  const pedestrianGroups = {north: [], south: [], east: [], west: []};
  function makePedestrian(color) {
    const group = new THREE.Group();
    const outfit = material(color, 0.7);
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.5, 4, 8), outfit);
    body.position.y = 0.5;
    body.castShadow = true;
    group.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), material("#d9ad88"));
    head.position.y = 0.95;
    group.add(head);
    scene.add(group);
    return group;
  }

  for (const [direction, group] of Object.entries(pedestrianGroups)) {
    for (const color of ["#477b67", "#836c54"]) {
      group.push(makePedestrian(color));
    }
  }

  let phases = [];
  let phaseIndex = 0;
  let phaseElapsed = 0;
  let playing = false;
  let simulationSpeed = 2;
  let lastFrame = 0;
  const phaseClock = document.querySelector("#phase-clock");
  const phaseProgressBar = document.querySelector("#phase-progress-bar");

  function phaseForNow() {
    return phases[phaseIndex] || null;
  }

  function updateSignals() {
    const phase = phaseForNow();
    for (const [direction, signal] of Object.entries(signals)) {
      const lit = signalColor(phase, phaseElapsed, direction);
      for (const [color, bulbMaterial] of Object.entries(signal.bulbs)) {
        const isLit = color === lit;
        bulbMaterial.emissiveIntensity = isLit ? 2.2 : 0.04;
        signal.glowLights[color].intensity = isLit ? 0.7 : 0;
      }
      if (phase) signal.updateCountdown(lit, signalSecondsRemaining(phase, phaseElapsed, lit));
    }
  }

  function updateCars(delta) {
    const phase = phaseForNow();
    for (const [direction, cars] of Object.entries(carGroups)) {
      const canMove = playing && signalColor(phase, phaseElapsed, direction) === "green";
      for (const [index, car] of cars.entries()) {
        const clearingIntersection = car.progress > car.stopProgress;
        if (playing && (canMove || clearingIntersection)) {
          car.progress += (delta * simulationSpeed * 1.8) / car.curve.getLength();
          if (car.progress > 1) {
            car.progress = car.startProgress;
          }
        }
        const point = car.curve.getPointAt(Math.min(car.progress, 1));
        const tangent = car.curve.getTangentAt(Math.min(car.progress, 1));
        car.object.position.copy(point);
        car.object.rotation.y = Math.atan2(tangent.x, tangent.z);
      }
    }
  }

  function updatePedestrians() {
    const phase = phaseForNow();
    const active = phase?.id === "north_south"
      ? ["east", "west"]
      : phase?.id === "east_west" ? ["north", "south"] : [];
    for (const [direction, people] of Object.entries(pedestrianGroups)) {
      const crossing = playing && active.includes(direction);
      for (const [index, person] of people.entries()) {
        const progress = crossing ? Math.min(1, phaseElapsed * simulationSpeed / 5) : 0;
        if (direction === "north" || direction === "south") {
          const z = direction === "north" ? -5.7 : 5.7;
          const startX = direction === "north" ? -5.3 : 5.3;
          const endX = -startX;
          person.position.set(startX + (endX - startX) * progress, 0, z + (index - 0.5) * 0.45);
        } else {
          const x = direction === "west" ? -5.7 : 5.7;
          const startZ = direction === "west" ? 5.3 : -5.3;
          const endZ = -startZ;
          person.position.set(x + (index - 0.5) * 0.45, 0, startZ + (endZ - startZ) * progress);
        }
      }
    }
  }

  function updateCountdowns() {
    const phase = phaseForNow();
    if (!phase) return;
    const clockText = `${Math.max(0, phase.seconds - phaseElapsed).toFixed(1)} giây còn lại`;
    if (phaseClock.textContent !== clockText) phaseClock.textContent = clockText;
    phaseProgressBar.style.width = `${Math.min(100, phaseElapsed / phase.seconds * 100)}%`;
  }

  function updateTimeline() {
    const phase = phaseForNow();
    const label = document.querySelector("#phase-label");
    label.textContent = phase ? `Pha ${phaseIndex + 1}/${phases.length}: ${phase.label}` : "Pha: —";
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
    updatePedestrians();
    updateTimeline();
    updateCountdowns();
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
    for (const cars of Object.values(carGroups)) {
      for (const car of cars) car.progress = car.startProgress;
    }
    updateSignals();
    updateCars(0);
    updatePedestrians();
    updateTimeline();
    updateCountdowns();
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

  function animate(timestamp) {
    requestAnimationFrame(animate);
    const delta = Math.min(0.08, lastFrame ? (timestamp - lastFrame) / 1000 : 0);
    lastFrame = timestamp;
    if (playing && phases.length) {
      phaseElapsed += delta * simulationSpeed;
      let advanced = false;
      while (phaseElapsed >= phases[phaseIndex].seconds) {
        phaseElapsed -= phases[phaseIndex].seconds;
        phaseIndex = (phaseIndex + 1) % phases.length;
        advanced = true;
      }
      if (advanced) updateTimeline();
      updateCountdowns();
    }
    updateSignals();
    updateCars(delta);
    updatePedestrians();
    renderer.render(scene, camera);
  }
  requestAnimationFrame(animate);
  if (window.currentIntersectionData) applyData(window.currentIntersectionData);
  else document.querySelector("#sim-status").textContent = "Nhập dữ liệu để bắt đầu";
}

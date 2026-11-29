const form = document.querySelector("#calc-form");
const errorElement = document.querySelector("#error");
const approachNames = {north: "Bắc", south: "Nam", east: "Đông", west: "Tây"};

// Tab Switching
const tabSimBtn = document.querySelector("#tab-sim");
const tabCnnBtn = document.querySelector("#tab-cnn");
const panelSim = document.querySelector("#panel-sim");
const panelCnn = document.querySelector("#panel-cnn");

function activateTab(tabName) {
  const isSim = tabName === "sim";
  tabSimBtn.classList.toggle("active", isSim);
  tabCnnBtn.classList.toggle("active", !isSim);
  tabSimBtn.setAttribute("aria-selected", String(isSim));
  tabCnnBtn.setAttribute("aria-selected", String(!isSim));
  panelSim.classList.toggle("active", isSim);
  panelCnn.classList.toggle("active", !isSim);

  requestAnimationFrame(() => {
    window.dispatchEvent(new Event("resize"));
    if (isSim && window.Plotly) {
      Plotly.Plots.resize("membership-chart");
      Plotly.Plots.resize("surface-chart");
    } else if (!isSim && window.Plotly) {
      const lossChart = document.querySelector("#cnn-loss-chart");
      if (lossChart && lossChart.data) Plotly.Plots.resize("cnn-loss-chart");
    }
  });
}

tabSimBtn.addEventListener("click", () => activateTab("sim"));
tabCnnBtn.addEventListener("click", () => activateTab("cnn"));
window.activateAppTab = activateTab;

// Presets for quick testing
const PRESETS = {
  ns_rush: {
    north: {total: 44, left: 6, right: 6},
    south: {total: 38, left: 5, right: 5},
    east: {total: 8, left: 1, right: 1},
    west: {total: 6, left: 1, right: 1},
  },
  ew_rush: {
    north: {total: 9, left: 1, right: 2},
    south: {total: 7, left: 1, right: 1},
    east: {total: 42, left: 6, right: 5},
    west: {total: 39, left: 5, right: 6},
  },
  jam: {
    north: {total: 46, left: 7, right: 6},
    south: {total: 44, left: 6, right: 7},
    east: {total: 45, left: 6, right: 6},
    west: {total: 42, left: 5, right: 6},
  },
  quiet: {
    north: {total: 5, left: 1, right: 1},
    south: {total: 4, left: 0, right: 1},
    east: {total: 6, left: 1, right: 1},
    west: {total: 3, left: 0, right: 1},
  },
};

function randomPreset() {
  const out = {};
  for (const dir of Object.keys(approachNames)) {
    const total = Math.floor(Math.random() * 46) + 3;
    const left = Math.floor(total * (0.1 + Math.random() * 0.12));
    const right = Math.floor(total * (0.1 + Math.random() * 0.12));
    out[dir] = {total, left, right};
  }
  return out;
}

function setFormVehicles(vehicles, fromCnn = false) {
  for (const dir of Object.keys(approachNames)) {
    const counts = vehicles[dir];
    if (!counts) continue;
    document.querySelector(`#vehicle-${dir}-total`).value = counts.total;
    document.querySelector(`#vehicle-${dir}-left`).value = counts.left;
    document.querySelector(`#vehicle-${dir}-right`).value = counts.right;
  }
  updateStraightCounts();
  const badge = document.querySelector("#cnn-source-badge");
  if (badge) badge.classList.toggle("hidden", !fromCnn);
}

for (const btn of document.querySelectorAll(".preset-bar [data-preset]")) {
  btn.addEventListener("click", () => {
    const key = btn.dataset.preset;
    const data = key === "random" ? randomPreset() : PRESETS[key];
    if (!data) return;
    setFormVehicles(data, false);
    calculate().catch(() => {
      errorElement.textContent = "Không thể kết nối máy chủ suy diễn.";
    });
  });
}

function readVehicleCounts() {
  return Object.fromEntries(Object.keys(approachNames).map((direction) => {
    const read = (kind) => document.querySelector(`#vehicle-${direction}-${kind}`).value;
    return [direction, {
      total: read("total"),
      left: read("left"),
      right: read("right"),
    }];
  }));
}

function updateStraightCounts() {
  for (const direction of Object.keys(approachNames)) {
    const total = Number(document.querySelector(`#vehicle-${direction}-total`).value) || 0;
    const left = Number(document.querySelector(`#vehicle-${direction}-left`).value) || 0;
    const right = Number(document.querySelector(`#vehicle-${direction}-right`).value) || 0;
    document.querySelector(`#vehicle-${direction}-straight`).textContent = Math.max(0, total - left - right);
  }
}

function appendRuleGroup(container, phase) {
  const section = document.createElement("section");
  section.className = "rule-phase";
  const heading = document.createElement("h4");
  heading.textContent = phase.label;
  section.append(heading);
  const list = document.createElement("ul");
  for (const fired of phase.rules.slice(0, 3)) {
    const item = document.createElement("li");
    item.textContent = `${fired.rule} · kích hoạt ${(fired.strength * 100).toFixed(0)}%`;
    list.append(item);
  }
  if (!phase.rules.length) {
    const item = document.createElement("li");
    item.textContent = "Không có luật nào được kích hoạt.";
    list.append(item);
  }
  section.append(list);
  container.append(section);
}

function updateComparison(cmp) {
  if (!cmp) return;
  document.querySelector("#cmp-fuzzy").textContent = `${cmp.fuzzy_avg_wait.toFixed(1)}s / xe`;
  document.querySelector("#cmp-fixed").textContent = `${cmp.fixed_avg_wait.toFixed(1)}s / xe`;
  const gainEl = document.querySelector("#cmp-gain");
  if (cmp.wait_reduction_pct > 0.5) {
    gainEl.style.color = "#15803d";
    gainEl.textContent = `Fuzzy giảm ${cmp.wait_reduction_pct.toFixed(1)}% thời gian chờ TB so với đèn cố định`;
  } else if (cmp.wait_reduction_pct < -0.5) {
    gainEl.style.color = "#b45309";
    gainEl.textContent = `Hai trục cân bằng: chênh lệch ${Math.abs(cmp.wait_reduction_pct).toFixed(1)}% (Fuzzy tối ưu thông lượng)`;
  } else {
    gainEl.style.color = "#1d4ed8";
    gainEl.textContent = "Lưu lượng cân bằng, chu kỳ tương đương đèn cố định";
  }
}

function updateResult(data, options = {}) {
  const payload = {...data, autoPlay: Boolean(options.autoPlay)};
  window.currentIntersectionData = payload;
  document.querySelector("#cycle-value").textContent = data.cycle_seconds.toFixed(1);
  document.querySelector("#result-label").textContent = options.fromCnn
    ? "Tính từ số xe do CNN nhận diện"
    : data.label;
  document.querySelector("#ns-demand").textContent = `${data.vehicle_demand.north_south.toFixed(1)} xe trung bình`;
  document.querySelector("#ew-demand").textContent = `${data.vehicle_demand.east_west.toFixed(1)} xe trung bình`;
  document.querySelector("#ns-memberships").textContent = Object.entries(data.active_memberships.north_south)
    .map(([term, value]) => `${term} ${(value * 100).toFixed(0)}%`).join(" · ") || "—";
  document.querySelector("#ew-memberships").textContent = Object.entries(data.active_memberships.east_west)
    .map(([term, value]) => `${term} ${(value * 100).toFixed(0)}%`).join(" · ") || "—";

  updateComparison(data.comparison);

  const phaseResults = document.querySelector("#phase-results");
  phaseResults.replaceChildren();
  for (const phase of data.phases) {
    const row = document.createElement("div");
    row.className = "phase-result";
    const title = document.createElement("span");
    title.textContent = phase.label;
    const duration = document.createElement("strong");
    duration.textContent = `${phase.seconds.toFixed(1)} giây`;
    row.append(title, duration);
    phaseResults.append(row);
  }

  document.querySelector("#vehicle-scene-counts").textContent = Object.entries(data.inputs.vehicles)
    .map(([direction, counts]) =>
      `${approachNames[direction]}: ${counts.total} xe (${counts.straight} thẳng · ${counts.left} trái · ${counts.right} phải)`)
    .join("  |  ");

  const rules = document.querySelector("#rule-list");
  rules.replaceChildren();
  data.phases.forEach((phase) => appendRuleGroup(rules, phase));
  window.dispatchEvent(new CustomEvent("intersection:update", {detail: payload}));
}

async function calculate(options = {}) {
  errorElement.textContent = "";
  const payload = {
    vehicles: readVehicleCounts(),
  };
  const response = await fetch("/api/intersection", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify(payload),
  });
  const data = await response.json();
  if (!response.ok) {
    errorElement.textContent = data.error || "Dữ liệu đầu vào không hợp lệ.";
    return;
  }
  updateResult(data, options);
}

window.applyCnnVehiclesToSimulator = async (vehiclesPayload) => {
  setFormVehicles(vehiclesPayload, true);
  activateTab("sim");
  await calculate({fromCnn: true, autoPlay: true});
};

form.addEventListener("input", () => {
  updateStraightCounts();
  const badge = document.querySelector("#cnn-source-badge");
  if (badge) badge.classList.add("hidden");
});
form.addEventListener("submit", (event) => {
  event.preventDefault();
  calculate().catch(() => {
    errorElement.textContent = "Không thể kết nối máy chủ suy diễn.";
  });
});

async function loadCharts() {
  if (!window.Plotly) throw new Error("Không tải được thư viện biểu đồ. Hãy kiểm tra kết nối Internet.");
  const response = await fetch("/api/charts");
  if (!response.ok) throw new Error("Không thể tải dữ liệu biểu đồ.");
  const charts = await response.json();
  const membership = JSON.parse(charts.membership);
  const surface = JSON.parse(charts.surface);
  Plotly.newPlot("membership-chart", membership.data, membership.layout, {responsive: true});
  Plotly.newPlot("surface-chart", surface.data, surface.layout, {responsive: true});
}

loadCharts().catch((error) => {
  document.querySelector("#membership-chart").textContent = error.message;
  document.querySelector("#surface-chart").textContent = error.message;
});

calculate().catch(() => {
  errorElement.textContent = "Không thể kết nối máy chủ suy diễn.";
});

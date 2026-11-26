const form = document.querySelector("#calc-form");
const errorElement = document.querySelector("#error");
const approachNames = {north: "Bắc", south: "Nam", east: "Đông", west: "Tây"};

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

function updateResult(data) {
  window.currentIntersectionData = data;
  document.querySelector("#cycle-value").textContent = data.cycle_seconds.toFixed(1);
  document.querySelector("#result-label").textContent = data.label;
  document.querySelector("#ns-demand").textContent = `${data.vehicle_demand.north_south.toFixed(1)} xe trung bình`;
  document.querySelector("#ew-demand").textContent = `${data.vehicle_demand.east_west.toFixed(1)} xe trung bình`;
  document.querySelector("#ns-memberships").textContent = Object.entries(data.active_memberships.north_south)
    .map(([term, value]) => `${term} ${(value * 100).toFixed(0)}%`).join(" · ") || "—";
  document.querySelector("#ew-memberships").textContent = Object.entries(data.active_memberships.east_west)
    .map(([term, value]) => `${term} ${(value * 100).toFixed(0)}%`).join(" · ") || "—";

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
  window.dispatchEvent(new CustomEvent("intersection:update", {detail: data}));
}

async function calculate() {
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
  updateResult(data);
}

form.addEventListener("input", updateStraightCounts);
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

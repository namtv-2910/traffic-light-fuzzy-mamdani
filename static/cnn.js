const DIRS = ["north", "south", "east", "west"];
const camImages = {north: null, south: null, east: null, west: null};
let last4CamVehicles = null;

function drawRgbMatrixToCanvas(canvas, rgb3d) {
  if (!canvas || !rgb3d || !rgb3d.length) return;
  const h = rgb3d.length;
  const w = rgb3d[0].length;
  const off = document.createElement("canvas");
  off.width = w;
  off.height = h;
  const octx = off.getContext("2d");
  const imgData = octx.createImageData(w, h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = (y * w + x) * 4;
      const px = rgb3d[y][x];
      imgData.data[idx] = Math.round(px[0] * 255);
      imgData.data[idx + 1] = Math.round(px[1] * 255);
      imgData.data[idx + 2] = Math.round(px[2] * 255);
      imgData.data[idx + 3] = 255;
    }
  }
  octx.putImageData(imgData, 0, 0);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
}

function renderFeatureMapGrid(containerId, maps) {
  const container = document.querySelector(`#${containerId}`);
  if (!container || !maps) return;
  container.replaceChildren();
  maps.forEach((fm, idx) => {
    const h = fm.length;
    const w = fm[0].length;
    const cell = document.createElement("div");
    cell.className = "fmap-cell";
    const cvs = document.createElement("canvas");
    cvs.width = w;
    cvs.height = h;
    const ctx = cvs.getContext("2d");
    const imgData = ctx.createImageData(w, h);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const v = fm[y][x];
        const i = (y * w + x) * 4;
        // High-contrast cyan-amber thermal palette
        imgData.data[i] = Math.round(25 + v * 225);
        imgData.data[i + 1] = Math.round(35 + Math.sin(v * Math.PI * 0.85) * 195);
        imgData.data[i + 2] = Math.round(70 + (1 - v) * 120);
        imgData.data[i + 3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);
    const lbl = document.createElement("small");
    lbl.textContent = `F${idx + 1}`;
    cell.append(cvs, lbl);
    container.append(cell);
  });
}

function renderArchitecture(arch, paramCount) {
  const badge = document.querySelector("#cnn-param-badge");
  if (badge) badge.textContent = `${Number(paramCount).toLocaleString("vi-VN")} tham số`;
  const container = document.querySelector("#cnn-arch-pipeline");
  if (!container || !arch) return;
  container.replaceChildren();
  for (const item of arch) {
    const node = document.createElement("div");
    node.className = "arch-node";
    node.innerHTML = `<strong>${item.layer}</strong><span>${item.output_shape}</span><small>${item.detail} (${item.params} params)</small>`;
    container.append(node);
  }
}

function renderConfusionMatrix(cm, labels) {
  const wrap = document.querySelector("#cnn-confusion");
  if (!wrap || !cm) return;
  const table = document.createElement("table");
  table.className = "cm-table";
  const thead = document.createElement("thead");
  thead.innerHTML = `<tr><th>Thực \\ Dự đoán</th>${labels.map((l) => `<th>${l}</th>`).join("")}</tr>`;
  table.append(thead);
  const tbody = document.createElement("tbody");
  cm.forEach((row, r) => {
    const tr = document.createElement("tr");
    const head = document.createElement("th");
    head.textContent = labels[r];
    tr.append(head);
    row.forEach((val, c) => {
      const td = document.createElement("td");
      td.textContent = String(val);
      if (r === c) td.className = "cm-diag";
      tr.append(td);
    });
    tbody.append(tr);
  });
  table.append(tbody);
  wrap.replaceChildren(table);
}

function renderTrainingCharts(metrics) {
  if (!metrics || !metrics.final) return;
  const f = metrics.final;
  document.querySelector("#cnn-train-acc").textContent = f.train_accuracy != null ? `${(f.train_accuracy * 100).toFixed(1)}%` : "Pre-trained";
  document.querySelector("#cnn-val-acc").textContent = `${(f.val_accuracy * 100).toFixed(1)}%`;
  document.querySelector("#cnn-val-mae").textContent = `${f.val_mae} xe`;
  document.querySelector("#cnn-duration").textContent = f.duration_seconds != null ? `${f.duration_seconds}s` : "Sẵn sàng";

  renderConfusionMatrix(f.confusion_matrix, f.labels || ["Thưa", "Vừa", "Đông"]);

  const chartEl = document.querySelector("#cnn-loss-chart");
  if (!window.Plotly || !chartEl) return;
  const h = metrics.history;
  if (!h) {
    chartEl.innerHTML = `<div style="padding:18px;font-size:12px;color:#475569;">Đang dùng trọng số đã lưu sẵn (Val Acc: <b>${(f.val_accuracy * 100).toFixed(1)}%</b>, MAE: <b>${f.val_mae} xe</b>). Bấm <b>Huấn luyện lại CNN từ đầu</b> để xem đồ thị Loss &amp; Accuracy từng Epoch.</div>`;
    return;
  }

  chartEl.innerHTML = "";
  Plotly.newPlot("cnn-loss-chart", [
    {x: h.epochs, y: h.train_loss, name: "Train Loss", mode: "lines+markers", line: {color: "#dc2626"}},
    {x: h.epochs, y: h.val_loss, name: "Val Loss", mode: "lines+markers", line: {color: "#f97316", dash: "dot"}},
    {x: h.epochs, y: h.train_accuracy, name: "Train Acc", mode: "lines", yaxis: "y2", line: {color: "#2563eb"}},
    {x: h.epochs, y: h.val_accuracy, name: "Val Acc", mode: "lines", yaxis: "y2", line: {color: "#16a34a"}},
  ], {
    template: "plotly_white",
    height: 255,
    margin: {l: 42, r: 42, t: 28, b: 36},
    title: {text: "Đồ thị Loss & Accuracy theo Epoch", font: {size: 13}},
    xaxis: {title: "Epoch"},
    yaxis: {title: "Loss"},
    yaxis2: {title: "Accuracy", overlaying: "y", side: "right", range: [0, 1.05]},
    legend: {orientation: "h", y: -0.25, font: {size: 10}},
  }, {responsive: true});
}

function renderSinglePrediction(data, originalImageObj = null) {
  if (!data) return;
  if (originalImageObj) {
    const origCvs = document.querySelector("#cnn-orig-canvas");
    const octx = origCvs.getContext("2d");
    octx.clearRect(0, 0, origCvs.width, origCvs.height);
    octx.drawImage(originalImageObj, 0, 0, origCvs.width, origCvs.height);
  } else if (data.input_image) {
    drawRgbMatrixToCanvas(document.querySelector("#cnn-orig-canvas"), data.input_image);
  }
  if (data.input_image) {
    drawRgbMatrixToCanvas(document.querySelector("#cnn-tensor-canvas"), data.input_image);
  }

  document.querySelector("#cnn-pred-class").textContent = data.predicted_class;
  document.querySelector("#cnn-pred-count").textContent = `~${data.estimated_vehicles} xe (${data.estimated_vehicles_raw})`;

  const barsEl = document.querySelector("#cnn-prob-bars");
  barsEl.replaceChildren();
  for (const [label, prob] of Object.entries(data.probabilities)) {
    const row = document.createElement("div");
    row.className = "prob-row";
    row.innerHTML = `<span>${label}</span><div class="prob-track"><div class="prob-fill" style="width:${(prob * 100).toFixed(1)}%"></div></div><strong>${(prob * 100).toFixed(0)}%</strong>`;
    barsEl.append(row);
  }

  const trueInfo = document.querySelector("#cnn-true-info");
  trueInfo.textContent = data.true_vehicles != null
    ? `Nhãn gốc ảnh mẫu: ${data.true_vehicles} xe (${data.true_class})`
    : "Đầu vào: Ảnh thật người dùng tải lên (resize 32×32 RGB)";

  if (data.feature_maps) {
    renderFeatureMapGrid("conv1-maps", data.feature_maps.conv1);
    renderFeatureMapGrid("conv2-maps", data.feature_maps.conv2);
  }
}

function readUploadedFileTo32x32(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const off = document.createElement("canvas");
        off.width = 32;
        off.height = 32;
        const ctx = off.getContext("2d");
        ctx.drawImage(img, 0, 0, 32, 32);
        const px = ctx.getImageData(0, 0, 32, 32).data;
        const rgb = [];
        for (let y = 0; y < 32; y += 1) {
          const row = [];
          for (let x = 0; x < 32; x += 1) {
            const idx = (y * 32 + x) * 4;
            row.push([
              Number((px[idx] / 255).toFixed(3)),
              Number((px[idx + 1] / 255).toFixed(3)),
              Number((px[idx + 2] / 255).toFixed(3)),
            ]);
          }
          rgb.push(row);
        }
        resolve({rgb, img});
      };
      img.onerror = () => reject(new Error("Không đọc được file ảnh."));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error("Lỗi đọc file."));
    reader.readAsDataURL(file);
  });
}

async function initCnnStatus() {
  const res = await fetch("/api/cnn/status");
  if (!res.ok) return;
  const data = await res.json();
  renderArchitecture(data.architecture, data.param_count);
  renderTrainingCharts(data.metrics);
}

async function runSamplePrediction(count) {
  const res = await fetch("/api/cnn/sample", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({mode: "single", vehicle_count: Number(count)}),
  });
  const data = await res.json();
  if (res.ok) renderSinglePrediction(data);
}

function render4CamResults(data) {
  if (!data || !data.approaches) return;
  last4CamVehicles = data.vehicles;
  for (const dir of DIRS) {
    const pred = data.approaches[dir];
    if (!pred) continue;
    camImages[dir] = pred.input_image;
    drawRgbMatrixToCanvas(document.querySelector(`#cam-canvas-${dir}`), pred.input_image);
    document.querySelector(`#cam-badge-${dir}`).textContent = pred.predicted_class;
    const trueStr = pred.true_vehicles != null ? ` (gốc: ${pred.true_vehicles})` : "";
    document.querySelector(`#cam-pred-${dir}`).textContent = `CNN: ${pred.estimated_vehicles} xe${trueStr}`;
  }
  const statusEl = document.querySelector("#cnn-4cam-status");
  if (statusEl) {
    statusEl.textContent = `CNN đã ước lượng xong 4 hướng (Bắc: ${data.vehicles.north.total}, Nam: ${data.vehicles.south.total}, Đông: ${data.vehicles.east.total}, Tây: ${data.vehicles.west.total} xe). Bấm "Đẩy sang Mô phỏng Fuzzy & 3D" để điều phối đèn!`;
  }
}

async function generate4CamSample(counts = null) {
  const res = await fetch("/api/cnn/sample", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({mode: "intersection", counts}),
  });
  const data = await res.json();
  if (res.ok) render4CamResults(data);
}

async function run4CamPredict() {
  if (DIRS.some((d) => !camImages[d])) {
    await generate4CamSample();
    return;
  }
  const res = await fetch("/api/cnn/predict-intersection", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({images: camImages, evaluate: false}),
  });
  const data = await res.json();
  if (res.ok) render4CamResults(data);
}

// Event bindings
const simSlider = document.querySelector("#cnn-sim-count");
const simSliderVal = document.querySelector("#cnn-sim-count-val");
if (simSlider && simSliderVal) {
  simSlider.addEventListener("input", () => {
    simSliderVal.textContent = simSlider.value;
  });
}

document.querySelector("#cnn-gen-sample-btn")?.addEventListener("click", () => {
  runSamplePrediction(simSlider ? simSlider.value : 22);
});

document.querySelector("#cnn-single-upload")?.addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const {rgb, img} = await readUploadedFileTo32x32(file);
    const res = await fetch("/api/cnn/predict", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({image: rgb}),
    });
    const data = await res.json();
    if (res.ok) renderSinglePrediction(data, img);
  } catch (err) {
    document.querySelector("#cnn-true-info").textContent = err.message;
  }
});

document.querySelector("#cnn-train-btn")?.addEventListener("click", async () => {
  const btn = document.querySelector("#cnn-train-btn");
  const statusEl = document.querySelector("#cnn-train-status");
  btn.disabled = true;
  btn.textContent = "⏳ Đang huấn luyện CNN...";
  statusEl.textContent = "Đang chạy Forward & Backpropagation thuần NumPy...";
  try {
    const res = await fetch("/api/cnn/train", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        epochs: Number(document.querySelector("#cnn-epochs").value),
        learning_rate: Number(document.querySelector("#cnn-lr").value),
        num_samples: Number(document.querySelector("#cnn-samples").value),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      statusEl.textContent = data.error || "Huấn luyện thất bại.";
    } else {
      renderArchitecture(data.architecture, data.param_count);
      renderTrainingCharts(data.metrics);
      statusEl.textContent = `Huấn luyện hoàn tất trong ${data.metrics.final.duration_seconds}s! Đã lưu trọng số mới.`;
      await runSamplePrediction(simSlider ? simSlider.value : 22);
    }
  } catch {
    statusEl.textContent = "Không thể kết nối máy chủ huấn luyện CNN.";
  } finally {
    btn.disabled = false;
    btn.textContent = "🚀 Huấn luyện lại CNN từ đầu";
  }
});

document.querySelector("#cnn-gen-4cam-ns")?.addEventListener("click", () => {
  generate4CamSample({north: 42, south: 38, east: 8, west: 6});
});
document.querySelector("#cnn-gen-4cam-ew")?.addEventListener("click", () => {
  generate4CamSample({north: 7, south: 9, east: 44, west: 36});
});
document.querySelector("#cnn-gen-4cam-rand")?.addEventListener("click", () => {
  generate4CamSample(null);
});
document.querySelector("#cnn-run-4cam-btn")?.addEventListener("click", run4CamPredict);

document.querySelector("#cnn-push-fuzzy-btn")?.addEventListener("click", async () => {
  if (!last4CamVehicles) await run4CamPredict();
  if (last4CamVehicles && window.applyCnnVehiclesToSimulator) {
    await window.applyCnnVehiclesToSimulator(last4CamVehicles);
  }
});

for (const input of document.querySelectorAll(".cam-file-input")) {
  input.addEventListener("change", async (event) => {
    const dir = input.dataset.dir;
    const file = event.target.files?.[0];
    if (!file || !dir) return;
    const {rgb} = await readUploadedFileTo32x32(file);
    camImages[dir] = rgb;
    drawRgbMatrixToCanvas(document.querySelector(`#cam-canvas-${dir}`), rgb);
    await run4CamPredict();
  });
}

// Initial hydration
initCnnStatus().then(() => {
  runSamplePrediction(22);
  generate4CamSample({north: 28, south: 22, east: 16, west: 12});
});

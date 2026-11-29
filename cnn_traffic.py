from __future__ import annotations

import os
import time
from pathlib import Path
from typing import Any

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view

IMG_SIZE = 32
VEHICLE_MAX = 50
DENSITY_LABELS = ("Thưa", "Vừa", "Đông")
DEFAULT_WEIGHTS_PATH = Path(__file__).resolve().parent / "models" / "traffic_cnn_weights.npz"


def density_index_for_count(count: float) -> int:
    """Map vehicle count (0-50) to Fuzzy-aligned density index: 0=Thưa, 1=Vừa, 2=Đông."""
    if count <= 18:
        return 0
    if count <= 31:
        return 1
    return 2


def softmax(logits: np.ndarray) -> np.ndarray:
    shifted = logits - np.max(logits, axis=1, keepdims=True)
    exp = np.exp(shifted)
    return exp / np.sum(exp, axis=1, keepdims=True)


def sigmoid(x: np.ndarray) -> np.ndarray:
    clipped = np.clip(x, -30.0, 30.0)
    return 1.0 / (1.0 + np.exp(-clipped))


class Conv2D:
    """2D Convolution layer implemented from scratch with NumPy sliding windows."""

    def __init__(self, in_channels: int, out_channels: int, kernel_size: int = 3, padding: int = 1, rng: np.random.Generator | None = None):
        self.in_channels = in_channels
        self.out_channels = out_channels
        self.kernel_size = kernel_size
        self.padding = padding
        gen = rng or np.random.default_rng(42)
        fan_in = in_channels * kernel_size * kernel_size
        std = np.sqrt(2.0 / fan_in)
        self.weights = (gen.normal(0.0, std, (out_channels, in_channels, kernel_size, kernel_size))).astype(np.float32)
        self.bias = np.zeros(out_channels, dtype=np.float32)
        self.d_weights = np.zeros_like(self.weights)
        self.d_bias = np.zeros_like(self.bias)
        self._cache: tuple[np.ndarray, np.ndarray, tuple[int, int, int, int]] | None = None

    def forward(self, x: np.ndarray) -> np.ndarray:
        n, c, h, w = x.shape
        p = self.padding
        k = self.kernel_size
        x_pad = np.pad(x, ((0, 0), (0, 0), (p, p), (p, p)), mode="constant") if p > 0 else x
        h_out = x_pad.shape[2] - k + 1
        w_out = x_pad.shape[3] - k + 1

        patches = sliding_window_view(x_pad, (k, k), axis=(2, 3))
        col = patches.transpose(0, 2, 3, 1, 4, 5).reshape(n * h_out * w_out, c * k * k)
        w_col = self.weights.reshape(self.out_channels, -1).T
        out = (col @ w_col + self.bias).reshape(n, h_out, w_out, self.out_channels).transpose(0, 3, 1, 2)
        self._cache = (col, x_pad.shape, (n, c, h, w))
        return out

    def backward(self, d_out: np.ndarray) -> np.ndarray:
        assert self._cache is not None
        col, pad_shape, (n, c, h, w) = self._cache
        k = self.kernel_size
        p = self.padding
        _, _, h_out, w_out = d_out.shape

        d_out_col = d_out.transpose(0, 2, 3, 1).reshape(-1, self.out_channels)
        self.d_bias = np.sum(d_out_col, axis=0)
        self.d_weights = (col.T @ d_out_col).T.reshape(self.weights.shape)

        w_col = self.weights.reshape(self.out_channels, -1).T
        d_col = d_out_col @ w_col.T
        d_col_patches = d_col.reshape(n, h_out, w_out, c, k, k).transpose(0, 3, 4, 5, 1, 2)

        d_x_pad = np.zeros(pad_shape, dtype=d_out.dtype)
        for i in range(k):
            for j in range(k):
                d_x_pad[:, :, i : i + h_out, j : j + w_out] += d_col_patches[:, :, i, j, :, :]

        return d_x_pad[:, :, p : p + h, p : p + w] if p > 0 else d_x_pad


class ReLU:
    """Element-wise ReLU activation layer."""

    def __init__(self):
        self._mask: np.ndarray | None = None

    def forward(self, x: np.ndarray) -> np.ndarray:
        self._mask = x > 0
        return np.where(self._mask, x, 0.0)

    def backward(self, d_out: np.ndarray) -> np.ndarray:
        assert self._mask is not None
        return np.where(self._mask, d_out, 0.0)


class MaxPool2D:
    """2x2 Max Pooling layer with stride 2 implemented from scratch in NumPy."""

    def __init__(self, pool_size: int = 2):
        self.pool_size = pool_size
        self._cache: tuple[np.ndarray, tuple[int, int, int, int]] | None = None

    def forward(self, x: np.ndarray) -> np.ndarray:
        n, c, h, w = x.shape
        p = self.pool_size
        h_out, w_out = h // p, w // p
        x_blocks = x[:, :, : h_out * p, : w_out * p].reshape(n, c, h_out, p, w_out, p)
        x_blocks = x_blocks.transpose(0, 1, 2, 4, 3, 5).reshape(n, c, h_out, w_out, p * p)
        max_idx = np.argmax(x_blocks, axis=-1)
        out = np.max(x_blocks, axis=-1)
        self._cache = (max_idx, (n, c, h, w))
        return out

    def backward(self, d_out: np.ndarray) -> np.ndarray:
        assert self._cache is not None
        max_idx, (n, c, h, w) = self._cache
        p = self.pool_size
        h_out, w_out = h // p, w // p
        d_blocks = np.zeros((n, c, h_out, w_out, p * p), dtype=d_out.dtype)
        np.put_along_axis(d_blocks, max_idx[..., None], d_out[..., None], axis=-1)
        d_x = d_blocks.reshape(n, c, h_out, w_out, p, p).transpose(0, 1, 2, 4, 3, 5).reshape(n, c, h_out * p, w_out * p)
        if h_out * p != h or w_out * p != w:
            padded = np.zeros((n, c, h, w), dtype=d_out.dtype)
            padded[:, :, : h_out * p, : w_out * p] = d_x
            return padded
        return d_x


class Flatten:
    """Flatten feature maps (N, C, H, W) into (N, C*H*W)."""

    def __init__(self):
        self._shape: tuple[int, ...] | None = None

    def forward(self, x: np.ndarray) -> np.ndarray:
        self._shape = x.shape
        return x.reshape(x.shape[0], -1)

    def backward(self, d_out: np.ndarray) -> np.ndarray:
        assert self._shape is not None
        return d_out.reshape(self._shape)


class Dense:
    """Fully-connected linear layer."""

    def __init__(self, in_features: int, out_features: int, scale: float | None = None, rng: np.random.Generator | None = None):
        gen = rng or np.random.default_rng(42)
        std = scale if scale is not None else np.sqrt(2.0 / in_features)
        self.weights = (gen.normal(0.0, std, (in_features, out_features))).astype(np.float32)
        self.bias = np.zeros(out_features, dtype=np.float32)
        self.d_weights = np.zeros_like(self.weights)
        self.d_bias = np.zeros_like(self.bias)
        self._x: np.ndarray | None = None

    def forward(self, x: np.ndarray) -> np.ndarray:
        self._x = x
        return x @ self.weights + self.bias

    def backward(self, d_out: np.ndarray) -> np.ndarray:
        assert self._x is not None
        self.d_weights = self._x.T @ d_out
        self.d_bias = np.sum(d_out, axis=0)
        return d_out @ self.weights.T


class Dropout:
    """Inverted dropout layer for regularization during training."""

    def __init__(self, p: float = 0.25, rng: np.random.Generator | None = None):
        self.p = p
        self.rng = rng or np.random.default_rng(42)
        self._mask: np.ndarray | None = None

    def forward(self, x: np.ndarray, training: bool = False) -> np.ndarray:
        if not training or self.p <= 0.0:
            self._mask = None
            return x
        keep = 1.0 - self.p
        self._mask = (self.rng.random(x.shape) < keep).astype(x.dtype) / keep
        return x * self._mask

    def backward(self, d_out: np.ndarray) -> np.ndarray:
        if self._mask is None:
            return d_out
        return d_out * self._mask


def generate_traffic_image(vehicle_count: int, rng: np.random.Generator | None = None) -> np.ndarray:
    """Generate a domain-randomized 32x32x3 synthetic traffic camera image for a given vehicle count."""
    gen = rng or np.random.default_rng()
    count = int(np.clip(vehicle_count, 0, VEHICLE_MAX))
    img = np.zeros((IMG_SIZE, IMG_SIZE, 3), dtype=np.float32)

    # Randomized roadside scenery (grass/sidewalk left & right)
    side_color = np.array([
        gen.uniform(0.28, 0.60),
        gen.uniform(0.34, 0.65),
        gen.uniform(0.24, 0.52),
    ], dtype=np.float32)
    img[:, :] = side_color

    # Asphalt road region (from tight crop full-width road to angled perspective road)
    asphalt_val = gen.uniform(0.18, 0.44)
    asphalt = np.array([asphalt_val, asphalt_val + 0.01, asphalt_val + 0.03], dtype=np.float32)
    full_width = gen.random() < 0.25
    top_margin = 0 if full_width else int(gen.integers(2, 7))
    bottom_margin = 0 if full_width else int(gen.integers(0, 4))
    for y in range(IMG_SIZE):
        t = y / (IMG_SIZE - 1)
        margin = int(round(top_margin * (1 - t) + bottom_margin * t))
        left_x = margin
        right_x = IMG_SIZE - margin
        img[y, left_x:right_x] = asphalt

        # Roadside curb lines
        if left_x > 0:
            img[y, left_x - 1] = np.clip(asphalt + 0.24, 0.0, 1.0)
        if right_x < IMG_SIZE:
            img[y, right_x] = np.clip(asphalt + 0.24, 0.0, 1.0)

        # Dashed lane center markings
        if (y // 3) % 2 == 0:
            cx = IMG_SIZE // 2
            img[y, cx] = np.array([0.86, 0.86, 0.80], dtype=np.float32)
            if right_x - left_x >= 18:
                q1 = left_x + (right_x - left_x) // 3
                q2 = left_x + 2 * (right_x - left_x) // 3
                img[y, q1] = np.array([0.72, 0.72, 0.70], dtype=np.float32)
                img[y, q2] = np.array([0.72, 0.72, 0.70], dtype=np.float32)

    # Optional sky/horizon strip at top for angled street cameras
    if gen.random() < 0.25:
        horizon = int(gen.integers(2, 5))
        sky = np.array([gen.uniform(0.65, 0.88), gen.uniform(0.75, 0.92), gen.uniform(0.85, 0.98)], dtype=np.float32)
        img[:horizon, :] = sky

    # Subtle lighting shadow band across road
    if gen.random() < 0.45:
        sy = int(gen.integers(2, IMG_SIZE - 8))
        sh = int(gen.integers(3, 8))
        img[sy : sy + sh, :] *= gen.uniform(0.72, 0.90)

    # Place vehicles on road surface with realistic size & color variance
    car_palette = [
        (0.85, 0.24, 0.22),  # red car
        (0.22, 0.48, 0.84),  # blue car
        (0.90, 0.90, 0.90),  # white car
        (0.62, 0.66, 0.70),  # silver car
        (0.86, 0.66, 0.18),  # yellow taxi/bus
        (0.22, 0.56, 0.42),  # green bus
        (0.16, 0.18, 0.22),  # dark sedan
    ]

    slots: list[tuple[int, int]] = []
    start_y = 4 if gen.random() < 0.25 else 2
    for y in range(start_y, IMG_SIZE - 2, 3):
        t = y / (IMG_SIZE - 1)
        margin = int(round(top_margin * (1 - t) + bottom_margin * t)) + 1
        for x in range(margin, IMG_SIZE - margin - 1, 3):
            slots.append((y, x))

    gen.shuffle(slots)
    placed = 0
    for y0, x0 in slots:
        if placed >= count:
            break
        t = y0 / (IMG_SIZE - 1)
        kind_roll = gen.random()
        if kind_roll < 0.35 or count > 32:
            vh = 2 if t < 0.5 else 3
            vw = 2
        elif kind_roll < 0.85:
            vh = 3 if t < 0.5 else 4
            vw = 2 if t < 0.4 else 3
        else:
            vh = 4
            vw = 3

        y1 = min(IMG_SIZE - 1, y0 + vh)
        x1 = min(IMG_SIZE - 1, x0 + vw)
        color = np.array(car_palette[int(gen.integers(0, len(car_palette)))], dtype=np.float32)
        img[y0:y1, x0:x1] = color
        if y1 - y0 >= 3:
            img[y0 + 1, x0:x1] = color * 0.35
        if gen.random() < 0.65 and x1 > x0:
            img[y1 - 1, x0] = np.array([0.96, 0.85, 0.45], dtype=np.float32)
        placed += 1

    while placed < count:
        y0 = int(gen.integers(2, IMG_SIZE - 3))
        t = y0 / (IMG_SIZE - 1)
        margin = int(round(top_margin * (1 - t) + bottom_margin * t)) + 1
        x0 = int(gen.integers(margin, max(margin + 1, IMG_SIZE - margin - 2)))
        color = np.array(car_palette[int(gen.integers(0, len(car_palette)))], dtype=np.float32)
        img[y0 : y0 + 2, x0 : x0 + 2] = color
        placed += 1

    noise = gen.normal(0.0, 0.025, img.shape).astype(np.float32)
    return np.clip(img + noise, 0.0, 1.0)


def generate_dataset(num_samples: int = 240, seed: int = 42) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Create balanced synthetic training/validation dataset of road images."""
    gen = np.random.default_rng(seed)
    images = np.zeros((num_samples, 3, IMG_SIZE, IMG_SIZE), dtype=np.float32)
    y_cls = np.zeros(num_samples, dtype=np.int64)
    y_count = np.zeros(num_samples, dtype=np.float32)

    ranges = [(0, 18), (19, 31), (32, 50)]
    for i in range(num_samples):
        lo, hi = ranges[i % 3]
        cnt = int(gen.integers(lo, hi + 1))
        hwc = generate_traffic_image(cnt, rng=gen)
        images[i] = hwc.transpose(2, 0, 1)
        y_cls[i] = density_index_for_count(cnt)
        y_count[i] = float(cnt)

    perm = gen.permutation(num_samples)
    return images[perm], y_cls[perm], y_count[perm]


class TrafficCNN:
    """
    CNN built completely from scratch using NumPy.

    Architecture:
      Input (3, 32, 32)
      -> Conv2D(3 -> 8, 3x3, pad=1) -> ReLU -> MaxPool2D(2x2)   => (8, 16, 16)
      -> Conv2D(8 -> 16, 3x3, pad=1) -> ReLU -> MaxPool2D(2x2)  => (16, 8, 8)
      -> Flatten                                                => (1024,)
      -> Dense(1024 -> 32) -> ReLU                              => (32,)
      -> Head 1 (Classification): Dense(32 -> 3) + Softmax      => Thưa / Vừa / Đông
      -> Head 2 (Regression):     Dense(32 -> 1) + Sigmoid*50   => Estimated vehicles (0-50)
    """

    def __init__(self, seed: int = 42):
        rng = np.random.default_rng(seed)
        self.conv1 = Conv2D(3, 8, kernel_size=3, padding=1, rng=rng)
        self.relu1 = ReLU()
        self.pool1 = MaxPool2D(pool_size=2)
        self.conv2 = Conv2D(8, 16, kernel_size=3, padding=1, rng=rng)
        self.relu2 = ReLU()
        self.pool2 = MaxPool2D(pool_size=2)
        self.flatten = Flatten()
        self.fc1 = Dense(16 * 8 * 8, 32, rng=rng)
        self.relu3 = ReLU()
        self.dropout = Dropout(p=0.2, rng=rng)
        self.cls_head = Dense(32, 3, scale=np.sqrt(1.0 / 32), rng=rng)
        self.reg_head = Dense(32, 1, scale=np.sqrt(1.0 / 32), rng=rng)

        self.last_history: dict[str, Any] = {}

    def _named_param_layers(self) -> list[tuple[str, Conv2D | Dense]]:
        return [
            ("conv1", self.conv1),
            ("conv2", self.conv2),
            ("fc1", self.fc1),
            ("cls_head", self.cls_head),
            ("reg_head", self.reg_head),
        ]

    def param_count(self) -> int:
        return sum(layer.weights.size + layer.bias.size for _, layer in self._named_param_layers())

    def forward(
        self, x: np.ndarray, capture_maps: bool = False, training: bool = False
    ) -> tuple[np.ndarray, np.ndarray, dict[str, np.ndarray]]:
        c1 = self.conv1.forward(x)
        r1 = self.relu1.forward(c1)
        p1 = self.pool1.forward(r1)

        c2 = self.conv2.forward(p1)
        r2 = self.relu2.forward(c2)
        p2 = self.pool2.forward(r2)

        flat = self.flatten.forward(p2)
        h = self.dropout.forward(self.relu3.forward(self.fc1.forward(flat)), training=training)

        cls_logits = self.cls_head.forward(h)
        reg_raw = self.reg_head.forward(h)

        maps: dict[str, np.ndarray] = {}
        if capture_maps:
            maps["conv1"] = r1[0]
            maps["pool1"] = p1[0]
            maps["conv2"] = r2[0]
            maps["pool2"] = p2[0]
        return cls_logits, reg_raw, maps

    def backward(self, d_cls_logits: np.ndarray, d_reg_raw: np.ndarray) -> None:
        d_h = self.cls_head.backward(d_cls_logits) + self.reg_head.backward(d_reg_raw)
        d_flat = self.fc1.backward(self.relu3.backward(self.dropout.backward(d_h)))
        d_p2 = self.flatten.backward(d_flat)
        d_r2 = self.pool2.backward(d_p2)
        d_p1 = self.conv2.backward(self.relu2.backward(d_r2))
        d_r1 = self.pool1.backward(d_p1)
        self.conv1.backward(self.relu1.backward(d_r1))

    def _compute_losses_and_grads(
        self, x: np.ndarray, y_cls: np.ndarray, y_count: np.ndarray
    ) -> tuple[float, float, float, np.ndarray, np.ndarray]:
        n = x.shape[0]
        cls_logits, reg_raw, _ = self.forward(x, training=True)
        probs = softmax(cls_logits)
        cls_loss = float(-np.mean(np.log(probs[np.arange(n), y_cls] + 1e-8)))

        pred_norm = sigmoid(reg_raw)
        target_norm = (y_count / VEHICLE_MAX)[:, None]
        reg_loss = float(np.mean((pred_norm - target_norm) ** 2))
        total_loss = cls_loss + 4.0 * reg_loss

        acc = float(np.mean(np.argmax(probs, axis=1) == y_cls))
        mae = float(np.mean(np.abs(pred_norm * VEHICLE_MAX - y_count[:, None])))

        one_hot = np.zeros_like(probs)
        one_hot[np.arange(n), y_cls] = 1.0
        d_cls_logits = (probs - one_hot) / n

        d_pred_norm = 2.0 * (pred_norm - target_norm) / n
        d_reg_raw = 4.0 * d_pred_norm * pred_norm * (1.0 - pred_norm)
        return total_loss, acc, mae, d_cls_logits, d_reg_raw

    def evaluate_split(self, x: np.ndarray, y_cls: np.ndarray, y_count: np.ndarray) -> dict[str, Any]:
        cls_logits, reg_raw, _ = self.forward(x)
        probs = softmax(cls_logits)
        preds = np.argmax(probs, axis=1)
        n = x.shape[0]
        cls_loss = float(-np.mean(np.log(probs[np.arange(n), y_cls] + 1e-8)))
        pred_norm = sigmoid(reg_raw)
        target_norm = (y_count / VEHICLE_MAX)[:, None]
        reg_loss = float(np.mean((pred_norm - target_norm) ** 2))

        confusion = np.zeros((3, 3), dtype=int)
        for t, p in zip(y_cls, preds):
            confusion[int(t), int(p)] += 1

        return {
            "loss": round(cls_loss + 4.0 * reg_loss, 4),
            "accuracy": round(float(np.mean(preds == y_cls)), 4),
            "mae": round(float(np.mean(np.abs(pred_norm * VEHICLE_MAX - y_count[:, None]))), 2),
            "confusion_matrix": confusion.tolist(),
        }

    def train(
        self,
        epochs: int = 25,
        lr: float = 0.005,
        batch_size: int = 24,
        num_samples: int = 240,
        seed: int = 42,
    ) -> dict[str, Any]:
        t0 = time.perf_counter()
        self.__init__(seed=seed)

        x_all, y_cls_all, y_cnt_all = generate_dataset(num_samples=num_samples, seed=seed)
        split = max(1, int(0.8 * num_samples))
        x_train, x_val = x_all[:split], x_all[split:]
        y_cls_train, y_cls_val = y_cls_all[:split], y_cls_all[split:]
        y_cnt_train, y_cnt_val = y_cnt_all[:split], y_cnt_all[split:]

        # Adam state
        adam_state: dict[str, list[np.ndarray]] = {}
        for name, layer in self._named_param_layers():
            adam_state[name] = [
                np.zeros_like(layer.weights),
                np.zeros_like(layer.weights),
                np.zeros_like(layer.bias),
                np.zeros_like(layer.bias),
            ]

        beta1, beta2, eps = 0.9, 0.999, 1e-8
        step = 0
        rng = np.random.default_rng(seed + 1)

        history = {
            "epochs": [],
            "train_loss": [],
            "val_loss": [],
            "train_accuracy": [],
            "val_accuracy": [],
            "val_mae": [],
        }

        for epoch in range(1, epochs + 1):
            perm = rng.permutation(x_train.shape[0])
            x_shuf = x_train[perm]
            yc_shuf = y_cls_train[perm]
            yn_shuf = y_cnt_train[perm]

            batch_losses = []
            batch_accs = []
            for start in range(0, x_train.shape[0], batch_size):
                end = start + batch_size
                xb = x_shuf[start:end]
                ycb = yc_shuf[start:end]
                ynb = yn_shuf[start:end]

                loss, acc, _, d_cls, d_reg = self._compute_losses_and_grads(xb, ycb, ynb)
                self.backward(d_cls, d_reg)
                batch_losses.append(loss)
                batch_accs.append(acc)

                step += 1
                weight_decay = 1e-4
                for name, layer in self._named_param_layers():
                    mw, vw, mb, vb = adam_state[name]
                    grad_w = layer.d_weights + weight_decay * layer.weights
                    mw[:] = beta1 * mw + (1 - beta1) * grad_w
                    vw[:] = beta2 * vw + (1 - beta2) * (grad_w ** 2)
                    mb[:] = beta1 * mb + (1 - beta1) * layer.d_bias
                    vb[:] = beta2 * vb + (1 - beta2) * (layer.d_bias ** 2)

                    mw_hat = mw / (1 - beta1 ** step)
                    vw_hat = vw / (1 - beta2 ** step)
                    mb_hat = mb / (1 - beta1 ** step)
                    vb_hat = vb / (1 - beta2 ** step)

                    layer.weights -= lr * mw_hat / (np.sqrt(vw_hat) + eps)
                    layer.bias -= lr * mb_hat / (np.sqrt(vb_hat) + eps)

            val_metrics = self.evaluate_split(x_val, y_cls_val, y_cnt_val)
            history["epochs"].append(epoch)
            history["train_loss"].append(round(float(np.mean(batch_losses)), 4))
            history["val_loss"].append(val_metrics["loss"])
            history["train_accuracy"].append(round(float(np.mean(batch_accs)), 4))
            history["val_accuracy"].append(val_metrics["accuracy"])
            history["val_mae"].append(val_metrics["mae"])

        final_val = self.evaluate_split(x_val, y_cls_val, y_cnt_val)
        duration = round(time.perf_counter() - t0, 2)
        summary = {
            "history": history,
            "final": {
                "train_accuracy": history["train_accuracy"][-1],
                "val_accuracy": final_val["accuracy"],
                "val_loss": final_val["loss"],
                "val_mae": final_val["mae"],
                "confusion_matrix": final_val["confusion_matrix"],
                "labels": list(DENSITY_LABELS),
                "epochs": epochs,
                "learning_rate": lr,
                "num_samples": num_samples,
                "train_samples": int(x_train.shape[0]),
                "val_samples": int(x_val.shape[0]),
                "duration_seconds": duration,
                "param_count": self.param_count(),
            },
        }
        self.last_history = summary
        return summary

    def architecture_info(self) -> list[dict[str, Any]]:
        """Return layer-by-layer specification of the scratch NumPy CNN."""
        return [
            {"layer": "Input", "output_shape": "3 × 32 × 32", "params": 0, "detail": "Ảnh RGB chuẩn hóa [0, 1]"},
            {"layer": "Conv2D + ReLU (1)", "output_shape": "8 × 32 × 32", "params": int(self.conv1.weights.size + self.conv1.bias.size), "detail": "8 bộ lọc 3×3, padding=1"},
            {"layer": "MaxPool2D (1)", "output_shape": "8 × 16 × 16", "params": 0, "detail": "Cửa sổ 2×2, stride=2"},
            {"layer": "Conv2D + ReLU (2)", "output_shape": "16 × 16 × 16", "params": int(self.conv2.weights.size + self.conv2.bias.size), "detail": "16 bộ lọc 3×3, padding=1"},
            {"layer": "MaxPool2D (2)", "output_shape": "16 × 8 × 8", "params": 0, "detail": "Cửa sổ 2×2, stride=2"},
            {"layer": "Flatten", "output_shape": "1024", "params": 0, "detail": "Trải phẳng bản đồ đặc trưng"},
            {"layer": "Dense + ReLU + Dropout", "output_shape": "32", "params": int(self.fc1.weights.size + self.fc1.bias.size), "detail": "1024 → 32, Dropout p=0.2"},
            {"layer": "Head 1 (Softmax)", "output_shape": "3", "params": int(self.cls_head.weights.size + self.cls_head.bias.size), "detail": "Phân loại: Thưa / Vừa / Đông"},
            {"layer": "Head 2 (Sigmoid×50)", "output_shape": "1", "params": int(self.reg_head.weights.size + self.reg_head.bias.size), "detail": "Ước lượng số xe (0–50)"},
        ]

    def predict(self, image_hwc: np.ndarray, include_maps: bool = True) -> dict[str, Any]:
        """Predict traffic density class, probabilities, vehicle count and feature maps for a 32x32x3 image."""
        arr = np.asarray(image_hwc, dtype=np.float32)
        if arr.ndim == 2 and arr.shape == (IMG_SIZE, IMG_SIZE):
            arr = np.stack([arr, arr, arr], axis=-1)
        elif arr.ndim == 3 and arr.shape == (IMG_SIZE, IMG_SIZE, 4):
            arr = arr[:, :, :3]
        if arr.shape != (IMG_SIZE, IMG_SIZE, 3):
            raise ValueError(f"Ảnh đầu vào CNN phải có kích thước ({IMG_SIZE}, {IMG_SIZE}, 3).")
        if arr.max() > 1.0:
            arr = arr / 255.0
        arr = np.clip(arr, 0.0, 1.0)

        x_nchw = arr.transpose(2, 0, 1)[None, ...]
        cls_logits, reg_raw, maps = self.forward(x_nchw, capture_maps=include_maps, training=False)
        probs = softmax(cls_logits)[0]
        cls_idx = int(np.argmax(probs))
        est_raw = float(sigmoid(reg_raw)[0, 0] * VEHICLE_MAX)
        est_int = int(np.clip(round(est_raw), 0, VEHICLE_MAX))

        # Estimate realistic turn distribution for 3D intersection integration
        left = int(round(est_int * 0.14))
        right = int(round(est_int * 0.16))
        if left + right > est_int:
            right = max(0, est_int - left)
        straight = est_int - left - right

        def normalize_map(fm: np.ndarray) -> list[list[list[float]]]:
            out = []
            for ch in fm:
                mn, mx = float(ch.min()), float(ch.max())
                norm = (ch - mn) / (mx - mn + 1e-6) if mx > mn else np.zeros_like(ch)
                out.append(np.round(norm, 3).tolist())
            return out

        result: dict[str, Any] = {
            "predicted_class": DENSITY_LABELS[cls_idx],
            "class_index": cls_idx,
            "probabilities": {
                label: round(float(probs[i]), 4) for i, label in enumerate(DENSITY_LABELS)
            },
            "estimated_vehicles": est_int,
            "estimated_vehicles_raw": round(est_raw, 2),
            "estimated_turns": {
                "total": est_int,
                "left": left,
                "right": right,
                "straight": straight,
            },
            "input_image": np.round(arr, 3).tolist(),
        }
        if include_maps:
            result["feature_maps"] = {
                "conv1": normalize_map(maps["conv1"]),
                "conv2": normalize_map(maps["conv2"]),
            }
        return result

    def save_weights(self, path: Path = DEFAULT_WEIGHTS_PATH) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        payload: dict[str, Any] = {}
        for name, layer in self._named_param_layers():
            payload[f"{name}_w"] = layer.weights
            payload[f"{name}_b"] = layer.bias
        np.savez_compressed(path, **payload)

    def load_weights(self, path: Path = DEFAULT_WEIGHTS_PATH) -> bool:
        if not path.exists():
            return False
        data = np.load(path)
        for name, layer in self._named_param_layers():
            layer.weights = data[f"{name}_w"].astype(np.float32)
            layer.bias = data[f"{name}_b"].astype(np.float32)
        return True


_MODEL_INSTANCE: TrafficCNN | None = None


def get_cnn_model() -> TrafficCNN:
    """Return initialized TrafficCNN singleton (loads pre-trained weights or trains once)."""
    global _MODEL_INSTANCE
    if _MODEL_INSTANCE is None:
        model = TrafficCNN(seed=42)
        loaded = model.load_weights(DEFAULT_WEIGHTS_PATH)
        if not loaded:
            model.train(epochs=26, lr=0.005, batch_size=24, num_samples=300, seed=42)
            model.save_weights(DEFAULT_WEIGHTS_PATH)
        else:
            x_all, y_cls_all, y_cnt_all = generate_dataset(num_samples=300, seed=42)
            split = int(0.8 * 300)
            val_metrics = model.evaluate_split(x_all[split:], y_cls_all[split:], y_cnt_all[split:])
            model.last_history = {
                "history": None,
                "final": {
                    **val_metrics,
                    "labels": list(DENSITY_LABELS),
                    "param_count": model.param_count(),
                    "pretrained": True,
                },
            }
        _MODEL_INSTANCE = model
    return _MODEL_INSTANCE

import numpy as np
import pytest

from app import app
from cnn_traffic import (
    DENSITY_LABELS,
    IMG_SIZE,
    Conv2D,
    Dense,
    MaxPool2D,
    TrafficCNN,
    generate_traffic_image,
)


@pytest.fixture()
def client():
    app.config.update(TESTING=True)
    return app.test_client()


def test_conv2d_backward_matches_numerical_gradient():
    rng = np.random.default_rng(1)
    x = rng.normal(size=(2, 3, 6, 6))
    conv = Conv2D(3, 4, kernel_size=3, padding=1, rng=rng)
    conv.weights = conv.weights.astype(np.float64)
    conv.bias = conv.bias.astype(np.float64)
    d_out = rng.normal(size=(2, 4, 6, 6))

    conv.forward(x)
    dx = conv.backward(d_out)

    eps = 1e-6
    num_dx = np.zeros_like(x)
    for idx in np.ndindex(x.shape):
        xp, xm = x.copy(), x.copy()
        xp[idx] += eps
        xm[idx] -= eps
        num_dx[idx] = np.sum((conv.forward(xp) - conv.forward(xm)) * d_out) / (2 * eps)

    assert np.max(np.abs(dx - num_dx)) < 1e-7


def test_maxpool2d_backward_matches_numerical_gradient():
    rng = np.random.default_rng(2)
    x = rng.normal(size=(2, 3, 6, 6))
    pool = MaxPool2D(2)
    out = pool.forward(x)
    d_out = rng.normal(size=out.shape)
    dx = pool.backward(d_out)

    eps = 1e-6
    num_dx = np.zeros_like(x)
    for idx in np.ndindex(x.shape):
        xp, xm = x.copy(), x.copy()
        xp[idx] += eps
        xm[idx] -= eps
        num_dx[idx] = np.sum((pool.forward(xp) - pool.forward(xm)) * d_out) / (2 * eps)

    assert np.max(np.abs(dx - num_dx)) < 1e-8


def test_dense_backward_matches_numerical_gradient():
    rng = np.random.default_rng(3)
    x = rng.normal(size=(3, 5))
    dense = Dense(5, 4, rng=rng)
    dense.weights = dense.weights.astype(np.float64)
    dense.bias = dense.bias.astype(np.float64)
    out = dense.forward(x)
    d_out = rng.normal(size=out.shape)
    dx = dense.backward(d_out)

    eps = 1e-6
    num_dx = np.zeros_like(x)
    for idx in np.ndindex(x.shape):
        xp, xm = x.copy(), x.copy()
        xp[idx] += eps
        xm[idx] -= eps
        num_dx[idx] = np.sum((dense.forward(xp) - dense.forward(xm)) * d_out) / (2 * eps)

    assert np.max(np.abs(dx - num_dx)) < 1e-8


def test_cnn_trains_and_predicts_valid_outputs():
    model = TrafficCNN(seed=7)
    summary = model.train(epochs=8, lr=0.006, batch_size=24, num_samples=90, seed=7)
    assert summary["history"]["train_loss"][-1] < summary["history"]["train_loss"][0]
    assert summary["final"]["val_accuracy"] >= 0.55

    img = generate_traffic_image(42, rng=np.random.default_rng(99))
    pred = model.predict(img, include_maps=True)
    assert pred["predicted_class"] in DENSITY_LABELS
    assert abs(sum(pred["probabilities"].values()) - 1.0) < 0.01
    assert 0 <= pred["estimated_vehicles"] <= 50
    assert len(pred["feature_maps"]["conv1"]) == 8
    assert len(pred["feature_maps"]["conv1"][0]) == IMG_SIZE
    assert len(pred["feature_maps"]["conv2"]) == 16
    assert len(pred["feature_maps"]["conv2"][0]) == IMG_SIZE // 2


def test_cnn_api_endpoints(client):
    status_res = client.get("/api/cnn/status")
    assert status_res.status_code == 200
    status_data = status_res.get_json()
    assert status_data["param_count"] > 0
    assert len(status_data["architecture"]) == 9

    sample_res = client.post("/api/cnn/sample", json={"mode": "single", "vehicle_count": 35, "seed": 11})
    assert sample_res.status_code == 200
    sample_data = sample_res.get_json()
    assert sample_data["true_vehicles"] == 35
    assert "feature_maps" in sample_data

    pred_res = client.post("/api/cnn/predict", json={"image": sample_data["input_image"]})
    assert pred_res.status_code == 200
    assert pred_res.get_json()["predicted_class"] in DENSITY_LABELS

    inter_img_res = client.post("/api/cnn/predict-intersection", json={
        "images": {
            "north": sample_data["input_image"],
            "south": sample_data["input_image"],
            "east": sample_data["input_image"],
            "west": sample_data["input_image"],
        },
        "evaluate": True,
    })
    assert inter_img_res.status_code == 200
    inter_data = inter_img_res.get_json()
    assert "intersection" in inter_data
    assert "comparison" in inter_data["intersection"]


def test_cnn_api_rejects_invalid_inputs(client):
    assert client.post("/api/cnn/predict", json={}).status_code == 400
    assert client.post("/api/cnn/predict", json={"image": [[0, 1]]}).status_code == 400
    assert client.post("/api/cnn/train", json={"epochs": 999}).status_code == 400
    assert client.post("/api/cnn/sample", json={"vehicle_count": 99}).status_code == 400

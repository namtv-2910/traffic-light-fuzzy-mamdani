import pytest

from app import app


@pytest.fixture()
def client():
    app.config.update(TESTING=True)
    return app.test_client()


@pytest.mark.parametrize("payload", [
    {"current": -1, "crossing": 20},
    {"current": 51, "crossing": 20},
    {"current": "abc", "crossing": 20},
    {"current": "", "crossing": 20},
    {"current": True, "crossing": 20},
    {"current": 20},
])
def test_rejects_invalid_inputs(client, payload):
    response = client.post("/api/calculate", json=payload)
    assert response.status_code == 400
    assert response.get_json()["error"]


@pytest.mark.parametrize("current,crossing", [
    (0, 0),
    (50, 50),
    (25, 25),
    (20, 35),
])
def test_valid_inputs_return_bounded_result(client, current, crossing):
    response = client.post("/api/calculate", json={"current": current, "crossing": crossing})
    assert response.status_code == 200
    data = response.get_json()
    assert 10 <= data["green_seconds"] <= 120
    assert data["label"] == "Gợi ý mô phỏng"
    assert data["active_memberships"]["current"]
    assert data["fired_rules"]


def test_intersection_returns_two_vehicle_phases_and_preserves_turn_counts(client):
    response = client.post("/api/intersection", json={
        "vehicles": {
            "north": {"total": 40, "left": 5, "right": 10},
            "south": {"total": 30, "left": 2, "right": 3},
            "east": {"total": 10, "left": 1, "right": 2},
            "west": {"total": 20, "left": 4, "right": 6},
        },
    })
    assert response.status_code == 200
    data = response.get_json()
    assert [phase["id"] for phase in data["phases"]] == [
        "north_south", "east_west"
    ]
    assert all(10 <= phase["seconds"] <= 120 for phase in data["phases"])
    assert data["vehicle_demand"] == {"north_south": 35, "east_west": 15}
    assert data["inputs"]["vehicles"]["north"] == {
        "total": 40, "left": 5, "right": 10, "straight": 25
    }
    assert data["inputs"]["vehicles"]["west"] == {
        "total": 20, "left": 4, "right": 6, "straight": 10
    }


@pytest.mark.parametrize("payload", [
    {},
    {"vehicles": {"north": {"total": 51, "left": 0, "right": 0}}},
    {"vehicles": {
        "north": {"total": 5, "left": 4, "right": 2},
        "south": {"total": 0, "left": 0, "right": 0},
        "east": {"total": 0, "left": 0, "right": 0},
        "west": {"total": 0, "left": 0, "right": 0},
    }},
    {"vehicles": {
        "north": {"total": 5.5, "left": 0, "right": 0},
        "south": {"total": 0, "left": 0, "right": 0},
        "east": {"total": 0, "left": 0, "right": 0},
        "west": {"total": 0, "left": 0, "right": 0},
    }},
])
def test_intersection_rejects_invalid_counts(client, payload):
    response = client.post("/api/intersection", json=payload)
    assert response.status_code == 400

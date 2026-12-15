from datetime import date

from conftest import make_key, signup


def test_stats_counts_chats_tokens_models_and_streak(client):
    signup(client)
    cid = client.post("/api/conversations").json()["id"]
    with client.stream("POST", f"/api/conversations/{cid}/messages", json={"content": "hello"}) as r:
        r.read()
    key = make_key(client)
    r = client.post("/v1/chat/completions", headers={"Authorization": f"Bearer {key}"},
                    json={"model": "synapse-2", "messages": [{"role": "user", "content": "hi"}]})
    assert r.status_code == 200
    assert "_served_model" not in r.json()

    s = client.get("/api/stats?tz=180").json()
    t = s["totals"]
    assert t["requests"] >= 2 and t["web_tokens"] > 0 and t["api_tokens"] > 0
    assert t["chats"] == 1 and t["messages_sent"] == 1 and t["answers"] == 1
    assert s["current_streak"] == 1 and s["longest_streak"] == 1 and s["days_active"] == 1
    assert len(s["heatmap"]) == 371 and s["heatmap"][-1]["tokens"] > 0
    assert sum(s["hours"]) == t["requests"] and len(s["weekdays"]) == 7
    assert s["longest_chat"]["id"] == cid
    # a normal user sees the public model name, never the real one
    assert [m["model"] for m in s["models"]] == ["synapse-2"]


def test_admin_sees_real_model_names(client):
    client.post("/api/auth/login", json={"email": "admin@example.com", "password": "adminpass123"})
    cid = client.post("/api/conversations").json()["id"]
    with client.stream("POST", f"/api/conversations/{cid}/messages", json={"content": "hello"}) as r:
        r.read()
    s = client.get("/api/stats").json()
    assert [m["model"] for m in s["models"]] == ["inkling-2-mini"]


def test_streaks():
    from app.routers.stats import streaks
    d = lambda n: date(2026, 12, n)  # noqa: E731
    assert streaks({d(1), d(2), d(3), d(10), d(11)}, d(12)) == (2, 3)  # yesterday counts
    assert streaks({d(1), d(2)}, d(12)) == (0, 2)
    assert streaks(set(), d(12)) == (0, 0)

"""Black-box checks on a local Lab instance. Creates a persistent synthetic invoice example."""

import json, os, time, uuid, urllib.request as http, urllib.error as err

base = os.getenv("LAB_URL", "http://127.0.0.1:30104") + "/api/v1/"


def api(path, payload=None, key=None, status=None, method=None):
    data = json.dumps(payload).encode() if payload is not None else None
    req = http.Request(
        base + path,
        data,
        method=method,
        headers={
            "Content-Type": "application/json",
            "Idempotency-Key": key or uuid.uuid4().hex,
        },
    )
    try:
        with http.urlopen(req, timeout=60) as r:
            assert not status or status == r.status
            return json.load(r)
    except err.HTTPError as e:
        body = e.read()
        if e.code != status:
            raise AssertionError((path, e.code, body.decode())) from e


def wait(task):
    for _ in range(600):
        t = api(f"tasks/{task}")
        if t["state"] == "ready":
            assert t["done"] == t["total"]
            return t
        assert t["state"] in ["queued", "running"], t
        time.sleep(0.3)
    raise TimeoutError(task)


def example():
    key = uuid.uuid4().hex
    body = dict(
        name="数电发票 · 同源检索验证", domain="财务", category="发票", count=12, seed=0
    )
    v = api("record-versions", body, key)["version"]
    assert api("record-versions", body, key)["version"] == v
    api("record-versions", dict(body, count=15), key, 409)
    api("record-versions", dict(body, category="部署手册"), status=422)
    root = f"record-versions/{v}/"
    api(root + "suites", {}, status=409)
    api(root.rstrip("/"), {"revision": 1, "frozen": True}, method="PATCH")
    api(root + "suites", {"formats": ["docx"]}, status=422)
    q = api(root + "suites", {})
    assert q["count"] == 96
    suite = q["suite"]
    tasks = api(
        root + "renders",
        dict(
            formats=["md", "xlsx", "pdf", "docx", "jpg"],
            mode="paired",
            template_version="invoice-v1",
        ),
    )["task_ids"]
    print(v, suite, tasks, flush=True)
    pubs = []
    for task in tasks:
        t = wait(task)
        print(task, t["result"], flush=True)
        if t["params"]["formats"] == ["jpg"]:
            assert t["result"]["checked"] == 0
            api(f"suites/{suite}/bindings", dict(snapshot_ids=[task]), status=422)
            continue
        b = api(f"suites/{suite}/bindings", dict(snapshot_ids=[task]))["bindings"][0]
        assert b["eligible"] == 96
        pid = api("publications", dict(binding=b["binding"], target="本地文档索引"))[
            "task_ids"
        ][0]
        pubs.append(pid)
    for pid in pubs:
        wait(pid)
    hits = api(
        "searches",
        dict(publication=pubs[0], query="26000000000000000002 的税率", top_k=3),
    )
    assert hits["hits"][0]["seq"] == 2, hits
    p = api(
        "plans",
        dict(baseline=pubs[0], candidate=pubs[1], k_a=3, k_b=3, repeat=1, limit=96),
    )
    run = api("runs", dict(hash=p["hash"]))["task_ids"][0]
    r = wait(run)
    print("run", run, r["result"]["arms"][0]["recall"])
    assert r["result"]["arms"][0]["matched"] == 96
    assert len(api(f"runs/{run}/diff?limit=50")["items"]) == 50


if __name__ == "__main__":
    example()

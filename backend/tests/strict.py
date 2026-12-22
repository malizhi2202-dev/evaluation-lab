"""End-to-end assertions against the private stack launched by strict.sh."""

import glob
import json
import os
import sys
import time
from pathlib import Path
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

base = os.environ["LAB_URL"]

work = Path(os.environ["LAB_HOME"])
assert work.name.startswith("ui.") and base != "http://127.0.0.1:30004"
routes = [
    "home",
    "runtimes",
    "skills",
    "mcp",
    "adapters",
    "plans",
    "tasks",
    "datasets",
    "agents",
    "registry",
    "gateway",
    "knowledge",
    "memory",
    "overview",
    "results",
    "regression",
    "corpus",
    "experiment",
    "automation",
    "jobs",
    "health",
]


def state():
    with urlopen(base + "/api/v1/workspace") as r:
        return json.load(r)


def go(route):
    page.goto(base + "/#" + route)
    page.wait_for_selector("article h1")
    expect(page.locator("aside [aria-current]")).to_have_attribute(
        "href", "#" + route.split("?")[0]
    )


def button(name):
    return page.get_by_role("button", name=name, exact=True).first


def click(name):
    button(name).click()


def see(text):
    expect(page.locator("article")).to_contain_text(text)


def select(label, value):
    page.get_by_label(label).first.select_option(str(value))


def fill(name, text):
    page.locator('[name="' + name + '"]').fill(text)


def run():
    if sys.argv[1] == "empty":
        assert not state()["versions"]
        page.goto(base)
        expect(page.locator("aside [aria-current]")).to_have_attribute("href", "#home")
        expect(page.locator("aside .navgroup a")).to_have_count(len(routes))
        for route in routes:
            page.locator(f'aside a[href="#{route}"]').last.click()
            expect(page.locator("aside [aria-current]")).to_have_attribute(
                "href", "#" + route
            )
            expect(page.locator("article h1")).not_to_be_empty()
            if route == "experiment":
                expect(page.locator('article a[href^="#create-agent"]')).to_have_count(
                    0
                )
                expect(page.locator('article a[href="#agents"]')).to_have_count(1)
            assert "undefined" not in page.locator("article").inner_text()
        page.route(
            "**/api/v1/workspace",
            lambda route: route.fulfill(status=503, body="offline"),
        )
        page.reload()
        expect(page.get_by_role("alert")).to_be_visible()
        page.unroute("**/api/v1/workspace")
        click("重新连接")
        see("关联实验")
        print("PASS empty pages and recovery")
    else:
        full()


def browser():
    global page
    with sync_playwright() as pw:
        binary = os.getenv("CHROMIUM") or next(
            iter(
                glob.glob(
                    os.path.expanduser(
                        "~/.cache/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell"
                    )
                )
            ),
            None,
        )
        b = pw.chromium.launch(executable_path=binary)
        page = b.new_page(viewport={"width": 1440, "height": 1000})
        page.set_default_timeout(5500)
        page.on("dialog", lambda d: d.accept())
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on(
            "response",
            lambda r: (
                errors.append((r.status, r.url))
                if r.status >= 400 and sys.argv[1] == "full"
                else None
            ),
        )
        try:
            run()
            assert not errors, errors
        except Exception:
            print(page.url, errors, page.locator("body").inner_text()[-500:])
            page.screenshot(path=work / "failure.png")
            raise
        finally:
            b.close()


if sys.argv[1] == "empty":
    browser()
    sys.exit()


def tab(label):
    click(label)
    expect(button(label)).to_have_attribute("aria-pressed", "true")


def link(label):
    page.get_by_role("link", name=label, exact=True).first.click()


def detail(path):
    with urlopen(base + "/api/v1/" + path) as response:
        return json.load(response)


def read(path):
    with urlopen(base + "/api/v1/" + path) as response:
        return json.load(response)["items"]


def check_connections(pub):
    go("registry")
    for name in ["知识库", "记忆库", "全部"]:
        tab(name)
    select("组件与接入方式", "goweb")
    fill("name", "未授权知识库")
    fill("url", "http://127.0.0.1:1")
    click("保存连接")
    assert page.locator("[name=repo]").evaluate("e=>!e.validity.valid")
    fill("repo", "2")
    fill("kb", "3")
    click("保存连接")
    see("待授权")
    expect(
        page.locator("tr").filter(has_text="未授权知识库").get_by_role("button")
    ).to_be_disabled()
    page.reload()
    see("未授权知识库")
    click("检测连接")
    see("检测通过")
    print("PASS registry")
    go("runtimes")
    with page.expect_response("**/api/v1/runtimes") as scan:
        click("重新发现")
    assert scan.value.ok
    expect(page.locator("article")).not_to_contain_text("导入部署清单")
    print("PASS runtimes")
    expect(page.locator("body")).not_to_contain_text("模型服务")
    cli = work / "new-cli"
    cli.write_text("#!/bin/sh")
    cli.chmod(0o700)
    click("重新发现")
    see("~/new-cli")
    cli.unlink()
    click("重新发现")
    expect(page.locator("article")).not_to_contain_text("~/new-cli")
    for endpoint, body in [
        (
            "connections",
            [
                {
                    "name": "误入组件的服务",
                    "kind": "runtime",
                    "url": "http://localhost",
                    "models": ["qa-test"],
                }
            ],
        ),
        (
            "agents",
            {
                "name": "test",
                "instructions": "test",
                "runtime": "codex",
                "model": "bad",
            },
        ),
        ("agents", {"name": "test", "instructions": "test", "runtime": "/bin/sh"}),
        ("models", [{"name": "误入运行时的库", "kind": "memory"}]),
        ("connection-checks", {"target": "QA运行时"}),
        ("models/probe", {"target": "本地文档索引"}),
    ]:
        response = page.request.post(
            base + "/api/v1/" + endpoint,
            data=body,
            headers={"Idempotency-Key": "type-check-" + endpoint},
        )
        assert response.status in (422, 404), (endpoint, response.text())
    current = state()
    assert len(current["targets"]) == 3 and "models" not in current
    row = page.get_by_role("row").filter(has_text="Codex")
    expect(row).to_contain_text("qa-test")
    row.get_by_role("link", name="创建 Agent").click()
    expect(page.get_by_role("combobox", name="运行时", exact=True)).to_have_value(
        "codex"
    )
    fill("description", "财务助手")
    fill("starters", "请查询发票")
    click("保存 Agent 版本")
    assert page.locator("[name=name]").evaluate("e=>!e.validity.valid")
    fill("name", "QA助手")
    page.locator('[name=resources][value="本地文档索引"]').check()
    page.locator('[name=resources][value="本地用户记忆"]').check()
    page.locator("[name=skills]").first.check()
    with page.expect_response("**/api/v1/agents") as created:
        click("保存 Agent 版本")
    assert (
        created.value.status == 201
        and created.value.headers["location"] == "/api/v1/agents/1"
    )
    see("QA助手 · V1")
    link("编辑或复制")
    expect(page.locator("[name=resources]:checked")).to_have_count(2)
    fill("name", "QA助手修订")
    click("保存 Agent 版本")
    see("QA助手修订 · V2")
    page.reload()
    select("运行时筛选", "codex")
    see("QA助手 · V1")
    assert len(state()["agents"]) == 2 and all(
        a["config"]["starters"] == "请查询发票" for a in state()["agents"]
    )
    assert len(read("agents")) == 2
    assert detail("agents/1")["config"]["name"] == "QA助手"
    assert page.request.get(base + "/api/v1/agents/999999").status == 404
    assert page.request.delete(base + "/api/v1/agents/1").status == 405
    assert page.request.post(base + "/api/v1/plans/compile", data={}).status == 405
    assert page.request.get(base + "/api/v1/unknown").status == 404
    assert (
        page.request.patch(
            base + "/api/v1/tasks/999999", data={"state": "queued"}
        ).status
        == 404
    )
    assert (
        page.request.patch(base + "/api/v1/tasks/1", data={"state": "ready"}).status
        == 422
    )
    assert detail("agents?limit=1")["next"] == 1
    assert detail("agents?limit=1&offset=1")["items"][0]["id"] == 1
    assert detail("publications/3")["kind"] == "publish"
    assert detail("snapshots/2")["kind"] == "render"
    print("PASS agents and resource routes")


def check_run():
    link("用于评测")
    see("QA助手修订")
    page.get_by_label("实验名称").fill("严格验证")
    select("发布版本与题集", 4)
    select("抽样方式", "random")
    fill_seed = page.get_by_label("随机种子")
    fill_seed.fill("79")
    link("记忆库")
    link("Agent")
    expect(page.get_by_label("随机种子")).to_have_value("79")
    select("抽样方式", "ordered")
    expect(page.get_by_label("实验名称")).to_have_value("严格验证")
    print("PASS experiment")
    select("重复次数", 2)
    select("题量上限", 10)
    select("B · Top K", 1)
    click("核对评测计划 →")
    dialog = page.locator("dialog[open]")
    expect(dialog).to_contain_text("40")
    expect(dialog).to_contain_text("可能产生费用")
    click("启动评测")
    see("渲染、发布与评测")
    click("取消")
    expect(button("重试")).to_be_visible(timeout=12000)
    click("重试")
    expect(button("重试")).not_to_be_visible()
    expect(page.locator("tbody tr").first).to_contain_text("已完成", timeout=20000)
    t = state()["tasks"][0]
    assert t["state"] == "ready" and t["done"] == 40, t
    a, b = t["result"]["arms"]
    assert a["correct"]["mean"] == 0 and b["correct"]["mean"] == 1, (a, b)
    assert a["tokens"]["mean"] == 13 and b["tokens"]["mean"] == 23
    print("PASS automation")
    click("详情")
    expect(dialog).to_contain_text("已取消")
    page.keyboard.press("Escape")
    go("jobs")
    link("复制方案")
    expect(page.get_by_label("重复次数")).to_have_value("2")
    expect(page.get_by_label("B · Top K")).to_have_value("1")
    print("PASS jobs")
    return t


def full():
    assert len(state()["versions"]) == 2
    (work / "answers.json").write_text(
        json.dumps(
            {
                item["prompt"]: item["answer"]
                for item in read("suites/1/questions?limit=30")
            }
        )
    )
    pub = next(
        t["id"]
        for t in state()["tasks"]
        if t["kind"] == "publish" and t["version"] == 1
    )
    for route, content in [
        ("mcp", "https://example.org/mcp"),
        ("skills", "只回答数值"),
    ]:
        go(route)
        fill("name", "QA-" + route)
        fill("content", content)
        click("保存")
        see("QA-" + route)
        print("PASS", route)
    check_connections(pub)
    t = check_run()
    reports(t)
    datasets()
    cross_publish()


def reports(t):
    rid = t["id"]
    go("home")
    see("严格验证")
    tab("#5 · 开发知识检索")
    see("知识库检索对比")
    tab(f"#{rid} · Agent")
    link("看完整对比报告 →")
    see("准确率")
    assert page.url.endswith("run=" + str(rid))
    print("PASS home")
    rows = read(f"runs/{rid}/diff?limit=100")
    assert len(rows) == 20
    for i, summary in enumerate(t["result"]["arms"]):
        for metric in ["ms", "tokens", "correct"]:
            values = sorted(row["arms"][i][metric] for row in rows)
            assert abs(sum(values) / len(values) - summary[metric]["mean"]) < 0.0001
            for pct in (50, 95, 99):
                assert (
                    abs(
                        summary[metric][f"p{pct}"]
                        - values[(pct * len(values) - 1) // 100]
                    )
                    < 0.0001
                )
    expect(page.locator(".chart svg")).to_have_count(3)
    select("环节单位", "Token")
    select("分布指标", "tokens")
    tab("环节拆解")
    see("模型推理")
    tab("方案配置")
    see("QA助手修订")
    tab("样本差异")
    page.reload()
    expect(button("样本差异")).to_have_attribute("aria-pressed", "true")
    select("质量变化", "退化")
    see("当前筛选没有样本")
    select("质量变化", "改善")
    expect(page.get_by_role("button", name="链路详情")).to_have_count(20)
    select("横轴", "按实验顺序")
    see("同题集历史实验均值")
    tab("指标明细")
    see("P95")
    go("overview?run=999999")
    see("指定实验不存在")
    print("PASS overview")
    go("results")
    see("平均每题的调用过程")
    go("datasets")
    tab("问答集对比")
    see("按问答集查看每次实验")
    tab("跨数据集对比")
    see("跨数据集均值")
    expect(page.locator("tbody tr")).to_have_count(1)
    print("PASS datasets")
    go("results")
    tab("单题追踪")
    click("链路详情")
    expect(page.locator("dialog")).to_contain_text(rows[0]["arms"][0]["gold"])
    click("关闭")
    page.locator(".filters select").first.select_option("5")
    see("逐题链路")
    print("PASS results")
    go("regression")
    select("准确率或召回率", 5)
    select("耗时 P95", 30)
    page.reload()
    expect(page.get_by_label("准确率或召回率")).to_have_value("5")
    expect(page.get_by_label("耗时 P95")).to_have_value("30")
    tab("记忆库")
    select("数据集范围", 2)
    expect(page.get_by_label("重点对比")).to_have_value("10")
    select("检查结果", "告警")
    select("检查结果", "全部")
    link("只看退化题")
    expect(page.get_by_label("质量变化")).to_have_value("退化")
    print("PASS regression")
    go("health")
    tab("运行时")
    see("codex")
    see("100.00%")
    expect(page.locator("tbody tr")).to_have_count(2)
    tab("知识库")
    select("选择实例", "未授权知识库")
    expect(button("检测连接")).to_be_disabled()
    print("PASS health")


def datasets():
    go("corpus?view=records&version=1")
    click("查看字段")
    expect(page.locator("dialog")).to_contain_text("业务编号")
    click("关闭")
    tab("问答测试集")
    see("客服记忆")
    select("来源数据集", 1)
    expect(page.locator("tbody tr")).to_have_count(1)
    link("查看问答")
    expect(page.get_by_label("题集版本")).to_have_value("1")
    tab("全部数据集")
    see("客服记忆")
    tab("多格式文档库")
    click("财务")
    see("发票")
    click("开发")
    expect(page.locator("article")).not_to_contain_text("发票")
    select("文件格式", "md")
    click("字段位置")
    expect(page.locator("dialog")).to_contain_text("文档位置")
    click("关闭")
    url = page.get_by_role("link", name="查看原件 ↗").first.get_attribute("href")
    first = read("suites/1/questions?limit=1")[0]
    assert first["record_id"] in urlopen(base + url).read().decode()
    tab("问答生成 Agent")
    see(first["prompt"])
    tab("同源格式对比")
    click("核验并绑定")
    expect(page.locator(".toast")).to_contain_text("请选择文档快照")
    print("PASS corpus")
    go("gateway")
    go("adapters")
    see("POST /write")
    print("PASS adapters")
    go("gateway")
    tab("检索调试")
    pubs = state()["tasks"]
    pid = next(t["id"] for t in pubs if t["version"] == 1 and t["kind"] == "publish")
    select("发布版本", pid)
    fill("query", first["record_id"])
    fill("k", "1")
    click("查询证据")
    see("命中 1 条")
    see(first["record_id"])
    tab("批量写入")
    see("本地用户记忆")
    print("PASS gateway")
    for version, route in enumerate(["knowledge", "memory"], 1):
        go(route)
        question = read(f"suites/{version}/questions?limit=1")[0]
        tab("单次检索")
        fill("q", question["record_id"])
        fill("k", "1")
        if version == 2:
            click("运行单次检索")
            assert page.locator("[name=user]").evaluate("e=>!e.validity.valid")
            fill("user", "user-90001")
        click("运行单次检索")
        see("1 条命中")
        expect(page.locator("details pre")).to_contain_text(question["record_id"])
        if version == 2:
            fill("user", "nonexistent")
            click("运行单次检索")
            see("0 条命中")
            expect(page.locator("details")).to_have_count(0)
        tab("批量对比")
        select("A · Top K", 1)
        select("B · Top K", 5)
        with page.expect_response("**/plans") as preview:
            click("核对评测计划 →")
        plan = preview.value.json()["plan"]
        assert [a["k"] for a in plan["arms"]] == [1, 5]
        assert plan["suite"] == version
        click("关闭")
        tab("历史报告")
        click("查看本次结果")
        tab("逐题核对")
        see(question["prompt"])
        tab("趋势与告警")
        see("指标趋势")
        tab("质量与耗时")
        see("精确率")
        print("PASS", route)


def cross_publish():
    import uuid

    def post(endpoint, data, status=None):
        r = page.request.post(
            base + "/api/v1/" + endpoint,
            data=data,
            headers={"Idempotency-Key": str(uuid.uuid4())},
        )
        if status:
            assert r.status == status, r.text()
        else:
            assert r.ok, r.text()
        return r.json()

    def wait(task_id):
        for _ in range(400):
            item = detail(f"tasks/{task_id}")
            if item["state"] == "ready":
                return item
            assert item["state"] in ("queued", "running"), item
            time.sleep(0.15)
        raise AssertionError("timeout")

    new = []
    for version, target, user in [
        (1, "本地用户记忆", "user-1"),
        (2, "本地文档索引", ""),
    ]:
        source = next(
            t
            for t in state()["tasks"]
            if t["kind"] == "publish" and t["version"] == version
        )
        new_id = post(
            "publications",
            {"binding": source["params"]["binding"], "target": target},
        )["task_ids"][0]
        wait(new_id)
        query = read(f"suites/{version}/questions?limit=1")[0]["record_id"]
        req = {"publication": new_id, "query": query, "top_k": 1, "subject": user}
        assert post("searches", req)["hits"][0]["seq"] == 1
        if user:
            assert not post("searches", {**req, "subject": "nobody"})["hits"]
        new.append((source["id"], new_id))
    print("PASS cross-domain publishing and isolation")
    first, second = new[0]
    plan = {
        "name": "联合检索",
        "baseline": first,
        "candidate": first,
        "k_a": 1,
        "k_b": 1,
        "limit": 3,
        "repeat": 1,
        "agent": 2,
        "baseline_agent": 1,
        "additional": [second],
    }
    post("plans", {**plan, "additional": [new[1][1]]}, 422)
    compiled = post("plans", plan)
    assert compiled["plan"]["agent"]["skill_text"] == "只回答数值"
    assert detail("plans/" + compiled["hash"])["params"] == compiled["plan"]
    t = wait(post("runs", {"hash": compiled["hash"]}, 202)["task_ids"][0])
    assert detail(f"runs/{t['id']}/report") == t["result"]
    assert page.request.get(base + "/api/v1/runs/2").status == 404
    for arm in t["result"]["arms"]:
        assert arm["correct"]["mean"] == 1 and arm["matched"] == 3
    post(
        "plans",
        {
            **plan,
            "candidate": second,
            "additional": [],
            "agent": None,
            "baseline_agent": None,
        },
        422,
    )
    post(
        "plans",
        {**plan, "baseline": new[1][0], "candidate": new[1][0], "additional": []},
    )
    print("PASS two agents, multiple stores, reusable bindings")
    go("plans")
    click("核对评测计划 →")
    click("保存并设置调度")
    see("调度已保存方案")
    page.locator("input[type=datetime-local]").fill("2099-01-01T12:00")
    click("预约执行")
    see("预约")
    queued = state()["tasks"][0]
    assert queued["scheduled_at"] and queued["state"] == "queued"
    click("取消")
    expect(page.locator("tbody tr").first).to_contain_text("已取消")
    saved = state()["plans"][0]
    pending = post(
        "runs", {"hash": saved["hash"], "scheduled_at": int(time.time() * 1000) + 2200}
    )["task_ids"][0]
    time.sleep(0.45)
    assert detail(f"tasks/{pending}")["state"] == "queued"
    assert wait(pending)["state"] == "ready"
    bookmark = "plans/" + saved["hash"] + "/bookmark"
    assert detail(bookmark)["hash"] == saved["hash"]
    assert page.request.put(base + "/api/v1/" + bookmark, data={}).status == 200
    print("PASS plans, scheduled run and cancellation")
    go("plans?template=" + saved["hash"])
    expect(page.get_by_label("方案来源")).to_have_value(saved["hash"])
    sample = {
        "baseline": 8,
        "candidate": 9,
        "k_a": 1,
        "k_b": 5,
        "limit": 5,
        "repeat": 2,
    }
    scope = {
        "metric": "precision",
        "minimum": 95,
        "seed": 33,
        "angle": "date",
        "subject": "user-90001",
    }
    plan = post("plans", {**sample, "policy": scope})
    assert plan["plan"]["count"] == 1
    post("plans", {**sample, "policy": {**scope, "subject": "nobody"}}, 422)
    post("plans", {**sample, "policy": {"metric": "correct"}}, 422)
    post("plans", {**sample, "policy": {"min_pairs": 101}}, 422)
    result = wait(post("runs", {"hash": plan["hash"]})["task_ids"][0])
    assert not result["result"]["acceptance"]["passed"]
    rows = read(f"runs/{result['id']}/diff")
    assert len(rows) == 2 and all(
        r["seq"] == 1 and r["arms"][1]["qid"].endswith("/date") for r in rows
    )
    go("overview?run=" + str(result["id"]))
    see("验收未通过")
    link("链路追踪 →")
    expect(page.get_by_role("combobox", name="实验", exact=True)).to_have_value(
        str(result["id"])
    )

    def sample_keys(seed):
        h = post("plans", {**sample, "policy": {"seed": seed}})["hash"]
        t = wait(post("runs", {"hash": h})["task_ids"][0])
        return [(r["seq"], r["pos"]) for r in read(f"runs/{t['id']}/diff")]

    assert sample_keys(41) == sample_keys(41) != sample_keys(42)
    print("PASS memory scopes, question filters, gate and seeded sampling")

    def execute(opts):
        compiled = post("plans", opts)
        r = wait(post("runs", {"hash": compiled["hash"]}, 202)["task_ids"][0])
        assert (
            r["result"]["arms"][1]["matched"]
            == compiled["plan"]["count"] * compiled["plan"]["repeat"]
        ), r
        return compiled, r

    def policy(**kwargs):
        return {"advanced": kwargs}

    for scenario in ["session", "update", "conflict", "forget", "abstain"]:
        cfg = {
            **sample,
            "repeat": 1,
            "limit": 3,
            "policy": policy(
                scenario=scenario, strategies=[{}, {"latest": True}], concurrency=3
            ),
        }
        c, t = execute(cfg)
        assert c["plan"]["policy"]["metric"] == "memory_pass"
        assert t["result"]["arms"][1]["memory_pass"]["mean"] == 1, scenario
        if scenario == "session":
            pair = read(f"runs/{t['id']}/diff")[0]["arms"]
            assert "上次讨论的记录" in pair[0]["prompt"]
            assert (
                pair[1]["trajectory"][-1]["query"] != pair[0]["trajectory"][-1]["query"]
            )
        if scenario == "forget":
            assert t["result"]["arms"][0]["memory_pass"]["mean"] == 0
            assert (
                len(
                    read(
                        f"runs/{t['id']}/diff?change=改善".replace(
                            "改善", "%E6%94%B9%E5%96%84"
                        )
                    )
                )
                == 3
            )
    print("PASS memory scenarios")
    kb = {**sample, "baseline": 3, "candidate": 4, "repeat": 1, "limit": 12}
    post("plans", {**kb, "policy": policy(max_calls=2)}, 422)
    post("plans", {**kb, "policy": policy(concurrency=9)}, 422)
    post("plans", {**kb, "policy": policy(unit_cost=1, budget=2)}, 422)
    post("plans", {**kb, "policy": policy(scenario="forget")}, 422)
    hashes = []
    for chunk in [64, 128]:
        c, t = execute(
            {
                **kb,
                "policy": {
                    **policy(
                        strategies=[{}, {"chunk": chunk, "rerank": True}],
                        concurrency=4,
                        unit_cost=0.01,
                        budget=1,
                    ),
                    "seed": 33,
                },
            }
        )
        assert t["result"]["throughput"]["concurrency"] == 4
        assert t["result"]["interval"]["records"] >= 10
        assert any(
            h["chunk_id"].startswith("chunk-")
            for r in read(f"runs/{t['id']}/diff")
            for h in r["arms"][1]["hits"]
        )
        h = c["hash"]
        assert page.request.put(base + "/api/v1/plans/" + h + "/bookmark", data={}).ok
        hashes.append(h)
    total = len(state()["tasks"])
    post("run-batches", {"hashes": hashes, "budget": 0.3}, 422)
    assert len(state()["tasks"]) == total
    batch = post("run-batches", {"hashes": hashes, "budget": 1}, 202)
    for i in batch["task_ids"]:
        assert wait(i)["params"]["batch"] == batch["batch"]
    print("PASS chunking, reranking, CI, batch and budget")
    c, t = execute(
        {
            **kb,
            "candidate": 3,
            "agent": 2,
            "limit": 2,
            "policy": {
                "metric": "judged",
                **policy(dialogue=True, tools=True, judge=1, concurrency=2),
            },
        }
    )
    a, b = t["result"]["arms"]
    assert a["tool_ok"]["mean"] == b["tool_ok"]["mean"] == 1
    assert (
        b["turns"]["mean"] == 2
        and b["citation"]["mean"] == 1
        and b["faithfulness"]["mean"] == 1
    )
    assert c["plan"]["estimate"]["models"] == 16
    assert len(read(f"runs/{t['id']}/diff")[0]["arms"][1]["trajectory"]) == 4
    _, abstain = execute(
        {
            **kb,
            "baseline": second,
            "candidate": second,
            "agent": 2,
            "limit": 2,
            "policy": policy(scenario="abstain"),
        }
    )
    assert abstain["result"]["arms"][1]["refusal"]["mean"] == 1
    print("PASS dialogue, tool choice, citation, refusal and judge")
    go("automation?matrix=1")
    page.reload()
    expect(page.get_by_role("button", name="启动批次")).to_be_disabled()
    for h in hashes:
        page.get_by_label("选择 " + h[:6]).check()
    expect(page.get_by_role("button", name="启动批次")).to_be_enabled()
    go("memory")
    select("会话场景", "forget")
    expect(page.get_by_label("主指标", exact=False).first).to_have_value("memory_pass")
    go("knowledge")
    select("B · 切块长度", "128")
    go("experiment")
    page.get_by_label("第二轮核对首轮回答").check()
    select("模型裁判", 1)
    print("PASS advanced controls")


if __name__ == "__main__":
    browser()

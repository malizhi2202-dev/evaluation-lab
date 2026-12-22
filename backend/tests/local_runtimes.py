"""Read-only checks against the local runtime inventory and Agent form."""

import glob
import json
import os
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

base = os.getenv("LAB_URL", "http://127.0.0.1:30004")
with urlopen(base + "/api/v1/runtimes") as response:
    tools = json.load(response)["items"]
assert all(
    set(tool)
    == {
        "command",
        "config",
        "model",
        "name",
        "path",
        "running",
        "models",
        "efforts",
        "fingerprint",
        "evaluation",
    }
    for tool in tools
)
assert len({tool["command"] for tool in tools}) == len(tools)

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
    browser = pw.chromium.launch(executable_path=binary)
    page = browser.new_page()
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on(
        "response",
        lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None,
    )
    page.goto(base + "/#runtimes")
    expect(
        page.get_by_text("本机运行时 · " + str(len(tools)), exact=True)
    ).to_be_visible()
    with page.expect_response("**/api/v1/runtimes") as scan:
        page.get_by_role("button", name="重新发现").click()
    assert scan.value.ok
    for t in tools:
        row = page.get_by_role("row").filter(
            has=page.get_by_text(t["name"], exact=True)
        )
        expect(row).to_contain_text(t["path"] or "未找到 " + t["command"])
        if t["config"]:
            expect(row).to_contain_text(t["config"])
        if t["model"]:
            expect(row).to_contain_text(t["model"])
        if not t["fingerprint"]:
            expect(row.get_by_role("button")).to_be_disabled()
            continue
        row.get_by_role("link", name="创建 Agent").click()
        expect(page.get_by_role("combobox", name="运行时", exact=True)).to_have_value(
            t["command"]
        )
        expect(page.get_by_label("启用模型")).to_have_value(t["model"] or "")
        expect(page.locator("body")).not_to_contain_text("模型服务")
        page.go_back()
        expect(row).to_be_visible()
        print("PASS", t["name"])
    for width in [1440, 1024, 768, 320]:
        page.set_viewport_size({"width": width, "height": 900})
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1"), (
            width
        )
    for legacy in ["models", "registry?kind=runtime", "runtimes?register=1"]:
        page.goto(base + "/#" + legacy)
        expect(page.locator("aside [aria-current]")).to_have_attribute(
            "href", "#runtimes"
        )
        expect(page.locator("body")).not_to_contain_text("模型服务")
    page.goto(base + "/#registry")
    expect(page.locator("article h1")).to_have_text("组件接入")
    expect(page.locator("article")).not_to_contain_text("运行时")
    expect(page.locator("option[value=runtime]")).to_have_count(0)
    assert not errors, errors
    browser.close()

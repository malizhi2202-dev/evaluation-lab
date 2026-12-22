"""Read-only checks for the published product prototype and documentation."""
import glob
import os
from playwright.sync_api import sync_playwright, expect

base = os.getenv("LAB_URL", "http://127.0.0.1:30004")
with sync_playwright() as pw:
    binary = os.getenv("CHROMIUM") or next(iter(glob.glob(os.path.expanduser(
        "~/.cache/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell"
    ))), None)
    browser = pw.chromium.launch(executable_path=binary)
    page = browser.new_page(viewport={"width": 1440, "height": 960})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("response", lambda r: errors.append(r.url) if r.status >= 400 else None)
    page.set_default_timeout(9000)
    # Prevent regression tests from writing to the live service even if the API guard breaks.
    page.route("**/api/**", lambda route: route.abort())
    page.goto(base + "/#library")
    frame = page.frame_locator(".library iframe")
    preview_calls = []
    page.on("request", lambda r: preview_calls.append(r.url) if "/api/" in r.url else None)
    expect(frame.get_by_text("只读原型", exact=True)).to_be_visible()
    routes = page.locator(".navgroup a").evaluate_all("links => links.map(a=>a.hash).filter(h=>h!=='#library')")
    assert frame.locator(".navgroup a").evaluate_all("links => links.map(a=>a.hash)") == routes
    for route in routes:
        frame.locator(f'.navgroup a[href="{route}"]').click()
        expect(frame.locator(".navgroup [aria-current]")).to_have_attribute("href", route)
        expect(frame.locator("article h1").first).to_be_visible()
        if route == "#runtimes":
            frame.get_by_role("button",name="重新发现").click()
    # Verify populated views and their underlying records rather than navigation alone.
    for route, sample in [
        ("home", "差旅报销 · 票据核对"),
        ("mcp", "物流轨迹"),
        ("skills", "发票要素核对"),
        ("agents", "财务报销助手"),
        ("corpus?view=scan&version=1", "价税合计是多少元"),
        ("corpus?view=formats&version=1", "PDF"),
        ("gateway?view=read", "云栖商务酒店"),
        ("memory?view=single", "用户：user-1"),
        ("knowledge?view=single", "住宿服务"),
        ("automation?matrix=1", "接口迁移 · 延迟回归"),
        ("results?view=trace", "链路详情"),
    ]:
        page.goto(base + "/?preview=1#" + route)
        expect(page.locator("article")).to_contain_text(sample)
        if route == "gateway?view=read":
            expect(page.locator("article")).not_to_contain_text("preview?")
            expect(page.locator("article")).not_to_contain_text("查看原件")
    page.get_by_text("链路详情", exact=True).first.click()
    evidence = page.locator("dialog td details").first
    evidence.locator("summary").click()
    expect(evidence.locator("pre")).to_contain_text("价税合计：889.34")
    page.goto(base + "/prototype.html#corpus?view=generate")
    expect(page.get_by_text("只读原型",exact=True)).to_be_visible()
    page.get_by_role("button",name="生成标准记录",exact=True).click()
    expect(page.get_by_text("原型仅供预览",exact=False)).to_be_visible()
    page.goto(base + "/#library")
    expect(frame.get_by_text("只读原型",exact=True)).to_be_visible()
    assert not preview_calls, preview_calls
    print("PASS shared navigation",len(routes),flush=True)
    page.locator(".library-tabs").get_by_text("技术图册").click()
    menu = frame.get_by_label("图册章节")
    expect(menu.locator("option")).to_have_count(12)
    for index in range(12):
        menu.select_option(index=index)
        expect(frame.locator("section").nth(index).locator("svg")).to_be_visible()
    print("atlas pages", menu.locator("option").count(), flush=True)
    page.locator(".library-tabs").get_by_text("项目文档").click()
    links = page.locator(".doc-list a")
    links.first.wait_for()
    assert links.count() >= 13
    for i in range(links.count()):
        item = links.nth(i)
        name = item.inner_text()
        item.click()
        expect(page.locator(".doc-body h1").first).to_be_visible()
        n = {"后端技术设计":1, "知识库与记忆库接入":1, "评测方案配置":2, "批量执行与监控":2}.get(name, 0)
        expect(page.locator(".doc-chart svg")).to_have_count(n, timeout=15000)
        print("PASS", name, flush=True)
    for width in (1024, 768, 320):
        page.set_viewport_size({"width":width, "height":850})
        for tab in ("交互原型", "技术图册", "项目文档"):
            page.locator(".library-tabs").get_by_text(tab).click()
            page.locator(".doc-body h1" if tab == "项目文档" else "iframe").first.wait_for()
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1"), (width,tab)
    page.locator(".doc-select select").select_option(label="后端技术设计")
    expect(page.locator(".doc-body h1").first).to_contain_text("Rust")
    expect(page.locator(".doc-chart svg")).to_have_count(1)
    assert not errors, errors
    assert not preview_calls, preview_calls
    browser.close()

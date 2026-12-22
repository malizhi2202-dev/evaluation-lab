"""Exercise the production web build via Nginx. Set LAB_WRITE_TEST=1 to retain a new experiment."""
import os,glob,json
from playwright.sync_api import sync_playwright,expect
base=os.getenv("LAB_URL","http://127.0.0.1:30004")
def flow(p):
    memory=os.getenv("LAB_TEST_MEMORY")=="1"
    p.on("dialog",lambda d:d.accept())
    def click(name):
        p.get_by_role("button",name=name,exact=True).first.click()
    def done():
        expect(p.locator("td").get_by_text("执行中",exact=True).or_(p.locator("td").get_by_text("运行中",exact=True)).or_(p.locator("td").get_by_text("排队中",exact=True))).to_have_count(0,timeout=90000)
    if os.getenv("LAB_RESUME_RENDER"):
        version=os.environ["LAB_RESUME_RENDER"]
    else:
        if os.getenv("LAB_RESUME"):
            p.goto(base+"/#corpus?view=records&version="+os.environ["LAB_RESUME"])
        else:
            p.goto(base+"/#corpus?view=generate")
            p.get_by_label("业务大类").select_option("客服" if memory else "开发")
            assert "发票" not in p.get_by_label("资料小类").inner_text()
            p.get_by_label("数据集名称").fill("客服记忆 · 同源检索验证" if memory else "API 文档 · 同源字段检索验证")
            p.get_by_label("标准记录数").fill("1000")
            p.get_by_label("随机种子").fill("9")
            click("生成标准记录")
        click("审核并冻结")
        p.get_by_text("已冻结",exact=True).wait_for()
        version=p.url.split("version=")[1].split("&")[0]
        print("frozen",version,flush=True)
        p.reload()
        click("问答生成 Agent")
        click("生成问答集")
        p.locator('select option:has-text("8,000 题")').first.wait_for(state="attached")
        click("多格式文档库")
        p.get_by_role("button",name="XLSX").click()
        click("JSON")
        click("生成 2,000 份文档")
        p.get_by_role("heading",name="渲染、发布与评测").wait_for()
        done()
    print('rendered',flush=True)
    p.goto(base+"/#corpus?view=formats&version="+version)
    p.locator('input[name=snap]').first.wait_for()
    for checkbox in p.locator("input[name=snap]").all():checkbox.check()
    click("核验并绑定")
    expect(p.get_by_text("发布到库",exact=True)).to_have_count(2)
    links=p.get_by_text("发布到库",exact=True).evaluate_all("els=>els.map(a=>a.href)")
    assert len(links)==2
    for url in links:
        p.goto(url)
        click("本地用户记忆" if memory else "本地文档索引")
        click("发布到 1 个目标")
        p.get_by_role("heading",name="渲染、发布与评测").wait_for()
        done()
    print("published",flush=True)
    p.goto(base+("/#memory" if memory else "/#knowledge"))
    click("核对评测计划 →")
    click("启动评测")
    p.get_by_role("heading",name="渲染、发布与评测").wait_for()
    done()
    p.get_by_text("查看报告",exact=True).first.click()
    click("样本差异")
    click("链路详情")
    p.locator("dialog[open]").wait_for()
    p.keyboard.press("Escape")
    p.reload()
    p.get_by_text("指标趋势",exact=True).wait_for()
    print("report",p.url,flush=True)
    with p.expect_download() as download:
        click("导出报告")
    report=json.loads(download.value.path().read_text())
    assert len(report['rows'])==report['run']['params']['count']*report['run']['params']['repeat']
    click("样本差异")
    click("下一页")
    expect(p.get_by_role("button",name="上一页",exact=True)).to_be_enabled()
    p.get_by_label("质量变化").select_option("持平")
    expect(p.get_by_role("button",name="上一页",exact=True)).to_be_disabled()
    p.goto(base+"/#plans?copy="+str(report["run"]["id"]))
    for name,arm in zip(["A","B"],report["run"]["params"]["arms"]):
        expect(p.get_by_label(name+" · Top K")).to_have_value(str(arm["k"]))
    print("export, paging, filter and copy checked",flush=True)

with sync_playwright() as pw:
    binary=os.getenv('CHROMIUM') or next(iter(glob.glob(os.path.expanduser('~/.cache/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell'))),None)
    browser=pw.chromium.launch(executable_path=binary)
    page=browser.new_page()
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('response',lambda r:errors.append(str(r.status)+' '+r.url) if r.status>=400 else None)
    page.set_default_timeout(11000)
    page.goto(base+"/")
    if os.getenv("LAB_WRITE_TEST")=="1":flow(page)
    for width in [1440,1024,768,320]:
        page.set_viewport_size(dict(width=width,height=930))
        for view in ['home','runtimes','agents','registry','gateway','knowledge','memory','overview','results','regression','corpus','experiment','automation','jobs','health','plans','tasks','datasets','skills','mcp','adapters']:
            page.goto(base+'/#'+view)
            page.wait_for_function("v=>document.querySelector('aside [aria-current]')?.hash==='#'+v && document.querySelector('article h1')",arg=view)
            page.wait_for_timeout(130)
            if page.evaluate('document.documentElement.scrollWidth > innerWidth+1'):
                errors.append(f"{width}: {view} overflows")
            if os.getenv('SCREEN') and width in (1440,320) and view in ('home','overview','corpus'):
                page.screenshot(path=f'.lab/{view}-{width}.png')
        print(width,'checked',flush=True)
    print('browser errors:',errors)
    assert not errors
    browser.close()

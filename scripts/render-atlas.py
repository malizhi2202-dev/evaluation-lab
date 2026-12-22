"""Render the current architecture.html to standalone SVG and printable PDF."""
import glob
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

docs = Path(__file__).resolve().parents[1] / "docs"
with sync_playwright() as pw:
    binary = os.getenv("CHROMIUM") or next(iter(glob.glob(os.path.expanduser(
        "~/.cache/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell"
    ))), None)
    browser = pw.chromium.launch(executable_path=binary)
    page = browser.new_page()
    page.goto((docs / "architecture.html").as_uri())
    page.locator("section.active svg").wait_for()
    page.evaluate("document.fonts.ready")
    svg = page.locator("section.active svg").evaluate("el=>el.outerHTML")
    (docs / "architecture.svg").write_text(svg)
    page.pdf(path=str(docs / "architecture.pdf"), print_background=True, prefer_css_page_size=True)
    print(page.locator("section svg").count(), "diagrams")
    browser.close()


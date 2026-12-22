"""Run inside the disposable directory prepared by run.sh."""
import io
import re
import xml.etree.ElementTree as ET
from zipfile import ZipFile

import pymupdf
from PIL import Image, ImageChops, ImageDraw, ImageFont

if not __debug__:
    raise RuntimeError("Checks require assertions enabled")

with ZipFile("invoice.ofd") as archive:
    ids = []
    for name in archive.namelist():
        if not name.endswith(".xml"):
            continue
        for node in ET.fromstring(archive.read(name)).iter():
            if "ID" in node.attrib:
                ids.append(int(node.attrib["ID"]))
            if node.tag.endswith("}MaxUnitID"):
                assert int(node.text) == 9
            if node.tag.endswith("}Font"):
                assert node.attrib["ID"] == "3"
            if node.tag.endswith("}TextObject"):
                assert node.attrib["Font"] == "3"
    assert sorted(ids) == list(range(1, 10))
    font = ImageFont.truetype(io.BytesIO(archive.read("Doc_0/Res/subset.ttf")), 60)

# Check the actual page pixels against FreeType, independently of XML extraction.
errors = []
for page in range(2):
    image = Image.open(f"invoice-{page}.png").convert("L")
    assert image.size == (2100, 2970)
    for baseline, label in [(380, "发票编号"), (580, "价税合计")]:
        for index, char in enumerate(label):
            x = 200 + 60 * index
            actual = image.crop((x, baseline - 60, x + 60, baseline + 15))
            ref = Image.new("L", actual.size, 255)
            ImageDraw.Draw(ref).text((0, 60), char, font=font, anchor="ls", fill=0)
            diff = sum(ImageChops.difference(actual, ref).tobytes())
            ratio = diff / sum(ImageChops.invert(ref).tobytes())
            assert ratio < 0.10, (page, char, ratio)
            errors.append(ratio)
    image.crop((155, 280, 870, 645)).save(f"ofd-{page+1}.png")
print(f"OFD: 9 unique IDs, {len(errors)} glyphs, max relative pixel error {max(errors):.2%}")

details = ["跨区域物流服务（含装卸、中转及特殊物品的包装费用）",
           "电子发票归档与数据校验", "研发设备维护、现场调试及技术支持"]
intro = ("费用结算明细本期含税金额为￥123,459.84，项目编号为RUST-2026；请对照《费用报销办法》"
         "（修订版），逐项检查付款凭证与合同附件。若发现“票据抬头、税率或币种”不一致，请在三个工作日内提交说明。")
total = 0
with pymupdf.open("report.pdf") as doc:
    assert len(doc) == 2
    for p, page in enumerate(doc):
        expected = "财务核对单/华东区2026年12月" + (intro if p == 0 else "")
        expected += "单据编号费用说明结算日期金额（元）"
        records = range(1, 23) if p == 0 else range(23, 49)
        for i in records:
            expected += (f"FP{20260000+i}{details[(i-1)%3]}"
                         f"2026-12-{(i-1)%28+1:02d}{2547+i}.58")
            total += (2547+i)*100 + 58
        expected += f"第{p+1}/2页"
        assert re.sub(r"\s+", "", page.get_text()) == expected, p
        fonts = page.get_fonts()
        assert fonts and all(doc.extract_font(f[0])[3] for f in fonts)
        for span in page.get_texttrace():
            for code, gid, origin, box in span["chars"]:
                assert gid > 0 and code != 0xfffd, (p, code, gid)
                assert page.rect.contains(pymupdf.Rect(box)), (p, box)
        for line in page.get_text().splitlines():
            assert not re.search(r"^[，。、；）》”]|[（《“]$", line), line
        page.get_pixmap().save(f"report-{p+1}.png")
        print(f"PDF page {p+1}: {len(records)} rows, embedded fonts, text and bounds verified")
assert total == 12345984
print("PDF total: 123459.84")

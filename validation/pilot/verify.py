"""Independent checks on the finished exports. Run from a new pilot output directory."""
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor
from decimal import Decimal, ROUND_HALF_UP
import json
from zipfile import ZipFile
from xml.etree import ElementTree as ET

import openpyxl
import numpy as np
import pymupdf
from PIL import Image, ImageFilter, ImageChops, ImageStat

if not __debug__:
    raise RuntimeError("assertions must be enabled")
keys = 'invoice_no issued_on currency net_fen tax_rate_bp tax_fen total_fen category buyer buyer_code seller seller_code item model unit quantity total_upper business_no'.split()
labels = '发票号码 开票日期 币种 不含税金额 税率 税额 价税合计 票种 购买方 购买方税号 销售方 销售方税号 项目名称 规格型号 单位 数量 合计大写 内部编号'.split()
formats = ['pdf', 'jpg', 'docx', 'xlsx', 'md']
# Expected anchor coordinates in mm for unambiguous evidence lookup.
anchors = [(165,7),(165,16),(15,109),(132,59),(160,59),(184,59),(157,97),
           (None,7),(25,31),(60,40),(124,31),(159,40),(8,59),(58,59),(80,59),(96,59),(61,97),(15,116)]


def money(n):
    return f'{Decimal(n)/100:.2f}'


def read_upper(text):
    units = dict(zip("万仟佰拾元角分", [1000000,100000,10000,1000,100,10,1]))
    n = last = 0
    for c in text:
        if c in units:
            n += last * units[c]
            last = 0
        elif c != "整":
            last = "零壹贰叁肆伍陆柒捌玖".index(c)
    return n


def rendering(rid, values):
    with pymupdf.open(f'pdf/{rid}.pdf') as doc:
        assert len(doc) == 1
        p = doc[0]
        spans = [s for b in p.get_text('dict')['blocks'] for l in b['lines'] for s in l['spans']]
        assert '测试样票' in p.get_text() and '不可报销' in p.get_text()
        pix = p.get_pixmap(matrix=pymupdf.Matrix(2,2), colorspace=pymupdf.csGRAY)
        ref = Image.frombytes('L', (pix.width,pix.height), pix.samples)
        with Image.open(f'jpg/{rid}.jpg') as image:
            assert image.format == "JPEG" and image.size == (1191,794)
            jpg = image.convert("L")
        pdf_boxes, jpg_boxes = {}, {}
        ratios = []
        for k, (x, y) in zip(keys, anchors):
            matches = [s for s in spans if abs(s["bbox"][1]*25.4/72-y)<1
                       and (s["size"] == 16 if x is None else abs(s["bbox"][0]*25.4/72-x)<1)]
            assert len(matches) == 1, (rid,k,matches)
            span = matches[0]
            text = span["text"]
            if k == 'total_upper':
                assert read_upper(text) == int(values['total_fen'].replace('.',''))
                values[k] = text
            elif k in ('business_no', 'currency'):
                assert values[k] in text
            else:
                assert text.removeprefix('¥') == values[k], (rid,k,text)
            box = span['bbox']
            assert p.rect.contains(pymupdf.Rect(box))
            pdf_boxes[k] = [round(c,2) for c in box]
            region = [round(c*2) + margin for c,margin in zip(box,[-2,-2,2,2])]
            jpg_boxes[k] = region
            a,b = [im.crop(region).filter(ImageFilter.GaussianBlur(1)) for im in (ref,jpg)]
            delta = ImageStat.Stat(ImageChops.difference(a,b)).sum[0]
            ratio = delta / ImageStat.Stat(ImageChops.invert(a)).sum[0]
            assert ratio < .35, (rid,k,ratio)
            ratios.append(ratio)
        # All pilot numbers share a prefix. Compare the last four digits
        # with every candidate from independent PDF rasterizations.
        left, top, right, bottom = jpg_boxes['invoice_no']
        suffix = (right-37, top, right, bottom)
        crops = tuple(im.crop(suffix).filter(ImageFilter.GaussianBlur(.6)).tobytes()
                      for im in (ref, jpg))
        return pdf_boxes, jpg_boxes, max(ratios), crops


def check(record):
    rid = record['record_id']
    tax = (Decimal(record['net_fen'])*record['tax_rate_bp']/10000).quantize(Decimal('1'),rounding=ROUND_HALF_UP)
    assert tax == record['tax_fen'] and tax+record['net_fen'] == record['total_fen']
    values = dict(record,quantity="1",tax_rate_bp=f"{record['tax_rate_bp']//100}%")
    for k in ['net_fen','total_fen','tax_fen']:
        values[k] = money(record[k])
    pdf,jpg,error,crops = rendering(rid,values)
    pairs = [(l,values[k]) for l,k in zip(labels,keys)]
    lines = [f'{l}：{v}' for l,v in pairs]
    md = Path(f'md/{rid}.md').read_text().splitlines()
    assert md[2:] == ['- '+s for s in lines]
    with ZipFile(f'docx/{rid}.docx') as archive:
        root = ET.fromstring(archive.read("word/document.xml"))
        paragraphs = [''.join(n.text or '' for n in p.iterfind('.//{*}t')) for p in root.findall('.//{*}p')]
        assert paragraphs[1:] == lines
    workbook = openpyxl.load_workbook(f'xlsx/{rid}.xlsx',read_only=True)
    assert list(workbook['明细'].values) == pairs
    workbook.close()
    mapping = {'pdf':pdf,'jpg':jpg,'docx':dict(zip(keys,range(2,20))),
               'xlsx':{k:f'明细!B{i}' for i,k in enumerate(keys,1)},'md':dict(zip(keys,range(3,21)))}
    return rid, mapping, error, crops


def main():
    records = json.loads(Path('records.json').read_text())
    qs = [json.loads(line) for line in Path('questions.jsonl').read_text().splitlines()]
    assert len(records) == len({r['invoice_no'] for r in records}) == len({r['record_id'] for r in records}) == 1000
    assert len(qs) == len({q['id'] for q in qs}) == len({q['prompt'] for q in qs}) == 8000
    by_id = {q["id"]:q for q in qs}
    for r in records:
        assert r['invoice_no'].isdigit() and len(r['invoice_no']) == 20
        answers = dict(date=r['issued_on'],currency=r['currency'],rate=f"{r['tax_rate_bp']//100}%",
                       net=money(r['net_fen']),total=money(r['total_fen']),tax=money(r['tax_fen']),
                       limit="是" if r['total_fen']>1000000 else "否",difference=money(abs(1000000-r['total_fen'])))
        for kind,answer in answers.items():
            q=by_id[f"R1/{r['record_id']}/{kind}"]
            assert q['record_id']==r['record_id'] and q['answer']==answer and r['invoice_no'] in q['prompt']
    for ext in formats:
        assert len(list(Path(ext).glob('*.'+ext))) == 1000
    with ProcessPoolExecutor(max_workers=6) as pool:
        checked=list(pool.map(check,records,chunksize=10))
    assert len({r['invoice_no'][:-4] for r in records}) == 1
    refs, scans = [np.asarray([np.frombuffer(row[3][i], dtype=np.uint8) for row in checked],
                              dtype=np.float32) for i in (0,1)]
    dist = (scans**2).sum(1)[:,None] + (refs**2).sum(1)[None,:] - 2*(scans @ refs.T)
    assert np.all(dist.argmin(1) == np.arange(len(records))), np.count_nonzero(dist.argmin(1) != np.arange(len(records)))
    assert np.all(np.partition(dist,1,axis=1)[:,1] > dist.min(1))
    print("JPG suffix matched unique PDF candidate",len(checked))
    mapping={rid:m for rid,m,_,_ in checked}
    Path('evidence.json').write_text(json.dumps(mapping,ensure_ascii=False))
    counts={ext:sum(all(k in mapping[q['record_id']][ext] for k in q['requires']) for q in qs) for ext in formats}
    assert set(counts.values())=={8000}
    print('verified records',len(checked),'unique questions',len(qs),'files',len(checked)*5)
    print('questions with field locations',counts)
    print('max JPG field pixel difference',round(max(err for _,_,err,_ in checked),4))


if __name__ == '__main__':
    main()

if __name__ == '__main__':
    with pymupdf.open("tax.pdf") as tax:
        assert len(tax)==1
        text=tax[0].get_text()
        for value in ['税收完税证明','增值税','印花税','TEST-0601','TEST-0602','¥1,300.00','¥30.00','¥1,330.00','壹仟叁佰叁拾元整','无证明效力']:
            assert value in text,value
        print("Tax payment proof: 2 items and total verified separately")

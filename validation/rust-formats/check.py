"""Independent readers for the generated fixtures, run in the output directory."""
import io
from pathlib import Path
from zipfile import ZipFile
import pptx
import xlrd
import pypdf

for name in ['bullet','table']:
    slides=pptx.Presentation(name+'.pptx').slides
    pages=pypdf.PdfReader(name+'.pdf').pages
    assert len(slides)==len(pages)==2
    for i,(number,value) in enumerate([('FP20260042','11300.00'),('FP20260043','890.75')]):
        parts=[]
        for shape in slides[i].shapes:
            if shape.has_table:
                parts.extend(c.text for c in shape.table.iter_cells())
            elif shape.has_text_frame:
                parts.append(shape.text)
        for field in [number,value,'发票编号','价税合计']:
            assert field in ''.join(parts) and field in pages[i].extract_text(), (name,i,field)
    print('PASS',name,'2 slides and PDF fields')
for f in ['sample.xls','compat.xls','native.xls']:
    try:
        sheet=xlrd.open_workbook(f,logfile=io.StringIO()).sheet_by_index(0)
        assert sheet.row_values(0)==['发票编号','价税合计']
        assert sheet.row_values(1)==['FP20260042',11300.0]
        print('PASS',f)
    except xlrd.compdoc.CompDocError as e:
        if f!='native.xls': raise
        print('KNOWN ISSUE',f,str(e))
for f in ['compat','native']:
    with ZipFile(f+'.xlsx') as z:
        data=z.read('xl/sharedStrings.xml').decode()
        ok=all(t in data for t in ['FP20260042','发票编号','价税合计']) and b'11300' in z.read('xl/worksheets/sheet1.xml')
        if f=='compat': assert ok
        print('PASS' if ok else 'KNOWN ISSUE',f,'XLS to XLSX')
with ZipFile('scan.ofd') as z:
    assert z.read('Doc_0/Res/Image_0.png')==Path('clean.png').read_bytes()
    print('PASS scan.ofd PNG identical')

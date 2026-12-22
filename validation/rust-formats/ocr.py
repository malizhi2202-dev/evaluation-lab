"""独立测试夹具，Pillow 仅用于构造同一页的可控变体。"""
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import os, subprocess, re
font=ImageFont.truetype(os.environ.get("FONT","/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"),46,index=2)
im=Image.new('L',(1100,440),255)
draw=ImageDraw.Draw(im)
lines=['模拟样本 财务报销明细','发票编号 20260042','价税合计 11300.00 元','开票日期 2026年06月01日']
for n,line in enumerate(lines):
    draw.text((64,20+98*n),line,font=font,fill=0)
truth=re.sub(r'\s','',''.join(lines))
for name,page in [('clean',im),('tilted',im.rotate(5,resample=Image.Resampling.BICUBIC,expand=True,fillcolor=255)),('blur',im.resize((300,120)).filter(ImageFilter.GaussianBlur(1.4)))]:
    page.save(name+'.png')
    result=subprocess.check_output(['tesseract',name+'.png','stdout','-l','chi_sim','--psm','6'],timeout=30).decode()
    text=re.sub(r'\s','',result)
    print(name,text,[key in text for key in ['20260042','11300.00','2026年06月01日']],text==truth)

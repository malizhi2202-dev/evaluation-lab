# 文字 OFD 与中文跨页排版验证

2026-12-21 · [执行记录](results.txt) · [OFD 样例](samples/invoice.ofd) · [PDF 样例](samples/report.pdf)

## 文字 OFD

先在 OFDRW 2.3.7 上复现 [easyofd 原样本](../../rust-formats/samples/invoice.ofd) 的 SimSun 数字解析错误。日志第一行是预期的反例。原样本还存在非数字文本对象 ID、缺失图层 ID、MaxUnitID 低于字体 ID 和文字基线超出边界等问题。

[固定模板生成器](src/main.rs) 用 Rust zip 写入两页 OFD，字体资源为 3，共 9 个唯一数字 ID。ttf-parser 检查字形并按字宽计算 DeltaX。OFDRW 严格读取字体、对象 ID、两页完整文本并渲染为 2100 × 2970 图像。初试 Noto Sans CJK SC 的 OTF 子集时文本正确，中文却显示方框。改为嵌入文泉驿微米黑的 TrueType 子集后，两页目视检查通过。

[第一页局部](samples/ofd-1.png) · [第二页局部](samples/ofd-2.png)

脚本另用 Pillow / FreeType 渲染参考字形。对 16 个中文字形逐个计算灰度绝对差总量与参考墨量之比，本机最大 1.31%，低于本样例设定的 10% 阈值。编号和金额按文本精确比对并目视核对。该比值只用于该字体与分辨率的回归检查。

仅允许该模板进入试点。保留 easyofd 默认输出拦截。尚未验证其他阅读器、通用 OFD 规范符合性、签章或真实票据。字体子集由 Python fontTools 预制，Java 用于验收。部署前需确定字体授权及动态子集生成方案。

## 中文 PDF

[Typst 0.15.0 模板](report.typ) 使用 Noto Sans CJK SC 常规和粗体，覆盖中文标点、中英文混排、金额、长单元格换行、重复表头、页眉和页码。PyMuPDF 逐页去空白后比对全文，检查字体嵌入、字形、页内边界及指定行首尾标点。48 行共 123,459.84 元，按分独立复算。目视核对两页，未见截字、重叠或方框。

[第一页 22 行](samples/report-1.png) · [第二页 26 行](samples/report-2.png)

本次使用 Typst 的 Rust CLI。尚未验证进程内嵌入、任意模板、罕见字回退、竖排和批量生成。

## 复跑

在本目录使用 Rust 1.95、JDK 17、Maven、Typst 0.15.0 和 Python 3.11 虚拟环境。安装系统字体 fonts-wqy-microhei 和 fonts-noto-cjk。JARS 可指向已准备好的依赖目录。脚本在临时目录内构建，全部通过后覆盖 samples 中的同名文件。

```sh
python -m pip install fonttools==4.69.1 pillow==13.0.0 pymupdf==2.3
jars=$(mktemp -d)
mvn -f ../pom.xml dependency:copy-dependencies -DoutputDirectory="$jars"
JARS="$jars/*" bash run.sh
```

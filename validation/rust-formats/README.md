# Rust 后端专项验证 · 高风险文档格式与中文 OCR

[中文乱码处理与验收](chinese.md) · [Rust 编码与字体测试](tests/chinese.rs)

2026-12-21 · Ubuntu 20.04 x86_64 · rustc / cargo 1.95.0 stable · [复跑结果](results.txt) · [样例目录](samples/) · [验证入口](run.sh)

本次是独立实验，不修改现有原型或生产选型。Rust 负责两类 PPTX、两类 OFD 和原生 XLS 生成，外部进程负责旧版 DOC 转换、备用 XLS 转换和 OCR。Python 与 Java 用于测试夹具、交叉读取及断言，不要求生产后端部署这两个环境。

后续[文字 OFD 与中文排版专项](../stage2/layout/README.md)验证了独立 Rust 固定模板。下表记录原始库的行为。

## 按格式判定

| 验证项 | 实测结果 | 建议 |
| --- | --- | --- |
| [pptx 0.1.0](https://docs.rs/pptx/0.1.0/pptx/) | 两页 2×2 表格。用库生成表格和图形框，手动拼接固定 XML 位置。python-pptx 读回，两页转 PDF 后 pypdf 再核对中文、编号与小数金额 | 可用于固定模板，封装 XML 操作并锁版本。见 [表格样例](samples/table.pptx) |
| [ppt-rs 0.2.39](https://docs.rs/ppt-rs/0.2.39/ppt_rs/) | 两页标题和项目符号通过相同检查。只关闭默认功能时缺 pdfrs，显式启用 pdf-native 后构建通过 | 文字类模板优先试用，见 [文字样例](samples/bullet.pptx)。未测复杂图表、母版和 PowerPoint 原生渲染 |
| [easyofd 0.2.0](https://github.com/easy-4-rust/easyofd-rust) | 本次整包解析到 easyofd-convert → printpdf 0.13.4 → azul-css 0.0.24，编译报 E0658，使用未稳定的 result_option_map_or_default | 暂缓聚合包。用同版本 core、writer、reader 子库可以编译 |
| 文字 OFD | Rust 回读及 OFDRW 2.3.7 两页提取中文、编号和金额成功。但 Java 读取文字对象字体引用时把 SimSun 解析为数值失败。资源文件登记的字体 ID 为 400 | [失败样例](samples/invoice.ofd)及[异常栈](samples/strict.log)。阻止作为正式文字版样本，需修正资源引用、对象 ID 并做独立阅读器渲染验收 |
| [ofd-rs 0.2.0](https://docs.rs/ofd-rs/0.2.0/ofd_rs/) | [纯图片 OFD](samples/scan.ofd)内的 PNG 与输入逐字节一致，Java 能读出单页对象 | 可作扫描件候选。未验证最终视觉呈现、签章、票据规范或通用阅读器兼容性 |
| DOC 97 | [固定表格](sample.html)经 LibreOffice 6.4.7.2 的 MS Word 97 过滤器生成 [DOC](samples/sample.doc)，Rust docboss-doc / docboss-model 0.3.0 读回标题、编号和金额 | 首期需要旧 DOC 时使用隔离转换进程。本次没有验证 Rust 原生 DOC 写入 |
| XLS 97 | LibreOffice 转出的 [XLS](samples/sample.xls)通过 xlrd。Rust [easyexcel-writer](https://docs.rs/easyexcel-writer/latest/easyexcel_writer/biff8/index.html) 0.1.0-alpha.1 默认 [CFB 输出](samples/native.xls)被 xlrd 拒绝，LibreOffice 返回成功却导出乱码 | 用 cfb 0.14.0 仅重封装单一 Workbook 流，改成 V3 的 512 字节扇区后，[兼容样例](samples/compat.xls)通过 xlrd 和 LibreOffice 转 XLSX 字段核对。限基础表格试用，复杂文件优先转换 |

## 中文 OCR

使用 Tesseract 4.1.1 的 chi_sim 模型、单块文本模式及 Noto Sans CJK SC 合成同一页。检测编号、金额和日期三个字段，全文比较忽略空白。图片无 DPI 元数据，引擎提示按 70 DPI 处理。

| 输入 | 字段命中 | 全文 |
| --- | --- | --- |
| [清晰页](samples/clean.png) | 3 / 3 | 一致 |
| [旋转 5°](samples/tilted.png) | 3 / 3 | 明细误识别成明组 |
| [缩小后模糊](samples/blur.png) | 0 / 3 | 空结果 |

这只说明成品质量会影响识别，不能据此估算线上准确率。当前 [ocrs 官方说明](https://github.com/robertknight/ocrs)仅支持拉丁字母，未当作中文识别方案。OCR 作为可选验收工具，问答仍只读标准结构化数据。未实测其他中文模型或纯 Rust 中文 OCR。

## 复跑

1. 安装 Rust、Python 3、JDK 17、Maven、LibreOffice（Writer、Calc、Impress）、Tesseract 和简体中文语言包。字体默认读取 /usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc 的索引 2。可用 FONT、SOFFICE、TESSDATA_PREFIX 指定路径。
2. 在本目录的隔离 Python 环境中运行 `python3 -m pip install -r requirements.txt`，再运行 `bash run.sh`。脚本创建临时输出目录并打印位置。两个 Rust 工程各自锁定 Cargo.lock，Java 依赖由 Maven 拉取，也可通过 OFD_JARS 指向已有 jar 目录。
3. 仅测 Rust 生成时，在空目录用各 Cargo.toml 的绝对路径执行 `cargo run --locked --manifest-path 路径`。主工程可附加 `-- 页面.png` 生成图片 OFD。legacy 工程可附加 `-- 路径.doc` 交叉读取。两个程序会覆盖同名测试产物。
4. 运行结果需逐项查看。KNOWN ISSUE 表示已复现的问题，严格字体检查独立执行，OCR 记录观测值。脚本正常结束仅表示验证完成。两次失败的依赖组合未加入最终锁文件，可另建空工程分别用 easyofd 0.2.0 和关闭全部默认功能的 ppt-rs 0.2.39 复核，间接依赖变化可能改变结果。

本次只使用自制样本。样例未覆盖多页复杂表格、大批量性能、恶意文件、授权审核或真票。未将外部工具安装到系统目录。Linux 动态链接检查还发现 legacy 程序依赖 libz.so.1，不能据此声称所有运行依赖都由 Rust 实现。

#set page(paper: "a4", margin: (x: 18mm, y: 23mm),
  header: context [#text(size: 9pt, fill: rgb("#325873"))[财务核对单　/　华东区] #h(1fr) 2026 年 12 月],
  footer: context align(center)[第 #counter(page).display("1 / 1", both: true) 页])
#set text(font: "Noto Sans CJK SC", lang: "zh", size: 10pt)
#set par(justify: true, leading: 0.7em)
#text(size: 18pt, weight: "bold", fill: rgb("#163850"))[费用结算明细]
#v(6pt)
本期含税金额为 *￥123,459.84*，项目编号为 RUST-2026；请对照《费用报销办法》（修订版），逐项检查付款凭证与合同附件。若发现“票据抬头、税率或币种”不一致，请在三个工作日内提交说明。
#v(8pt)
#let details = ("跨区域物流服务（含装卸、中转及特殊物品的包装费用）", "电子发票归档与数据校验", "研发设备维护、现场调试及技术支持")
#table(
  columns: (29mm, 1fr, 32mm, 32mm),
  align: (left, left, center, right),
  inset: (x: 3mm, y: 2.6mm), stroke: 0.4pt + rgb("#ccd9e3"),
  fill: (x,y) => if y == 0 { rgb("#cce1f2") } else if calc.even(y) { rgb("#f2f7fa") },
  table.header(repeat: true, [单据编号], [费用说明], [结算日期], [金额（元）]),
  ..range(1, 49).map(i => (
    [#("FP" + str(20260000 + i))],
    [#details.at(calc.rem(i - 1, 3))],
    [2026-12-#(str(101 + calc.rem(i - 1, 28)).slice(1))],
    [#(str(2547 + i) + ".58")],
  )).flatten()
)

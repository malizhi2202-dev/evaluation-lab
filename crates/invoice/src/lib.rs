use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Record {
    pub record_id: String,
    invoice_no: String,
    business_no: String,
    category: String,
    buyer: String,
    seller: String,
    buyer_code: String,
    seller_code: String,
    item: String,
    model: String,
    unit: String,
    issued_on: String,
    currency: String,
    net_fen: u64,
    tax_rate_bp: u64,
    tax_fen: u64,
    total_fen: u64,
}
fn money(x: u64) -> String {
    format!("{}.{:02}", x / 100, x % 100)
}
fn upper(fen: u64) -> String {
    assert!(fen < 10_000_000);
    let digits: Vec<_> = "零壹贰叁肆伍陆柒捌玖".chars().collect();
    let mut out = String::new();
    let mut zero = false;
    for (i, unit) in [(6, "万"), (5, "仟"), (4, "佰"), (3, "拾"), (2, "")] {
        let n = (fen / 10u64.pow(i) % 10) as usize;
        if n == 0 {
            zero = !out.is_empty();
            continue;
        }
        if zero {
            out.push('零');
            zero = false;
        }
        out.push(digits[n]);
        out.push_str(unit);
    }
    if out.is_empty() {
        out.push('零');
    }
    out.push('元');
    let j = (fen / 10 % 10) as usize;
    let f = (fen % 10) as usize;
    if j > 0 {
        out.push(digits[j]);
        out.push('角');
    }
    if f > 0 {
        if j == 0 {
            out.push('零');
        }
        out.push(digits[f]);
        out.push('分');
    }
    if j == 0 && f == 0 {
        out.push('整');
    }
    out
}
impl Record {
    pub fn new(i: u64) -> Self {
        let (net, rate) = if i == 42 {
            (1000000, 1300)
        } else {
            (15000 + i * 7919 % 2000000, [600, 900, 1300][i as usize % 3])
        };
        let tax = (net * rate + 5000) / 10000;
        Self {
            record_id: format!("inv-{i:04}"),
            invoice_no: format!("26000{i:015}"),
            business_no: format!("FP2026{i:04}"),
            category: if i % 2 == 0 {
                "电子发票（普通发票）"
            } else {
                "电子发票（增值税专用发票）"
            }
            .into(),
            buyer: format!("示例云帆商贸（测试{:03}）有限公司", i % 37),
            seller: format!("模拟星桥供应链（测试{:03}）有限公司", i % 23),
            buyer_code: format!("TEST-BUYER-{:07}", i % 37),
            seller_code: format!("TEST-SELLER-{:06}", i % 23),
            item: match rate {
                600 => "*信息技术服务*系统维护",
                900 => "*运输服务*货物运输",
                _ => "*电子设备*显示器",
            }
            .into(),
            model: match rate {
                600 => "基础版",
                900 => "整车",
                _ => "MX-27",
            }
            .into(),
            unit: match rate {
                600 => "项",
                900 => "次",
                _ => "台",
            }
            .into(),
            issued_on: format!("2026-06-{:02}", 1 + i % 21),
            currency: "CNY".into(),
            net_fen: net,
            tax_rate_bp: rate,
            tax_fen: tax,
            total_fen: net + tax,
        }
    }
    pub fn questions(&self) -> Vec<Value> {
        let no = &self.invoice_no;
        let threshold = 1_000_000;
        let items = [
            (
                "date",
                "的开票日期是哪天？",
                self.issued_on.clone(),
                vec!["issued_on"],
            ),
            (
                "currency",
                "使用什么币种？",
                self.currency.clone(),
                vec!["currency"],
            ),
            (
                "rate",
                "的税率是多少？",
                format!("{}%", self.tax_rate_bp / 100),
                vec!["tax_rate_bp"],
            ),
            (
                "net",
                "的不含税金额是多少元？",
                money(self.net_fen),
                vec!["net_fen"],
            ),
            (
                "total",
                "的价税合计是多少元？",
                money(self.total_fen),
                vec!["total_fen"],
            ),
            (
                "tax",
                "按净额和税率计算的税额是多少元（四舍五入到分）？",
                money((self.net_fen * self.tax_rate_bp + 5000) / 10000),
                vec!["net_fen", "tax_rate_bp"],
            ),
            (
                "limit",
                "的价税合计是否超过一万元？",
                if self.total_fen > threshold {
                    "是"
                } else {
                    "否"
                }
                .into(),
                vec!["total_fen"],
            ),
            (
                "difference",
                "的含税金额与一万元相差多少元（取绝对值）？",
                money(self.total_fen.abs_diff(threshold)),
                vec!["total_fen"],
            ),
        ];
        items.into_iter().map(|(kind,prompt,answer,fields)|json!({"id":format!("R1/{}/{kind}",self.record_id),"record_id":self.record_id,"prompt":format!("{no}{prompt}"),"answer":answer,"requires":([vec!["invoice_no"],fields].concat())})).collect()
    }
    pub fn rows(&self) -> [(&'static str, String); 18] {
        let rows = [
            ("发票号码", self.invoice_no.clone()),
            ("开票日期", self.issued_on.clone()),
            ("币种", self.currency.clone()),
            ("不含税金额", money(self.net_fen)),
            ("税率", format!("{}%", self.tax_rate_bp / 100)),
            ("税额", money(self.tax_fen)),
            ("价税合计", money(self.total_fen)),
            ("票种", self.category.clone()),
            ("购买方", self.buyer.clone()),
            ("购买方税号", self.buyer_code.clone()),
            ("销售方", self.seller.clone()),
            ("销售方税号", self.seller_code.clone()),
            ("项目名称", self.item.clone()),
            ("规格型号", self.model.clone()),
            ("单位", self.unit.clone()),
            ("数量", "1".into()),
            ("合计大写", upper(self.total_fen)),
            ("内部编号", self.business_no.clone()),
        ];
        rows
    }
}
pub const FIELDS: &str = "invoice_no issued_on currency net_fen tax_rate_bp tax_fen total_fen category buyer buyer_code seller seller_code item model unit quantity total_upper business_no";
pub const TEMPLATE: &str = include_str!("invoice.typ");

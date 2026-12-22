use anyhow::{Result, ensure};
use lab_invoice::Record;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::sync::LazyLock;

pub static CATALOG: LazyLock<Vec<Value>> =
    LazyLock::new(|| serde_json::from_str(include_str!("../catalog.json")).unwrap());
pub fn invoice(d: &str, c: &str) -> bool {
    d == "财务" && c == "发票"
}
pub fn formats(d: &str, c: &str) -> Vec<&'static str> {
    let mut f = vec!["md", "docx", "xlsx", "json", "txt", "csv", "html"];
    if invoice(d, c) {
        f.extend(["pdf", "jpg", "png"])
    }
    f
}
pub fn template(d: &str, c: &str) -> String {
    if invoice(d, c) {
        "invoice-v1".into()
    } else {
        format!("{d}/{c}/export-v1")
    }
}
#[derive(Deserialize, Serialize, Clone)]
pub struct Fact {
    pub key: String,
    pub data: Value,
    pub fields: Vec<(String, String, String)>,
    pub subject: String,
}
pub fn build(d: &str, c: &str, n: i32, seed: i64) -> Result<Vec<Fact>> {
    ensure!(
        (1..=10000).contains(&n) && (0..=99999).contains(&seed),
        "数量需在 1–10000，种子需在 0–99999"
    );
    let (idx, t) = CATALOG
        .iter()
        .enumerate()
        .find(|(_, x)| x["domain"] == d)
        .ok_or_else(|| anyhow::anyhow!("领域不存在"))?;
    let j = t["specs"]
        .as_array()
        .unwrap()
        .iter()
        .position(|s| s[1] == c)
        .ok_or_else(|| anyhow::anyhow!("小类不属于该领域"))?;
    let theme: Vec<String> = serde_json::from_value(t["theme"].clone())?;
    let facts = t["facts"].as_array().unwrap();
    let f: Vec<String> = serde_json::from_value(facts[j % facts.len()].clone())?;
    let mut out = Vec::new();
    for i in 1..=n {
        let serial = (seed * 10000 + i as i64) as u64;
        if invoice(d, c) {
            let row = Record::new(serial);
            let fields = lab_invoice::FIELDS
                .split_whitespace()
                .zip(row.rows())
                .map(|(k, (l, v))| (k.to_owned(), l.to_owned(), v))
                .collect();
            out.push(Fact {
                key: row.record_id.clone(),
                data: serde_json::to_value(row)?,
                fields,
                subject: String::new(),
            });
        } else {
            let id = format!("D{:02}-{:02}-{serial:09}", idx + 1, j + 1);
            let subject = if t["memory"] == true {
                format!("user-{serial}")
            } else {
                String::new()
            };
            let total = 100 + serial * 7919 % 900;
            let part = 1 + (serial * 17 + 83) % (total - 1);
            let item = &f[1 + (serial as usize % (f.len() - 1))];
            let previous = &f[1 + ((serial as usize + 1) % (f.len() - 1))];
            let date = format!("2026-{:02}-{:02}", 1 + serial / 28 % 12, 1 + serial % 28);
            let values = [
                ("id", "业务编号", id.clone()),
                ("kind", "资料小类", c.to_string()),
                ("date", "生效日期", date),
                ("attribute", &f[0], item.clone()),
                ("previous", "上次登记值", previous.clone()),
                ("total", &theme[1], total.to_string()),
                ("part", &theme[2], part.to_string()),
                ("unit", "计量单位", theme[3].clone()),
                ("limit", &theme[4], "500".to_string()),
            ];
            let mut fields: Vec<_> = values
                .into_iter()
                .map(|(k, l, v)| (k.to_string(), l.to_string(), v))
                .collect();
            if !subject.is_empty() {
                fields.push(("subject".into(), "用户".into(), subject.clone()))
            }
            let data: Value = fields
                .iter()
                .map(|(k, _, v)| (k.clone(), json!(v)))
                .collect();
            out.push(Fact {
                key: id,
                data,
                fields,
                subject,
            });
        }
    }
    Ok(out)
}
pub fn questions(f: &Fact) -> Result<Vec<Value>> {
    if f.data.get("invoice_no").is_some() {
        return Ok(serde_json::from_value::<Record>(f.data.clone())?.questions());
    }
    let a = &f.fields;
    let m = a[5].2.parse::<i64>()?;
    let p = a[6].2.parse::<i64>()?;
    let limit = a[8].2.parse::<i64>()?;
    let label = &a[3].1;
    let items = [
        (
            "date",
            "生效日期是哪一天".to_string(),
            a[2].2.clone(),
            vec!["date"],
        ),
        (
            "attribute",
            format!("{}的{label}是什么", a[2].2),
            a[3].2.clone(),
            vec!["date", "attribute"],
        ),
        (
            "total",
            format!("{}是多少", a[5].1),
            m.to_string(),
            vec!["total"],
        ),
        (
            "part",
            format!("{}是多少", a[6].1),
            p.to_string(),
            vec!["part"],
        ),
        (
            "diff",
            format!("{}扣除{}还剩多少", a[5].1, a[6].1),
            (m - p).to_string(),
            vec!["total", "part"],
        ),
        (
            "limit",
            format!("{}是否超过{}", a[5].1, a[8].1),
            if m > limit { "是" } else { "否" }.into(),
            vec!["total", "limit"],
        ),
        (
            "unit",
            "计量单位是什么".to_string(),
            a[7].2.clone(),
            vec!["unit"],
        ),
        (
            "history",
            format!("{label}上次登记的值是什么"),
            a[4].2.clone(),
            vec!["previous"],
        ),
    ];
    Ok(items.into_iter().map(|(kind,label,answer,mut fields)|{
 fields.push("id"); json!({"id":format!("{}/{kind}",f.key),"record_id":f.key,"prompt":format!("{} 的{label}？",f.key),"answer":answer,"requires":fields})
 }).collect())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn coverage() {
        for t in CATALOG.iter() {
            for s in t["specs"].as_array().unwrap() {
                let rows =
                    build(t["domain"].as_str().unwrap(), s[1].as_str().unwrap(), 2, 0).unwrap();
                for r in rows {
                    let qs = questions(&r).unwrap();
                    assert_eq!(qs.len(), 8);
                    for q in qs {
                        assert!(
                            q["requires"]
                                .as_array()
                                .unwrap()
                                .iter()
                                .all(|k| r.fields.iter().any(|f| *k == f.0))
                        )
                    }
                }
            }
        }
        assert!(build("财务", "物流面单", 1, 0).is_err());
    }
}

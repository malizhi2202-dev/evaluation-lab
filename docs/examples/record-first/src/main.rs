//! Minimal contract for one non-negative invoice line, independent of document rendering.
use serde::Deserialize;
use std::collections::HashMap;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Invoice {
    record_id: String,
    invoice_no: String,
    net_fen: u64,
    tax_rate_bp: u32,
    total_fen: u64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {
    version: String,
    policy: String,
    record: Invoice,
}

struct Question {
    version: String,
    policy: String,
    prompt: String,
    gold_fen: u64,
    required: (String, &'static str),
}

fn generate(json: &str) -> Result<Question, &'static str> {
    let input: Input = serde_json::from_str(json).map_err(|_| "输入字段或类型无效")?;
    let row = input.record;
    if [
        &input.version,
        &input.policy,
        &row.record_id,
        &row.invoice_no,
    ]
    .iter()
    .any(|v| v.trim().is_empty())
    {
        return Err("标识不能为空");
    }
    let net = u128::from(row.net_fen);
    let tax = (net * u128::from(row.tax_rate_bp) + 5000) / 10000;
    if net + tax != u128::from(row.total_fen) {
        return Err("价税合计与规则不符");
    }
    Ok(Question {
        version: input.version,
        policy: input.policy,
        prompt: format!("{} 的价税合计是多少元？", row.invoice_no),
        gold_fen: row.total_fen,
        required: (row.record_id, "total_fen"),
    })
}

// A separate step maps a required field to a verified, visible location.
fn bind<'a>(
    q: &Question,
    version: &str,
    visible: &HashMap<(String, &str), &'a str>,
) -> Result<Option<&'a str>, &'static str> {
    if q.version != version {
        return Err("标准记录版本不一致");
    }
    Ok(visible.get(&q.required).copied())
}

const RECORD: &str = r#"{"version":"R1","policy":"v1","record":{"record_id":"inv-0042","invoice_no":"FP20260042","net_fen":1000000,"tax_rate_bp":1300,"total_fen":1130000}}"#;

fn main() {
    let q = generate(RECORD).unwrap();
    assert_eq!(q.gold_fen, 1_130_000);
    println!("{} / {} / {}", q.version, q.policy, q.prompt);
    for position in ["PDF:p1:total", "XLSX:明细!A2"] {
        let fields = HashMap::from([(("inv-0042".to_string(), "total_fen"), position)]);
        assert_eq!(bind(&q, "R1", &fields), Ok(Some(position)));
    }
    assert_eq!(bind(&q, "R1", &HashMap::new()), Ok(None));
    println!("PASS 1 question / 2 mapped / 1 missing");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn one_question_multiple_views() {
        main();
    }

    #[test]
    fn reject_invalid_records_and_document_inputs() {
        for bad in [
            RECORD.replace("1130000", "1130001"),
            RECORD.replace("1000000", r#""1000000""#),
            RECORD.replace("inv-0042", " "),
            RECORD.replacen('{', r#"{"file_url":"private.pdf","#, 1),
            RECORD.replace(r#""record_id""#, r#""ocr":"123","record_id""#),
        ] {
            assert!(generate(&bad).is_err());
        }
    }

    #[test]
    fn reject_other_versions() {
        let q = generate(RECORD).unwrap();
        assert!(bind(&q, "R2", &HashMap::new()).is_err());
    }
}

use crate::domain::Fact;
use anyhow::{Result, bail, ensure};
use calamine::Reader;
use docx_rs::{Docx, Paragraph, Run};
use serde_json::{Value, json};
use std::{
    fs,
    io::{Cursor, Read},
    process::Command,
};

pub struct Output {
    pub bytes: Vec<u8>,
    pub positions: Value,
    pub content: String,
    pub checked: bool,
}
pub fn office_text(ext: &str, bytes: &[u8]) -> Result<String> {
    let input = Cursor::new(bytes);
    match ext {
        "xlsx" => {
            let mut book: calamine::Xlsx<_> = calamine::open_workbook_from_rs(input)?;
            let data = book
                .worksheet_range_at(0)
                .ok_or_else(|| anyhow::anyhow!("缺少工作表"))??;
            Ok(data
                .rows()
                .map(|r| {
                    r.iter()
                        .map(|c| c.to_string())
                        .collect::<Vec<_>>()
                        .join("：")
                })
                .collect::<Vec<_>>()
                .join("\n"))
        }
        "docx" => {
            let mut zip = zip::ZipArchive::new(input)?;
            let mut xml = String::new();
            zip.by_name("word/document.xml")?
                .take(16 * 1024 * 1024)
                .read_to_string(&mut xml)?;
            let mut reader = quick_xml::Reader::from_str(&xml);
            let mut out = String::new();
            loop {
                match reader.read_event()? {
                    quick_xml::events::Event::Text(t) => out.push_str(&t.decode()?),
                    quick_xml::events::Event::End(t) if t.name().as_ref() == b"w:p" => {
                        out.push('\n')
                    }
                    quick_xml::events::Event::Eof => break,
                    _ => {}
                }
            }
            Ok(out)
        }
        "pdf" => {
            let doc = lopdf::Document::load_mem(bytes)?;
            doc.extract_text(&[1]).map_err(Into::into)
        }
        _ => Ok(std::str::from_utf8(bytes)?.to_owned()),
    }
}

fn ticket(f: &Fact, ext: &str) -> Result<Vec<u8>> {
    ensure!(f.data.get("invoice_no").is_some(), "缺少票面模板");
    let tmp = tempfile::tempdir()?;
    let rows = f.fields.iter().map(|(_, l, v)| (l, v)).collect::<Vec<_>>();
    fs::write(tmp.path().join("rows.json"), serde_json::to_vec(&rows)?)?;
    fs::write(tmp.path().join("invoice.typ"), lab_invoice::TEMPLATE)?;
    let output = if ext == "pdf" { "out.pdf" } else { "out.png" };
    let status = Command::new("typst")
        .current_dir(tmp.path())
        .args([
            "compile",
            "--jobs",
            "1",
            "--ppi",
            "144",
            "invoice.typ",
            output,
        ])
        .output()
        .map_err(|_| anyhow::anyhow!("未安装 Typst CLI"))?;
    ensure!(
        status.status.success()
            && !String::from_utf8_lossy(&status.stderr).contains("unknown font"),
        "票面生成失败，请检查 Typst 和 Noto Serif CJK SC"
    );
    let data = fs::read(tmp.path().join(output))?;
    if ext != "jpg" {
        return Ok(data);
    }
    let mut buf = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buf, 94)
        .encode_image(&image::load_from_memory(&data)?.to_rgb8())?;
    Ok(buf)
}
pub fn generate(f: Fact, ext: &str) -> Result<Output> {
    let mut pos = json!({});
    let mut lines = vec![];
    for (i, (k, l, v)) in f.fields.iter().enumerate() {
        lines.push(format!("{l}：{v}"));
        pos[k] = match ext {
            "xlsx" => json!(format!("明细!B{}", i + 1)),
            "docx" => json!(format!("段落 {}", i + 2)),
            "json" => json!(format!("/{k}")),
            "pdf" | "png" | "jpg" => {
                let (x, y) = [
                    (165, 7),
                    (165, 16),
                    (15, 109),
                    (132, 59),
                    (160, 59),
                    (184, 59),
                    (157, 97),
                    (105, 7),
                    (25, 31),
                    (60, 40),
                    (124, 31),
                    (159, 40),
                    (8, 59),
                    (58, 59),
                    (80, 59),
                    (96, 59),
                    (61, 97),
                    (15, 116),
                ][i];
                json!({"page":1,"anchor_mm":[x,y]})
            }
            _ => json!(format!("第 {} 行", i + 2)),
        };
    }
    let mut buf = Cursor::new(Vec::new());
    let title = "标准业务数据导出 · 合成测试样本";
    let bytes = match ext {
        "docx" => {
            let mut doc = Docx::new();
            for line in std::iter::once(title.to_owned()).chain(lines.clone()) {
                doc = doc.add_paragraph(Paragraph::new().add_run(Run::new().add_text(line)));
            }
            doc.build().pack(&mut buf)?;
            buf.into_inner()
        }
        "xlsx" => {
            let mut b = rust_xlsxwriter::Workbook::new();
            let sheet = b.add_worksheet();
            sheet
                .set_name("明细")?
                .set_column_width(0, 28)?
                .set_column_width(1, 58)?;
            for (i, (_, l, v)) in f.fields.iter().enumerate() {
                sheet
                    .write_string(i as u32, 0, l)?
                    .write_string(i as u32, 1, v)?;
            }
            b.save_to_buffer()?
        }
        "json" => {
            let data: Value = f
                .fields
                .iter()
                .map(|(k, _, v)| (k.clone(), json!(v)))
                .collect();
            serde_json::to_vec_pretty(&data)?
        }
        "txt" => format!("{title}\n{}", lines.join("\n")).into_bytes(),
        "md" => format!("# {title}\n- {}", lines.join("\n- ")).into_bytes(),
        "csv" => {
            let mut csv = String::from("字段,值\n");
            for (_, l, v) in &f.fields {
                csv += &format!(
                    "\"{}\",\"{}\"\n",
                    l.replace('"', "\"\""),
                    v.replace('"', "\"\"")
                );
            }
            csv.into_bytes()
        }
        "html" => format!(
            "<!doctype html><meta charset=utf-8><title>{title}</title>\n{}",
            lines
                .iter()
                .map(|s| format!("<p>{}</p>", s.replace('&', "&amp;").replace('<', "&lt;")))
                .collect::<Vec<_>>()
                .join("\n")
        )
        .into_bytes(),
        "pdf" | "jpg" | "png" => ticket(&f, ext)?,
        _ => bail!("格式没有对应模板"),
    };
    if matches!(ext, "jpg" | "png") {
        let im = image::load_from_memory(&bytes)?;
        ensure!(im.width() > 1000 && im.height() > 700, "图像尺寸异常");
        return Ok(Output {
            bytes,
            positions: pos,
            content: String::new(),
            checked: false,
        });
    }
    let content = office_text(ext, &bytes)?;
    let normalized = content.split_whitespace().collect::<String>();
    for (_, l, v) in &f.fields {
        ensure!(
            normalized.contains(&v.split_whitespace().collect::<String>()),
            "成品字段无法回读：{l}"
        );
    }
    Ok(Output {
        bytes,
        positions: pos,
        content,
        checked: true,
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn invoice_roundtrip() {
        let f = crate::domain::build("财务", "发票", 42, 0)
            .unwrap()
            .pop()
            .unwrap();
        for ext in ["md", "json", "xlsx", "docx", "csv", "txt", "html"] {
            let out = generate(f.clone(), ext).unwrap();
            assert!(out.checked && out.content.contains("11300.00"));
            assert_eq!(out.positions.as_object().unwrap().len(), 18);
        }
    }
}

use docx_rs::{Docx, Paragraph, Run};
use rayon::prelude::*;
use std::{
    error::Error,
    fs::{self, File},
    io::Write,
    path::Path,
    process::Command,
};
type Result<T> = std::result::Result<T, Box<dyn Error + Send + Sync>>;

use lab_invoice::Record;
trait Render {
    fn render(&self) -> Result<()>;
}
impl Render for Record {
    fn render(&self) -> Result<()> {
        let rows = self.rows();
        let file = |ext: &str| format!("{ext}/{}.{ext}", self.record_id);
        let mut md = File::create(file("md"))?;
        writeln!(md, "# 发票数据导出 · 测试样票不可报销\n")?;
        let mut word = Docx::new().add_paragraph(
            Paragraph::new().add_run(Run::new().add_text("发票数据导出 · 测试样票不可报销")),
        );
        let mut book = rust_xlsxwriter::Workbook::new();
        let sheet = book.add_worksheet();
        sheet
            .set_name("明细")?
            .set_column_width(0, 22)?
            .set_column_width(1, 56)?;
        for (i, (label, v)) in rows.iter().enumerate() {
            let line = format!("{label}：{v}");
            word = word.add_paragraph(Paragraph::new().add_run(Run::new().add_text(&line)));
            writeln!(md, "- {line}")?;
            sheet
                .write_string(i as u32, 0, *label)?
                .write_string(i as u32, 1, v)?;
        }
        word.build().pack(File::create(file("docx"))?)?;
        book.save(file("xlsx"))?;
        let dir = Path::new("work").join(&self.record_id);
        fs::create_dir(&dir)?;
        fs::write(dir.join("rows.json"), serde_json::to_vec(&rows)?)?;
        fs::write(dir.join("invoice.typ"), lab_invoice::TEMPLATE)?;
        for ext in ["pdf", "png"] {
            let status = Command::new("typst")
                .current_dir(&dir)
                .args([
                    "compile",
                    "--jobs",
                    "1",
                    "--ppi",
                    "144",
                    "invoice.typ",
                    &format!("out.{ext}"),
                ])
                .status()?;
            if !status.success() {
                return Err(format!("typst failed {}", self.record_id).into());
            }
        }
        fs::rename(dir.join("out.pdf"), file("pdf"))?;
        let image = image::open(dir.join("out.png"))?.into_rgb8();
        image::codecs::jpeg::JpegEncoder::new_with_quality(File::create(file("jpg"))?, 94)
            .encode_image(&image)?;
        fs::remove_dir_all(dir)?;
        Ok(())
    }
}
fn read_records() -> Result<Vec<Record>> {
    Ok(serde_json::from_reader(File::open("records.json")?)?)
}
fn main() -> Result<()> {
    match std::env::args().nth(1).as_deref() {
        Some("freeze") => serde_json::to_writer(
            File::create_new("records.json")?,
            &(1..=1000).map(Record::new).collect::<Vec<_>>(),
        )?,
        Some("questions") => {
            let mut out = File::create_new("questions.jsonl")?;
            for row in read_records()? {
                for q in row.questions() {
                    writeln!(out, "{q}")?;
                }
            }
        }
        Some("render") => {
            for d in ["md", "docx", "xlsx", "pdf", "jpg", "work"] {
                fs::create_dir(d)?;
            }
            read_records()?.par_iter().try_for_each(Record::render)?;
        }
        _ => return Err("use freeze, questions or render".into()),
    }
    Ok(())
}

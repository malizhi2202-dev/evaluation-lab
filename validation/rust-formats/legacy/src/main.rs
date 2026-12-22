use easyexcel_writer::biff8::{Biff8Book, Biff8Cell, Biff8Value};
use std::fs;
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut book = Biff8Book::default();
    let sheet = book.sheet_mut("明细");
    for (i, t) in ["发票编号", "价税合计", "FP20260042"].iter().enumerate() {
        sheet.set(
            (i / 2) as u32,
            i % 2,
            Biff8Cell::general(Biff8Value::Text(t.to_string())),
        )?;
    }
    sheet.set(1, 1, Biff8Cell::general(Biff8Value::Number(11300.00)))?;
    fs::write("native.xls", book.to_cfb_bytes()?)?;
    // This fixture has only a Workbook stream. Preserve BIFF8 bytes but use 512-byte sectors.
    let mut input = cfb::open("native.xls")?;
    let mut workbook = input.open_stream("Workbook")?;
    let mut output = cfb::CompoundFile::create_with_version(
        cfb::Version::V3,
        fs::File::options()
            .read(true)
            .write(true)
            .create(true)
            .truncate(true)
            .open("compat.xls")?,
    )?;
    std::io::copy(&mut workbook, &mut output.create_stream("Workbook")?)?;
    output.flush()?;
    if let Some(path) = std::env::args().nth(1) {
        let doc = docboss_doc::read(&fs::read(path)?).expect("read DOC");
        let text = docboss_model::plain_text(&doc);
        println!("{text}");
        for field in ["发票编号", "价税合计", "FP20260042", "11300.00"] {
            assert!(text.contains(field));
        }
    }
    Ok(())
}

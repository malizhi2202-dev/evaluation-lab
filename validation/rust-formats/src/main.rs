use easyofd_core::{ContentObject, OfdPage, TextObject};
use easyofd_reader::OfdReader;
use easyofd_writer::OfdWriter;
use ppt_rs::generator::{create_pptx_with_content, SlideContent};
use pptx::{
    units::{Emu, ShapeId},
    Presentation, ShapeTree, Table,
};
use std::{error::Error, fs};

fn main() -> Result<(), Box<dyn Error>> {
    let mut deck = Presentation::new()?;
    let layouts = deck.slide_layouts()?;
    let mut other = Vec::new();
    let mut writer = OfdWriter::new();
    for (id, total) in [("FP20260042", "11300.00"), ("FP20260043", "890.75")] {
        let slide = deck.add_slide(&layouts[6])?;
        let mut table = Table::new(2, 2, Emu(7000000), Emu(2100000));
        for (i, v) in ["发票编号", "价税合计", id, total].iter().enumerate() {
            table.cell_mut(i / 2, i % 2).set_text(v);
        }
        let frame = ShapeTree::new_table_xml(
            ShapeId(3),
            "明细",
            2,
            2,
            Emu(900000),
            Emu(900000),
            Emu(7000000),
            Emu(2100000),
        );
        let (before, tail) = frame.split_once("<a:tbl>").unwrap();
        let (_, after) = tail.split_once("</a:tbl>").unwrap();
        let data = String::from_utf8(deck.slide_xml(&slide)?.to_vec())?;
        assert!(data.contains("</p:spTree>"));
        *deck.slide_xml_mut(&slide)? = data
            .replace(
                "</p:spTree>",
                &format!("{before}{}{after}</p:spTree>", table.to_xml_string()),
            )
            .into_bytes();
        let heading = format!("发票编号 {id}");
        let amount = format!("价税合计 {total}");
        other.push(SlideContent::new(&heading).add_bullet(&amount));
        let mut page = OfdPage::new(210., 297.);
        page.add_text(TextObject::new(20., 30., heading));
        page.add_text(TextObject::new(20., 50., amount));
        writer.add_page(page);
    }
    deck.save("table.pptx")?;
    fs::write("bullet.pptx", create_pptx_with_content("财务样本", other)?)?;
    writer.build_to_file("invoice.ofd")?;
    let read = OfdReader::open("invoice.ofd")?;
    assert_eq!(read.pages().len(), 2);
    for (page, (id, total)) in read
        .pages()
        .iter()
        .zip([("FP20260042", "11300.00"), ("FP20260043", "890.75")])
    {
        let actual: Vec<_> = page
            .content
            .iter()
            .filter_map(|c| match c {
                ContentObject::Text(t) => Some(t.text.as_str()),
                _ => None,
            })
            .collect();
        let expected = [format!("发票编号 {id}"), format!("价税合计 {total}")];
        assert_eq!(actual.len(), expected.len());
        for (field, value) in expected.iter().zip(actual) {
            format_check::check_field(field, value).expect("OFD field mismatch");
        }
    }
    println!("PASS OFD Chinese fields (text layer only)");
    if let Some(path) = std::env::args().nth(1) {
        let image = ofd_rs::ImageSource::auto_detect_default(fs::read(path)?).expect("page image");
        let ofd = ofd_rs::OfdWriter::from_images(vec![image])
            .build()
            .expect("OFD image");
        fs::write("scan.ofd", ofd)?;
    }
    Ok(())
}

// Fixed two-page fixture, not a general OFD serializer.
use std::{
    error::Error,
    fs::{self, File},
    io::Write,
};
use zip::{CompressionMethod, ZipWriter, write::SimpleFileOptions};

fn main() -> Result<(), Box<dyn Error>> {
    let font = fs::read("subset.ttf")?;
    let face = ttf_parser::Face::parse(&font, 0)?;
    let mut zip = ZipWriter::new(File::create("invoice.ofd")?);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let mut xml = |path: &str, tag: &str, body: &str| -> std::io::Result<()> {
        zip.start_file(path, options)?;
        let attrs = match tag {
            "OFD" => r#" Version="1.0" DocType="OFD""#,
            "Res" => r#" BaseLoc="Res""#,
            _ => "",
        };
        write!(
            zip,
            r#"<?xml version="1.0" encoding="UTF-8"?><ofd:{tag} xmlns:ofd="http://www.ofdspec.org/2016"{attrs}>{body}</ofd:{tag}>"#
        )
    };
    xml(
        "OFD.xml",
        "OFD",
        r#"<ofd:DocBody><ofd:DocInfo><ofd:DocID>EF9D83B3C730485996A6B46B16071ADC</ofd:DocID></ofd:DocInfo><ofd:DocRoot>Doc_0/Document.xml</ofd:DocRoot></ofd:DocBody>"#,
    )?;
    xml(
        "Doc_0/Document.xml",
        "Document",
        r#"<ofd:CommonData><ofd:MaxUnitID>9</ofd:MaxUnitID><ofd:PageArea><ofd:PhysicalBox>0 0 210 297</ofd:PhysicalBox></ofd:PageArea><ofd:PublicRes>PublicRes.xml</ofd:PublicRes></ofd:CommonData><ofd:Pages><ofd:Page ID="1" BaseLoc="Pages/Page_0/Content.xml"/><ofd:Page ID="2" BaseLoc="Pages/Page_1/Content.xml"/></ofd:Pages>"#,
    )?;
    xml(
        "Doc_0/PublicRes.xml",
        "Res",
        r#"<ofd:Fonts><ofd:Font ID="3" FontName="WenQuanYiMicroHei" FamilyName="WenQuanYi Micro Hei"><ofd:FontFile>subset.ttf</ofd:FontFile></ofd:Font></ofd:Fonts>"#,
    )?;
    for (p, lines) in [
        ["发票编号 FP20260042", "价税合计 11300.00"],
        ["发票编号 FP20260043", "价税合计 890.75"],
    ]
    .iter()
    .enumerate()
    {
        let layer = 4 + 3 * p;
        let mut objects = String::new();
        for (i, line) in lines.iter().enumerate() {
            let mut offsets = Vec::new();
            for c in line.chars() {
                let glyph = face.glyph_index(c).ok_or("missing glyph")?;
                let advance = face.glyph_hor_advance(glyph).ok_or("no advance")?;
                offsets.push(format!(
                    "{:.3}",
                    6. * f64::from(advance) / f64::from(face.units_per_em())
                ));
            }
            offsets.pop();
            objects.push_str(&format!(r#"<ofd:TextObject ID="{}" Boundary="20 {} 170 12" Font="3" Size="6"><ofd:TextCode X="0" Y="8" DeltaX="{}">{line}</ofd:TextCode></ofd:TextObject>"#,layer+1+i,30+i*20,offsets.join(" ")));
        }
        xml(
            &format!("Doc_0/Pages/Page_{p}/Content.xml"),
            "Page",
            &format!(
                r#"<ofd:Content><ofd:Layer ID="{layer}" Type="Body">{objects}</ofd:Layer></ofd:Content>"#
            ),
        )?;
    }
    zip.start_file("Doc_0/Res/subset.ttf", options)?;
    zip.write_all(&font)?;
    zip.finish()?;
    Ok(())
}

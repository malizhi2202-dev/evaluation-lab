use encoding_rs::{BIG5, GB18030, GBK};
use format_check::{check_field, decode_text, missing_glyphs, Issue};

#[test]
fn utf8_csv_and_bom() {
    let csv = "发票编号,价税合计\r\nFP00042,￥11300.00";
    for prefix in ["", "\u{feff}"] {
        let bytes = format!("{prefix}{csv}");
        assert_eq!(decode_text(bytes.as_bytes(), None).unwrap().1, csv);
    }
}
#[test]
fn utf16_bom() {
    for little in [true, false] {
        let text = "价税合计 · 臺灣 · 𠀀";
        let raw: Vec<_> = std::iter::once(0xfeff)
            .chain(text.encode_utf16())
            .flat_map(|u| {
                if little {
                    u.to_le_bytes()
                } else {
                    u.to_be_bytes()
                }
            })
            .collect();
        assert_eq!(decode_text(&raw, None).unwrap().1, text);
    }
}
#[test]
fn explicit_legacy_encodings() {
    for (e, t) in [(GBK, "发票编号"), (GB18030, "𠀀中文"), (BIG5, "發票編號")] {
        let (bytes, _, loss) = e.encode(t);
        assert!(!loss);
        assert_eq!(decode_text(&bytes, Some(e.name())).unwrap().1, t);
    }
    // Independent GBK fixture for 中文.
    assert_eq!(
        decode_text(&[0xd6, 0xd0, 0xce, 0xc4], Some("GBK"))
            .unwrap()
            .1,
        "中文"
    );
}
#[test]
fn reject_invalid_inputs() {
    assert_eq!(decode_text(&[0xd6, 0xd0], None), Err(Issue::InvalidBytes));
    assert_eq!(decode_text(&[0x81], Some("GBK")), Err(Issue::InvalidBytes));
    assert_eq!(
        decode_text(&[0xff, 0xfe, 0x2d], None),
        Err(Issue::InvalidBytes)
    );
    assert_eq!(
        decode_text(b"\xef\xbb\xbf123", Some("GBK")),
        Err(Issue::ConflictingBom)
    );
    assert_eq!(
        decode_text("坏�字".as_bytes(), None),
        Err(Issue::SuspiciousText)
    );
    assert_eq!(
        decode_text(&[0xff, 0xfe, 0, 0], None),
        Err(Issue::UnsupportedEncoding)
    );
}
#[test]
fn binary_files_never_transcoded() {
    for data in [
        include_bytes!("../samples/sample.doc").as_slice(),
        include_bytes!("../samples/native.xls"),
        include_bytes!("../samples/table.pdf"),
        include_bytes!("../samples/table.pptx"),
        include_bytes!("../samples/invoice.ofd"),
    ] {
        assert_eq!(decode_text(data, None), Err(Issue::BinaryContainer));
    }
}
#[test]
fn valid_utf8_can_still_be_wrong() {
    let source = "中文";
    let damaged = decode_text(source.as_bytes(), Some("GBK")).unwrap().1;
    let stored = decode_text(damaged.as_bytes(), None).unwrap().1;
    assert_eq!(check_field(source, &stored), Err(Issue::FieldMismatch));
    assert_eq!(check_field("FP00042", "FP42"), Err(Issue::FieldMismatch));
}
#[test]
fn check_font_for_actual_fields() {
    let path = std::env::var("FONT")
        .unwrap_or_else(|_| "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc".into());
    let bytes = std::fs::read(path).unwrap();
    let font = ttf_parser::Face::parse(&bytes, 2).unwrap();
    let value = "发票编号、价税合计：￥11300.00（臺灣）";
    assert!(missing_glyphs(&font, value).is_empty());
    let latin = std::fs::read(
        std::env::var("LATIN_FONT")
            .unwrap_or_else(|_| "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf".into()),
    )
    .unwrap();
    let wrong = ttf_parser::Face::parse(&latin, 0).unwrap();
    assert!(missing_glyphs(&wrong, value).contains(&'票'));
}

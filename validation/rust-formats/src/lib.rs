//! Validation helpers for bounded text inputs, not a binary document decoder.
use encoding_rs::{Encoding, BIG5, GB18030, GBK, UTF_16BE, UTF_16LE, UTF_8};
use std::borrow::Cow;

#[derive(Debug, PartialEq)]
pub enum Issue {
    BinaryContainer,
    UnsupportedEncoding,
    ConflictingBom,
    InvalidBytes,
    SuspiciousText,
    FieldMismatch,
}

/// No guessing between valid legacy encodings. The caller retains the original bytes.
pub fn decode_text<'a>(
    raw: &'a [u8],
    declared: Option<&str>,
) -> Result<(&'static str, Cow<'a, str>), Issue> {
    if raw.starts_with(b"PK\x03\x04")
        || raw.starts_with(b"%PDF-")
        || raw.starts_with(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1")
    {
        return Err(Issue::BinaryContainer);
    }
    if raw.starts_with(&[0xff, 0xfe, 0, 0]) || raw.starts_with(&[0, 0, 0xfe, 0xff]) {
        return Err(Issue::UnsupportedEncoding);
    }
    let hint = declared
        .map(|label| {
            let e = Encoding::for_label(label.as_bytes()).ok_or(Issue::UnsupportedEncoding)?;
            if [UTF_8, UTF_16LE, UTF_16BE, GBK, GB18030, BIG5].contains(&e) {
                Ok(e)
            } else {
                Err(Issue::UnsupportedEncoding)
            }
        })
        .transpose()?;
    let (encoding, skip) = match Encoding::for_bom(raw) {
        Some((bom, _)) if hint.is_some_and(|e| e != bom) => return Err(Issue::ConflictingBom),
        Some(found) => found,
        None => (hint.unwrap_or(UTF_8), 0),
    };
    let value = encoding
        .decode_without_bom_handling_and_without_replacement(&raw[skip..])
        .ok_or(Issue::InvalidBytes)?;
    if value.contains(['\0', '\u{fffd}']) {
        return Err(Issue::SuspiciousText);
    }
    Ok((encoding.name(), value))
}

/// Compare field values after document-format extraction. Do not silently normalize IDs.
pub fn check_field(expected: &str, actual: &str) -> Result<(), Issue> {
    if expected == actual {
        Ok(())
    } else {
        Err(Issue::FieldMismatch)
    }
}

pub fn missing_glyphs(font: &ttf_parser::Face<'_>, value: &str) -> Vec<char> {
    let mut missing: Vec<_> = value
        .chars()
        .filter(|c| !c.is_control() && font.glyph_index(*c).is_none())
        .collect();
    missing.sort_unstable();
    missing.dedup();
    missing
}

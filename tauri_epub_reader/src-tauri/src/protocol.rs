use std::path::Path;

use crate::{is_valid_cache_hash, xml_entities};

pub fn percent_decode(s: &str) -> String {
    let mut bytes = Vec::new();
    let mut chars = s.bytes();
    while let Some(b) = chars.next() {
        if b == b'%' {
            if let Some(h1) = chars.next() {
                if let Some(h2) = chars.next() {
                    if let Ok(val) = u8::from_str_radix(std::str::from_utf8(&[h1, h2]).unwrap_or(""), 16) {
                        bytes.push(val);
                        continue;
                    }
                    bytes.push(b'%');
                    bytes.push(h1);
                    bytes.push(h2);
                    continue;
                }
                bytes.push(b'%');
                bytes.push(h1);
                continue;
            }
            bytes.push(b'%');
        } else {
            bytes.push(b);
        }
    }
    String::from_utf8_lossy(&bytes).to_string()
}

/// Repair bare ampersands and named/unknown entities so a chapter parses
/// as strict XML: known named entities become their literal characters,
/// unknown names and stray '&' are escaped, numeric references pass
/// through. CDATA sections hold literal JS/CSS and are copied untouched.
pub fn fix_entities(text: &str) -> String {
    if !text.contains('&') {
        return text.to_string();
    }
    let mut out = String::with_capacity(text.len() + 64);
    let mut i = 0usize;
    while i < text.len() {
        if text[i..].starts_with("<![CDATA[") {
            match text[i..].find("]]>") {
                Some(p) => {
                    let end = i + p + 3;
                    out.push_str(&text[i..end]);
                    i = end;
                }
                None => {
                    out.push_str(&text[i..]);
                    break;
                }
            }
            continue;
        }
        if !text[i..].starts_with('&') {
            let remaining = &text[i..];
            let next_pos = match (remaining.find('&'), remaining.find("<![CDATA[")) {
                (Some(a), Some(b)) => Some(a.min(b)),
                (Some(a), None) => Some(a),
                (None, Some(b)) => Some(b),
                (None, None) => None,
            };
            match next_pos {
                Some(offset) if offset > 0 => {
                    out.push_str(&text[i..i + offset]);
                    i += offset;
                    continue;
                }
                Some(_) => {}
                None => {
                    out.push_str(&text[i..]);
                    break;
                }
            }
        }
        let rest = &text[i + 1..];
        let mut replaced: Option<String> = None;
        let first = rest.chars().next();
        match first {
            Some('#') => {
                let hex = rest[1..].starts_with('x') || rest[1..].starts_with('X');
                let digits_start = 1 + if hex { 1 } else { 0 };
                let digits: String = rest[digits_start..]
                    .chars()
                    .take_while(|c| if hex { c.is_ascii_hexdigit() } else { c.is_ascii_digit() })
                    .collect();
                let well_formed = !digits.is_empty()
                    && rest[digits_start + digits.len()..].starts_with(';');
                if well_formed {
                    let cp = u32::from_str_radix(&digits, if hex { 16 } else { 10 }).unwrap_or(0x110000);
                    let valid = xml_entities::is_valid_xml_codepoint(cp);
                    let consumed = 1 + digits_start + digits.len() + 1;
                    if valid {
                        out.push_str(&text[i..i + consumed]);
                    } else {
                        out.push('\u{FFFD}');
                    }
                    i += consumed;
                } else {
                    replaced = Some("&amp;".to_string());
                }
            }
            Some(c) if c.is_ascii_alphabetic() => {
                let name: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric()).collect();
                if name.len() <= 32 && rest[name.len()..].starts_with(';') {
                    let consumed = 1 + name.len() + 1;
                    match xml_entities::html_named_entity_char(&name) {
                        Some(ch) => out.push(ch),
                        None => {
                            if matches!(name.as_str(), "amp" | "lt" | "gt" | "quot" | "apos") {
                                out.push_str(&text[i..i + consumed]);
                            } else {
                                out.push_str("&amp;");
                                out.push_str(&name);
                                out.push(';');
                            }
                        }
                    }
                    i += consumed;
                } else {
                    replaced = Some("&amp;".to_string());
                }
            }
            _ => replaced = Some("&amp;".to_string()),
        }
        if let Some(esc) = replaced {
            out.push_str(&esc);
            i += 1;
        }
    }
    out
}

pub fn mime_for_path(path: &Path) -> &'static str {
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
    match ext.as_str() {
        "xhtml" | "html" | "htm" => "application/xhtml+xml",
        "xml" => "application/xml",
        "opf" => "application/oebps-package+xml",
        "ncx" => "application/x-dtbncx+xml",
        "css" => "text/css; charset=utf-8",
        "js" => "application/javascript; charset=utf-8",
        "json" => "application/json",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        _ => "application/octet-stream",
    }
}

pub fn is_xml_mime(mime: &str) -> bool {
    mime == "application/xhtml+xml"
        || mime == "application/xml"
        || mime == "application/oebps-package+xml"
        || mime == "application/x-dtbncx+xml"
        || mime.ends_with("+xml")
}

/// Body bytes for a folio-cache response: XML resources are repaired for
/// strict parsing when they are valid UTF-8, and passed through untouched
/// otherwise (binary-safe; never lossy).
pub fn xml_response_body(mime: &str, bytes: Vec<u8>) -> Vec<u8> {
    if is_xml_mime(mime) {
        match std::str::from_utf8(&bytes) {
            Ok(text) => strip_meta_refresh(&fix_entities(text)),
            Err(_) => bytes,
        }
    } else {
        bytes
    }
}

fn decode_tag_entities(tag: &str) -> String {
    let mut out = String::with_capacity(tag.len());
    let bytes = tag.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'&' {
            if let Some(semi) = tag[i + 1..].find(';') {
                let ent = &tag[i + 1..i + 1 + semi];
                if let Some(hex) = ent.strip_prefix("#x").or_else(|| ent.strip_prefix("#X")) {
                    if let Ok(cp) = u32::from_str_radix(hex, 16) {
                        if let Some(ch) = char::from_u32(cp) {
                            out.push(ch);
                            i += semi + 2;
                            continue;
                        }
                    }
                } else if let Some(dec) = ent.strip_prefix('#') {
                    if let Ok(cp) = dec.parse::<u32>() {
                        if let Some(ch) = char::from_u32(cp) {
                            out.push(ch);
                            i += semi + 2;
                            continue;
                        }
                    }
                }
            }
        }
        let ch_len = tag[i..].chars().next().map(|c| c.len_utf8()).unwrap_or(1);
        out.push_str(&tag[i..i + ch_len]);
        i += ch_len;
    }
    out
}

pub fn strip_meta_refresh(text: &str) -> Vec<u8> {
    if !text.to_ascii_lowercase().contains("<meta") {
        return text.as_bytes().to_vec();
    }
    let mut out = String::with_capacity(text.len());
    let lower = text.to_ascii_lowercase();
    let bytes_in = text.as_bytes();
    let mut i = 0usize;
    while i < text.len() {
        if lower[i..].starts_with("<meta") {
            let after = i + 5;
            let bounded = after >= text.len() || {
                match text[after..].chars().next() {
                    Some(c) => c.is_ascii_whitespace() || c == '/' || c == '>',
                    None => true,
                }
            };
            if bounded {
                let mut in_quote: Option<u8> = None;
                let mut end_rel: Option<usize> = None;
                for (idx, b) in bytes_in[i..].iter().enumerate() {
                    match (*b, in_quote) {
                        (b'"', None) => in_quote = Some(b'"'),
                        (b'"', Some(b'"')) => in_quote = None,
                        (b'\'', None) => in_quote = Some(b'\''),
                        (b'\'', Some(b'\'')) => in_quote = None,
                        (b'>', None) => { end_rel = Some(idx); break; }
                        _ => {}
                    }
                }
                if let Some(gt) = end_rel {
                    let tag = decode_tag_entities(&lower[i..i + gt]).to_ascii_lowercase();
                    let is_refresh = tag.contains("http-equiv") && tag.contains("refresh");
                    let tag_src = &text[i..i + gt + 1];
                    if is_refresh {
                        i += gt + 1;
                        continue;
                    }
                    out.push_str(tag_src);
                    i += gt + 1;
                    continue;
                }
                out.push_str(&text[i..]);
                break;
            }
        }
        let ch_len = text[i..].chars().next().map(|c| c.len_utf8()).unwrap_or(1);
        out.push_str(&text[i..i + ch_len]);
        i += ch_len;
    }
    out.into_bytes()
}

pub fn allowed_cors_origin(req_origin: &str, is_dev_origin: bool) -> String {
    let trusted = matches!(
        req_origin,
        "tauri://localhost"
            | "http://tauri.localhost"
            | "https://tauri.localhost"
            | "http://localhost"
            | "http://folio-cache.localhost"
    ) || is_dev_origin;
    if trusted {
        req_origin.to_string()
    } else {
        "tauri://localhost".to_string()
    }
}

pub fn chapter_response_csp() -> &'static str {
    "default-src 'none'; img-src folio-cache: http://folio-cache.localhost data: blob:; style-src 'unsafe-inline' folio-cache: http://folio-cache.localhost data:; font-src folio-cache: http://folio-cache.localhost data:; media-src folio-cache: http://folio-cache.localhost data: blob:; script-src 'none'; frame-ancestors 'self' tauri://localhost http://tauri.localhost https://tauri.localhost; base-uri 'none'; form-action 'none';"
}

pub fn embedded_font_bytes(rel: &str, app: &tauri::AppHandle) -> Option<Vec<u8>> {
    let name = embedded_font_asset_name(rel)?;
    let asset = app.asset_resolver().get(name)?;
    Some(asset.bytes.to_vec())
}

pub fn embedded_font_asset_name(rel: &str) -> Option<String> {
    let lower = rel.replace('\\', "/").to_lowercase();
    let idx = lower.rfind("vendor/fonts/")?;
    let name = &lower[idx..];
    if !(name.ends_with(".woff2") || name.ends_with(".woff")) {
        return None;
    }
    Some(name.to_string())
}

pub fn parse_cache_uri_hash_and_rel(host: &str, path_str: &str) -> (String, String) {
    if !host.is_empty()
        && host != "localhost"
        && !host.ends_with(".localhost")
        && host != "folio-cache"
        && is_valid_cache_hash(host)
    {
        (host.to_string(), path_str.trim_start_matches('/').to_string())
    } else {
        let trimmed = path_str.trim_start_matches('/');
        match trimmed.split_once('/') {
            Some((h, r)) => (h.to_string(), r.to_string()),
            None => (trimmed.to_string(), String::new()),
        }
    }
}

// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
  #[cfg(target_os = "windows")]
  {
    let curr = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").unwrap_or_default();
    if !curr.contains("msWebView2EnableSharedArrayBuffer") {
      let trimmed = curr.trim();
      let new_args = if trimmed.is_empty() {
        "--enable-features=msWebView2EnableSharedArrayBuffer --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection".to_string()
      } else if let Some(idx) = trimmed.find("--enable-features=") {
        let after = idx + "--enable-features=".len();
        let rest = &trimmed[after..];
        let sep = if rest.is_empty() || rest.starts_with(' ') { "" } else { "," };
        format!("{}msWebView2EnableSharedArrayBuffer{sep}{rest}", &trimmed[..after])
      } else {
        format!("{trimmed} --enable-features=msWebView2EnableSharedArrayBuffer")
      };
      std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", new_args);
    }
  }
  app_lib::run();
}

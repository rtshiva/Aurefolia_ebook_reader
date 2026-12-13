use std::path::PathBuf;
use tauri::Manager;

pub fn float32_to_wav_bytes(samples: &[f32], sample_rate: u32) -> Vec<u8> {
    let num_samples = samples.len();
    let data_len = num_samples * 2;
    let mut wav = Vec::with_capacity(44 + data_len);

    // RIFF header
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&((36 + data_len) as u32).to_le_bytes());
    wav.extend_from_slice(b"WAVE");

    // fmt subchunk
    wav.extend_from_slice(b"fmt ");
    wav.extend_from_slice(&16u32.to_le_bytes());
    wav.extend_from_slice(&1u16.to_le_bytes());  // 1 = PCM
    wav.extend_from_slice(&1u16.to_le_bytes());  // 1 = mono
    wav.extend_from_slice(&sample_rate.to_le_bytes());
    let byte_rate = sample_rate * 2;
    wav.extend_from_slice(&byte_rate.to_le_bytes());
    wav.extend_from_slice(&2u16.to_le_bytes());  // block align
    wav.extend_from_slice(&16u16.to_le_bytes()); // 16-bit

    // data subchunk
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&(data_len as u32).to_le_bytes());

    for &s in samples {
        let clamped = s.clamp(-1.0, 1.0);
        let sample_i16 = if clamped < 0.0 {
            (clamped * 32768.0) as i16
        } else {
            (clamped * 32767.0) as i16
        };
        wav.extend_from_slice(&sample_i16.to_le_bytes());
    }

    wav
}

pub fn resolve_tts_model_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    // 1. Bundle resource directory: app.path().resource_dir()
    if let Ok(res_dir) = app.path().resource_dir() {
        let p = res_dir.join("models").join("kitten_tts_mini_v0_8.onnx");
        if p.is_file() {
            return Some(p);
        }
        let p2 = res_dir.join("kitten_tts_mini_v0_8.onnx");
        if p2.is_file() {
            return Some(p2);
        }
    }
    // 2. Relative to current executable
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            let p = exe_dir.join("models").join("kitten_tts_mini_v0_8.onnx");
            if p.is_file() {
                return Some(p);
            }
            let p2 = exe_dir.join("kitten_tts_mini_v0_8.onnx");
            if p2.is_file() {
                return Some(p2);
            }
            // If running target/release/app.exe or target/debug/app.exe -> src-tauri/models
            if let Some(target_dir) = exe_dir.parent() {
                if let Some(src_tauri_dir) = target_dir.parent() {
                    let p3 = src_tauri_dir.join("models").join("kitten_tts_mini_v0_8.onnx");
                    if p3.is_file() {
                        return Some(p3);
                    }
                }
            }
        }
    }
    // 3. Dev / working directory relative paths
    for candidate in [
        "models/kitten_tts_mini_v0_8.onnx",
        "src-tauri/models/kitten_tts_mini_v0_8.onnx",
        "../src-tauri/models/kitten_tts_mini_v0_8.onnx",
    ] {
        let p = PathBuf::from(candidate);
        if p.is_file() {
            return Some(p);
        }
    }
    // 4. App data directory
    if let Ok(data_dir) = app.path().app_data_dir() {
        let p = data_dir.join("models").join("kitten_tts_mini_v0_8.onnx");
        if p.is_file() {
            return Some(p);
        }
    }
    None
}

#[derive(serde::Serialize, Clone, Debug, PartialEq)]
pub struct TtsBackendInfo {
    pub backend: String,
    pub logical_cores: usize,
    pub configured_threads: usize,
}

struct TtsSessionState {
    session: ort::session::Session,
    configured_threads: usize,
}

static TTS_SESSION: std::sync::Mutex<Option<TtsSessionState>> = std::sync::Mutex::new(None);
pub static TTS_DESIRED_THREADS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
static ORT_ENV: std::sync::OnceLock<Result<ort::environment::Environment, String>> = std::sync::OnceLock::new();

pub fn default_tts_threads() -> usize {
    std::thread::available_parallelism()
        .map(|n| (n.get() / 2).clamp(2, 8))
        .unwrap_or(4)
}

pub fn get_logical_cores() -> usize {
    std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
}

pub fn get_target_threads(desired: Option<usize>) -> usize {
    match desired {
        Some(t) if t > 0 => t.clamp(1, 16),
        _ => {
            let stored = TTS_DESIRED_THREADS.load(std::sync::atomic::Ordering::Relaxed);
            if stored > 0 {
                stored
            } else {
                default_tts_threads()
            }
        }
    }
}

fn init_or_reconfigure_session(
    app: &tauri::AppHandle,
    desired_threads: Option<usize>,
) -> Result<TtsBackendInfo, String> {
    let logical_cores = get_logical_cores();
    let target_threads = get_target_threads(desired_threads);
    TTS_DESIRED_THREADS.store(target_threads, std::sync::atomic::Ordering::SeqCst);

    let mut lock = TTS_SESSION.lock().map_err(|e| format!("Mutex poisoned: {e}"))?;

    if let Some(ref current) = *lock {
        if current.configured_threads == target_threads {
            return Ok(TtsBackendInfo {
                backend: "native-rust-ort".to_string(),
                logical_cores,
                configured_threads: target_threads,
            });
        }
    }

    let model_path = resolve_tts_model_path(app)
        .ok_or_else(|| "KittenTTS model file kitten_tts_mini_v0_8.onnx not found".to_string())?;

    let env = ORT_ENV
        .get_or_init(|| {
            ort::init()
                .with_name("FolioTTS")
                .build()
                .map_err(|e| format!("Failed to initialize ORT environment: {e}"))
        })
        .as_ref()
        .map_err(|e| e.clone())?;

    let session = ort::session::Session::builder(env)
        .map_err(|e| format!("Failed to create ORT SessionBuilder: {e}"))?
        .with_intra_threads(target_threads)
        .map_err(|e| format!("Failed to set intra threads: {e}"))?
        .commit_from_file(model_path)
        .map_err(|e| format!("Failed to load ONNX model: {e}"))?;

    *lock = Some(TtsSessionState {
        session,
        configured_threads: target_threads,
    });

    Ok(TtsBackendInfo {
        backend: "native-rust-ort".to_string(),
        logical_cores,
        configured_threads: target_threads,
    })
}

#[tauri::command]
pub fn tts_get_backend_info() -> TtsBackendInfo {
    let logical_cores = get_logical_cores();
    let desired = TTS_DESIRED_THREADS.load(std::sync::atomic::Ordering::Relaxed);
    let configured_threads = if desired > 0 {
        desired
    } else if let Ok(lock) = TTS_SESSION.try_lock() {
        if let Some(ref state) = *lock {
            state.configured_threads
        } else {
            default_tts_threads()
        }
    } else {
        default_tts_threads()
    };
    TtsBackendInfo {
        backend: "native-rust-ort".to_string(),
        logical_cores,
        configured_threads,
    }
}

#[tauri::command]
pub async fn tts_configure_backend(
    app: tauri::AppHandle,
    threads: Option<usize>,
) -> Result<TtsBackendInfo, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let logical_cores = get_logical_cores();
        let target_threads = match threads {
            Some(t) if t > 0 => t.clamp(1, 16),
            _ => default_tts_threads(),
        };
        TTS_DESIRED_THREADS.store(target_threads, std::sync::atomic::Ordering::SeqCst);

        if let Ok(lock) = TTS_SESSION.try_lock() {
            if let Some(ref current) = *lock {
                if current.configured_threads == target_threads {
                    return Ok(TtsBackendInfo {
                        backend: "native-rust-ort".to_string(),
                        logical_cores,
                        configured_threads: target_threads,
                    });
                }
            }
            drop(lock);
            init_or_reconfigure_session(&app, Some(target_threads))
        } else {
            Ok(TtsBackendInfo {
                backend: "native-rust-ort".to_string(),
                logical_cores,
                configured_threads: target_threads,
            })
        }
    })
    .await
    .map_err(|e| format!("Configure backend task failed: {e}"))?
}

#[tauri::command]
pub async fn tts_run_inference(
    app: tauri::AppHandle,
    input_ids: Vec<i64>,
    style: Vec<f32>,
    style_shape: Option<Vec<usize>>,
    speed: Option<f32>,
) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let target_threads = get_target_threads(None);
        let mut lock = TTS_SESSION.lock().map_err(|e| format!("Mutex poisoned: {e}"))?;
        let needs_reconfig = match *lock {
            Some(ref state) => state.configured_threads != target_threads,
            None => true,
        };
        if needs_reconfig {
            drop(lock);
            init_or_reconfigure_session(&app, None)?;
            lock = TTS_SESSION.lock().map_err(|e| format!("Mutex poisoned: {e}"))?;
        }
        let state = lock.as_mut().ok_or_else(|| "TTS session failed to initialize".to_string())?;

        let seq_len = input_ids.len();
        if seq_len == 0 {
            return Err("input_ids cannot be empty".to_string());
        }

        let style_dim = if let Some(ref sh) = style_shape {
            if sh.len() >= 2 { sh[1] } else { style.len() }
        } else {
            style.len()
        };

        let speed_val = speed.unwrap_or(1.0);
        if !speed_val.is_finite() || speed_val <= 0.0 {
            return Err("Invalid speech rate".to_string());
        }
        let speed_val = speed_val.clamp(0.5, 2.0);

        use ort::value::Tensor;
        let input_ids_tensor = Tensor::from_array(([1usize, seq_len], input_ids.into_boxed_slice()))
            .map_err(|e| format!("Failed to create input_ids tensor: {e}"))?;
        let style_tensor = Tensor::from_array(([1usize, style_dim], style.into_boxed_slice()))
            .map_err(|e| format!("Failed to create style tensor: {e}"))?;
        let speed_tensor = Tensor::from_array(([1usize], vec![speed_val].into_boxed_slice()))
            .map_err(|e| format!("Failed to create speed tensor: {e}"))?;

        let outputs = state.session.run(ort::inputs![
            "input_ids" => input_ids_tensor,
            "style" => style_tensor,
            "speed" => speed_tensor,
        ]).map_err(|e| format!("ONNX inference error: {e}"))?;

        let (_, output_val) = outputs.into_iter().next().ok_or("No output tensor from TTS model")?;
        let (_shape, slice) = output_val.try_extract_tensor::<f32>()
            .map_err(|e| format!("Failed to extract audio tensor: {e}"))?;

        const AUDIO_TRIM: usize = 5000;
        let trimmed_len = slice.len().saturating_sub(AUDIO_TRIM);
        let samples = &slice[..trimmed_len];

        let wav_bytes = float32_to_wav_bytes(samples, 24000);
        Ok(tauri::ipc::Response::new(wav_bytes))
    })
    .await
    .map_err(|e| format!("Inference task failed: {e}"))?
}

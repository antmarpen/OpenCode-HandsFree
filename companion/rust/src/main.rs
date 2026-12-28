//! Background wake listener for OpenCode HandsFree (Windows).
//!
//! The plugin itself stays JavaScript (gui/); this companion is the small
//! native half. It drives the built-in Windows speech recognizer
//! (System.Speech) through a one-shot PowerShell grammar containing only the
//! wake phrases, so there is no model download and the binary stays tiny.
//! On a match it launches OpenCode Desktop, the OpenCode CLI, or the OpenCode
//! web UI in the browser, per config.
//!
//! Honest limit: it opens the app/terminal; it cannot press the conversation
//! button inside OpenCode Desktop (no external plugin API).

mod audio;
mod config;
mod phrase;
mod sha256;

use config::{parse_config, Config, Target};
use std::path::PathBuf;
use std::process::Command;
use std::time::{Duration, Instant};

fn config_path() -> PathBuf {
    if let Some(arg) = std::env::args().nth(1) {
        return PathBuf::from(arg);
    }
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
        .unwrap_or_else(|| PathBuf::from("."));
    // companion/rust/target/release/<exe> -> companion/wake-listener.config.json
    for candidate in [
        exe_dir.join("wake-listener.config.json"),
        exe_dir.join("../../wake-listener.config.json"),
        exe_dir.join("../../../wake-listener.config.json"),
    ] {
        if candidate.exists() {
            return candidate;
        }
    }
    exe_dir.join("wake-listener.config.json")
}

fn recognize_once(phrases: &[String]) -> Option<(String, f64)> {
    let choices = phrases
        .iter()
        .map(|p| format!("'{}'", p.replace('\'', "''")))
        .collect::<Vec<_>>()
        .join(",");
    let script = format!(
        "Add-Type -AssemblyName System.Speech; \
         $r = New-Object System.Speech.Recognition.SpeechRecognitionEngine; \
         $c = New-Object System.Speech.Recognition.Choices; \
         @({choices}) | ForEach-Object {{ $c.Add($_) }}; \
         $g = New-Object System.Speech.Recognition.Grammar((New-Object System.Speech.Recognition.GrammarBuilder($c))); \
         $r.LoadGrammar($g); $r.SetInputToDefaultAudioDevice(); \
         $result = $r.Recognize(); \
         if ($result) {{ Write-Output ($result.Text + '|' + $result.Confidence) }}"
    );
    let output = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&output.stdout);
    let (heard, confidence) = text.trim().rsplit_once('|')?;
    Some((heard.trim().to_string(), confidence.trim().parse().unwrap_or(0.0)))
}

fn launch(config: &Config) {
    match config.target {
        Target::Desktop => {
            let candidates = [
                config.desktop_path.clone(),
                format!(
                    "{}\\Programs\\OpenCode\\OpenCode.exe",
                    std::env::var("LOCALAPPDATA").unwrap_or_default()
                ),
                format!(
                    "{}\\OpenCode\\OpenCode.exe",
                    std::env::var("ProgramFiles").unwrap_or_default()
                ),
            ];
            for candidate in candidates.iter().filter(|c| !c.is_empty()) {
                if std::path::Path::new(candidate).exists() {
                    let _ = Command::new(candidate).spawn();
                    return;
                }
            }
            eprintln!("OpenCode Desktop not found; set openCodeDesktopPath in the config.");
        }
        Target::Web => {
            // Open the local OpenCode web UI in the default browser.
            let _ = Command::new("powershell.exe")
                .args([
                    "-NoProfile",
                    "-Command",
                    &format!(
                        "Start-Process '{}'",
                        config.web_url.replace('\'', "''")
                    ),
                ])
                .spawn();
        }
        Target::Cli => {
            // New terminal window running the OpenCode CLI.
            let _ = Command::new("powershell.exe")
                .args([
                    "-NoProfile",
                    "-Command",
                    &format!(
                        "Start-Process powershell -ArgumentList '-NoExit','-Command','{}'",
                        config.cli_command.replace('\'', "''")
                    ),
                ])
                .spawn();
        }
    }
}

/// Native utility subcommands (work on any OS): the hot paths the plugin
/// must do in JS because the host only loads Psychoscript, available in Rust
/// for companion/tooling use. Returns true when a subcommand ran.
fn run_utility(args: &[String]) -> bool {
    match args.get(1).map(String::as_str) {
        Some("verify-model") => {
            let (Some(file), Some(digest), Some(bytes)) =
                (args.get(2), args.get(3), args.get(4))
            else {
                eprintln!("usage: verify-model <file> <sha256> <bytes>");
                std::process::exit(2);
            };
            let data = std::fs::read(file).unwrap_or_else(|e| {
                eprintln!("cannot read {file}: {e}");
                std::process::exit(2);
            });
            let expected: u64 = bytes.parse().unwrap_or_else(|_| {
                eprintln!("bytes must be a number");
                std::process::exit(2);
            });
            match sha256::verify_model(&data, digest, expected) {
                Ok(()) => println!("ok: {file} matches size and sha256"),
                Err(e) => {
                    eprintln!("verification failed: {e}");
                    std::process::exit(1);
                }
            }
            true
        }
        Some("wav-peak") => {
            let Some(file) = args.get(2) else {
                eprintln!("usage: wav-peak <file.wav>");
                std::process::exit(2);
            };
            let data = std::fs::read(file).unwrap_or_else(|e| {
                eprintln!("cannot read {file}: {e}");
                std::process::exit(2);
            });
            match audio::wav_peak(&data) {
                Some(peak) => println!("{peak:.6}"),
                None => {
                    eprintln!("not a supported PCM WAV");
                    std::process::exit(1);
                }
            }
            true
        }
        Some("base64") => {
            let Some(file) = args.get(2) else {
                eprintln!("usage: base64 <file>");
                std::process::exit(2);
            };
            let data = std::fs::read(file).unwrap_or_else(|e| {
                eprintln!("cannot read {file}: {e}");
                std::process::exit(2);
            });
            println!("{}", audio::base64_encode(&data));
            true
        }
        _ => false,
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if run_utility(&args) {
        return;
    }
    if !cfg!(windows) {
        eprintln!("opencode-wake-listener currently supports Windows only (System.Speech).");
        std::process::exit(1);
    }
    let path = config_path();
    let json = std::fs::read_to_string(&path).unwrap_or_else(|_| "{}".to_string());
    let config = parse_config(&json);
    println!(
        "Listening for: {} (target: {:?})",
        config.phrases.join(", "),
        config.target
    );
    let mut last_launch: Option<Instant> = None;
    loop {
        let Some((heard, confidence)) = recognize_once(&config.phrases) else {
            std::thread::sleep(Duration::from_millis(500));
            continue;
        };
        if confidence < config.confidence {
            continue;
        }
        if !config
            .phrases
            .iter()
            .any(|phrase| phrase::matches_phrase(&heard, phrase))
        {
            continue;
        }
        if let Some(at) = last_launch {
            if at.elapsed() < Duration::from_secs(config.cooldown_seconds) {
                continue;
            }
        }
        last_launch = Some(Instant::now());
        println!("Heard '{heard}' ({confidence:.2}) - launching");
        launch(&config);
    }
}

//! Arrow Buddy's ears: Windows' own dictation (Windows.Media.SpeechRecognition). It runs on Microsoft's online
//! speech service that ships with Windows (Settings > Privacy > Speech > Online speech recognition), so it is free,
//! accurate and needs no key or download. Listens for one sentence and prints JSON lines:
//!   ready | partial {text} | final {text} | unsure {text} | none | error {code, text}
//! "stop" on stdin ends it early.

use serde_json::json;
use std::io::{BufRead, Write};
use windows::core::{Error, HSTRING, HRESULT};
use windows::Foundation::{TimeSpan, TypedEventHandler};
use windows::Media::SpeechRecognition::*;
use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};

fn say(v: serde_json::Value) {
    let mut out = std::io::stdout().lock();
    let _ = writeln!(out, "{v}");
    let _ = out.flush();
}

fn main() {
    unsafe { let _ = RoInitialize(RO_INIT_MULTITHREADED); }
    if let Err(e) = run() {
        say(json!({ "t": "error", "code": format!("{:#010x}", e.code().0 as u32), "text": e.message().to_string() }));
        std::process::exit(1);
    }
}

fn run() -> windows::core::Result<()> {
    let rec = SpeechRecognizer::new()?;
    let dictation = SpeechRecognitionTopicConstraint::Create(SpeechRecognitionScenario::Dictation, &HSTRING::from("dictation"))?;
    rec.Constraints()?.Append(&dictation)?;
    let compiled = rec.CompileConstraintsAsync()?.get()?;
    if compiled.Status()? != SpeechRecognitionResultStatus::Success {
        return Err(Error::new(HRESULT(0x80045509u32 as i32), "Windows dictation is not available"));
    }
    let t = rec.Timeouts()?;
    t.SetInitialSilenceTimeout(TimeSpan { Duration: 80_000_000 })?;   // 8 s to start talking
    t.SetEndSilenceTimeout(TimeSpan { Duration: 9_000_000 })?;        // 0.9 s of quiet ends the sentence
    t.SetBabbleTimeout(TimeSpan { Duration: 0 })?;

    rec.HypothesisGenerated(&TypedEventHandler::new(|_, a: &Option<SpeechRecognitionHypothesisGeneratedEventArgs>| {
        if let Some(a) = a { say(json!({ "t": "partial", "text": a.Hypothesis()?.Text()?.to_string() })); }
        Ok(())
    }))?;

    let op = rec.RecognizeAsync()?;
    let cancel = op.clone();
    std::thread::spawn(move || {
        for line in std::io::stdin().lock().lines() {
            match line { Ok(l) if l.trim() == "stop" => { let _ = cancel.Cancel(); break; } Ok(_) => {} Err(_) => break }
        }
    });
    say(json!({ "t": "ready" }));
    let r = match op.get() { Ok(r) => r, Err(_) => { say(json!({ "t": "none" })); return Ok(()) } };   // cancelled
    let text = r.Text()?.to_string();
    if r.Status()? != SpeechRecognitionResultStatus::Success || text.trim().is_empty() {
        say(json!({ "t": "none", "status": r.Status()?.0 }));
    } else if r.Confidence()? == SpeechRecognitionConfidence::Rejected {
        say(json!({ "t": "unsure", "text": text }));
    } else {
        say(json!({ "t": "final", "text": text }));
    }
    Ok(())
}

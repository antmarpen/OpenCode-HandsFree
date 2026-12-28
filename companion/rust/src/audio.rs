//! Native audio utilities for the hot paths the plugin does in JavaScript
//! (WAV peak scanning and base64 for local transcription). The plugin itself
//! must stay JS — the host plugin API only loads Psychoscript — but the same
//! work is available natively here for companion/tooling use:
//! `opencode-wake-listener wav-peak <file.wav>` and
//! `opencode-wake-listener base64 <file>`.

/// Peak absolute sample (0.0..=1.0) of a 16-bit or 8-bit PCM WAV, mirroring
/// gui/lib/wav.js. Returns None for non-WAV or unsupported input.
pub fn wav_peak(bytes: &[u8]) -> Option<f64> {
    if bytes.len() < 44 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return None;
    }
    let mut bits_per_sample = 0u16;
    let mut data: Option<&[u8]> = None;
    let mut offset = 12usize;
    while offset + 8 <= bytes.len() {
        let id = &bytes[offset..offset + 4];
        let size = u32::from_le_bytes([
            bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7],
        ]) as usize;
        let body_start = offset + 8;
        let body_end = (body_start + size).min(bytes.len());
        match id {
            b"fmt " if body_end - body_start >= 16 => {
                bits_per_sample =
                    u16::from_le_bytes([bytes[body_start + 14], bytes[body_start + 15]]);
            }
            b"data" => data = Some(&bytes[body_start..body_end]),
            _ => {}
        }
        // Chunks are word-aligned.
        offset = body_start + size + (size % 2);
    }
    let data = data?;
    let mut peak = 0.0f64;
    match bits_per_sample {
        16 => {
            for pair in data.chunks_exact(2) {
                let sample = i16::from_le_bytes([pair[0], pair[1]]) as f64 / 32768.0;
                peak = peak.max(sample.abs());
            }
        }
        8 => {
            for &byte in data {
                let sample = (byte as f64 - 128.0) / 128.0;
                peak = peak.max(sample.abs());
            }
        }
        _ => return None,
    }
    Some(peak)
}

const BASE64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/// Standard base64 encoding (with padding), mirroring gui/lib/base64.js.
pub fn base64_encode(data: &[u8]) -> String {
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | b[2] as u32;
        out.push(BASE64[(n >> 18) as usize & 63] as char);
        out.push(BASE64[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 {
            BASE64[(n >> 6) as usize & 63] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            BASE64[n as usize & 63] as char
        } else {
            '='
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wav16(samples: &[i16]) -> Vec<u8> {
        let data_len = samples.len() * 2;
        let mut bytes = Vec::new();
        bytes.extend_from_slice(b"RIFF");
        bytes.extend_from_slice(&(36 + data_len as u32).to_le_bytes());
        bytes.extend_from_slice(b"WAVEfmt ");
        bytes.extend_from_slice(&16u32.to_le_bytes());
        bytes.extend_from_slice(&1u16.to_le_bytes()); // PCM
        bytes.extend_from_slice(&1u16.to_le_bytes()); // mono
        bytes.extend_from_slice(&16000u32.to_le_bytes());
        bytes.extend_from_slice(&32000u32.to_le_bytes());
        bytes.extend_from_slice(&2u16.to_le_bytes());
        bytes.extend_from_slice(&16u16.to_le_bytes());
        bytes.extend_from_slice(b"data");
        bytes.extend_from_slice(&(data_len as u32).to_le_bytes());
        for sample in samples {
            bytes.extend_from_slice(&sample.to_le_bytes());
        }
        bytes
    }

    #[test]
    fn wav_peak_finds_loudest_sample() {
        assert_eq!(wav_peak(&wav16(&[0, 16384, -8192])), Some(0.5));
        assert_eq!(wav_peak(&wav16(&[0, 0])), Some(0.0));
        assert_eq!(wav_peak(b"not a wav"), None);
    }

    #[test]
    fn base64_matches_rfc4648_vectors() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
        assert_eq!(base64_encode(b"foobar"), "Zm9vYmFy");
    }
}

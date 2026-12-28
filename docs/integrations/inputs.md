# Known input integrations

Settings path: **Settings > Voice > Input**.

## Index

- [Local whisper.cpp (`whisper-cli`)](#local-whispercpp-whisper-cli)
- [OpenAI-compatible cloud transcription](#openai-compatible-cloud-transcription)

## Local whisper.cpp (`whisper-cli`)

Status: tested on Windows.

| Setting | Value |
| --- | --- |
| Engine | Local |
| Speech-to-text binary | Path or command name, for example `C:\Tools\whisper.cpp\whisper-cli.exe` |
| Model | Path to the ggml/gguf model, for example `C:\Tools\whisper.cpp\models\ggml-base.bin` |
| Language | `auto` or an ISO code, for example `vi` for Vietnamese |

Notes:

- The binary must support `-m`, `-f`, `-otxt` and `-of`.
- The plugin writes a temporary WAV in its temp directory and removes it after the request.
- Windows is tested. macOS and Linux use `/bin/sh` and `base64` and are not tested yet.

## OpenAI-compatible cloud transcription

Status: supported through the OpenAI `/audio/transcriptions` contract.

| Setting | Value |
| --- | --- |
| Engine | Cloud |
| OpenCode provider | Pick a configured provider, or Manual |
| URL | Provider base URL, for example `https://api.openai.com/v1` |
| API key | Only for Manual; stored in the OS keychain |
| Model | Select an audio model from the provider list |
| Language | `auto` or an ISO code |

Notes:

- The plugin sends multipart audio to `/audio/transcriptions`.
- Cloud requests leave the machine, so check your provider's privacy policy.

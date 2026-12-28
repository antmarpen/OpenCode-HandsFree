# Known output integrations

Settings path: **Settings > Voice > Output**.

Choose **Engine** first. Local output also has **Local audio source**.

## Index

- [System voices](#system-voices)
- [External TTS program](#external-tts-program)
- [Local OpenAI-compatible server (VieNeu-TTS)](#local-openai-compatible-server-vieneu-tts)
- [OpenAI-compatible cloud speech](#openai-compatible-cloud-speech)

## System voices

Status: tested on Windows.

| Setting | Value |
| --- | --- |
| Engine | Local |
| Local audio source | System voices |
| Voice | Pick an installed OS voice |
| Rate | Multiplier from 0.25 to 4, where 1 is normal |

Notes:

- Uses the host `Audio.SpeakAsync` player.
- macOS and Linux depend on the OS voices exposed by the host and are not tested yet.
- Ducking is not available for OS speech; barge-in stops playback.

## External TTS program

Status: unit tested with a mocked process; real Desktop testing is pending.

| Setting | Value |
| --- | --- |
| Engine | Local |
| Local audio source | External program |
| Local TTS program | Path or command name of the executable or wrapper |
| Arguments | Optional arguments; quote values that contain spaces |

Contract:

- The program receives each reply chunk as UTF-8 on stdin.
- It must print a base64 WAV on stdout.
- Arguments are passed as separate tokens without a shell, so metacharacters are not expanded.
- Output is bounded to 8 MiB of WAV and the process has a 120 second timeout.
- The program runs with your user permissions and receives reply text, so only use a program you trust.
- The local rate multiplier is not forwarded to the program.

Example:

| Field | Value |
| --- | --- |
| Local TTS program | `python.exe` |
| Arguments | `C:\Tools\tts-wrapper.py --voice "Mai Anh"` |

## Local OpenAI-compatible server (VieNeu-TTS)

Status: tested with a VieNeu-TTS v3 Turbo local container and Windows WAV playback; full Desktop UI testing is pending.

Start the server, for example from the VieNeu-TTS repository:

```powershell
docker compose -f docker/docker-compose.yml --profile api-cpu up
```

Then configure the plugin:

| Setting | Value |
| --- | --- |
| Engine | Local |
| Local audio source | OpenAI-compatible server |
| Server URL | `http://127.0.0.1:8000/v1` |
| Model | `vieneu-v3-turbo` |
| Voice | For example `Mai Anh` |
| Audio format | `wav` |
| Speed | Leave empty |

Notes:

- The plugin posts to `/audio/speech` and only accepts loopback HTTP(S) URLs.
- No `Authorization` header is sent; the server must not require an API key.
- VieNeu-TTS local supports `wav` and `pcm`; `mp3` returns HTTP 400.
- VieNeu-TTS currently ignores the optional `speed` field.
- Streaming WAV headers with unknown sizes are normalized before playback by the plugin.

## OpenAI-compatible cloud speech

Status: supported through the OpenAI `/audio/speech` contract.

| Setting | Value |
| --- | --- |
| Engine | Cloud |
| OpenCode provider | Pick a configured provider, or Manual |
| URL | Provider base URL, for example `https://api.openai.com/v1` |
| API key | Only for Manual; stored in the OS keychain |
| Model | Select a TTS model from the provider list |
| Voice | Provider voice id |
| Audio format | `mp3` by default, or another format supported by the provider |
| Speed | Optional multiplier from 0.25 to 4; empty uses the provider default |

Notes:

- The plugin sends JSON to `/audio/speech` with the provider credential.
- If the provider returns JSON or text instead of audio, the plugin reports a playable-audio error.
- Cloud requests leave the machine, so check your provider's privacy policy.

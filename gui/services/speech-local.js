const { decodeBase64, concatBytes } = require("../lib/base64");
const { yieldToHost } = require("../lib/cooperate");
const {
    MAX_WAV_BYTES,
    MAX_STDOUT_BYTES,
    MAX_STDERR_BYTES,
    cleanBase64,
    base64ByteLength,
    validWavBytes,
} = require("../lib/local-tts");

const TIMEOUT_SECONDS = 120;
/** Base64 characters decoded per host slice; must be a multiple of 4. */
const DECODE_CHARS = 64 * 1024;

async function decodeWav(clean) {
    const parts = [];
    for (let from = 0; from < clean.length; from += DECODE_CHARS) {
        const to = Math.min(clean.length, from + DECODE_CHARS);
        parts.push(decodeBase64(clean.slice(from, to)));
        if (to < clean.length) await yieldToHost();
    }
    return concatBytes(parts);
}

/**
 * Runs a configured local TTS program: reply text goes to stdin as UTF-8, base64 WAV comes on
 * stdout. Processes are tracked so Stop and disposal kill in-flight and prefetched synthesis.
 */
function createLocalSpeech(rt) {
    const active = new Set();

    function killAll() {
        for (const handle of active) {
            try {
                handle.Kill();
            } catch {}
        }
        active.clear();
    }

    async function synthesize(text, program, args = []) {
        let handle;
        try {
            handle = rt.Process.Spawn({
                program,
                args: Array.isArray(args) ? args.slice() : [],
                stdin: text,
                timeout: TIMEOUT_SECONDS,
                encoding: "bytes",
            });
        } catch {
            throw new Error(rt.I18n.T("error.localCommandFailed"));
        }
        active.add(handle);

        let stdoutBytes = 0;
        let stderrBytes = 0;
        let overflow = false;
        const chunks = [];
        const connection =
            handle.OutputBytes && typeof handle.OutputBytes.Connect === "function"
                ? handle.OutputBytes.Connect((stream, bytes) => {
                      const size = bytes && typeof bytes.byteLength === "number" ? bytes.byteLength : 0;
                      if (stream === "stdout") {
                          stdoutBytes += size;
                          if (stdoutBytes > MAX_STDOUT_BYTES) {
                              overflow = true;
                              try {
                                  handle.Kill();
                              } catch {}
                              return;
                          }
                          if (!bytes) return;
                          let piece = "";
                          for (let index = 0; index < bytes.byteLength; index++) {
                              piece += String.fromCharCode(bytes[index]);
                          }
                          chunks.push(piece);
                      } else if (stream === "stderr") {
                          stderrBytes += size;
                          if (stderrBytes > MAX_STDERR_BYTES) {
                              overflow = true;
                              try {
                                  handle.Kill();
                              } catch {}
                          }
                      }
                  })
                : null;

        try {
            const exit = await handle.WaitAsync();
            if (overflow) throw new Error(rt.I18n.T("error.localCommandTooLarge"));
            if (exit && exit.timedOut) throw new Error(rt.I18n.T("error.timedOut"));
            if (exit && exit.killed) throw new Error("local TTS cancelled");
            if (exit && exit.error) throw new Error(rt.I18n.T("error.localCommandFailed"));
            if (!exit || exit.code !== 0) {
                const code = exit && exit.code !== undefined && exit.code !== null ? exit.code : "unknown";
                throw new Error(
                    `${rt.I18n.T("error.localCommandFailed")}: ${rt.I18n.T("error.exitCode", { code })}`
                );
            }
            if (stdoutBytes === 0) throw new Error(rt.I18n.T("error.localCommandNoAudio"));
            const clean = cleanBase64(chunks.join(""));
            if (!clean) throw new Error(rt.I18n.T("error.localCommandBadAudio"));
            if (base64ByteLength(clean) > MAX_WAV_BYTES) {
                throw new Error(rt.I18n.T("error.localCommandTooLarge"));
            }
            const bytes = await decodeWav(clean);
            if (!validWavBytes(bytes)) throw new Error(rt.I18n.T("error.localCommandBadAudio"));
            return { bytes, mime: "audio/wav" };
        } finally {
            if (connection && typeof connection.Disconnect === "function") {
                connection.Disconnect();
            }
            active.delete(handle);
        }
    }

    function cancel() {
        killAll();
    }

    return { synthesize, cancel };
}

module.exports = { createLocalSpeech, TIMEOUT_SECONDS };

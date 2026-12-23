const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { spawnSync } = require("node:child_process");

function loadCommonJs(file, dependencies = {}, globals = {}) {
    const module = { exports: {} };
    const source = fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");
    vm.runInNewContext(source, {
        module,
        require: (name) =>
            dependencies[name] ||
            loadCommonJs(path.join(path.dirname(file), name.endsWith(".js") ? name : `${name}.js`), {}, globals),
        console,
        setTimeout,
        clearTimeout,
        Promise,
        Uint8Array,
        ...globals,
    });
    return module.exports;
}

const { transcribeLocal, windowsScript } = loadCommonJs("gui/services/transcribe-local.js");

test("Windows local transcription isolates diagnostics and writes UTF-8 output", () => {
    const script = windowsScript();
    assert.doesNotMatch(script, /2>&1/, "native stderr must not be merged into the success stream");
    assert.match(script, /UTF8Encoding\(\$false\)/);
    assert.match(script, /Start-Process -FilePath \$env:HF_BINARY/);
    assert.match(script, /RedirectStandardError \$errPath/);
    assert.match(script, /\$proc\.ExitCode -ne 0/);
    assert.match(script, /OpenStandardOutput/);
    assert.match(script, /OpenStandardError/);
    assert.match(script, /Remove-Item -LiteralPath \$env:HF_WAV,\$env:HF_TXT,\$outPath,\$errPath/);
});

test("local transcription reports the provider diagnostic on failure", async () => {
    const rt = {
        I18n: { T: (key) => key },
        System: { RandomId: () => "00000000-0000-0000-0000-000000000000" },
        App: { TempDir: () => "C:/temp", Platform: "windows" },
        Process: {
            RunAsync: async () => ({
                ok: false,
                code: 1,
                stderr: "load_backend: loaded CPU backend\nerror: failed to open model\n",
            }),
        },
    };
    await assert.rejects(
        transcribeLocal(rt, new Uint8Array([1, 2, 3, 4]), {
            binary: "whisper-cli",
            model: "model.bin",
            language: "ru",
        }),
        (error) => {
            assert.match(error.message, /^error\.whisperFailed: /);
            assert.match(error.message, /error: failed to open model/);
            return true;
        }
    );
});

test(
    "Windows local transcription keeps Cyrillic output and nonzero failures",
    { skip: process.platform !== "win32" && "requires Windows PowerShell" },
    async () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), "hands-free-local-"));
        const tools = path.join(root, "tool dir");
        const pluginTemp = path.join(root, "plugin temp");
        fs.mkdirSync(tools);
        fs.mkdirSync(pluginTemp);
        try {
            const transcript =
                "Привет, это проверка локального диктанта: ёлка, съешь же ещё этих мягких французских булок.";
            const fakeScript = path.join(tools, "fake-whisper.js");
            fs.writeFileSync(
                fakeScript,
                [
                    'const fs = require("node:fs");',
                    "const args = process.argv.slice(2);",
                    'const value = (flag) => { const index = args.indexOf(flag); return index >= 0 ? args[index + 1] : ""; };',
                    'const model = value("-m");',
                    'const wav = value("-f");',
                    'const output = value("-of");',
                    'process.stderr.write("load_backend: loaded CPU backend from whisper.dll\\n");',
                    "if (!model || !fs.existsSync(model)) {",
                    '    process.stderr.write("error: failed to open model\\n");',
                    "    process.exit(1);",
                    "}",
                    "if (!wav || !fs.existsSync(wav)) {",
                    '    process.stderr.write("error: failed to open wav\\n");',
                    "    process.exit(1);",
                    "}",
                    `fs.writeFileSync(output + ".txt", ${JSON.stringify(transcript + "\n")}, "utf8");`,
                ].join("\n"),
                "utf8"
            );
            const fakeBinary = path.join(tools, "fake-whisper.cmd");
            fs.writeFileSync(
                fakeBinary,
                `@echo off\r\n"${process.execPath}" "${fakeScript}" %*\r\n`,
                "utf8"
            );
            const model = path.join(tools, "ggml-base.bin");
            fs.writeFileSync(model, "model", "utf8");

            const rt = {
                I18n: { T: (key) => key },
                System: { RandomId: () => "00000000-0000-0000-0000-000000000000" },
                App: { TempDir: () => pluginTemp, Platform: "windows" },
                Process: {
                    RunAsync: async (spec) => {
                        const result = spawnSync(spec.program, spec.args, {
                            input: spec.stdin,
                            encoding: "utf8",
                            env: { ...process.env, ...spec.env },
                        });
                        return {
                            ok: result.status === 0,
                            code: result.status,
                            stdout: result.stdout || "",
                            stderr: result.stderr || "",
                        };
                    },
                },
            };

            const audio = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]);
            const text = await transcribeLocal(rt, audio, {
                binary: fakeBinary,
                model,
                language: "ru",
            });
            assert.equal(text, transcript);
            assert.deepEqual(fs.readdirSync(pluginTemp), []);

            await assert.rejects(
                transcribeLocal(rt, audio, {
                    binary: fakeBinary,
                    model: path.join(tools, "missing.bin"),
                    language: "ru",
                }),
                (error) => {
                    assert.match(error.message, /load_backend: loaded CPU backend/);
                    assert.match(error.message, /error: failed to open model/);
                    assert.doesNotMatch(error.message, /NativeCommandError/);
                    return true;
                }
            );
            assert.deepEqual(fs.readdirSync(pluginTemp), []);
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    }
);

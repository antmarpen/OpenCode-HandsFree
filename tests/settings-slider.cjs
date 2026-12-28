const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function node(kind) {
    return (props = {}, children = []) => ({
        kind,
        props,
        children: Array.isArray(children) ? children : [children],
    });
}

const ui = {
    box: node("box"),
    row: node("row"),
    col: node("col"),
    divider: node("divider"),
    settingsList: node("settingsList"),
    settingsRow: node("settingsRow"),
    text: (text, props) => ({ kind: "text", text, props, children: [] }),
    button: (props) => ({ kind: "button", props, children: [] }),
    switch: node("switch"),
    select: node("select"),
    slider: node("slider"),
    field: node("field"),
    icon: (name, props = {}) => ({ kind: "icon", props: { name, ...props }, children: [] }),
    iconButton: node("iconButton"),
    loader: node("loader"),
};

function load(file, mocks = {}) {
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, "..", file), "utf8"), {
        module,
        require: (name) =>
            mocks[name] ||
            load(
                path.join(
                    path.dirname(file),
                    name.endsWith(".js") ? name : `${name}.js`
                ),
                mocks
            ),
    });
    return module.exports;
}

const { createSettings } = load("gui/lib/settings.js");
const { registerSettingsPage } = load("gui/window/settings-page.js", {
    "@opencode/ui": ui,
    "./control-preview": { renderControlPreview: () => node("preview")({}) },
});

function makeEditor(initial) {
    let text = initial;
    const changed = [];
    const focus = [];
    const submitted = [];
    return {
        Version: () => text.length,
        Text: () => text,
        SetText(next) {
            if (text === next) return;
            text = next;
            changed.forEach((handler) => handler(text));
        },
        blur() {
            focus.forEach((handler) => handler(false));
        },
        Changed: { Connect: (handler) => changed.push(handler) },
        FocusChanged: { Connect: (handler) => focus.push(handler) },
        Submitted: { Connect: (handler) => submitted.push(handler) },
    };
}

function find(target, predicate) {
    if (!target) return null;
    if (predicate(target)) return target;
    for (const child of target.children || []) {
        const found = find(child, predicate);
        if (found) return found;
    }
    return null;
}

function setup(stored) {
    let value = stored;
    let version = 1;
    const listeners = [];
    const settings = createSettings({
        Value: () => ({
            Get: () => structuredClone(value),
            Set: (next) => {
                value = structuredClone(next);
                version += 1;
                listeners.forEach((handler) => handler(structuredClone(value)));
            },
            Version: () => version,
            Changed: { Connect: (handler) => listeners.push(handler) },
        }),
    });
    const editors = [];
    let page;
    let refreshVersion = 0;
    const rt = {
        settings,
        changed: { Version: () => refreshVersion },
        refresh: () => {
            refreshVersion += 1;
        },
        I18n: { T: (key) => key, Locale: () => ({ id: "en" }) },
        ctx: {
            CreateEditor: (initial) => {
                const editor = makeEditor(initial);
                editors.push(editor);
                return editor;
            },
            AddSettingsPage: (definition) => {
                page = definition;
            },
        },
        Toast: { Error: () => {} },
        Audio: { ListInputDevicesAsync: async () => [], VoicesAsync: async () => [] },
    };
    registerSettingsPage(rt, {
        secretState: { configured: () => false },
        providers: { list: () => [], find: () => undefined, modelName: () => undefined },
        status: { inputReady: () => true, outputReady: () => true },
        speech: { speak: async () => {} },
        models: async () => ({ models: [] }),
    });
    const render = () => {
        let tree;
        page.render({
            Memo: (_key, _version, build) => {
                tree = build();
                return tree;
            },
        });
        return tree;
    };
    return { settings, render, getValue: () => value };
}

test("slider and editable field stay in sync for local and cloud speed", () => {
    const { settings, render, getValue } = setup({
        inputEngine: "local",
        outputEngine: "local",
        speak: { localRate: 1, cloudSpeed: null },
    });

    let tree = render();
    find(tree, (item) => item.kind === "box" && item.props.key === "voice-tab-output").props.onPress();
    tree = render();

    const localRow = find(
        tree,
        (item) => item.kind === "settingsRow" && item.props.id === "voice-speak-rate"
    );
    const localSlider = find(localRow, (item) => item.kind === "slider");
    assert.equal(localSlider.props.value, 1);
    assert.equal(localSlider.props.min, 0.25);
    assert.equal(localSlider.props.max, 4);
    assert.equal(localSlider.props.step, 0.05);

    localSlider.props.onChange({ numberValue: 1.75 });
    assert.equal(settings.get().speak.localRate, 1.75);
    assert.equal(find(render(), (item) => item.kind === "field" && item.props.editor && item.props.editor.Text() === "1.75") !== null, true);

    tree = render();
    const localField = find(
        find(tree, (item) => item.kind === "settingsRow" && item.props.id === "voice-speak-rate"),
        (item) => item.kind === "field"
    );
    localField.props.editor.SetText("9");
    assert.equal(settings.get().speak.localRate, 4);
    localField.props.editor.SetText("not a number");
    assert.equal(settings.get().speak.localRate, 4);
    localField.props.editor.blur();
    assert.equal(localField.props.editor.Text(), "4");

    tree = render();
    const engine = find(tree, (item) => item.kind === "select" && item.props.key === "voice-engine-output-select");
    engine.props.onChange({ value: "cloud" });
    tree = render();

    const cloudRow = find(
        tree,
        (item) => item.kind === "settingsRow" && item.props.id === "voice-speak-cloud-speed"
    );
    const cloudSlider = find(cloudRow, (item) => item.kind === "slider");
    const cloudField = find(cloudRow, (item) => item.kind === "field");
    assert.equal(cloudSlider.props.value, 1);
    assert.equal(cloudField.props.editor.Text(), "");

    cloudSlider.props.onChange({ numberValue: 1.35 });
    assert.equal(settings.get().speak.cloudSpeed, 1.35);
    assert.equal(cloudField.props.editor.Text(), "1.35");
    assert.equal(
        find(render(), (item) => item.kind === "slider" && item.props.key === "voice-speak-cloud-speed-slider").props.value,
        1.35
    );

    cloudField.props.editor.SetText("");
    assert.equal(settings.get().speak.cloudSpeed, null);
    assert.equal(
        find(render(), (item) => item.kind === "slider" && item.props.key === "voice-speak-cloud-speed-slider").props.value,
        1
    );
    assert.equal(getValue().speak.cloudSpeed, null);
});

test("cloud speed slider rounds decimal steps and respects bounds", () => {
    const { settings, render } = setup({
        outputEngine: "cloud",
        speak: { cloudSpeed: null },
    });
    let tree = render();
    find(tree, (item) => item.kind === "box" && item.props.key === "voice-tab-output").props.onPress();
    tree = render();
    const slider = find(
        tree,
        (item) => item.kind === "slider" && item.props.key === "voice-speak-cloud-speed-slider"
    );
    slider.props.onChange({ numberValue: 0.30000000000000004 });
    assert.equal(settings.get().speak.cloudSpeed, 0.3);
    slider.props.onChange({ numberValue: 9 });
    assert.equal(settings.get().speak.cloudSpeed, 4);
    slider.props.onChange({ numberValue: 0 });
    assert.equal(settings.get().speak.cloudSpeed, 4);
});

test("local audio source chooses system voices or a live-edited local TTS program", () => {
    const { render, getValue } = setup({
        outputEngine: "local",
        speak: { localSource: "program", localCommand: "C:\\Tools\\old-tts.exe" },
    });
    let tree = render();
    find(tree, (item) => item.kind === "box" && item.props.key === "voice-tab-output").props.onPress();
    tree = render();

    const commandRow = find(
        tree,
        (item) => item.kind === "settingsRow" && item.props.id === "voice-speak-command"
    );
    const field = find(commandRow, (item) => item.kind === "field");
    assert.equal(field.props.placeholder, "C:\\Tools\\local-tts.exe");
    assert.equal(find(commandRow, (item) => item.kind === "button"), null);
    field.props.editor.SetText("C:\\Tools\\local-tts.exe");
    assert.equal(getValue().speak.localCommand, "C:\\Tools\\local-tts.exe");
    const argsField = find(
        find(
            tree,
            (item) => item.kind === "settingsRow" && item.props.id === "voice-speak-args"
        ),
        (item) => item.kind === "field"
    );
    assert.equal(argsField.props.placeholder, "--model C:\\Tools\\model.onnx");
    argsField.props.editor.SetText('--model "C:\\Tools\\model with space.onnx"');
    assert.equal(
        getValue().speak.localArgs,
        '--model "C:\\Tools\\model with space.onnx"'
    );
    assert.equal(
        find(tree, (item) => item.kind === "settingsRow" && item.props.id === "voice-speak-voice"),
        null
    );

    const source = find(
        tree,
        (item) => item.kind === "select" && item.props.key === "voice-speak-local-source-select"
    );
    assert.equal(source.props.value, "program");
    source.props.onChange({ value: "system" });
    assert.equal(getValue().speak.localSource, "system");
    tree = render();
    assert.equal(
        find(tree, (item) => item.kind === "settingsRow" && item.props.id === "voice-speak-command"),
        null
    );
    assert.notEqual(
        find(tree, (item) => item.kind === "settingsRow" && item.props.id === "voice-speak-voice"),
        null
    );
    assert.notEqual(
        find(tree, (item) => item.kind === "settingsRow" && item.props.id === "voice-speak-rate"),
        null
    );

    find(
        tree,
        (item) => item.kind === "select" && item.props.key === "voice-speak-local-source-select"
    ).props.onChange({ value: "program" });
    tree = render();
    assert.equal(
        find(tree, (item) => item.kind === "settingsRow" && item.props.id === "voice-speak-voice"),
        null
    );
    assert.notEqual(
        find(tree, (item) => item.kind === "settingsRow" && item.props.id === "voice-speak-command"),
        null
    );
});

test("local OpenAI-compatible server source shows only its adapter fields", () => {
    const { render } = setup({
        outputEngine: "local",
        speak: {
            localSource: "server",
            localServerURL: "http://127.0.0.1:8000/v1",
            localServerModel: "local-model",
        },
    });
    let tree = render();
    find(tree, (item) => item.kind === "box" && item.props.key === "voice-tab-output").props.onPress();
    tree = render();
    const source = find(
        tree,
        (item) => item.kind === "select" && item.props.key === "voice-speak-local-source-select"
    );
    assert.deepEqual(
        Array.from(source.props.options, (option) => option.value),
        ["system", "program", "server"]
    );
    const hasRow = (id) =>
        find(tree, (item) => item.kind === "settingsRow" && item.props.id === id) !== null;
    assert.equal(hasRow("voice-speak-local-server-url"), true);
    assert.equal(hasRow("voice-speak-local-server-model"), true);
    assert.equal(hasRow("voice-speak-local-server-voice"), true);
    assert.equal(hasRow("voice-speak-local-server-format"), true);
    assert.equal(hasRow("voice-speak-local-server-speed"), true);
    assert.equal(hasRow("voice-speak-command"), false);
    assert.equal(hasRow("voice-speak-voice"), false);
    assert.equal(hasRow("voice-speak-rate"), false);
});

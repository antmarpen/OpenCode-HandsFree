const { createSettingsView } = require("./settings-view");
const { normalizeColor } = require("../lib/control-color");
const { normalizeCloudSpeed, normalizeLocalRate, snapRate } = require("../lib/speech-options");
const { validSilence, validIdleTimeout } = require("../lib/settings");
const { validNoiseStrength } = require("../lib/noise-floor");
const { downloadModel } = require("../services/model-download");
const { modelById, formatMB } = require("../lib/model-catalog");


function registerSettingsPage(rt, deps) {
    const { secretState, providers, status, speech, models } = deps;
    const initial = rt.settings.get();

    const editors = {
        binary: rt.ctx.CreateEditor(initial.transcribe.localBinary),
        localModel: rt.ctx.CreateEditor(initial.transcribe.localModel),
        language: rt.ctx.CreateEditor(initial.transcribe.language),
        transcribeURL: rt.ctx.CreateEditor(initial.transcribe.cloudURL),
        speakURL: rt.ctx.CreateEditor(initial.speak.cloudURL),
        speakVoiceCloud: rt.ctx.CreateEditor(initial.speak.cloudVoice),
        localRate: rt.ctx.CreateEditor(String(initial.speak.localRate)),
        silence: rt.ctx.CreateEditor(String(initial.conversation.silenceMs)),
        secretTranscribe: rt.ctx.CreateEditor(""),
        secretSpeak: rt.ctx.CreateEditor(""),
        // Reserved slots keep the color editor on a fresh host ordinal after hot reloads
        // that reused an older secure field at the same position.
        colorPad1: rt.ctx.CreateEditor(""),
        colorPad2: rt.ctx.CreateEditor(""),
        colorPad3: rt.ctx.CreateEditor(""),
        colorPad4: rt.ctx.CreateEditor(""),
        colorPad5: rt.ctx.CreateEditor(""),
        controlColor: rt.ctx.CreateEditor(initial.controlColor),
        controlInk: rt.ctx.CreateEditor(initial.controlInk),
        // New editors go last: the host keeps the n-th editor across hot reloads.
        cloudSpeed: rt.ctx.CreateEditor(
            initial.speak.cloudSpeed === null ? "" : String(initial.speak.cloudSpeed)
        ),
        localCommand: rt.ctx.CreateEditor(initial.speak.localCommand),
        wakePhrase: rt.ctx.CreateEditor(initial.conversation.wakePhrase),
        localServerURL: rt.ctx.CreateEditor(initial.transcribe.localServerURL),
        idleTimeout: rt.ctx.CreateEditor(String(initial.conversation.idleTimeoutMinutes)),
        noiseStrength: rt.ctx.CreateEditor(String(initial.conversation.noiseStrength)),
        vocabulary: rt.ctx.CreateEditor(initial.transcribe.vocabulary),
    };

    const state = {
        tab: "input",
        modelOptions: { transcribe: null, speak: null },
        loadingModels: { transcribe: false, speak: false },
        voiceOptions: null,
        loadingVoices: false,
        deviceOptions: [
            { value: "", label: rt.I18n.T("settings.inputDevice.default") },
        ],
        loadingDevices: false,
        testing: false,
        downloading: false,
    };

    function updateSettings(mutate) {
        rt.settings.update(mutate);
        rt.refresh();
    }

    function bindText(editor, apply) {
        editor.Changed.Connect((text) => {
            rt.settings.update((draft) => apply(draft, String(text || "")));
        });
        const commit = () => rt.refresh();
        editor.FocusChanged.Connect((focused) => {
            if (focused === false) commit();
        });
        editor.Submitted.Connect(commit);
    }

    bindText(editors.binary, (draft, text) => {
        draft.transcribe.localBinary = text;
    });
    bindText(editors.localModel, (draft, text) => {
        draft.transcribe.localModel = text;
    });
    bindText(editors.language, (draft, text) => {
        draft.transcribe.language = text;
    });
    bindText(editors.transcribeURL, (draft, text) => {
        draft.transcribe.cloudURL = text;
    });
    bindText(editors.speakURL, (draft, text) => {
        draft.speak.cloudURL = text;
    });
    bindText(editors.speakVoiceCloud, (draft, text) => {
        draft.speak.cloudVoice = text;
    });
    bindText(editors.localCommand, (draft, text) => {
        draft.speak.localCommand = text;
    });
    bindText(editors.wakePhrase, (draft, text) => {
        draft.conversation.wakePhrase = text;
    });
    bindText(editors.localServerURL, (draft, text) => {
        draft.transcribe.localServerURL = text;
    });
    bindText(editors.vocabulary, (draft, text) => {
        draft.transcribe.vocabulary = text;
    });
    const localRate = editors.localRate;
    const parseRate = (text) =>
        snapRate(Number.parseFloat(String(text || "").replace(",", ".")));
    const resetLocalRate = () => {
        const text = String(normalizeLocalRate(rt.settings.get().speak.localRate));
        if (localRate.Text() !== text) localRate.SetText(text);
    };
    localRate.Changed.Connect((text) => {
        const rate = parseRate(text);
        if (rate === null) return;
        if (rate !== rt.settings.get().speak.localRate) {
            updateSettings((draft) => {
                draft.speak.localRate = rate;
            });
        }
    });
    const commitLocalRate = () => {
        const rate = parseRate(localRate.Text());
        if (rate !== null && rate !== rt.settings.get().speak.localRate) {
            updateSettings((draft) => {
                draft.speak.localRate = rate;
            });
        }
        resetLocalRate();
        rt.refresh();
    };
    resetLocalRate();
    localRate.FocusChanged.Connect((focused) => {
        if (!focused) commitLocalRate();
    });
    localRate.Submitted.Connect(commitLocalRate);
    const cloudSpeed = editors.cloudSpeed;
    const resetCloudSpeed = () => {
        const saved = rt.settings.get().speak.cloudSpeed;
        const text = saved === null ? "" : String(saved);
        if (cloudSpeed.Text() !== text) cloudSpeed.SetText(text);
    };
    cloudSpeed.Changed.Connect((text) => {
        const raw = String(text || "").trim();
        if (raw === "") {
            if (rt.settings.get().speak.cloudSpeed !== null) {
                updateSettings((draft) => {
                    draft.speak.cloudSpeed = null;
                });
            }
            return;
        }
        const parsed = Number.parseFloat(raw.replace(",", "."));
        if (!Number.isFinite(parsed)) return;
        const speed = normalizeCloudSpeed(parsed);
        if (speed !== rt.settings.get().speak.cloudSpeed) {
            updateSettings((draft) => {
                draft.speak.cloudSpeed = speed;
            });
        }
    });
    const commitCloudSpeed = () => {
        resetCloudSpeed();
        rt.refresh();
    };
    resetCloudSpeed();
    cloudSpeed.FocusChanged.Connect((focused) => {
        if (!focused) commitCloudSpeed();
    });
    cloudSpeed.Submitted.Connect(commitCloudSpeed);
    // A hot reload may retain a partially edited value. Only commit complete
    // silence intervals, so typing "1200" never shortens a live conversation to 400 ms.
    const silence = editors.silence;
    const resetSilence = () => {
        const saved = String(rt.settings.get().conversation.silenceMs);
        if (silence.Text() !== saved) silence.SetText(saved);
    };
    const commitSilence = () => {
        const value = Number(silence.Text().trim());
        if (validSilence(value) && value !== rt.settings.get().conversation.silenceMs) {
            updateSettings((draft) => {
                draft.conversation.silenceMs = value;
            });
        }
        resetSilence();
    };
    resetSilence();
    silence.FocusChanged.Connect((focused) => {
        if (!focused) commitSilence();
    });
    silence.Submitted.Connect(commitSilence);
    const idleTimeout = editors.idleTimeout;
    const resetIdleTimeout = () => {
        const saved = String(rt.settings.get().conversation.idleTimeoutMinutes);
        if (idleTimeout.Text() !== saved) idleTimeout.SetText(saved);
    };
    const commitIdleTimeout = () => {
        const value = Number(idleTimeout.Text().trim());
        if (validIdleTimeout(value) && value !== rt.settings.get().conversation.idleTimeoutMinutes) {
            updateSettings((draft) => {
                draft.conversation.idleTimeoutMinutes = value;
            });
        }
        resetIdleTimeout();
    };
    resetIdleTimeout();
    idleTimeout.FocusChanged.Connect((focused) => {
        if (!focused) commitIdleTimeout();
    });
    idleTimeout.Submitted.Connect(commitIdleTimeout);
    const noiseStrength = editors.noiseStrength;
    const resetNoiseStrength = () => {
        const saved = String(rt.settings.get().conversation.noiseStrength);
        if (noiseStrength.Text() !== saved) noiseStrength.SetText(saved);
    };
    const commitNoiseStrength = () => {
        const value = Number(noiseStrength.Text().trim());
        if (validNoiseStrength(value) && value !== rt.settings.get().conversation.noiseStrength) {
            updateSettings((draft) => {
                draft.conversation.noiseStrength = value;
            });
        }
        resetNoiseStrength();
    };
    resetNoiseStrength();
    noiseStrength.FocusChanged.Connect((focused) => {
        if (!focused) commitNoiseStrength();
    });
    noiseStrength.Submitted.Connect(commitNoiseStrength);

    function bindColor(editor, field) {
        const fallback = rt.settings.defaults[field];
        const reset = () => {
            const saved = rt.settings.get()[field];
            if (editor.Text() !== saved) editor.SetText(saved);
        };
        const commit = () => {
            const normalized = normalizeColor(editor.Text(), fallback);
            if (normalized !== rt.settings.get()[field]) {
                updateSettings((draft) => {
                    draft[field] = normalized;
                });
            }
            reset();
        };
        editor.Changed.Connect((text) => {
            const raw = String(text || "").trim();
            if (!/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(raw)) return;
            const normalized = normalizeColor(raw, fallback);
            if (normalized !== rt.settings.get()[field]) {
                updateSettings((draft) => {
                    draft[field] = normalized;
                });
            }
        });
        reset();
        editor.FocusChanged.Connect((focused) => {
            if (!focused) commit();
        });
        editor.Submitted.Connect(commit);
    }
    bindColor(editors.controlColor, "controlColor");
    bindColor(editors.controlInk, "controlInk");

    async function loadModels(slot) {
        if (state.loadingModels[slot]) return null;
        state.loadingModels[slot] = true;
        rt.refresh();
        let options = null;
        try {
            const settings = rt.settings.get();
            const source = slot === "transcribe" ? settings.transcribe : settings.speak;
            const result = await models({
                slot,
                url: source.cloudURL,
                providerID: source.provider || undefined,
            });
            options = (result.models || []).map((model) => ({
                value: model.id,
                label:
                    providers.modelName(source.provider, model.id) ||
                    model.name ||
                    model.id,
            }));
            state.modelOptions[slot] = options;
        } catch (error) {
            rt.Toast.Error(rt.I18n.T("status.listFailed"), String(error));
        } finally {
            state.loadingModels[slot] = false;
            rt.refresh();
        }
        return options;
    }

    async function loadVoices() {
        if (state.loadingVoices) return null;
        state.loadingVoices = true;
        rt.refresh();
        let options = null;
        try {
            const voices = await rt.Audio.VoicesAsync();
            options = (voices || [])
                .map((voice) => {
                    const id = String(voice.id || voice.name || "");
                    const name = String(voice.name || voice.id || "");
                    const locale = voice.locale ? ` (${voice.locale})` : "";
                    return { value: id, label: `${name}${locale}` };
                })
                .filter((option) => option.value !== "");
            state.voiceOptions = options;
        } catch (error) {
            rt.Toast.Error(rt.I18n.T("status.listFailed"), String(error));
        } finally {
            state.loadingVoices = false;
            rt.refresh();
        }
        return options;
    }

    async function loadDevices() {
        if (state.loadingDevices) return null;
        state.loadingDevices = true;
        rt.refresh();
        let options = null;
        try {
            const devices = await rt.Audio.ListInputDevicesAsync();
            options = [
                { value: "", label: rt.I18n.T("settings.inputDevice.default") },
                ...(devices || []).map((device, index) => ({
                    value: String(device.id || ""),
                    label:
                        String(device.name || "") ||
                        `${rt.I18n.T("settings.inputDevice.fallback")} ${index + 1}`,
                })),
            ];
            state.deviceOptions = options;
        } catch (error) {
            rt.Toast.Error(rt.I18n.T("status.listFailed"), String(error));
        } finally {
            state.loadingDevices = false;
            rt.refresh();
        }
        return options;
    }

    async function ensureModels(slot) {
        if (state.loadingModels[slot]) return null;
        const cached = state.modelOptions[slot];
        if (Array.isArray(cached) && cached.length > 0) return cached;
        return loadModels(slot);
    }

    async function ensureVoices() {
        if (state.loadingVoices) return null;
        if (Array.isArray(state.voiceOptions) && state.voiceOptions.length > 0) {
            return state.voiceOptions;
        }
        return loadVoices();
    }

    async function ensureDevices() {
        if (state.loadingDevices) return null;
        return loadDevices();
    }

    async function testSpeech() {
        if (state.testing) return;
        state.testing = true;
        rt.refresh();
        try {
            await speech.speak(
                rt.I18n.T("settings.test.text"),
                `test:${rt.System.Now()}:${rt.System.RandomId()}`
            );
        } finally {
            state.testing = false;
            rt.refresh();
        }
    }

    async function downloadWhisperModel() {
        if (state.downloading) return;
        const settings = rt.settings.get();
        const model = modelById(settings.transcribe.downloadModel);
        state.downloading = true;
        rt.refresh();
        try {
            rt.Toast.Info(
                rt.I18n.T("settings.downloadModel.started", {
                    file: model.file,
                    size: formatMB(model.bytes),
                })
            );
            await downloadModel(rt, model.id, settings.transcribe.localModel);
            rt.Toast.Info(rt.I18n.T("settings.downloadModel.done", { file: model.file }));
        } catch (error) {
            rt.Toast.Error(rt.I18n.T("settings.downloadModel.failed"), String(error));
        } finally {
            state.downloading = false;
            rt.refresh();
        }
    }

    async function saveSecret(slot, editor) {
        const saved = await secretState.save(slot, editor.Text());
        if (saved) editor.SetText("");
    }

    async function removeSecret(slot, editor) {
        const removed = await secretState.remove(slot);
        if (removed) editor.SetText("");
    }

    void loadDevices();

    const settingsView = createSettingsView(rt, {
        secretState,
        providers,
        status,
        editors,
        state,
        updateSettings,
        actions: {
            ensureModels,
            ensureVoices,
            ensureDevices,
            testSpeech,
            downloadWhisperModel,
            saveSecret,
            removeSecret,
        },
    });

    rt.ctx.AddSettingsPage({
        id: "voice",
        icon: "outline-audio",
        title: rt.I18n.T("settings.title"),
        description: rt.I18n.T("settings.description"),
        entries: [
            {
                id: "voice-engine-input",
                title: rt.I18n.T("settings.engine"),
                description: rt.I18n.T("settings.section.input"),
                keywords: "voice dictation stt microphone dictado voz",
            },
            {
                id: "voice-engine-output",
                title: rt.I18n.T("settings.voice"),
                description: rt.I18n.T("settings.section.output"),
                keywords: "voice tts speech read aloud respuestas leer voz",
            },
            {
                id: "voice-conversation-default",
                title: rt.I18n.T("settings.section.conversation"),
                description: rt.I18n.T("settings.conversation.default.description"),
                keywords: "conversation hands-free experimental conversacion manos libres",
            },
        ],
        render: (view) => settingsView.render(view),
    });
}

module.exports = { registerSettingsPage };

const ui = require("@opencode/ui");
const controls = require("./settings-controls");
const { renderControlPreview } = require("./control-preview");
const {
    MIN_RATE,
    MAX_RATE,
    RATE_STEP,
    formatOptions,
    normalizeFormat,
    normalizeLocalRate,
    normalizeCloudSpeed,
    snapRate,
} = require("../lib/speech-options");
const { COLOR_PRESETS, INK_PRESETS, normalizeColor } = require("../lib/control-color");

/** @type {UiTextProps} */
const HINT = {
    size: 12,
    weight: "regular",
    lineHeight: 16,
    color: "text-muted",
    wrap: true,
};

const MANUAL = "__manual__";

const TABS = [
    { id: "input", label: "settings.tab.input" },
    { id: "output", label: "settings.tab.output" },
    { id: "experimental", label: "settings.tab.experimental" },
];

function renderTabs(rt, current, onSelect) {
    const items = TABS.map((tab) => {
        const active = tab.id === current;
        return ui.box(
            {
                key: `voice-tab-${tab.id}`,
                role: "tab",
                selected: active,
                focusable: true,
                px: 10,
                py: 4,
                radius: 6,
                hover: active ? undefined : "surface-hover",
                hoverTransition: "instant",
                onPress: () => onSelect(tab.id),
            },
            [
                ui.text(rt.I18n.T(tab.label), {
                    size: 13,
                    weight: active ? "medium" : "regular",
                    lineHeight: 20,
                    color: active ? "text-base" : "text-muted",
                    noWrap: true,
                }),
            ]
        );
    });
    return ui.col({ key: "voice-tabs-block", w: "full", gap: 8 }, [
        ui.row(
            {
                key: "voice-tabs",
                role: "group",
                label: rt.I18n.T("settings.title"),
                gap: 4,
                align: "center",
            },
            items
        ),
        ui.divider({ key: "voice-tabs-divider", w: "full" }),
    ]);
}

function createSettingsView(rt, deps) {
    const { secretState, providers, editors, state, updateSettings, actions } = deps;

    const engineOptions = () => [
        { value: "local", label: rt.I18n.T("settings.engine.local") },
        { value: "cloud", label: rt.I18n.T("settings.engine.cloud") },
    ];

    function providerOptions() {
        return [
            { value: MANUAL, label: rt.I18n.T("settings.provider.manual") },
            ...providers.list().map((provider) => ({
                value: provider.id,
                label: provider.name,
            })),
        ];
    }

    function providerBaseURL(providerID) {
        const provider = providers.find(providerID);
        return provider ? provider.baseURL : undefined;
    }

    function selectTab(tab) {
        if (state.tab === tab) return;
        state.tab = tab;
        rt.refresh();
    }

    function selectProvider(slot, value) {
        const providerID = value === MANUAL ? "" : value;
        const provider = providers.find(providerID);
        updateSettings((draft) => {
            const target = slot === "transcribe" ? draft.transcribe : draft.speak;
            target.provider = providerID;
            target.cloudModel = "";
            target.cloudModelName = "";
            if (provider && provider.baseURL) target.cloudURL = provider.baseURL;
        });
        if (provider && provider.baseURL) {
            const urlEditor = slot === "transcribe" ? editors.transcribeURL : editors.speakURL;
            urlEditor.SetText(provider.baseURL);
        }
        state.modelOptions[slot] = null;
        rt.refresh();
    }

    function pickModel(slot, value, label) {
        updateSettings((draft) => {
            const target = slot === "transcribe" ? draft.transcribe : draft.speak;
            target.cloudModel = value;
            target.cloudModelName = value ? label || "" : "";
        });
    }

    function pickVoice(value) {
        updateSettings((draft) => {
            draft.speak.localVoice = value;
        });
    }

    function setSliderValue(field, editor, value) {
        const rate = snapRate(value);
        if (rate === null) return;
        if (rate !== rt.settings.get().speak[field]) {
            updateSettings((draft) => {
                draft.speak[field] = rate;
            });
        }
        const text = String(rate);
        if (editor.Text() !== text) editor.SetText(text);
    }

    async function pickFromList(title, options, value) {
        const picked = await rt.Dialog.SelectAsync({
            title,
            options: options.map((option) => {
                const entry = { value: option.value, label: option.label };
                if (option.description) entry.description = option.description;
                if (option.group) entry.group = option.group;
                return entry;
            }),
            value,
            placeholder: rt.I18n.T("settings.search"),
        });
        return picked;
    }

    async function openModelPicker(slot) {
        if (state.loadingModels[slot]) return;
        const options = await actions.ensureModels(slot);
        if (!options) return;
        const settings = rt.settings.get();
        const current = slot === "transcribe" ? settings.transcribe : settings.speak;
        const match = options.find((option) => option.value === current.cloudModel);
        if (current.cloudModel && match && match.label !== current.cloudModelName) {
            pickModel(slot, current.cloudModel, match.label);
        }
        const picked = await pickFromList(rt.I18n.T("settings.model"), options, current.cloudModel);
        if (picked === null || picked === undefined) return;
        const chosen = options.find((option) => option.value === picked);
        pickModel(slot, picked, chosen ? chosen.label : "");
    }

    async function openVoicePicker() {
        if (state.loadingVoices) return;
        const options = await actions.ensureVoices();
        if (!options) return;
        const picked = await pickFromList(
            rt.I18n.T("settings.voice"),
            options,
            rt.settings.get().speak.localVoice
        );
        if (picked === null || picked === undefined) return;
        pickVoice(picked);
    }

    async function openDevicePicker() {
        if (state.loadingDevices) return;
        const options = await actions.ensureDevices();
        if (!options) return;
        const picked = await pickFromList(
            rt.I18n.T("settings.inputDevice"),
            options,
            rt.settings.get().transcribe.inputDevice
        );
        if (picked === null || picked === undefined) return;
        updateSettings((draft) => {
            draft.transcribe.inputDevice = picked;
        });
    }

    function render(view) {
        const s = rt.settings.get();
        const inputSections = [];
        const outputSections = [];
        const conversationSections = [];

        // Input: engine, model and behavior.
        const inputRows = [
            controls.selectRow(rt, {
                id: "voice-engine-input",
                title: rt.I18n.T("settings.engine"),
                value: s.inputEngine,
                options: engineOptions(),
                onChange: (value) =>
                    updateSettings((draft) => {
                        draft.inputEngine = value === "cloud" ? "cloud" : "local";
                    }),
            }),
        ];

        if (s.inputEngine === "local") {
            inputRows.push(
                controls.textRow(rt, {
                    id: "voice-binary",
                    title: rt.I18n.T("settings.binary"),
                    description: rt.I18n.T("settings.binary.description"),
                    placeholder: "C:\\Tools\\whisper.cpp\\whisper-cli.exe",
                    editor: editors.binary,
                }),
                controls.textRow(rt, {
                    id: "voice-server-local",
                    title: rt.I18n.T("settings.localServerURL"),
                    description: rt.I18n.T("settings.localServerURL.description"),
                    placeholder: "http://127.0.0.1:8080",
                    editor: editors.localServerURL,
                }),
                controls.selectRow(rt, {
                    id: "voice-download-model-choice",
                    title: rt.I18n.T("settings.downloadModel.choice"),
                    description: rt.I18n.T("settings.downloadModel.choice.description"),
                    value: s.transcribe.downloadModel,
                    options: [
                        { value: "tiny", label: "tiny · 78 MB" },
                        { value: "base", label: "base · 148 MB" },
                        { value: "small", label: "small · 488 MB" },
                    ],
                    onChange: (value) =>
                        updateSettings((draft) => {
                            draft.transcribe.downloadModel = value;
                        }),
                }),
                controls.buttonRow(rt, {
                    id: "voice-download-model",
                    title: rt.I18n.T("settings.downloadModel"),
                    description: rt.I18n.T("settings.downloadModel.description"),
                    buttonLabel: rt.I18n.T("settings.downloadModel.button"),
                    loading: state.downloading,
                    onPress: () => actions.downloadWhisperModel(),
                }),
                controls.textRow(rt, {
                    id: "voice-model-local",
                    title: rt.I18n.T("settings.model"),
                    description: rt.I18n.T("settings.model.description"),
                    placeholder: "C:\\Tools\\whisper.cpp\\models\\ggml-base.bin",
                    editor: editors.localModel,
                })
            );
        } else {
            inputRows.push(
                controls.selectRow(rt, {
                    id: "voice-transcribe-provider",
                    title: rt.I18n.T("settings.provider"),
                    description: rt.I18n.T("settings.provider.description"),
                    value: s.transcribe.provider || MANUAL,
                    options: providerOptions(),
                    onChange: (value) => selectProvider("transcribe", value),
                })
            );
            if (!s.transcribe.provider || !providerBaseURL(s.transcribe.provider)) {
                inputRows.push(
                    controls.textRow(rt, {
                        id: "voice-transcribe-url",
                        title: rt.I18n.T("settings.url"),
                        description: rt.I18n.T("settings.url.description"),
                        placeholder: "https://api.openai.com/v1",
                        editor: editors.transcribeURL,
                        width: 280,
                    })
                );
            }
            if (!s.transcribe.provider) {
                inputRows.push(
                    controls.secretRow(rt, {
                        id: "voice-key-transcribe",
                        title: rt.I18n.T("settings.apiKey"),
                        description: rt.I18n.T("settings.apiKey.description"),
                        configured: secretState.configured("transcribe"),
                        editor: editors.secretTranscribe,
                        onSave: () => void actions.saveSecret("transcribe", editors.secretTranscribe),
                        onRemove: () =>
                            void actions.removeSecret("transcribe", editors.secretTranscribe),
                    })
                );
            }
            inputRows.push(
                controls.pickerRow(rt, {
                    id: "voice-transcribe-model",
                    title: rt.I18n.T("settings.model"),
                    description: rt.I18n.T("settings.model.description"),
                    placeholder: rt.I18n.T("settings.selectModel"),
                    value: s.transcribe.cloudModel,
                    valueLabel: s.transcribe.cloudModelName,
                    loading: state.loadingModels.transcribe,
                    options: state.modelOptions.transcribe,
                    onOpen: () => openModelPicker("transcribe"),
                })
            );
        }
        inputRows.push(
            controls.textRow(rt, {
                id: "voice-vocabulary",
                title: rt.I18n.T("settings.vocabulary"),
                description: rt.I18n.T("settings.vocabulary.description"),
                placeholder: "OpenCode, VieNeu-TTS, open code => OpenCode",
                editor: editors.vocabulary,
            })
        );
        inputRows.push(
            controls.textRow(rt, {
                id: "voice-language",
                title: rt.I18n.T("settings.language"),
                description: rt.I18n.T("settings.language.description"),
                placeholder: "auto",
                editor: editors.language,
            })
        );
        inputSections.push(
            ui.settingsList(
                { key: "voice-section-input-model", title: rt.I18n.T("settings.section.inputModel") },
                inputRows
            )
        );

        const deviceRows = [
            controls.pickerRow(rt, {
                id: "voice-input-device",
                title: rt.I18n.T("settings.inputDevice"),
                description: rt.I18n.T("settings.inputDevice.description"),
                placeholder: rt.I18n.T("settings.inputDevice.default"),
                value: s.transcribe.inputDevice,
                options: state.deviceOptions,
                loading: state.loadingDevices,
                onOpen: () => openDevicePicker(),
            }),
        ];
        inputSections.push(
            ui.settingsList(
                { key: "voice-section-input-device", title: rt.I18n.T("settings.section.inputDevice") },
                deviceRows
            )
        );

        const inputBehaviorRows = [
            controls.switchRow(rt, {
                id: "voice-autosend",
                title: rt.I18n.T("settings.autoSend"),
                description: rt.I18n.T("settings.autoSend.description"),
                checked: s.autoSend,
                onChange: (value) =>
                    updateSettings((draft) => {
                        draft.autoSend = value;
                    }),
            }),
            controls.switchRow(rt, {
                id: "voice-default-input",
                title: rt.I18n.T("settings.defaultInput"),
                description: rt.I18n.T("settings.defaultInput.description"),
                checked: s.defaultInput,
                onChange: (value) =>
                    updateSettings((draft) => {
                        draft.defaultInput = value;
                    }),
            }),
        ];
        inputSections.push(
            ui.settingsList(
                { key: "voice-section-input-behavior", title: rt.I18n.T("settings.section.behavior") },
                inputBehaviorRows
            )
        );

        // Output: engine, voice and behavior.
        const outputRows = [
            controls.selectRow(rt, {
                id: "voice-engine-output",
                title: rt.I18n.T("settings.engine"),
                value: s.outputEngine,
                options: engineOptions(),
                onChange: (value) =>
                    updateSettings((draft) => {
                        draft.outputEngine = value === "cloud" ? "cloud" : "local";
                    }),
            }),
        ];

        if (s.outputEngine === "local") {
            outputRows.push(
                controls.switchRow(rt, {
                    id: "voice-speak-local",
                    title: rt.I18n.T("settings.localEnabled"),
                    description: rt.I18n.T("settings.localEnabled.description"),
                    checked: s.speak.localEnabled,
                    onChange: (value) =>
                        updateSettings((draft) => {
                            draft.speak.localEnabled = value;
                        }),
                })
            );
            if (s.speak.localEnabled) {
                outputRows.push(
                    controls.textRow(rt, {
                        id: "voice-speak-local-command",
                        title: rt.I18n.T("settings.localCommand"),
                        description: rt.I18n.T("settings.localCommand.description"),
                        placeholder: "C:\\Tools\\vieneu-tts\\speak.exe",
                        editor: editors.localCommand,
                    }),
                    controls.pickerRow(rt, {
                        id: "voice-speak-voice",
                        title: rt.I18n.T("settings.voice"),
                        description: rt.I18n.T("settings.voice.description"),
                        placeholder: rt.I18n.T("settings.selectVoice"),
                        value: s.speak.localVoice,
                        loading: state.loadingVoices,
                        options: state.voiceOptions,
                        onOpen: () => openVoicePicker(),
                    }),
                    controls.sliderRow(rt, {
                        id: "voice-speak-rate",
                        title: rt.I18n.T("settings.rate"),
                        description: rt.I18n.T("settings.rate.description"),
                        editor: editors.localRate,
                        value: normalizeLocalRate(s.speak.localRate),
                        min: MIN_RATE,
                        max: MAX_RATE,
                        step: RATE_STEP,
                        placeholder: "1",
                        onChange: (value) =>
                            setSliderValue("localRate", editors.localRate, value),
                    })
                );
            }
        } else {
            outputRows.push(
                controls.selectRow(rt, {
                    id: "voice-speak-provider",
                    title: rt.I18n.T("settings.provider"),
                    description: rt.I18n.T("settings.provider.description"),
                    value: s.speak.provider || MANUAL,
                    options: providerOptions(),
                    onChange: (value) => selectProvider("speak", value),
                })
            );
            if (!s.speak.provider || !providerBaseURL(s.speak.provider)) {
                outputRows.push(
                    controls.textRow(rt, {
                        id: "voice-speak-url",
                        title: rt.I18n.T("settings.url"),
                        description: rt.I18n.T("settings.url.description"),
                        placeholder: "https://api.openai.com/v1",
                        editor: editors.speakURL,
                        width: 280,
                    })
                );
            }
            if (!s.speak.provider) {
                outputRows.push(
                    controls.secretRow(rt, {
                        id: "voice-key-speak",
                        title: rt.I18n.T("settings.apiKey"),
                        description: rt.I18n.T("settings.apiKey.description"),
                        configured: secretState.configured("speak"),
                        editor: editors.secretSpeak,
                        onSave: () => void actions.saveSecret("speak", editors.secretSpeak),
                        onRemove: () => void actions.removeSecret("speak", editors.secretSpeak),
                    })
                );
            }
            outputRows.push(
                controls.pickerRow(rt, {
                    id: "voice-speak-model",
                    title: rt.I18n.T("settings.model"),
                    description: rt.I18n.T("settings.model.description"),
                    placeholder: rt.I18n.T("settings.selectModel"),
                    value: s.speak.cloudModel,
                    valueLabel: s.speak.cloudModelName,
                    loading: state.loadingModels.speak,
                    options: state.modelOptions.speak,
                    onOpen: () => openModelPicker("speak"),
                }),
                controls.textRow(rt, {
                    id: "voice-speak-cloud-voice",
                    title: rt.I18n.T("settings.voice"),
                    description: rt.I18n.T("settings.voice.description"),
                    placeholder: "alloy",
                    editor: editors.speakVoiceCloud,
                }),
                controls.selectRow(rt, {
                    id: "voice-speak-format",
                    title: rt.I18n.T("settings.format"),
                    description: rt.I18n.T("settings.format.description"),
                    value: normalizeFormat(s.speak.format),
                    options: formatOptions(),
                    onChange: (value) =>
                        updateSettings((draft) => {
                            draft.speak.format = value;
                        }),
                }),
                controls.sliderRow(rt, {
                    id: "voice-speak-cloud-speed",
                    title: rt.I18n.T("settings.cloudSpeed"),
                    description: rt.I18n.T("settings.cloudSpeed.description"),
                    editor: editors.cloudSpeed,
                    value: normalizeCloudSpeed(s.speak.cloudSpeed) ?? 1,
                    min: MIN_RATE,
                    max: MAX_RATE,
                    step: RATE_STEP,
                    placeholder: "1",
                    onChange: (value) =>
                        setSliderValue("cloudSpeed", editors.cloudSpeed, value),
                })
            );
        }
        outputRows.push(
            controls.switchRow(rt, {
                id: "voice-fast-mode",
                title: rt.I18n.T("settings.fastMode"),
                description: rt.I18n.T("settings.fastMode.description"),
                checked: s.speak.fastMode === true,
                onChange: (value) =>
                    updateSettings((draft) => {
                        draft.speak.fastMode = value;
                    }),
            }),
            ui.settingsRow(
                controls.rowProps(
                    "voice-test",
                    rt.I18n.T("settings.test"),
                    rt.I18n.T("settings.test.description")
                ),
                ui.button({
                    key: "voice-test-button",
                    text: rt.I18n.T("settings.test"),
                    variant: "neutral",
                    loading: state.testing,
                    disabled: state.testing,
                    onPress: () => void actions.testSpeech(),
                })
            )
        );
        outputSections.push(
            ui.settingsList(
                { key: "voice-section-output-model", title: rt.I18n.T("settings.section.outputModel") },
                outputRows
            )
        );

        const outputBehaviorRows = [
            controls.switchRow(rt, {
                id: "voice-default-output",
                title: rt.I18n.T("settings.defaultOutput"),
                description: rt.I18n.T("settings.defaultOutput.description"),
                checked: s.defaultOutput,
                onChange: (value) =>
                    updateSettings((draft) => {
                        draft.defaultOutput = value;
                    }),
            }),
        ];
        outputSections.push(
            ui.settingsList(
                { key: "voice-section-output-behavior", title: rt.I18n.T("settings.section.behavior") },
                outputBehaviorRows
            )
        );

        // Experimental conversation settings.
        const conversationRows = [
            controls.switchRow(rt, {
                id: "voice-conversation-default",
                title: rt.I18n.T("settings.conversation.default"),
                description: rt.I18n.T("settings.conversation.default.description"),
                checked: s.conversation.default,
                onChange: (value) =>
                    updateSettings((draft) => {
                        draft.conversation.default = value;
                    }),
            }),
            controls.numberRow(rt, {
                id: "voice-conversation-silence",
                title: rt.I18n.T("settings.conversation.silence"),
                description: rt.I18n.T("settings.conversation.silence.description"),
                editor: editors.silence,
                placeholder: "1200",
            }),
            controls.switchRow(rt, {
                id: "voice-conversation-blur",
                title: rt.I18n.T("settings.conversation.blur"),
                description: rt.I18n.T("settings.conversation.blur.description"),
                checked: s.conversation.suspendOnBlur,
                onChange: (value) =>
                    updateSettings((draft) => {
                        draft.conversation.suspendOnBlur = value;
                    }),
            }),
            controls.switchRow(rt, {
                id: "voice-conversation-echo-guard",
                title: rt.I18n.T("settings.conversation.echoGuard"),
                description: rt.I18n.T("settings.conversation.echoGuard.description"),
                checked: s.conversation.echoGuard,
                onChange: (value) =>
                    updateSettings((draft) => {
                        draft.conversation.echoGuard = value;
                    }),
            }),
            controls.switchRow(rt, {
                id: "voice-conversation-wake-word",
                title: rt.I18n.T("settings.conversation.wakeWord"),
                description: rt.I18n.T("settings.conversation.wakeWord.description"),
                checked: s.conversation.wakeWord,
                onChange: (value) =>
                    updateSettings((draft) => {
                        draft.conversation.wakeWord = value;
                    }),
            }),
            controls.textRow(rt, {
                id: "voice-conversation-wake-phrase",
                title: rt.I18n.T("settings.conversation.wakePhrase"),
                description: rt.I18n.T("settings.conversation.wakePhrase.description"),
                placeholder: "hey opencode",
                editor: editors.wakePhrase,
            }),
            controls.switchRow(rt, {
                id: "voice-conversation-wake-ack",
                title: rt.I18n.T("settings.conversation.wakeAck"),
                description: rt.I18n.T("settings.conversation.wakeAck.description"),
                checked: s.conversation.wakeAck !== false,
                onChange: (value) =>
                    updateSettings((draft) => {
                        draft.conversation.wakeAck = value;
                    }),
            }),
            controls.numberRow(rt, {
                id: "voice-conversation-idle-timeout",
                title: rt.I18n.T("settings.conversation.idleTimeout"),
                description: rt.I18n.T("settings.conversation.idleTimeout.description"),
                editor: editors.idleTimeout,
                placeholder: "5",
            }),
            controls.switchRow(rt, {
                id: "voice-conversation-noise-guard",
                title: rt.I18n.T("settings.conversation.noiseGuard"),
                description: rt.I18n.T("settings.conversation.noiseGuard.description"),
                checked: s.conversation.noiseGuard !== false,
                onChange: (value) =>
                    updateSettings((draft) => {
                        draft.conversation.noiseGuard = value;
                    }),
            }),
            controls.numberRow(rt, {
                id: "voice-conversation-noise-strength",
                title: rt.I18n.T("settings.conversation.noiseStrength"),
                description: rt.I18n.T("settings.conversation.noiseStrength.description"),
                editor: editors.noiseStrength,
                placeholder: "2",
            }),
            controls.switchRow(rt, {
                id: "voice-conversation-commands",
                title: rt.I18n.T("settings.conversation.voiceCommands"),
                description: rt.I18n.T("settings.conversation.voiceCommands.description"),
                checked: s.conversation.voiceCommands !== false,
                onChange: (value) =>
                    updateSettings((draft) => {
                        draft.conversation.voiceCommands = value;
                    }),
            }),
            controls.switchRow(rt, {
                id: "voice-conversation-captions",
                title: rt.I18n.T("settings.conversation.captions"),
                description: rt.I18n.T("settings.conversation.captions.description"),
                checked: s.conversation.captions !== false,
                onChange: (value) =>
                    updateSettings((draft) => {
                        draft.conversation.captions = value;
                    }),
            }),
            ui.row({ key: "voice-conversation-hint", w: "full", px: 16, py: 12 }, [
                ui.text(rt.I18n.T("settings.conversation.hint"), HINT),
            ]),
        ];
        conversationSections.push(
            ui.settingsList(
                {
                    key: "voice-section-conversation",
                    title: rt.I18n.T("settings.section.conversation"),
                },
                conversationRows
            )
        );
        const colorOptions = COLOR_PRESETS.map((preset) => ({
            value: preset.value,
            label: rt.I18n.T(preset.label),
        }));
        if (!COLOR_PRESETS.some((preset) => preset.value === s.controlColor)) {
            colorOptions.push({
                value: s.controlColor,
                label: rt.I18n.T("settings.color.custom"),
            });
        }
        const inkOptions = INK_PRESETS.map((preset) => ({
            value: preset.value,
            label: rt.I18n.T(preset.label),
        }));
        if (!INK_PRESETS.some((preset) => preset.value === s.controlInk)) {
            inkOptions.push({
                value: s.controlInk,
                label: rt.I18n.T("settings.color.custom"),
            });
        }
        const appearanceRows = [
            controls.selectRow(rt, {
                id: "voice-control-color",
                title: rt.I18n.T("settings.controlColor"),
                description: rt.I18n.T("settings.controlColor.description"),
                value: s.controlColor,
                options: colorOptions,
                onChange: (value) => {
                    const color = normalizeColor(value);
                    updateSettings((draft) => {
                        draft.controlColor = color;
                    });
                    if (editors.controlColor.Text() !== color) editors.controlColor.SetText(color);
                },
            }),
            controls.colorRow(rt, {
                id: "voice-control-color-custom",
                title: rt.I18n.T("settings.controlColorCustom"),
                description: rt.I18n.T("settings.controlColorCustom.description"),
                editor: editors.controlColor,
                color: s.controlColor,
                placeholder: "#405aff",
            }),
            controls.selectRow(rt, {
                id: "voice-control-ink",
                title: rt.I18n.T("settings.controlInk"),
                description: rt.I18n.T("settings.controlInk.description"),
                value: s.controlInk,
                options: inkOptions,
                onChange: (value) => {
                    const ink = normalizeColor(value, "#ffffff");
                    updateSettings((draft) => {
                        draft.controlInk = ink;
                    });
                    if (editors.controlInk.Text() !== ink) editors.controlInk.SetText(ink);
                },
            }),
            controls.colorRow(rt, {
                id: "voice-control-ink-custom",
                title: rt.I18n.T("settings.controlInkCustom"),
                description: rt.I18n.T("settings.controlInkCustom.description"),
                editor: editors.controlInk,
                color: s.controlInk,
                placeholder: "#ffffff",
            }),
            ui.col(
                {
                    key: "voice-control-preview",
                    w: "full",
                    align: "center",
                    px: 16,
                    py: 12,
                },
                [renderControlPreview(rt, { color: s.controlColor, ink: s.controlInk })]
            ),
        ];
        const appearanceSections = [
            ui.settingsList(
                {
                    key: "voice-section-appearance",
                    title: rt.I18n.T("settings.section.appearance"),
                },
                appearanceRows
            ),
        ];

        const visibleSections =
            state.tab === "output"
                ? outputSections
                : state.tab === "experimental"
                  ? [...conversationSections, ...appearanceSections]
                  : inputSections;

        return ui.col({ key: "voice-settings-page", w: "full", gap: 16 }, [
            renderTabs(rt, state.tab, selectTab),
            ...visibleSections,
        ]);
    }

    return {
        render(view) {
            const editorVersion = Object.values(editors)
                .map((editor) => editor.Version())
                .join("|");
            return view.Memo(
                "voice-settings",
                `${rt.changed.Version()}|${rt.settings.version()}|${editorVersion}|${rt.I18n.Locale().id}|${providers.list().length}|${state.deviceOptions.length}|${state.tab}`,
                () => render(view)
            );
        },
    };
}

module.exports = { createSettingsView };

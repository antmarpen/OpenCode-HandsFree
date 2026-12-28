const { DEFAULT_CONTROL_COLOR, DEFAULT_CONTROL_INK, normalizeColor } = require("./control-color");
const { normalizeCloudSpeed, normalizeLocalRate } = require("./speech-options");
const { validNoiseStrength } = require("./noise-floor");

const DEFAULT_SETTINGS = {
    controlColor: DEFAULT_CONTROL_COLOR,
    controlInk: DEFAULT_CONTROL_INK,
    controlTextColor: "#ffffff",
    inputEngine: "local",
    outputEngine: "local",
    autoSend: false,
    defaultInput: false,
    defaultOutput: false,
    conversation: {
        default: false,
        silenceMs: 1200,
        suspendOnBlur: true,
        /** Raise the voice threshold while a reply plays so speakers do not self-trigger. */
        echoGuard: true,
        /** Only send conversation turns after this phrase is heard. */
        wakeWord: false,
        wakePhrase: "hey opencode",
        /** Intercept stop/repeat/slower/faster instead of sending them to the agent. */
        voiceCommands: true,
        /** Show the latest heard/spoken text next to the floating control. */
        captions: true,
        /** Speak a short acknowledgement when the wake phrase is heard on its own. */
        wakeAck: true,
        /** Stop listening after this many silent minutes; 0 keeps listening. */
        idleTimeoutMinutes: 5,
        /** Raise the voice threshold above the measured room noise floor. */
        noiseGuard: true,
        /** Margin above the noise floor, 1 (sensitive) to 5 (strict). */
        noiseStrength: 2,
    },
    transcribe: {
        inputDevice: "",
        localBinary: "whisper-cli",
        localModel: "",
        /** whisper.cpp server URL; when set, the model stays loaded in that server. */
        localServerURL: "",
        /** Model offered by the download button: tiny, base or small. */
        downloadModel: "base",
        /** Personal vocabulary: one word per line, or "heard => correct" pairs. */
        vocabulary: "",
        language: "auto",
        cloudURL: "https://api.openai.com/v1",
        cloudModel: "",
        cloudModelName: "",
        provider: "",
    },
    speak: {
        localEnabled: false,
        localVoice: "",
        /** Optional local TTS command (e.g. a VieNeu-TTS wrapper); empty uses the OS voice. */
        localCommand: "",
        localRate: 1,
        /** Faster speech with a very short first chunk so audio starts sooner. */
        fastMode: false,
        cloudURL: "https://api.openai.com/v1",
        cloudModel: "",
        cloudModelName: "",
        cloudVoice: "alloy",
        /** Optional cloud speed multiplier; null omits `speed` so the provider default applies. */
        cloudSpeed: null,
        /** MP3 is much smaller than WAV and supported by the host player and most TTS APIs. */
        format: "mp3",
        provider: "",
    },
};

function isPlain(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function clone(value) {
    return JSON.parse(JSON.stringify(value));
}

function merge(base, value) {
    if (Array.isArray(base)) {
        return Array.isArray(value) ? value.slice() : base.slice();
    }
    if (base === null) {
        return value === undefined || value === null ? null : value;
    }
    if (isPlain(base)) {
        const out = {};
        const source = isPlain(value) ? value : {};
        for (const key of Object.keys(base)) {
            out[key] = merge(base[key], source[key]);
        }
        return out;
    }
    if (value === undefined || value === null || typeof value !== typeof base) {
        return base;
    }
    return value;
}

function validSilence(value) {
    return Number.isInteger(value) && value >= 400 && value <= 5000;
}

function validIdleTimeout(value) {
    return Number.isInteger(value) && value >= 0 && value <= 120;
}

function createSettings(Store) {
    const holder = Store.Value("settings", clone(DEFAULT_SETTINGS));
    const cacheable = Boolean(holder.Changed && typeof holder.Changed.Connect === "function");
    let raw = holder.Get();
    let cached = null;

    function normalized(value) {
        const settings = merge(DEFAULT_SETTINGS, value);
        settings.controlColor = normalizeColor(settings.controlColor);
        settings.controlInk = normalizeColor(settings.controlInk, DEFAULT_CONTROL_INK);
        settings.speak.localRate = normalizeLocalRate(settings.speak.localRate);
        settings.speak.cloudSpeed = normalizeCloudSpeed(settings.speak.cloudSpeed);
        if (!validSilence(settings.conversation.silenceMs)) {
            settings.conversation.silenceMs = DEFAULT_SETTINGS.conversation.silenceMs;
        }
        if (!validIdleTimeout(settings.conversation.idleTimeoutMinutes)) {
            settings.conversation.idleTimeoutMinutes =
                DEFAULT_SETTINGS.conversation.idleTimeoutMinutes;
        }
        if (!validNoiseStrength(settings.conversation.noiseStrength)) {
            settings.conversation.noiseStrength =
                DEFAULT_SETTINGS.conversation.noiseStrength;
        }
        return settings;
    }

    if (cacheable) {
        // Desktop can emit a change payload that differs from the saved settings.
        // Read the current snapshot once per change, outside the animation loop.
        holder.Changed.Connect(() => {
            raw = holder.Get();
            cached = null;
        });
    }

    function get() {
        if (!cacheable) return normalized(holder.Get());
        if (!cached) cached = normalized(raw);
        return cached;
    }

    function update(mutate) {
        const draft = normalized(cacheable ? raw : holder.Get());
        mutate(draft);
        if (cacheable) {
            raw = draft;
            cached = null;
        }
        holder.Set(draft);
        return draft;
    }

    return {
        get,
        update,
        version: () => holder.Version(),
        changed: holder.Changed,
        defaults: DEFAULT_SETTINGS,
    };
}

module.exports = { DEFAULT_SETTINGS, clone, merge, createSettings, validSilence, validIdleTimeout };

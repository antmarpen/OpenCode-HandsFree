const { readFlags, setVoice, toggleFlag } = require("../lib/flags");
const { resolveTarget } = require("../lib/target");

/**
 * Commands and slash entries: /dictate, /voice on|off|input|output|settings,
 * /speak, /shush, plus Enter-to-dictate while the prompt is empty.
 */
function registerCommands(rt, deps) {
    const { dictation, conversation, status, stop } = deps;

    const canDictate = () => {
        const target = resolveTarget(rt);
        if (!target) return false;
        if (!status.inputReady()) return false;
        const flags = readFlags(rt, target);
        return flags.input && !flags.conversation;
    };

    rt.ctx.AddCommand({
        id: "dictate",
        title: rt.I18n.T("command.dictate"),
        description: rt.I18n.T("command.dictate.description"),
        keywords: "voice audio stt speech microphone dictado voz microfono",
        section: "prompt",
        bind: "mod+shift+space",
        slash: { name: "dictate" },
        enabled: canDictate,
        run: () => {
            void dictation.toggle();
            return null;
        },
    });

    rt.ctx.AddCommand({
        id: "voice",
        title: rt.I18n.T("command.voice"),
        description: rt.I18n.T("command.voice.description"),
        keywords: "voice config switches settings dictado voz ajustes",
        section: "session",
        slash: { name: "voice", arguments: true },
        enabled: () => Boolean(rt.Sessions.Routed()),
        run: (input) => {
            runVoice(rt, input);
            return null;
        },
    });

    rt.ctx.AddCommand({
        id: "read-aloud",
        title: rt.I18n.T("command.output"),
        description: rt.I18n.T("command.output.description"),
        keywords: "voice speak tts leer voz respuestas",
        section: "session",
        slash: { name: "speak" },
        enabled: () => Boolean(rt.Sessions.Routed()) && status.outputReady(),
        run: () => {
            const session = rt.Sessions.Routed();
            if (session) toggleFlag(rt, session, "output");
            return null;
        },
    });

    rt.ctx.AddCommand({
        id: "stop-speaking",
        title: rt.I18n.T("command.stopSpeaking"),
        keywords: "stop voice silence detener voz",
        section: "session",
        slash: { name: "shush" },
        run: () => {
            stop();
            return null;
        },
    });

    rt.ctx.AddCommand({
        id: "dictate-when-empty",
        title: rt.I18n.T("command.dictate"),
        hidden: true,
        bind: "enter",
        editable: true,
        enabled: canDictate,
        run: () => {
            if (dictation.recording()) {
                void dictation.toggle();
                return null;
            }
            if (!rt.Composer.Focused() || rt.Composer.Text().trim()) return false;
            void dictation.toggle();
            return null;
        },
    });

    // Approximates the old capture-phase Escape handler: cancel a manual turn or stop the loop.
    rt.ctx.AddCommand({
        id: "cancel",
        title: rt.I18n.T("command.cancel"),
        hidden: true,
        bind: "escape",
        editable: true,
        enabled: () => conversation.running() || dictation.active(),
        run: () => {
            if (conversation.running()) conversation.stop();
            else dictation.cancel();
            return null;
        },
    });
}

function runVoice(rt, input) {
    const session = rt.Sessions.Routed();
    if (!session) return;

    const action = String(input || "").trim().toLowerCase();

    if (action === "settings") {
        rt.Layout.OpenSettings("voice");
        return;
    }
    if (action === "on" || action === "off") {
        setVoice(rt, session, action === "on");
        return;
    }
    if (action === "input" || action === "output") {
        toggleFlag(rt, session, action);
        return;
    }
    if (action === "") {
        const flags = readFlags(rt, session);
        const state = (enabled) => (enabled ? rt.I18n.T("pill.on") : rt.I18n.T("pill.off"));
        rt.Toast.Show({
            title: `${rt.I18n.T("pill.input")}: ${state(flags.input)} · ${rt.I18n.T("pill.output")}: ${state(flags.output)}`,
            description: rt.I18n.T("command.voice.usage"),
        });
        return;
    }
    rt.Toast.Show({ title: rt.I18n.T("command.voice.usage") });
}

module.exports = { registerCommands };

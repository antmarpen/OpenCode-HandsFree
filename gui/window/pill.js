const { readFlags } = require("../lib/flags");
const { resolveTarget, sessionTarget } = require("../lib/target");
const { createMeter } = require("../lib/meter");

/**
 * The host gives each capsule one action. Keep discarding audio separate from
 * submitting a dictation and stopping playback.
 */
function registerPill(rt, deps) {
    const { dictation, conversation, status, speech, stop } = deps;
    const meter = createMeter();
    const frame = rt.ctx.CreateSignal();
    const timer = setInterval(() => {
        if (!dictation.recording()) {
            meter.reset();
            return;
        }
        if (meter.sample(dictation.level())) frame.Fire();
    }, 40);
    rt.Disposing.Connect(() => clearInterval(timer));

    rt.ctx.AddComposerPill({
        id: "voice",
        order: 90,
        show: (props) => {
            if (!status.inputReady()) return null;
            const routed = rt.Sessions.Routed();
            const session =
                routed?.id === props?.sessionId
                    ? routed
                    : props?.sessionId
                      ? rt.Sessions.Get(props.sessionId)
                      : null;
            const target = session ? sessionTarget(session) : resolveTarget(rt);
            if (!target) return null;
            if (!readFlags(rt, target).input) return null;

            const recording = dictation.recording();
            const working = dictation.working();
            const talking = conversation.running() || conversation.armed();
            const title = recording
                ? rt.I18n.T("pill.recording")
                : working
                  ? rt.I18n.T("pill.working")
                  : talking
                    ? rt.I18n.T("pill.conversation")
                    : rt.I18n.T("pill.dictate");
            // Desktop reserves a gap after an icon even with an empty label.
            // A standalone text symbol uses the full centered label slot.
            if (!recording && !working) {
                return {
                    label: rt.I18n.T(talking ? "pill.conversationGlyph" : "pill.microphoneGlyph"),
                    title,
                };
            }
            const view = {
                label: recording ? meter.label() : title,
                title,
                icon: talking ? "conversation" : "microphone",
            };
            if (working && !recording) view.tone = "warning";
            else if (recording) view.tone = "danger";
            return view;
        },
        run: () => {
            if (conversation.running()) conversation.stop();
            else if (conversation.armed()) conversation.start();
            else void dictation.toggle();
        },
    });

    rt.ctx.AddComposerPill({
        id: "cancel",
        order: 91,
        show: () => {
            if (!conversation.running() && !dictation.active()) return null;
            return {
                label: rt.I18n.T("pill.cancelGlyph"),
                title: rt.I18n.T("command.cancel"),
                tone: "danger",
            };
        },
        run: () => {
            if (conversation.running()) conversation.stop();
            else dictation.cancel();
        },
    });

    rt.ctx.AddComposerPill({
        id: "stop-speaking",
        order: 92,
        show: () => {
            if (!speech.speaking()) return null;
            return {
                label: rt.I18n.T("pill.stopGlyph"),
                title: rt.I18n.T("command.stopSpeaking"),
            };
        },
        run: () => stop(),
    });
}

module.exports = { registerPill };

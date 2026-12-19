const MESSAGES = {
    input: { on: "status.inputOn", off: "status.inputOff" },
    output: { on: "status.outputOn", off: "status.outputOff" },
    conversation: { on: "status.conversationOn", off: "status.conversationOff" },
};

/** Reads a session's switches, falling back to the settings defaults. */
function readFlags(rt, sessionOrId) {
    const draft = Boolean(sessionOrId && typeof sessionOrId === "object" && sessionOrId.draft === true);
    const id = typeof sessionOrId === "string" ? sessionOrId : sessionOrId && sessionOrId.id;
    const stored = draft || !id ? {} : rt.voice.Get(id) || {};
    const settings = rt.settings.get();
    const conversation = stored.conversation ?? settings.conversation.default;
    return {
        conversation,
        input: conversation || (stored.input ?? settings.defaultInput),
        output: conversation || (stored.output ?? settings.defaultOutput),
    };
}

function writeVoice(rt, sessionId, value) {
    rt.voice.Set(sessionId, value);
    rt.refresh();
}

function writeFlag(rt, sessionId, flag, value) {
    const current = rt.voice.Get(sessionId) || {};
    writeVoice(rt, sessionId, { ...current, [flag]: value });
}

function writeConversation(rt, sessionId, value) {
    const current = rt.voice.Get(sessionId) || {};
    if (!value) {
        const next = { ...current, conversation: false };
        if (current.beforeInput === undefined) delete next.input;
        else next.input = current.beforeInput;
        if (current.beforeOutput === undefined) delete next.output;
        else next.output = current.beforeOutput;
        delete next.beforeInput;
        delete next.beforeOutput;
        writeVoice(rt, sessionId, next);
        return;
    }
    const next = { ...current, conversation: true, input: true, output: true };
    if (current.input !== undefined) next.beforeInput = current.input;
    else delete next.beforeInput;
    if (current.output !== undefined) next.beforeOutput = current.output;
    else delete next.beforeOutput;
    writeVoice(rt, sessionId, next);
}

/** The single entry point for changing one switch: writes the value and announces it. */
function setFlag(rt, session, flag, value) {
    const sessionId = typeof session === "string" ? session : session.id;
    if (flag === "conversation") {
        writeConversation(rt, sessionId, value);
        rt.Toast.Info(rt.I18n.T(MESSAGES.conversation[value ? "on" : "off"]));
        return value;
    }
    if (readFlags(rt, sessionId).conversation) {
        return false;
    }
    writeFlag(rt, sessionId, flag, value);
    rt.Toast.Info(rt.I18n.T(MESSAGES[flag][value ? "on" : "off"]));
    return value;
}

function toggleFlag(rt, session, flag) {
    return setFlag(rt, session, flag, !readFlags(rt, session)[flag]);
}

function setVoice(rt, session, enabled) {
    const sessionId = typeof session === "string" ? session : session.id;
    const current = rt.voice.Get(sessionId) || {};
    const next = { ...current, input: enabled, output: enabled, conversation: false };
    delete next.beforeInput;
    delete next.beforeOutput;
    writeVoice(rt, sessionId, next);
    rt.Toast.Info(rt.I18n.T(enabled ? "status.voiceOn" : "status.voiceOff"));
}

module.exports = { readFlags, setFlag, toggleFlag, setVoice };

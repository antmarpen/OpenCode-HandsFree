// Window half: composes the voice services and registers every UI contribution.

const plugin = require("@opencode/plugin");
const { createRuntime } = require("./lib/runtime");
const { createVoiceStatus } = require("./lib/status");
const { createSecretState } = require("./services/secrets-state");
const { createProviders } = require("./services/providers");
const { createCredentials } = require("./services/credentials");
const { createModelLister } = require("./services/models");
const { createTranscriber } = require("./services/transcribe");
const { createSpeech } = require("./services/speech");
const { createDelivery } = require("./services/delivery");
const { createDictation } = require("./services/dictation");
const { createConversation } = require("./services/conversation");
const { createDraftHandoff } = require("./lib/draft-handoff");
const { subscribeReplies } = require("./window/replies");
const { createReplyQueue } = require("./window/reply-queue");
const { registerCommands } = require("./window/commands");
const { registerHeader } = require("./window/header");
const { registerFloatingControl } = require("./window/floating-control");
const { registerSettingsPage } = require("./window/settings-page");

module.exports = plugin.defineWindow((ctx) => {
    const rt = createRuntime(ctx);
    rt.Console.Log("voice: window ready");

    rt.voice.Changed.Connect(() => rt.refresh());
    rt.Sessions.RoutedChanged.Connect(() => rt.refresh());
    if (rt.App && rt.App.RouteChanged) rt.App.RouteChanged.Connect(() => rt.refresh());
    rt.Models.Changed.Connect(() => rt.refresh());
    rt.I18n.Changed.Connect(() => rt.refresh());

    const secretState = createSecretState(rt);
    const status = createVoiceStatus(rt, secretState);
    const providers = createProviders(rt);
    const credentials = createCredentials(rt);
    const models = createModelLister(rt, credentials);
    const transcribe = createTranscriber(rt, credentials);
    const speech = createSpeech(rt, credentials);

    // One shared stop counter: stopping in any window stops speech in every window.
    let lastStop = rt.stopTick.Get();
    const stopSpeaking = () => {
        speech.cancel();
        const next = rt.stopTick.Get() + 1;
        lastStop = next;
        rt.stopTick.Set(next);
    };
    rt.stopTick.Changed.Connect((value) => {
        if (value === lastStop) return;
        lastStop = value;
        speech.cancel();
    });

    const draftHandoff = createDraftHandoff();
    const delivery = createDelivery(rt, { handoff: draftHandoff });
    const dictation = createDictation(rt, {
        transcribe,
        deliver: delivery,
        interrupt: stopSpeaking,
        speech,
        stopSpeaking,
    });
    const conversation = createConversation(rt, {
        dictation,
        speech,
        status,
        stopSpeaking,
        handoff: draftHandoff,
    });

    const capturing = () =>
        conversation.talking() || (dictation.recording() && !conversation.running());
    const replies = createReplyQueue(rt, speech, capturing);
    subscribeReplies(rt, replies.submit);

    registerCommands(rt, { dictation, conversation, status, stop: stopSpeaking });
    registerHeader(rt, { status });
    registerFloatingControl(rt, { dictation, conversation, status, speech, stop: stopSpeaking });
    registerSettingsPage(rt, { secretState, providers, status, speech, models });

    ctx.Disposing.Connect(() => {
        speech.cancel();
        dictation.cancel();
    });
});

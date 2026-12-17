/** How often a held reply checks whether the microphone released the turn. */
const FLUSH_MS = 200;

/**
 * Holds replies that become ready while the user is recording or taking a turn in a
 * conversation. They wait as text in memory and are handed to the speaker once the
 * microphone is free. Each reply leaves the queue as soon as it starts to be read.
 */
function createReplyQueue(rt, speech, busy) {
    const held = [];
    let timer;

    const drain = () => {
        if (busy()) return;
        if (timer !== undefined) {
            clearInterval(timer);
            timer = undefined;
        }
        for (const reply of held.splice(0)) {
            void speech.speak(reply.text, reply.id);
        }
    };

    const submit = (text, id) => {
        if (!busy()) {
            void speech.speak(text, id);
            return;
        }
        held.push({ text, id });
        if (timer === undefined) timer = setInterval(drain, FLUSH_MS);
    };

    rt.Disposing.Connect(() => {
        if (timer !== undefined) {
            clearInterval(timer);
            timer = undefined;
        }
    });

    return { submit };
}

module.exports = { createReplyQueue };

// Tabs.Open queues a request. Wait for Desktop to actually focus the new tab.
function closeDraftAfterOpen(rt, draftId, tabId, sessionId) {
    if (!draftId || draftId === tabId || !rt.Tabs.Changed) return;
    let connection;
    let timeout;

    function stop() {
        clearTimeout(timeout);
        connection?.Disconnect();
        connection = null;
    }

    function check() {
        if (!connection) return;
        try {
            const tabs = rt.Tabs.List();
            const draft = tabs.find((tab) => tab.id === draftId && tab.kind === "draft");
            if (!draft) return stop();
            if (draft.active) {
                if (!rt.Composer.IsEmpty()) stop();
                return;
            }
            const active = tabs.find((tab) => tab.active);
            if (!active) return;
            stop();
            if (active.id === tabId && active.kind === "session" && active.sessionId === sessionId) {
                rt.Tabs.Close(draftId);
            }
        } catch {
            // Cleanup is optional; the prompt has already been sent.
            stop();
        }
    }

    connection = rt.Tabs.Changed.Connect(check);
    timeout = setTimeout(stop, 5000);
    check();
}

module.exports = { closeDraftAfterOpen };

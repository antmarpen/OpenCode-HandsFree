const { resolveTarget, sameTarget, activeDraftId } = require("../lib/target");
const { createDraftHandoff } = require("../lib/draft-handoff");
const { closeDraftAfterOpen } = require("./draft-tabs");

/**
 * Hands a transcript to the chat it was recorded for: send it, insert it into the
 * composer, or copy it when the user moved to another chat meanwhile.
 */
function createDelivery(rt, deps = {}) {
    const handoff = deps.handoff || createDraftHandoff();

    function copy(text) {
        rt.System.CopyText(text);
        rt.Toast.Info(rt.I18n.T("status.copied"), rt.I18n.T("status.copied.description"));
    }

    function responseError(response) {
        return new Error(
            response.error ||
                (response.status === 0
                    ? rt.I18n.T("error.network")
                    : `HTTP ${response.status}: ${(response.text || "").slice(0, 300)}`)
        );
    }

    async function postPrompt(sessionId, text, server) {
        const options = server ? { server } : undefined;
        const response = await rt.Server.RequestAsync(
            "POST",
            `/api/session/${rt.Server.EncodeUri(sessionId)}/prompt`,
            { text },
            options
        );
        if (!response.ok) throw responseError(response);
    }

    async function createSession(target) {
        const body = { location: { directory: target.directory } };
        const agent = rt.Composer.Agent && rt.Composer.Agent();
        if (agent) body.agent = agent;
        const model = rt.Composer.Model && rt.Composer.Model();
        if (model && model.providerId && model.modelId) {
            body.model = { id: model.modelId, providerID: model.providerId };
            if (model.variant) body.model.variant = model.variant;
        }

        const created = await rt.Server.RequestAsync("POST", "/api/session", body);
        if (!created.ok) throw responseError(created);
        const id = created.json?.data?.id;
        if (!id) throw new Error("session.create returned no id");
        return id;
    }

    function isCurrent(target) {
        return sameTarget(resolveTarget(rt), target) &&
            (!target.tabId || activeDraftId(rt) === target.tabId);
    }

    function openSession(target, sessionId) {
        if (!isCurrent(target)) return;
        const draftId = target.tabId && rt.Composer.IsEmpty() ? target.tabId : null;
        handoff.mark(sessionId);
        let tabId;
        try {
            tabId = rt.Tabs.Open({ sessionId, directory: target.directory, focus: true });
            if (!tabId) throw new Error("could not open the new session");
        } catch (error) {
            handoff.clear();
            throw error;
        }
        closeDraftAfterOpen(rt, draftId, tabId, sessionId);
    }

    return async (target, text, options) => {
        const settings = rt.settings.get();
        const send = Boolean(options?.send || settings.autoSend);

        // Only a known session can receive a message after navigation.
        if ((!send || target.draft) && !isCurrent(target)) return copy(text);
        if (!send) {
            rt.Composer.InsertText(text);
            rt.Composer.Focus();
            return;
        }

        const sessionId = target.draft ? await createSession(target) : target.id;
        await postPrompt(sessionId, text, target.draft ? undefined : target.serverId);
        if (target.draft) openSession(target, sessionId);
    };
}

module.exports = { createDelivery };

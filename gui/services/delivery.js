/**
 * Hands a transcript to the chat it was recorded for: send it, insert it into the
 * composer, or copy it when the user moved to another chat meanwhile.
 */
function createDelivery(rt) {
    return async (session, text, options) => {
        const settings = rt.settings.get();

        if (options?.send || settings.autoSend) {
            const response = await rt.Server.RequestAsync(
                "POST",
                `/api/session/${rt.Server.EncodeUri(session.id)}/prompt`,
                { text },
                { server: session.serverId }
            );
            if (!response.ok) {
                throw new Error(
                    response.error ||
                        (response.status === 0
                            ? rt.I18n.T("error.network")
                            : `HTTP ${response.status}: ${(response.text || "").slice(0, 300)}`)
                );
            }
            return;
        }

        const routed = rt.Sessions.Routed();
        if (
            routed &&
            routed.id === session.id &&
            (routed.serverId || "local") === (session.serverId || "local")
        ) {
            rt.Composer.InsertText(text);
            rt.Composer.Focus();
            return;
        }

        rt.System.CopyText(text);
        rt.Toast.Info(rt.I18n.T("status.copied"), rt.I18n.T("status.copied.description"));
    };
}

module.exports = { createDelivery };

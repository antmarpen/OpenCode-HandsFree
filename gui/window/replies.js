const { readFlags } = require("../lib/flags");

/**
 * Speaks each completed assistant text block in chats where reading is on.
 * Subagent sessions are skipped: their text belongs to the parent's answer.
 */
function subscribeReplies(rt, submit) {
    rt.Server.OnEvent("session.text.ended", { server: "*" }).Connect((event) => {
        const data = event && event.data;
        if (!data || typeof data.text !== "string" || !data.text.trim()) return;
        const { sessionID, assistantMessageID, ordinal, text } = data;
        if (typeof sessionID !== "string" || !sessionID) return;

        const session = rt.Sessions.Get(sessionID, event.serverId);
        if (!session) return;
        if (session.parentId) return;
        if (!readFlags(rt, session.id).output) return;

        submit(
            text,
            `${event.serverId || "local"}:${sessionID}:${assistantMessageID ?? ""}:${ordinal ?? 0}`
        );
    });
}

module.exports = { subscribeReplies };

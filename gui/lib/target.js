function sessionTarget(session) {
    return {
        id: session.id,
        serverId: session.serverId || "local",
        directory: session.directory || "",
        draft: false,
    };
}

function draftTarget(route, directory, tabId = null) {
    return {
        id: "",
        serverId: (route && route.server) || "local",
        directory: directory || (route && route.directory) || "",
        draft: true,
        tabId,
    };
}

/**
 * Resolves the chat the composer currently targets: the routed session, or the
 * new-session draft route while a chat has not been created yet.
 */
function resolveTarget(rt) {
    let route = null;
    try {
        if (rt && typeof rt.currentRoute === "function") route = rt.currentRoute();
        else if (rt && rt.App && typeof rt.App.Route === "function") route = rt.App.Route();
    } catch {}

    if (route && route.kind === "draft") {
        let directory = typeof route.directory === "string" ? route.directory : "";
        if (!directory && rt.Composer && typeof rt.Composer.Directory === "function") {
            try {
                directory = String(rt.Composer.Directory() || "");
            } catch {}
        }
        const tabId = rt.currentDraftId ? rt.currentDraftId() : activeDraftId(rt);
        return draftTarget(route, directory, tabId);
    }

    const sessions = rt && rt.Sessions;
    const session = sessions && typeof sessions.Routed === "function" ? sessions.Routed() : null;
    if (session && session.id) return sessionTarget(session);
    return null;
}

function targetKey(target) {
    const server = target.serverId || "local";
    return target.draft
        ? `draft:${server}:${target.tabId || ""}:${target.directory || ""}`
        : `session:${server}:${target.id}`;
}

function sameTarget(a, b) {
    return Boolean(a && b && targetKey(a) === targetKey(b));
}

function activeDraftId(rt) {
    try {
        const tabs = rt && rt.Tabs && rt.Tabs.List();
        const tab = Array.isArray(tabs) ? tabs.find((item) => item && item.active && item.kind === "draft") : null;
        return tab && typeof tab.id === "string" && tab.id ? tab.id : null;
    } catch {
        return null;
    }
}

module.exports = { sessionTarget, draftTarget, resolveTarget, targetKey, sameTarget, activeDraftId };

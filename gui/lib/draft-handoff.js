/**
 * Connects an auto-sent draft turn with the conversation loop that started it,
 * so the loop can adopt the session Desktop creates from that submit.
 */
function createDraftHandoff() {
    let pendingId = "";
    return {
        mark(id) {
            pendingId = typeof id === "string" ? id : "";
        },
        clear() {
            pendingId = "";
        },
        pending(key) {
            if (typeof key === "string" && key) return pendingId === key;
            return pendingId !== "";
        },
        take(key) {
            if (!key || pendingId !== key) return false;
            pendingId = "";
            return true;
        },
    };
}

module.exports = { createDraftHandoff };

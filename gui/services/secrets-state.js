const SLOTS = ["transcribe", "speak"];

/** Presence of the two API keys, backed by the host's OS keychain service. */
function createSecretState(rt) {
    const configured = { transcribe: false, speak: false };

    async function refreshOne(slot) {
        let present = false;
        try {
            present = Boolean(await rt.Secrets.GetAsync(slot));
        } catch (error) {
            rt.Console.Warn("voice: could not read secret", slot, String(error));
        }
        if (configured[slot] !== present) {
            configured[slot] = present;
            rt.refresh();
        }
    }

    function refresh() {
        for (const slot of SLOTS) {
            void refreshOne(slot);
        }
    }

    async function write(slot, value) {
        try {
            const trimmed = typeof value === "string" ? value.trim() : "";
            if (trimmed) {
                const saved = await rt.Secrets.SetAsync(slot, trimmed);
                if (!saved) {
                    throw new Error(rt.I18n.T("error.secretsUnavailable"));
                }
            } else {
                await rt.Secrets.DeleteAsync(slot);
            }
            await refreshOne(slot);
            rt.Toast.Success(rt.I18n.T("settings.saved"));
            return true;
        } catch (error) {
            rt.Toast.Error(rt.I18n.T("settings.saveFailed"), String(error));
            return false;
        }
    }

    refresh();

    return {
        configured: (slot) => configured[slot] === true,
        save: (slot, value) => write(slot, value),
        remove: (slot) => write(slot, ""),
        refresh,
        available: () => rt.Secrets.Available(),
    };
}

module.exports = { createSecretState };

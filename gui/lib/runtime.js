const { clone, createSettings } = require("./settings");

const REMEMBERED = 400;

/**
 * Composes the host services once per window and exposes the shared stores and redraw signal.
 * Modules receive this runtime instead of reaching into the plugin context.
 */
function createRuntime(ctx) {
    const service = (name) => ctx.GetService(name);
    const I18n = service("I18n");
    const Store = service("Store");
    const Toast = service("Toast");
    const Constants = {
        ctx,
        Disposing: ctx.Disposing,
        FocusChanged: ctx.FocusChanged,
        I18n,
        Sessions: service("Sessions"),
        Models: service("Models"),
        Server: service("Server"),
        Servers: service("Servers"),
        Http: service("Http"),
        Process: service("Process"),
        Store,
        Contracts: service("Contracts"),
        Console: service("Console"),
        Toast,
        Popover: service("Popover"),
        Dialog: service("Dialog"),
        Layout: service("Layout"),
        Commands: service("Commands"),
        Theme: service("Theme"),
        App: service("App"),
        System: service("System"),
        Audio: service("Audio"),
        Secrets: service("Secrets"),
        Composer: service("Composer"),
        Images: service("Images"),
    };

    const settings = createSettings(Store);
    const voice = Store.SessionValue("voice", {});
    const stopTick = Store.Value("stopTick", 0);
    const changed = ctx.CreateSignal();
    const refresh = () => changed.Fire();

    const coordinator = Constants.Contracts.Use("opencode-handsfree");
    const seen = new Set();
    const order = [];

    function localClaim(key) {
        if (seen.has(key)) return false;
        seen.add(key);
        order.push(key);
        if (order.length > REMEMBERED) {
            const oldest = order.shift();
            if (oldest !== undefined) seen.delete(oldest);
        }
        return true;
    }

    // The app half is shared by every window; if it is still starting, fall back to this window.
    function claim(id) {
        const key = typeof id === "string" ? id : String(id || "");
        if (!key) return false;
        if (coordinator.State() === "active") {
            const api = coordinator.Get();
            if (api && typeof api.claim === "function") {
                try {
                    return api.claim(key) === true;
                } catch (error) {
                    Constants.Console.Warn("voice: coordinator claim failed", String(error));
                }
            }
        }
        return localClaim(key);
    }

    return {
        ...Constants,
        settings,
        voice,
        stopTick,
        changed,
        refresh,
        claim,
        clone,
    };
}

module.exports = { createRuntime };

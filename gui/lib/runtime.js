const { clone, createSettings } = require("./settings");
const { activeDraftId } = require("./target");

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
    const App = service("App");
    let route = null;
    try {
        if (App && typeof App.Route === "function") route = App.Route();
    } catch {}
    if (App && App.RouteChanged) {
        App.RouteChanged.Connect((next) => {
            route = next || null;
        });
    }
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
        Tabs: service("Tabs"),
        Theme: service("Theme"),
        App,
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
    // Two drafts in the same folder can have identical routes. Read the tab list
    // on navigation, never on every animation frame.
    let draftId = activeDraftId(Constants);
    Constants.Tabs.Changed.Connect(() => {
        const next = activeDraftId(Constants);
        if (next === draftId) return;
        draftId = next;
        refresh();
    });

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
        currentDraftId: () => draftId,
        currentRoute: () => {
            if (route) return route;
            try {
                return App && typeof App.Route === "function" ? App.Route() : null;
            } catch {
                return null;
            }
        },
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

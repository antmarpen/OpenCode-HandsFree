// The app half coordinates the small amount of state every window shares. Each window receives
// the server's reply events; `claim` makes sure only one window reads a given reply block aloud.

const plugin = require("@opencode/plugin");

const REMEMBERED = 400;

module.exports = plugin.defineApp((ctx) => {
    const Contracts = ctx.GetService("Contracts");
    const Console = ctx.GetService("Console");

    const seen = new Set();
    const order = [];

    function claim(id) {
        const key = typeof id === "string" ? id : String(id || "");
        if (!key || seen.has(key)) {
            return false;
        }
        seen.add(key);
        order.push(key);
        if (order.length > REMEMBERED) {
            const oldest = order.shift();
            if (oldest !== undefined) {
                seen.delete(oldest);
            }
        }
        return true;
    }

    let provided = null;
    function publish() {
        provided = Contracts.Provide("opencode-handsfree", { claim });
    }

    publish();
    ctx.Disposing.Connect(() => {
        if (provided) {
            provided.Withdraw();
        }
    });
    Console.Log("voice: coordinator ready");
});

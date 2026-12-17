function rpcOutput(json) {
    if (json && typeof json === "object") {
        if (json.data && typeof json.data === "object" && json.data.output !== undefined) {
            return json.data.output;
        }
        if (json.output !== undefined) {
            return json.output;
        }
    }
    return json;
}

function createCredentials(rt) {
    return {
        /** The plugin's own key, or the URL and credential OpenCode has for the provider. */
        async resolve(slot, providerID) {
            if (!providerID) {
                const key = await rt.Secrets.GetAsync(slot);
                return { key: typeof key === "string" ? key : "" };
            }

            const response = await rt.Server.RpcAsync(
                "opencode-handsfree.credentials",
                "credential",
                { providerID },
                { server: "local" }
            );
            if (!response.ok) {
                rt.Console.Error("voice: credential RPC failed", {
                    provider: providerID,
                    status: response.status,
                    error: response.error || "",
                });
                throw new Error(rt.I18n.T("error.providerCredentialFailed"));
            }

            const output = rpcOutput(response.json) || {};
            const baseURL = typeof output.baseURL === "string" ? output.baseURL.trim() : "";
            if (!baseURL) {
                throw new Error(rt.I18n.T("error.providerNoURL"));
            }
            return {
                key: typeof output.key === "string" ? output.key : "",
                baseURL,
            };
        },
    };
}

module.exports = { createCredentials };

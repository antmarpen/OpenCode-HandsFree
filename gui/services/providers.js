function listFromResponse(response) {
    if (response && response.json && Array.isArray(response.json.data)) {
        return response.json.data;
    }
    return [];
}

/**
 * Providers OpenCode can already use: they have an integration with at least one active connection
 * and a base URL, so the plugin can reuse both its URL and its credential.
 */
function createProviders(rt) {
    let list = [];
    let loading = false;
    let loaded = false;

    async function load() {
        if (loading) return;
        loading = true;
        try {
            const [providerResponse, integrationResponse] = await Promise.all([
                rt.Server.RequestAsync("GET", "/api/provider", null, { server: "local" }),
                rt.Server.RequestAsync("GET", "/api/integration", null, { server: "local" }),
            ]);
            if (!providerResponse.ok || !integrationResponse.ok) {
                throw new Error(
                    `HTTP ${providerResponse.status}/${integrationResponse.status}`
                );
            }
            const providers = listFromResponse(providerResponse);
            const integrations = listFromResponse(integrationResponse);
            const connected = new Set(
                integrations
                    .filter(
                        (item) =>
                            item &&
                            typeof item.id === "string" &&
                            Array.isArray(item.connections) &&
                            item.connections.length > 0
                    )
                    .map((item) => item.id)
            );

            const next = [];
            for (const item of providers) {
                if (!item || typeof item.id !== "string" || !item.integrationID) continue;
                if (!connected.has(item.integrationID)) continue;
                const baseURL =
                    item.settings && typeof item.settings.baseURL === "string"
                        ? item.settings.baseURL.trim()
                        : "";
                if (!baseURL) continue;
                next.push({
                    id: item.id,
                    name: typeof item.name === "string" && item.name ? item.name : item.id,
                    baseURL,
                });
            }
            next.sort((a, b) => a.name.localeCompare(b.name));
            list = next;
        } catch (error) {
            rt.Console.Warn("voice: could not list OpenCode providers", String(error));
        }
        loading = false;
        loaded = true;
        rt.refresh();
    }

    function find(providerID) {
        return list.find((item) => item.id === providerID);
    }

    function modelName(providerID, modelID) {
        const entries = rt.Models.List() || [];
        const match = entries.find(
            (entry) => entry.providerId === providerID && entry.modelId === modelID
        );
        return match && typeof match.name === "string" ? match.name : undefined;
    }

    void load();
    rt.Server.Connected.Connect((connected) => {
        if (connected) void load();
    });
    rt.Server.OnEvent("integration.").Connect(() => void load());
    rt.Server.OnEvent("credential.").Connect(() => void load());

    return {
        list: () => list,
        find,
        modelName,
        load,
        loaded: () => loaded,
    };
}

module.exports = { createProviders };

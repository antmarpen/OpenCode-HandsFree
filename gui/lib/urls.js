/** Joins a provider base URL and an API path without doubling or missing the slash. */
function endpoint(base, path) {
    return `${String(base || "").replace(/\/+$/, "")}/${String(path || "").replace(/^\/+/, "")}`;
}

/**
 * A URL safe to write to the log: origin and path only, so credentials or tokens carried
 * in the userinfo or the query string never reach the log file.
 */
function safeURL(value) {
    const match = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]+)([^?#]*)/i.exec(String(value || ""));
    return match ? `${match[1]}${match[2]}` : "(unparseable URL)";
}

function isLoopbackURL(value) {
    const text = String(value || "").trim();
    return /^https?:\/\/(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::\d{1,5})?(?:\/|$)/i.test(text);
}

module.exports = { endpoint, safeURL, isLoopbackURL };

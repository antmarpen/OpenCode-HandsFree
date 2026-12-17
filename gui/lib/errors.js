function errorMessage(error) {
    if (error && typeof error === "object" && typeof error.message === "string") {
        return error.message;
    }
    return String(error);
}

/**
 * What may be written to the log: the HTTP status, but never the provider body, which is
 * untrusted text and can echo the request or contain another service's data.
 */
function errorForLog(error) {
    const message = errorMessage(error);
    const status = /^HTTP \d{3}:/.exec(message);
    return status ? `${status[0]} (body omitted)` : message;
}

module.exports = { errorMessage, errorForLog };

/**
 * Yields to the host frame clock so long audio work stays inside the Psychoscript
 * cooperative time slice instead of blocking the VM past its watchdog budget.
 */
function yieldToHost() {
    if (typeof task !== "undefined" && task && typeof task.wait === "function") {
        return task.wait(0);
    }
    return Promise.resolve();
}

module.exports = { yieldToHost };

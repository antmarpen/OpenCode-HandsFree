/** Small FIFO for completed captures; a capture is never silently evicted. */
function createTurnQueue(limit) {
    const items = [];
    return {
        push(value) {
            if (items.length >= limit) return false;
            items.push(value);
            return true;
        },
        shift() {
            return items.shift();
        },
        full: () => items.length >= limit,
        clear() {
            items.length = 0;
        },
        get length() {
            return items.length;
        },
    };
}

module.exports = { createTurnQueue };

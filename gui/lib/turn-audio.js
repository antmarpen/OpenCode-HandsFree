const { inspect, slice } = require("./wav");

// Keep soft consonants around the time the microphone level crosses the speech threshold.
const PRE_ROLL_MS = 600;
const TRAIL_MS = 700;

function trimTurn(raw, capturedAt, trim) {
    if (!trim) return raw;
    const source = inspect(raw, false);
    if (!source.valid) return raw;
    const start = Math.max(0, (trim.startAt - capturedAt - PRE_ROLL_MS) / 1000);
    const end = Math.min(source.duration, (trim.endAt - capturedAt + TRAIL_MS) / 1000);
    if (start >= end || (start === 0 && end === source.duration)) return raw;
    return slice(raw, start, end);
}

module.exports = { trimTurn };

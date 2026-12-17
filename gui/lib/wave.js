/**
 * Scrolling waveform history. New microphone levels enter on the right while
 * previous bars keep their recorded height and move left until they leave the
 * window, so the wave stays alive after the user stops speaking.
 */
const SCROLL_BARS_PER_SECOND = 16;

function createWaveTracker(count = 32) {
    let samples = [];
    let smoothed = 0;

    function reset() {
        samples = [];
        smoothed = 0;
    }

    function push(seconds, level) {
        const target = Math.max(0, Math.min(1, Number.isFinite(level) ? level : 0));
        smoothed += (target - smoothed) * (target > smoothed ? 0.35 : 0.1);
        samples.push({ t: seconds, v: smoothed });
        const retention = (count + 2) / SCROLL_BARS_PER_SECOND + 0.25;
        while (samples.length > 2 && samples[0].t < seconds - retention) samples.shift();
    }

    function valueAt(time) {
        if (samples.length === 0 || time <= samples[0].t) return 0;
        const last = samples[samples.length - 1];
        if (time >= last.t) return last.v;
        for (let index = samples.length - 1; index > 0; index--) {
            const after = samples[index];
            const before = samples[index - 1];
            if (time >= before.t) {
                const span = Math.max(1e-6, after.t - before.t);
                return before.v + ((after.v - before.v) * (time - before.t)) / span;
            }
        }
        return samples[0].v;
    }

    function heights(seconds) {
        const now = Number.isFinite(seconds) ? seconds : 0;
        const bars = [];
        for (let index = 0; index < count; index++) {
            const age = (count - 1 - index) / SCROLL_BARS_PER_SECOND;
            const value = valueAt(now - age);
            const height = 2 + 18 * Math.min(1, value * 1.75);
            bars.push(Math.max(2, Math.min(20, height)));
        }
        return bars;
    }

    return { reset, push, heights };
}

module.exports = { createWaveTracker, SCROLL_BARS_PER_SECOND };

// The native label supports text only. These strokes grow around the midline.
const BARS = "∙ıI|";
const SILENCE = BARS[0].repeat(64);

// Map raw RMS to the logarithmic meter range, about -54 to -12 dBFS.
function rmsToLevel(rms) {
    return rms > 0.002 ? Math.min(1, Math.log(rms / 0.002) / Math.log(125)) : 0;
}

function createMeter() {
    let history = SILENCE;
    let level = 0;
    return {
        sample(rms) {
            const target = rmsToLevel(rms);
            level += (target - level) * (target > level ? 0.8 : 0.35);
            const bar = BARS[Math.round(level * (BARS.length - 1))];
            const next = history.slice(1) + bar;
            const changed = next !== history;
            history = next;
            return changed;
        },
        reset() {
            history = SILENCE;
            level = 0;
        },
        label: () => history,
    };
}

/** Rolling RMS levels for the native bar wave (newest last). */
function createWaveMeter(count = 54) {
    const levels = Array.from({ length: count }, () => 0);
    let smoothed = 0;
    return {
        sample(rms) {
            const target = rmsToLevel(rms);
            smoothed += (target - smoothed) * (target > smoothed ? 0.8 : 0.35);
            levels.shift();
            levels.push(smoothed);
        },
        reset() {
            smoothed = 0;
            levels.fill(0);
        },
        levels: () => levels,
    };
}

module.exports = { createMeter, createWaveMeter, rmsToLevel };

/**
 * Adaptive background-noise floor for conversation voice detection.
 *
 * The driver feeds the smoothed logarithmic microphone level (0..1) every
 * tick. The tracker estimates the steady background level and raises the
 * voice threshold above it, so a fan, traffic or café murmur does not
 * false-trigger a turn, while speech clearly above the room still counts.
 *
 * This is level gating only: it does not remove noise from the audio and is
 * not echo cancellation (AEC) or a denoise model. Loud intermittent noise
 * (dishes, nearby speech) can still cross the threshold, and very loud
 * steady noise raises the threshold until quiet speech may be missed;
 * strength trades one against the other.
 */

const MAX_THRESHOLD = 0.6;
/** Level margin above the floor per strength step. */
const MARGIN_PER_STRENGTH = 0.04;

function validNoiseStrength(value) {
    return Number.isInteger(value) && value >= 1 && value <= 5;
}

function createNoiseFloor(baseThreshold) {
    let floor = null;

    function threshold(strength) {
        if (floor === null) return baseThreshold;
        const margin = MARGIN_PER_STRENGTH * (validNoiseStrength(strength) ? strength : 2);
        return Math.min(MAX_THRESHOLD, Math.max(baseThreshold, floor + margin));
    }

    return {
        reset() {
            floor = null;
        },
        floor: () => floor,
        /**
         * Feeds one level sample and returns the voice threshold to use for
         * it. Samples while a reply plays are ignored for estimation, since
         * the speakers, not the room, dominate the microphone then.
         */
        sample(level, options) {
            const strength = validNoiseStrength(options.strength) ? options.strength : 2;
            if (!Number.isFinite(level)) return threshold(strength);
            level = Math.min(1, Math.max(0, level));
            if (!options.playing) {
                if (floor === null) {
                    // Seed from the first sample so a noisy room is gated from
                    // the start; the fast fall below corrects a loud seed.
                    floor = level;
                } else if (level < floor) {
                    floor += (level - floor) * 0.2;
                } else if (level < threshold(strength)) {
                    floor += (level - floor) * 0.02;
                } else {
                    // Above threshold: could be speech or steady noise. Rise
                    // very slowly so constant noise is eventually gated but a
                    // spoken sentence does not raise its own threshold.
                    floor += (level - floor) * 0.004;
                }
            }
            return threshold(strength);
        },
        threshold,
    };
}

module.exports = { createNoiseFloor, validNoiseStrength, MAX_THRESHOLD };

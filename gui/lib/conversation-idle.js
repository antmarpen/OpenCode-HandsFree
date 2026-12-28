/** Pure idle-timeout check for the conversation loop. */

/**
 * True when no voice, playback or transcription activity has happened for the
 * configured number of minutes. Zero (or invalid) disables the timeout.
 */
function isIdleExpired(now, lastActivityAt, idleTimeoutMinutes) {
    const minutes = Number(idleTimeoutMinutes);
    if (!Number.isFinite(minutes) || minutes <= 0) return false;
    if (!lastActivityAt) return false;
    return now - lastActivityAt >= minutes * 60000;
}

module.exports = { isIdleExpired };

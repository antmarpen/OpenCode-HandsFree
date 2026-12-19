// Draft page geometry mirrored from Desktop 2.6.4 (`shell/view/draft.rs` and `egg/view.rs`)
// so the floating control can live in `window.overlay` without waiting on draft page repaints.
const TITLEBAR_TOP = 52;
const PANEL_BOTTOM = 16;
const PANEL_SIDE = 16;
const CONTENT_TOP_RATIO = 0.25375;
const CONTENT_MIN_TOP = 48;
const WORDMARK_SPAN_RATIO = 0.8;
const WORDMARK_MAX_SPAN = 720;
const WORDMARK_RATIO = 42 / 234;
/** Matches the composer slot anchor: lift 32 pt above the composer's top edge. */
const CONTROL_LIFT = 32;

function draftControlTop(width, height) {
    const w = Number(width);
    const h = Number(height);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return 0;
    const panelWidth = Math.max(0, w - PANEL_SIDE * 2);
    const panelHeight = Math.max(0, h - TITLEBAR_TOP - PANEL_BOTTOM);
    const contentTop =
        TITLEBAR_TOP + Math.max(CONTENT_MIN_TOP, CONTENT_TOP_RATIO * panelHeight);
    const span = WORDMARK_SPAN_RATIO * Math.min(Math.max(0, panelWidth - 48), WORDMARK_MAX_SPAN);
    return contentTop + span * WORDMARK_RATIO - CONTROL_LIFT;
}

module.exports = { draftControlTop };

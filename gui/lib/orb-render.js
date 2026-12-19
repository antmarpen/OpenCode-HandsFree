const { DEFAULT_CONTROL_INK, normalizeColor } = require("./control-color");

function channels(hex) {
    const color = normalizeColor(hex);
    return [
        parseInt(color.slice(1, 3), 16) / 255,
        parseInt(color.slice(3, 5), 16) / 255,
        parseInt(color.slice(5, 7), 16) / 255,
    ];
}

function mix(a, b, amount) {
    const t = Math.max(0, Math.min(1, amount));
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * Software version of the mockup's liquid-light shader. Writes straight-alpha
 * RGBA pixels into `pixels` for an Images.UpdateRgba surface.
 */
function renderOrb(pixels, size, seconds, accent, ink = DEFAULT_CONTROL_INK) {
    const base = channels(accent);
    const highlight = channels(normalizeColor(ink, DEFAULT_CONTROL_INK));
    const time = Number.isFinite(seconds) ? seconds : 0.9;
    const blobs = [];
    for (let index = 0; index < 5; index++) {
        const fi = index;
        const t = time * (0.52 + fi * 0.045) + fi * 1.7;
        const homeX = Math.cos(fi * 2.2) * 0.22;
        const homeY = Math.sin(fi * 1.6) * 0.2;
        const cx = homeX + Math.cos(t + fi * 0.5) * 0.2;
        const cy = homeY + Math.sin(t * 1.08 + fi) * 0.25;
        const radius = 0.38 + 0.06 * Math.sin(fi * 2.4);
        const sigma = radius * 0.48;
        const whiteAmount = 0.34 + 0.12 * fi + 0.04 * Math.sin(time * 0.4 + fi);
        blobs.push({
            cx,
            cy,
            factor: 1 / (2 * sigma * sigma),
            wax: mix(base, highlight, whiteAmount),
        });
    }

    for (let y = 0; y < size; y++) {
        const py = 1 - ((y + 0.5) / size) * 2;
        for (let x = 0; x < size; x++) {
            const px = ((x + 0.5) / size) * 2 - 1;
            let field = 0;
            let wr = 0;
            let wg = 0;
            let wb = 0;
            for (const blob of blobs) {
                const dx = px - blob.cx;
                const dy = py - blob.cy;
                const weight = Math.exp(-(dx * dx + dy * dy) * blob.factor);
                field += weight;
                wr += blob.wax[0] * weight;
                wg += blob.wax[1] * weight;
                wb += blob.wax[2] * weight;
            }
            let red = base[0];
            let green = base[1];
            let blue = base[2];
            if (field > 0.0001) {
                const amount = Math.max(0, Math.min(0.94, (1 - Math.exp(-field * 2.5)) * 1.1));
                red += (wr / field - red) * amount;
                green += (wg / field - green) * amount;
                blue += (wb / field - blue) * amount;
            }
            const radial = Math.sqrt(px * px + py * py);
            const edge = Math.max(0, Math.min(1, (0.995 - radial) / 0.055));
            const offset = (y * size + x) * 4;
            pixels[offset] = Math.round(red * 255);
            pixels[offset + 1] = Math.round(green * 255);
            pixels[offset + 2] = Math.round(blue * 255);
            pixels[offset + 3] = Math.round(edge * 255);
        }
    }
    return pixels;
}

function createOrbPixels(size) {
    return new Uint8Array(size * size * 4);
}

module.exports = { renderOrb, createOrbPixels };

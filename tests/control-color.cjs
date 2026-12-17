const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync(require.resolve("../gui/lib/control-color.js"), "utf8");
const colorModule = { exports: {} };
vm.runInNewContext(source, { module: colorModule });
const {
    DEFAULT_CONTROL_COLOR,
    COLOR_PRESETS,
    normalizeColor,
    mixHex,
    withAlpha,
} = colorModule.exports;

test("normalizes valid hex colors and falls back for invalid values", () => {
    assert.equal(normalizeColor("#ABCDEF"), "#abcdef");
    assert.equal(normalizeColor("ABCDEF"), "#abcdef");
    assert.equal(normalizeColor("#AbC"), "#aabbcc");
    assert.equal(normalizeColor("AbC"), "#aabbcc");
    assert.equal(normalizeColor("xyz"), DEFAULT_CONTROL_COLOR);
    assert.equal(normalizeColor(null), DEFAULT_CONTROL_COLOR);
    assert.equal(normalizeColor("red; background:url(x)"), DEFAULT_CONTROL_COLOR);
    assert.equal(normalizeColor("#405aff;color:red"), DEFAULT_CONTROL_COLOR);
    assert.equal(normalizeColor("url(#405aff)"), DEFAULT_CONTROL_COLOR);
    assert.equal(COLOR_PRESETS.length, 6);
});

test("mixes hex colors with clamped amounts", () => {
    assert.equal(mixHex("#000000", "#ffffff", 0.5), "#808080");
    assert.equal(mixHex("#000000", "#ffffff", -1), "#000000");
    assert.equal(mixHex("#000000", "#ffffff", 2), "#ffffff");
});

test("encodes alpha as a clamped hex byte", () => {
    assert.equal(withAlpha("#405AFF", 0.5), "#405aff80");
    assert.equal(withAlpha("#123", 0), "#11223300");
    assert.equal(withAlpha("#123456", 1), "#123456ff");
});

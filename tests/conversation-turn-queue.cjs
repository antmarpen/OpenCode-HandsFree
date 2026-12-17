const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const source = fs.readFileSync(path.resolve(__dirname, "../gui/lib/turn-queue.js"), "utf8");
const loadedModule = { exports: {} };
vm.runInNewContext(source, { module: loadedModule });
const { createTurnQueue } = loadedModule.exports;

test("turn queue preserves order and refuses overflow without evicting audio", () => {
    const queue = createTurnQueue(2);
    assert.equal(queue.push({ audio: "first" }), true);
    assert.equal(queue.push({ audio: "second" }), true);
    assert.equal(queue.full(), true);
    assert.equal(queue.push({ audio: "third" }), false);
    assert.equal(queue.shift().audio, "first");
    assert.equal(queue.shift().audio, "second");
    assert.equal(queue.length, 0);
});

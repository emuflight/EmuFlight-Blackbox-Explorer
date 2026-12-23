"use strict";
// Header parsing through parseHeader with the smallest header it accepts.
const test = require("node:test");
const assert = require("node:assert");
const vm = require("node:vm");
const { createContext, parseHeaderText, MIN_HEADER } = require("./helpers/harness.js");

// Without the break after this case, the Cleanflight parseInt overwrote the divided value (550 instead of 5.5).
test("digitalIdleOffset is stored as percent (raw / 100)", () => {
    assert.strictEqual(parseHeaderText(MIN_HEADER + "H digitalIdleOffset:550\n", ["digitalIdleOffset"]).digitalIdleOffset, 5.5);
});

test("dshot_idle_value alias maps to digitalIdleOffset", () => {
    assert.strictEqual(parseHeaderText(MIN_HEADER + "H dshot_idle_value:550\n", ["digitalIdleOffset"]).digitalIdleOffset, 5.5);
});

test("digitalIdleOffset of 0 stays 0", () => {
    assert.strictEqual(parseHeaderText(MIN_HEADER + "H digitalIdleOffset:0\n", ["digitalIdleOffset"]).digitalIdleOffset, 0);
});

test("parseHeader rejects a header without I frame definitions", () => {
    assert.throws(() => parseHeaderText("H Product:Blackbox flight data recorder by Nicholas Sherlock\nH Data version:2\nH digitalIdleOffset:550\n"), /missing required definitions for I frames/);
});

// Parses a header and returns the low-pass type tables that the header dialog and the spectrum labels read.
function filterTables(headerLines) {
    const ctx = createContext();
    ctx.data = new Uint8Array(Buffer.from(MIN_HEADER + headerLines, "latin1"));
    return JSON.parse(vm.runInContext(
        "(function () { var p = new FlightLogParser(data); p.parseHeader(0, data.length);" +
        " return JSON.stringify({ api: p.sysConfig.apiVersion, filter: Array.from(FILTER_TYPE), rc: Array.from(RC_SMOOTHING_INPUT_TYPE) }); })()", ctx));
}

const EMUF_REV = "H Firmware revision:EmuFlight 0.5.0-dev (abc1234) HELIOSPRING\n";
const OLD_TABLE = ["PT1", "BIQUAD", "PT2", "PT3", "PT4"];
const NEW_TABLE = ["PT1", "PT2", "PT3"];

// API 1.55.4 renumbered the low-pass types; the revision string reads 0.5.0 before and after, so only the API line tells them apart.
test("EmuFlight log with API version 1.55.4 decodes PT1, PT2, PT3", () => {
    const t = filterTables(EMUF_REV + "H API version:1.55.4\n");
    assert.strictEqual(t.api, "1.55.4");
    assert.deepStrictEqual(t.filter, NEW_TABLE);
    assert.deepStrictEqual(t.rc, NEW_TABLE);
});

test("EmuFlight log with a later API version keeps the new table", () => {
    assert.deepStrictEqual(filterTables(EMUF_REV + "H API version:1.55.5\n").filter, NEW_TABLE);
    assert.deepStrictEqual(filterTables(EMUF_REV + "H API version:1.56.0\n").filter, NEW_TABLE);
});

test("EmuFlight log below API 1.55.4 keeps the old table", () => {
    for (const api of ["1.55.3", "1.55.0", "1.54.0"]) {
        const t = filterTables(EMUF_REV + "H API version:" + api + "\n");
        assert.deepStrictEqual(t.filter, OLD_TABLE, api);
        assert.deepStrictEqual(t.rc, OLD_TABLE, api);
    }
});

test("EmuFlight log without an API version line keeps the old table", () => {
    const t = filterTables(EMUF_REV);
    assert.strictEqual(t.api ?? null, null);
    assert.deepStrictEqual(t.filter, OLD_TABLE);
    assert.deepStrictEqual(t.rc, OLD_TABLE);
});

test("a malformed API version line is ignored and the old table stays", () => {
    for (const bad of ["abc", "1.55", "1.55.4-dev", "", "01.55.4", "1.55.04", "99999999999.1.1"]) {
        const t = filterTables(EMUF_REV + "H API version:" + bad + "\n");
        assert.strictEqual(t.api ?? null, null, JSON.stringify(bad));
        assert.deepStrictEqual(t.filter, OLD_TABLE, JSON.stringify(bad));
    }
});

test("a Betaflight log keeps its own tables whatever the API version line says", () => {
    const rev = "H Firmware revision:Betaflight 4.5.0 (abc1234) STM32F405\n";
    const base = filterTables(rev);
    const withApi = filterTables(rev + "H API version:1.55.4\n");
    assert.deepStrictEqual(withApi.filter, base.filter);
    assert.deepStrictEqual(withApi.rc, base.rc);
    assert.notDeepStrictEqual(withApi.filter, NEW_TABLE);
});

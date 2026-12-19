import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  SvgError,
  buildMaskableSvg,
  formatNumber,
  inspectSvg,
  maskableFrame,
  parseViewBox,
} from "../src/svg.ts";

const fixture = (name: string): string => readFileSync(join(import.meta.dirname, "fixtures", name), "utf8");

test("reads a viewBox", () => {
  assert.deepEqual(inspectSvg(fixture("icon.svg")).viewBox, { x: 0, y: 0, width: 24, height: 24 });
});

test("keeps an offset viewBox", () => {
  assert.deepEqual(inspectSvg(fixture("icon-offset.svg")).viewBox, { x: 4, y: 4, width: 16, height: 16 });
});

test("derives a viewBox from width and height", () => {
  assert.deepEqual(inspectSvg(fixture("icon-width-height.svg")).viewBox, { x: 0, y: 0, width: 48, height: 48 });
});

test("rejects an SVG without a size", () => {
  assert.throws(() => inspectSvg(fixture("icon-no-size.svg")), SvgError);
});

test("rejects a malformed viewBox", () => {
  assert.throws(() => inspectSvg('<svg viewBox="0 0 nope 24"><rect/></svg>'), SvgError);
});

test("parses comma-separated viewBox numbers", () => {
  assert.deepEqual(parseViewBox("1, 2, 30, 40"), { x: 1, y: 2, width: 30, height: 40 });
});

test("rejects a zero-size viewBox", () => {
  assert.equal(parseViewBox("0 0 0 24"), null);
});

test("maskableFrame squares a non-square canvas", () => {
  assert.deepEqual(maskableFrame({ x: 0, y: 0, width: 100, height: 50 }), {
    size: 100,
    x: 10,
    y: 10,
    width: 80,
    height: 80,
  });
});

test("maskableFrame insets the artwork by the padding fraction", () => {
  const frame = maskableFrame({ x: 0, y: 0, width: 24, height: 24 });
  assert.equal(frame.x, 2.4);
  assert.equal(frame.width, 19.2);
});

test("maskableFrame rejects padding outside 0..0.5", () => {
  assert.throws(() => maskableFrame({ x: 0, y: 0, width: 24, height: 24 }, 0.5), RangeError);
  assert.throws(() => maskableFrame({ x: 0, y: 0, width: 24, height: 24 }, -0.1), RangeError);
});

test("buildMaskableSvg adds a full-bleed background", () => {
  const maskable = buildMaskableSvg(fixture("icon.svg"), { background: "#ffffff" });
  assert.match(maskable, /<rect width="24" height="24" fill="#ffffff"\/>/);
});

test("buildMaskableSvg nests the artwork inside the safe zone", () => {
  const maskable = buildMaskableSvg(fixture("icon.svg"), { background: "#000000" });
  assert.match(maskable, /x="2\.4" y="2\.4" width="19\.2" height="19\.2" viewBox="0 0 24 24"/);
  assert.match(maskable, /<circle cx="12" cy="12" r="10"/);
});

test("buildMaskableSvg drops geometry attributes from the nested tag", () => {
  const maskable = buildMaskableSvg(fixture("icon-width-height.svg"), { background: "#ffffff" });
  const nested = /<svg[^>]*x="4\.8"[^>]*>/.exec(maskable);
  assert.ok(nested, "nested svg with the safe-zone offset");
  assert.doesNotMatch(nested[0], /width="48"/);
});

test("formatNumber trims floating-point noise", () => {
  assert.equal(formatNumber(19.200000000000003), "19.2");
  assert.equal(formatNumber(24), "24");
});

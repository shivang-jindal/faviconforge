import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PngError, isPng, readPngSize } from "../src/png.ts";

const fixture = (name: string): Uint8Array => readFileSync(join(import.meta.dirname, "fixtures", name));

test("recognises a PNG by its signature", () => {
  assert.equal(isPng(fixture("icon-32.png")), true);
  assert.equal(isPng(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>")), false);
});

test("reads the IHDR size of a 32x32 PNG", () => {
  assert.deepEqual(readPngSize(fixture("icon-32.png")), { width: 32, height: 32 });
});

test("reads the IHDR size of a 180x180 PNG", () => {
  assert.deepEqual(readPngSize(fixture("icon-180.png")), { width: 180, height: 180 });
});

test("rejects a non-PNG", () => {
  assert.throws(() => readPngSize(fixture("not-an-icon.txt")), PngError);
});

test("rejects a truncated PNG", () => {
  assert.throws(() => readPngSize(fixture("icon-32.png").slice(0, 20)), PngError);
});

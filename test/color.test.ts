import test from "node:test";
import assert from "node:assert/strict";
import { normalizeColor } from "../src/color.ts";

test("expands a three-digit hex color", () => {
  assert.equal(normalizeColor("#abc"), "#aabbcc");
});

test("lowercases and trims a six-digit hex color", () => {
  assert.equal(normalizeColor("  #0F172A "), "#0f172a");
});

test("rejects anything that is not #rgb or #rrggbb", () => {
  for (const value of ["", "abc", "#ggg", "#12345", "#1234567", "#12345678", "red", "rgb(1,2,3)"]) {
    assert.equal(normalizeColor(value), null, value);
  }
});

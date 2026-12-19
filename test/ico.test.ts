import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { IcoError, buildIco, canEmbedInIco, parseIco } from "../src/ico.ts";

const png32 = new Uint8Array(readFileSync(join(import.meta.dirname, "fixtures", "icon-32.png")));
const png256 = new Uint8Array(readFileSync(join(import.meta.dirname, "fixtures", "icon-256.png")));
const png512 = new Uint8Array(readFileSync(join(import.meta.dirname, "fixtures", "icon-512.png")));

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

test("canEmbedInIco accepts square images up to 256", () => {
  assert.equal(canEmbedInIco(16, 16), true);
  assert.equal(canEmbedInIco(256, 256), true);
});

test("canEmbedInIco rejects oversized and non-square images", () => {
  assert.equal(canEmbedInIco(512, 512), false);
  assert.equal(canEmbedInIco(100, 50), false);
  assert.equal(canEmbedInIco(0, 0), false);
});

test("buildIco writes the ICONDIR header", () => {
  const ico = buildIco([{ width: 32, height: 32, png: png32 }]);
  assert.deepEqual([...ico.slice(0, 6)], [0, 0, 1, 0, 1, 0]);
});

test("buildIco writes the directory entry", () => {
  const ico = buildIco([{ width: 32, height: 32, png: png32 }]);
  const data = view(ico);
  assert.equal(ico[6], 32);
  assert.equal(ico[7], 32);
  assert.equal(data.getUint16(10, true), 1);
  assert.equal(data.getUint16(12, true), 32);
  assert.equal(data.getUint32(14, true), png32.length);
  assert.equal(data.getUint32(18, true), 22);
  assert.deepEqual(ico.slice(22), png32);
});

test("buildIco encodes 256 as zero in the size byte", () => {
  const ico = buildIco([{ width: 256, height: 256, png: png256 }]);
  assert.equal(ico[6], 0);
  assert.equal(ico[7], 0);
});

test("buildIco rejects an image ICO cannot represent", () => {
  assert.throws(() => buildIco([{ width: 512, height: 512, png: png512 }]), IcoError);
});

test("buildIco rejects a non-PNG payload", () => {
  assert.throws(() => buildIco([{ width: 32, height: 32, png: new TextEncoder().encode("nope") }]), IcoError);
});

test("parseIco round-trips the embedded PNG", () => {
  const images = parseIco(buildIco([{ width: 32, height: 32, png: png32 }]));
  assert.equal(images.length, 1);
  assert.equal(images[0].width, 32);
  assert.deepEqual(images[0].png, png32);
});

test("parseIco rejects a truncated file", () => {
  assert.throws(() => parseIco(buildIco([{ width: 32, height: 32, png: png32 }]).slice(0, 10)), IcoError);
});

test("parseIco rejects an entry whose size disagrees with its PNG", () => {
  const ico = buildIco([{ width: 32, height: 32, png: png32 }]);
  ico[6] = 16;
  ico[7] = 16;
  assert.throws(() => parseIco(ico), /says 16x16/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  KitError,
  buildKit,
  shortName,
  type Kit,
  type KitSource,
  type WebManifest,
} from "../src/kit.ts";

const fixture = (name: string): string => join(import.meta.dirname, "fixtures", name);
const svgText = readFileSync(fixture("icon.svg"), "utf8");
const svgSource: KitSource = { kind: "svg", sourceName: "icon.svg", text: svgText };
const pngSource = (name: string): KitSource => ({
  kind: "png",
  sourceName: name,
  bytes: new Uint8Array(readFileSync(fixture(name))),
});
const options = { name: "My App", themeColor: "#0f172a", background: "#ffffff" };

function textFile(kit: Kit, name: string): string {
  const file = kit.files.find((candidate) => candidate.name === name);
  assert.ok(file, `${name} exists`);
  assert.equal(typeof file.content, "string");
  return file.content as string;
}

function manifestOf(kit: Kit): WebManifest {
  return JSON.parse(textFile(kit, "site.webmanifest")) as WebManifest;
}

test("an SVG kit contains the vector kit files", () => {
  const kit = buildKit(svgSource, options);
  assert.deepEqual(
    kit.files.map((file) => file.name),
    ["favicon.svg", "favicon-maskable.svg", "site.webmanifest", "browserconfig.xml", "head.html", "README.md"],
  );
});

test("the SVG manifest carries name, colors and both icon purposes", () => {
  const manifest = manifestOf(buildKit(svgSource, options));
  assert.equal(manifest.name, "My App");
  assert.equal(manifest.short_name, "My App");
  assert.equal(manifest.theme_color, "#0f172a");
  assert.equal(manifest.background_color, "#ffffff");
  assert.deepEqual(
    manifest.icons.map((icon) => [icon.src, icon.sizes, icon.type, icon.purpose]),
    [
      ["favicon.svg", "any", "image/svg+xml", "any"],
      ["favicon-maskable.svg", "any", "image/svg+xml", "maskable"],
    ],
  );
});

test("the SVG kit writes a padded maskable variant", () => {
  const kit = buildKit(svgSource, options);
  const maskable = textFile(kit, "favicon-maskable.svg");
  assert.match(maskable, /<rect width="24" height="24" fill="#ffffff"\/>/);
  assert.match(maskable, /x="2\.4" y="2\.4" width="19\.2" height="19\.2"/);
});

test("the SVG kit never emits raster icons", () => {
  const kit = buildKit(svgSource, options);
  for (const name of ["favicon.png", "favicon.ico", "apple-touch-icon.png"]) {
    assert.equal(kit.files.some((file) => file.name === name), false, name);
  }
  assert.ok(kit.notes.some((note) => note.includes("no PNG or ICO icons")));
});

test("shortName keeps short names", () => {
  assert.equal(shortName("My App"), "My App");
  assert.equal(shortName("  Padded  "), "Padded");
});

test("shortName cuts a long name at a word boundary", () => {
  assert.equal(shortName("A Very Long Application Name"), "A Very Long");
  assert.equal(shortName("Favicon Forge"), "Favicon");
});

test("shortName hard-cuts a single long word", () => {
  assert.equal(shortName("Supercalifragilistic"), "Supercalifra");
});

test("shortName never splits a surrogate pair", () => {
  assert.equal(shortName("abcdefghijk🚀"), "abcdefghijk🚀");
});

test("a base path reaches the manifest and the head snippet", () => {
  const kit = buildKit(svgSource, { ...options, basePath: "/docs" });
  assert.equal(manifestOf(kit).start_url, "/docs/");
  assert.match(textFile(kit, "head.html"), /href="\/docs\/favicon\.svg"/);
  assert.match(textFile(kit, "head.html"), /href="\/docs\/site\.webmanifest"/);
});

test("a 32x32 PNG kit embeds an ICO and declares the real size", () => {
  const kit = buildKit(pngSource("icon-32.png"), options);
  assert.ok(kit.files.some((file) => file.name === "favicon.ico"));
  const manifest = manifestOf(kit);
  assert.deepEqual(
    manifest.icons.map((icon) => [icon.src, icon.sizes, icon.type]),
    [["favicon.png", "32x32", "image/png"]],
  );
});

test("a 32x32 PNG kit skips apple-touch and says why", () => {
  const kit = buildKit(pngSource("icon-32.png"), options);
  assert.equal(kit.files.some((file) => file.name === "apple-touch-icon.png"), false);
  assert.ok(kit.notes.some((note) => note.includes("apple-touch-icon.png was skipped")));
});

test("a 180x180 PNG kit writes apple-touch-icon", () => {
  const kit = buildKit(pngSource("icon-180.png"), options);
  assert.ok(kit.files.some((file) => file.name === "apple-touch-icon.png"));
  assert.match(textFile(kit, "head.html"), /rel="apple-touch-icon"/);
});

test("a 512x512 PNG kit skips ICO and apple-touch", () => {
  const kit = buildKit(pngSource("icon-512.png"), options);
  assert.equal(kit.files.some((file) => file.name === "favicon.ico"), false);
  assert.equal(kit.files.some((file) => file.name === "apple-touch-icon.png"), false);
  assert.ok(kit.notes.some((note) => note.includes("favicon.ico was skipped")));
});

test("a PNG kit has no maskable icon", () => {
  const manifest = manifestOf(buildKit(pngSource("icon-32.png"), options));
  assert.equal(manifest.icons.some((icon) => icon.purpose === "maskable"), false);
});

test("browserconfig carries the theme color and the PNG tile", () => {
  const svgConfig = textFile(buildKit(svgSource, options), "browserconfig.xml");
  assert.match(svgConfig, /<TileColor>#0f172a<\/TileColor>/);
  assert.doesNotMatch(svgConfig, /square150x150logo/);

  const pngConfig = textFile(buildKit(pngSource("icon-32.png"), options), "browserconfig.xml");
  assert.match(pngConfig, /<square150x150logo src="favicon.png" \/>/);
});

test("the generated README documents the files and the limits", () => {
  const readme = textFile(buildKit(svgSource, options), "README.md");
  assert.match(readme, /# Favicon kit - My App/);
  assert.match(readme, /favicon-maskable\.svg/);
  assert.match(readme, /iOS does not support SVG icons/);
});

test("buildKit rejects an empty name", () => {
  assert.throws(() => buildKit(svgSource, { ...options, name: "   " }), KitError);
});

test("buildKit rejects an invalid color", () => {
  assert.throws(() => buildKit(svgSource, { ...options, themeColor: "blue" }), KitError);
  assert.throws(() => buildKit(svgSource, { ...options, background: "#12345" }), KitError);
});

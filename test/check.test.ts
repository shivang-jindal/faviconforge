import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateKit, type Finding, type KitSnapshot } from "../src/check.ts";
import { buildKit, type Kit, type KitSource } from "../src/kit.ts";

const fixture = (name: string): string => join(import.meta.dirname, "fixtures", name);
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const svgSource: KitSource = { kind: "svg", sourceName: "icon.svg", text: readFileSync(fixture("icon.svg"), "utf8") };
const pngSource = (name: string): KitSource => ({
  kind: "png",
  sourceName: name,
  bytes: new Uint8Array(readFileSync(fixture(name))),
});
const options = { name: "My App", themeColor: "#0f172a", background: "#ffffff" };

function snapshot(kit: Kit): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  for (const file of kit.files) {
    files.set(file.name, typeof file.content === "string" ? encoder.encode(file.content) : file.content);
  }
  return files;
}

function textOf(files: KitSnapshot, name: string): string {
  const bytes = files.get(name);
  assert.ok(bytes, `${name} exists in the snapshot`);
  return decoder.decode(bytes);
}

function setText(files: Map<string, Uint8Array>, name: string, value: string): void {
  files.set(name, encoder.encode(value));
}

type MutableManifest = Record<string, unknown> & { icons?: Array<Record<string, unknown>> };

function editManifest(files: Map<string, Uint8Array>, edit: (manifest: MutableManifest) => void): void {
  const manifest = JSON.parse(textOf(files, "site.webmanifest")) as MutableManifest;
  edit(manifest);
  setText(files, "site.webmanifest", JSON.stringify(manifest));
}

function assertHas(findings: Finding[], severity: "error" | "warning", pattern: RegExp): void {
  const match = findings.some(
    (finding) => finding.severity === severity && pattern.test(`${finding.file}: ${finding.message}`),
  );
  assert.ok(match, `expected a ${severity} matching ${pattern}, got ${JSON.stringify(findings, null, 2)}`);
}

test("accepts a generated SVG kit", () => {
  assert.deepEqual(validateKit(snapshot(buildKit(svgSource, options))), []);
});

test("accepts a generated kit served from a base path", () => {
  assert.deepEqual(validateKit(snapshot(buildKit(svgSource, { ...options, basePath: "/docs" }))), []);
});

test("accepts a generated PNG kit", () => {
  assert.deepEqual(validateKit(snapshot(buildKit(pngSource("icon-32.png"), options))), []);
});

test("reports a missing manifest", () => {
  const findings = validateKit(new Map());
  assertHas(findings, "error", /site\.webmanifest: is missing/);
});

test("reports invalid manifest JSON", () => {
  const files = snapshot(buildKit(svgSource, options));
  setText(files, "site.webmanifest", "{ not json");
  assertHas(validateKit(files), "error", /site\.webmanifest: is not valid JSON/);
});

test("reports a referenced icon that does not exist", () => {
  const files = snapshot(buildKit(svgSource, options));
  files.delete("favicon.svg");
  assertHas(validateKit(files), "error", /icons\[0\]\.src "favicon\.svg" does not exist/);
});

test("resolves root-relative and query-string manifest icon sources", () => {
  const files = snapshot(buildKit(svgSource, options));
  editManifest(files, (manifest) => {
    manifest.icons![0].src = "/favicon.svg";
    manifest.icons![1].src = "./favicon-maskable.svg?v=2";
  });
  assert.deepEqual(validateKit(files), []);
});

test("reports a manifest size that disagrees with the PNG", () => {
  const files = snapshot(buildKit(pngSource("icon-32.png"), options));
  editManifest(files, (manifest) => {
    manifest.icons![0].sizes = "64x64";
  });
  assertHas(validateKit(files), "error", /declares 64x64 but favicon\.png is 32x32/);
});

test("reports an invalid theme color", () => {
  const files = snapshot(buildKit(svgSource, options));
  editManifest(files, (manifest) => {
    manifest.theme_color = "blue";
  });
  assertHas(validateKit(files), "error", /theme_color "blue" is not a hex color/);
});

test("reports a missing manifest name", () => {
  const files = snapshot(buildKit(svgSource, options));
  editManifest(files, (manifest) => {
    manifest.name = "";
  });
  assertHas(validateKit(files), "error", /name must be a non-empty string/);
});

test("reports a PNG icon declared with sizes any", () => {
  const files = snapshot(buildKit(pngSource("icon-32.png"), options));
  editManifest(files, (manifest) => {
    manifest.icons![0].sizes = "any";
  });
  assertHas(validateKit(files), "error", /is a PNG but declares sizes "any"/);
});

test("reports an invalid ICO container", () => {
  const files = snapshot(buildKit(pngSource("icon-32.png"), options));
  files.set("favicon.ico", encoder.encode("bad"));
  assertHas(validateKit(files), "error", /favicon\.ico: ICO is shorter/);
});

test("reports an apple-touch-icon that is not 180x180", () => {
  const files = snapshot(buildKit(pngSource("icon-32.png"), options));
  files.set("apple-touch-icon.png", new Uint8Array(readFileSync(fixture("icon-32.png"))));
  assertHas(validateKit(files), "error", /apple-touch-icon\.png: is 32x32; iOS expects 180x180/);
});

test("warns when head.html is missing", () => {
  const files = snapshot(buildKit(svgSource, options));
  files.delete("head.html");
  const findings = validateKit(files);
  assertHas(findings, "warning", /head\.html: is missing/);
  assert.equal(findings.some((finding) => finding.severity === "error"), false);
});

test("reports a head.html link to a missing file", () => {
  const files = snapshot(buildKit(svgSource, options));
  setText(files, "head.html", textOf(files, "head.html").replaceAll("/favicon.svg", "/missing.svg"));
  assertHas(validateKit(files), "error", /head\.html: links to "\/missing\.svg"/);
});

test("reports a browserconfig reference to a missing file", () => {
  const files = snapshot(buildKit(pngSource("icon-32.png"), options));
  setText(files, "browserconfig.xml", textOf(files, "browserconfig.xml").replaceAll("favicon.png", "nope.png"));
  assertHas(validateKit(files), "error", /browserconfig\.xml: references "nope\.png"/);
});

test("warns about a maskable icon without a background", () => {
  const files = snapshot(buildKit(svgSource, options));
  setText(files, "favicon-maskable.svg", '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>');
  assertHas(validateKit(files), "warning", /favicon-maskable\.svg: has no background <rect>/);
});

test("warns when the kit README is missing", () => {
  const files = snapshot(buildKit(svgSource, options));
  files.delete("README.md");
  assertHas(validateKit(files), "warning", /README\.md: is missing/);
});

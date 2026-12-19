import test from "node:test";
import assert from "node:assert/strict";
import { escapeHtmlAttribute, headSnippet, type SnippetOptions } from "../src/snippet.ts";

const base: SnippetOptions = {
  name: "My App",
  themeColor: "#0f172a",
  svg: true,
  icoSize: null,
  pngSize: null,
  appleTouch: false,
};

test("escapes quotes, angle brackets and ampersands", () => {
  assert.equal(escapeHtmlAttribute('My "App" <demo> & co'), "My &quot;App&quot; &lt;demo&gt; &amp; co");
});

test("keeps a name from breaking out of the HTML comment", () => {
  const snippet = headSnippet({ ...base, name: "x --> y" });
  assert.ok(snippet.includes("x - -&gt; y"));
});

test("emits only vector links for an SVG kit", () => {
  const snippet = headSnippet(base);
  assert.match(snippet, /<link rel="icon" href="\/favicon\.svg" type="image\/svg\+xml" \/>/);
  assert.doesNotMatch(snippet, /favicon\.ico/);
  assert.doesNotMatch(snippet, /favicon\.png/);
  assert.match(snippet, /<link rel="manifest" href="\/site\.webmanifest" \/>/);
  assert.match(snippet, /<meta name="theme-color" content="#0f172a" \/>/);
});

test("prefixes links with the base path", () => {
  const snippet = headSnippet({ ...base, basePath: "/docs" });
  assert.match(snippet, /href="\/docs\/favicon\.svg"/);
  assert.match(snippet, /href="\/docs\/site\.webmanifest"/);
  assert.doesNotMatch(snippet, /href="\/favicon\.svg"/);
});

test("emits ICO, PNG and apple-touch links when those files exist", () => {
  const snippet = headSnippet({ ...base, svg: false, icoSize: 32, pngSize: "32x32", appleTouch: true });
  assert.match(snippet, /href="\/favicon\.ico" sizes="32x32"/);
  assert.match(snippet, /href="\/favicon\.png" type="image\/png" sizes="32x32"/);
  assert.match(snippet, /rel="apple-touch-icon" href="\/apple-touch-icon\.png"/);
  assert.doesNotMatch(snippet, /iOS does not support/);
});

test("explains the missing apple touch icon", () => {
  assert.match(headSnippet(base), /apple-touch-icon: iOS does not support SVG icons/);
});

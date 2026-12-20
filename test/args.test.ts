import test from "node:test";
import assert from "node:assert/strict";
import { parseArgs } from "../src/args.ts";

function parse(argv: string[]) {
  const result = parseArgs(argv);
  assert.equal(result.ok, true, result.ok ? "" : result.error);
  if (!result.ok) throw new Error("unreachable");
  return result.command;
}

function parseError(argv: string[]): string {
  const result = parseArgs(argv);
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("expected a parse error");
  return result.error;
}

test("parses an icon command with every flag", () => {
  const command = parse([
    "icon",
    "icon.svg",
    "--out",
    "public",
    "--name",
    "My App",
    "--theme-color",
    "#0f172a",
    "--bg",
    "#fff",
  ]);
  assert.deepEqual(command, {
    command: "icon",
    source: "icon.svg",
    out: "public",
    name: "My App",
    themeColor: "#0f172a",
    background: "#fff",
    basePath: "/",
  });
});

test("normalizes --base-path for a subdirectory deployment", () => {
  const command = parse(["icon", "icon.svg", "--out", "public", "--name", "Demo", "--base-path", "docs/"]);
  assert.equal(command.command, "icon");
  if (command.command !== "icon") return;
  assert.equal(command.basePath, "/docs");
});

test("rejects a --base-path with a query or fragment", () => {
  assert.match(
    parseError(["icon", "icon.svg", "--out", "public", "--name", "Demo", "--base-path", "/docs?v=1"]),
    /base-path/,
  );
});

test("defaults theme and background colors to white", () => {
  const command = parse(["icon", "icon.svg", "--out", "public", "--name", "Demo"]);
  assert.equal(command.command, "icon");
  if (command.command !== "icon") return;
  assert.equal(command.themeColor, "#ffffff");
  assert.equal(command.background, "#ffffff");
});

test("accepts --flag=value", () => {
  const command = parse(["icon", "icon.svg", "--out=public", "--name=Demo App"]);
  assert.equal(command.command, "icon");
  if (command.command !== "icon") return;
  assert.equal(command.out, "public");
  assert.equal(command.name, "Demo App");
});

test("requires --out", () => {
  assert.match(parseError(["icon", "icon.svg", "--name", "Demo"]), /--out is required/);
});

test("requires --name", () => {
  assert.match(parseError(["icon", "icon.svg", "--out", "public"]), /--name is required/);
});

test("rejects an empty --name", () => {
  assert.match(parseError(["icon", "icon.svg", "--out", "public", "--name", "  "]), /must not be empty/);
});

test("rejects an unknown icon option", () => {
  assert.match(parseError(["icon", "icon.svg", "--out", "public", "--name", "Demo", "--nope"]), /unknown option "--nope"/);
});

test("rejects a flag without a value", () => {
  assert.match(parseError(["icon", "icon.svg", "--out"]), /needs a value/);
});

test("rejects a missing source", () => {
  assert.match(parseError(["icon", "--out", "public", "--name", "Demo"]), /needs a source file/);
});

test("rejects two sources", () => {
  assert.match(parseError(["icon", "a.svg", "b.svg", "--out", "public", "--name", "Demo"]), /takes one source file/);
});

test("treats arguments after -- as positional", () => {
  const command = parse(["icon", "--out", "public", "--name", "Demo", "--", "--weird.svg"]);
  assert.equal(command.command, "icon");
  if (command.command !== "icon") return;
  assert.equal(command.source, "--weird.svg");
});

test("-- stops help detection", () => {
  const command = parse(["icon", "--out", "public", "--name", "Demo", "--", "-h"]);
  assert.equal(command.command, "icon");
  if (command.command !== "icon") return;
  assert.equal(command.source, "-h");
});

test("parses a check command", () => {
  assert.deepEqual(parse(["check", "public"]), { command: "check", dir: "public", json: false });
});

test("check --json is parsed as a flag", () => {
  assert.deepEqual(parse(["check", "public", "--json"]), { command: "check", dir: "public", json: true });
});

test("check treats arguments after -- as positional", () => {
  assert.deepEqual(parse(["check", "--", "-dir"]), { command: "check", dir: "-dir", json: false });
});

test("requires a directory for check", () => {
  assert.match(parseError(["check"]), /needs a directory/);
});

test("rejects two directories for check", () => {
  assert.match(parseError(["check", "public", "dist"]), /takes one directory/);
});

test("rejects an unknown check option", () => {
  assert.match(parseError(["check", "public", "--bogus"]), /unknown option "--bogus"/);
});

test("returns help with no arguments", () => {
  assert.deepEqual(parse([]), { command: "help" });
});

test("--help wins anywhere in the argument list", () => {
  assert.deepEqual(parse(["icon", "--help", "icon.svg"]), { command: "help" });
});

test("parses --version", () => {
  assert.deepEqual(parse(["--version"]), { command: "version" });
});

test("rejects an unknown command", () => {
  assert.match(parseError(["build", "icon.svg"]), /unknown command "build"/);
});

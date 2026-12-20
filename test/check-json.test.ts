import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "../src/cli.ts";

const fixtures = join(import.meta.dirname, "fixtures");

async function tempDir(t: TestContext): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "faviconforge-json-"));
  t.after(async () => {
    await rm(directory, { recursive: true, force: true });
  });
  return directory;
}

async function runCli(argv: string[], cwd: string) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const code = await run(argv, {
    cwd,
    stdout: (text) => stdout.push(text),
    stderr: (text) => stderr.push(text),
  });
  return { code, stdout: stdout.join(""), stderr: stderr.join("") };
}

interface CheckReport {
  tool: string;
  version: string;
  dir: string;
  files: number;
  ok: boolean;
  errors: number;
  warnings: number;
  findings: { severity: string; file: string; message: string }[];
}

test("check --json reports a clean kit", async (t) => {
  const directory = await tempDir(t);
  assert.equal((await runCli(["icon", join(fixtures, "icon.svg"), "--out", "public", "--name", "My App"], directory)).code, 0);

  const result = await runCli(["check", "public", "--json"], directory);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stderr, "");
  const report = JSON.parse(result.stdout) as CheckReport;
  assert.equal(report.tool, "faviconforge");
  assert.match(report.version, /^\d+\.\d+\.\d+$/);
  assert.equal(report.dir, "public");
  assert.equal(report.ok, true);
  assert.equal(report.errors, 0);
  assert.deepEqual(report.findings, []);
  assert.ok(report.files >= 6);
});

test("check --json reports problems and exits 1", async (t) => {
  const directory = await tempDir(t);
  await runCli(["icon", join(fixtures, "icon.svg"), "--out", "public", "--name", "My App"], directory);
  await writeFile(join(directory, "public", "site.webmanifest"), "{ nope");

  const result = await runCli(["check", "--json", "public"], directory);
  assert.equal(result.code, 1);
  const report = JSON.parse(result.stdout) as CheckReport;
  assert.equal(report.ok, false);
  assert.ok(report.errors >= 1);
  assert.ok(report.findings.some((finding) => finding.severity === "error" && finding.file === "site.webmanifest"));
});

test("check --json on a missing directory exits 1 with a stderr hint", async (t) => {
  const directory = await tempDir(t);
  const result = await runCli(["check", "nope", "--json"], directory);
  assert.equal(result.code, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /cannot read nope/);
});

test("check --json leaves -- to end option parsing", async (t) => {
  const directory = await tempDir(t);
  const literal = await runCli(["check", "--", "--json"], directory);
  assert.equal(literal.code, 1);
  assert.match(literal.stderr, /cannot read --json/);
});

test("--json is only valid for check", async (t) => {
  const directory = await tempDir(t);
  const result = await runCli(["icon", join(fixtures, "icon.svg"), "--json", "--out", "public", "--name", "X"], directory);
  assert.equal(result.code, 2);
  assert.match(result.stderr, /unknown option "--json"/);
});

test("--help documents check --json", async (t) => {
  const directory = await tempDir(t);
  const result = await runCli(["--help"], directory);
  assert.match(result.stdout, /check <dir> \[--json\]/);
  assert.match(result.stdout, /--json +check: print a machine-readable report/);
});

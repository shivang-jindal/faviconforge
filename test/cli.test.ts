import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "../src/cli.ts";

const fixtures = join(import.meta.dirname, "fixtures");

async function tempDir(t: TestContext): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "faviconforge-"));
  t.after(async () => {
    await rm(directory, { recursive: true, force: true });
  });
  return directory;
}

interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

async function runCli(argv: string[], cwd: string): Promise<CliResult> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const code = await run(argv, {
    cwd,
    stdout: (text) => stdout.push(text),
    stderr: (text) => stderr.push(text),
  });
  return { code, stdout: stdout.join(""), stderr: stderr.join("") };
}

test("generates an SVG kit and check accepts it", async (t) => {
  const directory = await tempDir(t);
  const result = await runCli(["icon", join(fixtures, "icon.svg"), "--out", "public", "--name", "My App"], directory);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /wrote 6 files to public/);

  const names = await readdir(join(directory, "public"));
  for (const expected of ["favicon.svg", "favicon-maskable.svg", "site.webmanifest", "browserconfig.xml", "head.html", "README.md"]) {
    assert.ok(names.includes(expected), expected);
  }

  const check = await runCli(["check", "public"], directory);
  assert.equal(check.code, 0, check.stdout);
  assert.match(check.stdout, /no problems/);
});

test("generates a PNG kit with an ICO and check accepts it", async (t) => {
  const directory = await tempDir(t);
  const result = await runCli(["icon", join(fixtures, "icon-32.png"), "--out", "public", "--name", "Demo"], directory);
  assert.equal(result.code, 0, result.stderr);
  assert.ok((await readdir(join(directory, "public"))).includes("favicon.ico"));

  const check = await runCli(["check", "public"], directory);
  assert.equal(check.code, 0, check.stdout);
});

test("rejects an invalid color with exit code 2 and writes nothing", async (t) => {
  const directory = await tempDir(t);
  const result = await runCli(
    ["icon", join(fixtures, "icon.svg"), "--out", "public", "--name", "Demo", "--theme-color", "blue"],
    directory,
  );
  assert.equal(result.code, 2);
  assert.match(result.stderr, /invalid --theme-color/);
  await assert.rejects(readdir(join(directory, "public")));
});

test("reports a missing source with exit code 1", async (t) => {
  const directory = await tempDir(t);
  const result = await runCli(["icon", "nope.svg", "--out", "public", "--name", "Demo"], directory);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /cannot read nope\.svg/);
});

test("rejects a file that is neither SVG nor PNG", async (t) => {
  const directory = await tempDir(t);
  const result = await runCli(
    ["icon", join(fixtures, "not-an-icon.txt"), "--out", "public", "--name", "Demo"],
    directory,
  );
  assert.equal(result.code, 1);
  assert.match(result.stderr, /neither an SVG nor a PNG/);
});

test("reports an invalid SVG with the reason", async (t) => {
  const directory = await tempDir(t);
  const result = await runCli(["icon", join(fixtures, "icon-no-size.svg"), "--out", "public", "--name", "Demo"], directory);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /cannot determine the icon size/);
});

test("reports a check directory that does not exist", async (t) => {
  const directory = await tempDir(t);
  const result = await runCli(["check", "missing"], directory);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /cannot read missing/);
});

test("check exits 1 when the manifest is broken", async (t) => {
  const directory = await tempDir(t);
  await mkdir(join(directory, "public"));
  await writeFile(join(directory, "public", "site.webmanifest"), "{ not json");
  const result = await runCli(["check", "public"], directory);
  assert.equal(result.code, 1);
  assert.match(result.stdout, /not valid JSON/);
});

test("prints help", async (t) => {
  const directory = await tempDir(t);
  const result = await runCli(["--help"], directory);
  assert.equal(result.code, 0);
  assert.match(result.stdout, /Usage:/);
  assert.match(result.stdout, /faviconforge check <dir>/);
});

test("prints the version", async (t) => {
  const directory = await tempDir(t);
  const result = await runCli(["--version"], directory);
  assert.equal(result.code, 0);
  assert.match(result.stdout, /^0\.1\.0\n$/);
});

test("exits 2 for a missing --out", async (t) => {
  const directory = await tempDir(t);
  const result = await runCli(["icon", join(fixtures, "icon.svg"), "--name", "Demo"], directory);
  assert.equal(result.code, 2);
  assert.match(result.stderr, /--out is required/);
});

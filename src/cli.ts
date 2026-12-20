#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs, type CheckCommand, type IconCommand } from "./args.ts";
import { readKitDirectory, validateKit } from "./check.ts";
import { normalizeColor } from "./color.ts";
import { buildKit, type KitSource } from "./kit.ts";
import { isPng } from "./png.ts";
import { VERSION } from "./version.ts";

const HELP = `faviconforge - a complete favicon kit from one icon, zero dependencies

Usage:
  faviconforge icon <icon.svg|icon.png> --out <dir> --name <name> [--theme-color <#hex>] [--bg <#hex>] [--base-path <path>]
  faviconforge check <dir> [--json]
  faviconforge --help
  faviconforge --version

Commands:
  icon   Generate a favicon kit from an SVG or PNG source
  check  Validate a kit directory: manifest JSON, referenced icons, PNG/ICO sizes

Options:
  --out <dir>          output directory (required; created if missing)
  --name <name>        application name for the manifest (required)
  --theme-color <hex>  theme color, #rgb or #rrggbb (default: #ffffff)
  --bg <hex>           background color, #rgb or #rrggbb (default: #ffffff)
  --base-path <path>   URL path the kit is served from (default: /)
  --json               check: print a machine-readable report
  -h, --help           show this help
  -v, --version        print the version

What is generated:
  SVG source   favicon.svg, favicon-maskable.svg (safe-zone padding), site.webmanifest,
               browserconfig.xml, head.html, README.md
  PNG source   favicon.png, favicon.ico (when the PNG is square and <= 256px),
               apple-touch-icon.png (when the PNG is 180x180), site.webmanifest,
               browserconfig.xml, head.html, README.md

Rasterizing an SVG to PNG needs a renderer, so an SVG source never produces fake
PNG or ICO icons. Render a PNG first and run faviconforge on it for those.

Examples:
  faviconforge icon icon.svg --out public --name "My App" --theme-color "#0f172a"
  faviconforge icon logo.png --out public --name "My App" --bg "#111827"
  faviconforge check public

Exit codes:
  0  success
  1  a file could not be read or written, or check found problems
  2  bad usage
`;

export interface CliIO {
  cwd: string;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function errorCode(error: unknown): string | null {
  if (error instanceof Error && "code" in error) {
    const code = (error as Error & { code?: unknown }).code;
    return typeof code === "string" ? code : null;
  }
  return null;
}

async function runIcon(command: IconCommand, io: CliIO): Promise<number> {
  const themeColor = normalizeColor(command.themeColor);
  if (themeColor === null) {
    io.stderr(`faviconforge: invalid --theme-color "${command.themeColor}": use #rgb or #rrggbb\n`);
    return 2;
  }
  const background = normalizeColor(command.background);
  if (background === null) {
    io.stderr(`faviconforge: invalid --bg "${command.background}": use #rgb or #rrggbb\n`);
    return 2;
  }

  let bytes: Uint8Array;
  try {
    bytes = await readFile(resolve(io.cwd, command.source));
  } catch (error) {
    const hint = errorCode(error) === "ENOENT" ? "\nThe file does not exist; check the path." : "";
    io.stderr(`faviconforge: cannot read ${command.source}: ${errorMessage(error)}${hint}\n`);
    return 1;
  }

  let source: KitSource;
  if (isPng(bytes)) {
    source = { kind: "png", sourceName: command.source, bytes };
  } else {
    const content = new TextDecoder().decode(bytes);
    if (!/<svg[\s>]/.test(content)) {
      io.stderr(
        `faviconforge: ${command.source} is neither an SVG nor a PNG\n` +
          "Pass an .svg file or a .png file (the file signature and text were checked).\n",
      );
      return 1;
    }
    source = { kind: "svg", sourceName: command.source, text: content };
  }

  let kit;
  try {
    kit = buildKit(source, { name: command.name, themeColor, background, basePath: command.basePath });
  } catch (error) {
    io.stderr(`faviconforge: cannot build a kit from ${command.source}: ${errorMessage(error)}\n`);
    return 1;
  }

  const outDir = resolve(io.cwd, command.out);
  try {
    for (const file of kit.files) {
      const target = resolve(outDir, file.name);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, file.content);
    }
  } catch (error) {
    io.stderr(`faviconforge: cannot write to ${command.out}: ${errorMessage(error)}\n`);
    return 1;
  }

  io.stdout(`faviconforge: wrote ${kit.files.length} file${kit.files.length === 1 ? "" : "s"} to ${command.out}\n`);
  for (const file of kit.files) io.stdout(`  ${file.name}\n`);
  for (const note of kit.notes) io.stdout(`note: ${note}\n`);
  return 0;
}

async function runCheck(command: CheckCommand, io: CliIO): Promise<number> {
  let files;
  try {
    files = await readKitDirectory(resolve(io.cwd, command.dir));
  } catch (error) {
    const code = errorCode(error);
    const hint =
      code === "ENOENT"
        ? "\nThe directory does not exist; pass the folder faviconforge wrote to."
        : code === "ENOTDIR"
          ? "\nThe path is not a directory."
          : "";
    io.stderr(`faviconforge: cannot read ${command.dir}: ${errorMessage(error)}${hint}\n`);
    return 1;
  }

  const findings = validateKit(files);
  const errors = findings.filter((finding) => finding.severity === "error").length;
  const warnings = findings.length - errors;

  if (command.json) {
    io.stdout(
      `${JSON.stringify(
        {
          tool: "faviconforge",
          version: VERSION,
          dir: command.dir,
          files: files.size,
          ok: errors === 0,
          errors,
          warnings,
          findings,
        },
        null,
        2,
      )}\n`,
    );
    return errors > 0 ? 1 : 0;
  }

  for (const finding of findings) {
    io.stdout(`${finding.severity === "error" ? "error  " : "warning"} ${finding.file}: ${finding.message}\n`);
  }

  if (errors === 0 && warnings === 0) {
    io.stdout(`faviconforge: ${command.dir}: ${files.size} file${files.size === 1 ? "" : "s"} checked, no problems\n`);
    return 0;
  }
  io.stdout(
    `faviconforge: ${command.dir}: ${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}\n`,
  );
  return errors > 0 ? 1 : 0;
}

export async function run(argv: readonly string[], io: CliIO): Promise<number> {
  const parsed = parseArgs(argv);
  if (!parsed.ok) {
    io.stderr(`faviconforge: ${parsed.error}\nRun "faviconforge --help" for usage.\n`);
    return 2;
  }

  const command = parsed.command;
  switch (command.command) {
    case "help":
      io.stdout(HELP);
      return 0;
    case "version":
      io.stdout(`${VERSION}\n`);
      return 0;
    case "icon":
      return runIcon(command, io);
    case "check":
      return runCheck(command, io);
  }
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const exitCode = await run(process.argv.slice(2), {
    cwd: process.cwd(),
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  });
  process.exitCode = exitCode;
}

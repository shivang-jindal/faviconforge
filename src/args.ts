export interface IconCommand {
  command: "icon";
  source: string;
  out: string;
  name: string;
  themeColor: string;
  background: string;
  basePath: string;
}

export interface CheckCommand {
  command: "check";
  dir: string;
  json: boolean;
}

export interface HelpCommand {
  command: "help";
}

export interface VersionCommand {
  command: "version";
}

export type ParsedCommand = IconCommand | CheckCommand | HelpCommand | VersionCommand;

export type ParseResult = { ok: true; command: ParsedCommand } | { ok: false; error: string };

const DEFAULT_COLOR = "#ffffff";
const ICON_FLAGS = new Set(["--out", "--name", "--theme-color", "--bg", "--base-path"]);

function failure(error: string): ParseResult {
  return { ok: false, error };
}

function parseIcon(argv: readonly string[]): ParseResult {
  const positionals: string[] = [];
  const flags = new Map<string, string>();
  let restIsPositional = false;

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (restIsPositional) {
      positionals.push(argument);
      continue;
    }
    if (argument === "--") {
      restIsPositional = true;
      continue;
    }
    if (argument.startsWith("--")) {
      const equals = argument.indexOf("=");
      const flag = equals === -1 ? argument : argument.slice(0, equals);
      if (!ICON_FLAGS.has(flag)) return failure(`unknown option "${flag}" for "icon"`);
      let value: string | undefined;
      if (equals !== -1) {
        value = argument.slice(equals + 1);
      } else {
        value = argv[index + 1];
        index += 1;
      }
      if (value === undefined) return failure(`option "${flag}" needs a value`);
      flags.set(flag, value);
      continue;
    }
    if (argument.startsWith("-") && argument !== "-") {
      return failure(`unknown option "${argument}" for "icon"`);
    }
    positionals.push(argument);
  }

  if (positionals.length === 0) {
    return failure('"icon" needs a source file, e.g. faviconforge icon icon.svg --out public --name "My App"');
  }
  if (positionals.length > 1) {
    return failure(`"icon" takes one source file, got ${positionals.length}: ${positionals.join(", ")}`);
  }

  const out = flags.get("--out");
  if (out === undefined || out.trim() === "") {
    return failure('--out is required, e.g. --out public');
  }
  const name = flags.get("--name");
  if (name === undefined) {
    return failure('--name is required, e.g. --name "My App"');
  }
  if (name.trim() === "") {
    return failure("--name must not be empty");
  }
  const basePath = normalizeBasePath(flags.get("--base-path") ?? "/");
  if (basePath === null) {
    return failure("--base-path must be a URL path without whitespace, ? or #");
  }

  return {
    ok: true,
    command: {
      command: "icon",
      source: positionals[0],
      out,
      name,
      themeColor: flags.get("--theme-color") ?? DEFAULT_COLOR,
      background: flags.get("--bg") ?? DEFAULT_COLOR,
      basePath,
    },
  };
}

function normalizeBasePath(value: string): string | null {
  let path = value.trim();
  if (!path.startsWith("/")) path = `/${path}`;
  path = path.replace(/\/+$/, "");
  if (path === "") path = "/";
  if (/[\s?#]/.test(path)) return null;
  return path;
}

function parseCheck(argv: readonly string[]): ParseResult {
  const positionals: string[] = [];
  let restIsPositional = false;
  let json = false;
  for (const argument of argv) {
    if (restIsPositional) {
      positionals.push(argument);
      continue;
    }
    if (argument === "--") {
      restIsPositional = true;
      continue;
    }
    if (argument === "--json") {
      json = true;
      continue;
    }
    if (argument.startsWith("-") && argument !== "-") {
      return failure(`unknown option "${argument}" for "check"`);
    }
    positionals.push(argument);
  }
  if (positionals.length === 0) {
    return failure('"check" needs a directory, e.g. faviconforge check public');
  }
  if (positionals.length > 1) {
    return failure(`"check" takes one directory, got ${positionals.length}: ${positionals.join(", ")}`);
  }
  return { ok: true, command: { command: "check", dir: positionals[0], json } };
}

function hasOptionBeforeTerminator(argv: readonly string[], names: readonly string[]): boolean {
  for (const argument of argv) {
    if (argument === "--") return false;
    if (names.includes(argument)) return true;
  }
  return false;
}

export function parseArgs(argv: readonly string[]): ParseResult {
  if (hasOptionBeforeTerminator(argv, ["-h", "--help"])) return { ok: true, command: { command: "help" } };
  if (hasOptionBeforeTerminator(argv, ["-v", "--version"])) return { ok: true, command: { command: "version" } };
  if (argv.length === 0) return { ok: true, command: { command: "help" } };

  const [subcommand, ...rest] = argv;
  if (subcommand === "icon") return parseIcon(rest);
  if (subcommand === "check") return parseCheck(rest);
  return failure(`unknown command "${subcommand}"; expected "icon" or "check"`);
}

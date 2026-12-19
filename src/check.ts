import { readdir, readFile } from "node:fs/promises";
import { extname, join, relative, sep } from "node:path";
import { normalizeColor } from "./color.ts";
import { parseIco } from "./ico.ts";
import { readPngSize } from "./png.ts";
import { inspectSvg } from "./svg.ts";

export type Severity = "error" | "warning";

export interface Finding {
  severity: Severity;
  file: string;
  message: string;
}

/** Relative POSIX paths mapped to file bytes. */
export type KitSnapshot = ReadonlyMap<string, Uint8Array>;

const decoder = new TextDecoder();

/** File types faviconforge reads; anything else in a public folder is ignored. */
const RELEVANT_EXTENSIONS = new Set([".svg", ".png", ".ico", ".json", ".webmanifest", ".xml", ".html", ".md", ".txt"]);

function text(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Resolve a reference from a manifest/snippet to a path in the kit snapshot.
 * Root-relative paths, "./" and query/fragment suffixes are accepted. Returns
 * null for absolute URLs, which cannot be checked against the local folder.
 */
function localKitPath(reference: string, basePath = "/"): string | null {
  const value = reference.trim();
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value) || value.startsWith("//")) return null;
  const withoutQuery = value.split(/[?#]/, 1)[0] ?? "";
  let decoded = withoutQuery;
  try {
    decoded = decodeURIComponent(withoutQuery);
  } catch {
    // Keep the raw path when the escape sequence is malformed; the lookup
    // will fail and the caller reports the original reference.
  }
  let path = decoded.replace(/^\/+/, "").replace(/^(?:\.\/)+/, "");
  const base = basePath.replace(/^\/+|\/+$/g, "");
  if (base !== "" && (path === base || path.startsWith(`${base}/`))) {
    path = path.slice(base.length).replace(/^\/+/, "");
  }
  return path;
}

/** The deployment path recorded in the manifest, used to resolve root-relative links. */
function kitBasePath(files: KitSnapshot): string {
  const bytes = files.get("site.webmanifest");
  if (bytes === undefined) return "/";
  try {
    const parsed: unknown = JSON.parse(text(bytes));
    if (!isRecord(parsed) || typeof parsed.start_url !== "string") return "/";
    const start = parsed.start_url;
    if (!start.startsWith("/") || start.startsWith("//")) return "/";
    const trimmed = start.replace(/\/+$/, "");
    return trimmed === "" ? "/" : trimmed;
  } catch {
    return "/";
  }
}

function checkManifestIcon(
  icon: unknown,
  index: number,
  files: KitSnapshot,
  basePath: string,
  reportError: (file: string, message: string) => void,
  reportWarning: (file: string, message: string) => void,
): void {
  const file = "site.webmanifest";
  const label = `icons[${index}]`;
  if (!isRecord(icon)) {
    reportError(file, `${label} must be an object`);
    return;
  }
  const { src, sizes, type } = icon;
  if (typeof src !== "string" || src.trim() === "") {
    reportError(file, `${label}.src must be a non-empty string`);
    return;
  }
  if (typeof sizes !== "string") reportError(file, `${label}.sizes must be a string like "32x32" or "any"`);
  if (typeof type !== "string" || type.trim() === "") reportWarning(file, `${label}.type is missing`);

  const localPath = localKitPath(src, basePath);
  if (localPath === null) return;
  const bytes = files.get(localPath);
  if (bytes === undefined) {
    reportError(file, `${label}.src "${src}" does not exist in the kit directory`);
    return;
  }
  if (typeof sizes !== "string") return;

  if (sizes === "any") {
    if (type === "image/png") reportError(file, `${label} is a PNG but declares sizes "any"; PNGs need their exact size`);
    return;
  }
  if (!/^\d+x\d+$/.test(sizes)) {
    reportError(file, `${label}.sizes "${sizes}" is neither "any" nor WIDTHxHEIGHT`);
    return;
  }
  if (type === "image/svg+xml") {
    reportWarning(file, `${label} is an SVG; sizes "any" is the usual declaration`);
    return;
  }
  if (type === "image/png") {
    try {
      const actual = readPngSize(bytes);
      if (`${actual.width}x${actual.height}` !== sizes) {
        reportError(file, `${label} declares ${sizes} but ${src} is ${actual.width}x${actual.height}`);
      }
    } catch (error) {
      reportError(file, `${label}.src "${src}" is not a valid PNG: ${errorMessage(error)}`);
    }
  }
}

function checkManifest(
  files: KitSnapshot,
  basePath: string,
  reportError: (file: string, message: string) => void,
  reportWarning: (file: string, message: string) => void,
): void {
  const bytes = files.get("site.webmanifest");
  if (bytes === undefined) {
    reportError("site.webmanifest", "is missing; run faviconforge icon to generate a kit");
    return;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text(bytes));
  } catch (error) {
    reportError("site.webmanifest", `is not valid JSON: ${errorMessage(error)}`);
    return;
  }
  if (!isRecord(parsed)) {
    reportError("site.webmanifest", "must contain a JSON object");
    return;
  }

  if (typeof parsed.name !== "string" || parsed.name.trim() === "") {
    reportError("site.webmanifest", "name must be a non-empty string");
  }
  if (typeof parsed.short_name !== "string" || parsed.short_name.trim() === "") {
    reportWarning("site.webmanifest", "short_name is missing; launchers will fall back to name");
  }
  for (const key of ["theme_color", "background_color"] as const) {
    const value = parsed[key];
    if (typeof value !== "string") {
      reportError("site.webmanifest", `${key} must be a hex color string`);
    } else if (normalizeColor(value) === null) {
      reportError("site.webmanifest", `${key} "${value}" is not a hex color (#rgb or #rrggbb)`);
    }
  }
  if (typeof parsed.start_url !== "string") reportWarning("site.webmanifest", "start_url is missing");
  if (typeof parsed.display !== "string") reportWarning("site.webmanifest", "display is missing");

  const icons = parsed.icons;
  if (!Array.isArray(icons) || icons.length === 0) {
    reportError("site.webmanifest", "icons must be a non-empty array");
    return;
  }
  icons.forEach((icon, index) => checkManifestIcon(icon, index, files, basePath, reportError, reportWarning));
}

function checkIco(files: KitSnapshot, reportError: (file: string, message: string) => void): void {
  const bytes = files.get("favicon.ico");
  if (bytes === undefined) return;
  try {
    parseIco(bytes);
  } catch (error) {
    reportError("favicon.ico", errorMessage(error));
  }
}

function checkAppleTouchIcon(files: KitSnapshot, reportError: (file: string, message: string) => void): void {
  const bytes = files.get("apple-touch-icon.png");
  if (bytes === undefined) return;
  try {
    const size = readPngSize(bytes);
    if (size.width !== 180 || size.height !== 180) {
      reportError("apple-touch-icon.png", `is ${size.width}x${size.height}; iOS expects 180x180`);
    }
  } catch (error) {
    reportError("apple-touch-icon.png", errorMessage(error));
  }
}

function checkSvgFile(
  files: KitSnapshot,
  name: string,
  reportError: (file: string, message: string) => void,
  reportWarning: (file: string, message: string) => void,
): void {
  const bytes = files.get(name);
  if (bytes === undefined) return;
  const content = text(bytes);
  try {
    inspectSvg(content);
  } catch (error) {
    reportError(name, errorMessage(error));
    return;
  }
  if (name === "favicon-maskable.svg" && !/<rect\b/.test(content)) {
    reportWarning(name, "has no background <rect>; a maskable icon should be full-bleed");
  }
}

function checkBrowserconfig(
  files: KitSnapshot,
  basePath: string,
  reportError: (file: string, message: string) => void,
): void {
  const bytes = files.get("browserconfig.xml");
  if (bytes === undefined) {
    reportError("browserconfig.xml", "is missing; run faviconforge icon to generate a kit");
    return;
  }
  const content = text(bytes);
  if (!content.includes("<browserconfig")) reportError("browserconfig.xml", "has no <browserconfig> root element");
  if (!content.includes("<msapplication")) reportError("browserconfig.xml", "has no <msapplication> element");

  for (const match of content.matchAll(/src="([^"]+)"/g)) {
    const src = localKitPath(match[1], basePath);
    if (src !== null && files.get(src) === undefined) {
      reportError("browserconfig.xml", `references "${match[1]}" which does not exist in the kit directory`);
    }
  }
  const tileColor = /<TileColor>([^<]*)<\/TileColor>/.exec(content);
  if (tileColor !== null && normalizeColor(tileColor[1]) === null) {
    reportError("browserconfig.xml", `TileColor "${tileColor[1]}" is not a hex color`);
  }
}

function checkHead(
  files: KitSnapshot,
  basePath: string,
  reportError: (file: string, message: string) => void,
  reportWarning: (file: string, message: string) => void,
): void {
  const bytes = files.get("head.html");
  if (bytes === undefined) {
    reportWarning("head.html", "is missing; paste its tags into your <head> once generated");
    return;
  }
  const content = text(bytes).replace(/<!--[\s\S]*?-->/g, "");
  for (const match of content.matchAll(/<link\b[^>]*\bhref="([^"]+)"/g)) {
    const href = match[1];
    const target = localKitPath(href, basePath);
    if (target !== null && files.get(target) === undefined) {
      reportError("head.html", `links to "${href}" which does not exist in the kit directory`);
    }
  }
  const theme = /<meta\b[^>]*\bname="theme-color"[^>]*\bcontent="([^"]*)"/.exec(content);
  if (theme !== null && normalizeColor(theme[1]) === null) {
    reportError("head.html", `theme-color "${theme[1]}" is not a hex color`);
  }
}

/** Validate a kit held in memory. Pure: no filesystem, no clock. */
export function validateKit(files: KitSnapshot): Finding[] {
  const findings: Finding[] = [];
  const reportError = (file: string, message: string): void => {
    findings.push({ severity: "error", file, message });
  };
  const reportWarning = (file: string, message: string): void => {
    findings.push({ severity: "warning", file, message });
  };

  const basePath = kitBasePath(files);
  checkManifest(files, basePath, reportError, reportWarning);
  checkIco(files, reportError);
  checkAppleTouchIcon(files, reportError);
  checkSvgFile(files, "favicon.svg", reportError, reportWarning);
  checkSvgFile(files, "favicon-maskable.svg", reportError, reportWarning);
  checkBrowserconfig(files, basePath, reportError);
  checkHead(files, basePath, reportError, reportWarning);
  if (!files.has("README.md")) reportWarning("README.md", "is missing; the generated kit documents itself in this file");

  return findings;
}

/** Read the relevant files of a kit directory into a snapshot for validateKit. */
export async function readKitDirectory(directory: string): Promise<KitSnapshot> {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  const files = new Map<string, Uint8Array>();
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const absolute = join(entry.parentPath, entry.name);
    const name = relative(directory, absolute).split(sep).join("/");
    if (!RELEVANT_EXTENSIONS.has(extname(name).toLowerCase())) continue;
    files.set(name, await readFile(absolute));
  }
  return files;
}

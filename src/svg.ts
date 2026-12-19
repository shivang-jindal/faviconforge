export class SvgError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SvgError";
  }
}

export interface ViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SvgDocument {
  viewBox: ViewBox;
  attributes: ReadonlyMap<string, string>;
  inner: string;
  selfClosing: boolean;
}

export interface MaskableFrame {
  size: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MaskableOptions {
  background: string;
  /** Inset per side as a fraction of the canvas. 0.1 keeps content in the central 80%. */
  padding?: number;
}

const GEOMETRY_ATTRIBUTES = new Set(["x", "y", "width", "height", "viewBox", "preserveAspectRatio"]);

interface RootTag {
  start: number;
  end: number;
  text: string;
}

function findRootTag(source: string): RootTag {
  const match = /<svg(?=[\s/>])/.exec(source);
  if (match === null) throw new SvgError("no <svg> element found");
  const start = match.index;
  let quote: '"' | "'" | null = null;
  for (let index = start + 4; index < source.length; index += 1) {
    const character = source[index];
    if (quote !== null) {
      if (character === quote) quote = null;
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === ">") {
      return { start, end: index + 1, text: source.slice(start, index + 1) };
    }
  }
  throw new SvgError("the <svg> tag is not closed with >");
}

function parseAttributes(tag: string): Map<string, string> {
  const attributes = new Map<string, string>();
  const body = tag.slice(4, tag.endsWith("/>") ? -2 : -1);
  const pattern = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  for (const match of body.matchAll(pattern)) {
    attributes.set(match[1], match[2] ?? match[3] ?? "");
  }
  return attributes;
}

export function parseViewBox(value: string): ViewBox | null {
  const parts = value.trim().split(/[\s,]+/);
  if (parts.length !== 4) return null;
  const numbers = parts.map(Number);
  if (numbers.some((number) => !Number.isFinite(number))) return null;
  const [x, y, width, height] = numbers;
  if (width <= 0 || height <= 0) return null;
  return { x, y, width, height };
}

function parseLength(value: string): number | null {
  const match = /^(\d+(?:\.\d+)?|\.\d+)(?:px)?$/.exec(value.trim());
  if (match === null) return null;
  const number = Number(match[1]);
  return Number.isFinite(number) && number > 0 ? number : null;
}

export function inspectSvg(source: string): SvgDocument {
  const root = findRootTag(source);
  const attributes = parseAttributes(root.text);
  const selfClosing = /\/\s*>$/.test(root.text);

  let inner = "";
  if (!selfClosing) {
    const closing = source.lastIndexOf("</svg>");
    if (closing < root.end) throw new SvgError("the <svg> element has no closing </svg>");
    inner = source.slice(root.end, closing);
  }

  const viewBoxAttribute = attributes.get("viewBox");
  let viewBox: ViewBox;
  if (viewBoxAttribute !== undefined) {
    const parsed = parseViewBox(viewBoxAttribute);
    if (parsed === null) {
      throw new SvgError(`the viewBox "${viewBoxAttribute}" is invalid; expected four numbers like "0 0 24 24"`);
    }
    viewBox = parsed;
  } else {
    const widthAttribute = attributes.get("width");
    const heightAttribute = attributes.get("height");
    const width = widthAttribute === undefined ? null : parseLength(widthAttribute);
    const height = heightAttribute === undefined ? null : parseLength(heightAttribute);
    if (width === null || height === null) {
      throw new SvgError('cannot determine the icon size: add a viewBox to <svg> (or width and height in px)');
    }
    viewBox = { x: 0, y: 0, width, height };
  }

  return { viewBox, attributes, inner, selfClosing };
}

/** Round away floating-point noise and drop a trailing ".0". */
export function formatNumber(value: number): string {
  return String(Number(value.toFixed(4)));
}

export function escapeXmlAttribute(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

/**
 * The square canvas and the centred content box for a maskable icon.
 * The canvas is the longer side of the source; padding is applied per side.
 */
export function maskableFrame(viewBox: ViewBox, padding = 0.1): MaskableFrame {
  if (!Number.isFinite(padding) || padding < 0 || padding >= 0.5) {
    throw new RangeError(`maskable padding must be between 0 and 0.5, got ${padding}`);
  }
  const size = Math.max(viewBox.width, viewBox.height);
  const inset = Number((size * padding).toFixed(4));
  return { size, x: inset, y: inset, width: Number((size - inset * 2).toFixed(4)), height: Number((size - inset * 2).toFixed(4)) };
}

/**
 * Wrap an SVG in a full-bleed square canvas and inset the artwork so a maskable
 * launcher mask cannot cut it off. The original document is nested as an inner
 * <svg> so its own viewBox and aspect ratio are preserved.
 */
export function buildMaskableSvg(source: string, options: MaskableOptions): string {
  const document = inspectSvg(source);
  const frame = maskableFrame(document.viewBox, options.padding ?? 0.1);
  const { viewBox } = document;

  const keptAttributes: string[] = [];
  for (const [name, value] of document.attributes) {
    if (GEOMETRY_ATTRIBUTES.has(name)) continue;
    keptAttributes.push(`${name}="${escapeXmlAttribute(value)}"`);
  }
  const extraAttributes = keptAttributes.length > 0 ? ` ${keptAttributes.join(" ")}` : "";
  const inner = document.inner.trim();
  const body = inner.length > 0 ? `\n${inner}\n  ` : "";

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${formatNumber(frame.size)} ${formatNumber(frame.size)}">\n` +
    `  <rect width="${formatNumber(frame.size)}" height="${formatNumber(frame.size)}" fill="${escapeXmlAttribute(options.background)}"/>\n` +
    `  <svg${extraAttributes} x="${formatNumber(frame.x)}" y="${formatNumber(frame.y)}" width="${formatNumber(frame.width)}" height="${formatNumber(frame.height)}" viewBox="${formatNumber(viewBox.x)} ${formatNumber(viewBox.y)} ${formatNumber(viewBox.width)} ${formatNumber(viewBox.height)}" preserveAspectRatio="xMidYMid meet">${body}</svg>\n` +
    `</svg>\n`
  );
}
